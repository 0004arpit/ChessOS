/**
 * Baseline HTTP security headers (SEC-05), applied to every route by next.config.ts.
 * Pure module (no Next imports) so it can be unit-tested and imported by the config.
 */

/**
 * Origin of the Supabase project (auth + PostgREST), for connect-src / form-action.
 * Validated with `new URL`, so only an http(s) origin is ever put into the policy; when the value
 * is unset or malformed (fresh checkout) the policy simply allows 'self'.
 */
export function supabaseOrigin(raw: string | undefined): string | null {
  if (!raw) return null;
  try {
    const u = new URL(raw);
    return u.protocol === "https:" || u.protocol === "http:" ? u.origin : null;
  } catch {
    return null;
  }
}

export function contentSecurityPolicy(origin: string | null, dev: boolean): string {
  const supa = origin ? ` ${origin}` : "";
  return [
    "default-src 'self'",
    // 'unsafe-inline': Next's inline bootstrap scripts (no nonce setup). 'wasm-unsafe-eval': the
    // Stockfish WASM engine. 'unsafe-eval' only for `next dev` (React Refresh), never in builds.
    `script-src 'self' 'wasm-unsafe-eval' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}`,
    "worker-src 'self' blob:",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data:",
    `connect-src 'self'${supa}${dev ? " ws: wss:" : ""}`,
    "frame-ancestors 'none'",
    "base-uri 'self'",
    `form-action 'self'${supa}`,
    "object-src 'none'",
  ].join("; ");
}

export function securityHeaders(env: { supabaseUrl: string | undefined; dev: boolean }) {
  return [
    { key: "Content-Security-Policy", value: contentSecurityPolicy(supabaseOrigin(env.supabaseUrl), env.dev) },
    { key: "X-Frame-Options", value: "DENY" },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  ];
}
