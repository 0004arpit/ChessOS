import { describe, expect, it } from "vitest";
import { DEFAULT_AFTER_LOGIN, safeNextPath } from "./safe-next-path";

describe("safeNextPath", () => {
  it.each(["/dashboard", "/games/123?tab=report", "/a/b#c"])("keeps same-origin path %s", (p) => {
    expect(safeNextPath(p)).toBe(p);
  });

  it("percent-encodes non-ASCII paths so they are valid in a Location header", () => {
    const out = safeNextPath("/🚀");
    expect(out).toBe("/%F0%9F%9A%80");
    expect(() => new Headers({ Location: out })).not.toThrow();
  });

  it("percent-encodes non-ASCII in query and hash too", () => {
    const out = safeNextPath("/games?q=é#ü");
    expect(out).toBe("/games?q=%C3%A9#%C3%BC");
    expect(() => new Headers({ Location: out })).not.toThrow();
  });

  it.each([
    null,
    undefined,
    "",
    "dashboard",
    "//evil.com",
    "/\\evil.com",
    "https://evil.com",
    "javascript:alert(1)",
    "/ok\nnot-ok",
    `/${"a".repeat(300)}`,
  ])("falls back for %j", (p) => {
    expect(safeNextPath(p)).toBe(DEFAULT_AFTER_LOGIN);
  });
});
