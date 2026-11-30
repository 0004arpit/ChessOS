import { createHash } from "node:crypto";
import type { Database } from "@/lib/supabase/database.types";
import { replayPgn } from "@/lib/analysis/positions";

type Enums = Database["public"]["Enums"];
export type TimeClass = Enums["time_class"];
export type PieceColor = Enums["piece_color"];
export type GameResult = Enums["game_result"];

/** A `games` row minus the ownership columns (user_id / account_id are set by the route). */
export interface NormalizedGame {
  platform_game_url: string;
  pgn: string;
  played_at: string;
  time_class: TimeClass;
  user_color: PieceColor;
  result: GameResult;
  white_rating: number | null;
  black_rating: number | null;
  white_username: string | null;
  black_username: string | null;
  time_control: string | null;
  eco: string | null;
  opening: string | null;
  ply_count: number;
}

export type Normalized = { ok: true; game: NormalizedGame } | { ok: false; reason: SkipReason };
export type SkipReason =
  | "variant"
  | "no_pgn"
  | "bad_url"
  | "not_a_player"
  | "invalid_pgn"
  | "unfinished"
  | "too_long"
  | "too_many_plies"
  | "bad_shape";

export const MAX_PGN_CHARS = 100_000; // games.pgn check
export const MAX_PLIES = 2000; // games.ply_count check

/** Estimated duration (base + 40 * increment) buckets, like Chess.com/Lichess. */
export function timeClassFromTimeControl(tc: string | null | undefined): TimeClass {
  if (!tc || tc === "-" || tc === "?") return "classical";
  if (/^\d+\/\d+$/.test(tc)) return "daily"; // "1/86400" = days per move
  const m = /^(\d+)(?:\+(\d+))?/.exec(tc);
  if (!m) return "classical";
  const est = Number(m[1]) + 40 * Number(m[2] ?? 0);
  if (est < 180) return "bullet";
  if (est < 600) return "blitz";
  if (est < 1800) return "rapid";
  return "classical";
}

export function ratingOrNull(v: unknown): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
  return Number.isInteger(n) && n >= 0 && n <= 4000 ? n : null;
}

export function ecoOrNull(v: unknown): string | null {
  return typeof v === "string" && /^[A-E][0-9]{2}$/.test(v) ? v : null;
}

const clip = (s: string | null | undefined, n: number) => (s ? s.slice(0, n) : null);
export const usernameOrNull = (s: string | null | undefined) => clip(s?.trim() || null, 60);
export const timeControlOrNull = (s: string | null | undefined) => clip(s?.trim() || null, 30);

/** "https://www.chess.com/openings/Italian-Game-Two-Knights-Defense" -> "Italian Game Two Knights Defense". */
export function openingFromEcoUrl(url: unknown): string | null {
  if (typeof url !== "string") return null;
  const m = /\/openings\/([^/?#]+)/.exec(url);
  if (!m?.[1]) return null;
  let name: string;
  try {
    name = decodeURIComponent(m[1]);
  } catch {
    return null;
  }
  return clip(name.replace(/-/g, " ").replace(/\s+/g, " ").trim() || null, 120);
}

/** Canonical Chess.com game URL, or null. Accepts live and daily games. */
export function chessComGameUrl(url: unknown): string | null {
  if (typeof url !== "string") return null;
  const m = /^https:\/\/(?:www\.)?chess\.com\/game\/(live|daily)\/(\d{1,20})(?:[/?#].*)?$/.exec(url.trim());
  return m ? `https://www.chess.com/game/${m[1]}/${m[2]}` : null;
}

export function resultFromPgn(tag: string | undefined, color: PieceColor): GameResult | null {
  if (tag === "1/2-1/2") return "draw";
  if (tag === "1-0") return color === "white" ? "win" : "loss";
  if (tag === "0-1") return color === "black" ? "win" : "loss";
  return null;
}

/** Replays with chess.js (validates every move) and returns ply count + headers. */
export function inspectPgn(pgn: string) {
  const parsed = replayPgn(pgn);
  const last = parsed.positions[parsed.positions.length - 1]!;
  return { plies: parsed.positions.length - 1, headers: parsed.headers, final: last };
}

/** Dedup key for an uploaded game without a Chess.com link: hash of players, date and moves. */
export function pgnDedupKey(headers: Record<string, string>, sanMoves: readonly string[]): string {
  const h = createHash("sha256");
  h.update([headers.White ?? "", headers.Black ?? "", headers.Date ?? "", headers.FEN ?? ""].join("\u0000"));
  h.update("\u0001");
  h.update(sanMoves.join(" "));
  return `pgn:${h.digest("hex")}`;
}
