import { describe, expect, it } from "vitest";
import { currentYearMonth, isMonthSealed } from "./months";

describe("isMonthSealed", () => {
  it("is false for the current month and during the 48 h grace window", () => {
    expect(isMonthSealed("2026-11", new Date("2026-11-30T12:00:00Z"))).toBe(false);
    expect(isMonthSealed("2026-11", new Date("2026-12-01T00:00:00Z"))).toBe(false);
    expect(isMonthSealed("2026-11", new Date("2026-12-02T23:59:59Z"))).toBe(false);
  });
  it("is true from 00:00 UTC on the 3rd of the next month", () => {
    expect(isMonthSealed("2026-11", new Date("2026-12-03T00:00:00Z"))).toBe(true);
    expect(isMonthSealed("2026-09", new Date("2026-11-30T00:00:00Z"))).toBe(true);
  });
  it("handles the December -> January rollover", () => {
    expect(isMonthSealed("2026-12", new Date("2027-01-02T12:00:00Z"))).toBe(false);
    expect(isMonthSealed("2026-12", new Date("2027-01-03T00:00:00Z"))).toBe(true);
  });
  it("rejects malformed input", () => {
    expect(isMonthSealed("2026-1", new Date())).toBe(false);
  });
});

describe("currentYearMonth", () => {
  it("uses UTC", () => {
    expect(currentYearMonth(new Date("2026-12-31T23:30:00Z"))).toBe("2026-12");
  });
});
