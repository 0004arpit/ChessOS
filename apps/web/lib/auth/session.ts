import "server-only";
import { redirect } from "next/navigation";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";

/**
 * The signed-in user for this request, verified with the Auth server (`getUser()`, not just the
 * JWT), plus the per-request Supabase client acting as that user.
 *
 * Wrapped in React `cache()`, so a layout, a page and their helpers share ONE Auth round trip per
 * request. Every page and /login use this same helper: if /login checked the session more
 * strictly than the pages (or the other way round), a revoked-but-unexpired session would bounce
 * between /login and /dashboard forever.
 */
export const getSession = cache(async () => {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return { supabase, user };
});

/** For protected pages: the session, or a redirect to /login that returns to `nextPath`. */
export async function requirePageSession(nextPath: string) {
  const session = await getSession();
  if (!session.user) redirect(`/login?next=${nextPath}`);
  return { supabase: session.supabase, user: session.user };
}
