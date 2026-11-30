/**
 * Personal puzzles from the user's own mistakes and blunders.
 *
 * A puzzle is the position before the user's bad move, where the engine's best move gains a lot
 * (>= PUZZLE_MIN_SWING win% over the move played, or a forced mate). The solution is the engine
 * line from there, checked move by move with chess.js, trimmed to end on a user move:
 * up to 3 plies (2 user moves) normally, up to 5 plies (3 user moves) for a mate.
 * When the opponent's move before it is known, the puzzle starts one ply earlier so the trainer
 * can play that move first (setupMove).
 */
import { Chess } from "chess.js";
import { type MoveClass, type PlyStats, type Side, isMateEval } from "./analysis";
import { type TacticEvent, type TacticMotif, uciMove } from "./tactics";

export const PUZZLE_MIN_SWING = 15;
export const MAX_SOLUTION_PLIES = 3;
export const MAX_MATE_SOLUTION_PLIES = 5;

export interface PuzzleCandidate {
  /** 1-based ply of the user's original move (the move the puzzle replaces). */
  ply: number;
  /** Start FEN shown to the user: before setupMove if present, else before the user's move. */
  fen: string;
  /** Opponent move (UCI) the trainer plays first, or null. */
  setupMove: string | null;
  /** UCI line from the puzzle position: user, opponent, user, ... (odd length). */
  solution: string[];
  motif: TacticMotif | null;
  /** What the user actually played in the game. */
  playedMove: string;
  /** Win% the user lost with the played move (0-100). */
  winSwing: number;
}

export interface PuzzleInput {
  fens: readonly string[];
  playedMoves: readonly string[];
  evals: readonly number[];
  bestMoves: readonly (string | null)[];
  /** Engine PV per position (optional; only engine-run positions have one). */
  pvs?: readonly (readonly string[] | null | undefined)[] | undefined;
  plies: readonly Pick<PlyStats, "mover" | "cls" | "winDrop">[];
  side: Side;
  /** Detector events for this game; the puzzle takes the motif of its ply. */
  events?: readonly TacticEvent[];
}

const PUZZLE_CLASSES: ReadonlySet<MoveClass> = new Set(["mistake", "blunder"]);
/** Motif preference when a ply has several events: tactics first, phases last. */
const PHASE: ReadonlySet<TacticMotif> = new Set(["opening_blunder", "endgame_blunder"]);

/** Plays `line` from `fen`; returns the longest legal prefix. */
export function legalLine(fen: string, line: readonly string[]): string[] {
  const c = new Chess(fen);
  const out: string[] = [];
  for (const m of line) {
    try {
      c.move(uciMove(m));
    } catch {
      break;
    }
    out.push(m);
  }
  return out;
}

function mateFor(e: number, mover: Side): boolean {
  return isMateEval(e) && (e > 0) === (mover === "w");
}

export function extractPuzzles(input: PuzzleInput): PuzzleCandidate[] {
  const { fens, playedMoves, evals, bestMoves, pvs, plies, side, events = [] } = input;
  const out: PuzzleCandidate[] = [];
  for (let i = 0; i < plies.length; i++) {
    const p = plies[i]!;
    if (p.mover !== side || !PUZZLE_CLASSES.has(p.cls)) continue;
    const best = bestMoves[i];
    const played = playedMoves[i]!;
    if (!best || best === played) continue;
    const mate = mateFor(evals[i]!, p.mover);
    if (p.winDrop < PUZZLE_MIN_SWING && !mate) continue;

    const fen = fens[i]!;
    const pv = pvs?.[i];
    const raw = pv && pv[0] === best ? pv : [best];
    let line = legalLine(fen, raw);
    if (line.length === 0) continue; // best move not legal: never trust it
    const cap = mate ? MAX_MATE_SOLUTION_PLIES : MAX_SOLUTION_PLIES;
    line = line.slice(0, cap);
    if (line.length % 2 === 0) line = line.slice(0, -1); // end on the user's move

    const ply = i + 1;
    const mine = events.filter((e) => e.ply === ply && e.role !== "found");
    const motif = (mine.find((e) => !PHASE.has(e.motif)) ?? mine[0])?.motif ?? null;
    const hasSetup = i > 0 && plies[i - 1]!.mover !== p.mover;
    out.push({
      ply,
      fen: hasSetup ? fens[i - 1]! : fen,
      setupMove: hasSetup ? playedMoves[i - 1]! : null,
      solution: line,
      motif,
      playedMove: played,
      winSwing: Math.round(Math.min(100, Math.max(0, p.winDrop)) * 10) / 10,
    });
  }
  return out;
}
