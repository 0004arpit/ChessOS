/**
 * Formatting for /insights: overall stats, ranked weaknesses with example positions, and the
 * top openings. The heavy lifting (scanning every game, analysis and event) happens in SQL
 * (insights_overall / insights_examples / insights_openings, migration 20261206090000); this module
 * only rounds, ranks and cuts the already-aggregated rows, so it stays a pure, testable function.
 */
import { MOTIF_LABELS, type TacticMotif, moveClassCode } from "@chessus/core";

/** insights_overall(): one row (null when the user has no profile yet). */
export interface InsightOverallRow {
  games: number;
  analyzed: number;
  accuracy_white: number | null;
  accuracy_black: number | null;
  accuracy: number | null;
  acpl: number | null;
  moves: number;
  /** Analyzed games with a well-formed summary. */
  summarised: number;
  /** Element-wise sum of the user's side `counts`, indexed like MOVE_CLASSES. */
  class_counts: number[];
}
/** insights_examples(): already ordered (worst first) and cut per motif. */
export interface InsightExampleRow {
  motif: TacticMotif;
  game_id: string;
  ply: number;
  role: "found" | "missed" | "allowed";
  eval_swing: number;
  opponent: string;
  played_at: string;
}
/** insights_openings(): one row per (label, colour), before the top-N cut. */
export interface InsightOpeningRow {
  label: string;
  color: "white" | "black";
  eco: string | null;
  games: number;
  wins: number;
  draws: number;
  losses: number;
  analyzed: number;
  accuracy: number | null;
}
export interface InsightWeakness {
  motif: TacticMotif;
  opportunities: number;
  misses: number;
  events: number;
  found: number;
  severity: number | null;
  shrunk_score: number | null;
  confidence: "low" | "medium" | "high";
}

export interface Example {
  gameId: string;
  ply: number;
  role: InsightExampleRow["role"];
  swing: number;
  opponent: string;
  playedAt: string;
}

export interface Insights {
  overall: {
    games: number;
    analyzed: number;
    accuracyAsWhite: number | null;
    accuracyAsBlack: number | null;
    accuracy: number | null;
    acpl: number | null;
    /** Your non-book moves in analyzed games with a stored summary. */
    moves: number;
    /** Per 100 of your moves, and per game. */
    rates: Record<"inaccuracy" | "mistake" | "blunder", { per100: number | null; perGame: number | null }>;
  };
  weaknesses: {
    motif: TacticMotif;
    label: string;
    games: number;
    opportunities: number;
    events: number;
    found: number;
    severity: number | null;
    score: number | null;
    confidence: InsightWeakness["confidence"];
    examples: Example[];
  }[];
  openings: {
    key: string;
    eco: string | null;
    name: string;
    color: "white" | "black";
    games: number;
    wins: number;
    draws: number;
    losses: number;
    /** Points per game for you, 0-100%. */
    score: number;
    accuracy: number | null;
    analyzed: number;
  }[];
}

export const MIN_OPENING_GAMES = 2;
export const MAX_OPENINGS = 15;
export const EXAMPLES_PER_MOTIF = 3;

const round1 = (x: number | null) => (x === null ? null : Math.round(x * 10) / 10);

export function buildInsights(input: {
  overall: InsightOverallRow | null;
  examples: InsightExampleRow[];
  openings: InsightOpeningRow[];
  weaknesses: InsightWeakness[];
}): Insights {
  // ---- overall ----
  const o = input.overall;
  const moves = o?.moves ?? 0;
  const summarised = o?.summarised ?? 0;
  const classCount = (k: "inaccuracy" | "mistake" | "blunder") => o?.class_counts[moveClassCode(k)] ?? 0;
  const rate = (n: number) => ({
    per100: moves ? round1((n / moves) * 100) : null,
    perGame: summarised ? Math.round((n / summarised) * 100) / 100 : null,
  });

  // ---- weaknesses ----
  const examplesByMotif = new Map<TacticMotif, Example[]>();
  for (const e of input.examples) {
    if (e.role === "found") continue; // examples show mistakes, not successes (SQL excludes them too)
    const list = examplesByMotif.get(e.motif) ?? [];
    list.push({ gameId: e.game_id, ply: e.ply, role: e.role, swing: e.eval_swing, opponent: e.opponent, playedAt: e.played_at });
    examplesByMotif.set(e.motif, list);
  }
  const weaknesses = input.weaknesses
    .filter((w) => w.misses > 0)
    .sort((a, b) => (b.shrunk_score ?? 0) - (a.shrunk_score ?? 0) || b.events - a.events || a.motif.localeCompare(b.motif))
    .map((w) => ({
      motif: w.motif,
      label: MOTIF_LABELS[w.motif],
      games: w.misses,
      opportunities: w.opportunities,
      events: w.events,
      found: w.found,
      severity: w.severity,
      score: w.shrunk_score,
      confidence: w.confidence,
      examples: (examplesByMotif.get(w.motif) ?? []).slice(0, EXAMPLES_PER_MOTIF),
    }));

  // ---- openings ----
  const all = input.openings.map((r) => ({
    key: `${r.label}|${r.color}`,
    eco: r.eco,
    name: r.label,
    color: r.color,
    games: r.games,
    wins: r.wins,
    draws: r.draws,
    losses: r.losses,
    score: Math.round(((r.wins + r.draws / 2) / r.games) * 1000) / 10,
    accuracy: round1(r.accuracy),
    analyzed: r.analyzed,
  }));
  const frequent = all.filter((x) => x.games >= MIN_OPENING_GAMES);
  const openings = (frequent.length ? frequent : all)
    .sort((a, b) => b.games - a.games || a.name.localeCompare(b.name) || a.color.localeCompare(b.color))
    .slice(0, MAX_OPENINGS);

  return {
    overall: {
      games: o?.games ?? 0,
      analyzed: o?.analyzed ?? 0,
      accuracyAsWhite: round1(o?.accuracy_white ?? null),
      accuracyAsBlack: round1(o?.accuracy_black ?? null),
      accuracy: round1(o?.accuracy ?? null),
      acpl: o?.acpl === null || o?.acpl === undefined ? null : Math.round(o.acpl),
      moves,
      rates: {
        inaccuracy: rate(classCount("inaccuracy")),
        mistake: rate(classCount("mistake")),
        blunder: rate(classCount("blunder")),
      },
    },
    weaknesses,
    openings,
  };
}
