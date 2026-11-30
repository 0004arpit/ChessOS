/**
 * SM-2 spaced repetition for personal puzzles (SuperMemo 2, as used by Anki's ancestors).
 *
 * Outcomes map to SM-2 quality grades: solved = 5, solved with a hint (or after a wrong try) = 3,
 * failed = 1. A grade below 3 resets the streak and brings the puzzle back the next day.
 */
export type ReviewOutcome = "solved" | "hint" | "failed";

export interface SrsState {
  easeFactor: number;
  intervalDays: number;
  /** Consecutive successful reviews. */
  repetitions: number;
  /** Times the puzzle was failed after being learned at least once. */
  lapses: number;
}

export interface SrsResult extends SrsState {
  nextDueAt: Date;
  /** FSRS-compatible state code kept in puzzle_reviews.state: 1 learning, 2 review, 3 relearning. */
  state: 1 | 2 | 3;
}

export const INITIAL_SRS: SrsState = { easeFactor: 2.5, intervalDays: 0, repetitions: 0, lapses: 0 };
export const MIN_EASE = 1.3;
export const MAX_EASE = 5;
export const MAX_INTERVAL_DAYS = 3650;

export const OUTCOME_QUALITY: Record<ReviewOutcome, number> = { solved: 5, hint: 3, failed: 1 };

const DAY_MS = 86_400_000;

const finiteOr = (x: unknown, fallback: number) => (typeof x === "number" && Number.isFinite(x) ? x : fallback);

/**
 * Makes a stored / caller-supplied state safe: non-finite values fall back to the initial state,
 * then everything is clamped to its valid range (ease [MIN_EASE, MAX_EASE], interval
 * [0, MAX_INTERVAL_DAYS], counts whole numbers >= 0).
 */
export function sanitizeSrs(prev: Partial<SrsState> | null | undefined): SrsState {
  if (!prev) return INITIAL_SRS;
  return {
    easeFactor: Math.min(MAX_EASE, Math.max(MIN_EASE, finiteOr(prev.easeFactor, INITIAL_SRS.easeFactor))),
    intervalDays: Math.min(MAX_INTERVAL_DAYS, Math.max(0, finiteOr(prev.intervalDays, 0))),
    repetitions: Math.min(1_000_000, Math.max(0, Math.floor(finiteOr(prev.repetitions, 0)))),
    lapses: Math.min(1_000_000, Math.max(0, Math.floor(finiteOr(prev.lapses, 0)))),
  };
}

export function schedule(prev: Partial<SrsState> | null, outcome: ReviewOutcome, now: Date = new Date()): SrsResult {
  const s = sanitizeSrs(prev);
  const nowMs = Number.isFinite(now.getTime()) ? now.getTime() : Date.now();
  const q = OUTCOME_QUALITY[outcome];
  // Standard SM-2 ease update, clamped to [MIN_EASE, MAX_EASE].
  const ease = Math.min(MAX_EASE, Math.max(MIN_EASE, s.easeFactor + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02))));

  let repetitions: number;
  let intervalDays: number;
  let lapses = s.lapses;
  let state: SrsResult["state"];
  if (q < 3) {
    if (s.repetitions > 0) lapses++;
    repetitions = 0;
    intervalDays = 1;
    state = s.repetitions > 0 ? 3 : 1;
  } else {
    repetitions = s.repetitions + 1;
    if (repetitions === 1) intervalDays = 1;
    else if (repetitions === 2) intervalDays = 6;
    else intervalDays = Math.round(Math.max(1, s.intervalDays) * ease);
    intervalDays = Math.min(MAX_INTERVAL_DAYS, intervalDays);
    state = repetitions >= 2 ? 2 : 1;
  }
  return {
    easeFactor: Math.round(ease * 1000) / 1000,
    intervalDays,
    repetitions,
    lapses,
    state,
    nextDueAt: new Date(nowMs + intervalDays * DAY_MS),
  };
}
