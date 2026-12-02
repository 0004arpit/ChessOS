import { z } from "zod";
import { apiError, ok, readJson, requireUser } from "@/lib/api/http";
import { type RateLimit, hitRateLimit } from "@/lib/api/rate-limit";
import { QuotaExceededError, insertNewGames, quotaRemaining } from "@/lib/games/store";
import { MAX_UPLOAD_GAMES, parsePgnUpload, splitPgn } from "@/lib/games/pgn-upload";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const maxDuration = 30;

const MAX_PGN_BYTES = 1_000_000;
const RATE: RateLimit = { bucket: "pgn_upload", windowSeconds: 3600, max: 30 };

const bodySchema = z.object({
  pgn: z.string().min(1).max(MAX_PGN_BYTES),
  color: z.enum(["white", "black", "auto"]).default("auto"),
});

export async function POST(request: Request) {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const userId = auth.user.id;

  const body = await readJson(request, bodySchema, MAX_PGN_BYTES + 1024);
  if ("error" in body) return body.error;

  // Charge the rate limit BEFORE any PGN parsing (SEC-01), so parsing work is always throttled.
  const admin = createAdminClient();
  const rl = await hitRateLimit(admin, userId, RATE);
  if (rl === "error") return apiError(500, "server_error", "Rate limiter unavailable.");
  if (rl === "limited") return apiError(429, "rate_limited", "Too many uploads this hour.", { retryAfter: 600 });

  if (splitPgn(body.data.pgn).length > MAX_UPLOAD_GAMES) {
    return apiError(413, "payload_too_large", `Upload at most ${MAX_UPLOAD_GAMES} games at a time.`);
  }

  const quota = await quotaRemaining(admin, userId);
  if (quota.remaining === 0) {
    return apiError(409, "quota_exhausted", `You have reached your ${quota.quota}-game limit.`, { quotaRemaining: 0 });
  }

  const { data: accounts } = await admin.from("chess_accounts").select("username").eq("user_id", userId);
  const parsed = parsePgnUpload(body.data.pgn, {
    color: body.data.color,
    knownUsernames: (accounts ?? []).map((a) => a.username),
  });

  try {
    const r = await insertNewGames(admin, userId, null, parsed.games, quota.remaining);
    return ok({
      imported: r.inserted,
      skipped: parsed.errors.length + parsed.duplicatesInFile + r.duplicates + r.overQuota,
      duplicates: parsed.duplicatesInFile + r.duplicates,
      overQuota: r.overQuota,
      errors: parsed.errors.slice(0, 20),
      quotaRemaining: Math.max(0, quota.remaining - r.inserted),
    });
  } catch (err) {
    if (err instanceof QuotaExceededError) {
      return apiError(409, "quota_exhausted", "You have reached your game limit.", { quotaRemaining: 0 });
    }
    console.error("[import/pgn]", err instanceof Error ? err.message : err);
    return apiError(500, "server_error", "Upload failed.");
  }
}
