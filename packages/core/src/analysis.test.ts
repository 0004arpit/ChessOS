import { describe, expect, it } from "vitest";
import {
  MATE_BASE,
  analyseGame,
  classifyMove,
  clampedCp,
  encodeEval,
  formatEval,
  isMateEval,
  matePlies,
  moveAccuracy,
  moveClassCode,
  moveClassFromCode,
  toWhitePov,
  winPercentFromEval,
} from "./analysis";

describe("toWhitePov", () => {
  it("keeps White-to-move scores and flips Black-to-move scores", () => {
    expect(toWhitePov({ cp: 35, mate: null }, "w")).toEqual({ cp: 35, mate: null });
    expect(toWhitePov({ cp: 35, mate: null }, "b")).toEqual({ cp: -35, mate: null });
    expect(toWhitePov({ cp: null, mate: 2 }, "b")).toEqual({ cp: null, mate: -2 });
  });
  it("never produces -0 for mate 0", () => {
    expect(Object.is(toWhitePov({ cp: null, mate: 0 }, "b").mate, 0)).toBe(true);
  });
});

describe("encodeEval", () => {
  it("clamps centipawns to +-10000 and rounds", () => {
    expect(encodeEval({ cp: 123.6, mate: null }, "w")).toBe(124);
    expect(encodeEval({ cp: 25000, mate: null }, "b")).toBe(10000);
    expect(encodeEval({ cp: -25000, mate: null }, "w")).toBe(-10000);
  });
  it("encodes mate-in-N as plies: 2N-1 when the mating side is to move, 2N otherwise", () => {
    // White to move, White mates in 3 -> 5 plies
    expect(encodeEval({ cp: null, mate: 3 }, "w")).toBe(MATE_BASE - 5);
    // Black to move, White mates in 3 (Black moves first) -> 6 plies
    expect(encodeEval({ cp: null, mate: 3 }, "b")).toBe(MATE_BASE - 6);
    // Black to move, Black mates in 1 -> 1 ply, negative
    expect(encodeEval({ cp: null, mate: -1 }, "b")).toBe(-(MATE_BASE - 1));
    // White to move, Black mates in 2 -> 4 plies
    expect(encodeEval({ cp: null, mate: -2 }, "w")).toBe(-(MATE_BASE - 4));
  });
  it("encodes checkmate on the board against the side to move", () => {
    expect(encodeEval({ cp: null, mate: 0 }, "w")).toBe(-MATE_BASE);
    expect(encodeEval({ cp: null, mate: 0 }, "b")).toBe(MATE_BASE);
  });
  it("round-trips a UCI side-to-move mate through toWhitePov", () => {
    // UCI from Black's view: "mate 2" = Black mates in 2.
    const e = encodeEval(toWhitePov({ cp: null, mate: 2 }, "b"), "b");
    expect(e).toBe(-(MATE_BASE - 3));
    expect(matePlies(e)).toBe(3);
  });
});

describe("formatEval", () => {
  it("formats pawns and mates from White's POV", () => {
    expect(formatEval(140)).toBe("+1.4");
    expect(formatEval(-35)).toBe("-0.3");
    expect(formatEval(3)).toBe("0.0");
    expect(formatEval(MATE_BASE - 5)).toBe("M3");
    expect(formatEval(-(MATE_BASE - 4))).toBe("-M2");
    expect(formatEval(MATE_BASE)).toBe("1-0");
    expect(formatEval(-MATE_BASE)).toBe("0-1");
  });
});

describe("win percentage", () => {
  it("is 50 at equality, symmetric, monotonic", () => {
    expect(winPercentFromEval(0)).toBe(50);
    expect(winPercentFromEval(200) + winPercentFromEval(-200)).toBeCloseTo(100, 10);
    expect(winPercentFromEval(100)).toBeGreaterThan(winPercentFromEval(50));
  });
  it("matches the Lichess curve at +100 cp", () => {
    // 50 + 50 * (2 / (1 + e^-0.368208) - 1)
    expect(winPercentFromEval(100)).toBeCloseTo(59.1, 1);
  });
  it("clamps cp at 1000 and maps mates to exactly 100 / 0", () => {
    expect(winPercentFromEval(5000)).toBe(winPercentFromEval(1000));
    expect(winPercentFromEval(MATE_BASE - 9)).toBe(100);
    expect(winPercentFromEval(-(MATE_BASE - 9))).toBe(0);
    expect(isMateEval(10000)).toBe(false);
    expect(clampedCp(-(MATE_BASE - 1))).toBe(-1000);
  });
});

describe("moveAccuracy", () => {
  it("is ~100 for no loss, decreasing, floored at 0", () => {
    expect(moveAccuracy(0)).toBeCloseTo(100, 0);
    expect(moveAccuracy(10)).toBeLessThan(moveAccuracy(5));
    expect(moveAccuracy(100)).toBe(0);
    expect(moveAccuracy(-5)).toBeCloseTo(100, 0);
  });
});

describe("classifyMove", () => {
  it("uses 5 / 10 / 15 win% thresholds", () => {
    expect(classifyMove(0, true)).toBe("best");
    expect(classifyMove(30, true)).toBe("best"); // engine's own move is never punished
    expect(classifyMove(1.9, false)).toBe("excellent");
    expect(classifyMove(4.9, false)).toBe("good");
    expect(classifyMove(5, false)).toBe("inaccuracy");
    expect(classifyMove(10, false)).toBe("mistake");
    expect(classifyMove(15, false)).toBe("blunder");
  });
  it("round-trips class codes", () => {
    expect(moveClassFromCode(moveClassCode("blunder"))).toBe("blunder");
    expect(() => moveClassFromCode(99)).toThrow();
  });
});

describe("analyseGame", () => {
  it("scores each move from the mover's perspective", () => {
    // 1. e4 (best) e5 (fine) 2. Qh5?? (drops 3 pawns) Nc6 (best)
    const r = analyseGame({
      evals: [20, 30, 25, -300, -310],
      bestMoves: ["e2e4", "e7e5", "g1f3", "b8c6", "d2d4"],
      playedMoves: ["e2e4", "e7e5", "d1h5", "b8c6"],
      firstMover: "w",
    });
    expect(r.plies.map((p) => p.cls)).toEqual(["best", "best", "blunder", "best"]);
    expect(r.plies.map((p) => p.mover)).toEqual(["w", "b", "w", "b"]);
    // White CPL: e4 0, Qh5 325. Black: e5 and Nc6 both improved Black's eval -> 0
    expect(r.white.acpl).toBe(Math.round((0 + 325) / 2));
    expect(r.black.acpl).toBe(0);
    expect(r.white.counts.blunder).toBe(1);
    expect(r.black.counts.best).toBe(2);
    expect(r.critical[0]).toBe(3);
  });

  it("handles a Black-first game (FEN start) and flips perspective", () => {
    const r = analyseGame({
      evals: [0, 200],
      bestMoves: ["a7a6", null],
      playedMoves: ["h7h5"],
      firstMover: "b",
    });
    expect(r.plies[0]!.mover).toBe("b");
    expect(r.plies[0]!.cpl).toBe(200);
    expect(r.plies[0]!.cls).toBe("blunder");
    expect(r.white.moves).toBe(0);
    expect(r.white.accuracy).toBeNull();
  });

  it("caps CPL so missing a mate is not an ACPL catastrophe", () => {
    // White had mate in 2, played a move that is still +5: CPL capped at 1000 - 500
    const r = analyseGame({
      evals: [MATE_BASE - 3, 500],
      bestMoves: ["h5f7", "a1a2"],
      playedMoves: ["a2a3"],
      firstMover: "w",
    });
    expect(r.plies[0]!.cpl).toBe(500);
    expect(r.white.acpl).toBe(500);
  });

  it("treats delivering mate as zero loss and allowing mate as a blunder", () => {
    const mate = analyseGame({
      evals: [MATE_BASE - 1, MATE_BASE],
      bestMoves: ["d8h4", null],
      playedMoves: ["d8h4"],
      firstMover: "w",
    });
    expect(mate.plies[0]!.cls).toBe("best");
    expect(mate.plies[0]!.cpl).toBe(0);

    const allow = analyseGame({
      evals: [50, MATE_BASE - 1],
      bestMoves: ["g8f6", "d1h5"],
      playedMoves: ["g7g5"],
      firstMover: "b",
    });
    expect(allow.plies[0]!.cls).toBe("blunder");
    expect(allow.plies[0]!.cpl).toBe(950);
  });

  it("labels book plies and excludes them from ACPL/accuracy", () => {
    const r = analyseGame({
      evals: [0, -500, -500],
      bestMoves: ["e2e4", "e7e5", "g1f3"],
      playedMoves: ["f2f3", "e7e5"],
      firstMover: "w",
      bookPlies: 1,
    });
    expect(r.plies[0]!.cls).toBe("book");
    expect(r.white.moves).toBe(0);
    expect(r.white.counts.book).toBe(1);
  });

  it("rejects mismatched array lengths", () => {
    expect(() =>
      analyseGame({ evals: [0], bestMoves: [null], playedMoves: ["e2e4"], firstMover: "w" }),
    ).toThrow(RangeError);
  });

  it("gives 100% accuracy for a game of engine moves with no eval change", () => {
    const r = analyseGame({
      evals: [10, 10, 10],
      bestMoves: ["e2e4", "e7e5", "g1f3"],
      playedMoves: ["e2e4", "e7e5"],
      firstMover: "w",
    });
    expect(r.white.accuracy).toBeGreaterThanOrEqual(99.9);
    expect(r.critical).toEqual([]);
  });
});
