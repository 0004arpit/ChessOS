import { Chess } from "chess.js";
import {
  MAX_PGN_CHARS,
  MAX_PLIES,
  type NormalizedGame,
  type PieceColor,
  type SkipReason,
  chessComGameUrl,
  ecoOrNull,
  openingFromEcoUrl,
  pgnDedupKey,
  ratingOrNull,
  resultFromPgn,
  timeClassFromTimeControl,
  timeControlOrNull,
  usernameOrNull,
} from "./normalize";
import { replayPgn } from "@/lib/analysis/positions";

export const MAX_UPLOAD_GAMES = 200;

/**
 * Splits a multi-game PGN file. A new game starts at a tag line (`[Tag "`) that follows either
 * a blank line, or a line ending in a game-termination token (1-0, 0-1, 1/2-1/2, *) — some
 * exporters separate games with a single newline.
 */
const GAME_BOUNDARY = /\n\s*\n(?=\s*\[[A-Za-z0-9_]+\s+")|(?<=(?:1-0|0-1|1\/2-1\/2|\*)[ \t]*)\n(?=\s*\[[A-Za-z0-9_]+\s+")/;

export function splitPgn(text: string): string[] {
  return text
    .replace(/^\uFEFF/, "")
    .replace(/\r\n?/g, "\n")
    .split(GAME_BOUNDARY)
    .map((g) => g.trim())
    .filter((g) => g.length > 0);
}

export interface UploadOptions {
  /** Which side the uploader played; "auto" matches White/Black against known usernames. */
  color: PieceColor | "auto";
  /** Lower-cased usernames linked to the account, for "auto". */
  knownUsernames: readonly string[];
  now?: Date;
}

export interface UploadParse {
  games: NormalizedGame[];
  errors: { index: number; reason: SkipReason }[];
  duplicatesInFile: number;
}

/** Parses + validates every game with chess.js and returns `games` rows. */
export function parsePgnUpload(text: string, opts: UploadOptions): UploadParse {
  const chunks = splitPgn(text);
  const games: NormalizedGame[] = [];
  const errors: UploadParse["errors"] = [];
  const seen = new Set<string>();
  let duplicatesInFile = 0;

  chunks.slice(0, MAX_UPLOAD_GAMES).forEach((pgn, index) => {
    const r = normalizeUploadedGame(pgn, opts);
    if (!r.ok) return errors.push({ index, reason: r.reason });
    if (seen.has(r.game.platform_game_url)) return duplicatesInFile++;
    seen.add(r.game.platform_game_url);
    games.push(r.game);
  });
  return { games, errors, duplicatesInFile };
}

export function normalizeUploadedGame(
  pgn: string,
  opts: UploadOptions,
): { ok: true; game: NormalizedGame } | { ok: false; reason: SkipReason } {
  if (pgn.length > MAX_PGN_CHARS) return { ok: false, reason: "too_long" };
  // Before replaying: a Chess960 / variant game often isn't legal standard chess, and should be
  // reported as a variant rather than as an invalid PGN.
  const variant = /^\s*\[Variant\s+"([^"]*)"\s*\]/m.exec(pgn)?.[1]?.trim().toLowerCase();
  if (variant && variant !== "standard" && variant !== "chess") return { ok: false, reason: "variant" };
  let parsed: ReturnType<typeof replayPgn>;
  try {
    parsed = replayPgn(pgn);
  } catch {
    return { ok: false, reason: "invalid_pgn" };
  }
  const { headers, positions } = parsed;
  const plies = positions.length - 1;
  if (plies > MAX_PLIES) return { ok: false, reason: "too_many_plies" };

  const color = pickColor(headers, opts);
  let resultTag = headers.Result;
  if (resultTag !== "1-0" && resultTag !== "0-1" && resultTag !== "1/2-1/2") {
    // "*" or missing: accept only if the board itself says how it ended.
    const end = positions[plies]!.terminal;
    if (end === "checkmate") resultTag = positions[plies]!.fen.split(" ")[1] === "w" ? "0-1" : "1-0";
    else if (end === "stalemate" || end === "draw" || isClaimableDraw(pgn)) resultTag = "1/2-1/2";
    else return { ok: false, reason: "unfinished" };
  }
  const result = resultFromPgn(resultTag, color)!;

  const sans = positions.slice(1).map((p) => p.san!);
  return {
    ok: true,
    game: {
      platform_game_url: chessComGameUrl(headers.Link) ?? pgnDedupKey(headers, sans),
      pgn,
      played_at: playedAt(headers, opts.now ?? new Date()),
      time_class: timeClassFromTimeControl(headers.TimeControl),
      user_color: color,
      result,
      white_rating: ratingOrNull(headers.WhiteElo),
      black_rating: ratingOrNull(headers.BlackElo),
      white_username: usernameOrNull(headers.White === "?" ? null : headers.White),
      black_username: usernameOrNull(headers.Black === "?" ? null : headers.Black),
      time_control: timeControlOrNull(headers.TimeControl === "-" ? null : headers.TimeControl),
      eco: ecoOrNull(headers.ECO),
      opening: openingFromEcoUrl(headers.ECOUrl) ?? (headers.Opening ? headers.Opening.slice(0, 120) : null),
      ply_count: plies,
    },
  };
}

/** Threefold repetition / 50-move rule need the move history, so replay into a Chess instance. */
function isClaimableDraw(pgn: string): boolean {
  try {
    const c = new Chess();
    c.loadPgn(pgn);
    return c.isThreefoldRepetition() || c.isDrawByFiftyMoves();
  } catch {
    return false;
  }
}

function pickColor(headers: Record<string, string>, opts: UploadOptions): PieceColor {
  if (opts.color !== "auto") return opts.color;
  const w = headers.White?.toLowerCase();
  const b = headers.Black?.toLowerCase();
  if (b && opts.knownUsernames.includes(b) && !(w && opts.knownUsernames.includes(w))) return "black";
  return "white";
}

/** UTCDate/UTCTime (Chess.com, Lichess) or Date; unknown parts fall back to `now`. */
export function playedAt(headers: Record<string, string>, now: Date): string {
  const date = headers.UTCDate ?? headers.Date;
  const m = date ? /^(\d{4})\.(\d{2})\.(\d{2})$/.exec(date) : null;
  if (!m) return now.toISOString();
  const time = headers.UTCTime && /^\d{2}:\d{2}:\d{2}$/.test(headers.UTCTime) ? headers.UTCTime : "12:00:00";
  const d = new Date(`${m[1]}-${m[2]}-${m[3]}T${time}Z`);
  if (Number.isNaN(d.getTime()) || d.getTime() > now.getTime() + 86_400_000 || d.getUTCFullYear() < 1800) {
    return now.toISOString();
  }
  return d.toISOString();
}
