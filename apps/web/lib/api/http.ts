import "server-only";
import type { User } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import type { z } from "zod";
import { createClient } from "@/lib/supabase/server";

export type ApiErrorCode =
  | "unauthorized"
  | "bad_request"
  | "payload_too_large"
  | "rate_limited"
  | "quota_exhausted"
  | "account_limit"
  | "not_found"
  | "busy"
  | "upstream_error"
  | "unsupported_game"
  | "server_error";

export function apiError(status: number, code: ApiErrorCode, message: string, extra: Record<string, unknown> = {}) {
  const headers: Record<string, string> = { "Cache-Control": "no-store" };
  if (typeof extra.retryAfter === "number") headers["Retry-After"] = String(Math.ceil(extra.retryAfter));
  return NextResponse.json({ error: { code, message, ...extra } }, { status, headers });
}

export function ok<T>(body: T) {
  return NextResponse.json(body, { headers: { "Cache-Control": "no-store" } });
}

type UserClient = Awaited<ReturnType<typeof createClient>>;

/**
 * The signed-in user, verified with the Auth server (getUser, not just the JWT).
 * Explicit return type: an inferred union of object literals would give the success branch an
 * optional `error?: undefined`, so `"error" in auth` would not narrow and every route's return
 * type would include `undefined`.
 */
export async function requireUser(): Promise<{ error: NextResponse } | { user: User; supabase: UserClient }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: apiError(401, "unauthorized", "Sign in first.") };
  return { user, supabase };
}

/**
 * Reads at most `maxBytes` of a request body. Streams the body and stops as soon as the cap is
 * passed (SEC-10), so a chunked request without Content-Length is never buffered in full.
 */
export async function readBodyCapped(
  request: Request,
  maxBytes: number,
): Promise<{ text: string } | { tooLarge: true } | { unreadable: true }> {
  if (!request.body) {
    // No stream (e.g. a GET-like Request, or some test doubles): fall back to text(), then cap.
    try {
      const text = await request.text();
      return new TextEncoder().encode(text).length > maxBytes ? { tooLarge: true } : { text };
    } catch {
      return { unreadable: true };
    }
  }
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        return { tooLarge: true };
      }
      chunks.push(value);
    }
  } catch {
    return { unreadable: true };
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    bytes.set(c, offset);
    offset += c.byteLength;
  }
  return { text: new TextDecoder().decode(bytes) };
}

/** Reads a JSON body with a hard byte cap (Content-Length is advisory, so the stream is counted). */
export async function readJson<S extends z.ZodType>(
  request: Request,
  schema: S,
  maxBytes: number,
): Promise<{ data: z.infer<S> } | { error: NextResponse }> {
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > maxBytes) return { error: apiError(413, "payload_too_large", `Body exceeds ${maxBytes} bytes.`) };
  const body = await readBodyCapped(request, maxBytes);
  if ("tooLarge" in body) return { error: apiError(413, "payload_too_large", `Body exceeds ${maxBytes} bytes.`) };
  if ("unreadable" in body) return { error: apiError(400, "bad_request", "Could not read body.") };
  let json: unknown;
  try {
    json = JSON.parse(body.text);
  } catch {
    return { error: apiError(400, "bad_request", "Body must be JSON.") };
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) {
    return {
      error: apiError(400, "bad_request", "Invalid request.", {
        issues: parsed.error.issues.slice(0, 5).map((i) => ({ path: i.path.join("."), message: i.message })),
      }),
    };
  }
  return { data: parsed.data };
}
