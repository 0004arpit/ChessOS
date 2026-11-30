/**
 * Game-report math: eval encoding, win probability, move classification, ACPL and accuracy.
 * Pure functions only (no chess rules here: callers pass UCI strings and side to move).
 *
 * Eval encoding (matches the DB: game_analysis.evals / position_cache.eval, smallint):
 *   - centipawns from WHITE's point of view, clamped to +-EVAL_CP_LIMIT
 *   - mate = sign * (MATE_BASE - pliesToMate); sign > 0 means White mates.
 *     |eval| >= MATE_THRESHOLD is a mate score. Checkmate on the board = +-MATE_BASE.
 */
import { winPercent } from "./win";

export const MATE_BASE = 32000;
export const MATE_THRESHOLD = 30000; // MATE_BASE - max plies (2000)
export const EVAL_CP_LIMIT = 10000;
/** Evals are clamped to +-1000 cp before CPL and win% (as Lichess does), so mates don't distort ACPL. */
export const CPL_CLAMP = 1000;

export type Side = "w" | "b";

/** Engine score from WHITE's point of view: exactly one of cp / mate is set. */
export interface WhitePovScore {
  cp: number | null;
  /**
   * Moves (not plies) to mate: > 0 = White mates, < 0 = Black mates.
   * 0 = the side to move is checkmated (needs sideToMove to know who).
   */
  mate: number | null;
}

/** Converts a UCI score (side-to-move POV) to White's POV. */
export function toWhitePov(score: WhitePovScore, sideToMove: Side): WhitePovScore {
  if (sideToMove === "w") return score;
  return {
    cp: score.cp === null ? null : 0 - score.cp,
    mate: score.mate === null ? null : 0 - score.mate, // 0 - 0 = +0, never -0
  };
}

/**
 * Encodes a White-POV score as the DB smallint.
 * The mating side mates in N of its own moves: 2N-1 plies if it is to move, else 2N.
 */
export function encodeEval(score: WhitePovScore, sideToMove: Side): number {
  if (score.mate !== null) {
    if (score.mate === 0) return sideToMove === "w" ? -MATE_BASE : MATE_BASE;
    const whiteMates = score.mate > 0;
    const n = Math.abs(score.mate);
    const plies = (whiteMates ? "w" : "b") === sideToMove ? 2 * n - 1 : 2 * n;
    return (whiteMates ? 1 : -1) * (MATE_BASE - Math.min(plies, MATE_BASE - MATE_THRESHOLD));
  }
  const cp = Math.round(score.cp ?? 0);
  return Math.max(-EVAL_CP_LIMIT, Math.min(EVAL_CP_LIMIT, cp));
}

export function isMateEval(e: number): boolean {
  return Math.abs(e) >= MATE_THRESHOLD;
}

/** Plies to mate (>= 0) for a mate eval, else null. */
export function matePlies(e: number): number | null {
  return isMateEval(e) ? MATE_BASE - Math.abs(e) : null;
}

/** Display string from White's POV: "+1.4", "-0.3", "M3" (White mates in 3 moves), "-M2", "#". */
export function formatEval(e: number): string {
  const plies = matePlies(e);
  if (plies !== null) {
    if (plies === 0) return e > 0 ? "1-0" : "0-1";
    const moves = Math.ceil(plies / 2);
    return `${e > 0 ? "" : "-"}M${moves}`;
  }
  const pawns = e / 100;
  if (Math.abs(pawns) < 0.05) return "0.0";
  return `${pawns > 0 ? "+" : ""}${pawns.toFixed(1)}`;
}

/** Eval as centipawns for CPL/win%: mates become +-CPL_CLAMP, cp clamped to +-CPL_CLAMP. */
export function clampedCp(e: number): number {
  if (isMateEval(e)) return e > 0 ? CPL_CLAMP : -CPL_CLAMP;
  return Math.max(-CPL_CLAMP, Math.min(CPL_CLAMP, e));
}

/** White's win percentage (0-100) for an encoded eval. Mate = 100 / 0 exactly. */
export function winPercentFromEval(e: number): number {
  if (isMateEval(e)) return e > 0 ? 100 : 0;
  const cp = clampedCp(e);
  return winPercent(cp);
}

/** Lichess per-move accuracy from the mover's win% drop (0-100 points). */
export function moveAccuracy(winDrop: number): number {
  const a = 103.1668 * Math.exp(-0.04354 * Math.max(0, winDrop)) - 3.1669;
  return Math.max(0, Math.min(100, a));
}

// ---------------------------------------------------------------------------
// Classification
// ---------------------------------------------------------------------------

/** Stored in game_analysis.classes as the index (smallint). Order is part of the DB format. */
export const MOVE_CLASSES = ["best", "excellent", "good", "inaccuracy", "mistake", "blunder", "book"] as const;
export type MoveClass = (typeof MOVE_CLASSES)[number];

export const moveClassCode = (c: MoveClass): number => MOVE_CLASSES.indexOf(c);
export function moveClassFromCode(code: number): MoveClass {
  const c = MOVE_CLASSES[code];
  if (!c) throw new RangeError(`unknown move class code ${code}`);
  return c;
}

/** Win% drop thresholds (Lichess 0.1/0.2/0.3 on its -1..+1 scale = 5/10/15 points). */
export const THRESHOLDS = { excellent: 2, good: 5, inaccuracy: 10, mistake: 15 } as const;

export function classifyMove(winDrop: number, playedBest: boolean): MoveClass {
  if (playedBest) return "best";
  if (winDrop < THRESHOLDS.excellent) return "excellent";
  if (winDrop < THRESHOLDS.good) return "good";
  if (winDrop < THRESHOLDS.inaccuracy) return "inaccuracy";
  if (winDrop < THRESHOLDS.mistake) return "mistake";
  return "blunder";
}

export interface GameInput {
  /** One White-POV encoded eval per position (plies + 1). */
  evals: readonly number[];
  /** Engine best move (UCI) per position; null for terminal positions. */
  bestMoves: readonly (string | null)[];
  /** Played move (UCI) per ply. */
  playedMoves: readonly string[];
  /** Side to move in the first position. */
  firstMover: Side;
  /** First N plies are labelled "book" and excluded from ACPL/accuracy. Default 0. */
  bookPlies?: number;
}

export interface PlyStats {
  mover: Side;
  cls: MoveClass;
  /** Centipawn loss for the mover, evals clamped to +-CPL_CLAMP. */
  cpl: number;
  /** Mover's win% drop (>= 0). */
  winDrop: number;
  accuracy: number;
}

export interface SideSummary {
  accuracy: number | null;
  acpl: number | null;
  moves: number;
  counts: Record<MoveClass, number>;
}

export interface GameReport {
  plies: PlyStats[];
  white: SideSummary;
  black: SideSummary;
  /** Ply numbers (1-based) of the largest win% swings, biggest first (at most 3). */
  critical: number[];
}

const emptyCounts = (): Record<MoveClass, number> =>
  Object.fromEntries(MOVE_CLASSES.map((c) => [c, 0])) as Record<MoveClass, number>;

export function analyseGame(input: GameInput): GameReport {
  const { evals, bestMoves, playedMoves, firstMover } = input;
  const book = input.bookPlies ?? 0;
  if (evals.length !== playedMoves.length + 1) {
    throw new RangeError(`expected ${playedMoves.length + 1} evals, got ${evals.length}`);
  }
  if (bestMoves.length !== evals.length) {
    throw new RangeError(`expected ${evals.length} best moves, got ${bestMoves.length}`);
  }

  const plies: PlyStats[] = [];
  const swings: { ply: number; swing: number }[] = [];
  for (let i = 0; i < playedMoves.length; i++) {
    const mover: Side = (i % 2 === 0) === (firstMover === "w") ? "w" : "b";
    const sign = mover === "w" ? 1 : -1;
    const before = evals[i]!;
    const after = evals[i + 1]!;
    const cpl = Math.max(0, (clampedCp(before) - clampedCp(after)) * sign);
    const winDrop = Math.max(0, (winPercentFromEval(before) - winPercentFromEval(after)) * sign);
    const playedBest = bestMoves[i] !== null && bestMoves[i] === playedMoves[i];
    const cls: MoveClass = i < book ? "book" : classifyMove(winDrop, playedBest);
    plies.push({ mover, cls, cpl, winDrop, accuracy: moveAccuracy(winDrop) });
    swings.push({ ply: i + 1, swing: Math.abs(winPercentFromEval(before) - winPercentFromEval(after)) });
  }

  const summarise = (side: Side): SideSummary => {
    const counts = emptyCounts();
    let n = 0;
    let cplSum = 0;
    let accSum = 0;
    for (const p of plies) {
      if (p.mover !== side) continue;
      counts[p.cls]++;
      if (p.cls === "book") continue;
      n++;
      cplSum += p.cpl;
      accSum += p.accuracy;
    }
    return {
      accuracy: n ? round1(accSum / n) : null,
      acpl: n ? Math.round(cplSum / n) : null,
      moves: n,
      counts,
    };
  };

  const critical = swings
    .filter((s) => s.swing >= THRESHOLDS.good)
    .sort((a, b) => b.swing - a.swing || a.ply - b.ply)
    .slice(0, 3)
    .map((s) => s.ply);

  return { plies, white: summarise("w"), black: summarise("b"), critical };
}

const round1 = (x: number) => Math.round(x * 10) / 10;
