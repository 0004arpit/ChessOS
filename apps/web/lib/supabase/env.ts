/**
 * Public Supabase config. Safe for the browser: the anon key only grants what RLS allows.
 * The literal `process.env.NEXT_PUBLIC_*` reads let Next inline them at build time.
 * The service-role key is never read here: only the server-only `lib/supabase/admin.ts` reads it.
 */
export function getSupabasePublicEnv(): { url: string; anonKey: string } | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) return null;
  return { url, anonKey };
}

export function requireSupabasePublicEnv(): { url: string; anonKey: string } {
  const env = getSupabasePublicEnv();
  if (!env) {
    throw new Error(
      "Missing NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY. Copy .env.example to apps/web/.env.local.",
    );
  }
  return env;
}
