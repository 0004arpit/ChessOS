import { z } from "zod";
import { apiError, ok, readJson, requireUser } from "@/lib/api/http";
import { IMPORT_BURST, IMPORT_RATE, hitRateLimit } from "@/lib/api/rate-limit";
import { ChessComError, fetchArchiveMonths, fetchMonth, fetchPlayer } from "@/lib/chesscom/client";
import { IMPORT_TIME_CLASSES } from "@/lib/chesscom/import-options";
import { isMonthSealed } from "@/lib/chesscom/months";
import { chessComUsernameSchema, normalizeChessComGame } from "@/lib/chesscom/normalize";
import { QuotaExceededError, insertNewGames, quotaRemaining } from "@/lib/games/store";
import type { NormalizedGame } from "@/lib/games/normalize";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const maxDuration = 60;

const MAX_MONTHS = 3;
const LEASE_TTL_S = 90; // > maxDuration, so a crashed function's slot frees itself
const TIME_BUDGET_MS = 40_000; // stop starting new months after this; the client calls again
/** RATE is charged only once a lease is held, so "busy" retries don't use up the hourly allowance;
 *  BURST is a cheap guard against hammering the lease while waiting (the client retries every ~3-8 s). */
const RATE = IMPORT_RATE;
const BURST = IMPORT_BURST;

const yearMonth = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
const bodySchema = z.object({
  username: chessComUsernameSchema,
  /** Specific months to sync; default = the newest MAX_MONTHS archives. */
  months: z.array(yearMonth).min(1).max(MAX_MONTHS).optional(),
  /** Import at most this many new games in this call (newest first). */
  maxGames: z.number().int().min(1).max(1500).optional(),
  /** Only import games of these time classes. */
  timeClasses: z.array(z.enum(IMPORT_TIME_CLASSES)).min(1).max(4).optional(),
});


export async function POST(request: Request) {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const userId = auth.user.id; // the ONLY source of user_id for service-role writes below

  const body = await readJson(request, bodySchema, 4096);
  if ("error" in body) return body.error;
  const { username, maxGames } = body.data;
  const timeClasses = body.data.timeClasses ? new Set<string>(body.data.timeClasses) : null;

  const admin = createAdminClient();
  const burst = await hitRateLimit(admin, userId, BURST);
  if (burst === "error") return apiError(500, "server_error", "Rate limiter unavailable.");
  if (burst === "limited") return apiError(429, "rate_limited", "Too many attempts. Wait a minute.", { retryAfter: 60 });

  let quota = await quotaRemaining(admin, userId);
  if (quota.remaining === 0) {
    return apiError(409, "quota_exhausted", `You have reached your ${quota.quota}-game limit.`, { quotaRemaining: 0 });
  }

  const { data: slot, error: leaseErr } = await admin.rpc("acquire_import_lease", {
    p_user_id: userId,
    p_ttl_seconds: LEASE_TTL_S,
  });
  if (leaseErr) return apiError(500, "server_error", "Import lease unavailable.");
  if (slot === null) {
    return apiError(503, "busy", "Other imports are running. Retrying shortly…", { retryAfter: 3 + Math.random() * 4 });
  }

  const started = Date.now();
  try {
    const rate = await hitRateLimit(admin, userId, RATE);
    if (rate === "error") return apiError(500, "server_error", "Rate limiter unavailable.");
    if (rate === "limited") {
      return apiError(429, "rate_limited", "Too many imports this hour. Try again later.", { retryAfter: 600 });
    }

    await fetchPlayer(username);

    // Link the account (idempotent). The DB trigger caps users at 2 accounts.
    let { data: account } = await admin
      .from("chess_accounts")
      .select("id")
      .eq("user_id", userId)
      .eq("platform", "chesscom")
      .eq("username", username)
      .maybeSingle();
    if (!account) {
      const ins = await admin
        .from("chess_accounts")
        .insert({ user_id: userId, platform: "chesscom", username })
        .select("id")
        .single();
      if (ins.error?.code === "53400") {
        return apiError(409, "account_limit", "You can link at most 2 Chess.com usernames.");
      }
      if (ins.error?.code === "23505") {
        // Lost a race with a concurrent request linking the same name.
        account = (
          await admin
            .from("chess_accounts")
            .select("id")
            .eq("user_id", userId)
            .eq("platform", "chesscom")
            .eq("username", username)
            .single()
        ).data;
      } else if (ins.error) {
        throw new Error(`link account failed: ${ins.error.message}`);
      } else {
        account = ins.data;
      }
    }
    if (!account) throw new Error("account missing after link");
    const accountId = account.id;

    const available = await fetchArchiveMonths(username);
    const wanted = body.data.months
      ? [...new Set(body.data.months)].filter((m) => available.includes(m))
      : available.slice(-MAX_MONTHS);
    const months = wanted.sort().reverse(); // newest first: the quota cuts the oldest games

    const { data: known } = await admin
      .from("archive_months")
      .select("year_month, etag, status")
      .eq("account_id", accountId)
      .eq("user_id", userId)
      .in("year_month", months.length ? months : ["0000-01"]);
    const byMonth = new Map((known ?? []).map((r) => [r.year_month, r]));

    const now = new Date();
    let imported = 0;
    let skipped = 0;
    let filtered = 0;
    let beyondLimit = 0;
    let monthsSynced = 0;
    let monthsUnchanged = 0;
    let limitReached = false;
    const pending: string[] = [];

    for (const ym of months) {
      const row = byMonth.get(ym);
      // A closed month that was fully imported never changes: don't even ask Chess.com.
      if (row?.status === "complete" && isMonthSealed(ym, now)) {
        monthsUnchanged++;
        continue;
      }
      if (maxGames !== undefined && imported >= maxGames) {
        // The requested count is reached: stop here, nothing is pending for this request.
        limitReached = true;
        break;
      }
      if (Date.now() - started > TIME_BUDGET_MS || quota.remaining === 0) {
        pending.push(ym);
        continue;
      }

      const useEtag = row && (row.status === "complete" || row.status === "partial") ? row.etag : null;
      const res = await fetchMonth(username, ym, useEtag);
      const fetchedAt = new Date().toISOString();
      if (res.notModified) {
        monthsUnchanged++;
        await admin
          .from("archive_months")
          .update({ last_fetched_at: fetchedAt, status: isMonthSealed(ym, now) ? "complete" : "partial" })
          .eq("account_id", accountId)
          .eq("year_month", ym)
          .eq("user_id", userId);
        continue;
      }

      const games: NormalizedGame[] = [];
      let monthFiltered = 0;
      for (const raw of res.games) {
        const n = normalizeChessComGame(raw, username);
        if (!n.ok) skipped++;
        else if (timeClasses && !timeClasses.has(n.game.time_class)) monthFiltered++;
        else games.push(n.game);
      }
      filtered += monthFiltered;
      // Never import more than maxGames in total, nor more than the quota allows.
      const budget = maxGames !== undefined ? Math.min(quota.remaining, maxGames - imported) : quota.remaining;
      const r = await insertNewGames(admin, userId, accountId, games, budget);
      imported += r.inserted;
      // Games left out only because of maxGames are not "skipped": a later sync can still import them.
      const cutByCount = maxGames !== undefined && budget < quota.remaining;
      skipped += r.duplicates + (cutByCount ? 0 : r.overQuota);
      if (cutByCount) beyondLimit += r.overQuota;
      quota = { ...quota, used: quota.used + r.inserted, remaining: Math.max(0, quota.remaining - r.inserted) };
      monthsSynced++;
      if (maxGames !== undefined && imported >= maxGames) limitReached = true;

      // Only trust the ETag (and "complete") when every game of the month was stored: a month cut
      // by the quota / maxGames, or filtered by time class, stays partial with no ETag so a later
      // sync fetches it again and imports the rest.
      const truncated = r.overQuota > 0 || monthFiltered > 0;
      const { error: amErr } = await admin.from("archive_months").upsert(
        {
          account_id: accountId,
          user_id: userId,
          year_month: ym,
          etag: truncated ? null : (res.etag?.slice(0, 200) ?? null),
          // Sealed only 48 h after month end (late games); until then keep the ETag and re-check.
          status: !truncated && isMonthSealed(ym, now) ? "complete" : "partial",
          game_count: games.length,
          last_fetched_at: fetchedAt,
        },
        { onConflict: "account_id,year_month" },
      );
      if (amErr) throw new Error(`archive_months upsert failed: ${amErr.message}`);
    }

    await admin
      .from("chess_accounts")
      .update({ last_synced_at: new Date().toISOString() })
      .eq("id", accountId)
      .eq("user_id", userId);

    return ok({
      imported,
      skipped,
      filtered,
      beyondLimit,
      limitReached,
      quotaRemaining: quota.remaining,
      monthsSynced,
      monthsUnchanged,
      pendingMonths: limitReached ? [] : pending,
      accountId,
    });
  } catch (err) {
    if (err instanceof ChessComError) {
      if (err.kind === "not_found") return apiError(404, "not_found", "No Chess.com player with that username.");
      if (err.kind === "rate_limited") {
        return apiError(503, "busy", "Chess.com asked us to slow down. Retrying shortly…", {
          retryAfter: err.retryAfter ?? 10,
        });
      }
      return apiError(502, "upstream_error", "Chess.com is not responding. Try again in a minute.");
    }
    if (err instanceof QuotaExceededError) {
      return apiError(409, "quota_exhausted", "You have reached your game limit.", { quotaRemaining: 0 });
    }
    console.error("[import/chesscom]", err instanceof Error ? err.message : err);
    return apiError(500, "server_error", "Import failed.");
  } finally {
    // Never let a failed release mask the response; an unreleased lease expires after LEASE_TTL_S.
    try {
      const { error } = await admin.rpc("release_import_lease", { p_slot: slot, p_user_id: userId });
      if (error) console.error("[import/chesscom] lease release failed", { slot, error: error.message });
    } catch (error) {
      console.error("[import/chesscom] lease release threw", { slot, error: error instanceof Error ? error.message : error });
    }
  }
}
