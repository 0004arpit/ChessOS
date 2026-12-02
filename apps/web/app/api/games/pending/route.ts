import { apiError, ok, requireUser } from "@/lib/api/http";
import { GAMES_PENDING_RATE, hitRateLimit } from "@/lib/api/rate-limit";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";

const MAX_LIMIT = 20;
const DEFAULT_LIMIT = 10;

/** `?limit=` clamped to 1..20; anything unparsable means the default (10). */
function parseLimit(raw: string | null): number {
  const n = raw === null || raw.trim() === "" ? NaN : Number(raw);
  if (!Number.isFinite(n)) return DEFAULT_LIMIT;
  return Math.min(MAX_LIMIT, Math.max(1, Math.floor(n)));
}

/**
 * The user's newest not-yet-analyzed games, with their PGN, for the browser batch analyzer.
 * Read with the user's own client (RLS) and also filtered by their id explicitly.
 * The per-user rate limit (SEC-07) is the only admin-client call.
 */
export async function GET(request: Request) {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const limit = parseLimit(new URL(request.url).searchParams.get("limit"));

  // SEC-07: rate-limited per user. The counter is a service-role table, so only the limiter RPC
  // uses the admin client; the games read below still runs as the user (RLS).
  const rl = await hitRateLimit(createAdminClient(), auth.user.id, GAMES_PENDING_RATE);
  if (rl === "error") return apiError(500, "server_error", "Rate limiter unavailable.");
  if (rl === "limited") return apiError(429, "rate_limited", "Too many requests. Try again later.", { retryAfter: 600 });

  const { data, error } = await auth.supabase
    .from("games")
    .select("id, pgn, user_color, white_username, black_username")
    .eq("user_id", auth.user.id)
    .eq("analysis_status", "pending")
    .order("played_at", { ascending: false })
    .limit(limit);
  if (error) return apiError(500, "server_error", "Could not load your pending games.");

  return ok({
    limit,
    games: (data ?? []).map((g) => ({
      id: g.id,
      pgn: g.pgn,
      userColor: g.user_color,
      opponent: (g.user_color === "white" ? g.black_username : g.white_username) ?? "Opponent",
    })),
  });
}
