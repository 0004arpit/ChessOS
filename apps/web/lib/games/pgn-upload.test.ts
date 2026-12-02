import { describe, expect, it } from "vitest";
import { timeClassFromTimeControl } from "./normalize";
import { normalizeUploadedGame, parsePgnUpload, playedAt, splitPgn } from "./pgn-upload";

const G1 = `[Event "Casual"]
[White "me"]
[Black "Opp"]
[Date "2026.10.05"]
[Result "1-0"]
[WhiteElo "1500"]
[TimeControl "600+0"]
[ECO "C20"]

1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7# 1-0`;

const G2 = `[Event "Club"]
[White "Opp"]
[Black "me"]
[Result "1/2-1/2"]

1. d4 d5 2. c4 e6 1/2-1/2`;

const now = new Date("2026-12-01T00:00:00Z");
const opts = { color: "auto" as const, knownUsernames: ["me"], now };

describe("splitPgn", () => {
  it("splits multi-game files and handles CRLF / BOM", () => {
    expect(splitPgn(`﻿${G1}\r\n\r\n${G2}\r\n`)).toHaveLength(2);
    expect(splitPgn("1. e4 e5 *")).toEqual(["1. e4 e5 *"]);
  });

  it("splits single-newline exports after a result token, but not header blocks or movetext", () => {
    expect(splitPgn(`${G1}\n${G2}`)).toEqual([G1, G2]);
    // a blank line between the tags and the moves of one game is not a boundary
    expect(splitPgn(G1)).toEqual([G1]);
    // a header right after movetext without a result token or blank line stays in the same chunk
    expect(splitPgn('1. e4 e5\n[Event "x"]')).toHaveLength(1);
  });

  // The exact regex this scanner replaced (SEC-01). Small inputs only: it backtracks cubically.
  const LEGACY = /\n\s*\n(?=\s*\[[A-Za-z0-9_]+\s+")|(?<=(?:1-0|0-1|1\/2-1\/2|\*)[ \t]*)\n(?=\s*\[[A-Za-z0-9_]+\s+")/;
  const legacySplit = (t: string) =>
    t.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").split(LEGACY).map((g) => g.trim()).filter((g) => g.length > 0);

  it("matches the legacy regex split exactly on 3,000 random small inputs (differential test)", () => {
    const parts = ["\n", "\r\n", " ", "\t", '[Event "x"]', '  [Site "y"]', "1. e4 e5", "1-0", "0-1", "1/2-1/2", "*", " *", "{c}", "\uFEFF"];
    let seed = 12345;
    const rnd = (n: number) => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n);
    for (let i = 0; i < 3000; i++) {
      let t = "";
      const len = 1 + rnd(14);
      for (let j = 0; j < len; j++) t += parts[rnd(parts.length)];
      expect(splitPgn(t), JSON.stringify(t)).toEqual(legacySplit(t));
    }
  });

  it("is linear: 1,000,000 newlines split in well under 50 ms (ReDoS regression)", () => {
    const t0 = performance.now();
    expect(splitPgn("\n".repeat(1_000_000))).toEqual([]);
    expect(performance.now() - t0).toBeLessThan(50);
    // newlines mixed with blank-looking whitespace lines
    const t1 = performance.now();
    splitPgn("\n \n\t".repeat(200_000));
    expect(performance.now() - t1).toBeLessThan(50);
  });
});

describe("normalizeUploadedGame: hostile whitespace", () => {
  it("finishes in under 50 ms for 100,000 newlines before a tag (Variant scan is linear)", () => {
    const t0 = performance.now();
    const r = normalizeUploadedGame("\n".repeat(100_000) + '[Event "?"]', opts);
    expect(performance.now() - t0).toBeLessThan(50);
    expect(r.ok).toBe(false);
  });

  it("still reports variants found by the line scan", () => {
    const pgn = '[Event "x"]\n[Variant "Chess960"]\n[Result "1-0"]\n\n1. e4 1-0';
    expect(normalizeUploadedGame(pgn, opts)).toEqual({ ok: false, reason: "variant" });
    expect(normalizeUploadedGame(pgn.replace("Chess960", "Standard"), opts).ok).toBe(true);
  });
});

describe("parsePgnUpload", () => {
  it("parses several games and picks the user's colour from linked usernames", () => {
    const r = parsePgnUpload(`${G1}\n\n${G2}`, opts);
    expect(r.errors).toEqual([]);
    expect(r.games).toHaveLength(2);
    const [a, b] = r.games;
    expect(a).toMatchObject({
      user_color: "white",
      result: "win",
      ply_count: 7,
      white_rating: 1500,
      time_class: "rapid",
      eco: "C20",
      played_at: "2026-10-05T12:00:00.000Z",
    });
    expect(a!.platform_game_url).toMatch(/^pgn:[0-9a-f]{64}$/);
    expect(b).toMatchObject({ user_color: "black", result: "draw", time_class: "classical" });
  });

  it("honours an explicit colour", () => {
    const r = parsePgnUpload(G1, { ...opts, color: "black" });
    expect(r.games[0]).toMatchObject({ user_color: "black", result: "loss" });
  });

  it("deduplicates identical games within a file, with a stable key", () => {
    const r = parsePgnUpload(`${G1}\n\n${G1}`, opts);
    expect(r.games).toHaveLength(1);
    expect(r.duplicatesInFile).toBe(1);
    expect(parsePgnUpload(G1, opts).games[0]!.platform_game_url).toBe(r.games[0]!.platform_game_url);
  });

  it("uses a Chess.com Link header as the key so it matches an imported copy", () => {
    const r = parsePgnUpload(G1.replace("[Result", '[Link "https://www.chess.com/game/live/42"]\n[Result'), opts);
    expect(r.games[0]!.platform_game_url).toBe("https://www.chess.com/game/live/42");
  });

  it("rejects illegal moves and unfinished games, keeping valid ones", () => {
    const bad = `[White "a"]\n[Black "b"]\n[Result "1-0"]\n\n1. e4 e5 2. Ke3 1-0`;
    const unfinished = `[White "a"]\n[Black "b"]\n[Result "*"]\n\n1. e4 e5 *`;
    const r = parsePgnUpload(`${bad}\n\n${G2}\n\n${unfinished}`, opts);
    expect(r.games).toHaveLength(1);
    expect(r.errors).toEqual([
      { index: 0, reason: "invalid_pgn" },
      { index: 2, reason: "unfinished" },
    ]);
  });

  it("derives the result of a '*' game that ends in checkmate", () => {
    const r = parsePgnUpload("1. f3 e5 2. g4 Qh4# *", { ...opts, color: "white" });
    expect(r.games[0]).toMatchObject({ result: "loss", ply_count: 4 });
  });
});

describe("helpers", () => {
  it("buckets time controls", () => {
    expect(timeClassFromTimeControl("60+0")).toBe("bullet");
    expect(timeClassFromTimeControl("180+2")).toBe("blitz");
    expect(timeClassFromTimeControl("600")).toBe("rapid");
    expect(timeClassFromTimeControl("1800+30")).toBe("classical");
    expect(timeClassFromTimeControl("1/86400")).toBe("daily");
    expect(timeClassFromTimeControl(undefined)).toBe("classical");
  });
  it("parses played-at dates and ignores junk / future dates", () => {
    expect(playedAt({ UTCDate: "2026.01.02", UTCTime: "03:04:05" }, now)).toBe("2026-01-02T03:04:05.000Z");
    expect(playedAt({ Date: "????.??.??" }, now)).toBe(now.toISOString());
    expect(playedAt({ Date: "2099.01.01" }, now)).toBe(now.toISOString());
  });
});

describe("splitPgn / parsePgnUpload: real-world formatting", () => {
  it("splits games separated by a single newline after the result token", () => {
    const text = `[White "a"]\n[Black "me"]\n[Result "1-0"]\n\n1. e4 e5 1-0\n[White "me"]\n[Black "b"]\n[Result "0-1"]\n\n1. f3 e5 2. g4 Qh4# 0-1\n[White "c"]\n[Black "me"]\n[Result "*"]\n\n1. d4 *`;
    expect(splitPgn(text)).toHaveLength(3);
    const r = parsePgnUpload(text, opts);
    expect(r.games).toHaveLength(2);
    expect(r.errors).toEqual([{ index: 2, reason: "unfinished" }]);
  });

  it("splits '1/2-1/2' followed directly by tags", () => {
    const text = `[White "a"]\n[Black "b"]\n[Result "1/2-1/2"]\n\n1. e4 e5 1/2-1/2\n[White "c"]\n[Black "d"]\n[Result "1-0"]\n\n1. d4 d5 1-0`;
    expect(splitPgn(text)).toHaveLength(2);
  });

  it("does not split on a tag-like line that follows a non-terminated move line", () => {
    expect(splitPgn(`[White "a"]\n\n1. e4 e5\n2. Nf3 *`)).toHaveLength(1);
  });

  it("accepts comments, variations and NAGs", () => {
    const pgn = `[White "me"]\n[Black "x"]\n[Result "1-0"]\n\n1. e4 {best by test} e5 $1 2. Qh5 (2. Nf3 Nc6 {main line}) 2... Nc6?! 3. Bc4 Nf6?? $4 4. Qxf7# {mate} 1-0`;
    const r = parsePgnUpload(pgn, opts);
    expect(r.errors).toEqual([]);
    expect(r.games[0]).toMatchObject({ ply_count: 7, result: "win" });
  });

  it("reports Chess960 / variant PGNs as 'variant', not 'invalid_pgn'", () => {
    const c960 = `[Variant "Chess960"]\n[SetUp "1"]\n[FEN "bbrnkqnr/pppppppp/8/8/8/8/PPPPPPPP/BBRNKQNR w KQkq - 0 1"]\n[Result "1-0"]\n\n1. O-O 1-0`;
    const koth = `[Variant "King of the Hill"]\n[Result "1-0"]\n\n1. e4 1-0`;
    const r = parsePgnUpload(`${c960}\n\n${koth}`, opts);
    expect(r.errors).toEqual([
      { index: 0, reason: "variant" },
      { index: 1, reason: "variant" },
    ]);
    // "Standard" is fine
    expect(parsePgnUpload(G2.replace("[Result", '[Variant "Standard"]\n[Result'), opts).games).toHaveLength(1);
  });

  it("treats a '*' game ending in threefold repetition as a draw", () => {
    const rep = "1. Nf3 Nf6 2. Ng1 Ng8 3. Nf3 Nf6 4. Ng1 Ng8 *";
    const r = parsePgnUpload(rep, { ...opts, color: "white" });
    expect(r.errors).toEqual([]);
    expect(r.games[0]).toMatchObject({ result: "draw", ply_count: 8 });
  });

  it("treats a '*' game reaching the 50-move rule as a draw", () => {
    const fen = "8/8/8/4k3/8/8/8/R3K3 w - - 99 80";
    const r = parsePgnUpload(`[SetUp "1"]\n[FEN "${fen}"]\n[Result "*"]\n\n80. Ra2 *`, { ...opts, color: "white" });
    expect(r.errors).toEqual([]);
    expect(r.games[0]).toMatchObject({ result: "draw" });
  });
});
