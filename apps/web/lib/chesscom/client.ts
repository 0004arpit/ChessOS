import "server-only";
import { z } from "zod";

/**
 * Read-only Chess.com PubAPI client (server side: browsers can't set User-Agent).
 * Callers must make requests serially; the import route also holds an import_leases slot.
 */
const BASE = "https://api.chess.com/pub";
const TIMEOUT_MS = 15_000;

function userAgent(): string {
  const contact = process.env.CHESSCOM_CONTACT?.trim();
  return contact
    ? `Chessus/1.0 (https://chessus.vercel.app; contact: ${contact})`
    : "Chessus/1.0 (https://chessus.vercel.app)";
}

export class ChessComError extends Error {
  constructor(
    readonly kind: "not_found" | "rate_limited" | "upstream" | "timeout",
    message: string,
    readonly retryAfter?: number,
  ) {
    super(message);
    this.name = "ChessComError";
  }
}

type Got = { status: 200; json: unknown; etag: string | null } | { status: 304 };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function get(path: string, etag?: string | null): Promise<Got> {
  for (let attempt = 0; ; attempt++) {
    const headers: Record<string, string> = { "User-Agent": userAgent(), Accept: "application/json" };
    if (etag) headers["If-None-Match"] = etag;
    let res: Response;
    try {
      res = await fetch(`${BASE}${path}`, { headers, cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch (err) {
      const timeout = err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
      throw new ChessComError(timeout ? "timeout" : "upstream", "Chess.com did not respond.");
    }
    if (res.status === 304) return { status: 304 };
    if (res.status === 404 || res.status === 410) throw new ChessComError("not_found", "Not found on Chess.com.");
    if (res.status === 429) {
      const ra = Number(res.headers.get("retry-after"));
      const wait = Number.isFinite(ra) && ra > 0 ? ra : 2 ** attempt * 2;
      // One short in-request backoff (with jitter); beyond that, hand the wait to the browser.
      if (attempt === 0 && wait <= 5) {
        await sleep(wait * 1000 + Math.random() * 500);
        continue;
      }
      throw new ChessComError("rate_limited", "Chess.com is rate limiting requests.", wait);
    }
    if (!res.ok) throw new ChessComError("upstream", `Chess.com returned ${res.status}.`);
    let json: unknown;
    try {
      json = await res.json();
    } catch {
      throw new ChessComError("upstream", "Chess.com returned a response that is not JSON.");
    }
    return { status: 200, json, etag: res.headers.get("etag") };
  }
}

const playerSchema = z.object({ username: z.string(), player_id: z.number().optional() });
const archivesSchema = z.object({ archives: z.array(z.string()) });
const monthSchema = z.object({ games: z.array(z.unknown()) });

/** Verifies the account exists. `username` must already be validated + lower-cased. */
export async function fetchPlayer(username: string) {
  const r = await get(`/player/${encodeURIComponent(username)}`);
  if (r.status !== 200) throw new ChessComError("upstream", "Unexpected 304.");
  const p = playerSchema.safeParse(r.json);
  if (!p.success) throw new ChessComError("upstream", "Unexpected player response.");
  return p.data;
}

/** Archive months as "YYYY-MM", oldest first. */
export async function fetchArchiveMonths(username: string): Promise<string[]> {
  const r = await get(`/player/${encodeURIComponent(username)}/games/archives`);
  if (r.status !== 200) throw new ChessComError("upstream", "Unexpected 304.");
  const a = archivesSchema.safeParse(r.json);
  if (!a.success) throw new ChessComError("upstream", "Unexpected archives response.");
  return a.data.archives
    .map((u) => /\/games\/(\d{4})\/(\d{2})$/.exec(u))
    .filter((m): m is RegExpExecArray => m !== null)
    .map((m) => `${m[1]}-${m[2]}`)
    .sort();
}

/** One month of games, or notModified when the stored ETag still matches. */
export async function fetchMonth(
  username: string,
  yearMonth: string,
  etag: string | null,
): Promise<{ notModified: true } | { notModified: false; games: unknown[]; etag: string | null }> {
  const [y, m] = yearMonth.split("-");
  const r = await get(`/player/${encodeURIComponent(username)}/games/${y}/${m}`, etag);
  if (r.status === 304) return { notModified: true };
  const parsed = monthSchema.safeParse(r.json);
  if (!parsed.success) throw new ChessComError("upstream", "Unexpected month response.");
  return { notModified: false, games: parsed.data.games, etag: r.etag };
}
