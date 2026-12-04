import { z } from "zod";

export const DEFAULT_AFTER_LOGIN = "/dashboard";

const BASE = "http://chessus.invalid";

/** Path part only: everything before the first `?` or `#`. */
const pathPart = (p: string) => p.split(/[?#]/, 1)[0] ?? "";

/** `.` / `..` segments: URL normalisation would rewrite them (`/..//x` → `//x`). */
const DOT_SEGMENT = /(^|\/)\.{1,2}(\/|$)/;
/** Encoded `.`, `/` or `\` in the path: the same tricks, percent-encoded. */
const ENCODED_TRICK = /%(2e|2f|5c)/i;
const SAME_ORIGIN_PATH = /^\/(?![/\\])/;
/** The sign-in flow itself: /login and /auth/... are never a destination after signing in. */
const AUTH_FLOW = /^\/(login|auth)(\/|$)/i;

/**
 * A same-origin, path-only redirect target. Rejects absolute URLs, protocol-relative
 * `//evil.com`, backslash tricks (`/\evil.com`), control characters, dot segments and their
 * percent-encoded forms (`/..//evil.com` and `/%2e%2e//evil.com` normalise to `//evil.com`), so the
 * `next` query param can never become an open redirect.
 */
export const nextPathSchema = z
  .string()
  .max(200)
  .regex(SAME_ORIGIN_PATH, "must be a relative path")
  .refine((p) => !/[\\\u0000-\u001f\u007f]/.test(p), "invalid characters")
  .refine((p) => !DOT_SEGMENT.test(pathPart(p)) && !ENCODED_TRICK.test(pathPart(p)), "no dot segments or encoded separators")
  .refine((p) => {
    try {
      return new URL(p, BASE).origin === BASE;
    } catch {
      return false;
    }
  }, "must stay on this origin");

/**
 * Returns a safe, ASCII-only path (percent-encoded by the URL parser), so it can always be used
 * in a `Location` header: raw non-ASCII would throw a ByteString TypeError (a 500) there.
 * The NORMALISED result is validated again (SEC-02): whatever the parser produced must still be
 * a single-slash same-origin path.
 */
export function safeNextPath(raw: string | null | undefined): string {
  const parsed = nextPathSchema.safeParse(raw);
  if (!parsed.success) return DEFAULT_AFTER_LOGIN;
  const u = new URL(parsed.data, BASE);
  if (u.origin !== BASE) return DEFAULT_AFTER_LOGIN;
  // Never send a signed-in user back into the sign-in flow: /login redirects signed-in users to
  // `next`, so next=/login (or /login/, which Next.js redirects to /login) would loop forever.
  if (AUTH_FLOW.test(u.pathname)) return DEFAULT_AFTER_LOGIN;
  const out = `${u.pathname}${u.search}${u.hash}`;
  return SAME_ORIGIN_PATH.test(out) ? out : DEFAULT_AFTER_LOGIN;
}
