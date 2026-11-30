import { describe, expect, it } from "vitest";
import { INITIAL_SRS, MIN_EASE, schedule } from "./srs";

const NOW = new Date("2026-12-01T12:00:00Z");
const days = (d: Date) => (d.getTime() - NOW.getTime()) / 86_400_000;

describe("SM-2 schedule", () => {
  it("solved: 1 day, then 6 days, then interval x ease", () => {
    const r1 = schedule(null, "solved", NOW);
    expect(r1).toMatchObject({ repetitions: 1, intervalDays: 1, easeFactor: 2.6, state: 1, lapses: 0 });
    expect(days(r1.nextDueAt)).toBe(1);
    const r2 = schedule(r1, "solved", NOW);
    expect(r2).toMatchObject({ repetitions: 2, intervalDays: 6, easeFactor: 2.7, state: 2 });
    const r3 = schedule(r2, "solved", NOW);
    expect(r3.intervalDays).toBe(Math.round(6 * 2.8));
    expect(days(r3.nextDueAt)).toBe(r3.intervalDays);
  });

  it("hint: still a pass, but the ease drops by 0.14", () => {
    const r = schedule(INITIAL_SRS, "hint", NOW);
    expect(r).toMatchObject({ repetitions: 1, intervalDays: 1 });
    expect(r.easeFactor).toBeCloseTo(2.36, 10);
  });

  it("failed: back tomorrow, streak reset, lapse counted only after it was learned", () => {
    const fresh = schedule(null, "failed", NOW);
    expect(fresh).toMatchObject({ repetitions: 0, intervalDays: 1, lapses: 0, state: 1 });
    expect(fresh.easeFactor).toBeCloseTo(1.96, 10);
    const learned = schedule({ easeFactor: 2.5, intervalDays: 15, repetitions: 3, lapses: 0 }, "failed", NOW);
    expect(learned).toMatchObject({ repetitions: 0, intervalDays: 1, lapses: 1, state: 3 });
  });

  it("never lets the ease fall below 1.3", () => {
    let s = schedule(null, "failed", NOW);
    for (let i = 0; i < 10; i++) s = schedule(s, "failed", NOW);
    expect(s.easeFactor).toBe(MIN_EASE);
  });
});
