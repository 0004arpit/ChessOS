import { detectTactics, extractPuzzles } from "@chessos/core";
import { apiError, ok, readJson, requireUser } from "@/lib/api/http";
import { fenKey } from "@/lib/analysis/fen";
import { recomputeWeaknesses, replaceGamePuzzles, replaceTacticEvents } from "@/lib/analysis/insights-store";
import { replayPgn } from "@/lib/analysis/positions";
import { analysisSubmissionSchema, validateSubmission } from "@/lib/analysis/submission";
import { summaryFromReport } from "@/lib/analysis/summary";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";

const RATE = { bucket: "analysis_save", windowSeconds: 86_400, max: 300 };

/**
 * Persists a browser-computed analysis. Nothing in the payload is trusted:
 * ownership comes from RLS on the user's client, positions from the server's own replay of
 * the stored PGN, best moves are checked with chess.js, and classes/accuracy are recomputed.
 */
export async function POST(request: Request) {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const userId = auth.user.id;

  const body = await readJson(request, analysisSubmissionSchema, 512 * 1024);
  if ("error" in body) return body.error;
  const sub = body.data;

  // RLS: only returns the game if this user owns it.
  const { data: game, error: gErr } = await auth.supabase
    .from("games")
    .select("id, pgn, ply_count, user_color")
    .eq("id", sub.gameId)
    .maybeSingle();
  if (gErr) return apiError(500, "server_error", "Could not load the game.");
  if (!game) return apiError(404, "not_found", "Game not found.");

  const admin = createAdminClient();
  const { data: allowed, error: rlErr } = await admin.rpc("hit_rate_limit", {
    p_user_id: userId,
    p_bucket: RATE.bucket,
    p_window_seconds: RATE.windowSeconds,
    p_max: RATE.max,
  });
  if (rlErr) return apiError(500, "server_error", "Rate limiter unavailable.");
  if (!allowed) return apiError(429, "rate_limited", "Daily analysis limit reached.", { retryAfter: 3600 });

  let positions;
  try {
    positions = replayPgn(game.pgn).positions;
  } catch {
    return apiError(500, "server_error", "Stored game could not be replayed.");
  }
  if (positions.length !== game.ply_count + 1) return apiError(500, "server_error", "Stored ply count mismatch.");

  const v = validateSubmission(positions, sub);
  if (!v.ok) return apiError(400, "bad_request", `Analysis rejected: ${v.message}.`);
  const { evals, bestMoves, classes, report, critical, bookPlies, opening } = v.value;

  const row = {
    game_id: game.id,
    user_id: userId,
    engine_id: sub.engineId,
    depth: sub.depth,
    evals,
    best_moves: bestMoves.map((m) => m ?? ""), // "" = no move (terminal position)
    classes,
    accuracy_white: report.white.accuracy,
    accuracy_black: report.black.accuracy,
    critical: JSON.parse(JSON.stringify(critical)),
    summary: JSON.parse(JSON.stringify(summaryFromReport(report, bookPlies, opening))),
    created_at: new Date().toISOString(),
  };
  const { error: saveErr } = await admin.from("game_analysis").upsert(row, { onConflict: "game_id" });
  if (saveErr) {
    console.error("[analysis/save]", saveErr.message);
    return apiError(500, "server_error", "Could not save the analysis.");
  }
  const { error: statusErr } = await admin
    .from("games")
    .update({ analysis_status: "done" })
    .eq("id", game.id)
    .eq("user_id", userId);
  if (statusErr) {
    console.error("[analysis/save] analysis_status update failed:", statusErr.message);
    return apiError(500, "server_error", "Analysis saved, but the game status could not be updated. Try again.");
  }

  // Per-user position cache. Clients can't write position_cache any more (SEC-03): it is written
  // here with the service role, owner_id strictly from requireUser(), bounded by this route's
  // validation (<= 2001 positions per game) and its daily rate limit.
  // Deduped by key: a repeated position may appear twice in one game.
  const cacheRows = new Map<number, { owner_id: string; fen_key: number; engine_id: string; depth: number; eval: number; best_move: string }>();
  positions.forEach((p, i) => {
    const bm = bestMoves[i];
    if (!bm) return;
    const key = fenKey(p.fen);
    cacheRows.set(key, { owner_id: userId, fen_key: key, engine_id: sub.engineId, depth: sub.depth, eval: evals[i]!, best_move: bm });
  });
  const { error: cacheErr } = await admin
    .from("position_cache")
    .upsert([...cacheRows.values()], { onConflict: "owner_id,fen_key,engine_id,depth" });
  if (cacheErr) console.warn("[analysis/save] position_cache upsert failed:", cacheErr.message);

  // Tactic events for the user's own moves, the user's whole weakness profile, and puzzles from
  // the user's mistakes. The analysis itself is already saved: a failure here is logged and
  // reported, not fatal, and the next save of any game recomputes the profile from scratch.
  // PVs come from the client: extractPuzzles keeps only the legal prefix (chess.js).
  let insights: "updated" | "failed" = "updated";
  let puzzles = 0;
  try {
    const side = game.user_color === "white" ? "w" : "b";
    const detectInput = {
      fens: positions.map((p) => p.fen),
      playedMoves: positions.slice(1).map((p) => p.uci!),
      evals,
      bestMoves,
      plies: report.plies,
      side,
    } as const;
    const events = detectTactics(detectInput);
    await replaceTacticEvents(admin, userId, game.id, events);
    await recomputeWeaknesses(admin, userId);
    const candidates = extractPuzzles({ ...detectInput, pvs: sub.pvs, events });
    await replaceGamePuzzles(admin, userId, game.id, candidates);
    puzzles = candidates.length;
  } catch (err) {
    insights = "failed";
    console.error("[analysis/save] insights update failed:", err instanceof Error ? err.message : err);
  }

  return ok({
    insights,
    puzzles,
    analysis: {
      engineId: row.engine_id,
      depth: row.depth,
      evals,
      bestMoves,
      classes,
      accuracyWhite: row.accuracy_white,
      accuracyBlack: row.accuracy_black,
      critical,
    },
    cached: cacheErr ? 0 : cacheRows.size,
  });
}
