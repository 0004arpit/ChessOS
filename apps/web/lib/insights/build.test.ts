import { describe, expect, it } from "vitest";
import { MOVE_CLASSES, TACTIC_MOTIFS } from "@chessos/core";
import { Constants } from "@/lib/supabase/database.types";
import { bookPliesOf } from "@/lib/analysis/view";
import { parseSummary } from "@/lib/analysis/summary";
import { type InsightGame, buildInsights } from "./build";

const counts = (o: Partial<Record<(typeof MOVE_CLASSES)[number], number>>) => MOVE_CLASSES.map((c) => o[c] ?? 0);
const summary = (white: { acpl: number; moves: number; c: number[] }, black: { acpl: number; moves: number; c: number[] }) => ({
  v: 1,
  bookPlies: 4,
  opening: { eco: "C50", name: "Italian Game" },
  white: { acpl: white.acpl, moves: white.moves, counts: white.c },
  black: { acpl: black.acpl, moves: black.moves, counts: black.c },
});

const game = (id: string, o: Partial<InsightGame> = {}): InsightGame => ({
  id,
  played_at: "2026-11-01T00:00:00Z",
  user_color: "white",
  result: "win",
  eco: null,
  opening: null,
  white_username: "me",
  black_username: `opp-${id}`,
  ...o,
});

describe("buildInsights", () => {
  const games = [
    game("g1", { opening: "Sicilian Defense", eco: "B20", result: "loss" }),
    game("g2", { opening: "Sicilian Defense", eco: "B20", result: "draw" }),
    game("g3", { user_color: "black", white_username: "opp-g3", black_username: "me" }), // opening from the summary
    game("g4", { opening: "Sicilian Defense", eco: "B20", result: "win" }), // not analyzed
  ];
  const analyses = [
    {
      game_id: "g1",
      accuracy_white: 80,
      accuracy_black: 60,
      summary: summary({ acpl: 40, moves: 20, c: counts({ blunder: 2, mistake: 1 }) }, { acpl: 90, moves: 20, c: counts({ blunder: 5 }) }),
    },
    {
      game_id: "g2",
      accuracy_white: 90,
      accuracy_black: 70,
      summary: summary({ acpl: 20, moves: 30, c: counts({ inaccuracy: 3 }) }, { acpl: 50, moves: 30, c: counts({}) }),
    },
    {
      game_id: "g3",
      accuracy_white: 50,
      accuracy_black: 75,
      summary: summary({ acpl: 99, moves: 25, c: counts({ blunder: 9 }) }, { acpl: 30, moves: 25, c: counts({ mistake: 1 }) }),
    },
    { game_id: "foreign", accuracy_white: 1, accuracy_black: 1, summary: null }, // not one of the user's games: ignored
  ];

  it("computes overall stats from the user's side only", () => {
    const { overall } = buildInsights({ games, analyses, events: [], weaknesses: [] });
    expect(overall.games).toBe(4);
    expect(overall.analyzed).toBe(3);
    expect(overall.accuracyAsWhite).toBe(85);
    expect(overall.accuracyAsBlack).toBe(75);
    expect(overall.accuracy).toBeCloseTo(81.7, 1);
    expect(overall.acpl).toBe(30); // (40 + 20 + 30) / 3
    expect(overall.moves).toBe(75);
    expect(overall.rates.blunder).toEqual({ per100: 2.7, perGame: 0.67 });
    expect(overall.rates.mistake.perGame).toBe(0.67);
    expect(overall.rates.inaccuracy.per100).toBe(4);
  });

  it("ranks weaknesses by score and links each to its worst examples", () => {
    const { weaknesses } = buildInsights({
      games,
      analyses,
      events: [
        { game_id: "g1", ply: 21, motif: "hanging_piece", role: "allowed", eval_swing: 30 },
        { game_id: "g2", ply: 9, motif: "hanging_piece", role: "missed", eval_swing: 50 },
        { game_id: "g1", ply: 31, motif: "hanging_piece", role: "allowed", eval_swing: 10 },
        { game_id: "g1", ply: 41, motif: "hanging_piece", role: "allowed", eval_swing: 5 },
        { game_id: "g3", ply: 12, motif: "fork_or_double_attack", role: "allowed", eval_swing: 40 },
        { game_id: "g2", ply: 30, motif: "hanging_piece", role: "found", eval_swing: 90 }, // not an example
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

  it("groups openings by name and colour, with W/D/L, score and analyzed-only accuracy", () => {
    const { openings } = buildInsights({ games, analyses, events: [], weaknesses: [] });
    // Only the Sicilian has >= 2 games, so the single Italian game is filtered out.
    expect(openings).toHaveLength(1);
    expect(openings[0]).toMatchObject({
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

  it("falls back to every opening (and the book's opening name) when nothing has 2 games", () => {
    const { openings } = buildInsights({ games: [games[2]!], analyses, events: [], weaknesses: [] });
    expect(openings).toEqual([expect.objectContaining({ name: "Italian Game", eco: "C50", color: "black", accuracy: 75 })]);
  });

  it("handles a user with no games", () => {
    const r = buildInsights({ games: [], analyses: [], events: [], weaknesses: [] });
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
