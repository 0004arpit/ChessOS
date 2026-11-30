import "server-only";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "./database.types";
import { requireSupabasePublicEnv } from "./env";

/**
 * Service-role client: BYPASSES RLS. Server route handlers only, for writes to the
 * server-managed tables (games, chess_accounts, archive_months, game_analysis) and the
 * lease / rate-limit RPCs. Every query MUST scope rows by a user id that came from
 * supabase.auth.getUser() on the request, never from the request body.
 */
export function createAdminClient() {
  const { url } = requireSupabasePublicEnv();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error("Missing SUPABASE_SERVICE_ROLE_KEY (server env only).");
  return createClient<Database>(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

export type AdminClient = ReturnType<typeof createAdminClient>;
