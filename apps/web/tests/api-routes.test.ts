/**
 * Route-handler smoke tests with mocked Supabase clients (no network, no DB).
 * Covers: 401 when signed out, 404 for a foreign gameId on /api/analysis/save, and the
 * import_leases slot always being released by /api/import/chesscom.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

// ---- fake Supabase query builder: every method chains; awaiting yields the queued result ----
type Result = { data: unknown; error: { message: string; code?: string } | null; count?: number | null };

function builder(result: Result, log: string[] = [], table = "") {
  const target = {} as Record<string, unknown>;
  const proxy: unknown = new Proxy(target, {
    get(_t, prop: string) {
      if (prop === "then") return (resolve: (r: Result) => void) => resolve(result);
      return (...args: unknown[]) => {
        log.push(`${table}.${prop}(${args.map((a) => JSON.stringify(a)).join(",")})`);
        return proxy;
      };
    },
  });
  return proxy;
}

interface FakeClient {
  auth: { getUser: ReturnType<typeof vi.fn> };
  from: ReturnType<typeof vi.fn>;
  rpc: ReturnType<typeof vi.fn>;
  log: string[];
}

function fakeClient(opts: { user?: { id: string } | null; tables?: Record<string, Result | Result[]> } = {}): FakeClient {
  const log: string[] = [];
  const queues = new Map(Object.entries(opts.tables ?? {}).map(([k, v]) => [k, Array.isArray(v) ? [...v] : [v]]));
  return {
    log,
    auth: { getUser: vi.fn(async () => ({ data: { user: opts.user ?? null }, error: null })) },
    from: vi.fn((table: string) => {
      const q = queues.get(table);
      const r = (q && q.length > 1 ? q.shift() : q?.[0]) ?? { data: null, error: null };
      return builder(r, log, table);
    }),
    rpc: vi.fn(async () => ({ data: null, error: null })),
  };
}

// ---- module mocks ----
let userClient: FakeClient;
let adminClient: FakeClient;

vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn(async () => userClient) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn(() => adminClient) }));
vi.mock("@/lib/chesscom/client", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/chesscom/client")>();
  return {
    ...real,
    fetchPlayer: vi.fn(),
    fetchArchiveMonths: vi.fn(async () => []),
    fetchMonth: vi.fn(),
  };
});

const { POST: saveAnalysis } = await import("@/app/api/analysis/save/route");
const { POST: cacheLookup } = await import("@/app/api/analysis/cache-lookup/route");
const { POST: importChessCom } = await import("@/app/api/import/chesscom/route");
const { POST: importPgn } = await import("@/app/api/import/pgn/route");
const { POST: reviewPuzzle } = await import("@/app/api/puzzles/review/route");
const chesscom = await import("@/lib/chesscom/client");

const post = (body: unknown) =>
  new Request("http://localhost/api", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

const USER = { id: "11111111-1111-4111-8111-111111111111" };
const GAME_ID = "22222222-2222-4222-8222-222222222222";

beforeEach(() => {
  vi.mocked(chesscom.fetchPlayer).mockReset();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

describe("unauthenticated requests get 401", () => {
  beforeEach(() => {
    userClient = fakeClient({ user: null });
    adminClient = fakeClient();
  });

  it.each([
    ["analysis/save", saveAnalysis, { gameId: GAME_ID }],
    ["analysis/cache-lookup", cacheLookup, { fens: [], depth: 12 }],
    ["import/chesscom", importChessCom, { username: "bob" }],
    ["import/pgn", importPgn, { pgn: "1. e4 *" }],
    ["puzzles/review", reviewPuzzle, { puzzleId: GAME_ID, outcome: "solved", timeMs: 1000 }],
  ] as const)("%s", async (_name, handler, body) => {
    const res = await handler(post(body));
    expect(res.status).toBe(401);
    expect((await res.json()).error.code).toBe("unauthorized");
    expect(adminClient.rpc).not.toHaveBeenCalled();
    expect(adminClient.from).not.toHaveBeenCalled();
  });
});

describe("/api/analysis/save", () => {
  const body = {
    gameId: GAME_ID,
    engineId: "sf19-lite-single",
    depth: 12,
    evals: [20, 30],
    bestMoves: ["e2e4", "e7e5"],
  };

  it("returns 404 for a game the user does not own (RLS returns no row) and writes nothing", async () => {
    userClient = fakeClient({ user: USER, tables: { games: { data: null, error: null } } });
    adminClient = fakeClient();
    const res = await saveAnalysis(post(body));
    expect(res.status).toBe(404);
    expect((await res.json()).error.code).toBe("not_found");
    expect(adminClient.from).not.toHaveBeenCalled();
    expect(adminClient.rpc).not.toHaveBeenCalled();
    expect(userClient.log.some((l) => l.startsWith("games.eq") && l.includes(GAME_ID))).toBe(true);
  });

  it("returns 500 when the analysis_status update fails", async () => {
    userClient = fakeClient({
      user: USER,
      tables: { games: { data: { id: GAME_ID, pgn: "1. e4 *", ply_count: 1 }, error: null }, position_cache: { data: null, error: null } },
    });
    adminClient = fakeClient({
      tables: {
        game_analysis: { data: null, error: null },
        games: { data: null, error: { message: "boom" } },
      },
    });
    adminClient.rpc.mockResolvedValue({ data: true, error: null });
    const res = await saveAnalysis(post(body));
    expect(res.status).toBe(500);
    expect((await res.json()).error.message).toMatch(/game status could not be updated/);
  });
});

describe("/api/analysis/save tactic events + weakness profile", () => {
  // 1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6?? 4. Qxf7#: the user is Black and allowed mate on ply 6.
  const PGN = "1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7# 1-0";
  const body = {
    gameId: GAME_ID,
    engineId: "sf19-lite-single",
    depth: 12,
    evals: [30, 25, 30, -50, -40, 0, 31999, 0],
    bestMoves: ["e2e4", "e7e5", "g1f3", "g7g6", "d2d4", "d8e7", "h5f7", null],
  };
  function setup(opts: { rpcError?: string } = {}) {
    userClient = fakeClient({
      user: USER,
      tables: {
        games: { data: { id: GAME_ID, pgn: PGN, ply_count: 7, user_color: "black" }, error: null },
        position_cache: { data: null, error: null },
      },
    });
    adminClient = fakeClient({
      tables: {
        game_analysis: [
          { data: null, error: null }, // upsert
          { data: [{ game_id: GAME_ID }], error: null }, // recompute: analyses with a summary
        ],
        games: [
          { data: null, error: null }, // analysis_status update
          { data: [{ id: GAME_ID, played_at: new Date().toISOString() }], error: null }, // recompute: analyzed games
        ],
        tactic_events: { data: [{ game_id: GAME_ID, motif: "allowed_mate", role: "allowed", eval_swing: 50 }], error: null },
        weakness_scores: { data: null, error: null },
        puzzles: { data: null, error: null },
      },
    });
    adminClient.rpc.mockImplementation(async (name: string) =>
      name === "replace_game_tactic_events" && opts.rpcError
        ? { data: null, error: { message: opts.rpcError } }
        : { data: true, error: null },
    );
  }

  it("stores the summary, replaces tactic events atomically (RPC), recomputes weakness_scores, writes puzzles", async () => {
    setup();
    const res = await saveAnalysis(post({ ...body, pvs: [null, null, null, null, null, ["d8e7", "g1f3", "g8f6", "e1g1"], null, null] }));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.insights).toBe("updated");
    expect(json.analysis.classes.slice(0, 3)).toEqual([6, 6, 6]); // book

    const log = adminClient.log.join("\n");
    expect(log).toMatch(/game_analysis\.upsert\(.*"summary":\{"v":1,"bookPlies":3/);
    expect(log).not.toContain("tactic_events.delete"); // no more non-atomic delete + insert

    const rpc = adminClient.rpc.mock.calls.find((c) => c[0] === "replace_game_tactic_events")!;
    const args = rpc[1] as { p_user_id: string; p_game_id: string; p_events: { ply: number; motif: string; role: string; detector_version: number }[] };
    expect(args.p_user_id).toBe(USER.id);
    expect(args.p_game_id).toBe(GAME_ID);
    expect(args.p_events).toContainEqual(expect.objectContaining({ ply: 6, motif: "allowed_mate", role: "allowed", detector_version: 2 }));
    expect(args.p_events.some((e) => e.ply % 2 === 1)).toBe(false); // White's moves are not the user's

    // Opportunities only count analyses with a summary.
    expect(log).toContain(`game_analysis.not("summary","is",null)`);
    const upsert = adminClient.log.find((l) => l.startsWith("weakness_scores.upsert"))!;
    expect(upsert).toContain(`"motif":"allowed_mate","opportunities":1,"misses":1,"events":1,"found":0,"severity":50`);

    // 3...Nf6?? becomes a puzzle: start one ply earlier (after 3.Bc4), solution = legal PV prefix ending on Black.
    expect(json.puzzles).toBe(1);
    const puzzles = adminClient.log.find((l) => l.startsWith("puzzles.upsert"))!;
    expect(puzzles).toContain(`"ply":6`);
    expect(puzzles).toContain(`"setup_move":"f1c4"`);
    expect(puzzles).toContain(`"solution":["d8e7","g1f3","g8f6"]`);
    expect(puzzles).toContain(`"motif":"allowed_mate"`);
    expect(puzzles).toContain(`{"onConflict":"game_id,ply"}`);
    expect(log).toContain(`puzzles.not("ply","in","(6)")`); // stale puzzles of this game removed
  });

  it("still returns the saved analysis when the insights update fails", async () => {
    setup({ rpcError: "db down" });
    const res = await saveAnalysis(post(body));
    expect(res.status).toBe(200);
    expect((await res.json()).insights).toBe("failed");
    expect(adminClient.log.some((l) => l.startsWith("weakness_scores"))).toBe(false);
    expect(adminClient.log.some((l) => l.startsWith("puzzles"))).toBe(false);
  });
});

describe("/api/puzzles/review", () => {
  const PUZZLE_ID = "33333333-3333-4333-8333-333333333333";
  const review = { puzzleId: PUZZLE_ID, outcome: "solved", timeMs: 4200 };

  it("returns 404 for a puzzle the user does not own (RLS returns no row) and writes nothing", async () => {
    userClient = fakeClient({ user: USER, tables: { puzzles: { data: null, error: null } } });
    adminClient = fakeClient();
    const res = await reviewPuzzle(post(review));
    expect(res.status).toBe(404);
    expect((await res.json()).error.code).toBe("not_found");
    expect(userClient.log.some((l) => l.startsWith("puzzle_reviews"))).toBe(false);
    expect(adminClient.rpc).not.toHaveBeenCalled();
  });

  it("rejects a bad outcome or time with 400", async () => {
    userClient = fakeClient({ user: USER });
    adminClient = fakeClient();
    expect((await reviewPuzzle(post({ ...review, outcome: "perfect" }))).status).toBe(400);
    expect((await reviewPuzzle(post({ ...review, timeMs: -1 }))).status).toBe(400);
  });

  it("applies SM-2 to the previous state and upserts the review as the user", async () => {
    userClient = fakeClient({
      user: USER,
      tables: {
        puzzles: { data: { id: PUZZLE_ID }, error: null },
        puzzle_reviews: [
          { data: { ease_factor: 2.5, interval_days: 6, reps: 2, lapses: 0 }, error: null }, // previous state
          { data: null, error: null }, // upsert
        ],
      },
    });
    adminClient = fakeClient();
    adminClient.rpc.mockResolvedValue({ data: true, error: null });
    const before = Date.now();
    const res = await reviewPuzzle(post(review));
    expect(res.status).toBe(200);
    const { review: r } = await res.json();
    expect(r).toMatchObject({ puzzleId: PUZZLE_ID, outcome: "solved", intervalDays: 16, easeFactor: 2.6, repetitions: 3 });
    expect(Date.parse(r.nextDueAt) - before).toBeGreaterThanOrEqual(16 * 86_400_000 - 1000);
    const upsert = userClient.log.find((l) => l.startsWith("puzzle_reviews.upsert"))!;
    expect(upsert).toContain(`"user_id":"${USER.id}"`);
    expect(upsert).toContain(`"interval_days":16,"reps":3,"lapses":0,"state":2`);
    expect(upsert).toContain(`"last_outcome":"solved","last_time_ms":4200`);
    expect(adminClient.rpc).toHaveBeenCalledWith("hit_rate_limit", expect.objectContaining({ p_bucket: "puzzle_review" }));
  });

  it("a failed first attempt is due again tomorrow", async () => {
    userClient = fakeClient({
      user: USER,
      tables: { puzzles: { data: { id: PUZZLE_ID }, error: null }, puzzle_reviews: [{ data: null, error: null }] },
    });
    adminClient = fakeClient();
    adminClient.rpc.mockResolvedValue({ data: true, error: null });
    const res = await reviewPuzzle(post({ ...review, outcome: "failed" }));
    const { review: r } = await res.json();
    expect(r).toMatchObject({ intervalDays: 1, repetitions: 0 });
  });
});

describe("/api/import/chesscom lease release", () => {
  function setup(rpc: (name: string, args: Record<string, unknown>) => { data: unknown; error: unknown }) {
    userClient = fakeClient({ user: USER });
    adminClient = fakeClient({
      tables: {
        profiles: { data: { games_quota: 1500 }, error: null },
        games: { data: null, error: null, count: 0 },
      },
    });
    adminClient.rpc.mockImplementation(async (name: string, args: Record<string, unknown>) => rpc(name, args));
  }
  const rpcNames = () => adminClient.rpc.mock.calls.map((c) => [c[0], (c[1] as { p_bucket?: string }).p_bucket].filter(Boolean).join(":"));

  it("releases the slot when Chess.com fails mid-import", async () => {
    setup((name) => (name === "acquire_import_lease" ? { data: 2, error: null } : { data: true, error: null }));
    vi.mocked(chesscom.fetchPlayer).mockRejectedValueOnce(new chesscom.ChessComError("upstream", "down"));
    const res = await importChessCom(post({ username: "bob" }));
    expect(res.status).toBe(502);
    expect(adminClient.rpc).toHaveBeenCalledWith("release_import_lease", { p_slot: 2, p_user_id: USER.id });
  });

  it("releases the slot when the hourly import limit is hit after acquiring it", async () => {
    setup((name, args) => {
      if (name === "acquire_import_lease") return { data: 1, error: null };
      if (name === "hit_rate_limit") return { data: args.p_bucket !== "import", error: null };
      return { data: true, error: null };
    });
    const res = await importChessCom(post({ username: "bob" }));
    expect(res.status).toBe(429);
    expect(rpcNames()).toEqual([
      "hit_rate_limit:import_attempt",
      "acquire_import_lease",
      "hit_rate_limit:import",
      "release_import_lease",
    ]);
  });

  it("still answers when the release itself fails", async () => {
    setup((name) => {
      if (name === "acquire_import_lease") return { data: 1, error: null };
      if (name === "release_import_lease") throw new Error("db down");
      return { data: true, error: null };
    });
    vi.mocked(chesscom.fetchPlayer).mockRejectedValueOnce(new chesscom.ChessComError("not_found", "nope"));
    const res = await importChessCom(post({ username: "bob" }));
    expect(res.status).toBe(404);
  });

  it("a 503 busy (no free slot) does not charge the hourly import bucket", async () => {
    setup((name) => (name === "acquire_import_lease" ? { data: null, error: null } : { data: true, error: null }));
    const res = await importChessCom(post({ username: "bob" }));
    expect(res.status).toBe(503);
    expect((await res.json()).error.code).toBe("busy");
    expect(rpcNames()).toEqual(["hit_rate_limit:import_attempt", "acquire_import_lease"]);
  });
});
