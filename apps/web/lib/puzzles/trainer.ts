import { Chess } from "chess.js";
import { uciMove } from "@chessos/core";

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
