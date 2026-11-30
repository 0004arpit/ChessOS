import { describe, expect, it } from "vitest";
import { TACTIC_MOTIFS } from "./tactics";
import { PRIOR_ALPHA, PRIOR_BETA, aggregateWeaknesses, ageWeight, confidenceFor } from "./weakness";

const NOW = new Date("2026-12-01T00:00:00Z");
const daysAgo = (d: number) => new Date(NOW.getTime() - d * 86_400_000).toISOString();

describe("weakness math", () => {
  it("halves a game's weight every 60 days", () => {
    expect(ageWeight(daysAgo(0), NOW)).toBe(1);
    expect(ageWeight(daysAgo(60), NOW)).toBeCloseTo(0.5, 10);
    expect(ageWeight(daysAgo(120), NOW)).toBeCloseTo(0.25, 10);
    expect(ageWeight("not a date", NOW)).toBe(0);
  });

  it("returns every motif, with null rates when nothing is analyzed", () => {
    const s = aggregateWeaknesses([], [], NOW);
    expect(s.map((x) => x.motif)).toEqual([...TACTIC_MOTIFS]);
    expect(s.every((x) => x.opportunities === 0 && x.shrunkScore === null && x.confidence === "low")).toBe(true);
  });

  it("counts a game once per motif, shrinks toward the 25% prior, and averages severity", () => {
    const games = Array.from({ length: 4 }, (_, i) => ({ gameId: `g${i}`, playedAt: daysAgo(0) }));
    const events = [
      { gameId: "g0", motif: "hanging_piece" as const, evalSwing: 30 },
      { gameId: "g0", motif: "hanging_piece" as const, evalSwing: 10 },
      { gameId: "g1", motif: "hanging_piece" as const, evalSwing: 20 },
      { gameId: "unknown", motif: "hanging_piece" as const, evalSwing: 90 }, // not an analyzed game
    ];
    const hp = aggregateWeaknesses(games, events, NOW).find((x) => x.motif === "hanging_piece")!;
    expect(hp).toMatchObject({ opportunities: 4, misses: 2, events: 3, severity: 20, decayedRate: 0.5 });
    expect(hp.shrunkScore).toBeCloseTo((2 + PRIOR_ALPHA) / (4 + PRIOR_ALPHA + PRIOR_BETA), 4);
    const fork = aggregateWeaknesses(games, events, NOW).find((x) => x.motif === "fork_or_double_attack")!;
    expect(fork).toMatchObject({ misses: 0, events: 0, severity: null, decayedRate: 0 });
  });

  it("weights recent games more than old ones", () => {
    const games = [
      { gameId: "new", playedAt: daysAgo(0) },
      { gameId: "old", playedAt: daysAgo(180) },
    ];
    const recent = aggregateWeaknesses(games, [{ gameId: "new", motif: "missed_win", evalSwing: 20 }], NOW)[6]!;
    const stale = aggregateWeaknesses(games, [{ gameId: "old", motif: "missed_win", evalSwing: 20 }], NOW)[6]!;
    expect(recent.motif).toBe("missed_win");
    expect(recent.shrunkScore!).toBeGreaterThan(stale.shrunkScore!);
  });

  it("confidence: low < 10 weighted games <= medium <= 30 < high", () => {
    expect(confidenceFor(9.9)).toBe("low");
    expect(confidenceFor(10)).toBe("medium");
    expect(confidenceFor(30)).toBe("medium");
    expect(confidenceFor(30.1)).toBe("high");
  });

  it("counts found events separately: they never raise the miss rate", () => {
    const games = [{ gameId: "g0", playedAt: daysAgo(0) }, { gameId: "g1", playedAt: daysAgo(0) }];
    const events = [
      { gameId: "g0", motif: "fork_or_double_attack" as const, role: "found" as const, evalSwing: 40 },
      { gameId: "g1", motif: "fork_or_double_attack" as const, role: "found" as const, evalSwing: 20 },
      { gameId: "g1", motif: "fork_or_double_attack" as const, role: "allowed" as const, evalSwing: 30 },
    ];
    const fork = aggregateWeaknesses(games, events, NOW).find((x) => x.motif === "fork_or_double_attack")!;
    expect(fork).toMatchObject({ opportunities: 2, misses: 1, events: 1, found: 2, severity: 30, decayedRate: 0.5 });
    const onlyFound = aggregateWeaknesses(games, events.slice(0, 2), NOW).find((x) => x.motif === "fork_or_double_attack")!;
    expect(onlyFound).toMatchObject({ misses: 0, events: 0, found: 2, severity: null, decayedRate: 0 });
  });
});
