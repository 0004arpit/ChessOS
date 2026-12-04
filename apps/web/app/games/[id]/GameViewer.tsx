"use client";

import { Chess } from "chess.js";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Chessboard } from "@/components/game/LazyChessboard";
import { analyseGame, formatEval, moveClassFromCode } from "@chessus/core";
import { ResultBadge } from "@/components/badges";
import { AnalyzePanel } from "@/components/game/AnalyzePanel";
import { EvalBar } from "@/components/game/EvalBar";
import { EvalGraph } from "@/components/game/EvalGraph";
import { CLASS_MARK, MoveList } from "@/components/game/MoveList";
import { SummaryCard } from "@/components/game/SummaryCard";
import { sideToMove } from "@/lib/analysis/fen";
import { replayPgn } from "@/lib/analysis/positions";
import { type AnalysisView, bookPliesOf } from "@/lib/analysis/view";

export interface ViewerGame {
  id: string;
  pgn: string;
  playedAt: string;
  userColor: "white" | "black";
  result: "win" | "loss" | "draw";
  timeClass: string;
  timeControl: string | null;
  white: string;
  black: string;
  whiteRating: number | null;
  blackRating: number | null;
  eco: string | null;
  opening: string | null;
  link: string | null;
}

const BOARD_PX = 560;

function uciToSan(fen: string, uci: string | null): string | null {
  if (!uci) return null;
  try {
    return new Chess(fen).move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }).san;
  } catch {
    return null;
  }
}

export function GameViewer({
  game,
  initialAnalysis,
  initialPly = 0,
}: {
  game: ViewerGame;
  initialAnalysis: AnalysisView | null;
  initialPly?: number;
}) {
  const router = useRouter();
  const parsed = useMemo(() => {
    try {
      return replayPgn(game.pgn);
    } catch {
      return null;
    }
  }, [game.pgn]);
  const positions = parsed?.positions ?? [];
  const last = Math.max(0, positions.length - 1);

  const [ply, setPly] = useState(() => Math.max(0, Math.min(last, initialPly)));
  const [orientation, setOrientation] = useState<"white" | "black">(game.userColor);
  const [analysis, setAnalysis] = useState<AnalysisView | null>(
    initialAnalysis && initialAnalysis.evals.length === positions.length ? initialAnalysis : null,
  );
  const [showEngine, setShowEngine] = useState(false);

  const go = useCallback((p: number) => setPly(Math.max(0, Math.min(last, p))), [last]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT")) return;
      if (e.key === "ArrowLeft") setPly((p) => Math.max(0, p - 1));
      else if (e.key === "ArrowRight") setPly((p) => Math.min(last, p + 1));
      else if (e.key === "Home") setPly(0);
      else if (e.key === "End") setPly(last);
      else if (e.key === "f") setOrientation((o) => (o === "white" ? "black" : "white"));
      else return;
      e.preventDefault();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [last]);

  const report = useMemo(() => {
    if (!analysis || positions.length === 0) return null;
    try {
      return analyseGame({
        evals: analysis.evals,
        bestMoves: analysis.bestMoves,
        playedMoves: positions.slice(1).map((p) => p.uci!),
        firstMover: sideToMove(positions[0]!.fen),
        bookPlies: bookPliesOf(analysis.classes),
      });
    } catch {
      return null;
    }
  }, [analysis, positions]);

  if (!parsed || positions.length === 0) {
    return <p className="text-red-400">This game&apos;s PGN could not be read.</p>;
  }

  const pos = positions[ply]!;
  const cls = analysis && ply > 0 ? moveClassFromCode(analysis.classes[ply - 1]!) : null;
  const bad = cls === "inaccuracy" || cls === "mistake" || cls === "blunder";
  const prevBest = analysis && ply > 0 ? analysis.bestMoves[ply - 1]! : null;
  const prevBestSan = bad ? uciToSan(positions[ply - 1]!.fen, prevBest) : null;
  const engineBest = analysis ? analysis.bestMoves[ply] ?? null : null;

  const arrows: { startSquare: string; endSquare: string; color: string }[] = [];
  if (bad && prevBest) arrows.push({ startSquare: prevBest.slice(0, 2), endSquare: prevBest.slice(2, 4), color: "rgba(34,197,94,0.85)" });
  if (showEngine && engineBest) {
    arrows.push({ startSquare: engineBest.slice(0, 2), endSquare: engineBest.slice(2, 4), color: "rgba(56,189,248,0.8)" });
  }

  const squareStyles: Record<string, React.CSSProperties> = {};
  if (pos.uci) {
    for (const sq of [pos.uci.slice(0, 2), pos.uci.slice(2, 4)]) squareStyles[sq] = { background: "rgba(250,204,21,0.35)" };
  }

  const btn = "rounded border border-neutral-700 px-3 py-1.5 text-sm hover:bg-neutral-800 disabled:opacity-40";
  const topName = orientation === "white" ? "black" : "white";
  const nameRow = (side: "white" | "black") => (
    <div className="flex items-center gap-2 text-sm">
      <span className={`inline-block h-3 w-3 rounded-sm ${side === "white" ? "bg-neutral-100" : "bg-neutral-900 ring-1 ring-neutral-500"}`} />
      <span className="font-medium">{side === "white" ? game.white : game.black}</span>
      <span className="text-neutral-500">
        {(side === "white" ? game.whiteRating : game.blackRating) ?? ""}
      </span>
    </div>
  );

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-center gap-3" data-testid="game-header">
        <h1 className="text-xl font-bold">
          {game.white} <span className="text-neutral-500">vs</span> {game.black}
        </h1>
        <ResultBadge result={game.result} />
        <span className="text-sm text-neutral-400">
          {new Date(game.playedAt).toISOString().slice(0, 10)} · {game.timeClass}
          {game.timeControl && ` (${game.timeControl})`}
          {game.eco && ` · ${game.eco}`}
          {game.opening && ` ${game.opening}`}
        </span>
        {game.link && (
          <a href={game.link} target="_blank" rel="noopener noreferrer" className="text-sm text-sky-400 hover:underline">
            View on Chess.com ↗
          </a>
        )}
      </header>

      <div className="flex gap-6">
        <div className="space-y-2">
          {nameRow(topName)}
          <div className="flex gap-2" style={{ height: BOARD_PX }}>
            {analysis && <EvalBar value={analysis.evals[ply] ?? null} orientation={orientation} />}
            <div style={{ width: BOARD_PX, height: BOARD_PX }} data-testid="board">
              <Chessboard
                options={{
                  id: "game-viewer",
                  position: pos.fen,
                  boardOrientation: orientation,
                  allowDragging: false,
                  allowDrawingArrows: false,
                  arrows,
                  squareStyles,
                  animationDurationInMs: 150,
                  darkSquareStyle: { backgroundColor: "#6b8e4e" },
                  lightSquareStyle: { backgroundColor: "#eeeed2" },
                }}
              />
            </div>
          </div>
          {nameRow(topName === "white" ? "black" : "white")}
          <div className="flex items-center gap-2">
            <button type="button" className={btn} onClick={() => go(0)} disabled={ply === 0} aria-label="First move">
              ⏮
            </button>
            <button type="button" className={btn} onClick={() => go(ply - 1)} disabled={ply === 0} aria-label="Previous move">
              ◀
            </button>
            <button type="button" className={btn} onClick={() => go(ply + 1)} disabled={ply === last} aria-label="Next move">
              ▶
            </button>
            <button type="button" className={btn} onClick={() => go(last)} disabled={ply === last} aria-label="Last move">
              ⏭
            </button>
            <button
              type="button"
              className={btn}
              onClick={() => setOrientation((o) => (o === "white" ? "black" : "white"))}
              aria-label="Flip board"
            >
              ⇅ Flip
            </button>
            <span className="ml-auto text-xs text-neutral-500" data-testid="ply-indicator">
              Ply {ply} / {last}
            </span>
          </div>
        </div>

        <div className="flex min-w-0 flex-1 flex-col gap-4">
          <AnalyzePanel
            gameId={game.id}
            positions={positions}
            analyzedDepth={analysis?.depth ?? null}
            onAnalyzed={(a) => {
              setAnalysis(a);
              router.refresh();
            }}
          />
          {analysis && (
            <div className="space-y-1 text-sm" data-testid="position-info">
              <div className="flex items-center gap-3">
                <span className="font-mono text-lg">{formatEval(analysis.evals[ply]!)}</span>
                {cls && CLASS_MARK[cls] && (
                  <span className={CLASS_MARK[cls]!.className} data-testid="move-class">
                    {pos.san} is {cls === "inaccuracy" ? "an" : "a"} {cls}
                  </span>
                )}
                {cls && !CLASS_MARK[cls] && <span className="text-neutral-400">{pos.san}: {cls}</span>}
              </div>
              {prevBestSan && (
                <p className="text-emerald-400" data-testid="best-move-hint">
                  Best was {prevBestSan}
                </p>
              )}
              <label className="flex items-center gap-2 text-xs text-neutral-400">
                <input type="checkbox" checked={showEngine} onChange={(e) => setShowEngine(e.target.checked)} />
                Show engine move for this position
              </label>
            </div>
          )}
          <MoveList positions={positions} classes={analysis?.classes ?? null} ply={ply} onSelect={go} />
          {report && analysis && (
            <SummaryCard
              report={report}
              accuracyWhite={analysis.accuracyWhite}
              accuracyBlack={analysis.accuracyBlack}
              names={{ white: game.white, black: game.black }}
            />
          )}
        </div>
      </div>

      {analysis && <EvalGraph evals={analysis.evals} classes={analysis.classes} ply={ply} onSelect={go} />}
    </div>
  );
}
