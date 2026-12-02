import { describe, expect, it } from "vitest";
import { explainPlayedMove, explainPuzzle } from "./explain";
import { findCaptureDetail, findDefensiveDetail, findForkDetail, findPinOrSkewerDetail } from "./tactics";

const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const ex = (fen: string, solution: string, extra: Partial<Parameters<typeof explainPuzzle>[0]> = {}) =>
  explainPuzzle({ fen, solution: solution.split(" "), ...extra });

describe("explainPuzzle: mates", () => {
  it("mate in 1 (smothered)", () => {
    const e = ex("6rk/6pp/8/6N1/8/8/8/6K1 w - - 0 1", "g5f7");
    expect(e).toMatchObject({ category: "mate", headline: "Delivers checkmate", lineSan: ["Nf7#"] });
    expect(e.whyBest).toBe("Nf7# is checkmate: the king on h8 has no escape.");
    expect(e.highlightSquares).toEqual([
      { square: "f7", role: "attacker" },
      { square: "h8", role: "target" },
    ]);
  });

  it("mate in 2 (3-ply line)", () => {
    const e = ex("7k/8/6K1/8/8/8/8/5Q2 w - - 0 1", "f1f6 h8g8 f6g7");
    expect(e).toMatchObject({ category: "mate", headline: "Forces checkmate in 2 moves", lineSan: ["Qf6+", "Kg8", "Qg7#"] });
    expect(e.whyBest).toBe("Qf6+ forces mate: after Kg8, Qg7# is checkmate.");
    expect(e.highlightSquares).toEqual([
      { square: "f6", role: "attacker" },
      { square: "g8", role: "target" },
    ]);
  });

  it("back-rank mate in 1 and in 2", () => {
    const m1 = ex("6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1", "a1a8");
    expect(m1).toMatchObject({ category: "back_rank", headline: "Delivers a back-rank checkmate" });
    expect(m1.whyBest).toBe("Ra8# is checkmate: the king on g8 is trapped on its back rank by its own pieces.");
    const m2 = ex("2r3k1/5ppp/8/8/8/8/3R1PPP/3R2K1 w - - 0 1", "d2d8 c8d8 d1d8");
    expect(m2).toMatchObject({ category: "back_rank", headline: "Forces a back-rank checkmate in 2 moves" });
    expect(m2.whyBest).toBe("Rd8+ forces a back-rank mate: after Rxd8, Rxd8# is checkmate because the king on g8 is boxed in by its own pieces.");
    expect(m2.highlightSquares).toEqual([
      { square: "d8", role: "attacker" },
      { square: "g8", role: "target" },
    ]);
  });
});

describe("explainPuzzle: forks, pins, skewers", () => {
  it("knight fork names the king first", () => {
    const e = ex("r3k3/8/8/1N6/8/8/8/4K3 w - - 0 1", "b5c7");
    expect(e.category).toBe("fork");
    expect(e.headline).toBe("Forks the king on e8 and rook on a8");
    expect(e.whyBest).toBe("Nc7+ forks the opponent's king on e8 and rook on a8; only one of them can be saved.");
    expect(e.highlightSquares).toHaveLength(3);
  });

  it("queen fork", () => {
    const e = ex("r5k1/8/8/8/8/8/8/3QK3 w - - 0 1", "d1d5");
    expect(e).toMatchObject({ category: "fork", headline: "Forks the king on g8 and rook on a8" });
    expect(e.whyBest).toBe("Qd5+ forks the opponent's king on g8 and rook on a8; only one of them can be saved.");
  });

  it("bishop pin, rook pin to the king, rook skewer", () => {
    const pin = ex("3qk3/8/5n2/8/8/8/8/2B1K3 w - - 0 1", "c1g5");
    expect(pin).toMatchObject({ category: "pin_or_skewer", headline: "Pins the knight on f6 to the queen" });
    expect(pin.whyBest).toBe("Bg5 pins the knight on f6 against the queen on d8; if it moves, the queen is lost.");
    expect(ex("4k3/8/4b3/8/8/8/8/R5K1 w - - 0 1", "a1e1").headline).toBe("Pins the bishop on e6 to the king");
    const sk = ex("4r3/8/8/4k3/8/8/8/R5K1 w - - 0 1", "a1e1");
    expect(sk).toMatchObject({ category: "pin_or_skewer", headline: "Skewers the king on e5 to win the rook" });
    expect(sk.whyBest).toBe("Re1+ skewers the king on e5: once it steps aside, the rook on e8 is lost.");
    expect(ex("4k3/8/4b3/8/8/8/8/R5K1 w - - 0 1", "a1e1").whyBest).toBe("Re1 pins the bishop on e6 against the king on e8, so it cannot move.");
    expect(sk.highlightSquares).toEqual([
      { square: "e1", role: "attacker" },
      { square: "e5", role: "target" },
      { square: "e8", role: "target" },
    ]);
  });
});

describe("explainPuzzle: material", () => {
  it("undefended piece vs winning capture of a defended piece", () => {
    const hang = ex("4k3/8/8/3n4/8/8/8/3RK3 w - - 0 1", "d1d5");
    expect(hang).toMatchObject({ category: "hanging_piece", headline: "Captures the undefended knight on d5" });
    expect(hang.whyBest).toBe("Rxd5 wins the knight for free: nothing defends d5.");
    const win = ex("3r2k1/8/8/3q4/8/8/8/3RK3 w - - 0 1", "d1d5");
    expect(win).toMatchObject({ category: "winning_capture", headline: "Wins material (+4.0 pawns) on d5" });
    expect(win.whyBest).toBe("Rxd5 takes the queen; even after all the recaptures you come out about 4.0 pawns ahead.");
  });

  it("promotion and underpromotion", () => {
    expect(ex("8/4P3/8/8/8/8/k7/4K3 w - - 0 1", "e7e8q")).toMatchObject({
      category: "promotion",
      headline: "Promotes the pawn to a queen on e8",
    });
    const n = ex("8/4P3/8/8/8/8/k7/4K3 w - - 0 1", "e7e8n");
    expect(n).toMatchObject({ category: "promotion", headline: "Promotes the pawn to a knight on e8" });
    expect(n.whyBest).toBe("e8=N promotes your pawn to a knight, winning decisive material.");
  });
});

describe("explainPuzzle: defensive saves and fallback", () => {
  it("escapes check", () => {
    const e = ex("4k3/8/8/8/8/8/8/r3K3 w - - 0 1", "e1e2");
    expect(e).toMatchObject({ category: "defensive_save", headline: "Safely escapes check with Ke2" });
    expect(e.whyBest).toBe("Ke2 gets out of check and keeps the best position.");
    expect(e.highlightSquares).toEqual([{ square: "e2", role: "saved" }]);
  });

  it("saves an attacked queen", () => {
    const e = ex("4k3/8/8/8/2p5/3Q4/8/4K3 w - - 0 1", "d3d1");
    expect(e).toMatchObject({ category: "defensive_save", headline: "Saves the attacked queen on d3" });
    expect(e.whyBest).toBe("Qd1 takes the threatened queen out of danger.");
  });

  it("defends a hanging bishop with a pawn", () => {
    const e = ex("1r4k1/8/8/1B6/8/8/P7/4K3 w - - 0 1", "a2a4");
    expect(e).toMatchObject({ category: "defensive_save", headline: "Defends the bishop on b5" });
    expect(e.whyBest).toBe("a4 protects your exposed bishop on b5.");
    expect(e.highlightSquares).toEqual([
      { square: "a4", role: "attacker" },
      { square: "b5", role: "saved" },
    ]);
  });

  it("falls back honestly for a quiet positional move", () => {
    expect(ex(START, "e2e4")).toMatchObject({
      category: "positional",
      headline: "Best continuation: e4",
      whyBest: "e4 is the strongest move in this position.",
    });
    expect(ex(START, "e2e4 e7e5 g1f3").whyBest).toBe("e4 is the strongest move, continuing with e5 Nf3.");
  });

  it("applies the setup move before explaining", () => {
    const e = explainPuzzle({ fen: START, setupMove: "e2e4", solution: ["e7e5"] });
    expect(e).toMatchObject({ category: "positional", lineSan: ["e5"] });
  });
});

describe("whyPlayedWasBad", () => {
  it("moved piece left hanging", () => {
    expect(ex("4k3/8/4p3/8/8/8/8/3QK3 w - - 0 1", "d1d2", { playedMove: "d1d5" }).whyPlayedWasBad).toBe(
      "Playing Qd5 leaves your queen vulnerable to capture on d5.",
    );
  });

  it("allows mate in one (back-rank and otherwise)", () => {
    expect(ex("4r1k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1", "a1a8", { playedMove: "a1a7" }).whyPlayedWasBad).toBe(
      "Playing Ra7 allows immediate back-rank checkmate (Re1#).",
    );
    const fools = "rnbqkbnr/pppp1ppp/8/4p3/8/5P2/PPPPP1PP/RNBQKBNR w KQkq - 0 2";
    expect(explainPlayedMove(fools, "g2g4", null)).toBe("Playing g4 allows immediate checkmate (Qh4#).");
  });

  it("abandons the defence of another piece", () => {
    expect(explainPlayedMove("3r2k1/8/8/8/3N4/8/8/3R2K1 w - - 0 1", "d1a1", null)).toBe(
      "Playing Ra1 leaves your knight on d4 undefended.",
    );
  });

  it("falls back to the win% swing, or a generic note, and is null without a played move", () => {
    expect(explainPlayedMove(START, "a2a3", 23.6)).toBe("In the game you played a3, dropping your win chance by 24%.");
    expect(explainPlayedMove(START, "a2a3", 0.4)).toBe("In the game you played a3, which misses the stronger continuation.");
    expect(explainPlayedMove(START, "a2a3", Number.NaN)).toBe("In the game you played a3, which misses the stronger continuation.");
    expect(ex(START, "e2e4", { playedMove: null }).whyPlayedWasBad).toBeNull();
    expect(explainPlayedMove(START, "e2e5", 30)).toBeNull(); // illegal
  });
});

describe("resilience", () => {
  const isValid = (e: ReturnType<typeof explainPuzzle>) =>
    typeof e.headline === "string" && typeof e.whyBest === "string" && Array.isArray(e.lineSan) && Array.isArray(e.highlightSquares);

  it("never throws on bad input and returns the safe fallback", () => {
    for (const input of [
      { fen: "garbage", solution: ["e2e4"] },
      { fen: START, setupMove: "z9z9", solution: ["e7e5"] },
      { fen: START, solution: [] },
      { fen: START, solution: ["e2e5"] },
      { fen: "", solution: ["e2e4"], playedMove: "x", winSwing: Number.POSITIVE_INFINITY },
    ]) {
      const e = explainPuzzle(input);
      expect(isValid(e)).toBe(true);
      expect(e).toMatchObject({ category: "positional", headline: "Best continuation", lineSan: [], highlightSquares: [] });
    }
  });

  it("cuts the line at the first illegal move and still explains a 1-move puzzle", () => {
    const e = ex("r3k3/8/8/1N6/8/8/8/4K3 w - - 0 1", "b5c7 e8e7 a1a2");
    expect(e.lineSan).toEqual(["Nc7+", "Ke7"]);
    expect(e.category).toBe("fork");
    expect(isValid(ex(START, "g1f3"))).toBe(true);
  });
});

describe("detail helpers", () => {
  it("return structured data matching the boolean detectors", () => {
    expect(findForkDetail("r3k3/8/8/1N6/8/8/8/4K3 w - - 0 1", "b5c7")).toEqual({
      forkerPiece: "n",
      forkerSquare: "c7",
      targets: [
        { piece: "k", square: "e8", isKing: true },
        { piece: "r", square: "a8", isKing: false },
      ],
    });
    expect(findPinOrSkewerDetail("4kb2/8/8/8/8/8/3N3P/4K3 b - - 0 1", "f8b4")).toEqual({
      kind: "pin",
      sliderPiece: "b",
      sliderSquare: "b4",
      frontPiece: "n",
      frontSquare: "d2",
      backPiece: "k",
      backSquare: "e1",
    });
    expect(findCaptureDetail("3r2k1/8/8/3q4/8/8/8/3RK3 w - - 0 1", "d1d5")).toEqual({
      capturedPiece: "q",
      targetSquare: "d5",
      isUndefended: false,
      seeGainCp: 400,
    });
    // promotionPiece is only present for promotions (exactOptionalPropertyTypes)
    expect(findCaptureDetail("3r4/4P3/8/8/8/8/k7/4K3 w - - 0 1", "e7d8q")).toMatchObject({ promotionPiece: "q", seeGainCp: 1300 });
    expect("promotionPiece" in findCaptureDetail("4k3/8/8/3n4/8/8/8/3RK3 w - - 0 1", "d1d5")!).toBe(false);
    expect(findCaptureDetail(START, "e2e4")).toBeNull();
    expect(findDefensiveDetail(START, "e2e4")).toBeNull();
  });
});

describe("Day 11 tiers: stopping a mate threat, forcing checks", () => {
  // After 1.e4 e5 2.Qh5 Nc6 3.Bc4, Black to move: White threatens Qxf7#.
  const SCHOLAR = "r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 3 3";

  it("...g6 stops the Qxf7# threat (it was a quiet 'Best continuation' before)", () => {
    const e = ex(SCHOLAR, "g7g6 h5f3 g8f6", { playedMove: "g8f6" });
    expect(e).toMatchObject({ category: "defensive_save", headline: "Prevents immediate checkmate" });
    expect(e.whyBest).toBe("g6 stops the opponent's mate threat (Qxf7#).");
    expect(e.highlightSquares).toEqual([{ square: "f7", role: "saved" }]);
    expect(e.whyPlayedWasBad).toBe("Playing Nf6 allows immediate checkmate (Qxf7#).");
  });

  it("does not claim a mate threat when the move doesn't stop it, or when there is none", () => {
    // ...a6 leaves Qxf7# on: no defensive claim.
    expect(ex(SCHOLAR, "a7a6").category).toBe("positional");
    // No threat in the start position.
    expect(ex(START, "e2e4").category).toBe("positional");
  });

  it("never flips the turn while the mover is in check (that position would be illegal)", () => {
    // White in check from the rook: escaping check is the story, not a mate threat.
    expect(ex("4k3/8/8/8/8/8/8/r3K3 w - - 0 1", "e1e2").headline).toBe("Safely escapes check with Ke2");
  });

  it("names a forcing check that is not a fork, pin or capture", () => {
    const e = ex("4k3/8/8/8/8/8/1Q6/4K3 w - - 0 1", "b2b5");
    expect(e).toMatchObject({ category: "check", headline: "Gives check with Qb5+" });
    expect(e.whyBest).toBe("Qb5+ is a forcing check the opponent must answer.");
    const longer = ex("4k3/8/8/8/8/8/1Q6/4K3 w - - 0 1", "b2b5 e8f7 b5c4");
    expect(longer.whyBest).toBe("Qb5+ is a forcing check the opponent must answer; the best line continues Kf7 Qc4+.");
  });

  it("never repeats the first move's SAN or its destination square in the explanation", () => {
    const cases: [string, string][] = [
      ["r3k3/8/8/1N6/8/8/8/4K3 w - - 0 1", "b5c7"],
      ["3qk3/8/5n2/8/8/8/8/2B1K3 w - - 0 1", "c1g5"],
      ["8/4P3/8/8/8/8/k7/4K3 w - - 0 1", "e7e8n"],
      ["1r4k1/8/8/1B6/8/8/P7/4K3 w - - 0 1", "a2a4"],
      ["4k3/8/8/8/2p5/3Q4/8/4K3 w - - 0 1", "d3d1"],
      [START, "e2e4 e7e5 g1f3"],
    ];
    for (const [fen, line] of cases) {
      const e = ex(fen, line);
      const first = e.lineSan[0]!;
      const occurrences = e.whyBest.split(first).length - 1;
      expect(occurrences, e.whyBest).toBe(1);
      const dest = line.split(" ")[0]!.slice(2, 4);
      expect(e.whyBest.includes(`to ${dest}`) || e.whyBest.includes(`on ${dest} to`), e.whyBest).toBe(false);
    }
  });
});
