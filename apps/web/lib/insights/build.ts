/**
 * Pure aggregation for /insights: overall stats, ranked weaknesses with example positions,
 * and per-opening results. Input rows come from RLS-scoped queries of the user's own data.
 */
import { MOTIF_LABELS, type TacticMotif, moveClassCode } from "@chessos/core";
import { type AnalysisSummary, parseSummary } from "@/lib/analysis/summary";

export interface InsightGame {
  id: string;
  played_at: string;
  user_color: "white" | "black";
  result: "win" | "loss" | "draw";
  eco: string | null;
  opening: string | null;
  white_username: string | null;
  black_username: string | null;
}
export interface InsightAnalysis {
  game_id: string;
  accuracy_white: number | null;
  accuracy_black: number | null;
  summary: unknown;
}
export interface InsightEvent {
  game_id: string;
  ply: number;
  motif: TacticMotif;
  role: "found" | "missed" | "allowed";
  eval_swing: number;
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
  role: InsightEvent["role"];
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

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const round1 = (x: number | null) => (x === null ? null : Math.round(x * 10) / 10);

export function buildInsights(input: {
  games: InsightGame[];
  analyses: InsightAnalysis[];
  events: InsightEvent[];
  weaknesses: InsightWeakness[];
}): Insights {
  const gameById = new Map(input.games.map((g) => [g.id, g]));
  const analyses = input.analyses.filter((a) => gameById.has(a.game_id));
  const byGame = new Map(analyses.map((a) => [a.game_id, a]));

  // ---- overall ----
  const accW: number[] = [];
  const accB: number[] = [];
  const acpls: number[] = [];
  let moves = 0;
  let summarised = 0;
  const counts = { inaccuracy: 0, mistake: 0, blunder: 0 };
  for (const a of analyses) {
    const g = gameById.get(a.game_id)!;
    const acc = g.user_color === "white" ? a.accuracy_white : a.accuracy_black;
    if (acc !== null) (g.user_color === "white" ? accW : accB).push(acc);
    const s: AnalysisSummary | null = parseSummary(a.summary);
    if (!s) continue;
    const side = g.user_color === "white" ? s.white : s.black;
    summarised++;
    moves += side.moves;
    if (side.acpl !== null) acpls.push(side.acpl);
    for (const k of ["inaccuracy", "mistake", "blunder"] as const) counts[k] += side.counts[moveClassCode(k)] ?? 0;
  }
  const rate = (n: number) => ({
    per100: moves ? round1((n / moves) * 100) : null,
    perGame: summarised ? Math.round((n / summarised) * 100) / 100 : null,
  });

  // ---- weaknesses ----
  const examplesByMotif = new Map<TacticMotif, Example[]>();
  for (const e of input.events) {
    const g = gameById.get(e.game_id);
    if (!g || e.role === "found") continue; // examples show mistakes, not successes
    const list = examplesByMotif.get(e.motif) ?? [];
    list.push({
      gameId: e.game_id,
      ply: e.ply,
      role: e.role,
      swing: e.eval_swing,
      opponent: (g.user_color === "white" ? g.black_username : g.white_username) ?? "Opponent",
      playedAt: g.played_at,
    });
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
      examples: (examplesByMotif.get(w.motif) ?? [])
        .sort((a, b) => b.swing - a.swing || b.playedAt.localeCompare(a.playedAt) || a.ply - b.ply)
        .slice(0, EXAMPLES_PER_MOTIF),
    }));

  // ---- openings (all games for results, analyzed games for accuracy) ----
  const groups = new Map<string, Insights["openings"][number] & { accs: number[] }>();
  for (const g of input.games) {
    const s = parseSummary(byGame.get(g.id)?.summary);
    const name = g.opening ?? s?.opening?.name ?? null;
    const eco = g.eco ?? s?.opening?.eco ?? null;
    const label = name ?? (eco ? `ECO ${eco}` : "Unknown opening");
    const key = `${label}|${g.user_color}`;
    const grp = groups.get(key) ?? {
      key,
      eco,
      name: label,
      color: g.user_color,
      games: 0,
      wins: 0,
      draws: 0,
      losses: 0,
      score: 0,
      accuracy: null,
      analyzed: 0,
      accs: [],
    };
    grp.eco ??= eco;
    grp.games++;
    if (g.result === "win") grp.wins++;
    else if (g.result === "draw") grp.draws++;
    else grp.losses++;
    const a = byGame.get(g.id);
    if (a) {
      grp.analyzed++;
      const acc = g.user_color === "white" ? a.accuracy_white : a.accuracy_black;
      if (acc !== null) grp.accs.push(acc);
    }
    groups.set(key, grp);
  }
  const all = [...groups.values()].map(({ accs, ...o }) => ({
    ...o,
    score: Math.round(((o.wins + o.draws / 2) / o.games) * 1000) / 10,
    accuracy: round1(mean(accs)),
  }));
  const frequent = all.filter((o) => o.games >= MIN_OPENING_GAMES);
  const openings = (frequent.length ? frequent : all)
    .sort((a, b) => b.games - a.games || a.name.localeCompare(b.name) || a.color.localeCompare(b.color))
    .slice(0, MAX_OPENINGS);

  return {
    overall: {
      games: input.games.length,
      analyzed: analyses.length,
      accuracyAsWhite: round1(mean(accW)),
      accuracyAsBlack: round1(mean(accB)),
      accuracy: round1(mean([...accW, ...accB])),
      acpl: acpls.length ? Math.round(mean(acpls)!) : null,
      moves,
      rates: { inaccuracy: rate(counts.inaccuracy), mistake: rate(counts.mistake), blunder: rate(counts.blunder) },
    },
    weaknesses,
    openings,
  };
}
