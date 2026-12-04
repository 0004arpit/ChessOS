import { z } from "zod";
import { schedule } from "@chessus/core";
import { apiError, ok, readJson, requireUser } from "@/lib/api/http";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";

const RATE = { bucket: "puzzle_review", windowSeconds: 3600, max: 600 };

const bodySchema = z.object({
  puzzleId: z.uuid(),
  outcome: z.enum(["solved", "hint", "failed"]),
  timeMs: z.number().int().min(0).max(3_600_000),
});

/**
 * Records one puzzle attempt and schedules the next review with SM-2.
 * Ownership comes from RLS (the user's client only sees their own puzzles); the review row is
 * written with the user's client too (puzzle_reviews is client-writable for own rows).
 */
export async function POST(request: Request) {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const userId = auth.user.id;

  const body = await readJson(request, bodySchema, 1024);
  if ("error" in body) return body.error;
  const { puzzleId, outcome, timeMs } = body.data;

  const { data: puzzle, error: pErr } = await auth.supabase.from("puzzles").select("id").eq("id", puzzleId).maybeSingle();
  if (pErr) return apiError(500, "server_error", "Could not load the puzzle.");
  if (!puzzle) return apiError(404, "not_found", "Puzzle not found.");

  const { data: allowed, error: rlErr } = await createAdminClient().rpc("hit_rate_limit", {
    p_user_id: userId,
    p_bucket: RATE.bucket,
    p_window_seconds: RATE.windowSeconds,
    p_max: RATE.max,
  });
  if (rlErr) return apiError(500, "server_error", "Rate limiter unavailable.");
  if (!allowed) return apiError(429, "rate_limited", "Too many reviews. Take a break.", { retryAfter: 600 });

  const { data: prev, error: rErr } = await auth.supabase
    .from("puzzle_reviews")
    .select("ease_factor, interval_days, reps, lapses")
    .eq("puzzle_id", puzzle.id)
    .maybeSingle();
  if (rErr) return apiError(500, "server_error", "Could not load the review.");

  const now = new Date();
  const next = schedule(
    prev ? { easeFactor: prev.ease_factor, intervalDays: prev.interval_days, repetitions: prev.reps, lapses: prev.lapses } : null,
    outcome,
    now,
  );
  const { error: wErr } = await auth.supabase.from("puzzle_reviews").upsert(
    {
      puzzle_id: puzzle.id,
      user_id: userId,
      due_at: next.nextDueAt.toISOString(),
      ease_factor: next.easeFactor,
      interval_days: next.intervalDays,
      reps: next.repetitions,
      lapses: next.lapses,
      state: next.state,
      last_review_at: now.toISOString(),
      last_outcome: outcome,
      last_time_ms: timeMs,
    },
    { onConflict: "puzzle_id" },
  );
  if (wErr) {
    console.error("[puzzles/review]", wErr.message);
    return apiError(500, "server_error", "Could not save the review.");
  }

  return ok({
    review: {
      puzzleId: puzzle.id,
      outcome,
      nextDueAt: next.nextDueAt.toISOString(),
      intervalDays: next.intervalDays,
      easeFactor: next.easeFactor,
      repetitions: next.repetitions,
      lapses: next.lapses,
    },
  });
}
