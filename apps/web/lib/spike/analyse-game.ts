import { Chess } from "chess.js";
import { type StockfishEngine, type UciScore, toWhitePov } from "@/lib/engine/stockfish";

export interface Position {
  ply: number; // 0 = start position
  san: string | null; // move that led here
  fen: string;
}

export interface PlyEval extends Position {
  eval: UciScore; // White's point of view
  bestMove: string | null;
  ms: number;
}

export interface RunResult {
  depth: number;
  positions: number;
  totalMs: number;
  avgMsPerPly: number;
  maxMsPerPly: number;
  evals: PlyEval[];
  aborted: boolean;
}

/** Every position in the game, including the start position, validated by chess.js. */
export function positionsFromPgn(pgn: string): Position[] {
  const chess = new Chess();
  chess.loadPgn(pgn); // throws on an illegal move
  const moves = chess.history({ verbose: true });
  const first = moves[0];
  if (!first) return [{ ply: 0, san: null, fen: chess.fen() }];
  return [
    { ply: 0, san: null, fen: first.before },
    ...moves.map((m, i) => ({ ply: i + 1, san: m.san, fen: m.after })),
  ];
}

/** Analyses each position sequentially at a fixed depth and times the whole run. */
export async function analyseGame(
  engine: StockfishEngine,
  positions: Position[],
  depth: number,
  opts: { onProgress?: (done: number, last: PlyEval) => void; shouldStop?: () => boolean } = {},
): Promise<RunResult> {
  await engine.newGame();
  const evals: PlyEval[] = [];
  const t0 = performance.now();
  let aborted = false;
  for (const pos of positions) {
    if (opts.shouldStop?.()) {
      aborted = true;
      break;
    }
    const s = performance.now();
    const r = await engine.analyse(pos.fen, depth);
    const ms = performance.now() - s;
    const stm = pos.fen.split(" ")[1] === "b" ? "b" : "w";
    const pe: PlyEval = { ...pos, eval: toWhitePov(r.score, stm), bestMove: r.bestMove, ms };
    evals.push(pe);
    opts.onProgress?.(evals.length, pe);
  }
  const totalMs = performance.now() - t0;
  return {
    depth,
    positions: evals.length,
    totalMs,
    avgMsPerPly: evals.length ? totalMs / evals.length : 0,
    maxMsPerPly: evals.reduce((m, e) => Math.max(m, e.ms), 0),
    evals,
    aborted,
  };
}
