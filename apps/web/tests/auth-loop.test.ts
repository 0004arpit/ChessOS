/**
 * Regression test for the revoked-session redirect loop.
 *
 * A revoked but unexpired session still has a JWT that verifies locally (the proxy's getClaims()),
 * but the auth server rejects it (getUser() → no user). If protected pages and /login judged the
 * session differently, the browser would bounce /dashboard → /login → /dashboard forever. Both now
 * go through getSession(), so they must always agree: this test pins that down.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const getUser = vi.fn();
const signOutFn = vi.fn(async () => ({ error: null }));

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => ({ auth: { getUser, signOut: signOutFn } })),
}));
vi.mock("@/lib/supabase/env", () => ({
  getSupabasePublicEnv: () => ({ url: "http://supabase.test", anonKey: "anon" }),
}));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT ${url}`);
  },
}));

const { requirePageSession } = await import("@/lib/auth/session");
const { default: LoginPage } = await import("@/app/(auth)/login/page");
const { signOut } = await import("@/lib/auth/actions");

const login = (next: string) => LoginPage({ searchParams: Promise.resolve({ next }) });

describe("auth redirect symmetry (revoked-session loop)", () => {
  beforeEach(() => getUser.mockReset());

  it("revoked session: the page sends you to /login, and /login lets you stay", async () => {
    getUser.mockResolvedValue({ data: { user: null }, error: { message: "session revoked" } });
    await expect(requirePageSession("/dashboard")).rejects.toThrow("REDIRECT /login?next=/dashboard");
    await expect(login("/dashboard")).resolves.toBeTruthy(); // renders the form, no redirect back
  });

  it("valid session: the page renders, and /login sends you on to next", async () => {
    const user = { id: "00000000-0000-4000-8000-000000000001" };
    getUser.mockResolvedValue({ data: { user }, error: null });
    await expect(requirePageSession("/dashboard")).resolves.toMatchObject({ user });
    await expect(login("/insights")).rejects.toThrow("REDIRECT /insights");
  });

  it("never redirects /login to itself, whatever next says", async () => {
    getUser.mockResolvedValue({ data: { user: { id: "u" } }, error: null });
    for (const next of ["/login", "/login/", "/auth/callback"]) {
      await expect(login(next)).rejects.toThrow("REDIRECT /dashboard");
    }
  });
});

describe("sign-out", () => {
  it("ends the Supabase session and goes to the landing page (plan Q7)", async () => {
    signOutFn.mockClear();
    await expect(signOut()).rejects.toThrow(/^REDIRECT \/$/);
    expect(signOutFn).toHaveBeenCalledOnce();
  });
});
