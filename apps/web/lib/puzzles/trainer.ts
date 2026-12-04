import { Chess } from "chess.js";
import type { PuzzleExplanation } from "@chessus/core";

export type PuzzleStatus = "due" | "solved" | "failed";
export type ReviewOutcome = "solved" | "hint" | "failed";
export type PuzzleTab = "due" | "solved" | "all";

/**
 * chess.js move object for a UCI string. A local copy of core's `uciMove`, so this client module
 * pulls no runtime code from @chessus/core (keeps the detector/explanation engine out of the bundle).
 */
export function uciMove(uci: string): { from: string; to: string; promotion?: string } {
  return uci.length > 4 ? { from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4]! } : { from: uci.slice(0, 2), to: uci.slice(2, 4) };
}

/** Puzzle as the trainer gets it from the server page. */
export interface TrainerPuzzle {
  id: string;
  gameId: string;
  /** 1-based ply of the user's original move. */
  ply: number;
  fen: string;
  setupMove: string | null;
  solution: string[];
  motif: string | null;
  playedMove: string | null;
  winSwing: number | null;
  /** Never reviewed before. */
  isNew: boolean;
  /** Due for review now (never reviewed, or due_at <= now). */
  isDue: boolean;
  status: PuzzleStatus;
  lastOutcome: ReviewOutcome | null;
  reps: number;
  nextDueAt: string | null;
  lastReviewAt: string | null;
  opponent: string | null;
  playedAt: string | null;
  /** Computed on the server (explainPuzzle) and serialized into the page props. */
  explanation: PuzzleExplanation;
}

/**
 * Numbers a SAN line from the position before the user's move:
 * "1. Nxf7+ Ke7 2. Nxh8" (White to move) or "12...Qxf2# 13. Rxf2" (Black to move).
 */
export function formatLineSan(fenBeforeUserMove: string, lineSan: readonly string[]): string {
  const parts = fenBeforeUserMove.trim().split(/\s+/);
  const parsed = Number.parseInt(parts[5] ?? "", 10);
  let n = Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
  let side: "w" | "b" = parts[1] === "b" ? "b" : "w";
  const out: string[] = [];
  lineSan.forEach((san, i) => {
    if (side === "w") out.push(`${n}. ${san}`);
    else if (i === 0) out.push(`${n}...${san}`);
    else out.push(san);
    if (side === "b") n++;
    side = side === "w" ? "b" : "w";
  });
  return out.join(" ");
}

/** The side the user plays: the side to move after the (optional) setup move. */
export function userColorOf(fen: string, setupMove: string | null): "white" | "black" {
  const stm = fen.split(" ")[1] === "b" ? "black" : "white";
  if (!setupMove) return stm;
  return stm === "white" ? "black" : "white";
}

/** FEN after applying `moves` (UCI) to `fen`. Throws on an illegal move. */
export function fenAfter(fen: string, moves: readonly string[]): string {
  const c = new Chess(fen);
  for (const m of moves) c.move(uciMove(m));
  return c.fen();
}

export type Attempt =
  | { kind: "illegal" }
  | { kind: "wrong"; uci: string }
  | { kind: "correct"; uci: string; fen: string };

/**
 * Judges a user move from `fen`. Promotions default to the expected piece when the squares match,
 * otherwise to a queen. Any move that checkmates is also accepted (an alternative mate is a solve).
 */
export function judgeMove(fen: string, from: string, to: string, expected: string): Attempt {
  const c = new Chess(fen);
  const piece = c.get(from as Parameters<Chess["get"]>[0]);
  const lastRank = to[1] === "8" || to[1] === "1";
  const promotion = piece?.type === "p" && lastRank ? (expected.slice(0, 4) === from + to && expected[4] ? expected[4] : "q") : undefined;
  let move;
  try {
    move = c.move(promotion ? { from, to, promotion } : { from, to });
  } catch {
    return { kind: "illegal" };
  }
  const uci = `${move.from}${move.to}${move.promotion ?? ""}`;
  if (uci === expected || c.isCheckmate()) return { kind: "correct", uci, fen: c.fen() };
  return { kind: "wrong", uci };
}

/** SAN of a UCI move in `fen`, or the UCI string if it can't be played. */
export function sanOf(fen: string, uci: string): string {
  try {
    return new Chess(fen).move(uciMove(uci)).san;
  } catch {
    return uci;
  }
}
