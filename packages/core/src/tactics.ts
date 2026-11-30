/**
 * Deterministic tactic / weakness detector (v1).
 *
 * Runs on the user's own inaccuracies, mistakes and blunders only. For each one it looks at:
 *   - the position before the move, the move played and the engine's best move there,
 *   - the position after the move and the engine's best reply (the opponent's punishment),
 *   - the eval swing.
 * and labels at most one tactical motif (first match wins, in the order below) plus at most one
 * phase motif. Roles: "missed" = you had it and didn't play it; "allowed" = your move gave it to
 * the opponent.
 *
 * This is the simple day-5 version: material checks are static (attacked / defended / piece
 * values), not a full SEE. Precision is measured later against the Lichess puzzle set.
 */
import { Chess } from "chess.js";
import {
  type MoveClass,
  type PlyStats,
  type Side,
  accuracyWinPercent,
  isMateEval,
  matePlies,
} from "./analysis";

export const DETECTOR_VERSION = 1;

/** Must match the public.tactic_motif enum. */
export const TACTIC_MOTIFS = [
  "missed_mate",
  "allowed_mate",
  "back_rank",
  "fork_or_double_attack",
  "pin_or_skewer",
  "hanging_piece",
  "missed_win",
  "opening_blunder",
  "endgame_blunder",
] as const;
export type TacticMotif = (typeof TACTIC_MOTIFS)[number];
export type TacticRole = "found" | "missed" | "allowed";

export const MOTIF_LABELS: Record<TacticMotif, string> = {
  missed_mate: "Missed mate",
  allowed_mate: "Allowed mate",
  back_rank: "Back-rank mate",
  fork_or_double_attack: "Fork / double attack",
  pin_or_skewer: "Pin / skewer",
  hanging_piece: "Hanging piece",
  missed_win: "Missed win",
  opening_blunder: "Opening blunder",
  endgame_blunder: "Endgame blunder",
};

export interface TacticEvent {
  /** 1-based ply of the user's move. */
  ply: number;
  motif: TacticMotif;
  role: TacticRole;
  /** Mover's win% drop, 0-100. */
  evalSwing: number;
}

// ---------------------------------------------------------------------------
// Board helpers (square index = rank * 8 + file, a1 = 0, h8 = 63)
// ---------------------------------------------------------------------------

type PieceType = "p" | "n" | "b" | "r" | "q" | "k";
interface Piece {
  type: PieceType;
  color: Side;
}
type Board = (Piece | null)[];

export const PIECE_VALUE: Record<PieceType, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };

const sq = (name: string) => (name.charCodeAt(1) - 49) * 8 + (name.charCodeAt(0) - 97);
const fileOf = (s: number) => s & 7;
const rankOf = (s: number) => s >> 3;

export function boardFromFen(fen: string): Board {
  const board: Board = new Array(64).fill(null);
  const rows = fen.split(" ")[0]!.split("/");
  rows.forEach((row, i) => {
    const rank = 7 - i;
    let file = 0;
    for (const ch of row) {
      if (ch >= "1" && ch <= "8") {
        file += Number(ch);
        continue;
      }
      const lower = ch.toLowerCase() as PieceType;
      board[rank * 8 + file] = { type: lower, color: ch === lower ? "b" : "w" };
      file++;
    }
  });
  return board;
}

const KNIGHT = [
  [1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2],
] as const;
const KING = [
  [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1],
] as const;
const DIAG = [[1, 1], [1, -1], [-1, 1], [-1, -1]] as const;
const ORTHO = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;

function slideDirs(t: PieceType): readonly (readonly [number, number])[] {
  if (t === "b") return DIAG;
  if (t === "r") return ORTHO;
  if (t === "q") return [...DIAG, ...ORTHO];
  return [];
}

const onBoard = (f: number, r: number) => f >= 0 && f < 8 && r >= 0 && r < 8;

/** Squares attacked by the piece on `from` (pseudo-legal: pins are ignored). */
export function attacksFrom(board: Board, from: number): number[] {
  const p = board[from];
  if (!p) return [];
  const f0 = fileOf(from);
  const r0 = rankOf(from);
  const out: number[] = [];
  const step = (deltas: readonly (readonly [number, number])[]) => {
    for (const [df, dr] of deltas) if (onBoard(f0 + df, r0 + dr)) out.push((r0 + dr) * 8 + f0 + df);
  };
  if (p.type === "n") step(KNIGHT);
  else if (p.type === "k") step(KING);
  else if (p.type === "p") step(p.color === "w" ? [[1, 1], [-1, 1]] : [[1, -1], [-1, -1]]);
  else {
    for (const [df, dr] of slideDirs(p.type)) {
      let f = f0 + df;
      let r = r0 + dr;
      while (onBoard(f, r)) {
        out.push(r * 8 + f);
        if (board[r * 8 + f]) break;
        f += df;
        r += dr;
      }
    }
  }
  return out;
}

/** Pieces of `by` that attack square `target`. */
export function attackersOf(board: Board, target: number, by: Side): number[] {
  const out: number[] = [];
  for (let s = 0; s < 64; s++) {
    if (board[s]?.color === by && attacksFrom(board, s).includes(target)) out.push(s);
  }
  return out;
}

function play(fen: string, uci: string): { fen: string; chess: Chess; captured: PieceType | null; piece: PieceType } | null {
  try {
    const c = new Chess(fen);
    const m = c.move(uciMove(uci));
    return { fen: c.fen(), chess: c, captured: (m.captured as PieceType | undefined) ?? null, piece: m.promotion ?? m.piece };
  } catch {
    return null;
  }
}

/** chess.js move object for a UCI string (no `promotion: undefined` under exactOptionalPropertyTypes). */
export function uciMove(uci: string): { from: string; to: string; promotion?: string } {
  return uci.length > 4 ? { from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4]! } : { from: uci.slice(0, 2), to: uci.slice(2, 4) };
}

const other = (s: Side): Side => (s === "w" ? "b" : "w");

/**
 * The move `uci` (by the side to move in `fen`) wins material by capture: it takes a piece worth >= 3
 * that is either undefended, or worth at least 2 more than the capturing piece.
 */
export function winsHangingPiece(fen: string, uci: string): boolean {
  const before = boardFromFen(fen);
  const mover = before[sq(uci.slice(0, 2))];
  const victim = before[sq(uci.slice(2, 4))];
  if (!mover || !victim || victim.color === mover.color || victim.type === "k") return false;
  if (PIECE_VALUE[victim.type] < 3) return false;
  const res = play(fen, uci);
  if (!res) return false;
  const after = boardFromFen(res.fen);
  const defended = attackersOf(after, sq(uci.slice(2, 4)), victim.color).length > 0;
  return !defended || PIECE_VALUE[victim.type] - PIECE_VALUE[mover.type] >= 2;
}

/**
 * After `uci`, the moved piece attacks >= 2 enemy targets that are the king, worth more than the
 * attacker, or undefended (pieces worth >= 3 only, so pawn "forks" don't count), and the
 * attacker itself can't simply be taken for free.
 */
export function createsFork(fen: string, uci: string): boolean {
  const res = play(fen, uci);
  if (!res) return false;
  const board = boardFromFen(res.fen);
  const to = sq(uci.slice(2, 4));
  const attacker = board[to];
  if (!attacker) return false;
  const enemy = other(attacker.color);
  const attackerValue = PIECE_VALUE[attacker.type];
  const targets = attacksFrom(board, to).filter((s) => {
    const t = board[s];
    if (!t || t.color !== enemy) return false;
    if (t.type === "k") return true;
    if (PIECE_VALUE[t.type] < 3) return false;
    return PIECE_VALUE[t.type] > attackerValue || attackersOf(board, s, enemy).length === 0;
  });
  if (targets.length < 2) return false;
  const attackerDefended = attackersOf(board, to, attacker.color).length > 0;
  const attackerHit = attackersOf(board, to, enemy).length > 0;
  const kingTarget = targets.some((s) => board[s]!.type === "k");
  // A forking piece that is attacked and undefended only counts when it gives check (the enemy
  // must answer the check first) or when the cheapest target is worth more than it.
  return !attackerHit || attackerDefended || kingTarget;
}

/**
 * After `uci`, a bishop / rook / queen on its destination lines up two enemy pieces:
 * pin = the front piece (>= 3) shields a more valuable piece or the king;
 * skewer = the front piece is the king or queen and the piece behind is worth >= 3.
 */
export function createsPinOrSkewer(fen: string, uci: string): boolean {
  const res = play(fen, uci);
  if (!res) return false;
  const board = boardFromFen(res.fen);
  const from = sq(uci.slice(2, 4));
  const slider = board[from];
  if (!slider || !["b", "r", "q"].includes(slider.type)) return false;
  const enemy = other(slider.color);
  for (const [df, dr] of slideDirs(slider.type)) {
    let f = fileOf(from) + df;
    let r = rankOf(from) + dr;
    const hits: Piece[] = [];
    while (onBoard(f, r) && hits.length < 2) {
      const p = board[r * 8 + f];
      if (p) {
        if (p.color !== enemy) break;
        hits.push(p);
      }
      f += df;
      r += dr;
    }
    if (hits.length < 2) continue;
    const [front, back] = hits as [Piece, Piece];
    const fv = PIECE_VALUE[front.type];
    const bv = PIECE_VALUE[back.type];
    const pin = fv >= 3 && bv > fv && bv >= 5;
    const skewer = (front.type === "k" || front.type === "q") && bv >= 3 && bv < fv;
    if (pin || skewer) return true;
  }
  return false;
}

/** `uci` mates, with a rook or queen landing on the defender's back rank. */
export function isBackRankMate(fen: string, uci: string): boolean {
  const res = play(fen, uci);
  if (!res || !res.chess.isCheckmate()) return false;
  if (res.piece !== "r" && res.piece !== "q") return false;
  const defender = res.chess.turn() as Side;
  const rank = rankOf(sq(uci.slice(2, 4)));
  return rank === (defender === "w" ? 0 : 7);
}

/** Endgame: at most 6 knights / bishops / rooks / queens left in total (Lichess's divider rule). */
export function isEndgame(fen: string): boolean {
  return boardFromFen(fen).filter((p) => p && p.type !== "p" && p.type !== "k").length <= 6;
}

// ---------------------------------------------------------------------------
// Detector
// ---------------------------------------------------------------------------

/** Opening phase for "opening_blunder": the first 12 moves of each side. */
export const OPENING_PLIES = 24;
/** "missed_win": the mover had >= this win% (Lichess curve) before the move ... */
export const WINNING = 70;
/** ... and <= this after it. */
export const NOT_WINNING = 55;

const BAD: ReadonlySet<MoveClass> = new Set(["inaccuracy", "mistake", "blunder"]);

export interface DetectInput {
  /** FEN per position: fens[0] = start, fens[i] = after ply i. */
  fens: readonly string[];
  /** Played move (UCI) per ply. */
  playedMoves: readonly string[];
  /** White-POV encoded eval per position. */
  evals: readonly number[];
  /** Engine best move per position (null for terminal positions). */
  bestMoves: readonly (string | null)[];
  /** Per-ply classification (from analyseGame). */
  plies: readonly Pick<PlyStats, "mover" | "cls" | "winDrop">[];
  /** Only this side's moves are inspected. */
  side: Side;
}

/** Mover-POV mate in this eval: +1 = the mover mates, -1 = the mover gets mated, 0 = no mate. */
function mateFor(e: number, mover: Side): -1 | 0 | 1 {
  if (!isMateEval(e)) return 0;
  return (e > 0) === (mover === "w") ? 1 : -1;
}

export function detectTactics(input: DetectInput): TacticEvent[] {
  const { fens, playedMoves, evals, bestMoves, plies, side } = input;
  const events: TacticEvent[] = [];
  for (let i = 0; i < plies.length; i++) {
    const p = plies[i]!;
    if (p.mover !== side || !BAD.has(p.cls)) continue;
    const ply = i + 1;
    const fenBefore = fens[i]!;
    const fenAfter = fens[i + 1]!;
    const played = playedMoves[i]!;
    const best = bestMoves[i] ?? null;
    const reply = bestMoves[i + 1] ?? null;
    const before = evals[i]!;
    const after = evals[i + 1]!;
    const swing = Math.round(Math.min(100, Math.max(0, p.winDrop)) * 10) / 10;
    const add = (motif: TacticMotif, role: TacticRole) => events.push({ ply, motif, role, evalSwing: swing });

    const tactical = ((): boolean => {
      // 1. Mates.
      if (mateFor(after, p.mover) === -1 && mateFor(before, p.mover) !== -1) {
        add("allowed_mate", "allowed");
        if (matePlies(after) === 1 && reply && isBackRankMate(fenAfter, reply)) add("back_rank", "allowed");
        return true;
      }
      if (mateFor(before, p.mover) === 1 && mateFor(after, p.mover) !== 1) {
        add("missed_mate", "missed");
        if (matePlies(before) === 1 && best && isBackRankMate(fenBefore, best)) add("back_rank", "missed");
        return true;
      }
      const playedBest = best === played;
      // 2. What the opponent can now do to us (allowed), then what we didn't do (missed).
      if (reply && createsFork(fenAfter, reply)) return add("fork_or_double_attack", "allowed"), true;
      if (best && !playedBest && createsFork(fenBefore, best)) return add("fork_or_double_attack", "missed"), true;
      if (reply && createsPinOrSkewer(fenAfter, reply)) return add("pin_or_skewer", "allowed"), true;
      if (best && !playedBest && createsPinOrSkewer(fenBefore, best)) return add("pin_or_skewer", "missed"), true;
      if (reply && winsHangingPiece(fenAfter, reply)) return add("hanging_piece", "allowed"), true;
      if (best && !playedBest && winsHangingPiece(fenBefore, best)) return add("hanging_piece", "missed"), true;
      return false;
    })();

    if (!tactical) {
      const sign = p.mover === "w" ? 1 : -1;
      const winBefore = sign > 0 ? accuracyWinPercent(before) : 100 - accuracyWinPercent(before);
      const winAfter = sign > 0 ? accuracyWinPercent(after) : 100 - accuracyWinPercent(after);
      if (winBefore >= WINNING && winAfter <= NOT_WINNING) add("missed_win", "missed");
    }

    // 3. Phase of the game, for mistakes and blunders only.
    if (p.cls === "mistake" || p.cls === "blunder") {
      if (isEndgame(fenBefore)) add("endgame_blunder", "allowed");
      else if (ply <= OPENING_PLIES) add("opening_blunder", "allowed");
    }
  }
  return events;
}
