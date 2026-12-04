import { CACHE_LOOKUP_MAX, ENGINE_ID, type AnalysisDepth } from "./config";
import { normalizeFen, sideToMove } from "./fen";
import type { GamePosition } from "./positions";
import { encodeEval } from "@chessus/core";
import type { StockfishEngine } from "@/lib/engine/stockfish";
import type { AnalysisView } from "./view";

export interface RunProgress {
  done: number;
  total: number;
  cacheHits: number;
  engineRuns: number;
}

export interface EngineSubmission {
  engineId: typeof ENGINE_ID;
  depth: AnalysisDepth;
  evals: number[];
  bestMoves: (string | null)[];
  pvs: (string[] | null)[];
}

export class AnalysisCancelled extends Error {
  constructor() {
    super("Analysis cancelled");
    this.name = "AnalysisCancelled";
  }
}

interface CacheHit {
  eval: number;
  bestMove: string | null;
  depth: number;
}

/** Asks the server for cached evals, in chunks of CACHE_LOOKUP_MAX unique positions. */
export async function lookupCache(fens: string[], depth: AnalysisDepth): Promise<Map<string, CacheHit>> {
  const unique = [...new Set(fens.map(normalizeFen))];
  const out = new Map<string, CacheHit>();
  for (let i = 0; i < unique.length; i += CACHE_LOOKUP_MAX) {
    const res = await fetch("/api/analysis/cache-lookup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fens: unique.slice(i, i + CACHE_LOOKUP_MAX), depth, engineId: ENGINE_ID }),
    });
    if (!res.ok) continue; // a cache failure only costs time: the engine fills the gaps
    const json = (await res.json()) as { results?: Record<string, CacheHit> };
    for (const [fen, hit] of Object.entries(json.results ?? {})) out.set(fen, hit);
  }
  return out;
}

/**
 * Evaluates every position: terminal positions locally, cache hits from the server,
 * the rest with Stockfish in the browser (one at a time, newest-cached-first is irrelevant here).
 */
export async function runAnalysis(opts: {
  positions: GamePosition[];
  depth: AnalysisDepth;
  engine: StockfishEngine;
  isCancelled: () => boolean;
  onProgress: (p: RunProgress) => void;
}): Promise<EngineSubmission> {
  const { positions, depth, engine, isCancelled, onProgress } = opts;
  const cache = await lookupCache(
    positions.filter((p) => !p.terminal).map((p) => p.fen),
    depth,
  );
  if (isCancelled()) throw new AnalysisCancelled();

  const evals: number[] = [];
  const bestMoves: (string | null)[] = [];
  const pvs: (string[] | null)[] = [];
  const progress: RunProgress = { done: 0, total: positions.length, cacheHits: 0, engineRuns: 0 };
  await engine.newGame();

  for (const p of positions) {
    if (isCancelled()) throw new AnalysisCancelled();
    const stm = sideToMove(p.fen);
    if (p.terminal) {
      evals.push(p.terminal === "checkmate" ? encodeEval({ cp: null, mate: 0 }, stm) : 0);
      bestMoves.push(null);
      pvs.push(null);
    } else {
      const hit = cache.get(normalizeFen(p.fen));
      if (hit?.bestMove) {
        evals.push(hit.eval);
        bestMoves.push(hit.bestMove);
        pvs.push(null);
        progress.cacheHits++;
      } else {
        const r = await engine.evaluatePosition(p.fen, { depth });
        if (isCancelled()) throw new AnalysisCancelled();
        if (!r.bestMove) throw new Error(`Engine returned no move at ply ${p.ply}`);
        evals.push(encodeEval({ cp: r.cp, mate: r.mate }, stm));
        bestMoves.push(r.bestMove);
        pvs.push(r.pv.slice(0, 10));
        progress.engineRuns++;
      }
    }
    progress.done++;
    onProgress({ ...progress });
  }
  return { engineId: ENGINE_ID, depth, evals, bestMoves, pvs };
}

/** Sends an engine run to /api/analysis/save; returns the server-validated analysis or throws. */
export async function saveAnalysis(gameId: string, sub: EngineSubmission): Promise<AnalysisView> {
  const res = await fetch("/api/analysis/save", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ gameId, ...sub }),
  });
  const json = (await res.json().catch(() => ({}))) as { analysis?: AnalysisView; error?: { message?: string } };
  if (!res.ok || !json.analysis) throw new Error(json.error?.message ?? `Save failed (${res.status})`);
  return json.analysis;
}
