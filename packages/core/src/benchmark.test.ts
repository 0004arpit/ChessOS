import { Chess } from "chess.js";
import { describe, expect, it } from "vitest";
import { BUILTIN_CASES, caseFromLichessRow, classifyCase, runBenchmark, scoreBenchmark } from "./benchmark";
import { uciMove } from "./tactics";

describe("built-in benchmark fixture", () => {
  it("has legal positions and legal solution lines, unique ids, and covers every motif plus negatives", () => {
    const ids = new Set<string>();
    for (const c of BUILTIN_CASES) {
      expect(ids.has(c.id), c.id).toBe(false);
      ids.add(c.id);
      const g = new Chess(c.fen);
      for (const m of c.line) expect(() => g.move(uciMove(m)), `${c.id} ${m}`).not.toThrow();
    }
    expect(BUILTIN_CASES.length).toBeGreaterThanOrEqual(30);
    for (const m of ["fork_or_double_attack", "pin_or_skewer", "hanging_piece", "back_rank", "missed_mate"] as const) {
      expect(BUILTIN_CASES.filter((c) => c.expected.includes(m)).length, m).toBeGreaterThanOrEqual(4);
    }
    expect(BUILTIN_CASES.filter((c) => c.expected.length === 0).length).toBeGreaterThanOrEqual(10);
  });

  it("the detectors label the built-in fixture perfectly (regression guard)", () => {
    const r = runBenchmark(BUILTIN_CASES);
    expect(r.mismatches).toEqual([]);
    expect(r.micro.f1).toBe(1);
  });
});

describe("classifyCase", () => {
  it("a mating line suppresses other motifs; a longer line falls back to first-move motifs", () => {
    expect(classifyCase("2r3k1/5ppp/8/8/8/8/3R1PPP/3R2K1 w - - 0 1", ["d2d8", "c8d8", "d1d8"])).toEqual(["missed_mate", "back_rank"]);
    expect(classifyCase("r3k3/8/8/1N6/8/8/8/4K3 w - - 0 1", ["b5c7"])).toEqual(["fork_or_double_attack"]);
    expect(classifyCase("r3k3/8/8/1N6/8/8/8/4K3 w - - 0 1", ["a1a2"])).toEqual([]); // illegal first move
  });
});

describe("scoreBenchmark", () => {
  it("computes TP/FP/FN, precision, recall, F1, micro and macro", () => {
    const r = scoreBenchmark([
      { id: "a", expected: ["fork_or_double_attack"], predicted: ["fork_or_double_attack"] },
      { id: "b", expected: ["fork_or_double_attack"], predicted: [] },
      { id: "c", expected: [], predicted: ["fork_or_double_attack", "hanging_piece"] },
      { id: "d", expected: ["hanging_piece"], predicted: ["hanging_piece"] },
    ]);
    const fork = r.perMotif.find((m) => m.motif === "fork_or_double_attack")!;
    expect(fork).toMatchObject({ tp: 1, fp: 1, fn: 1, precision: 0.5, recall: 0.5, f1: 0.5 });
    const hang = r.perMotif.find((m) => m.motif === "hanging_piece")!;
    expect(hang).toMatchObject({ tp: 1, fp: 1, fn: 0, precision: 0.5, recall: 1 });
    expect(r.micro).toMatchObject({ tp: 2, fp: 2, fn: 1, precision: 0.5 });
    expect(r.micro.recall).toBeCloseTo(2 / 3, 10);
    // Motifs with no data have null metrics and are left out of the macro mean.
    expect(r.perMotif.find((m) => m.motif === "back_rank")!.precision).toBeNull();
    expect(r.macro.precision).toBeCloseTo(0.5, 10);
    expect(r.mismatches.map((m) => m.id)).toEqual(["b", "c"]);
  });
});

describe("caseFromLichessRow", () => {
  const row =
    "00008,r6k/pp2r2p/4Rp1Q/3p4/8/1N1P2R1/PqP2bPP/7K b - - 0 24,f2g3 e6e7 b2b1 b3c1 b1c1 h6c1,1819,77,95,10446,crushing hangingPiece long middlegame,https://lichess.org/game/787zsVup/black#48,,";

  it("applies the opponent's setup move and maps themes", () => {
    const c = caseFromLichessRow(row)!;
    expect(c.id).toBe("00008");
    expect(c.line).toEqual(["e6e7", "b2b1", "b3c1", "b1c1", "h6c1"]);
    expect(c.expected).toEqual(["hanging_piece"]);
    expect(c.prev).toEqual({ fen: "r6k/pp2r2p/4Rp1Q/3p4/8/1N1P2R1/PqP2bPP/7K b - - 0 24", uci: "f2g3" });
    expect(c.fen.split(" ")[1]).toBe("w");
  });

  it("skips the header and malformed rows", () => {
    expect(caseFromLichessRow("PuzzleId,FEN,Moves,Rating,RatingDeviation,Popularity,NbPlays,Themes,GameUrl,OpeningTags")).toBeNull();
    expect(caseFromLichessRow("x,not a fen,e2e4 e7e5,1,1,1,1,fork,u,")).toBeNull();
    expect(caseFromLichessRow("too,short")).toBeNull();
  });
});
