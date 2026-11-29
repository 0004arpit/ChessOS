import { z } from "zod";

export const DEFAULT_AFTER_LOGIN = "/dashboard";

const BASE = "http://chessos.invalid";

/**
 * A same-origin, path-only redirect target. Rejects absolute URLs, protocol-relative
 * `//evil.com`, backslash tricks (`/\evil.com`), and control characters, so the
 * `next` query param can never become an open redirect.
 */
export const nextPathSchema = z
  .string()
  .max(200)
  .regex(/^\/(?![/\\])/, "must be a relative path")
  .refine((p) => !/[\\\u0000-\u001f\u007f]/.test(p), "invalid characters")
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
 */
export function safeNextPath(raw: string | null | undefined): string {
  const parsed = nextPathSchema.safeParse(raw);
  if (!parsed.success) return DEFAULT_AFTER_LOGIN;
  const u = new URL(parsed.data, BASE);
  return `${u.pathname}${u.search}${u.hash}`;
}
