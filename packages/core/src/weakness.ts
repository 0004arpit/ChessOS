/**
 * Weakness profile math (project plan, "Weakness score").
 *
 * Unit of opportunity = one analyzed game of the user. A game counts as a miss for a motif when
 * the detector found at least one "missed" or "allowed" event of that motif in it. "found" events
 * (the user executed the tactic) never count as misses; they are reported separately.
 * Each game is weighted by its age (60-day half-life), then the miss rate is pulled toward a 25% prior (alpha = 2, beta = 6) so a
 * handful of games can't produce an extreme score. Confidence comes from the weighted game count.
 */
import { TACTIC_MOTIFS, type TacticMotif, type TacticRole } from "./tactics";

export const HALF_LIFE_DAYS = 60;
export const PRIOR_ALPHA = 2;
export const PRIOR_BETA = 6;

export type Confidence = "low" | "medium" | "high";

export interface WeaknessGame {
  gameId: string;
  /** ISO timestamp. */
  playedAt: string;
}

export interface WeaknessEventInput {
  gameId: string;
  motif: TacticMotif;
  /** Defaults to "missed" (pre-v2 callers). */
  role?: TacticRole;
  /** Win% swing of the event (0-100). */
  evalSwing: number;
}

export interface WeaknessScore {
  motif: TacticMotif;
  /** Analyzed games. */
  opportunities: number;
  /** Games with at least one missed / allowed event of this motif. */
  misses: number;
  /** Total missed + allowed events of this motif. */
  events: number;
  /** Times the user played this motif themselves (role "found"). */
  found: number;
  /** Mean win% swing of the events, or null when there are none. */
  severity: number | null;
  /** Age-weighted miss rate (0-1), null without games. */
  decayedRate: number | null;
  /** Age-weighted miss rate shrunk toward the prior (0-1), null without games. */
  shrunkScore: number | null;
  confidence: Confidence;
}

const DAY_MS = 86_400_000;

export function ageWeight(playedAt: string, now: Date): number {
  const age = Math.max(0, (now.getTime() - Date.parse(playedAt)) / DAY_MS);
  return Number.isFinite(age) ? 0.5 ** (age / HALF_LIFE_DAYS) : 0;
}

export function confidenceFor(weightedGames: number): Confidence {
  if (weightedGames < 10) return "low";
  if (weightedGames <= 30) return "medium";
  return "high";
}

/** One score per motif (every motif, so stale scores are overwritten with zeros). */
export function aggregateWeaknesses(
  games: readonly WeaknessGame[],
  events: readonly WeaknessEventInput[],
  now: Date = new Date(),
): WeaknessScore[] {
  const weights = new Map(games.map((g) => [g.gameId, ageWeight(g.playedAt, now)]));
  const totalW = [...weights.values()].reduce((a, b) => a + b, 0);

  return TACTIC_MOTIFS.map((motif) => {
    const ofMotif = events.filter((e) => e.motif === motif && weights.has(e.gameId));
    const mine = ofMotif.filter((e) => (e.role ?? "missed") !== "found");
    const hitGames = new Set(mine.map((e) => e.gameId));
    const missW = [...hitGames].reduce((a, id) => a + weights.get(id)!, 0);
    const has = games.length > 0;
    return {
      motif,
      opportunities: games.length,
      misses: hitGames.size,
      events: mine.length,
      found: ofMotif.length - mine.length,
      severity: mine.length ? round2(mine.reduce((a, e) => a + e.evalSwing, 0) / mine.length) : null,
      decayedRate: has && totalW > 0 ? round4(missW / totalW) : has ? 0 : null,
      shrunkScore: has ? round4((missW + PRIOR_ALPHA) / (totalW + PRIOR_ALPHA + PRIOR_BETA)) : null,
      confidence: confidenceFor(totalW),
    };
  });
}

const round2 = (x: number) => Math.round(x * 100) / 100;
const round4 = (x: number) => Math.round(x * 10000) / 10000;
