import { describe, expect, it } from "vitest";
import { MOVE_CLASSES, TACTIC_MOTIFS } from "@chessus/core";
import { Constants } from "@/lib/supabase/database.types";
import { bookPliesOf } from "@/lib/analysis/view";
import { parseSummary } from "@/lib/analysis/summary";
import { type InsightExampleRow, type InsightOpeningRow, type InsightOverallRow, buildInsights } from "./build";

const counts = (o: Partial<Record<(typeof MOVE_CLASSES)[number], number>>) => MOVE_CLASSES.map((c) => o[c] ?? 0);
const summary = (white: { acpl: number; moves: number; c: number[] }, black: { acpl: number; moves: number; c: number[] }) => ({
  v: 1,
  bookPlies: 4,
  opening: { eco: "C50", name: "Italian Game" },
  white: { acpl: white.acpl, moves: white.moves, counts: white.c },
  black: { acpl: black.acpl, moves: black.moves, counts: black.c },
});

// Aggregation itself now runs in SQL (supabase/tests/read-models.test.ts checks it on the same
// fixture the old JavaScript version used). These tests cover the formatting on top of it.
const overall: InsightOverallRow = {
  games: 4,
  analyzed: 3,
  accuracy_white: 85,
  accuracy_black: 75,
  accuracy: 81.66666,
  acpl: 30.4,
  moves: 75,
  summarised: 3,
  class_counts: counts({ inaccuracy: 3, mistake: 2, blunder: 2 }),
};
const example = (motif: InsightExampleRow["motif"], game_id: string, ply: number, eval_swing: number, o: Partial<InsightExampleRow> = {}): InsightExampleRow => ({
  motif,
  game_id,
  ply,
  role: "allowed",
  eval_swing,
  opponent: `opp-${game_id}`,
  played_at: "2026-11-01T00:00:00+00:00",
  ...o,
});
const opening = (label: string, o: Partial<InsightOpeningRow> = {}): InsightOpeningRow => ({
  label,
  color: "white",
  eco: null,
  games: 1,
  wins: 1,
  draws: 0,
  losses: 0,
  analyzed: 0,
  accuracy: null,
  ...o,
});
const empty = { overall: null, examples: [], openings: [], weaknesses: [] };

describe("buildInsights", () => {
  it("rounds the overall stats and turns class counts into rates", () => {
    const { overall: o } = buildInsights({ ...empty, overall });
    expect(o.games).toBe(4);
    expect(o.analyzed).toBe(3);
    expect(o.accuracyAsWhite).toBe(85);
    expect(o.accuracyAsBlack).toBe(75);
    expect(o.accuracy).toBe(81.7);
    expect(o.acpl).toBe(30);
    expect(o.moves).toBe(75);
    expect(o.rates.blunder).toEqual({ per100: 2.7, perGame: 0.67 });
    expect(o.rates.mistake.perGame).toBe(0.67);
    expect(o.rates.inaccuracy.per100).toBe(4);
  });

  it("ranks weaknesses by score, drops motifs never missed, and keeps the worst examples in SQL order", () => {
    const { weaknesses } = buildInsights({
      ...empty,
      examples: [
        example("hanging_piece", "g2", 9, 50, { role: "missed" }),
        example("hanging_piece", "g1", 21, 30),
        example("hanging_piece", "g1", 31, 10),
        example("hanging_piece", "g1", 41, 5), // a 4th example is cut
        example("fork_or_double_attack", "g3", 12, 40),
        example("hanging_piece", "g2", 30, 90, { role: "found" }), // never an example
      ],
      weaknesses: [
        { motif: "fork_or_double_attack", opportunities: 3, misses: 1, events: 1, found: 0, severity: 40, shrunk_score: 0.27, confidence: "low" },
        { motif: "hanging_piece", opportunities: 3, misses: 2, events: 4, found: 1, severity: 23.75, shrunk_score: 0.36, confidence: "low" },
        { motif: "pin_or_skewer", opportunities: 3, misses: 0, events: 0, found: 0, severity: null, shrunk_score: 0.18, confidence: "low" },
      ],
    });
    expect(weaknesses.map((w) => w.motif)).toEqual(["hanging_piece", "fork_or_double_attack"]);
    expect(weaknesses[0]!.label).toBe("Hanging piece");
    expect(weaknesses[0]!.found).toBe(1);
    expect(weaknesses[0]!.examples.map((e) => `${e.gameId}:${e.ply}`)).toEqual(["g2:9", "g1:21", "g1:31"]);
    expect(weaknesses[1]!.examples[0]).toMatchObject({ gameId: "g3", ply: 12, opponent: "opp-g3" });
  });

  it("scores openings, keeps those with >= 2 games, most played first", () => {
    const { openings } = buildInsights({
      ...empty,
      openings: [
        opening("Italian Game", { color: "black", eco: "C50", analyzed: 1, accuracy: 75 }),
        opening("Sicilian Defense", { eco: "B20", games: 3, wins: 1, draws: 1, losses: 1, analyzed: 2, accuracy: 85.04 }),
      ],
    });
    expect(openings).toHaveLength(1);
    expect(openings[0]).toMatchObject({
      key: "Sicilian Defense|white",
      name: "Sicilian Defense",
      eco: "B20",
      color: "white",
      games: 3,
      wins: 1,
      draws: 1,
      losses: 1,
      score: 50,
      accuracy: 85,
      analyzed: 2,
    });
  });

  it("falls back to every opening when nothing has 2 games", () => {
    const { openings } = buildInsights({ ...empty, openings: [opening("Italian Game", { color: "black", eco: "C50", analyzed: 1, accuracy: 75 })] });
    expect(openings).toEqual([expect.objectContaining({ name: "Italian Game", eco: "C50", color: "black", accuracy: 75 })]);
  });

  it("handles a user with no games (or no overview row)", () => {
    const r = buildInsights(empty);
    expect(r.overall).toMatchObject({ games: 0, analyzed: 0, accuracy: null, acpl: null });
    expect(r.overall.rates.blunder).toEqual({ per100: null, perGame: null });
    expect(r.openings).toEqual([]);
  });
});

describe("summary + book helpers", () => {
  it("parseSummary rejects old/malformed rows", () => {
    expect(parseSummary(null)).toBeNull();
    expect(parseSummary({ v: 2 })).toBeNull();
    expect(parseSummary(analysesSample())).not.toBeNull();
  });

  it("bookPliesOf counts the leading book classes only", () => {
    const BOOK = MOVE_CLASSES.indexOf("book");
    expect(bookPliesOf([BOOK, BOOK, 0, BOOK])).toBe(2);
    expect(bookPliesOf([0, BOOK])).toBe(0);
    expect(bookPliesOf([])).toBe(0);
  });

  it("the core motif list matches the database enum exactly", () => {
    expect([...TACTIC_MOTIFS].sort()).toEqual([...Constants.public.Enums.tactic_motif].sort());
  });
});

function analysesSample() {
  return summary({ acpl: 1, moves: 1, c: counts({}) }, { acpl: 1, moves: 1, c: counts({}) });
}
