/**
 * Route-handler smoke tests with mocked Supabase clients (no network, no DB).
 * Covers: 401 when signed out, 404 for a foreign gameId on /api/analysis/save, and the
 * import_leases slot always being released by /api/import/chesscom.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

// ---- fake Supabase query builder: every method chains; awaiting yields the queued result ----
type Result = { data: unknown; error: { message: string; code?: string } | null; count?: number | null };
/** One recorded builder call, e.g. ["eq", ["user_id", "..."]]. */
type Call = [string, unknown[]];
/** A table result can be computed from the whole call chain (e.g. echo upserted rows). */
type TableResult = Result | ((chain: Call[]) => Result);

function builder(result: TableResult, log: string[] = [], table = "") {
  const target = {} as Record<string, unknown>;
  const chain: Call[] = [];
  const proxy: unknown = new Proxy(target, {
    get(_t, prop: string) {
      if (prop === "then") {
        return (resolve: (r: Result) => void) => resolve(typeof result === "function" ? result(chain) : result);
      }
      return (...args: unknown[]) => {
        chain.push([prop, args]);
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

function fakeClient(opts: { user?: { id: string } | null; tables?: Record<string, TableResult | Result[]> } = {}): FakeClient {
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
const { GET: puzzleExplanation } = await import("@/app/api/puzzles/[id]/explanation/route");
const { POST: importLink } = await import("@/app/api/import/chesscom-link/route");
const { POST: pruneGames } = await import("@/app/api/games/prune/route");
const { GET: pendingGames } = await import("@/app/api/games/pending/route");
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
    ["import/chesscom-link", importLink, { url: "https://www.chess.com/game/live/1" }],
    ["games/prune", pruneGames, { count: 10 }],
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
      tables: { games: { data: { id: GAME_ID, pgn: "1. e4 *", ply_count: 1 }, error: null } },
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
        position_cache: { data: null, error: null },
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

    // SEC-03: position_cache is written with the service role, owner = the session user only,
    // and never through the user's (RLS) client, which no longer has write grants.
    const cacheUpsert = adminClient.log.find((l) => l.startsWith("position_cache.upsert"))!;
    expect(cacheUpsert).toBeDefined();
    const cacheRows = JSON.parse(cacheUpsert.slice("position_cache.upsert(".length, cacheUpsert.lastIndexOf(',{"onConflict"'))) as {
      owner_id: string;
    }[];
    expect(cacheRows.length).toBeGreaterThan(0);
    expect(new Set(cacheRows.map((r) => r.owner_id))).toEqual(new Set([USER.id]));
    expect(cacheUpsert).toContain(`{"onConflict":"owner_id,fen_key,engine_id,depth"}`);
    expect(userClient.log.some((l) => l.startsWith("position_cache"))).toBe(false);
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

describe("/api/puzzles/[id]/explanation", () => {
  const PUZZLE_ID = "44444444-4444-4444-8444-444444444444";
  const get = (id: string) => puzzleExplanation(new Request(`http://localhost/api/puzzles/${id}/explanation`), { params: Promise.resolve({ id }) });
  const hangingKnight = {
    fen: "4k3/8/8/3n4/8/8/8/3RK3 w - - 0 1",
    setup_move: null,
    solution: ["d1d5"],
    played_move: null,
    motif: "hanging_piece",
    win_swing: 40,
  };

  it("401 when signed out, before touching the puzzle or the rate limiter", async () => {
    userClient = fakeClient({ user: null });
    adminClient = fakeClient();
    const res = await get(PUZZLE_ID);
    expect(res.status).toBe(401);
    expect(userClient.from).not.toHaveBeenCalled();
    expect(adminClient.rpc).not.toHaveBeenCalled();
  });

  it("400 for an id that is not a UUID", async () => {
    userClient = fakeClient({ user: USER });
    adminClient = fakeClient();
    const res = await get("../../etc");
    expect(res.status).toBe(400);
    expect(userClient.from).not.toHaveBeenCalled();
  });

  it("404 for a puzzle the user does not own (RLS + user_id filter return no row)", async () => {
    userClient = fakeClient({ user: USER, tables: { puzzles: { data: null, error: null } } });
    adminClient = fakeClient();
    adminClient.rpc.mockResolvedValue({ data: true, error: null });
    const res = await get(PUZZLE_ID);
    expect(res.status).toBe(404);
    expect(userClient.log).toContain(`puzzles.eq("user_id","${USER.id}")`);
  });

  it("429 when the hourly explanation budget is spent", async () => {
    userClient = fakeClient({ user: USER, tables: { puzzles: { data: hangingKnight, error: null } } });
    adminClient = fakeClient();
    adminClient.rpc.mockResolvedValue({ data: false, error: null });
    const res = await get(PUZZLE_ID);
    expect(res.status).toBe(429);
    expect(adminClient.rpc).toHaveBeenCalledWith("hit_rate_limit", expect.objectContaining({ p_bucket: "puzzle_explanation" }));
  });

  it("200 with the server-computed explanation, never cached", async () => {
    userClient = fakeClient({ user: USER, tables: { puzzles: { data: hangingKnight, error: null } } });
    adminClient = fakeClient();
    adminClient.rpc.mockResolvedValue({ data: true, error: null });
    const res = await get(PUZZLE_ID);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const { explanation } = await res.json();
    expect(explanation).toMatchObject({ category: "hanging_piece", headline: "Captures the undefended knight on d5" });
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

// ---------------------------------------------------------------------------
// Selective Chess.com import, single-game link import, prune
// ---------------------------------------------------------------------------
const ACCOUNT_ID = "44444444-4444-4444-8444-444444444444";
const PGN_OK = '[Event "Live"]\n[White "bob"]\n[Black "opp"]\n[Result "1-0"]\n\n1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7# 1-0';
let gameSeq = 1000;
function ccGame(timeClass: string, endTime: number, id = gameSeq++) {
  return {
    url: `https://www.chess.com/game/live/${id}`,
    pgn: PGN_OK,
    time_control: timeClass === "daily" ? "1/86400" : timeClass === "rapid" ? "600" : timeClass === "bullet" ? "60" : "180",
    end_time: endTime,
    time_class: timeClass,
    rules: "chess",
    white: { username: "bob", rating: 1500, result: "win" },
    black: { username: "opp", rating: 1500, result: "checkmated" },
  };
}
/** "YYYY-MM" `k` calendar months before the current UTC month. k >= 2 is always sealed (>= 48 h after its end). */
function ymAgo(k: number) {
  const d = new Date();
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - k, 1));
  return t.toISOString().slice(0, 7);
}
const endTimeIn = (ym: string, day: number) => Date.parse(`${ym}-${String(day).padStart(2, "0")}T12:00:00Z`) / 1000;
const argsOf = (chain: Call[], method: string) => chain.find((c) => c[0] === method)?.[1];

/** Admin fake for the import route: games upsert echoes ids; everything else succeeds. */
function importAdmin() {
  const inserted: string[] = [];
  const client = fakeClient({
    tables: {
      profiles: { data: { games_quota: 1500 }, error: null },
      chess_accounts: { data: { id: ACCOUNT_ID }, error: null },
      archive_months: { data: [], error: null },
      games: (chain) => {
        const up = argsOf(chain, "upsert") as [{ platform_game_url: string }[]] | undefined;
        if (up) {
          inserted.push(...up[0].map((r) => r.platform_game_url));
          return { data: up[0].map((_, i) => ({ id: `g${inserted.length + i}` })), error: null };
        }
        if (argsOf(chain, "in")) return { data: [], error: null }; // dedup lookup: nothing stored yet
        return { data: null, error: null, count: 0 };
      },
    },
  });
  client.rpc.mockResolvedValue({ data: 1, error: null }); // lease slot 1; rate limits pass (truthy)
  return { client, inserted };
}
const archiveUpserts = () =>
  adminClient.log
    .filter((l) => l.startsWith("archive_months.upsert"))
    .map((l) => JSON.parse(l.slice("archive_months.upsert(".length, l.lastIndexOf(',{"onConflict"'))) as { year_month: string; status: string; etag: string | null });

describe("/api/import/chesscom selective import", () => {
  const OLD = ymAgo(3);
  const NEW = ymAgo(2);
  let inserted: string[];
  beforeEach(() => {
    userClient = fakeClient({ user: USER });
    ({ client: adminClient, inserted } = importAdmin());
    vi.mocked(chesscom.fetchPlayer).mockResolvedValue({} as never);
    vi.mocked(chesscom.fetchArchiveMonths).mockReset().mockResolvedValue([OLD, NEW]);
    vi.mocked(chesscom.fetchMonth).mockReset().mockImplementation(async (_u, ym) => ({
      notModified: false,
      etag: `W/"${ym}"`,
      games: [ccGame("blitz", endTimeIn(ym, 3)), ccGame("rapid", endTimeIn(ym, 2)), ccGame("blitz", endTimeIn(ym, 1))],
    }));
  });

  it("imports everything and seals both (closed) months with their ETag when unfiltered", async () => {
    const res = await importChessCom(post({ username: "bob" }));
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json).toMatchObject({ imported: 6, filtered: 0, limitReached: false, pendingMonths: [] });
    expect(archiveUpserts().map((a) => [a.year_month, a.status, a.etag])).toEqual([
      [NEW, "complete", `W/"${NEW}"`],
      [OLD, "complete", `W/"${OLD}"`],
    ]);
  });

  it("maxGames caps the import across months, newest first, and keeps the cut month partial without ETag", async () => {
    const res = await importChessCom(post({ username: "bob", maxGames: 4 }));
    const json = await res.json();
    expect(json).toMatchObject({ imported: 4, limitReached: true, pendingMonths: [], beyondLimit: 2, skipped: 0 });
    expect(inserted).toHaveLength(4);
    expect(archiveUpserts().map((a) => [a.year_month, a.status, a.etag])).toEqual([
      [NEW, "complete", `W/"${NEW}"`], // all 3 stored
      [OLD, "partial", null], // only 1 of 3 stored
    ]);
  });

  it("stops fetching once maxGames is reached (no further months, nothing pending)", async () => {
    const res = await importChessCom(post({ username: "bob", maxGames: 2 }));
    const json = await res.json();
    expect(json).toMatchObject({ imported: 2, limitReached: true, pendingMonths: [] });
    expect(chesscom.fetchMonth).toHaveBeenCalledTimes(1);
    expect(archiveUpserts()).toEqual([expect.objectContaining({ year_month: NEW, status: "partial", etag: null })]);
  });

  it("timeClasses filters games and leaves filtered months partial with no ETag", async () => {
    const res = await importChessCom(post({ username: "bob", timeClasses: ["rapid"] }));
    const json = await res.json();
    expect(json).toMatchObject({ imported: 2, filtered: 4 });
    expect(archiveUpserts().every((a) => a.status === "partial" && a.etag === null)).toBe(true);
    // Only rapid games reached the insert.
    const upserts = adminClient.log.filter((l) => l.startsWith("games.upsert"));
    expect(upserts.join()).toContain('"time_class":"rapid"');
    expect(upserts.join()).not.toContain('"time_class":"blitz"');
  });

  it("rejects bad options", async () => {
    for (const bad of [{ maxGames: 0 }, { maxGames: 1501 }, { timeClasses: [] }, { timeClasses: ["classical"] }]) {
      expect((await importChessCom(post({ username: "bob", ...bad }))).status).toBe(400);
    }
  });
});

describe("/api/import/chesscom-link", () => {
  const LINK_ID = 987654321;
  const LINK = `https://www.chess.com/game/live/${LINK_ID}`;
  let stored: { id: string } | null;
  function setup(accounts: { id: string; username: string }[] = []) {
    stored = null;
    userClient = fakeClient({ user: USER });
    adminClient = fakeClient({
      tables: {
        profiles: { data: { games_quota: 1500 }, error: null },
        chess_accounts: { data: accounts, error: null },
        games: (chain) => {
          const up = argsOf(chain, "upsert") as [unknown[]] | undefined;
          if (up) {
            stored = { id: "new-game-id" };
            return { data: [stored], error: null };
          }
          if (chain.some((c) => c[0] === "maybeSingle")) return { data: stored, error: null };
          if (argsOf(chain, "in")) return { data: [], error: null };
          return { data: null, error: null, count: 3 };
        },
      },
    });
    adminClient.rpc.mockResolvedValue({ data: 2, error: null });
    vi.mocked(chesscom.fetchArchiveMonths).mockReset().mockResolvedValue([ymAgo(3), ymAgo(2), ymAgo(1)]);
    vi.mocked(chesscom.fetchMonth).mockReset().mockImplementation(async (_u, ym) => ({
      notModified: false,
      etag: null,
      games: ym === ymAgo(2) ? [ccGame("blitz", endTimeIn(ym, 5)), ccGame("rapid", endTimeIn(ym, 6), LINK_ID)] : [ccGame("blitz", endTimeIn(ym, 5))],
    }));
  }

  it.each([
    "https://evil.example/game/live/1",
    "http://www.chess.com/game/live/1",
    "https://www.chess.com/member/bob",
    "https://www.chess.com.evil.example/game/live/1",
    "https://www.chess.com/game/live/abc",
    "javascript:alert(1)",
  ])("400 for a non-Chess.com-game URL: %s", async (url) => {
    setup();
    const res = await importLink(post({ url, username: "bob" }));
    expect(res.status).toBe(400);
    expect(chesscom.fetchMonth).not.toHaveBeenCalled();
    expect(adminClient.rpc).not.toHaveBeenCalled();
  });

  it("400 when no username is given and no account is linked", async () => {
    setup([]);
    const res = await importLink(post({ url: LINK }));
    expect(res.status).toBe(400);
    expect((await res.json()).error.message).toMatch(/username/);
  });

  it("finds the game in the archives (newest first), imports just that game and releases the lease", async () => {
    setup();
    const res = await importLink(post({ url: `${LINK}?tab=review`, username: "bob" }));
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json).toMatchObject({ imported: 1, gameId: "new-game-id", duplicate: false });
    expect(vi.mocked(chesscom.fetchMonth).mock.calls.map((c) => [c[1], c[2]])).toEqual([
      [ymAgo(1), null],
      [ymAgo(2), null],
    ]);
    const upsert = adminClient.log.find((l) => l.startsWith("games.upsert"))!;
    expect(upsert).toContain(`"platform_game_url":"${LINK}"`);
    expect(upsert).toContain(`"user_id":"${USER.id}"`);
    expect(upsert.match(/"platform_game_url":"/g)).toHaveLength(1); // exactly one row
    const names = adminClient.rpc.mock.calls.map((c) => [c[0], (c[1] as { p_bucket?: string }).p_bucket].filter(Boolean).join(":"));
    expect(names).toEqual(["hit_rate_limit:import_attempt", "acquire_import_lease", "hit_rate_limit:import", "release_import_lease"]);
  });

  it("falls back to the linked account when no username is given", async () => {
    setup([{ id: ACCOUNT_ID, username: "bob" }]);
    const res = await importLink(post({ url: LINK }));
    expect(res.status).toBe(200);
    expect(adminClient.log.find((l) => l.startsWith("games.upsert"))).toContain(`"account_id":"${ACCOUNT_ID}"`);
  });

  it("404 when the game is not in the last 12 months, and the lease is still released", async () => {
    setup();
    const res = await importLink(post({ url: "https://www.chess.com/game/daily/5", username: "bob" }));
    expect(res.status).toBe(404);
    expect(adminClient.rpc).toHaveBeenCalledWith("release_import_lease", { p_slot: 2, p_user_id: USER.id });
  });

  it("releases the lease when Chess.com fails", async () => {
    setup();
    vi.mocked(chesscom.fetchMonth).mockRejectedValueOnce(new chesscom.ChessComError("upstream", "down"));
    const res = await importLink(post({ url: LINK, username: "bob" }));
    expect(res.status).toBe(502);
    expect(adminClient.rpc).toHaveBeenCalledWith("release_import_lease", { p_slot: 2, p_user_id: USER.id });
  });

  it("charges the burst guard before any database read, and 429s without touching the DB (SEC-07)", async () => {
    setup([{ id: ACCOUNT_ID, username: "bob" }]);
    adminClient.rpc.mockImplementation(async (name: string, args: Record<string, unknown>) =>
      name === "hit_rate_limit" && args.p_bucket === "import_attempt" ? { data: false, error: null } : { data: 2, error: null },
    );
    const res = await importLink(post({ url: LINK }));
    expect(res.status).toBe(429);
    expect(adminClient.from).not.toHaveBeenCalled();
    expect(adminClient.rpc).toHaveBeenCalledTimes(1);
  });

  it("500 (not a silent fall-through) when the duplicate check fails", async () => {
    setup();
    adminClient.from.mockImplementation((table: string) =>
      builder(
        (chain) =>
          table === "games" && chain.some((c) => c[0] === "maybeSingle")
            ? { data: null, error: { message: "db down" } }
            : { data: [], error: null },
        adminClient.log,
        table,
      ),
    );
    const res = await importLink(post({ url: LINK, username: "bob" }));
    expect(res.status).toBe(500);
    expect(chesscom.fetchArchiveMonths).not.toHaveBeenCalled();
    expect(adminClient.rpc.mock.calls.map((c) => c[0])).toEqual(["hit_rate_limit"]); // no lease taken
  });

  it("returns the existing game without touching Chess.com when it is already imported", async () => {
    setup();
    stored = { id: "already" };
    const res = await importLink(post({ url: LINK, username: "bob" }));
    expect(await res.json()).toMatchObject({ imported: 0, gameId: "already", duplicate: true });
    expect(chesscom.fetchArchiveMonths).not.toHaveBeenCalled();
  });
});

describe("/api/games/prune", () => {
  /** n oldest games (ids o0..), every third one analyzed; select honours range(). */
  function setup(n: number) {
    const all = Array.from({ length: n }, (_, i) => ({ id: `o${i}`, analysis_status: i % 3 === 0 ? "done" : "pending" }));
    userClient = fakeClient({ user: USER });
    adminClient = fakeClient({
      tables: {
        games: (chain) => {
          const del = chain.some((c) => c[0] === "delete");
          const inArgs = argsOf(chain, "in") as [string, string[]] | undefined;
          if (del && inArgs) return { data: inArgs[1].map((id) => ({ id })), error: null };
          const range = argsOf(chain, "range") as [number, number] | undefined;
          if (range) return { data: all.slice(range[0], range[1] + 1), error: null };
          if (argsOf(chain, "select")?.[1]) return { data: null, error: null, count: 42 }; // remaining count
          return { data: [], error: null };
        },
        game_analysis: { data: [], error: null },
        tactic_events: { data: [], error: null },
        weakness_scores: { data: null, error: null },
      },
    });
    adminClient.rpc.mockResolvedValue({ data: true, error: null });
  }
  const deletes = () => adminClient.log.filter((l) => l.startsWith("games.in("));

  it.each([{ count: 0 }, { count: 1501 }, { count: 2.5 }, { count: "10" }, { count: 5, timeClass: "classical" }, {}])(
    "400 for %j",
    async (body) => {
      setup(5);
      const res = await pruneGames(post(body));
      expect(res.status).toBe(400);
      expect(adminClient.from).not.toHaveBeenCalled();
    },
  );

  it("deletes exactly the oldest N of this user's games and recomputes weaknesses", async () => {
    setup(10);
    const res = await pruneGames(post({ count: 4 }));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ deletedCount: 4, analyzedDeletedCount: 2, remainingGames: 42, insights: "updated" });
    const log = adminClient.log.join("\n");
    expect(log).toContain(`games.eq("user_id","${USER.id}")`);
    expect(log).toContain(`games.order("played_at",{"ascending":true,"nullsFirst":true})`);
    expect(log).toContain(`games.order("id",{"ascending":true})`);
    expect(log).toContain(`games.range(0,3)`);
    expect(deletes()).toEqual([`games.in("id",["o0","o1","o2","o3"])`]);
    // the delete itself is scoped to the user as well
    const delIdx = adminClient.log.indexOf("games.delete()");
    expect(adminClient.log[delIdx + 1]).toBe(`games.eq("user_id","${USER.id}")`);
    expect(log).toContain("weakness_scores.upsert");
  });

  it("filters by time class when asked", async () => {
    setup(3);
    await pruneGames(post({ count: 3, timeClass: "bullet" }));
    expect(adminClient.log).toContain(`games.eq("time_class","bullet")`);
  });

  it("chunks the delete in batches of 200 and pages the select past 1000 rows", async () => {
    setup(1500);
    const res = await pruneGames(post({ count: 1450 }));
    expect((await res.json()).deletedCount).toBe(1450);
    const beforeDelete = adminClient.log.slice(0, adminClient.log.indexOf("games.delete()"));
    expect(beforeDelete.filter((l) => l.startsWith("games.range("))).toEqual(["games.range(0,999)", "games.range(1000,1449)"]);
    const sizes = deletes().map((l) => (JSON.parse(l.slice('games.in("id",'.length, -1)) as string[]).length);
    expect(sizes).toEqual([200, 200, 200, 200, 200, 200, 200, 50]);
  });

  it("does not recompute weaknesses when no analyzed game was removed", async () => {
    setup(10);
    // o1 and o2 are not analyzed: page the selection to start after o0 by asking the fake for them directly.
    const pending = [
      { id: "o1", analysis_status: "pending" },
      { id: "o2", analysis_status: "pending" },
    ];
    adminClient.from.mockImplementation((table: string) =>
      builder(
        (chain) => {
          const inArgs = argsOf(chain, "in") as [string, string[]] | undefined;
          if (chain.some((c) => c[0] === "delete") && inArgs) return { data: inArgs[1].map((id) => ({ id })), error: null };
          if (argsOf(chain, "range")) return { data: pending, error: null };
          return { data: null, error: null, count: 8 };
        },
        adminClient.log,
        table,
      ),
    );
    const res = await pruneGames(post({ count: 2 }));
    expect(await res.json()).toMatchObject({ deletedCount: 2, analyzedDeletedCount: 0, insights: "unchanged", remainingGames: 8 });
    expect(adminClient.log.some((l) => l.startsWith("weakness_scores") || l.startsWith("game_analysis"))).toBe(false);
  });
});

describe("GET /api/games/pending", () => {
  const get = (qs = "") => new Request(`http://localhost/api/games/pending${qs}`);
  function setup(rows: Record<string, unknown>[] = []) {
    userClient = fakeClient({ user: USER, tables: { games: { data: rows, error: null } } });
    adminClient = fakeClient();
    adminClient.rpc.mockResolvedValue({ data: true, error: null }); // rate limiter: allowed
  }

  it("401 when signed out, and nothing is read", async () => {
    userClient = fakeClient({ user: null });
    adminClient = fakeClient();
    const res = await pendingGames(get("?limit=5"));
    expect(res.status).toBe(401);
    expect(userClient.from).not.toHaveBeenCalled();
  });

  it.each([
    ["?limit=5", 5],
    ["?limit=20", 20],
    ["?limit=500", 20],
    ["?limit=0", 1],
    ["?limit=-3", 1],
    ["?limit=7.9", 7],
    ["?limit=abc", 10],
    ["", 10],
  ])("clamps %s to %i", async (qs, expected) => {
    setup();
    const res = await pendingGames(get(qs));
    expect(res.status).toBe(200);
    expect((await res.json()).limit).toBe(expected);
    expect(userClient.log).toContain(`games.limit(${expected})`);
  });

  it("reads only this user's pending games with the RLS client (service role only for the limiter), newest first", async () => {
    setup([
      { id: "g1", pgn: "1. e4 *", user_color: "white", white_username: "me", black_username: "opp1" },
      { id: "g2", pgn: "1. d4 *", user_color: "black", white_username: "opp2", black_username: "me" },
      { id: "g3", pgn: "1. c4 *", user_color: "black", white_username: null, black_username: "me" },
    ]);
    const res = await pendingGames(get("?limit=3"));
    const json = await res.json();
    expect(json.games).toEqual([
      { id: "g1", pgn: "1. e4 *", userColor: "white", opponent: "opp1" },
      { id: "g2", pgn: "1. d4 *", userColor: "black", opponent: "opp2" },
      { id: "g3", pgn: "1. c4 *", userColor: "black", opponent: "Opponent" },
    ]);
    expect(userClient.log).toContain(`games.eq("user_id","${USER.id}")`);
    expect(userClient.log).toContain(`games.eq("analysis_status","pending")`);
    expect(userClient.log).toContain(`games.order("played_at",{"ascending":false})`);
    // SEC-07: the only admin-client call is the per-user rate limiter; no admin table reads.
    expect(adminClient.from).not.toHaveBeenCalled();
    expect(adminClient.rpc).toHaveBeenCalledTimes(1);
    expect(adminClient.rpc).toHaveBeenCalledWith("hit_rate_limit", {
      p_user_id: USER.id,
      p_bucket: "games_pending",
      p_window_seconds: 3600,
      p_max: 300,
    });
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("429 when the per-user limit is reached, before any query runs", async () => {
    setup();
    adminClient.rpc.mockResolvedValue({ data: false, error: null });
    const res = await pendingGames(get("?limit=5"));
    expect(res.status).toBe(429);
    expect((await res.json()).error.code).toBe("rate_limited");
    expect(userClient.from).not.toHaveBeenCalled();
  });

  it("500 when the query fails", async () => {
    userClient = fakeClient({ user: USER, tables: { games: { data: null, error: { message: "boom" } } } });
    adminClient = fakeClient();
    adminClient.rpc.mockResolvedValue({ data: true, error: null });
    expect((await pendingGames(get())).status).toBe(500);
  });
});

describe("POST /api/analysis/cache-lookup rate limit (SEC-07)", () => {
  const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
  it("charges the cache_lookup bucket, then reads the cache with the RLS client", async () => {
    userClient = fakeClient({ user: USER, tables: { position_cache: { data: [], error: null } } });
    adminClient = fakeClient();
    adminClient.rpc.mockResolvedValue({ data: true, error: null });
    const res = await cacheLookup(post({ fens: [START], depth: 12 }));
    expect(res.status).toBe(200);
    expect(adminClient.rpc).toHaveBeenCalledWith("hit_rate_limit", expect.objectContaining({ p_user_id: USER.id, p_bucket: "cache_lookup", p_max: 600 }));
    expect(adminClient.from).not.toHaveBeenCalled();
    expect(userClient.log.some((l) => l.startsWith("position_cache.select"))).toBe(true);
  });

  it("429 when limited, and the cache is never queried", async () => {
    userClient = fakeClient({ user: USER, tables: { position_cache: { data: [], error: null } } });
    adminClient = fakeClient();
    adminClient.rpc.mockResolvedValue({ data: false, error: null });
    const res = await cacheLookup(post({ fens: [START], depth: 12 }));
    expect(res.status).toBe(429);
    expect(userClient.from).not.toHaveBeenCalled();
  });
});
