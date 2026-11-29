import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import type { Database } from "./database.types";
import { requireSupabasePublicEnv } from "./env";

/**
 * Per-request server client acting AS THE SIGNED-IN USER (anon key + session cookie),
 * so every query is still subject to RLS. Create a new one per request.
 */
export async function createClient() {
  // cookies() first: it marks the route as dynamic, so it is never prerendered at build time.
  const cookieStore = await cookies();
  const { url, anonKey } = requireSupabasePublicEnv();
  return createServerClient<Database>(url, anonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) cookieStore.set(name, value, options);
        } catch {
          // Called from a Server Component, which cannot set cookies. Safe to ignore:
          // proxy.ts refreshes the session cookie on every request.
        }
      },
    },
  });
}
