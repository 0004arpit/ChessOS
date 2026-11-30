import { describe, expect, it } from "vitest";
import { chessComUsernameSchema, normalizeChessComGame, yearMonthFromArchiveUrl } from "./normalize";

const PGN = `[Event "Live Chess"]
[Site "Chess.com"]
[Date "2026.11.02"]
[White "Alice_99"]
[Black "bob"]
[Result "0-1"]
[ECO "C50"]
[ECOUrl "https://www.chess.com/openings/Italian-Game-Two-Knights-Defense"]
[TimeControl "300+2"]
[Link "https://www.chess.com/game/live/123456789"]

1. e4 {[%clk 0:05:01]} e5 {[%clk 0:05:00]} 2. Nf3 Nc6 3. Bc4 Nf6 4. Ng5 d5 5. exd5 Nxd5 0-1`;

const game = (over: Record<string, unknown> = {}) => ({
  url: "https://www.chess.com/game/live/123456789",
  pgn: PGN,
  time_control: "300+2",
  end_time: 1793635200,
  rated: true,
  time_class: "blitz",
  rules: "chess",
  eco: "https://www.chess.com/openings/Italian-Game-Two-Knights-Defense",
  white: { username: "Alice_99", rating: 1450, result: "resigned", "@id": "x", uuid: "u" },
  black: { username: "bob", rating: 1502, result: "win" },
  ...over,
});

describe("normalizeChessComGame", () => {
  it("maps a game to a games row from the user's perspective", () => {
    const r = normalizeChessComGame(game(), "alice_99");
    expect(r).toEqual({
      ok: true,
      game: {
        platform_game_url: "https://www.chess.com/game/live/123456789",
        pgn: PGN,
        played_at: new Date(1793635200 * 1000).toISOString(),
        time_class: "blitz",
        user_color: "white",
        result: "loss",
        white_rating: 1450,
        black_rating: 1502,
        white_username: "Alice_99",
        black_username: "bob",
        time_control: "300+2",
        eco: "C50",
        opening: "Italian Game Two Knights Defense",
        ply_count: 10,
      },
    });
  });

  it("is case-insensitive on the username and picks Black", () => {
    const r = normalizeChessComGame(game(), "BOB");
    expect(r.ok && r.game.user_color).toBe("black");
    expect(r.ok && r.game.result).toBe("win");
  });

  it.each(["agreed", "repetition", "stalemate", "insufficient", "50move", "timevsinsufficient"])(
    "treats %s as a draw",
    (code) => {
      const r = normalizeChessComGame(game({ white: { username: "Alice_99", rating: 1, result: code } }), "alice_99");
      expect(r.ok && r.game.result).toBe("draw");
    },
  );

  it("is deterministic (same URL key every time) and canonicalises the URL", () => {
    const a = normalizeChessComGame(game({ url: "https://chess.com/game/live/123456789?tab=review" }), "bob");
    const b = normalizeChessComGame(game(), "bob");
    expect(a.ok && b.ok && a.game.platform_game_url === b.game.platform_game_url).toBe(true);
  });

  it("skips variants, missing PGNs, foreign games and illegal PGNs", () => {
    expect(normalizeChessComGame(game({ rules: "chess960" }), "bob")).toEqual({ ok: false, reason: "variant" });
    expect(normalizeChessComGame(game({ pgn: undefined }), "bob")).toEqual({ ok: false, reason: "no_pgn" });
    expect(normalizeChessComGame(game(), "carol")).toEqual({ ok: false, reason: "not_a_player" });
    expect(normalizeChessComGame(game({ pgn: "1. e4 e5 2. Ke3 *" }), "bob")).toEqual({
      ok: false,
      reason: "invalid_pgn",
    });
    expect(normalizeChessComGame(game({ url: "https://evil.example/game/live/1" }), "bob")).toEqual({
      ok: false,
      reason: "bad_url",
    });
    expect(normalizeChessComGame({ nope: true }, "bob")).toEqual({ ok: false, reason: "bad_shape" });
  });

  it("falls back to the time control when time_class is unknown, and drops bad ratings", () => {
    const r = normalizeChessComGame(
      game({ time_class: "weird", time_control: "60", white: { username: "Alice_99", rating: 99999, result: "win" } }),
      "alice_99",
    );
    expect(r.ok && r.game.time_class).toBe("bullet");
    expect(r.ok && r.game.white_rating).toBeNull();
  });
});

describe("chessComUsernameSchema", () => {
  it("lower-cases and trims", () => {
    expect(chessComUsernameSchema.parse("  Hikaru ")).toBe("hikaru");
  });
  it("rejects path tricks and bad lengths", () => {
    for (const bad of ["ab", "a".repeat(26), "../etc", "a b", "x/y", "名前"]) {
      expect(chessComUsernameSchema.safeParse(bad).success, bad).toBe(false);
    }
  });
});

describe("yearMonthFromArchiveUrl", () => {
  it("parses archive URLs", () => {
    expect(yearMonthFromArchiveUrl("https://api.chess.com/pub/player/bob/games/2026/03")).toBe("2026-03");
    expect(yearMonthFromArchiveUrl("https://api.chess.com/pub/player/bob/games")).toBeNull();
  });
});
