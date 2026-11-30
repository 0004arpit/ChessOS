import { describe, expect, it } from "vitest";
import { formatScore, parseInfoLine, toWhitePov } from "./stockfish";

describe("parseInfoLine", () => {
  it("parses a cp line with depth, nodes and PV", () => {
    const r = parseInfoLine("info depth 12 seldepth 18 multipv 1 score cp 34 nodes 51234 nps 900000 time 57 pv e2e4 e7e5 g1f3");
    expect(r).toEqual({ score: { kind: "cp", value: 34 }, depth: 12, bestMove: null, pv: ["e2e4", "e7e5", "g1f3"], nodes: 51234 });
  });
  it("parses negative mates and mate 0", () => {
    expect(parseInfoLine("info depth 9 score mate -3 pv a1a2")?.score).toEqual({ kind: "mate", value: -3 });
    expect(parseInfoLine("info depth 0 score mate 0")?.score).toEqual({ kind: "mate", value: 0 });
  });
  it("ignores bound-only lines, secondary multipv lines and non-score lines", () => {
    expect(parseInfoLine("info depth 10 score cp 20 lowerbound nodes 5 pv e2e4")).toBeNull();
    expect(parseInfoLine("info depth 10 score cp 20 upperbound")).toBeNull();
    expect(parseInfoLine("info depth 10 multipv 2 score cp 5 pv d2d4")).toBeNull();
    expect(parseInfoLine("info string NNUE evaluation enabled")).toBeNull();
    expect(parseInfoLine("bestmove e2e4 ponder e7e5")).toBeNull();
    expect(parseInfoLine("info depth 3 score wdl 1 2 3")).toBeNull();
  });
  it("falls back safely on non-numeric depth / nodes", () => {
    const r = parseInfoLine("info depth x score cp 10 nodes ??");
    expect(r?.depth).toBe(0);
    expect(r?.nodes).toBeNull();
    expect(parseInfoLine("info depth 5 score cp abc")).toBeNull();
  });
});

describe("toWhitePov", () => {
  it("keeps White-to-move scores", () => {
    expect(toWhitePov({ kind: "cp", value: -40 }, "w")).toEqual({ kind: "cp", value: -40 });
  });
  it("flips Black-to-move scores, including negative mates", () => {
    expect(toWhitePov({ kind: "cp", value: 40 }, "b")).toEqual({ kind: "cp", value: -40 });
    expect(toWhitePov({ kind: "mate", value: -2 }, "b")).toEqual({ kind: "mate", value: 2 });
    expect(toWhitePov({ kind: "mate", value: 3 }, "b")).toEqual({ kind: "mate", value: -3 });
  });
  it("never produces -0 (mate 0 and cp 0 with Black to move)", () => {
    expect(Object.is(toWhitePov({ kind: "mate", value: 0 }, "b").value, 0)).toBe(true);
    expect(Object.is(toWhitePov({ kind: "cp", value: 0 }, "b").value, 0)).toBe(true);
  });
  it("formats scores", () => {
    expect(formatScore({ kind: "cp", value: 125 })).toBe("+1.25");
    expect(formatScore({ kind: "mate", value: -2 })).toBe("#-2");
  });
});
