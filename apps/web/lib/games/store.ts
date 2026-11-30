import "server-only";
import type { AdminClient } from "@/lib/supabase/admin";
import type { NormalizedGame } from "./normalize";

const CHUNK = 100;

export class QuotaExceededError extends Error {}

/** games_quota - stored games (never negative). */
export async function quotaRemaining(admin: AdminClient, userId: string): Promise<{ quota: number; used: number; remaining: number }> {
  const [{ data: profile, error: pErr }, { count, error: cErr }] = await Promise.all([
    admin.from("profiles").select("games_quota").eq("id", userId).single(),
    admin.from("games").select("id", { count: "exact", head: true }).eq("user_id", userId),
  ]);
  if (pErr || cErr || !profile) throw new Error(`quota lookup failed: ${pErr?.message ?? cErr?.message}`);
  const used = count ?? 0;
  return { quota: profile.games_quota, used, remaining: Math.max(0, profile.games_quota - used) };
}

/**
 * Inserts the games that this user doesn't already have, newest first, up to `remaining`.
 * Idempotent: ON CONFLICT (user_id, platform_game_url) DO NOTHING. The DB quota trigger is the
 * backstop if two requests race.
 */
export async function insertNewGames(
  admin: AdminClient,
  userId: string,
  accountId: string | null,
  games: NormalizedGame[],
  remaining: number,
): Promise<{ inserted: number; duplicates: number; overQuota: number }> {
  const existing = new Set<string>();
  const urls = [...new Set(games.map((g) => g.platform_game_url))];
  for (let i = 0; i < urls.length; i += CHUNK) {
    const { data, error } = await admin
      .from("games")
      .select("platform_game_url")
      .eq("user_id", userId)
      .in("platform_game_url", urls.slice(i, i + CHUNK));
    if (error) throw new Error(`dedup lookup failed: ${error.message}`);
    for (const r of data) if (r.platform_game_url) existing.add(r.platform_game_url);
  }

  const seen = new Set<string>();
  const fresh = games
    .filter((g) => !existing.has(g.platform_game_url) && !seen.has(g.platform_game_url) && seen.add(g.platform_game_url))
    .sort((a, b) => b.played_at.localeCompare(a.played_at));
  const toInsert = fresh.slice(0, Math.max(0, remaining));

  let inserted = 0;
  for (let i = 0; i < toInsert.length; i += CHUNK) {
    const rows = toInsert.slice(i, i + CHUNK).map((g) => ({ ...g, user_id: userId, account_id: accountId }));
    const { data, error } = await admin
      .from("games")
      .upsert(rows, { onConflict: "user_id,platform_game_url", ignoreDuplicates: true })
      .select("id");
    if (error) {
      if (error.code === "53400") throw new QuotaExceededError(error.message);
      throw new Error(`games insert failed: ${error.message}`);
    }
    inserted += data.length;
  }
  return {
    inserted,
    duplicates: games.length - fresh.length + (toInsert.length - inserted),
    overQuota: fresh.length - toInsert.length,
  };
}
