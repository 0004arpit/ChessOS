import { describe, expect, it } from "vitest";
import { LOGIN_ERROR_MESSAGES, loginErrorMessage } from "./login-errors";

describe("loginErrorMessage", () => {
  it.each(Object.entries(LOGIN_ERROR_MESSAGES))("maps %s to its fixed message", (code, msg) => {
    expect(loginErrorMessage(code)).toBe(msg);
  });

  it("never reflects unknown input", () => {
    const crafted = "Your account is locked. Call +1-555-0100 to restore it.";
    const msg = loginErrorMessage(crafted);
    expect(msg).toBe("Sign-in failed. Please try again.");
    expect(msg).not.toContain("555");
  });

  it("ignores prototype keys", () => {
    expect(loginErrorMessage("toString")).toBe("Sign-in failed. Please try again.");
    expect(loginErrorMessage("__proto__")).toBe("Sign-in failed. Please try again.");
  });

  it.each([undefined, null, "", ["access_denied"]])("returns null for %j", (v) => {
    expect(loginErrorMessage(v)).toBeNull();
  });
});
