import { describe, expect, it } from "vitest";
import { winPercent } from "./index";

describe("winPercent (sanity)", () => {
  it("is 50% for a level position", () => {
    expect(winPercent(0)).toBe(50);
  });

  it("is symmetric around 0", () => {
    expect(winPercent(300) + winPercent(-300)).toBeCloseTo(100, 10);
  });

  it("is monotonic and bounded", () => {
    expect(winPercent(100)).toBeGreaterThan(winPercent(50));
    expect(winPercent(10_000)).toBeLessThanOrEqual(100);
    expect(winPercent(-10_000)).toBeGreaterThanOrEqual(0);
  });
});
