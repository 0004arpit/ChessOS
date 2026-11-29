import { type NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import type { LoginErrorCode } from "@/lib/auth/login-errors";
import { safeNextPath } from "@/lib/auth/safe-next-path";
import { createClient } from "@/lib/supabase/server";

// OAuth (Google/GitHub) and magic-link (PKCE) redirects land here with ?code=...
const querySchema = z.object({
  code: z.string().min(1).max(1024).optional(),
  next: z.string().optional(),
  error: z.string().max(200).optional(),
  error_description: z.string().max(500).optional(),
});

/**
 * Relative 303 redirect. The browser resolves it against the URL it actually used, so we never
 * build an absolute URL from request.nextUrl.origin (which reflects the server's bind host,
 * e.g. localhost vs 127.0.0.1, and would drop the session cookie) or from a spoofable Host header.
 * `path` must be ASCII (safeNextPath guarantees this).
 */
function redirectTo(path: string) {
  return new NextResponse(null, { status: 303, headers: { Location: path } });
}

/** Only fixed codes go back to /login; it maps them to fixed messages. */
function toLogin(code: LoginErrorCode) {
  return redirectTo(`/login?error=${code}`);
}

export async function GET(request: NextRequest) {
  const parsed = querySchema.safeParse(Object.fromEntries(request.nextUrl.searchParams));
  if (!parsed.success) return toLogin("invalid_link");

  const { code, next, error, error_description } = parsed.data;
  if (error) {
    // Provider text stays in server logs (JSON-quoted); the user only sees our fixed message.
    console.warn("[auth/callback] provider error", JSON.stringify({ error, error_description }));
    return toLogin(error === "access_denied" ? "access_denied" : "provider_error");
  }
  if (!code) return toLogin("missing_code");

  const supabase = await createClient();
  const { error: exchangeError } = await supabase.auth.exchangeCodeForSession(code);
  if (exchangeError) {
    console.warn("[auth/callback] code exchange failed", JSON.stringify({ code: exchangeError.code, status: exchangeError.status }));
    return toLogin("exchange_failed");
  }

  return redirectTo(safeNextPath(next));
}
