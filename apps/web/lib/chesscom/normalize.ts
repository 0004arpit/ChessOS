import { z } from "zod";
import {
  MAX_PGN_CHARS,
  MAX_PLIES,
  type Normalized,
  type PieceColor,
  type TimeClass,
  chessComGameUrl,
  ecoOrNull,
  inspectPgn,
  openingFromEcoUrl,
  ratingOrNull,
  timeClassFromTimeControl,
  timeControlOrNull,
  usernameOrNull,
} from "@/lib/games/normalize";

/** Chess.com username rules (also the chess_accounts.username check, lower-cased). */
export const chessComUsernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9_-]{3,25}$/, "Enter a valid Chess.com username");

const player = z.object({
  username: z.string().max(60),
  rating: z.number().optional(),
  result: z.string().max(40),
});

/** Lenient: only the fields we use; unknown keys pass through untouched. */
export const chessComGameSchema = z.object({
  url: z.string().max(300),
  pgn: z.string().optional(),
  time_control: z.string().max(30).optional(),
  end_time: z.number().int().positive(),
  time_class: z.string().max(20).optional(),
  rules: z.string().max(30).optional(),
  eco: z.string().max(400).optional(),
  white: player,
  black: player,
});
export type ChessComGame = z.infer<typeof chessComGameSchema>;

const DRAW_RESULTS = new Set(["agreed", "repetition", "stalemate", "insufficient", "50move", "timevsinsufficient"]);
const TIME_CLASSES = new Set<TimeClass>(["bullet", "blitz", "rapid", "daily"]);

/** Converts one Chess.com archive game into a `games` row for `username` (lower-cased). */
export function normalizeChessComGame(raw: unknown, username: string): Normalized {
  const parsed = chessComGameSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, reason: "bad_shape" };
  const g = parsed.data;
  if ((g.rules ?? "chess") !== "chess") return { ok: false, reason: "variant" };
  if (!g.pgn) return { ok: false, reason: "no_pgn" };
  if (g.pgn.length > MAX_PGN_CHARS) return { ok: false, reason: "too_long" };
  const url = chessComGameUrl(g.url);
  if (!url) return { ok: false, reason: "bad_url" };

  const me = username.toLowerCase();
  let color: PieceColor;
  if (g.white.username.toLowerCase() === me) color = "white";
  else if (g.black.username.toLowerCase() === me) color = "black";
  else return { ok: false, reason: "not_a_player" };

  let info: ReturnType<typeof inspectPgn>;
  try {
    info = inspectPgn(g.pgn);
  } catch {
    return { ok: false, reason: "invalid_pgn" };
  }
  if (info.plies > MAX_PLIES) return { ok: false, reason: "too_many_plies" };

  const mine = color === "white" ? g.white : g.black;
  const result = mine.result === "win" ? "win" : DRAW_RESULTS.has(mine.result) ? "draw" : "loss";
  const tc = g.time_class as TimeClass | undefined;

  return {
    ok: true,
    game: {
      platform_game_url: url,
      pgn: g.pgn,
      played_at: new Date(g.end_time * 1000).toISOString(),
      time_class: tc && TIME_CLASSES.has(tc) ? tc : timeClassFromTimeControl(g.time_control),
      user_color: color,
      result,
      white_rating: ratingOrNull(g.white.rating),
      black_rating: ratingOrNull(g.black.rating),
      white_username: usernameOrNull(g.white.username),
      black_username: usernameOrNull(g.black.username),
      time_control: timeControlOrNull(g.time_control),
      eco: ecoOrNull(info.headers.ECO),
      opening: openingFromEcoUrl(g.eco ?? info.headers.ECOUrl),
      ply_count: info.plies,
    },
  };
}

/** "https://api.chess.com/pub/player/x/games/2024/03" -> "2024-03". */
export function yearMonthFromArchiveUrl(url: string): string | null {
  const m = /\/games\/(\d{4})\/(\d{2})$/.exec(url);
  return m ? `${m[1]}-${m[2]}` : null;
}
