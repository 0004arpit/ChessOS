import { describe, expect, it } from "vitest";
import { fenKey, normalizeFen, sideToMove } from "./fen";
import { replayPgn } from "./positions";

const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

describe("normalizeFen", () => {
  it("drops the halfmove clock and fullmove number", () => {
    expect(normalizeFen(START)).toBe("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq -");
  });
  it("keeps side to move, castling and en passant", () => {
    const fen = "rnbqkbnr/ppp1pppp/8/3pP3/8/8/PPPP1PPP/RNBQKBNR w KQkq d6 0 3";
    expect(normalizeFen(fen)).toBe("rnbqkbnr/ppp1pppp/8/3pP3/8/8/PPPP1PPP/RNBQKBNR w KQkq d6");
  });
  it("tolerates extra whitespace and a 4-field FEN", () => {
    expect(normalizeFen(`  ${START.replace(/ /g, "   ")} `)).toBe(normalizeFen(START));
    expect(normalizeFen("8/8/8/8/8/8/8/K6k b - -")).toBe("8/8/8/8/8/8/8/K6k b - -");
  });
  it("rejects non-FEN input", () => {
    expect(() => normalizeFen("hello")).toThrow();
  });
});

describe("fenKey", () => {
  it("is a stable, safe, non-negative integer", () => {
    const k = fenKey(START);
    expect(k).toBe(fenKey(START));
    expect(Number.isSafeInteger(k)).toBe(true);
    expect(k).toBeGreaterThanOrEqual(0);
  });
  it("ignores move counters, so transpositions share a key", () => {
    expect(fenKey(START)).toBe(fenKey(START.replace(" 0 1", " 12 40")));
  });
  it("distinguishes side to move, castling rights and en passant", () => {
    const base = fenKey(START);
    expect(fenKey(START.replace(" w ", " b "))).not.toBe(base);
    expect(fenKey(START.replace("KQkq", "Kkq"))).not.toBe(base);
    expect(fenKey("rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1")).not.toBe(
      fenKey("rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1"),
    );
  });
  it("hits for a real transposition (1.Nf3 Nf6 2.Nc3 vs 1.Nc3 Nf6 2.Nf3)", () => {
    const a = replayPgn("1. Nf3 Nf6 2. Nc3 *").positions.at(-1)!.fen;
    const b = replayPgn("1. Nc3 Nf6 2. Nf3 *").positions.at(-1)!.fen;
    expect(fenKey(a)).toBe(fenKey(b));
  });
});

describe("replayPgn", () => {
  it("returns plies + 1 positions with UCI moves and side to move", () => {
    const g = replayPgn("1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7# 1-0");
    expect(g.positions).toHaveLength(8);
    expect(g.positions[1]!.uci).toBe("e2e4");
    expect(sideToMove(g.positions[1]!.fen)).toBe("b");
    expect(g.positions.at(-1)!.terminal).toBe("checkmate");
    expect(g.positions[3]!.terminal).toBeNull();
  });
  it("encodes promotions in UCI", () => {
    const g = replayPgn('[SetUp "1"]\n[FEN "8/P7/8/8/8/8/8/K6k w - - 0 1"]\n\n1. a8=Q *');
    expect(g.positions[1]!.uci).toBe("a7a8q");
    expect(g.positions[0]!.fen).toBe("8/P7/8/8/8/8/8/K6k w - - 0 1");
  });
  it("throws on an illegal move", () => {
    expect(() => replayPgn("1. e4 e5 2. Ke3 *")).toThrow();
  });
});
