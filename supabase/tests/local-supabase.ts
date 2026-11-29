import { execFileSync } from "node:child_process";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../../apps/web/lib/supabase/database.types";

export type Db = SupabaseClient<Database>;

interface LocalConfig {
  url: string;
  anonKey: string;
  serviceRoleKey: string;
}

/**
 * Local stack credentials: from env (SUPABASE_URL / SUPABASE_ANON_KEY / SUPABASE_SERVICE_ROLE_KEY)
 * or, if unset, from `supabase status -o json`. Refuses to run against anything but localhost.
 */
export function loadLocalConfig(): LocalConfig {
  let url = process.env.SUPABASE_URL;
  let anonKey = process.env.SUPABASE_ANON_KEY;
  let serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !anonKey || !serviceRoleKey) {
    let raw: string;
    try {
      raw = execFileSync("pnpm", ["exec", "supabase", "status", "-o", "json"], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      });
    } catch {
      throw new Error("Local Supabase is not running. Start it with `pnpm db:start`, then `pnpm db:reset`.");
    }
    const s = JSON.parse(raw) as Record<string, string | undefined>;
    url ??= s.API_URL;
    anonKey ??= s.ANON_KEY;
    serviceRoleKey ??= s.SERVICE_ROLE_KEY;
  }
  if (!url || !anonKey || !serviceRoleKey) throw new Error("Could not resolve local Supabase credentials.");
  const host = new URL(url).hostname;
  if (host !== "127.0.0.1" && host !== "localhost") {
    throw new Error(`RLS tests create and delete users; refusing to run against non-local host ${host}.`);
  }
  return { url, anonKey, serviceRoleKey };
}

export function makeClient(url: string, key: string): Db {
  return createClient<Database>(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}
