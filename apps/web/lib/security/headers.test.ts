import { describe, expect, it } from "vitest";
import { contentSecurityPolicy, securityHeaders, supabaseOrigin } from "./headers";

const directive = (csp: string, name: string) => csp.split("; ").find((d) => d.startsWith(`${name} `));

describe("security headers (SEC-05)", () => {
  it("derives only a clean http(s) origin from the Supabase URL", () => {
    expect(supabaseOrigin("http://127.0.0.1:54321")).toBe("http://127.0.0.1:54321");
    expect(supabaseOrigin("https://abcd.supabase.co/rest/v1?x=1")).toBe("https://abcd.supabase.co");
    expect(supabaseOrigin(undefined)).toBeNull();
    expect(supabaseOrigin("not a url")).toBeNull();
    expect(supabaseOrigin("javascript:alert(1)")).toBeNull();
    expect(supabaseOrigin("https://x.supabase.co; script-src *")).toBeNull();
  });

  it("builds the production CSP: no eval, no framing, Supabase only where needed", () => {
    const csp = contentSecurityPolicy("https://abcd.supabase.co", false);
    expect(directive(csp, "script-src")).toBe("script-src 'self' 'wasm-unsafe-eval' 'unsafe-inline'");
    expect(directive(csp, "connect-src")).toBe("connect-src 'self' https://abcd.supabase.co");
    expect(directive(csp, "form-action")).toBe("form-action 'self' https://abcd.supabase.co");
    expect(directive(csp, "frame-ancestors")).toBe("frame-ancestors 'none'");
    expect(directive(csp, "worker-src")).toBe("worker-src 'self' blob:");
    expect(directive(csp, "object-src")).toBe("object-src 'none'");
    expect(csp).not.toContain("'unsafe-eval'");
  });

  it("allows 'unsafe-eval' and websockets only in development, and only 'self' without Supabase", () => {
    const dev = contentSecurityPolicy(null, true);
    expect(directive(dev, "script-src")).toContain("'unsafe-eval'");
    expect(directive(dev, "connect-src")).toBe("connect-src 'self' ws: wss:");
    expect(directive(contentSecurityPolicy(null, false), "connect-src")).toBe("connect-src 'self'");
  });

  it("sends the full baseline header set", () => {
    const h = Object.fromEntries(securityHeaders({ supabaseUrl: "http://127.0.0.1:54321", dev: false }).map((x) => [x.key, x.value]));
    expect(h).toMatchObject({
      "X-Frame-Options": "DENY",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "strict-origin-when-cross-origin",
      "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
    });
    expect(h["Content-Security-Policy"]).toContain("connect-src 'self' http://127.0.0.1:54321");
  });
});
