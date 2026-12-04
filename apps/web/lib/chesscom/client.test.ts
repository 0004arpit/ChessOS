import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ChessComError, fetchArchiveMonths, fetchMonth, fetchPlayer } from "./client";

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const json = (body: unknown, init: ResponseInit = {}) =>
  new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" }, ...init });

async function caught(p: Promise<unknown>): Promise<ChessComError> {
  try {
    await p;
  } catch (e) {
    if (e instanceof ChessComError) return e;
    throw e;
  }
  throw new Error("expected a ChessComError");
}

describe("chess.com client", () => {
  it("sends the Chessus User-Agent and returns games + ETag on 200", async () => {
    fetchMock.mockResolvedValueOnce(json({ games: [{ url: "x" }] }, { headers: { etag: 'W/"abc"' } }));
    const r = await fetchMonth("bob", "2026-10", null);
    expect(r).toEqual({ notModified: false, games: [{ url: "x" }], etag: 'W/"abc"' });
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("https://api.chess.com/pub/player/bob/games/2026/10");
    const headers = init?.headers as Record<string, string>;
    expect(headers["User-Agent"]).toMatch(/^Chessus\/1\.0 \(https:\/\/chessus\.vercel\.app/);
    expect(headers["If-None-Match"]).toBeUndefined();
  });

  it("sends If-None-Match and reports 304 as notModified", async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 304 }));
    const r = await fetchMonth("bob", "2026-10", 'W/"abc"');
    expect(r).toEqual({ notModified: true });
    expect((fetchMock.mock.calls[0]![1]?.headers as Record<string, string>)["If-None-Match"]).toBe('W/"abc"');
  });

  it("maps 404 to not_found", async () => {
    fetchMock.mockResolvedValueOnce(new Response("{}", { status: 404 }));
    expect((await caught(fetchPlayer("ghost"))).kind).toBe("not_found");
  });

  it("throws rate_limited with retryAfter when Chess.com asks for a long wait", async () => {
    fetchMock.mockResolvedValueOnce(new Response("", { status: 429, headers: { "retry-after": "30" } }));
    const err = await caught(fetchPlayer("bob"));
    expect(err.kind).toBe("rate_limited");
    expect(err.retryAfter).toBe(30);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("retries a short 429 once, then succeeds", async () => {
    vi.useFakeTimers();
    fetchMock
      .mockResolvedValueOnce(new Response("", { status: 429, headers: { "retry-after": "2" } }))
      .mockResolvedValueOnce(json({ archives: ["https://api.chess.com/pub/player/bob/games/2026/10"] }));
    const p = fetchArchiveMonths("bob");
    await vi.advanceTimersByTimeAsync(3000);
    expect(await p).toEqual(["2026-10"]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("gives up after the second 429", async () => {
    vi.useFakeTimers();
    fetchMock.mockResolvedValue(new Response("", { status: 429, headers: { "retry-after": "1" } }));
    const p = caught(fetchPlayer("bob"));
    await vi.advanceTimersByTimeAsync(2000);
    expect((await p).kind).toBe("rate_limited");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("maps a non-JSON 200 to an upstream error", async () => {
    fetchMock.mockResolvedValueOnce(new Response("<html>maintenance</html>", { status: 200 }));
    const err = await caught(fetchMonth("bob", "2026-10", null));
    expect(err.kind).toBe("upstream");
  });

  it("maps an unexpected JSON shape and 5xx to upstream, and network failure to upstream", async () => {
    fetchMock.mockResolvedValueOnce(json({ nope: 1 }));
    expect((await caught(fetchMonth("bob", "2026-10", null))).kind).toBe("upstream");
    fetchMock.mockResolvedValueOnce(new Response("", { status: 503 }));
    expect((await caught(fetchPlayer("bob"))).kind).toBe("upstream");
    fetchMock.mockRejectedValueOnce(new TypeError("fetch failed"));
    expect((await caught(fetchPlayer("bob"))).kind).toBe("upstream");
  });

  it("maps an abort/timeout to timeout", async () => {
    fetchMock.mockRejectedValueOnce(Object.assign(new Error("t"), { name: "TimeoutError" }));
    expect((await caught(fetchPlayer("bob"))).kind).toBe("timeout");
  });
});
