"use client";

import { useEffect, useRef, useState } from "react";
import { DEPTH_PRESETS, type AnalysisDepth } from "@/lib/analysis/config";
import type { GamePosition } from "@/lib/analysis/positions";
import { AnalysisCancelled, type RunProgress, runAnalysis } from "@/lib/analysis/run";
import type { AnalysisView } from "@/lib/analysis/view";
import { StockfishEngine } from "@/lib/engine/stockfish";

type Phase = "idle" | "loading" | "running" | "saving" | "error";

export function AnalyzePanel({
  gameId,
  positions,
  analyzedDepth,
  onAnalyzed,
}: {
  gameId: string;
  positions: GamePosition[];
  analyzedDepth: number | null;
  onAnalyzed: (a: AnalysisView) => void;
}) {
  const [depth, setDepth] = useState<AnalysisDepth>(DEPTH_PRESETS[0]!.depth);
  const [phase, setPhase] = useState<Phase>("idle");
  const [progress, setProgress] = useState<RunProgress | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const engineRef = useRef<StockfishEngine | null>(null);
  const cancelledRef = useRef(false);

  // One worker per viewer; killed on unmount so no zombie workers survive navigation.
  useEffect(() => {
    return () => {
      cancelledRef.current = true;
      engineRef.current?.terminate();
      engineRef.current = null;
    };
  }, []);

  async function analyze() {
    cancelledRef.current = false;
    setMessage(null);
    setProgress({ done: 0, total: positions.length, cacheHits: 0, engineRuns: 0 });
    try {
      if (!engineRef.current || engineRef.current.isTerminated) {
        setPhase("loading");
        const engine = await StockfishEngine.create();
        // Unmounted (or cancelled) during the cold start: don't leak the new worker.
        if (cancelledRef.current) {
          engine.terminate();
          setPhase("idle");
          return;
        }
        engineRef.current = engine;
      }
      setPhase("running");
      const t0 = performance.now();
      const sub = await runAnalysis({
        positions,
        depth,
        engine: engineRef.current,
        isCancelled: () => cancelledRef.current,
        onProgress: setProgress,
      });
      setPhase("saving");
      const res = await fetch("/api/analysis/save", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ gameId, ...sub }),
      });
      const json = (await res.json().catch(() => ({}))) as { analysis?: AnalysisView; error?: { message?: string } };
      if (!res.ok || !json.analysis) throw new Error(json.error?.message ?? `Save failed (${res.status})`);
      onAnalyzed(json.analysis);
      setPhase("idle");
      setMessage(`Analyzed in ${((performance.now() - t0) / 1000).toFixed(1)} s.`);
    } catch (err) {
      if (err instanceof AnalysisCancelled || cancelledRef.current) {
        setPhase("idle");
        setMessage("Cancelled.");
      } else {
        // A worker error or timeout leaves the engine unusable: drop it so the next try respawns.
        engineRef.current?.terminate();
        engineRef.current = null;
        setPhase("error");
        setMessage(err instanceof Error ? err.message : "Analysis failed.");
      }
    }
  }

  function cancel() {
    cancelledRef.current = true;
    engineRef.current?.cancel();
  }

  const running = phase === "loading" || phase === "running" || phase === "saving";
  const pct = progress && progress.total ? Math.round((progress.done / progress.total) * 100) : 0;
  const plies = Math.max(0, positions.length - 1);

  return (
    <div className="space-y-3 rounded-lg border border-neutral-800 p-4" data-testid="analyze-panel">
      <div className="flex items-center gap-2">
        <select
          value={depth}
          onChange={(e) => setDepth(Number(e.target.value) as AnalysisDepth)}
          disabled={running}
          aria-label="Engine depth"
          className="rounded border border-neutral-700 bg-neutral-900 px-2 py-1.5 text-sm"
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
            disabled={phase === "saving"}
            className="rounded border border-neutral-600 px-4 py-1.5 text-sm hover:bg-neutral-800 disabled:opacity-50"
          >
            Cancel
          </button>
        ) : (
          <button
            type="button"
            onClick={analyze}
            disabled={plies === 0}
            className="rounded bg-emerald-600 px-4 py-1.5 text-sm font-medium hover:bg-emerald-500 disabled:opacity-50"
          >
            {analyzedDepth ? "Re-analyze" : "Analyze game"}
          </button>
        )}
        {analyzedDepth && !running && <span className="text-xs text-neutral-500">Analyzed at depth {analyzedDepth}</span>}
      </div>

      {running && progress && (
        <div className="space-y-1">
          <div className="h-2 overflow-hidden rounded bg-neutral-800">
            <div className="h-full bg-emerald-500 transition-[width]" style={{ width: `${pct}%` }} />
          </div>
          <p className="text-xs text-neutral-400" data-testid="analysis-progress">
            {phase === "loading"
              ? "Loading Stockfish…"
              : phase === "saving"
                ? "Saving…"
                : `Ply ${Math.max(0, progress.done - 1)} / ${plies}`}
            {progress.cacheHits > 0 && ` · ${progress.cacheHits} from cache`}
          </p>
        </div>
      )}
      {message && (
        <p className={`text-xs ${phase === "error" ? "text-red-400" : "text-neutral-400"}`} data-testid="analysis-message">
          {message}
        </p>
      )}
    </div>
  );
}
