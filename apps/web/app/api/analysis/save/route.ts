import { apiError, ok, readJson, requireUser } from "@/lib/api/http";
import { fenKey } from "@/lib/analysis/fen";
import { replayPgn } from "@/lib/analysis/positions";
import { analysisSubmissionSchema, validateSubmission } from "@/lib/analysis/submission";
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
    .select("id, pgn, ply_count")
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
  const { evals, bestMoves, classes, report, critical } = v.value;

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

  // Per-user position cache, written AS THE USER (RLS: owner_id = auth.uid()).
  // Deduped by key: a repeated position may appear twice in one game.
  const cacheRows = new Map<number, { owner_id: string; fen_key: number; engine_id: string; depth: number; eval: number; best_move: string }>();
  positions.forEach((p, i) => {
    const bm = bestMoves[i];
    if (!bm) return;
    const key = fenKey(p.fen);
    cacheRows.set(key, { owner_id: userId, fen_key: key, engine_id: sub.engineId, depth: sub.depth, eval: evals[i]!, best_move: bm });
  });
  const { error: cacheErr } = await auth.supabase
    .from("position_cache")
    .upsert([...cacheRows.values()], { onConflict: "owner_id,fen_key,engine_id,depth" });
  if (cacheErr) console.warn("[analysis/save] position_cache upsert failed:", cacheErr.message);

  return ok({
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
