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

/**
 * White's win% as Lichess computes it for ACCURACY: mates become +-CPL_CLAMP cp (97.5% / 2.5%),
 * exactly like lila's `Eval.forceAsCp` + `WinPercent.fromCentiPawns` (cp ceiled at 1000).
 * (Classification and the eval graph use winPercentFromEval, where a mate is 100 / 0.)
 */
export function accuracyWinPercent(e: number): number {
  return winPercent(clampedCp(e));
}

/**
 * Lichess per-move accuracy (lila AccuracyPercent.fromWinPercents) from the mover's win% drop:
 * 100 when the mover lost nothing, otherwise the exponential fit plus lila's +1 "uncertainty bonus".
 */
export function moveAccuracy(winDrop: number): number {
  if (!(winDrop > 0)) return 100;
  const raw = 103.1668100711649 * Math.exp(-0.04354415386753951 * winDrop) - 3.166924740191411;
  return Math.max(0, Math.min(100, raw + 1));
}

/** Volatility weight bounds (lila: stddev of the window, clamped to [0.5, 12]). */
export const VOLATILITY_MIN = 0.5;
export const VOLATILITY_MAX = 12;

function stdDev(xs: readonly number[]): number {
  if (xs.length === 0) return 0;
  const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
  return Math.sqrt(xs.reduce((a, x) => a + (x - mean) ** 2, 0) / xs.length);
}

/**
 * One volatility weight per move (lila AccuracyPercent.gameAccuracy): the population standard
 * deviation of the win% values in a sliding window of `clamp(moves / 10, 2, 8)` positions, clamped
 * to [0.5, 12]. The first `windowSize - 2` moves reuse the first window, so there is exactly one
 * weight per move. Quiet stretches get a small weight; sharp, swinging positions a large one.
 */
export function volatilityWeights(winPercents: readonly number[]): number[] {
  const moves = winPercents.length - 1;
  if (moves <= 0) return [];
  const size = Math.max(2, Math.min(8, Math.floor(moves / 10)));
  const windows: (readonly number[])[] = [];
  const first = winPercents.slice(0, size);
  for (let i = 0; i < Math.min(size, winPercents.length) - 2; i++) windows.push(first);
  if (winPercents.length <= size) windows.push(winPercents);
  else for (let i = 0; i + size <= winPercents.length; i++) windows.push(winPercents.slice(i, i + size));
  return windows.slice(0, moves).map((w) => Math.max(VOLATILITY_MIN, Math.min(VOLATILITY_MAX, stdDev(w))));
}

/** lila Maths.harmonicMean: values below 1 count as 1, so one 0% move can't zero the game. */
export function harmonicMean(xs: readonly number[]): number | null {
  if (xs.length === 0) return null;
  return xs.length / xs.reduce((acc, x) => acc + 1 / Math.max(1, x), 0);
}

export function weightedMean(pairs: readonly { value: number; weight: number }[]): number | null {
  const w = pairs.reduce((a, p) => a + p.weight, 0);
  if (pairs.length === 0 || w <= 0) return null;
  return pairs.reduce((a, p) => a + p.value * p.weight, 0) / w;
}

/**
 * Lichess game accuracy for one side: the average of the volatility-weighted mean and the harmonic
 * mean of that side's per-move accuracies, clamped to [0, 100]. Book plies (the first `bookPlies`
 * moves) still feed the volatility windows but are not scored. Null when the side has no scored move.
 */
export function gameAccuracy(
  evals: readonly number[],
  firstMover: Side,
  side: Side,
  bookPlies = 0,
): number | null {
  const wins = evals.map(accuracyWinPercent);
  const weights = volatilityWeights(wins);
  const scored: { value: number; weight: number }[] = [];
  for (let i = 0; i < weights.length; i++) {
    const mover: Side = (i % 2 === 0) === (firstMover === "w") ? "w" : "b";
    if (mover !== side || i < bookPlies) continue;
    const sign = mover === "w" ? 1 : -1;
    scored.push({ value: moveAccuracy((wins[i]! - wins[i + 1]!) * sign), weight: weights[i]! });
  }
  const wm = weightedMean(scored);
  const hm = harmonicMean(scored.map((s) => s.value));
  if (wm === null || hm === null) return null;
  return Math.max(0, Math.min(100, (wm + hm) / 2));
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
  /** Mover's win% drop (>= 0), mates = 100 / 0 (used for classes and swings). */
  winDrop: number;
  /** Lichess per-move accuracy (mates clamped to +-1000 cp, as lila does). */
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
    const accDrop = (accuracyWinPercent(before) - accuracyWinPercent(after)) * sign;
    plies.push({ mover, cls, cpl, winDrop, accuracy: moveAccuracy(accDrop) });
    swings.push({ ply: i + 1, swing: Math.abs(winPercentFromEval(before) - winPercentFromEval(after)) });
  }

  const summarise = (side: Side): SideSummary => {
    const counts = emptyCounts();
    let n = 0;
    let cplSum = 0;
    for (const p of plies) {
      if (p.mover !== side) continue;
      counts[p.cls]++;
      if (p.cls === "book") continue;
      n++;
      cplSum += p.cpl;
    }
    const acc = gameAccuracy(evals, firstMover, side, book);
    return {
      accuracy: acc === null ? null : round1(acc),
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
