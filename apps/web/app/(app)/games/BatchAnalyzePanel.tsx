"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { type AnalysisDepth, DEPTH_PRESETS } from "@/lib/analysis/config";
import { replayPgn } from "@/lib/analysis/positions";
import { AnalysisCancelled, runAnalysis, saveAnalysis } from "@/lib/analysis/run";
import { StockfishEngine } from "@/lib/engine/stockfish";

interface PendingGame {
  id: string;
  opponent: string;
  pgn: string;
  userColor: "white" | "black";
}

type Phase = "idle" | "fetching" | "loading" | "running" | "done";

const BATCH_SIZES = [5, 10, 20] as const;
/** How long after Start the Cancel button ignores clicks. */
const CANCEL_ARM_MS = 750;

/**
 * Analyzes the user's next N pending games one after another in this tab, with one Stockfish
 * worker reused for the whole queue (same cache-lookup + save flow as the single-game panel).
 * A failing game is counted and skipped; the worker is always terminated at the end.
 */
export function BatchAnalyzePanel({ pendingCount }: { pendingCount: number }) {
  const router = useRouter();
  const [size, setSize] = useState<(typeof BATCH_SIZES)[number]>(5);
  const [depth, setDepth] = useState<AnalysisDepth>(DEPTH_PRESETS[0]!.depth);
  const [phase, setPhase] = useState<Phase>("idle");
  const [current, setCurrent] = useState<{ index: number; total: number; opponent: string; pct: number } | null>(null);
  const [summary, setSummary] = useState<{ analyzed: number; failed: number; cancelled: boolean; errors: string[] } | null>(
    null,
  );
  const engineRef = useRef<StockfishEngine | null>(null);
  const busyRef = useRef(false);
  /** Cancel only becomes clickable a moment after Start (see cancel()). */
  const [cancelArmed, setCancelArmed] = useState(false);
  const armTimer = useRef<number | null>(null);
  const running = phase === "fetching" || phase === "loading" || phase === "running";
  const cancelledRef = useRef(false);

  const stopEngine = () => {
    engineRef.current?.terminate();
    engineRef.current = null;
  };

  // Navigating away cancels the queue and kills the worker.
  useEffect(
    () => () => {
      cancelledRef.current = true;
      if (armTimer.current !== null) window.clearTimeout(armTimer.current);
      stopEngine();
    },
    [],
  );

  async function engine(): Promise<StockfishEngine | null> {
    if (engineRef.current && !engineRef.current.isTerminated) return engineRef.current;
    const e = await StockfishEngine.create();
    if (cancelledRef.current) {
      e.terminate(); // cancelled during the cold start: don't leak the new worker
      return null;
    }
    engineRef.current = e;
    return e;
  }

  async function start() {
    // A double click must not start a second queue (the ref also covers clicks before a re-render).
    if (running || busyRef.current) return;
    busyRef.current = true;
    cancelledRef.current = false;
    setCancelArmed(false);
    if (armTimer.current !== null) window.clearTimeout(armTimer.current);
    armTimer.current = window.setTimeout(() => setCancelArmed(true), CANCEL_ARM_MS);
    setSummary(null);
    setPhase("fetching");
    let analyzed = 0;
    let failed = 0;
    const errors: string[] = [];
    try {
      const res = await fetch(`/api/games/pending?limit=${size}`, { cache: "no-store" });
      const json = (await res.json().catch(() => ({}))) as { games?: PendingGame[]; error?: { message?: string } };
      if (!res.ok || !json.games) throw new Error(json.error?.message ?? `Could not load pending games (${res.status}).`);
      const queue = json.games;
      if (queue.length === 0) {
        setSummary({ analyzed: 0, failed: 0, cancelled: false, errors: ["No pending games."] });
        return;
      }

      setPhase("loading");
      for (let i = 0; i < queue.length; i++) {
        if (cancelledRef.current) break;
        const g = queue[i]!;
        setCurrent({ index: i + 1, total: queue.length, opponent: g.opponent, pct: 0 });
        try {
          const positions = replayPgn(g.pgn).positions;
          if (positions.length < 2) throw new Error("no moves to analyze");
          const e = await engine();
          if (!e) break; // cancelled while the engine was starting
          setPhase("running");
          const sub = await runAnalysis({
            positions,
            depth,
            engine: e,
            isCancelled: () => cancelledRef.current,
            onProgress: (p) =>
              setCurrent({ index: i + 1, total: queue.length, opponent: g.opponent, pct: p.total ? Math.round((p.done / p.total) * 100) : 0 }),
          });
          await saveAnalysis(g.id, sub);
          analyzed++;
        } catch (err) {
          if (err instanceof AnalysisCancelled || cancelledRef.current) break;
          failed++;
          errors.push(`vs ${g.opponent}: ${err instanceof Error ? err.message : "failed"}`);
          console.warn("[batch-analyze]", g.id, err);
          // A worker error or timeout can leave the engine unusable: start a fresh one for the next game.
          stopEngine();
        }
      }
      setSummary({ analyzed, failed, cancelled: cancelledRef.current, errors });
    } catch (err) {
      setSummary({ analyzed, failed, cancelled: false, errors: [err instanceof Error ? err.message : "Batch failed."] });
    } finally {
      busyRef.current = false;
      if (armTimer.current !== null) {
        window.clearTimeout(armTimer.current);
        armTimer.current = null;
      }
      stopEngine();
      setCurrent(null);
      setPhase("done");
      // Not after a cancel/unmount: the component may be gone, and the user asked to stop.
      if (analyzed > 0 && !cancelledRef.current) router.refresh();
    }
  }

  function cancel() {
    // Cancel replaces Start in the same spot: the second click of a double click on Start must not
    // cancel the queue it just started.
    if (!cancelArmed) return;
    cancelledRef.current = true;
    engineRef.current?.cancel();
  }

  const sel = "rounded-control border border-border-control bg-surface px-2 py-1.5 text-body-sm disabled:opacity-50";

  return (
    <section className="space-y-3 rounded-container border border-border p-4" data-testid="batch-panel">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="mr-2 font-semibold">Batch analyze</h2>
        <span className="text-caption text-fg-tertiary" data-testid="pending-count">
          {pendingCount} pending
        </span>
        <select
          value={size}
          onChange={(e) => setSize(Number(e.target.value) as (typeof BATCH_SIZES)[number])}
          disabled={running}
          aria-label="Games to analyze"
          className={`${sel} ml-auto`}
        >
          {BATCH_SIZES.map((n) => (
            <option key={n} value={n}>
              {n === 20 ? "All pending (up to 20)" : `Next ${n} games`}
            </option>
          ))}
        </select>
        <select
          value={depth}
          onChange={(e) => setDepth(Number(e.target.value) as AnalysisDepth)}
          disabled={running}
          aria-label="Batch engine depth"
          className={sel}
        >
          {DEPTH_PRESETS.map((p) => (
            <option key={p.depth} value={p.depth}>
              {p.label}
            </option>
          ))}
        </select>
        {running ? (
          <button
            type="button"
            onClick={cancel}
            disabled={!cancelArmed}
            className="rounded-control border border-border-control px-4 py-1.5 text-body-sm hover:bg-surface-hover disabled:opacity-50"
          >
            Cancel
          </button>
        ) : (
          <button
            type="button"
            onClick={start}
            disabled={pendingCount === 0}
            className="inline-flex h-8 items-center rounded-control border border-border-control px-3 text-label text-fg hover:bg-surface-hover disabled:text-fg-disabled disabled:hover:bg-transparent"
          >
            Start
          </button>
        )}
      </div>

      {running && (
        <div className="space-y-1">
          <div className="h-2 overflow-hidden rounded-control bg-surface-hover">
            <div
              className="h-full bg-fg-secondary"
              style={{ width: `${current ? Math.round(((current.index - 1 + current.pct / 100) / current.total) * 100) : 0}%` }}
            />
          </div>
          <p className="text-caption text-fg-secondary" data-testid="batch-progress">
            {phase === "fetching"
              ? "Finding pending games…"
              : current
                ? `Analyzing ${current.index} / ${current.total} (vs ${current.opponent}) · ${phase === "loading" ? "loading Stockfish…" : `${current.pct}%`}`
                : "Starting…"}
          </p>
        </div>
      )}

      {summary && !running && (
        <div className="space-y-1 text-body-sm" data-testid="batch-summary">
          <p className={summary.failed > 0 ? "text-status-warning" : "text-status-success"}>
            {summary.cancelled ? "Cancelled. " : ""}Analyzed {summary.analyzed}
            {summary.failed > 0 ? `, failed ${summary.failed}` : ""}.
          </p>
          {summary.errors.slice(0, 3).map((e, i) => (
            <p key={i} className="text-caption text-fg-tertiary">
              {e}
            </p>
          ))}
        </div>
      )}
      <p className="text-caption text-fg-tertiary">Runs in this tab with your browser&apos;s Stockfish; keep the tab open.</p>
    </section>
  );
}
