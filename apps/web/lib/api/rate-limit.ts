import "server-only";
import type { AdminClient } from "@/lib/supabase/admin";

export interface RateLimit {
  bucket: string;
  windowSeconds: number;
  max: number;
}

/** Charges one hit to a fixed-window bucket (service-role RPC). */
export async function hitRateLimit(admin: AdminClient, userId: string, r: RateLimit): Promise<"ok" | "limited" | "error"> {
  const { data, error } = await admin.rpc("hit_rate_limit", {
    p_user_id: userId,
    p_bucket: r.bucket,
    p_window_seconds: r.windowSeconds,
    p_max: r.max,
  });
  if (error) return "error";
  return data ? "ok" : "limited";
}

/** Chess.com import buckets, shared by every route that holds an import lease. */
export const IMPORT_RATE: RateLimit = { bucket: "import", windowSeconds: 3600, max: 60 };
export const IMPORT_BURST: RateLimit = { bucket: "import_attempt", windowSeconds: 60, max: 30 };

/** Read endpoints (SEC-07): generous for real use, but no unbounded DB amplification. */
export const CACHE_LOOKUP_RATE: RateLimit = { bucket: "cache_lookup", windowSeconds: 3600, max: 600 };
export const GAMES_PENDING_RATE: RateLimit = { bucket: "games_pending", windowSeconds: 3600, max: 300 };
