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

  // SEC-02: inputs that pass a naive "starts with a single /" check but NORMALISE to `//host`.
  it.each([
    "/..//evil.example",
    "/.//evil.example",
    "/%2e%2e//evil.example",
    "/%2E%2E//evil.example",
    "/%2e//evil.example",
    "/x/..//..//evil.example",
    "/%2f/evil.example",
    "/%2F%2Fevil.example",
    "/%5cevil.example",
    "/a/../b",
    "/a/./b",
    "/..",
    "/.",
  ])("rejects dot segments and encoded separators: %j", (p) => {
    expect(safeNextPath(p)).toBe(DEFAULT_AFTER_LOGIN);
  });

  it("never returns a protocol-relative or backslash target, whatever the input", () => {
    const tricky = ["/..//a", "/.//a", "/%2e%2e//a", "/\\a", "//a", "/a/..//b", "/./\\a", "/ /a"];
    for (const t of tricky) expect(safeNextPath(t)).toMatch(/^\/(?![/\\])/);
  });

  it.each(["/dashboard?tab=1", "/games/123?next=/x#y", "/puzzles?motif=fork_or_double_attack&status=all"])(
    "keeps legitimate paths with query strings: %s",
    (p) => {
      expect(safeNextPath(p)).toBe(p);
    },
  );

  it("does not treat dots inside names or the query as dot segments", () => {
    expect(safeNextPath("/games/a.b")).toBe("/games/a.b");
    expect(safeNextPath("/games?file=../x")).toBe("/games?file=../x");
  });

  it("never points back into the sign-in flow (it would loop for a signed-in user)", () => {
    for (const p of ["/login", "/login/", "/login?next=/login", "/LOGIN", "/auth/callback", "/auth", "/login#x"]) {
      expect(safeNextPath(p)).toBe(DEFAULT_AFTER_LOGIN);
    }
    expect(safeNextPath("/loginhelp")).toBe("/loginhelp");
    expect(safeNextPath("/games?from=/login")).toBe("/games?from=/login");
  });
});
