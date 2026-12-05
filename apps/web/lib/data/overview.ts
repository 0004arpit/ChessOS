import "server-only";
import { cache } from "react";
import type { createClient } from "@/lib/supabase/server";

type Client = Awaited<ReturnType<typeof createClient>>;

/** One row of per-user counters (SQL function `user_overview()`, migration 20261206090000). */
export interface Overview {
  games: number;
  analyzed: number;
  pending: number;
  quota: number;
  role: string | null;
  puzzles: number;
  puzzlesDue: number;
  accuracyWhite: number | null;
  accuracyBlack: number | null;
}

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

/**
 * Wrapped in React `cache()`: the app shell (puzzles-due count) and the dashboard share one RPC per
 * request, because both receive the same cached client from `getSession()`.
 */
export const loadOverview = cache(async (supabase: Client): Promise<{ overview: Overview; error: string | null }> => {
  const { data, error } = await supabase.rpc("user_overview").maybeSingle();
  return {
    overview: {
      games: num(data?.games) ?? 0,
      analyzed: num(data?.analyzed) ?? 0,
      pending: num(data?.pending) ?? 0,
      quota: num(data?.games_quota) ?? 0,
      role: data?.role ?? null,
      puzzles: num(data?.puzzles) ?? 0,
      puzzlesDue: num(data?.puzzles_due) ?? 0,
      // The generated types say `number`, but avg() over no rows is null.
      accuracyWhite: num(data?.accuracy_white),
      accuracyBlack: num(data?.accuracy_black),
    },
    error: error ? error.message : null,
  };
});
