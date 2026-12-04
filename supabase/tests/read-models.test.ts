/**
 * Read models from 20261206090000_perf_read_models.sql, against the local stack.
 *
 *   pnpm db:start && pnpm test:rls
 *
 * Two kinds of checks:
 * 1. Semantics: the same fixture the old JavaScript aggregation was tested with
 *    (apps/web/lib/insights/build.test.ts before M2) must give the same numbers from SQL.
 * 2. Isolation: each function and the puzzle_queue view return only the caller's rows (never
 *    another user's, never demo rows), and anon is denied outright.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Db, loadLocalConfig, makeClient } from "./local-supabase";

const cfg = loadLocalConfig();
const admin = makeClient(cfg.url, cfg.serviceRoleKey);
const anon = makeClient(cfg.url, cfg.anonKey);
const runId = randomUUID().slice(0, 8);
const PERMISSION_DENIED = "42501";
const createdUserIds: string[] = [];

// MOVE_CLASSES order in packages/core: best, excellent, good, inaccuracy, mistake, blunder, book
const counts = (o: Partial<Record<"inaccuracy" | "mistake" | "blunder", number>>) => [
  0,
  0,
  0,
  o.inaccuracy ?? 0,
  o.mistake ?? 0,
  o.blunder ?? 0,
  0,
];
const summary = (white: { acpl: number; moves: number; c: number[] }, black: { acpl: number; moves: number; c: number[] }) => ({
  v: 1,
  bookPlies: 4,
  opening: { eco: "C50", name: "Italian Game" },
  white: { acpl: white.acpl, moves: white.moves, counts: white.c },
  black: { acpl: black.acpl, moves: black.moves, counts: black.c },
});

function must<T>(res: { data: T; error: { message: string } | null }, what: string): NonNullable<T> {
  if (res.error || res.data === null || res.data === undefined) throw new Error(`${what}: ${res.error?.message ?? "no data"}`);
  return res.data;
}

async function makeUser(label: string): Promise<{ id: string; client: Db }> {
  const email = `rm-${label}-${runId}@example.test`;
  const password = `pw-${randomUUID()}`;
  const created = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (created.error || !created.data.user) throw new Error(`createUser ${label}: ${created.error?.message}`);
  createdUserIds.push(created.data.user.id);
  const client = makeClient(cfg.url, cfg.anonKey);
  const signIn = await client.auth.signInWithPassword({ email, password });
  if (signIn.error) throw new Error(`signIn ${label}: ${signIn.error.message}`);
  return { id: created.data.user.id, client };
}

async function addGame(
  userId: string,
  key: string,
  o: { color?: "white" | "black"; result?: "win" | "loss" | "draw"; opening?: string | null; eco?: string | null; white?: string; black?: string; status?: "pending" | "done"; playedAt?: string },
) {
  return must(
    await admin
      .from("games")
      .insert({
        user_id: userId,
        platform_game_url: `https://example.test/${runId}/${key}`,
        pgn: "1. e4 e5 *",
        played_at: o.playedAt ?? "2026-11-01T00:00:00Z",
        time_class: "blitz",
        user_color: o.color ?? "white",
        result: o.result ?? "win",
        ply_count: 2,
        opening: o.opening ?? null,
        eco: o.eco ?? null,
        white_username: o.white ?? "me",
        black_username: o.black ?? `opp-${key}`,
        analysis_status: o.status ?? "done",
      })
      .select("id")
      .single(),
    `game ${key}`,
  ).id;
}

async function addAnalysis(userId: string, gameId: string, accW: number, accB: number, s: unknown) {
  must(
    await admin
      .from("game_analysis")
      .insert({
        game_id: gameId,
        user_id: userId,
        engine_id: "sf19-lite-single",
        depth: 12,
        evals: [20, 30, 25],
        best_moves: ["e2e4", "e7e5", "g1f3"],
        classes: [0, 0],
        accuracy_white: accW,
        accuracy_black: accB,
        summary: s as never,
      })
      .select()
      .single(),
    "analysis",
  );
}

async function addPuzzle(userId: string, gameId: string, ply: number, motif: "hanging_piece" | null) {
  return must(
    await admin
      .from("puzzles")
      .insert({
        user_id: userId,
        game_id: gameId,
        ply,
        fen: "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1",
        solution: ["e7e5"],
        motif,
      })
      .select("id")
      .single(),
    "puzzle",
  ).id;
}

let A: { id: string; client: Db };
let B: { id: string; client: Db };
let demo: { id: string; client: Db };
const g: Record<string, string> = {};

beforeAll(async () => {
  [A, B, demo] = [await makeUser("a"), await makeUser("b"), await makeUser("demo")];
  must(await admin.from("profiles").update({ role: "demo" }).eq("id", demo.id).select().single(), "demo role");

  // ---- user A: the fixture from the old buildInsights unit test ----
  g.g1 = await addGame(A.id, "g1", { opening: "Sicilian Defense", eco: "B20", result: "loss" });
  g.g2 = await addGame(A.id, "g2", { opening: "Sicilian Defense", eco: "B20", result: "draw" });
  g.g3 = await addGame(A.id, "g3", { color: "black", white: "opp-g3", black: "me" }); // opening from the summary
  g.g4 = await addGame(A.id, "g4", { opening: "Sicilian Defense", eco: "B20", result: "win", status: "pending" }); // not analyzed
  await addAnalysis(A.id, g.g1, 80, 60, summary({ acpl: 40, moves: 20, c: counts({ blunder: 2, mistake: 1 }) }, { acpl: 90, moves: 20, c: counts({ blunder: 5 }) }));
  await addAnalysis(A.id, g.g2, 90, 70, summary({ acpl: 20, moves: 30, c: counts({ inaccuracy: 3 }) }, { acpl: 50, moves: 30, c: counts({}) }));
  await addAnalysis(A.id, g.g3, 50, 75, summary({ acpl: 99, moves: 25, c: counts({ blunder: 9 }) }, { acpl: 30, moves: 25, c: counts({ mistake: 1 }) }));
  const ev = (game: string, ply: number, motif: "hanging_piece" | "fork_or_double_attack", role: "allowed" | "missed" | "found", eval_swing: number) => ({
    user_id: A.id,
    game_id: g[game]!,
    ply,
    motif,
    role,
    eval_swing,
    detector_version: 1,
  });
  must(
    await admin
      .from("tactic_events")
      .insert([
        ev("g1", 21, "hanging_piece", "allowed", 30),
        ev("g2", 9, "hanging_piece", "missed", 50),
        ev("g1", 31, "hanging_piece", "allowed", 10),
        ev("g1", 41, "hanging_piece", "allowed", 5),
        ev("g3", 12, "fork_or_double_attack", "allowed", 40),
        ev("g2", 30, "hanging_piece", "found", 90), // a success, never an example
      ])
      .select(),
    "events",
  );
  // Puzzles: p1 new (due), p2 reviewed and overdue (due), p3 solved and not due yet.
  const p1 = await addPuzzle(A.id, g.g1, 21, "hanging_piece");
  const p2 = await addPuzzle(A.id, g.g2, 9, "hanging_piece");
  const p3 = await addPuzzle(A.id, g.g3, 12, null);
  void p1;
  const day = 86_400_000;
  must(
    await admin
      .from("puzzle_reviews")
      .insert([
        { puzzle_id: p2, user_id: A.id, due_at: new Date(Date.now() - day).toISOString(), reps: 0, last_outcome: "failed" },
        { puzzle_id: p3, user_id: A.id, due_at: new Date(Date.now() + 6 * day).toISOString(), reps: 2, last_outcome: "solved" },
      ])
      .select(),
    "reviews",
  );

  // ---- user B and the demo user: rows A must never see ----
  for (const owner of [B, demo]) {
    const id = await addGame(owner.id, `${owner.id}-x`, { opening: "Sicilian Defense", eco: "B20" });
    await addAnalysis(owner.id, id, 10, 10, summary({ acpl: 500, moves: 99, c: counts({ blunder: 50 }) }, { acpl: 500, moves: 99, c: counts({ blunder: 50 }) }));
    must(await admin.from("tactic_events").insert({ user_id: owner.id, game_id: id, ply: 3, motif: "hanging_piece", role: "missed", eval_swing: 99, detector_version: 1 }).select(), "foreign event");
    await addPuzzle(owner.id, id, 3, "hanging_piece");
  }
});

afterAll(async () => {
  for (const id of createdUserIds) await admin.auth.admin.deleteUser(id);
});

describe("insights_overall()", () => {
  it("matches the old JavaScript aggregation on the fixture (user's side only)", async () => {
    const r = must(await A.client.rpc("insights_overall").single(), "overall");
    expect(r.games).toBe(4);
    expect(r.analyzed).toBe(3);
    expect(r.accuracy_white).toBeCloseTo(85, 6);
    expect(r.accuracy_black).toBeCloseTo(75, 6);
    expect(r.accuracy).toBeCloseTo(81.6667, 3);
    expect(r.acpl).toBeCloseTo(30, 6); // (40 + 20 + 30) / 3
    expect(r.moves).toBe(75);
    expect(r.summarised).toBe(3);
    expect(r.class_counts).toEqual(counts({ inaccuracy: 3, mistake: 2, blunder: 2 }));
  });

  it("another user only sees their own numbers", async () => {
    const r = must(await B.client.rpc("insights_overall").single(), "overall B");
    expect(r).toMatchObject({ games: 1, analyzed: 1, moves: 99 });
  });
});

describe("insights_examples()", () => {
  it("returns the worst non-found events per motif, in the old order, with the opponent", async () => {
    const rows = must(await A.client.rpc("insights_examples", { p_per_motif: 3 }), "examples");
    const hanging = rows.filter((x) => x.motif === "hanging_piece").map((x) => `${x.game_id === g.g2 ? "g2" : "g1"}:${x.ply}`);
    expect(hanging).toEqual(["g2:9", "g1:21", "g1:31"]);
    const fork = rows.filter((x) => x.motif === "fork_or_double_attack");
    expect(fork).toHaveLength(1);
    expect(fork[0]).toMatchObject({ game_id: g.g3, ply: 12, opponent: "opp-g3", role: "allowed" });
    expect(rows.some((x) => x.eval_swing === 99)).toBe(false); // B's and demo's events
  });
});

describe("insights_openings()", () => {
  it("groups by opening and colour with W/D/L and analyzed-only accuracy; falls back to the summary opening", async () => {
    const rows = must(await A.client.rpc("insights_openings"), "openings");
    const sic = rows.find((x) => x.label === "Sicilian Defense" && x.color === "white");
    expect(sic).toMatchObject({ eco: "B20", games: 3, wins: 1, draws: 1, losses: 1, analyzed: 2 });
    expect(sic!.accuracy).toBeCloseTo(85, 6);
    const ita = rows.find((x) => x.label === "Italian Game");
    expect(ita).toMatchObject({ color: "black", eco: "C50", games: 1, analyzed: 1 });
    expect(ita!.accuracy).toBeCloseTo(75, 6);
    expect(rows.reduce((n, x) => n + x.games, 0)).toBe(4); // nothing from B or demo
  });
});

describe("user_overview()", () => {
  it("counts games, analysis status, puzzles due and per-colour accuracy for the caller", async () => {
    const r = must(await A.client.rpc("user_overview").single(), "overview");
    expect(r).toMatchObject({ games: 4, analyzed: 3, pending: 1, puzzles: 3, puzzles_due: 2, role: "user" });
    expect(r.games_quota).toBeGreaterThan(0);
    expect(r.accuracy_white).toBeCloseTo(85, 6);
    expect(r.accuracy_black).toBeCloseTo(75, 6);
  });
});

describe("puzzle_queue / puzzle_counts()", () => {
  it("shows only the caller's puzzles with due/solved state and the opponent", async () => {
    const rows = must(await A.client.from("puzzle_queue").select("id, game_id, is_due, is_solved, has_review, opponent"), "queue");
    expect(rows).toHaveLength(3);
    const byGame = new Map(rows.map((r) => [r.game_id, r]));
    expect(byGame.get(g.g1!)).toMatchObject({ is_due: true, is_solved: false, has_review: false, opponent: "opp-g1" });
    expect(byGame.get(g.g2!)).toMatchObject({ is_due: true, is_solved: false, has_review: true });
    expect(byGame.get(g.g3!)).toMatchObject({ is_due: false, is_solved: true, opponent: "opp-g3" });
  });

  it("counts per motif for the tabs", async () => {
    const rows = must(await A.client.rpc("puzzle_counts"), "counts");
    const hp = rows.find((r) => r.motif === "hanging_piece");
    const none = rows.find((r) => r.motif === null);
    expect(hp).toMatchObject({ due: 2, solved: 0, total: 2 });
    expect(none).toMatchObject({ due: 0, solved: 1, total: 1 });
  });

  it("another user sees none of A's puzzles", async () => {
    const rows = must(await B.client.from("puzzle_queue").select("user_id"), "queue B");
    expect(rows.length).toBe(1);
    expect(rows.every((r) => r.user_id === B.id)).toBe(true);
  });
});

describe("anon is denied", () => {
  it.each(["user_overview", "insights_overall", "insights_examples", "insights_openings", "puzzle_counts"] as const)("rpc %s", async (fn) => {
    const { data, error } = await anon.rpc(fn);
    expect(data).toBeNull();
    expect(error?.code).toBe(PERMISSION_DENIED);
  });

  it("puzzle_queue view", async () => {
    const { data, error } = await anon.from("puzzle_queue").select("id");
    expect(data).toBeNull();
    expect(error?.code).toBe(PERMISSION_DENIED);
  });
});
