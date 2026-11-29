"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ENGINE_ID, StockfishEngine, formatScore } from "@/lib/engine/stockfish";
import { type PlyEval, type RunResult, analyseGame, positionsFromPgn } from "@/lib/spike/analyse-game";
import { SAMPLE_GAME_TITLE, SAMPLE_PGN } from "@/lib/spike/sample-game";

const DEPTHS = [12, 14, 16] as const;
const EXIT_BUDGET_MS = 60_000;
const ARCHIVES_URL = "https://api.chess.com/pub/player/hikaru/games/archives";

const fmtMs = (ms: number) => (ms >= 1000 ? `${(ms / 1000).toFixed(2)} s` : `${ms.toFixed(0)} ms`);

interface RunRow extends RunResult {
  id: number;
  engineLoadMs: number | null;
  startedAt: string;
}

export function SpikeClient() {
  const positions = useMemo(() => positionsFromPgn(SAMPLE_PGN), []);
  const engineRef = useRef<StockfishEngine | null>(null);
  const stopRef = useRef(false);

  const [env, setEnv] = useState<{ isolated: boolean; cores: number } | null>(null);
  const [status, setStatus] = useState("idle");
  const [running, setRunning] = useState<number | null>(null);
  const [progress, setProgress] = useState<{ done: number; last: PlyEval | null }>({ done: 0, last: null });
  const [runs, setRuns] = useState<RunRow[]>([]);
  const [selected, setSelected] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setEnv({ isolated: window.crossOriginIsolated, cores: navigator.hardwareConcurrency });
    return () => engineRef.current?.terminate();
  }, []);

  async function run(depth: number) {
    setError(null);
    setRunning(depth);
    stopRef.current = false;
    setProgress({ done: 0, last: null });
    try {
      let engineLoadMs: number | null = null;
      if (!engineRef.current) {
        setStatus("loading engine…");
        const t = performance.now();
        engineRef.current = await StockfishEngine.create();
        engineLoadMs = performance.now() - t;
      }
      setStatus(`analysing at depth ${depth}…`);
      const result = await analyseGame(engineRef.current, positions, depth, {
        onProgress: (done, last) => setProgress({ done, last }),
        shouldStop: () => stopRef.current,
      });
      const row: RunRow = { ...result, id: Date.now(), engineLoadMs, startedAt: new Date().toLocaleTimeString() };
      setRuns((r) => [row, ...r]);
      setSelected(row.id);
      setStatus(result.aborted ? "stopped" : "done");
    } catch (e) {
      engineRef.current?.terminate();
      engineRef.current = null;
      setError(e instanceof Error ? e.message : String(e));
      setStatus("error");
    } finally {
      setRunning(null);
    }
  }

  const selectedRun = runs.find((r) => r.id === selected) ?? null;

  return (
    <div className="space-y-8">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold">Day-1 spike: Stockfish timing + Chess.com API</h1>
        <p className="text-sm text-neutral-400">
          Game: {SAMPLE_GAME_TITLE} · {positions.length - 1} plies, {positions.length} positions analysed · engine{" "}
          <code>{ENGINE_ID}</code> in a Web Worker
        </p>
        {env && (
          <p className="text-sm text-neutral-400">
            crossOriginIsolated: <b className={env.isolated ? "text-amber-400" : "text-emerald-400"}>{String(env.isolated)}</b>{" "}
            (should be false: no COOP/COEP) · logical cores: {env.cores}
          </p>
        )}
      </header>

      <section className="space-y-3 rounded-lg border border-neutral-800 p-5">
        <h2 className="font-semibold">Full-game analysis timing (exit check: under 60 s)</h2>
        <div className="flex items-center gap-3">
          {DEPTHS.map((d) => (
            <button
              key={d}
              type="button"
              disabled={running !== null}
              onClick={() => void run(d)}
              className="rounded bg-sky-600 px-4 py-2 font-medium hover:bg-sky-500 disabled:opacity-40"
            >
              Analyse at depth {d}
            </button>
          ))}
          <button
            type="button"
            disabled={running === null}
            onClick={() => (stopRef.current = true)}
            className="rounded border border-neutral-600 px-4 py-2 disabled:opacity-40"
          >
            Stop
          </button>
          <span className="text-sm text-neutral-400">{status}</span>
        </div>

        {running !== null && (
          <div className="space-y-1">
            <div className="h-2 w-full overflow-hidden rounded bg-neutral-800">
              <div
                className="h-full bg-sky-500 transition-all"
                style={{ width: `${(progress.done / positions.length) * 100}%` }}
              />
            </div>
            <p className="text-xs text-neutral-400">
              {progress.done}/{positions.length}
              {progress.last && ` · last: ply ${progress.last.ply} ${formatScore(progress.last.eval)} in ${fmtMs(progress.last.ms)}`}
            </p>
          </div>
        )}
        {error && <p className="text-sm text-red-400">Error: {error}</p>}

        {runs.length > 0 && (
          <table className="w-full text-left text-sm">
            <thead className="text-neutral-400">
              <tr>
                <th className="py-1">Time</th>
                <th>Depth</th>
                <th>Positions</th>
                <th>Total</th>
                <th>Avg / ply</th>
                <th>Max / ply</th>
                <th>Final eval</th>
                <th>Engine load</th>
                <th>&lt; 60 s?</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {runs.map((r) => {
                const final = r.evals.at(-1);
                const pass = !r.aborted && r.totalMs < EXIT_BUDGET_MS;
                return (
                  <tr key={r.id} className={`border-t border-neutral-800 ${r.id === selected ? "bg-neutral-900" : ""}`}>
                    <td className="py-1">{r.startedAt}</td>
                    <td>{r.depth}</td>
                    <td>
                      {r.positions}
                      {r.aborted && " (stopped)"}
                    </td>
                    <td className="font-mono">{fmtMs(r.totalMs)}</td>
                    <td className="font-mono">{fmtMs(r.avgMsPerPly)}</td>
                    <td className="font-mono">{fmtMs(r.maxMsPerPly)}</td>
                    <td className="font-mono">{final ? formatScore(final.eval) : "—"}</td>
                    <td className="font-mono">{r.engineLoadMs === null ? "warm" : fmtMs(r.engineLoadMs)}</td>
                    <td className={pass ? "text-emerald-400" : "text-red-400"}>{r.aborted ? "n/a" : pass ? "PASS" : "FAIL"}</td>
                    <td>
                      <button type="button" className="text-sky-400 underline" onClick={() => setSelected(r.id)}>
                        evals
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}

        {selectedRun && <EvalGrid run={selectedRun} />}
      </section>

      <ChessComCorsCheck />
    </div>
  );
}

function EvalGrid({ run }: { run: RunRow }) {
  return (
    <div className="space-y-2">
      <h3 className="text-sm font-semibold">
        Evals at depth {run.depth} (White&apos;s point of view, after each ply)
      </h3>
      <div className="grid grid-cols-4 gap-x-6 gap-y-0.5 font-mono text-xs">
        {run.evals.map((e) => (
          <div key={e.ply} className="flex justify-between border-b border-neutral-900">
            <span className="text-neutral-400">
              {e.ply === 0 ? "start" : `${Math.ceil(e.ply / 2)}${e.ply % 2 ? "." : "…"} ${e.san}`}
            </span>
            <span>
              {formatScore(e.eval)} <span className="text-neutral-500">{fmtMs(e.ms)}</span>
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

type CorsResult =
  | { kind: "ok"; status: number; archives: number; latest: string | null; etagReadable: string | null; ms: number }
  | { kind: "http"; status: number; ms: number }
  | { kind: "blocked"; message: string; ms: number };

function ChessComCorsCheck() {
  const [result, setResult] = useState<CorsResult | null>(null);
  const [busy, setBusy] = useState(false);

  async function check() {
    setBusy(true);
    const t = performance.now();
    try {
      // A plain GET with no custom headers, so no preflight. Browsers forbid setting User-Agent anyway.
      const res = await fetch(ARCHIVES_URL, { cache: "no-store" });
      const ms = performance.now() - t;
      if (!res.ok) {
        setResult({ kind: "http", status: res.status, ms });
        return;
      }
      const body = (await res.json()) as { archives?: unknown };
      const archives = Array.isArray(body.archives) ? body.archives.filter((a): a is string => typeof a === "string") : [];
      setResult({
        kind: "ok",
        status: res.status,
        archives: archives.length,
        latest: archives.at(-1) ?? null,
        etagReadable: res.headers.get("etag"),
        ms,
      });
    } catch (e) {
      setResult({ kind: "blocked", message: e instanceof Error ? e.message : String(e), ms: performance.now() - t });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-3 rounded-lg border border-neutral-800 p-5">
      <h2 className="font-semibold">Chess.com PubAPI: browser CORS check</h2>
      <p className="text-sm text-neutral-400">
        <code>GET {ARCHIVES_URL}</code> straight from the browser.
      </p>
      <button
        type="button"
        disabled={busy}
        onClick={() => void check()}
        className="rounded bg-emerald-700 px-4 py-2 font-medium hover:bg-emerald-600 disabled:opacity-40"
      >
        {busy ? "Fetching…" : "Test browser fetch"}
      </button>
      {result?.kind === "ok" && (
        <div className="space-y-1 text-sm">
          <p className="text-emerald-400">
            CORS allowed: HTTP {result.status} in {fmtMs(result.ms)}, {result.archives} monthly archives.
          </p>
          <p className="text-neutral-400">Latest: {result.latest ?? "—"}</p>
          <p className="text-neutral-400">
            ETag readable from JS: {result.etagReadable ? <code>{result.etagReadable}</code> : "no (not exposed by CORS)"}
          </p>
        </div>
      )}
      {result?.kind === "http" && (
        <p className="text-sm text-amber-400">
          Request reached the server but got HTTP {result.status} ({fmtMs(result.ms)}).
        </p>
      )}
      {result?.kind === "blocked" && (
        <p className="text-sm text-red-400">
          Blocked: {result.message}. This is most likely CORS; check the DevTools console to confirm.
        </p>
      )}
    </section>
  );
}
