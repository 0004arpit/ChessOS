/**
 * Row Level Security tests against the local Supabase stack.
 *
 *   pnpm db:start && pnpm db:reset && pnpm test:rls
 *
 * Each run creates fresh users (A, B, demo) through the admin API, seeds one row per table for each
 * with the service role, then checks what the anon key and each user's JWT can see and change.
 * Every user is deleted at the end, which also exercises ON DELETE CASCADE.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Database } from "../../apps/web/lib/supabase/database.types";
import { type Db, loadLocalConfig, makeClient } from "./local-supabase";

type Tables = Database["public"]["Tables"];
type TableName = keyof Tables;

const cfg = loadLocalConfig();
const admin = makeClient(cfg.url, cfg.serviceRoleKey);
const anon = makeClient(cfg.url, cfg.anonKey);
const runId = randomUUID().slice(0, 8);

const PERMISSION_DENIED = "42501"; // missing grant or RLS WITH CHECK violation
const FK_VIOLATION = "23503";

interface TestUser {
  id: string;
  email: string;
  client: Db;
}

interface Seed {
  accountId: string;
  gameId: string;
  puzzleId: string;
  /** A second puzzle with no review yet, for puzzle_reviews insert tests. */
  sparePuzzleId: string;
  tacticEventId: number;
  positionCacheId: number;
}

const createdUserIds: string[] = [];
let sharedCacheId: number | null = null;

function must<T>(res: { data: T; error: { message: string } | null }, what: string): NonNullable<T> {
  if (res.error || res.data === null || res.data === undefined) {
    throw new Error(`${what}: ${res.error?.message ?? "no data"}`);
  }
  return res.data;
}

let fenKeyCounter = Math.floor(Math.random() * 1e9);
const nextFenKey = () => ++fenKeyCounter;

async function makeUser(label: string): Promise<TestUser> {
  const email = `rls-${label}-${runId}@example.test`;
  const password = `pw-${randomUUID()}`;
  const created = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (created.error || !created.data.user) throw new Error(`createUser ${label}: ${created.error?.message}`);
  createdUserIds.push(created.data.user.id);
  const client = makeClient(cfg.url, cfg.anonKey);
  const signIn = await client.auth.signInWithPassword({ email, password });
  if (signIn.error) throw new Error(`signIn ${label}: ${signIn.error.message}`);
  return { id: created.data.user.id, email, client };
}

/** One row in every user-owned table, written with the service role. */
async function seedUser(userId: string, label: string): Promise<Seed> {
  const account = must(
    await admin
      .from("chess_accounts")
      .insert({ user_id: userId, username: `${label}_${runId}` })
      .select("id")
      .single(),
    "seed chess_accounts",
  );
  must(
    await admin
      .from("archive_months")
      .insert({ account_id: account.id, user_id: userId, year_month: "2026-10", etag: 'W/"seed"', status: "complete" })
      .select()
      .single(),
    "seed archive_months",
  );
  const game = must(
    await admin
      .from("games")
      .insert({
        user_id: userId,
        account_id: account.id,
        platform_game_url: `https://www.chess.com/game/live/${label}-${runId}`,
        pgn: "1. e4 e5 *",
        played_at: "2026-10-15T12:00:00Z",
        time_class: "blitz",
        user_color: "white",
        result: "win",
        ply_count: 2,
      })
      .select("id")
      .single(),
    "seed games",
  );
  must(
    await admin
      .from("game_analysis")
      .insert({
        game_id: game.id,
        user_id: userId,
        engine_id: "sf19-lite-single",
        depth: 12,
        evals: [20, 30, 25],
        best_moves: ["e2e4", "e7e5", "g1f3"],
        classes: [0, 0],
      })
      .select()
      .single(),
    "seed game_analysis",
  );
  const event = must(
    await admin
      .from("tactic_events")
      .insert({ user_id: userId, game_id: game.id, ply: 1, motif: "fork_or_double_attack", role: "missed", eval_swing: 20, detector_version: 1 })
      .select("id")
      .single(),
    "seed tactic_events",
  );
  must(
    await admin
      .from("weakness_scores")
      .insert({ user_id: userId, motif: "fork_or_double_attack", opportunities: 3, misses: 1 })
      .select()
      .single(),
    "seed weakness_scores",
  );
  const puzzle = must(
    await admin
      .from("puzzles")
      .insert({
        user_id: userId,
        game_id: game.id,
        ply: 1,
        fen: "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1",
        solution: ["e7e5"],
        motif: "fork_or_double_attack",
      })
      .select("id")
      .single(),
    "seed puzzles",
  );
  must(await admin.from("puzzle_reviews").insert({ puzzle_id: puzzle.id, user_id: userId }).select().single(), "seed puzzle_reviews");
  const spare = must(
    await admin
      .from("puzzles")
      .insert({ user_id: userId, game_id: game.id, ply: 2, fen: "8/8/8/8/8/8/8/K6k w - - 0 1", solution: ["a1a2"] })
      .select("id")
      .single(),
    "seed spare puzzle",
  );
  const cache = must(
    await admin
      .from("position_cache")
      .insert({ owner_id: userId, fen_key: nextFenKey(), engine_id: "sf19-lite-single", depth: 12, eval: 20, best_move: "e2e4" })
      .select("id")
      .single(),
    "seed position_cache",
  );
  must(
    await admin
      .from("rate_limits")
      .insert({ user_id: userId, bucket: "import", window_start: "2026-11-29T10:00:00Z", count: 1 })
      .select()
      .single(),
    "seed rate_limits",
  );
  return {
    accountId: account.id,
    gameId: game.id,
    puzzleId: puzzle.id,
    sparePuzzleId: spare.id,
    tacticEventId: event.id,
    positionCacheId: cache.id,
  };
}

/** How to address a seeded row in each table, and a harmless column change to attempt. */
interface Target {
  table: TableName;
  match: (s: Seed, uid: string) => Record<string, string | number>;
  patch: Record<string, unknown>;
}

/** Read-only to clients: writes go through validated server routes with the service role. */
interface ServerManagedTarget extends Target {
  /** A row A would own, used to prove A cannot insert even its own data. */
  ownRow: (s: Seed, uid: string) => Record<string, unknown>;
}

const SERVER_MANAGED: ServerManagedTarget[] = [
  {
    table: "chess_accounts",
    match: (s) => ({ id: s.accountId }),
    patch: { last_synced_at: "2030-01-01T00:00:00Z" },
    ownRow: (_s, uid) => ({ user_id: uid, username: `own_${runId}` }),
  },
  {
    table: "archive_months",
    match: (s) => ({ account_id: s.accountId, year_month: "2026-10" }),
    patch: { etag: "hacked" },
    ownRow: (s, uid) => ({ user_id: uid, account_id: s.accountId, year_month: "2026-09" }),
  },
  {
    table: "games",
    match: (s) => ({ id: s.gameId }),
    patch: { analysis_status: "failed" },
    ownRow: (s, uid) => ({
      user_id: uid,
      account_id: s.accountId,
      platform_game_url: `https://www.chess.com/game/live/own-${runId}`,
      pgn: "1. d4 *",
      played_at: "2026-10-01T00:00:00Z",
      time_class: "rapid",
      user_color: "black",
      result: "loss",
      ply_count: 1,
    }),
  },
  {
    table: "game_analysis",
    match: (s) => ({ game_id: s.gameId }),
    patch: { depth: 20 },
    ownRow: (s, uid) => ({
      game_id: s.gameId,
      user_id: uid,
      engine_id: "fake-engine",
      depth: 30,
      evals: [32000, 32000, 32000],
      best_moves: ["e2e4", "e7e5", "g1f3"],
      classes: [0, 0],
    }),
  },
  {
    table: "tactic_events",
    match: (s) => ({ id: s.tacticEventId }),
    patch: { eval_swing: 99 },
    ownRow: (s, uid) => ({ user_id: uid, game_id: s.gameId, ply: 2, motif: "pin_or_skewer", role: "found", eval_swing: 10, detector_version: 1 }),
  },
  {
    table: "weakness_scores",
    match: (_s, uid) => ({ user_id: uid, motif: "fork_or_double_attack" }),
    patch: { misses: 0 },
    ownRow: (_s, uid) => ({ user_id: uid, motif: "pin_or_skewer" }),
  },
  {
    table: "puzzles",
    match: (s) => ({ id: s.puzzleId }),
    patch: { ply: 7 },
    ownRow: (s, uid) => ({ user_id: uid, game_id: s.gameId, ply: 3, fen: "8/8/8/8/8/8/8/K6k w - - 0 1", solution: ["a1a2"] }),
  },
  {
    // SEC-03: server-write-only since 20261205090000_security_hardening.sql (was client-writable).
    table: "position_cache",
    match: (s) => ({ id: s.positionCacheId }),
    patch: { eval: 999 },
    ownRow: (_s, uid) => ({ owner_id: uid, fen_key: nextFenKey(), engine_id: "sf19-lite-single", depth: 12, eval: 0 }),
  },
];

/** Client-writable, own rows only. */
const CLIENT_WRITABLE: Target[] = [
  { table: "puzzle_reviews", match: (s) => ({ puzzle_id: s.puzzleId }), patch: { reps: 9 } },
];

/** Column holding the owner id, per table. */
const ownerColumn = (t: TableName) => (t === "profiles" ? "id" : t === "position_cache" ? "owner_id" : "user_id");

// supabase-js's generic typing can't follow a table name chosen at runtime; these helpers
// keep the dynamic loops readable. Every call still goes through PostgREST and RLS.
const from = (db: Db, t: TableName) => db.from(t) as any;

async function adminGet(t: Target, s: Seed, uid: string) {
  const { data, error } = await from(admin, t.table).select("*").match(t.match(s, uid));
  if (error) throw new Error(error.message);
  return data as Record<string, unknown>[];
}

let A: TestUser;
let B: TestUser;
let demo: TestUser;
let seedA: Seed;
let seedB: Seed;
let seedDemo: Seed;

beforeAll(async () => {
  [A, B, demo] = await Promise.all([makeUser("a"), makeUser("b"), makeUser("demo")]);
  must(await admin.from("profiles").update({ role: "demo" }).eq("id", demo.id).select().single(), "make demo");
  [seedA, seedB, seedDemo] = await Promise.all([seedUser(A.id, "a"), seedUser(B.id, "b"), seedUser(demo.id, "demo")]);
  const shared = must(
    await admin
      .from("position_cache")
      .insert({ owner_id: null, fen_key: nextFenKey(), engine_id: "sf19-lite-single", depth: 12, eval: 35, best_move: "d2d4" })
      .select("id")
      .single(),
    "seed shared position_cache",
  );
  sharedCacheId = shared.id;
});

afterAll(async () => {
  for (const id of createdUserIds) await admin.auth.admin.deleteUser(id);
  if (sharedCacheId !== null) await admin.from("position_cache").delete().eq("id", sharedCacheId);
});

describe("signup trigger", () => {
  it("creates a profiles row with role=user and games_quota=1500", async () => {
    const { data, error } = await A.client.from("profiles").select("id, role, games_quota").eq("id", A.id).single();
    expect(error).toBeNull();
    expect(data).toEqual({ id: A.id, role: "user", games_quota: 1500 });
  });
});

describe("reads: user A vs user B", () => {
  describe.each([...SERVER_MANAGED, ...CLIENT_WRITABLE])("$table", (t) => {
    it("A cannot read B's row", async () => {
      const { data, error } = await from(A.client, t.table).select("*").match(t.match(seedB, B.id));
      expect(error).toBeNull();
      expect(data).toEqual([]);
    });

    it("A can read its own row", async () => {
      const { data, error } = await from(A.client, t.table).select("*").match(t.match(seedA, A.id));
      expect(error).toBeNull();
      expect(data).toHaveLength(1);
    });

    it("A only ever sees rows it owns", async () => {
      const { data, error } = await from(A.client, t.table).select("*");
      expect(error).toBeNull();
      const owners = new Set((data as Record<string, unknown>[]).map((r) => r[ownerColumn(t.table)]));
      // position_cache additionally exposes shared rows (owner null), tested separately below.
      owners.delete(null);
      expect([...owners]).toEqual([A.id]);
    });
  });

  it("A cannot see demo rows while signed in (demo is read through a session-less client)", async () => {
    const { data } = await A.client.from("games").select("id").eq("id", seedDemo.gameId);
    expect(data).toEqual([]);
  });
});

describe("server-managed tables: no direct client writes", () => {
  describe.each(SERVER_MANAGED)("$table", (t) => {
    it("A cannot insert, even a row it would own", async () => {
      const { error } = await from(A.client, t.table).insert(t.ownRow(seedA, A.id));
      expect(error?.code).toBe(PERMISSION_DENIED);
    });

    it("A cannot update its own row", async () => {
      const before = await adminGet(t, seedA, A.id);
      const { error } = await from(A.client, t.table).update(t.patch).match(t.match(seedA, A.id));
      expect(error?.code).toBe(PERMISSION_DENIED);
      expect(await adminGet(t, seedA, A.id)).toEqual(before);
    });

    it("A cannot delete its own row", async () => {
      const { error } = await from(A.client, t.table).delete().match(t.match(seedA, A.id));
      expect(error?.code).toBe(PERMISSION_DENIED);
      expect(await adminGet(t, seedA, A.id)).toHaveLength(1);
    });

    it("A cannot update or delete B's row", async () => {
      const before = await adminGet(t, seedB, B.id);
      const upd = await from(A.client, t.table).update(t.patch).match(t.match(seedB, B.id));
      expect(upd.error?.code).toBe(PERMISSION_DENIED);
      const del = await from(A.client, t.table).delete().match(t.match(seedB, B.id));
      expect(del.error?.code).toBe(PERMISSION_DENIED);
      expect(await adminGet(t, seedB, B.id)).toEqual(before);
    });
  });
});

describe("client-writable tables: own rows only", () => {
  describe.each(CLIENT_WRITABLE)("$table", (t) => {
    it("A cannot update B's row", async () => {
      const before = await adminGet(t, seedB, B.id);
      const { data, error } = await from(A.client, t.table).update(t.patch).match(t.match(seedB, B.id)).select();
      expect(error).toBeNull();
      expect(data).toEqual([]);
      expect(await adminGet(t, seedB, B.id)).toEqual(before);
    });

    it("A cannot delete B's row", async () => {
      const { data, error } = await from(A.client, t.table).delete().match(t.match(seedB, B.id)).select();
      expect(error).toBeNull();
      expect(data).toEqual([]);
      expect(await adminGet(t, seedB, B.id)).toHaveLength(1);
    });

    it("A can update its own row", async () => {
      const { data, error } = await from(A.client, t.table).update(t.patch).match(t.match(seedA, A.id)).select();
      expect(error).toBeNull();
      expect(data).toHaveLength(1);
    });
  });

  it("puzzle_reviews: A can insert and delete a review for its own puzzle", async () => {
    const ins = await A.client.from("puzzle_reviews").insert({ puzzle_id: seedA.sparePuzzleId, user_id: A.id }).select("puzzle_id");
    expect(ins.error).toBeNull();
    expect(ins.data).toEqual([{ puzzle_id: seedA.sparePuzzleId }]);
    const del = await A.client.from("puzzle_reviews").delete().eq("puzzle_id", seedA.sparePuzzleId).select("puzzle_id");
    expect(del.error).toBeNull();
    expect(del.data).toHaveLength(1);
  });

  it("puzzle_reviews: A cannot insert a review owned by B", async () => {
    const { error } = await A.client.from("puzzle_reviews").insert({ puzzle_id: seedB.sparePuzzleId, user_id: B.id });
    expect(error?.code).toBe(PERMISSION_DENIED);
  });

  it("puzzle_reviews: A cannot attach its own review to B's puzzle (composite FK)", async () => {
    const { error } = await A.client.from("puzzle_reviews").insert({ puzzle_id: seedB.sparePuzzleId, user_id: A.id });
    expect(error?.code).toBe(FK_VIOLATION);
  });

  it("position_cache: A cannot insert a row owned by B", async () => {
    const { error } = await A.client
      .from("position_cache")
      .insert({ owner_id: B.id, fen_key: nextFenKey(), engine_id: "sf19-lite-single", depth: 12, eval: 0 });
    expect(error?.code).toBe(PERMISSION_DENIED);
  });
});

describe("game_analysis.critical constraint (service role writes)", () => {
  const CHECK_VIOLATION = "23514";

  it("rejects a non-array critical", async () => {
    const { error } = await admin.from("game_analysis").update({ critical: { ply: 3 } }).eq("game_id", seedA.gameId);
    expect(error?.code).toBe(CHECK_VIOLATION);
  });

  it("rejects a critical payload over 16 KiB", async () => {
    const huge = Array.from({ length: 64 }, (_, i) => ({ ply: i, pv: "e2e4 ".repeat(200) }));
    const { error } = await admin.from("game_analysis").update({ critical: huge }).eq("game_id", seedA.gameId);
    expect(error?.code).toBe(CHECK_VIOLATION);
  });

  it("accepts a small array", async () => {
    const { error } = await admin
      .from("game_analysis")
      .update({ critical: [{ ply: 1, pv: ["e7e5", "g1f3"] }] })
      .eq("game_id", seedA.gameId);
    expect(error).toBeNull();
  });
});

describe("profiles", () => {
  it("A sees only its own profile", async () => {
    const { data, error } = await A.client.from("profiles").select("id");
    expect(error).toBeNull();
    expect(data).toEqual([{ id: A.id }]);
  });

  it("A cannot escalate its own role", async () => {
    const { error } = await A.client.from("profiles").update({ role: "admin" }).eq("id", A.id);
    expect(error?.code).toBe(PERMISSION_DENIED);
  });

  it("A cannot raise its own games_quota", async () => {
    const { error } = await A.client.from("profiles").update({ games_quota: 999_999 }).eq("id", A.id);
    expect(error?.code).toBe(PERMISSION_DENIED);
  });

  it("A cannot sneak role in alongside an allowed column", async () => {
    const { error } = await A.client.from("profiles").update({ display_name: "x", role: "demo" }).eq("id", A.id);
    expect(error?.code).toBe(PERMISSION_DENIED);
    const row = must(await admin.from("profiles").select("role, games_quota").eq("id", A.id).single(), "read A");
    expect(row).toEqual({ role: "user", games_quota: 1500 });
  });

  it("A can update its own display_name", async () => {
    const { data, error } = await A.client.from("profiles").update({ display_name: "Alice" }).eq("id", A.id).select("display_name");
    expect(error).toBeNull();
    expect(data).toEqual([{ display_name: "Alice" }]);
  });

  it("A cannot update B's display_name", async () => {
    const { data, error } = await A.client.from("profiles").update({ display_name: "pwned" }).eq("id", B.id).select();
    expect(error).toBeNull();
    expect(data).toEqual([]);
  });

  it("A cannot insert or delete profiles", async () => {
    const ins = await A.client.from("profiles").insert({ id: randomUUID() });
    expect(ins.error?.code).toBe(PERMISSION_DENIED);
    const del = await A.client.from("profiles").delete().eq("id", A.id);
    expect(del.error?.code).toBe(PERMISSION_DENIED);
  });
});

describe("anonymous visitor", () => {
  const DEMO_TABLES: TableName[] = ["profiles", "chess_accounts", "games", "game_analysis", "tactic_events", "weakness_scores", "puzzles"];

  it.each(DEMO_TABLES)("reads only demo rows from %s", async (table) => {
    const { data, error } = await from(anon, table).select("*");
    expect(error).toBeNull();
    const rows = data as Record<string, unknown>[];
    const owners = new Set(rows.map((r) => r[ownerColumn(table)]));
    expect(owners.has(demo.id)).toBe(true);
    expect(owners.has(A.id)).toBe(false);
    expect(owners.has(B.id)).toBe(false);
    // Any other demo profiles in the DB are fine; no non-demo owner is.
    const { data: demoIds } = await admin.from("profiles").select("id").eq("role", "demo");
    const allowed = new Set((demoIds ?? []).map((r) => r.id));
    for (const o of owners) expect(allowed.has(o as string)).toBe(true);
  });

  it("cannot read user A's game by id", async () => {
    const { data, error } = await anon.from("games").select("id").eq("id", seedA.gameId);
    expect(error).toBeNull();
    expect(data).toEqual([]);
  });

  it.each(["archive_months", "position_cache", "puzzle_reviews", "rate_limits", "import_leases"] as TableName[])(
    "has no access at all to %s",
    async (table) => {
      const { error } = await from(anon, table).select("*");
      expect(error?.code).toBe(PERMISSION_DENIED);
    },
  );

  it("cannot insert, update or delete anything (including demo rows)", async () => {
    const ins = await anon.from("chess_accounts").insert({ user_id: demo.id, username: `anon_${runId}` });
    expect(ins.error?.code).toBe(PERMISSION_DENIED);
    const upd = await anon.from("games").update({ analysis_status: "failed" }).eq("id", seedDemo.gameId);
    expect(upd.error?.code).toBe(PERMISSION_DENIED);
    const del = await anon.from("games").delete().eq("id", seedDemo.gameId);
    expect(del.error?.code).toBe(PERMISSION_DENIED);
    const prof = await anon.from("profiles").update({ display_name: "anon" }).eq("id", demo.id);
    expect(prof.error?.code).toBe(PERMISSION_DENIED);
    const cache = await anon.from("position_cache").insert({ owner_id: null, fen_key: nextFenKey(), engine_id: "x", depth: 1, eval: 0 });
    expect(cache.error?.code).toBe(PERMISSION_DENIED);
    expect(await admin.from("games").select("analysis_status").eq("id", seedDemo.gameId).single()).toMatchObject({
      data: { analysis_status: "pending" },
    });
  });
});

describe("position_cache: shared rows", () => {
  it("A reads its own rows and shared rows, never B's", async () => {
    const { data, error } = await A.client.from("position_cache").select("id, owner_id");
    expect(error).toBeNull();
    const ids = new Set((data ?? []).map((r) => r.id));
    expect(ids.has(sharedCacheId!)).toBe(true);
    expect(ids.has(seedA.positionCacheId)).toBe(true);
    expect(ids.has(seedB.positionCacheId)).toBe(false);
    for (const r of data ?? []) expect([A.id, null]).toContain(r.owner_id);
  });

  it("A cannot insert a shared row", async () => {
    const { error } = await A.client
      .from("position_cache")
      .insert({ owner_id: null, fen_key: nextFenKey(), engine_id: "sf19-lite-single", depth: 12, eval: 0 });
    expect(error?.code).toBe(PERMISSION_DENIED);
  });

  it("A cannot update or delete a shared row", async () => {
    const upd = await A.client.from("position_cache").update({ eval: -500 }).eq("id", sharedCacheId!).select();
    expect(upd.error?.code).toBe(PERMISSION_DENIED);
    const del = await A.client.from("position_cache").delete().eq("id", sharedCacheId!).select();
    expect(del.error?.code).toBe(PERMISSION_DENIED);
    const row = must(await admin.from("position_cache").select("eval, owner_id").eq("id", sharedCacheId!).single(), "shared row");
    expect(row).toEqual({ eval: 35, owner_id: null });
  });

  it("A cannot turn its own row into a shared row", async () => {
    const { error } = await A.client.from("position_cache").update({ owner_id: null }).eq("id", seedA.positionCacheId);
    expect(error?.code).toBe(PERMISSION_DENIED);
  });

  it("A cannot insert even its own row, singly or in bulk (SEC-03: server writes only)", async () => {
    const one = await A.client
      .from("position_cache")
      .insert({ owner_id: A.id, fen_key: nextFenKey(), engine_id: "sf19-lite-single", depth: 12, eval: 10, best_move: "g1f3" });
    expect(one.error?.code).toBe(PERMISSION_DENIED);
    const bulk = await A.client.from("position_cache").insert(
      Array.from({ length: 500 }, () => ({ owner_id: A.id, fen_key: nextFenKey(), engine_id: "x".repeat(40), depth: 40, eval: 0 })),
    );
    expect(bulk.error?.code).toBe(PERMISSION_DENIED);
    const { count } = await admin
      .from("position_cache")
      .select("id", { count: "exact", head: true })
      .eq("owner_id", A.id)
      .eq("engine_id", "x".repeat(40));
    expect(count).toBe(0);
  });

  it("the service role can still write a user's cache row (the save route's path)", async () => {
    const key = nextFenKey();
    const ins = await admin
      .from("position_cache")
      .insert({ owner_id: A.id, fen_key: key, engine_id: "sf19-lite-single", depth: 12, eval: 10, best_move: "g1f3" })
      .select("id")
      .single();
    expect(ins.error).toBeNull();
    const { data } = await A.client.from("position_cache").select("id").eq("fen_key", key);
    expect(data).toEqual([{ id: ins.data!.id }]);
  });
});

describe("server-only tables", () => {
  it("rate_limits: A reads only its own counters", async () => {
    const { data, error } = await A.client.from("rate_limits").select("user_id");
    expect(error).toBeNull();
    expect(data).toEqual([{ user_id: A.id }]);
  });

  it("rate_limits: A cannot insert, update or delete, even its own rows", async () => {
    const ins = await A.client.from("rate_limits").insert({ user_id: A.id, bucket: "import", window_start: "2026-11-29T11:00:00Z" });
    expect(ins.error?.code).toBe(PERMISSION_DENIED);
    const upd = await A.client.from("rate_limits").update({ count: 0 }).eq("user_id", A.id);
    expect(upd.error?.code).toBe(PERMISSION_DENIED);
    const del = await A.client.from("rate_limits").delete().eq("user_id", A.id);
    expect(del.error?.code).toBe(PERMISSION_DENIED);
  });

  it("import_leases: no client access at all", async () => {
    const sel = await A.client.from("import_leases").select("*");
    expect(sel.error?.code).toBe(PERMISSION_DENIED);
    const upd = await A.client.from("import_leases").update({ holder_user_id: A.id }).eq("slot", 1);
    expect(upd.error?.code).toBe(PERMISSION_DENIED);
  });
});

describe("account deletion", () => {
  it("deleting B's auth user cascades through every user-owned table", async () => {
    const { error } = await admin.auth.admin.deleteUser(B.id);
    expect(error).toBeNull();
    const tables: TableName[] = [
      "profiles",
      "chess_accounts",
      "archive_months",
      "games",
      "game_analysis",
      "tactic_events",
      "weakness_scores",
      "puzzles",
      "puzzle_reviews",
      "position_cache",
      "rate_limits",
    ];
    for (const table of tables) {
      const { count, error: e } = await from(admin, table)
        .select("*", { count: "exact", head: true })
        .eq(ownerColumn(table), B.id);
      expect(e, table).toBeNull();
      expect(count, table).toBe(0);
    }
  });
});

describe("import_leases and account deletion", () => {
  it("deleting a user who holds an import lease succeeds and frees the slot", async () => {
    const holder = await makeUser("leaseholder");
    const now = Date.now();
    must(
      await admin
        .from("import_leases")
        .update({
          holder_user_id: holder.id,
          acquired_at: new Date(now).toISOString(),
          expires_at: new Date(now + 60_000).toISOString(),
        })
        .eq("slot", 2)
        .select()
        .single(),
      "take lease",
    );
    try {
      const { error } = await admin.auth.admin.deleteUser(holder.id);
      expect(error).toBeNull();
      const lease = must(await admin.from("import_leases").select("holder_user_id").eq("slot", 2).single(), "read lease");
      expect(lease.holder_user_id).toBeNull();
    } finally {
      await admin.from("import_leases").update({ holder_user_id: null, acquired_at: null, expires_at: null }).eq("slot", 2);
    }
  });
});

// ---------------------------------------------------------------------------
// Day 3: import pipeline (quota / account-limit triggers, service-role-only RPCs)
// ---------------------------------------------------------------------------
const QUOTA_EXCEEDED = "53400";

function gameRow(uid: string, accountId: string | null, n: number) {
  return {
    user_id: uid,
    account_id: accountId,
    platform_game_url: `pgn:quota-${runId}-${n}`,
    pgn: "1. e4 e5 *",
    played_at: "2026-10-15T12:00:00Z",
    time_class: "blitz" as const,
    user_color: "white" as const,
    result: "draw" as const,
    ply_count: 2,
  };
}

describe("games quota trigger", () => {
  it("rejects inserts past profiles.games_quota (single and bulk), ignoring ON CONFLICT no-ops", async () => {
    const q = await makeUser("quota");
    must(await admin.from("profiles").update({ games_quota: 2 }).eq("id", q.id).select().single(), "set quota");

    // bulk insert of 3 when quota is 2: the whole statement fails
    const bulk = await admin.from("games").insert([gameRow(q.id, null, 1), gameRow(q.id, null, 2), gameRow(q.id, null, 3)]);
    expect(bulk.error?.code).toBe(QUOTA_EXCEEDED);

    expect((await admin.from("games").insert([gameRow(q.id, null, 1), gameRow(q.id, null, 2)])).error).toBeNull();
    const third = await admin.from("games").insert(gameRow(q.id, null, 3));
    expect(third.error?.code).toBe(QUOTA_EXCEEDED);

    // re-upserting games the user already has inserts nothing, so it is not a quota violation
    const again = await admin
      .from("games")
      .upsert([gameRow(q.id, null, 1)], { onConflict: "user_id,platform_game_url", ignoreDuplicates: true })
      .select("id");
    expect(again.error).toBeNull();
    expect(again.data).toEqual([]);

    const { count } = await admin.from("games").select("*", { count: "exact", head: true }).eq("user_id", q.id);
    expect(count).toBe(2);
  });

  it("dedups games per user on platform_game_url, across accounts and PGN uploads", async () => {
    const d = await makeUser("dedup");
    expect((await admin.from("games").insert(gameRow(d.id, null, 1))).error).toBeNull();
    const dup = await admin.from("games").insert(gameRow(d.id, null, 1));
    expect(dup.error?.code).toBe("23505");
    // another user may hold the same URL
    expect((await admin.from("games").insert(gameRow(A.id, null, 1))).error).toBeNull();
    await admin.from("games").delete().eq("user_id", A.id).eq("platform_game_url", `pgn:quota-${runId}-1`);
  });
});

describe("chess_accounts limit trigger", () => {
  it("allows at most 2 linked accounts per user", async () => {
    const u = await makeUser("acctlimit");
    for (const n of [1, 2]) {
      expect((await admin.from("chess_accounts").insert({ user_id: u.id, username: `lim${n}_${runId}` })).error).toBeNull();
    }
    const third = await admin.from("chess_accounts").insert({ user_id: u.id, username: `lim3_${runId}` });
    expect(third.error?.code).toBe(QUOTA_EXCEEDED);
  });
});

describe("lease and rate-limit RPCs", () => {
  const resetLeases = () =>
    admin.from("import_leases").update({ holder_user_id: null, acquired_at: null, expires_at: null }).in("slot", [1, 2]);

  it("are not callable by anon or authenticated users", async () => {
    for (const client of [anon, A.client]) {
      const acq = await client.rpc("acquire_import_lease", { p_user_id: A.id, p_ttl_seconds: 60 });
      expect(acq.error?.code).toBe(PERMISSION_DENIED);
      const rel = await client.rpc("release_import_lease", { p_slot: 1, p_user_id: A.id });
      expect(rel.error?.code).toBe(PERMISSION_DENIED);
      const rl = await client.rpc("hit_rate_limit", { p_user_id: A.id, p_bucket: "import", p_window_seconds: 60, p_max: 100 });
      expect(rl.error?.code).toBe(PERMISSION_DENIED);
    }
  });

  it("hand out at most 2 slots, one per user, reclaim expired ones, and release only the holder's", async () => {
    await resetLeases();
    const acquire = (uid: string) => admin.rpc("acquire_import_lease", { p_user_id: uid, p_ttl_seconds: 60 });
    try {
      // SEC-04: a user holding a live slot never gets a second one; another user gets the free slot.
      const a1 = await acquire(A.id);
      const a2 = await acquire(A.id);
      const d1 = await acquire(demo.id);
      const a3 = await acquire(A.id);
      expect([a1.data, a2.data, d1.data, a3.data]).toEqual([1, null, 2, null]);

      // someone else can't release A's lease
      const wrong = await admin.rpc("release_import_lease", { p_slot: 1, p_user_id: randomUUID() });
      expect(wrong.data).toBe(false);
      const right = await admin.rpc("release_import_lease", { p_slot: 1, p_user_id: A.id });
      expect(right.data).toBe(true);

      // an expired lease (crashed function) is reclaimable, and no longer counts as "held"
      await admin.from("import_leases").update({ expires_at: "2000-01-01T00:00:00Z" }).eq("slot", 2);
      const d2 = await acquire(demo.id);
      const a4 = await acquire(A.id);
      expect([d2.data, a4.data].sort()).toEqual([1, 2]);
    } finally {
      await resetLeases();
    }
  });

  it("one user's concurrent acquisitions get at most one slot (advisory lock)", async () => {
    await resetLeases();
    try {
      const results = await Promise.all(
        Array.from({ length: 6 }, () => admin.rpc("acquire_import_lease", { p_user_id: A.id, p_ttl_seconds: 60 })),
      );
      expect(results.every((r) => r.error === null)).toBe(true);
      expect(results.filter((r) => r.data !== null)).toHaveLength(1);
      const { data } = await admin.from("import_leases").select("slot").eq("holder_user_id", A.id);
      expect(data).toHaveLength(1);
      // the other slot is still free for someone else
      const other = await admin.rpc("acquire_import_lease", { p_user_id: demo.id, p_ttl_seconds: 60 });
      expect(other.data).not.toBeNull();
    } finally {
      await resetLeases();
    }
  });

  it("rate limiter allows max hits per window, then refuses", async () => {
    const bucket = `test_${runId.replace(/[^a-z]/g, "a")}`.slice(0, 40);
    const hits: (boolean | null)[] = [];
    for (let i = 0; i < 3; i++) {
      const r = await admin.rpc("hit_rate_limit", { p_user_id: A.id, p_bucket: bucket, p_window_seconds: 3600, p_max: 2 });
      expect(r.error).toBeNull();
      hits.push(r.data);
    }
    expect(hits).toEqual([true, true, false]);
  });
});

// ---------------------------------------------------------------------------
// Day 5/6: game_analysis.summary constraints, atomic tactic-event replacement
// ---------------------------------------------------------------------------
const CHECK_VIOLATION = "23514";

describe("game_analysis.summary constraint", () => {
  it("accepts a small object and null, rejects non-objects and anything over 4096 bytes", async () => {
    const set = (summary: unknown) =>
      admin
        .from("game_analysis")
        .update({ summary: summary as never })
        .eq("game_id", seedA.gameId)
        .select("game_id");
    expect((await set({ v: 1, bookPlies: 2 })).error).toBeNull();
    expect((await set(null)).error).toBeNull();
    for (const bad of ["just a string", [1, 2, 3], 42]) {
      expect((await set(bad)).error?.code).toBe(CHECK_VIOLATION);
    }
    // ~15 KB of random hex: still well over 4 KB after TOAST compression.
    const big = { v: 1, pad: Array.from({ length: 400 }, () => randomUUID()) };
    expect((await set(big)).error?.code).toBe(CHECK_VIOLATION);
    await set(null);
  });
});

describe("replace_game_tactic_events RPC", () => {
  const ev = (ply: number, motif: string, role = "missed") => ({ ply, motif, role, eval_swing: 20, detector_version: 2 });
  let gameId: string;

  beforeAll(async () => {
    gameId = must(
      await admin
        .from("games")
        .insert({
          user_id: A.id,
          pgn: "1. d4 d5 *",
          played_at: "2026-11-01T12:00:00Z",
          time_class: "rapid",
          user_color: "white",
          result: "draw",
          ply_count: 2,
          platform_game_url: `pgn:rpc-${runId}`,
        })
        .select("id")
        .single(),
      "seed rpc game",
    ).id;
  });

  it("is not callable by anon or authenticated users", async () => {
    for (const client of [anon, A.client]) {
      const r = await client.rpc("replace_game_tactic_events", { p_user_id: A.id, p_game_id: gameId, p_events: [] });
      expect(r.error?.code).toBe(PERMISSION_DENIED);
    }
  });

  it("replaces a game's events for the service role", async () => {
    const first = await admin.rpc("replace_game_tactic_events", {
      p_user_id: A.id,
      p_game_id: gameId,
      p_events: [ev(1, "hanging_piece"), ev(1, "opening_blunder", "allowed")],
    });
    expect(first.error).toBeNull();
    expect(first.data).toBe(2);
    const second = await admin.rpc("replace_game_tactic_events", {
      p_user_id: A.id,
      p_game_id: gameId,
      p_events: [ev(2, "fork_or_double_attack", "found")],
    });
    expect(second.data).toBe(1);
    const { data } = await admin.from("tactic_events").select("ply, motif, role").eq("game_id", gameId);
    expect(data).toEqual([{ ply: 2, motif: "fork_or_double_attack", role: "found" }]);
  });

  it("is atomic: a bad event rolls back the delete, so the old events survive", async () => {
    const bad = await admin.rpc("replace_game_tactic_events", {
      p_user_id: A.id,
      p_game_id: gameId,
      p_events: [ev(3, "hanging_piece"), ev(4, "not_a_motif")],
    });
    expect(bad.error).not.toBeNull();
    const { data } = await admin.from("tactic_events").select("ply, motif").eq("game_id", gameId);
    expect(data).toEqual([{ ply: 2, motif: "fork_or_double_attack" }]);
  });

  it("cannot attach events to another user's game (composite FK)", async () => {
    const r = await admin.rpc("replace_game_tactic_events", {
      p_user_id: B.id,
      p_game_id: gameId,
      p_events: [ev(1, "hanging_piece")],
    });
    expect(r.error?.code).toBe(FK_VIOLATION);
  });

  it("rejects a non-array payload", async () => {
    const r = await admin.rpc("replace_game_tactic_events", { p_user_id: A.id, p_game_id: gameId, p_events: { ply: 1 } });
    expect(r.error?.code).toBe("22023");
  });
});

// ---------------------------------------------------------------------------
// Launch readiness: cleanup_rate_limits RPC
// ---------------------------------------------------------------------------
describe("cleanup_rate_limits RPC", () => {
  const hoursAgo = (h: number) => {
    const d = new Date(Date.now() - h * 3600_000);
    d.setUTCSeconds(0, 0);
    return d.toISOString();
  };
  const bucket = (name: string) => `${name}_${runId.replace(/[^a-z]/g, "")}`.slice(0, 40);

  it("is not callable by anon or authenticated users", async () => {
    for (const client of [anon, A.client]) {
      const r = await client.rpc("cleanup_rate_limits", {});
      expect(r.error?.code).toBe(PERMISSION_DENIED);
    }
  });

  it("deletes windows older than the cutoff for the service role and keeps recent ones", async () => {
    const rows = [
      { user_id: A.id, bucket: bucket("cleanold"), window_start: hoursAgo(72), count: 3 },
      { user_id: A.id, bucket: bucket("cleanold"), window_start: hoursAgo(30), count: 1 },
      { user_id: A.id, bucket: bucket("cleannew"), window_start: hoursAgo(2), count: 5 },
      { user_id: A.id, bucket: bucket("cleannow"), window_start: hoursAgo(0), count: 1 },
    ];
    must(await admin.from("rate_limits").insert(rows).select("user_id"), "seed rate_limits");

    const r = await admin.rpc("cleanup_rate_limits", {});
    expect(r.error).toBeNull();
    expect(r.data).toBeGreaterThanOrEqual(2);

    const { data } = await admin
      .from("rate_limits")
      .select("bucket, user_id")
      .in("bucket", [bucket("cleanold"), bucket("cleannew"), bucket("cleannow")]);
    expect((data ?? []).map((d) => d.bucket).sort()).toEqual([bucket("cleannew"), bucket("cleannow")].sort());
  });

  it("never uses a cutoff shorter than 24 h, so a running daily window survives", async () => {
    must(
      await admin
        .from("rate_limits")
        .insert({ user_id: A.id, bucket: bucket("cleandaily"), window_start: hoursAgo(6), count: 2 })
        .select("user_id"),
      "seed daily window",
    );
    const r = await admin.rpc("cleanup_rate_limits", { p_older_than: "1 hour" });
    expect(r.error).toBeNull();
    const { data } = await admin.from("rate_limits").select("count").eq("bucket", bucket("cleandaily"));
    expect(data).toEqual([{ count: 2 }]);
  });
});

// ---------------------------------------------------------------------------
// SEC-06: closed-by-default privileges in `public`
// ---------------------------------------------------------------------------
describe("public schema privileges (SEC-06)", () => {
  // Revised in M2 (20261206090000_perf_read_models.sql): signed-in users may call exactly this
  // allowlist of read models. Each one must be SECURITY INVOKER (RLS applies) with a pinned
  // search_path, and none may be callable by anon. Exposing any other function to clients fails
  // this test until it is added here on purpose and reviewed.
  const CLIENT_CALLABLE = [
    "public.insights_examples(integer)",
    "public.insights_openings()",
    "public.insights_overall()",
    "public.puzzle_counts()",
    "public.user_overview()",
  ];
  it("only the allowlisted invoker read models are client-callable, and future objects default to closed", async () => {
    const { data, error } = await admin.rpc("audit_public_grants");
    expect(error).toBeNull();
    expect(data).toEqual({
      executable_functions: CLIENT_CALLABLE,
      anon_executable: [],
      client_executable_definer: [],
      client_executable_unpinned_path: [],
      default_acl_grants: [],
      functions_public_execute_by_default: false,
    });
  });

  it("the diagnostic itself is service-role only", async () => {
    for (const client of [anon, A.client]) {
      const r = await client.rpc("audit_public_grants");
      expect(r.error?.code).toBe(PERMISSION_DENIED);
    }
  });
});
