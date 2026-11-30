import "server-only";
import { DETECTOR_VERSION, type TacticEvent, aggregateWeaknesses } from "@chessos/core";
import type { AdminClient } from "@/lib/supabase/admin";
import { fetchAllPages } from "@/lib/supabase/pages";

/** Replaces one game's tactic events (all detector versions) with a fresh detector run. */
export async function replaceTacticEvents(admin: AdminClient, userId: string, gameId: string, events: TacticEvent[]) {
  const del = await admin.from("tactic_events").delete().eq("game_id", gameId).eq("user_id", userId);
  if (del.error) throw new Error(`tactic_events delete failed: ${del.error.message}`);
  if (events.length === 0) return;
  const ins = await admin.from("tactic_events").insert(
    events.map((e) => ({
      user_id: userId,
      game_id: gameId,
      ply: e.ply,
      motif: e.motif,
      role: e.role,
      eval_swing: e.evalSwing,
      detector_version: DETECTOR_VERSION,
    })),
  );
  if (ins.error) throw new Error(`tactic_events insert failed: ${ins.error.message}`);
}

/** Recomputes every weakness_scores row of one user from their analyzed games and events. */
export async function recomputeWeaknesses(admin: AdminClient, userId: string, now = new Date()) {
  const games = await fetchAllPages((from, to) =>
    admin
      .from("games")
      .select("id, played_at")
      .eq("user_id", userId)
      .eq("analysis_status", "done")
      .order("id")
      .range(from, to),
  );
  const events = await fetchAllPages((from, to) =>
    admin
      .from("tactic_events")
      .select("game_id, motif, eval_swing")
      .eq("user_id", userId)
      .order("id")
      .range(from, to),
  );
  const scores = aggregateWeaknesses(
    games.map((g) => ({ gameId: g.id, playedAt: g.played_at })),
    events.map((e) => ({ gameId: e.game_id, motif: e.motif, evalSwing: e.eval_swing })),
    now,
  );
  const { error } = await admin.from("weakness_scores").upsert(
    scores.map((s) => ({
      user_id: userId,
      motif: s.motif,
      opportunities: s.opportunities,
      misses: s.misses,
      events: s.events,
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
