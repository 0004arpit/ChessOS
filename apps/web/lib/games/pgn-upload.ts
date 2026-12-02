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

/** A PGN tag line: `[Name "`. Anchored, no nested quantifiers: linear per line. */
const TAG_LINE = /^[ \t]*\[[A-Za-z0-9_]+[ \t]+"/;
const TERMINATIONS = ["1-0", "0-1", "1/2-1/2", "*"] as const;

/** True if text[from, to) is only whitespace (same notion of whitespace as String#trim). */
function isBlankRange(text: string, from: number, to: number): boolean {
  for (let i = from; i < to; i++) {
    const c = text.charCodeAt(i);
    if (c === 32 || (c >= 9 && c <= 13)) continue;
    if (c < 128) return false;
    return text.slice(from, to).trim().length === 0; // rare non-ASCII whitespace: defer to trim()
  }
  return true;
}

const endsWithTermination = (line: string) => {
  const t = line.trimEnd();
  return TERMINATIONS.some((tok) => t.endsWith(tok));
};

/**
 * Splits a multi-game PGN file. A new game starts at a tag line (`[Tag "`) that follows either
 * a blank line, or a line ending in a game-termination token (1-0, 0-1, 1/2-1/2, *) — some
 * exporters separate games with a single newline.
 *
 * One left-to-right pass over the text by index, O(n) time (SEC-01: the previous regex split
 * backtracked catastrophically on long runs of newlines). Chunks are sliced once at the end.
 */
export function splitPgn(input: string): string[] {
  const text = input.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const games: string[] = [];
  let chunkStart = 0;
  let hasContent = false; // the current chunk has a non-blank line
  let blankSinceContent = false; // a blank line followed the last non-blank line
  let lastEndedGame = false; // the last non-blank line ended with a termination token
  const emit = (end: number) => {
    const g = text.slice(chunkStart, end).trim();
    if (g.length > 0) games.push(g);
  };
  let pos = 0;
  while (pos <= text.length) {
    let nl = text.indexOf("\n", pos);
    if (nl === -1) nl = text.length;
    if (isBlankRange(text, pos, nl)) {
      if (hasContent) blankSinceContent = true;
    } else {
      const line = text.slice(pos, nl);
      if (hasContent && (blankSinceContent || lastEndedGame) && TAG_LINE.test(line)) {
        emit(pos);
        chunkStart = pos;
      }
      hasContent = true;
      blankSinceContent = false;
      lastEndedGame = endsWithTermination(line);
    }
    pos = nl + 1;
  }
  emit(text.length);
  return games;
}

/** The `[Variant "..."]` tag value, scanned line by line (linear; no multi-line backtracking). */
function variantOf(pgn: string): string | undefined {
  for (const line of pgn.split("\n")) {
    const m = /^[ \t]*\[Variant[ \t]+"([^"\n]*)"[ \t]*\]/.exec(line);
    if (m) return m[1];
  }
  return undefined;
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
  const variant = variantOf(pgn)?.trim().toLowerCase();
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
