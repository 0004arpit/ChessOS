import { z } from "zod";
import { apiError, ok, readJson, requireUser } from "@/lib/api/http";
import { IMPORT_BURST, IMPORT_RATE, hitRateLimit } from "@/lib/api/rate-limit";
import { ChessComError, fetchArchiveMonths, fetchMonth } from "@/lib/chesscom/client";
import { chessComUsernameSchema, normalizeChessComGame } from "@/lib/chesscom/normalize";
import { chessComGameUrl } from "@/lib/games/normalize";
import { QuotaExceededError, insertNewGames, quotaRemaining } from "@/lib/games/store";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const maxDuration = 60;

const LEASE_TTL_S = 90;
/** Archives scanned newest-first, and the wall-clock budget for the scan. */
const MAX_MONTHS = 12;
const SCAN_BUDGET_MS = 25_000;

const bodySchema = z.object({
  // Only https://(www.)chess.com/game/(live|daily)/<digits> is accepted (canonicalised below):
  // the URL is never fetched, it is only compared with the archive entries.
  url: z.string().trim().max(300),
  username: chessComUsernameSchema.optional(),
});

/**
 * Imports one game by its Chess.com link. The PubAPI has no single-game endpoint, so the game is
 * looked up in the player's monthly archives (newest first, up to 12 months / 25 s).
 */
export async function POST(request: Request) {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const userId = auth.user.id;

  const body = await readJson(request, bodySchema, 2048);
  if ("error" in body) return body.error;
  const url = chessComGameUrl(body.data.url);
  if (!url) {
    return apiError(400, "bad_request", "Paste a Chess.com game link like https://www.chess.com/game/live/123456789.");
  }

  const admin = createAdminClient();

  // SEC-07: the burst guard runs before ANY database read, so the duplicate check and the
  // account lookup below can't be used as an unthrottled read path.
  const burst = await hitRateLimit(admin, userId, IMPORT_BURST);
  if (burst === "error") return apiError(500, "server_error", "Rate limiter unavailable.");
  if (burst === "limited") return apiError(429, "rate_limited", "Too many attempts. Wait a minute.", { retryAfter: 60 });

  // Which player's archives to search: the given username, else the user's linked accounts.
  const { data: accounts, error: accErr } = await admin
    .from("chess_accounts")
    .select("id, username")
    .eq("user_id", userId)
    .eq("platform", "chesscom")
    .order("created_at");
  if (accErr) return apiError(500, "server_error", "Could not load your Chess.com accounts.");
  const candidates = body.data.username
    ? [{ username: body.data.username, accountId: accounts?.find((a) => a.username === body.data.username)?.id ?? null }]
    : (accounts ?? []).map((a) => ({ username: a.username, accountId: a.id as string | null }));
  if (candidates.length === 0) {
    return apiError(400, "bad_request", "Enter the Chess.com username who played this game, or sync your account first.");
  }

  // Already imported: nothing to fetch.
  const { data: existing, error: existingErr } = await admin
    .from("games")
    .select("id")
    .eq("user_id", userId)
    .eq("platform_game_url", url)
    .maybeSingle();
  if (existingErr) return apiError(500, "server_error", "Could not check your games.");
  if (existing) return ok({ imported: 0, gameId: existing.id, duplicate: true });

  const quota = await quotaRemaining(admin, userId);
  if (quota.remaining === 0) {
    return apiError(409, "quota_exhausted", `You have reached your ${quota.quota}-game limit.`, { quotaRemaining: 0 });
  }

  const { data: slot, error: leaseErr } = await admin.rpc("acquire_import_lease", {
    p_user_id: userId,
    p_ttl_seconds: LEASE_TTL_S,
  });
  if (leaseErr) return apiError(500, "server_error", "Import lease unavailable.");
  if (slot === null) {
    return apiError(503, "busy", "Other imports are running. Try again in a few seconds.", { retryAfter: 3 + Math.random() * 4 });
  }

  const started = Date.now();
  try {
    const rate = await hitRateLimit(admin, userId, IMPORT_RATE);
    if (rate === "error") return apiError(500, "server_error", "Rate limiter unavailable.");
    if (rate === "limited") return apiError(429, "rate_limited", "Too many imports this hour. Try again later.", { retryAfter: 600 });

    let scanned = 0;
    for (const c of candidates) {
      const months = (await fetchArchiveMonths(c.username)).slice(-MAX_MONTHS).reverse(); // newest first
      for (const ym of months) {
        if (scanned >= MAX_MONTHS || Date.now() - started > SCAN_BUDGET_MS) break;
        scanned++;
        const res = await fetchMonth(c.username, ym, null);
        if (res.notModified) continue;
        const raw = res.games.find((g) => chessComGameUrl((g as { url?: unknown })?.url) === url);
        if (!raw) continue;

        const n = normalizeChessComGame(raw, c.username);
        if (!n.ok) {
          return apiError(422, "unsupported_game", `That game can't be imported (${n.reason.replace("_", " ")}).`);
        }
        const r = await insertNewGames(admin, userId, c.accountId, [n.game], 1);
        const { data: row } = await admin
          .from("games")
          .select("id")
          .eq("user_id", userId)
          .eq("platform_game_url", url)
          .maybeSingle();
        return ok({ imported: r.inserted, gameId: row?.id ?? null, duplicate: r.inserted === 0, quotaRemaining: quota.remaining - r.inserted });
      }
    }
    const who = candidates.map((c) => c.username).join(" / ");
    return apiError(404, "not_found", `That game is not in ${who}'s last ${MAX_MONTHS} months of Chess.com archives.`);
  } catch (err) {
    if (err instanceof ChessComError) {
      if (err.kind === "not_found") return apiError(404, "not_found", "No Chess.com player with that username.");
      if (err.kind === "rate_limited") {
        return apiError(503, "busy", "Chess.com asked us to slow down. Try again shortly.", { retryAfter: err.retryAfter ?? 10 });
      }
      return apiError(502, "upstream_error", "Chess.com is not responding. Try again in a minute.");
    }
    if (err instanceof QuotaExceededError) {
      return apiError(409, "quota_exhausted", "You have reached your game limit.", { quotaRemaining: 0 });
    }
    console.error("[import/chesscom-link]", err instanceof Error ? err.message : err);
    return apiError(500, "server_error", "Import failed.");
  } finally {
    try {
      const { error } = await admin.rpc("release_import_lease", { p_slot: slot, p_user_id: userId });
      if (error) console.error("[import/chesscom-link] lease release failed", { slot, error: error.message });
    } catch (error) {
      console.error("[import/chesscom-link] lease release threw", { slot, error: error instanceof Error ? error.message : error });
    }
  }
}
