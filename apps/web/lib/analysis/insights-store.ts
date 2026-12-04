import "server-only";
import { DETECTOR_VERSION, type PuzzleCandidate, type TacticEvent, aggregateWeaknesses } from "@chessus/core";
import type { AdminClient } from "@/lib/supabase/admin";
import { fetchAllPages } from "@/lib/supabase/pages";

/**
 * Replaces one game's tactic events (all detector versions) with a fresh detector run, atomically:
 * the replace_game_tactic_events RPC deletes and inserts in one transaction (service role only).
 */
export async function replaceTacticEvents(admin: AdminClient, userId: string, gameId: string, events: TacticEvent[]) {
  const { error } = await admin.rpc("replace_game_tactic_events", {
    p_user_id: userId,
    p_game_id: gameId,
    p_events: events.map((e) => ({
      ply: e.ply,
      motif: e.motif,
      role: e.role,
      eval_swing: e.evalSwing,
      detector_version: DETECTOR_VERSION,
    })),
  });
  if (error) throw new Error(`replace_game_tactic_events failed: ${error.message}`);
}

/**
 * Recomputes every weakness_scores row of one user.
 * Opportunities = analyzed games that have a game_analysis.summary (saved by the Day-5+ pipeline,
 * so their tactic events exist); older analyses would only dilute the miss rates.
 */
export async function recomputeWeaknesses(admin: AdminClient, userId: string, now = new Date()) {
  const [games, analysed, events] = await Promise.all([
    fetchAllPages((from, to) =>
      admin
        .from("games")
        .select("id, played_at")
        .eq("user_id", userId)
        .eq("analysis_status", "done")
        .order("id")
        .range(from, to),
    ),
    fetchAllPages((from, to) =>
      admin
        .from("game_analysis")
        .select("game_id")
        .eq("user_id", userId)
        .not("summary", "is", null)
        .order("game_id")
        .range(from, to),
    ),
    fetchAllPages((from, to) =>
      admin
        .from("tactic_events")
        .select("game_id, motif, role, eval_swing")
        .eq("user_id", userId)
        .order("id")
        .range(from, to),
    ),
  ]);
  const withSummary = new Set(analysed.map((a) => a.game_id));
  const scores = aggregateWeaknesses(
    games.filter((g) => withSummary.has(g.id)).map((g) => ({ gameId: g.id, playedAt: g.played_at })),
    events.map((e) => ({ gameId: e.game_id, motif: e.motif, role: e.role, evalSwing: e.eval_swing })),
    now,
  );
  const { error } = await admin.from("weakness_scores").upsert(
    scores.map((s) => ({
      user_id: userId,
      motif: s.motif,
      opportunities: s.opportunities,
      misses: s.misses,
      events: s.events,
      found: s.found,
      severity: s.severity,
      decayed_rate: s.decayedRate,
      shrunk_score: s.shrunkScore,
      confidence: s.confidence,
    })),
    { onConflict: "user_id,motif" },
  );
  if (error) throw new Error(`weakness_scores upsert failed: ${error.message}`);
  return scores;
}

/**
 * Makes the game's puzzles match a fresh extraction. Upsert on (game_id, ply) keeps the row id of a
 * puzzle that still exists, so its puzzle_reviews history survives a re-analysis; puzzles whose ply
 * no longer qualifies are deleted (their reviews cascade).
 */
export async function replaceGamePuzzles(admin: AdminClient, userId: string, gameId: string, puzzles: PuzzleCandidate[]) {
  if (puzzles.length > 0) {
    const { error } = await admin.from("puzzles").upsert(
      puzzles.map((p) => ({
        user_id: userId,
        game_id: gameId,
        ply: p.ply,
        fen: p.fen,
        setup_move: p.setupMove,
        solution: p.solution,
        motif: p.motif,
        played_move: p.playedMove,
        win_swing: p.winSwing,
      })),
      { onConflict: "game_id,ply" },
    );
    if (error) throw new Error(`puzzles upsert failed: ${error.message}`);
  }
  let stale = admin.from("puzzles").delete().eq("game_id", gameId).eq("user_id", userId);
  if (puzzles.length > 0) stale = stale.not("ply", "in", `(${puzzles.map((p) => p.ply).join(",")})`);
  const { error } = await stale;
  if (error) throw new Error(`stale puzzles delete failed: ${error.message}`);
}
