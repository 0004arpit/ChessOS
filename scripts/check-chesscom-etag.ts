/**
 * Day-1 spike: does the Chess.com PubAPI honour conditional requests?
 *
 * 1. Lists a player's monthly archives and picks the newest *closed* month
 *    (or the one given on the command line).
 * 2. GETs it with a custom User-Agent and records the ETag.
 * 3. Re-requests with If-None-Match and reports whether the server returns 304.
 *
 * Usage:
 *   pnpm check:chesscom-etag [username] [YYYY/MM]
 *   CHESSCOM_CONTACT="you@example.com" pnpm check:chesscom-etag hikaru 2026/10
 *
 * Requests are strictly serial, as the PubAPI asks.
 */

const API = "https://api.chess.com/pub";
const contact = process.env.CHESSCOM_CONTACT ?? "contact not set";
const USER_AGENT = `ChessOS-dev/0.1 (day-1 ETag spike; ${contact})`;

const username = (process.argv[2] ?? "hikaru").toLowerCase();
const monthArg = process.argv[3];

async function get(url: string, headers: Record<string, string> = {}) {
  const t = performance.now();
  const res = await fetch(url, { headers: { "User-Agent": USER_AGENT, Accept: "application/json", ...headers } });
  const ms = performance.now() - t;
  // Drain the body so the connection is released; keep the size for the report.
  const body = res.status === 304 ? "" : await res.text();
  return { res, ms, body };
}

function currentYearMonthUtc(): string {
  const now = new Date();
  return `${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
}

async function pickArchiveUrl(): Promise<string> {
  if (monthArg) {
    if (!/^\d{4}\/\d{2}$/.test(monthArg)) throw new Error(`Month must look like YYYY/MM, got "${monthArg}"`);
    return `${API}/player/${encodeURIComponent(username)}/games/${monthArg}`;
  }
  const { res, body } = await get(`${API}/player/${encodeURIComponent(username)}/games/archives`);
  if (!res.ok) throw new Error(`archives list: HTTP ${res.status}`);
  const archives = (JSON.parse(body) as { archives?: string[] }).archives ?? [];
  const current = currentYearMonthUtc();
  const closed = archives.filter((u) => !u.endsWith(current));
  const pick = closed.at(-1);
  if (!pick) throw new Error(`no closed monthly archive for ${username}`);
  return pick;
}

async function main() {
  console.log(`User-Agent: ${USER_AGENT}`);
  const url = await pickArchiveUrl();
  console.log(`Archive:    ${url}\n`);

  const first = await get(url);
  const etag = first.res.headers.get("etag");
  const lastModified = first.res.headers.get("last-modified");
  let games: number | string = "?";
  try {
    games = ((JSON.parse(first.body) as { games?: unknown[] }).games ?? []).length;
  } catch {
    /* non-JSON body */
  }
  console.log(`#1 GET                -> HTTP ${first.res.status} in ${first.ms.toFixed(0)} ms, ${first.body.length} bytes, ${games} games`);
  console.log(`   ETag:          ${etag ?? "(none)"}`);
  console.log(`   Last-Modified: ${lastModified ?? "(none)"}`);
  console.log(`   Cache-Control: ${first.res.headers.get("cache-control") ?? "(none)"}`);
  if (!first.res.ok) throw new Error(`first request failed with HTTP ${first.res.status}`);
  if (!etag) {
    console.log("\nRESULT: no ETag header returned, so conditional requests cannot be tested.");
    process.exitCode = 1;
    return;
  }

  const second = await get(url, { "If-None-Match": etag });
  console.log(`#2 GET If-None-Match  -> HTTP ${second.res.status} in ${second.ms.toFixed(0)} ms, ${second.body.length} bytes`);

  if (second.res.status === 304) {
    console.log("\nRESULT: 304 Not Modified. ETag conditional requests WORK.");
  } else {
    console.log(`\nRESULT: got HTTP ${second.res.status}, not 304. Conditional requests NOT honoured for this URL.`);
    process.exitCode = 1;
  }
}

main().catch((err: unknown) => {
  console.error("check-chesscom-etag failed:", err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
