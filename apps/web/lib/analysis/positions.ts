import { Chess } from "chess.js";

export interface GamePosition {
  /** 0 = start position. */
  ply: number;
  fen: string;
  /** Move that led to this position (null for ply 0). */
  san: string | null;
  uci: string | null;
  /** Game-over state of this position, so terminal positions skip the engine. */
  terminal: "checkmate" | "stalemate" | "draw" | null;
}

export interface ParsedGame {
  positions: GamePosition[];
  headers: Record<string, string>;
}

/**
 * Replays a PGN with chess.js and returns every position, including the start position
 * (honours a [FEN] / [SetUp] header). Throws on an illegal move or unparsable PGN.
 */
export function replayPgn(pgn: string): ParsedGame {
  const chess = new Chess();
  chess.loadPgn(pgn);
  const headers = Object.fromEntries(
    Object.entries(chess.getHeaders()).filter((e): e is [string, string] => typeof e[1] === "string"),
  );
  const moves = chess.history({ verbose: true });
  const startFen = moves[0]?.before ?? chess.fen();

  // Only the final position can be game-over: chess.js refuses moves after mate/stalemate.
  const positions: GamePosition[] = [{ ply: 0, fen: startFen, san: null, uci: null, terminal: null }];
  moves.forEach((m, i) => {
    positions.push({ ply: i + 1, fen: m.after, san: m.san, uci: `${m.from}${m.to}${m.promotion ?? ""}`, terminal: null });
  });
  positions[positions.length - 1]!.terminal = terminalOf(chess);
  return { positions, headers };
}

function terminalOf(c: Chess): GamePosition["terminal"] {
  if (c.isCheckmate()) return "checkmate";
  if (c.isStalemate()) return "stalemate";
  if (c.isInsufficientMaterial()) return "draw";
  return null;
}
