import { z } from "zod";
import { explainPuzzle } from "@chessus/core";
import { apiError, ok, requireUser } from "@/lib/api/http";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";

/** ~13 ms of CPU per call (chess.js replay + motif analysis), so it is rate limited. */
const RATE = { bucket: "puzzle_explanation", windowSeconds: 3600, max: 600 };

const paramsSchema = z.object({ id: z.uuid() });

/**
 * Plain-English explanation of one of the user's puzzles, computed on demand.
 * /puzzles used to compute explanations for every listed puzzle on every page load (up to 100);
 * now the trainer asks for the one being shown. The engine still runs only on the server.
 * Ownership comes from RLS plus an explicit user_id filter: another user's id is a 404.
 * Not cached: re-analysing a game can rewrite its puzzles.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const parsed = paramsSchema.safeParse(await params);
  if (!parsed.success) return apiError(400, "bad_request", "Invalid puzzle id.");

  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const userId = auth.user.id;

  const [{ data: puzzle, error: pErr }, { data: allowed, error: rlErr }] = await Promise.all([
    auth.supabase
      .from("puzzles")
      .select("fen, setup_move, solution, played_move, motif, win_swing")
      .eq("id", parsed.data.id)
      .eq("user_id", userId)
      .maybeSingle(),
    createAdminClient().rpc("hit_rate_limit", {
      p_user_id: userId,
      p_bucket: RATE.bucket,
      p_window_seconds: RATE.windowSeconds,
      p_max: RATE.max,
    }),
  ]);
  if (rlErr) return apiError(500, "server_error", "Rate limiter unavailable.");
  if (!allowed) return apiError(429, "rate_limited", "Too many requests. Take a break.", { retryAfter: 600 });
  if (pErr) return apiError(500, "server_error", "Could not load the puzzle.");
  if (!puzzle) return apiError(404, "not_found", "Puzzle not found.");

  try {
    const explanation = explainPuzzle({
      fen: puzzle.fen,
      setupMove: puzzle.setup_move,
      solution: puzzle.solution,
      playedMove: puzzle.played_move,
      motif: puzzle.motif,
      winSwing: puzzle.win_swing,
    });
    return ok({ explanation });
  } catch {
    // A malformed stored puzzle: same error envelope as every other failure, no internals.
    return apiError(500, "server_error", "Could not explain this puzzle.");
  }
}
