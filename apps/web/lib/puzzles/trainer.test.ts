import { describe, expect, it } from "vitest";
import { fenAfter, formatLineSan, judgeMove, sanOf, userColorOf } from "./trainer";

const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

describe("puzzle trainer helpers", () => {
  it("the user plays the side to move after the setup move", () => {
    expect(userColorOf(START, null)).toBe("white");
    expect(userColorOf(START, "e2e4")).toBe("black");
  });

  it("judges correct, wrong and illegal moves", () => {
    expect(judgeMove(START, "e2", "e4", "e2e4")).toMatchObject({ kind: "correct", uci: "e2e4" });
    expect(judgeMove(START, "d2", "d4", "e2e4")).toEqual({ kind: "wrong", uci: "d2d4" });
    expect(judgeMove(START, "e2", "e5", "e2e4")).toEqual({ kind: "illegal" });
  });

  it("accepts any checkmate, even off the stored line", () => {
    // White: Qh5 + Bc4 vs f7. Expected Qxf7#; both are mates? Only Qxf7 mates here; Bxf7+ is wrong.
    const fen = "r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4";
    expect(judgeMove(fen, "h5", "f7", "h5f7").kind).toBe("correct");
    expect(judgeMove(fen, "c4", "f7", "h5f7").kind).toBe("wrong");
    // Back-rank: two rooks, either rook to the 8th mates.
    const br = "6k1/5ppp/8/8/8/8/R7/R5K1 w - - 0 1";
    expect(judgeMove(br, "a2", "a8", "a1a8")).toMatchObject({ kind: "correct", uci: "a2a8" });
  });

  it("promotes to the expected piece (underpromotion), defaulting to a queen", () => {
    const fen = "8/4P3/8/8/8/8/k7/4K3 w - - 0 1";
    expect(judgeMove(fen, "e7", "e8", "e7e8n")).toMatchObject({ kind: "correct", uci: "e7e8n" });
    expect(judgeMove(fen, "e7", "e8", "e1d2")).toMatchObject({ kind: "wrong", uci: "e7e8q" });
  });

  it("fenAfter / sanOf", () => {
    expect(fenAfter(START, ["e2e4", "e7e5"]).split(" ")[0]).toBe("rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR");
    expect(sanOf(START, "g1f3")).toBe("Nf3");
    expect(sanOf(START, "a1a8")).toBe("a1a8");
  });
});

describe("formatLineSan", () => {
  it("numbers a line starting with White", () => {
    expect(formatLineSan(START, ["Nxf7+", "Ke7", "Nxh8"])).toBe("1. Nxf7+ Ke7 2. Nxh8");
  });

  it("numbers a line starting with Black, using the FEN's move number", () => {
    expect(formatLineSan("4k3/8/8/8/8/8/8/4K3 b - - 0 12", ["Qxf2#"])).toBe("12...Qxf2#");
    expect(formatLineSan("4k3/8/8/8/8/8/8/4K3 b - - 0 12", ["Qxf2+", "Rxf2", "Re1#"])).toBe("12...Qxf2+ 13. Rxf2 Re1#");
  });

  it("defaults to move 1 for a missing or bad move number, and handles an empty line", () => {
    expect(formatLineSan("4k3/8/8/8/8/8/8/4K3 b - -", ["Kd7"])).toBe("1...Kd7");
    expect(formatLineSan("4k3/8/8/8/8/8/8/4K3 w - - 0 x", ["Kd2", "Kd7"])).toBe("1. Kd2 Kd7");
    expect(formatLineSan(START, [])).toBe("");
  });
});
