import { z } from "zod";
import { apiError, ok, readJson, requireUser } from "@/lib/api/http";
import { hitRateLimit } from "@/lib/api/rate-limit";
import { recomputeWeaknesses } from "@/lib/analysis/insights-store";
import { IMPORT_TIME_CLASSES } from "@/lib/chesscom/import-options";
import { createAdminClient } from "@/lib/supabase/admin";
import { PAGE_SIZE } from "@/lib/supabase/pages";

export const runtime = "nodejs";

/** Ids per DELETE ... in.(...) request, so the URL stays well under PostgREST/proxy limits. */
const DELETE_CHUNK = 200;
const RATE = { bucket: "games_prune", windowSeconds: 3600, max: 30 };

const bodySchema = z.object({
  count: z.number().int().min(1).max(1500),
  timeClass: z.enum(IMPORT_TIME_CLASSES).optional(),
});

/**
 * Permanently deletes the user's oldest `count` games (optionally of one time class).
 * ON DELETE CASCADE removes their game_analysis, tactic_events, puzzles and puzzle_reviews;
 * the weakness profile is then recomputed when analyzed games were among them.
 */
export async function POST(request: Request) {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const userId = auth.user.id; // the ONLY source of user_id for the service-role delete below

  const body = await readJson(request, bodySchema, 1024);
  if ("error" in body) return body.error;
  const { count, timeClass } = body.data;

  const admin = createAdminClient();
  const rl = await hitRateLimit(admin, userId, RATE);
  if (rl === "error") return apiError(500, "server_error", "Rate limiter unavailable.");
  if (rl === "limited") return apiError(429, "rate_limited", "Too many removals this hour. Try again later.", { retryAfter: 600 });

  // Oldest first, ties broken by id so the selection is deterministic. Paged: max_rows = 1000.
  const victims: { id: string; analysis_status: string }[] = [];
  while (victims.length < count) {
    const from = victims.length;
    const to = Math.min(count, from + PAGE_SIZE) - 1;
    let q = admin
      .from("games")
      .select("id, analysis_status")
      .eq("user_id", userId)
      .order("played_at", { ascending: true, nullsFirst: true })
      .order("id", { ascending: true })
      .range(from, to);
    if (timeClass) q = q.eq("time_class", timeClass);
    const { data, error } = await q;
    if (error) {
      console.error("[games/prune] select failed:", error.message);
      return apiError(500, "server_error", "Could not load your games.");
    }
    victims.push(...(data ?? []));
    if (!data || data.length < to - from + 1) break;
  }

  let deletedCount = 0;
  let analyzedDeletedCount = 0;
  const analyzed = new Set(victims.filter((g) => g.analysis_status === "done").map((g) => g.id));
  for (let i = 0; i < victims.length; i += DELETE_CHUNK) {
    const ids = victims.slice(i, i + DELETE_CHUNK).map((g) => g.id);
    const { data, error } = await admin.from("games").delete().eq("user_id", userId).in("id", ids).select("id");
    if (error) {
      console.error("[games/prune] delete failed:", error.message);
      return apiError(500, "server_error", `Removal stopped after ${deletedCount} game(s). Try again.`, { deletedCount });
    }
    for (const row of data ?? []) {
      deletedCount++;
      if (analyzed.has(row.id)) analyzedDeletedCount++;
    }
  }

  let insights: "updated" | "unchanged" | "failed" = "unchanged";
  if (analyzedDeletedCount > 0) {
    try {
      await recomputeWeaknesses(admin, userId);
      insights = "updated";
    } catch (err) {
      insights = "failed";
      console.error("[games/prune] weakness recompute failed:", err instanceof Error ? err.message : err);
    }
  }

  const { count: remaining } = await admin.from("games").select("id", { count: "exact", head: true }).eq("user_id", userId);
  return ok({ deletedCount, analyzedDeletedCount, remainingGames: remaining ?? null, insights });
}
