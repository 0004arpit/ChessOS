#!/usr/bin/env node
/**
 * LOCAL performance baseline: server timing, Supabase round trips and first-load JS per route.
 *
 * 1. Seed the heavy account:      pnpm --filter @chessos/web perf:seed
 * 2. Build against the counting proxy and start it:
 *      NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54399 pnpm --filter @chessos/web build
 *      NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54399 pnpm --filter @chessos/web exec next start -p 3100
 * 3. Measure:                     pnpm --filter @chessos/web perf:measure
 *
 * This script runs a small HTTP proxy on PERF_PROXY_PORT (54399) in front of the real local
 * Supabase (NEXT_PUBLIC_SUPABASE_URL from .env.local). Every server-side Supabase call the app
 * makes passes through it, so the script can count calls and "waves" (calls that had to wait for
 * an earlier one to finish) per page. Results print as Markdown and are saved to perf-results/.
 *
 * Options (env): PERF_BASE (http://127.0.0.1:3100), PERF_RUNS (7), PERF_PROXY_PORT (54399).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import http from "node:http";
import { performance } from "node:perf_hooks";
import { gzipSync } from "node:zlib";
import { createServerClient } from "@supabase/ssr";
import { PERF_EMAIL, PERF_PASSWORD } from "./perf-seed-account.mjs";

const BASE = process.env.PERF_BASE ?? "http://127.0.0.1:3100";
const RUNS = Number(process.env.PERF_RUNS ?? 7);
const PROXY_PORT = Number(process.env.PERF_PROXY_PORT ?? 54399);
const upstream = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
if (!upstream || !anonKey) fail("NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY missing (apps/web/.env.local).");
const upHost = new URL(upstream).hostname;
if (upHost !== "127.0.0.1" && upHost !== "localhost") fail(`Refusing to measure against a non-local Supabase (${upHost}).`);

// ---- counting proxy ------------------------------------------------------------------------
/** @type {{path: string, start: number, end: number}[]} */
let calls = [];
const up = new URL(upstream);
const proxy = http.createServer((req, res) => {
  const rec = { path: `${req.method} ${(req.url ?? "").split("?")[0]}`, start: performance.now(), end: 0 };
  calls.push(rec);
  const fwd = http.request(
    { host: up.hostname, port: up.port, path: req.url, method: req.method, headers: { ...req.headers, host: up.host } },
    (r) => {
      res.writeHead(r.statusCode ?? 502, r.headers);
      r.pipe(res);
      r.on("end", () => (rec.end = performance.now()));
    },
  );
  fwd.on("error", (e) => {
    rec.end = performance.now();
    res.writeHead(502).end(String(e));
  });
  req.pipe(fwd);
});
await new Promise((ok) => proxy.listen(PROXY_PORT, "127.0.0.1", ok));

/** Number of sequential waves: a call starts a new wave if it began after every earlier call ended. */
function waves(list) {
  const sorted = [...list].sort((a, b) => a.start - b.start);
  let n = 0;
  let frontier = -Infinity;
  let waveEnd = -Infinity;
  for (const c of sorted) {
    if (c.start >= waveEnd) {
      n++;
      frontier = c.end;
    } else frontier = Math.max(frontier, c.end);
    waveEnd = frontier;
  }
  return n;
}

// ---- sign in as the perf account (session cookies in the @supabase/ssr format) --------------
const jar = new Map();
const supa = createServerClient(upstream, anonKey, {
  cookies: {
    getAll: () => [...jar].map(([name, value]) => ({ name, value })),
    setAll: (list) => list.forEach(({ name, value }) => (value ? jar.set(name, value) : jar.delete(name))),
  },
});
const { error: signInErr } = await supa.auth.signInWithPassword({ email: PERF_EMAIL, password: PERF_PASSWORD });
if (signInErr) fail(`sign-in failed (did you run perf:seed?): ${signInErr.message}`);
const cookie = [...jar].map(([n, v]) => `${n}=${v}`).join("; ");
const { data: g } = await supa.from("games").select("id").eq("analysis_status", "done").order("played_at", { ascending: false }).limit(1).single();
if (!g) fail("perf account has no analyzed game; run perf:seed.");

const ROUTES = [
  { path: "/", auth: false },
  { path: "/login", auth: false },
  { path: "/dashboard", auth: true },
  { path: "/games", auth: true },
  { path: `/games/${g.id}`, label: "/games/[id]", auth: true },
  { path: "/insights", auth: true },
  { path: "/puzzles", auth: true },
  { path: "/puzzles?status=all", auth: true },
];

// ---- measure ----------------------------------------------------------------------------------
const chunkCache = new Map();
async function firstLoadJs(html) {
  const srcs = [...new Set([...html.matchAll(/src="(\/_next\/static\/[^"]+\.js)"/g)].map((m) => m[1]))];
  let raw = 0;
  let gz = 0;
  for (const s of srcs) {
    if (!chunkCache.has(s)) {
      const buf = Buffer.from(await (await fetch(BASE + s)).arrayBuffer());
      chunkCache.set(s, { raw: buf.length, gz: gzipSync(buf).length });
    }
    raw += chunkCache.get(s).raw;
    gz += chunkCache.get(s).gz;
  }
  return { files: srcs.length, rawKB: raw / 1024, gzKB: gz / 1024 };
}

const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
};

const results = [];
for (const r of ROUTES) {
  const headers = r.auth ? { cookie } : {};
  await fetch(BASE + r.path, { headers, redirect: "manual" }).then((x) => x.text()); // warm-up (compiles, caches)
  const ttfb = [];
  const total = [];
  const callCounts = [];
  const waveCounts = [];
  let status = 0;
  let html = "";
  for (let i = 0; i < RUNS; i++) {
    calls = [];
    const t0 = performance.now();
    const res = await fetch(BASE + r.path, { headers, redirect: "manual" });
    ttfb.push(performance.now() - t0);
    html = await res.text();
    total.push(performance.now() - t0);
    status = res.status;
    await new Promise((ok) => setTimeout(ok, 30)); // let late proxy callbacks land
    callCounts.push(calls.length);
    waveCounts.push(waves(calls));
  }
  const js = status === 200 ? await firstLoadJs(html) : null;
  results.push({
    route: r.label ?? r.path,
    status,
    ttfbMs: median(ttfb),
    totalMs: median(total),
    htmlKB: Buffer.byteLength(html) / 1024,
    supabaseCalls: median(callCounts),
    supabaseWaves: median(waveCounts),
    js,
  });
}
proxy.close();

const f = (n, d = 0) => n.toFixed(d);
console.log(`\nPerf baseline · ${new Date().toISOString()} · ${BASE} · median of ${RUNS} runs · account ${PERF_EMAIL}\n`);
console.log("| Route | Status | TTFB ms | Total ms | HTML KB | Supabase calls | Serial waves | JS files | JS KB (gzip) |");
console.log("|---|---|---|---|---|---|---|---|---|");
for (const x of results)
  console.log(
    `| ${x.route} | ${x.status} | ${f(x.ttfbMs)} | ${f(x.totalMs)} | ${f(x.htmlKB, 1)} | ${x.supabaseCalls} | ${x.supabaseWaves} | ${x.js?.files ?? "—"} | ${x.js ? f(x.js.gzKB, 1) : "—"} |`,
  );
mkdirSync("perf-results", { recursive: true });
const file = `perf-results/${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
writeFileSync(file, JSON.stringify({ base: BASE, runs: RUNS, results }, null, 2));
console.log(`\nSaved ${file}`);

function fail(msg) {
  console.error(`perf-measure: ${msg}`);
  process.exit(1);
}
