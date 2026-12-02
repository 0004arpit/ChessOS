import { validateFen } from "chess.js";
import { z } from "zod";
import { apiError, ok, readJson, requireUser } from "@/lib/api/http";
import { CACHE_LOOKUP_RATE, hitRateLimit } from "@/lib/api/rate-limit";
import { ANALYSIS_DEPTHS, CACHE_LOOKUP_MAX, ENGINE_ID } from "@/lib/analysis/config";
import { fenKey, normalizeFen } from "@/lib/analysis/fen";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";

const bodySchema = z.object({
  fens: z.array(z.string().min(10).max(100)).min(1).max(CACHE_LOOKUP_MAX),
  depth: z.number().int().refine((d) => (ANALYSIS_DEPTHS as readonly number[]).includes(d), "unsupported depth"),
  engineId: z.literal(ENGINE_ID).default(ENGINE_ID),
});

export interface CacheHit {
  eval: number;
  bestMove: string | null;
  depth: number;
}

/**
 * Returns cached evals (own rows + trusted shared rows, via RLS on the user's own client)
 * at depth >= the requested depth, keyed by the normalized FEN the client sent.
 */
export async function POST(request: Request) {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;

  const body = await readJson(request, bodySchema, 64 * 1024);
  if ("error" in body) return body.error;

  // SEC-07: the counter lives in a service-role table, so the limiter RPC uses the admin client;
  // the cache read itself below still goes through the user's RLS client.
  const rl = await hitRateLimit(createAdminClient(), auth.user.id, CACHE_LOOKUP_RATE);
  if (rl === "error") return apiError(500, "server_error", "Rate limiter unavailable.");
  if (rl === "limited") return apiError(429, "rate_limited", "Too many cache lookups. Try again later.", { retryAfter: 600 });

  const byKey = new Map<number, string>();
  for (const raw of body.data.fens) {
    let norm: string;
    try {
      norm = normalizeFen(raw);
    } catch {
      return apiError(400, "bad_request", "Invalid FEN.");
    }
    if (!validateFen(`${norm} 0 1`).ok) return apiError(400, "bad_request", "Invalid FEN.");
    byKey.set(fenKey(norm), norm);
  }

  const { data, error } = await auth.supabase
    .from("position_cache")
    .select("fen_key, depth, eval, best_move")
    .in("fen_key", [...byKey.keys()])
    .eq("engine_id", body.data.engineId)
    .gte("depth", body.data.depth);
  if (error) return apiError(500, "server_error", "Cache lookup failed.");

  const results: Record<string, CacheHit> = {};
  for (const row of data) {
    const fen = byKey.get(Number(row.fen_key));
    if (!fen) continue;
    const prev = results[fen];
    if (!prev || row.depth > prev.depth) results[fen] = { eval: row.eval, bestMove: row.best_move, depth: row.depth };
  }
  return ok({ results, hits: Object.keys(results).length, requested: byKey.size });
}
