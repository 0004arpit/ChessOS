"use client";

import { BOARD_NOTATION, boardOverlay } from "@/lib/design-tokens";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Chessboard } from "@/components/game/LazyChessboard";
import type { HighlightSquare, PuzzleExplanation } from "@chessus/core";
import {
  type PuzzleTab,
  type ReviewOutcome,
  type TrainerPuzzle,
  fenAfter,
  formatLineSan,
  judgeMove,
  sanOf,
  userColorOf,
} from "@/lib/puzzles/trainer";

const BOARD_PX = 520;
const OPPONENT_DELAY_MS = 550;

type Phase = "intro" | "solve" | "opponent" | "solved" | "failed";

interface ReviewResult {
  nextDueAt: string;
  intervalDays: number;
  easeFactor: number;
}

const HIGHLIGHT: Record<HighlightSquare["role"], string> = {
  target: boardOverlay.ringTarget,
  attacker: boardOverlay.ringAttacker,
  saved: boardOverlay.ringSaved,
};

const OUTCOME_LABEL: Record<ReviewOutcome, string> = { solved: "Solved", hint: "Solved with help", failed: "Failed" };

function badgeOf(p: TrainerPuzzle, mode: PuzzleTab): { text: string; cls: string } {
  if (p.isNew) return { text: "New", cls: "text-fg" };
  if (p.lastOutcome === "failed") return { text: "Failed", cls: "text-status-danger" };
  // On "All", a due puzzle must read as due (it will be recorded), even if it was last solved with a hint.
  if (mode === "all" && p.isDue) {
    return { text: p.lastOutcome === "hint" ? "Due · Hint" : "Due", cls: "text-fg" };
  }
  if (p.lastOutcome === "hint") return { text: "Hint", cls: "text-status-warning" };
  if (p.isDue) return { text: "Due", cls: "text-fg" };
  return { text: "Solved", cls: "text-fg-secondary" };
}

export function PuzzleTrainer({
  mode,
  puzzles,
  due,
  motifLabels,
}: {
  mode: PuzzleTab;
  puzzles: TrainerPuzzle[];
  due: number;
  /** Motif labels from the server (keeps @chessus/core runtime code out of the client bundle). */
  motifLabels: Record<string, string>;
}) {
  const [index, setIndex] = useState(0);
  const [replayKey, setReplayKey] = useState(0);
  const [stats, setStats] = useState({ solved: 0, failed: 0 });
  const puzzle = puzzles[index];
  const browsing = mode === "solved" || mode === "all";

  return (
    <div className="space-y-6">
      {!puzzle ? (
        <div className="max-w-prose space-y-2 text-body" data-testid="trainer-done">
          {browsing ? (
            <>
              <p className="text-h3">End of the list.</p>
              <p className="mt-1 text-fg-secondary">
                You&apos;ve gone through all {puzzles.length} puzzle{puzzles.length === 1 ? "" : "s"} here. Pick any one
                below to replay it. Replaying a puzzle that isn&apos;t due never changes your review schedule.
              </p>
            </>
          ) : (
            <>
              <p className="text-h3">Session complete.</p>
              <p className="mt-1 text-fg-secondary">
                {stats.solved} solved · {stats.failed} failed. Reload to see what is due next.
              </p>
            </>
          )}
        </div>
      ) : (
      <PuzzleBoard
        key={`${puzzle.id}:${replayKey}`}
        puzzle={puzzle}
        practiceMode={mode === "solved" || !puzzle.isDue}
        position={index + 1}
        total={puzzles.length}
        due={mode === "due" ? Math.max(0, due - index) : due}
        motifLabels={motifLabels}
        onDone={(o) => setStats((s) => (o === "failed" ? { ...s, failed: s.failed + 1 } : { ...s, solved: s.solved + 1 }))}
        onNext={() => setIndex((i) => i + 1)}
        onReplay={() => setReplayKey((k) => k + 1)}
      />
      )}
      {browsing && (
        <ol className="max-h-80 divide-y divide-border overflow-y-auto rounded-container border border-border text-body-sm" data-testid="puzzle-picker">
          {puzzles.map((p, i) => {
            const b = badgeOf(p, mode);
            const label = p.motif ? (motifLabels[p.motif] ?? p.motif) : "Mistake";
            const date = (p.lastReviewAt ?? p.playedAt)?.slice(0, 10);
            return (
              <li key={p.id}>
                <button
                  type="button"
                  onClick={() => {
                    setIndex(i);
                    setReplayKey(0);
                  }}
                  className={`flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-surface-hover ${i === index ? "bg-accent-subtle" : ""}`}
                  aria-current={i === index ? "true" : undefined}
                  data-testid="picker-item"
                >
                  <span className="w-8 text-caption text-fg-tertiary">{i + 1}.</span>
                  <span className="w-36 truncate">vs {p.opponent ?? "Game"}</span>
                  <span className="min-w-0 flex-1 truncate text-fg-secondary">{label}</span>
                  <span className={`text-label ${b.cls}`}>{b.text}</span>
                  <span className="w-12 text-right text-caption tabular-nums text-fg-tertiary">
                    {p.winSwing !== null ? `−${p.winSwing.toFixed(0)}%` : ""}
                  </span>
                  <span className="w-20 text-right text-caption text-fg-tertiary">{date ?? ""}</span>
                </button>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}

/** Explanations already fetched in this tab, by puzzle id ("Replay" remounts the board). */
const explanationCache = new Map<string, PuzzleExplanation>();

type ExplanationState = { status: "loading" } | { status: "ready"; exp: PuzzleExplanation } | { status: "error" };

/**
 * The explanation for one puzzle, fetched as soon as the puzzle is shown (well before it is
 * revealed), one request per puzzle shown, cached for the session. It is computed on the server
 * (/api/puzzles/[id]/explanation), so the engine never ships to the browser.
 * State is tagged with its puzzle id, so a result can never be shown for a different puzzle.
 */
function useExplanation(puzzleId: string): ExplanationState {
  const [tagged, setTagged] = useState<{ id: string; state: ExplanationState } | null>(null);
  const cached = explanationCache.get(puzzleId);
  const state: ExplanationState = cached
    ? { status: "ready", exp: cached }
    : tagged?.id === puzzleId
      ? tagged.state
      : { status: "loading" };
  useEffect(() => {
    if (explanationCache.has(puzzleId)) return;
    const ctrl = new AbortController();
    fetch(`/api/puzzles/${puzzleId}/explanation`, { signal: ctrl.signal })
      .then(async (res) => {
        if (!res.ok) throw new Error(String(res.status));
        const { explanation } = (await res.json()) as { explanation: PuzzleExplanation };
        explanationCache.set(puzzleId, explanation);
        setTagged({ id: puzzleId, state: { status: "ready", exp: explanation } });
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setTagged({ id: puzzleId, state: { status: "error" } });
      });
    return () => ctrl.abort();
  }, [puzzleId]);
  return state;
}

function PuzzleBoard({
  puzzle,
  practiceMode,
  position,
  total,
  due,
  motifLabels,
  onDone,
  onNext,
  onReplay,
}: {
  puzzle: TrainerPuzzle;
  /** Replaying a puzzle that isn't due: nothing is recorded, the SM-2 schedule never changes. */
  practiceMode: boolean;
  position: number;
  total: number;
  due: number;
  motifLabels: Record<string, string>;
  onDone: (o: ReviewOutcome) => void;
  onNext: () => void;
  onReplay: () => void;
}) {
  const color = userColorOf(puzzle.fen, puzzle.setupMove);
  const colorChar = color === "white" ? "w" : "b";
  const userStart = puzzle.setupMove ? fenAfter(puzzle.fen, [puzzle.setupMove]) : puzzle.fen;

  const [fen, setFen] = useState(puzzle.fen);
  const [step, setStep] = useState(0); // index of the next solution move
  const [phase, setPhase] = useState<Phase>("intro");
  const [lastMove, setLastMove] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [hintSquare, setHintSquare] = useState<string | null>(null);
  const [wrong, setWrong] = useState<string | null>(null);
  const [mistakes, setMistakes] = useState(0);
  const [hinted, setHinted] = useState(false);
  const [review, setReview] = useState<ReviewResult | null>(null);
  const [reviewError, setReviewError] = useState<string | null>(null);
  const [showExplanation, setShowExplanation] = useState(false);

  const timers = useRef<number[]>([]);
  const recorded = useRef(false);
  const startedAt = useRef(Date.now());
  const later = (fn: () => void, ms: number) => {
    timers.current.push(window.setTimeout(fn, ms));
  };
  useEffect(() => () => timers.current.forEach((t) => window.clearTimeout(t)), []);

  // Intro: show the start position, then play the opponent's last game move.
  useEffect(() => {
    if (!puzzle.setupMove) {
      setPhase("solve");
      return;
    }
    const t = window.setTimeout(() => {
      setFen(userStart);
      setLastMove(puzzle.setupMove);
      setPhase("solve");
      startedAt.current = Date.now();
    }, 700);
    return () => window.clearTimeout(t);
  }, [puzzle.setupMove, userStart]);

  /** The attempt being saved: kept so "Retry save" resends the same outcome and time. */
  const attempt = useRef<{ outcome: ReviewOutcome; timeMs: number } | null>(null);
  const counted = useRef(false);
  const [saving, setSaving] = useState(false);

  const record = useCallback(
    async (outcome: ReviewOutcome) => {
      // Practice mode is read-only: no tally, no POST, so puzzle_reviews is never touched.
      if (practiceMode) return;
      if (recorded.current) return;
      recorded.current = true;
      attempt.current ??= { outcome, timeMs: Math.min(3_600_000, Math.max(0, Date.now() - startedAt.current)) };
      if (!counted.current) {
        counted.current = true;
        onDone(attempt.current.outcome); // the session tally counts each puzzle once, retries or not
      }
      setSaving(true);
      setReviewError(null);
      let failure: string | null = null;
      try {
        const res = await fetch("/api/puzzles/review", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ puzzleId: puzzle.id, ...attempt.current }),
        });
        const json = (await res.json().catch(() => ({}))) as { review?: ReviewResult; error?: { message?: string } };
        if (!res.ok || !json.review) failure = json.error?.message ?? `Could not save the result (${res.status}).`;
        else setReview(json.review);
      } catch {
        failure = "Network error: the result was not saved.";
      }
      if (failure) {
        recorded.current = false; // allow "Retry save"
        setReviewError(failure);
      }
      setSaving(false);
    },
    [onDone, practiceMode, puzzle.id],
  );

  function retrySave() {
    if (attempt.current) void record(attempt.current.outcome);
  }

  /** Plays solution moves from `from` with a delay each, then calls `done`. */
  const autoplay = (startFen: string, from: number, done: () => void) => {
    let f = startFen;
    let i = from;
    const next = () => {
      if (i >= puzzle.solution.length) return done();
      const m = puzzle.solution[i]!;
      f = fenAfter(f, [m]);
      setFen(f);
      setLastMove(m);
      i++;
      setStep(i);
      later(next, OPPONENT_DELAY_MS);
    };
    later(next, OPPONENT_DELAY_MS);
  };

  function tryMove(from: string, to: string): boolean {
    if (phase !== "solve") return false;
    const expected = puzzle.solution[step]!;
    const r = judgeMove(fen, from, to, expected);
    if (r.kind === "illegal") return false;
    if (r.kind === "wrong") {
      setMistakes((m) => m + 1);
      setWrong(to);
      later(() => setWrong(null), 700);
      return false;
    }
    setFen(r.fen);
    setLastMove(r.uci);
    setSelected(null);
    setHintSquare(null);
    const nextStep = step + 1;
    setStep(nextStep);
    const mated = r.uci !== expected; // only an alternative checkmate is accepted off-line
    if (mated || nextStep >= puzzle.solution.length) {
      setPhase("solved");
      void record(mistakes > 0 || hinted ? "hint" : "solved");
      return true;
    }
    // Opponent's reply from the engine line, then the user's turn again.
    setPhase("opponent");
    later(() => {
      const reply = puzzle.solution[nextStep]!;
      setFen(fenAfter(r.fen, [reply]));
      setLastMove(reply);
      setStep(nextStep + 1);
      setPhase("solve");
    }, OPPONENT_DELAY_MS);
    return true;
  }

  function hint() {
    if (phase !== "solve") return;
    setHinted(true);
    setHintSquare(puzzle.solution[step]!.slice(0, 2));
  }

  function showSolution() {
    if (phase !== "solve") return;
    setPhase("opponent");
    setSelected(null);
    setHintSquare(null);
    void record("failed");
    autoplay(fen, step, () => setPhase("failed"));
  }

  function onSquareClick({ square, piece }: { square: string; piece: { pieceType: string } | null }) {
    if (phase !== "solve") return;
    const own = piece?.pieceType[0] === colorChar;
    if (selected && selected !== square) {
      if (tryMove(selected, square)) return;
      setSelected(own ? square : null);
      return;
    }
    setSelected(own && selected !== square ? square : null);
  }

  const finished = phase === "solved" || phase === "failed";
  // No spoilers during a live due attempt; practice mode may reveal it at any time.
  const explanationVisible = finished || (practiceMode && showExplanation);
  const explanation = useExplanation(puzzle.id);
  const exp = explanation.status === "ready" ? explanation.exp : null;

  const squareStyles: Record<string, React.CSSProperties> = {};
  if (lastMove) {
    for (const s of [lastMove.slice(0, 2), lastMove.slice(2, 4)]) squareStyles[s] = { background: boardOverlay.lastMove };
  }
  if (explanationVisible && !wrong && exp) {
    for (const h of exp.highlightSquares) squareStyles[h.square] = { ...squareStyles[h.square], boxShadow: HIGHLIGHT[h.role] };
  }
  if (selected) squareStyles[selected] = { ...squareStyles[selected], background: boardOverlay.selected };
  if (hintSquare) squareStyles[hintSquare] = { background: boardOverlay.hint, boxShadow: boardOverlay.hintRing };
  if (wrong) squareStyles[wrong] = { background: boardOverlay.wrong };

  const motifLabel = puzzle.motif ? (motifLabels[puzzle.motif] ?? null) : null;
  const playedSan = puzzle.playedMove ? sanOf(userStart, puzzle.playedMove) : null;
  const btn = "rounded-control border border-border-strong px-3 py-1.5 text-body-sm hover:bg-surface-hover disabled:opacity-40";

  return (
    <div className="flex gap-6" data-testid="trainer">
      <div style={{ width: BOARD_PX, height: BOARD_PX }} data-testid="puzzle-board">
        <Chessboard
          options={{
            id: `puzzle-${puzzle.id}`,
            position: fen,
            boardOrientation: color,
            allowDragging: phase === "solve",
            allowDrawingArrows: false,
            canDragPiece: ({ piece }) => phase === "solve" && piece.pieceType[0] === colorChar,
            onPieceDrop: ({ sourceSquare, targetSquare }) => (targetSquare ? tryMove(sourceSquare, targetSquare) : false),
            onSquareClick,
            squareStyles,
            animationDurationInMs: 200,
            darkSquareStyle: { backgroundColor: "var(--color-board-dark)" },
            lightSquareStyle: { backgroundColor: "var(--color-board-light)" },
                  alphaNotationStyle: BOARD_NOTATION,
                  numericNotationStyle: BOARD_NOTATION,
          }}
        />
      </div>

      <div className="flex min-w-0 flex-1 flex-col gap-4">
        <div className="flex items-center justify-between text-body-sm text-fg-secondary">
          <span data-testid="puzzle-progress">
            Puzzle {position} of {total}
          </span>
          <span data-testid="puzzle-due">Due: {due}</span>
        </div>

        {practiceMode && (
          <div className="space-y-1 rounded-container border border-border bg-surface px-3 py-2 text-caption">
            <span className="font-medium text-status-success" data-testid="practice-badge">
              Practice mode · schedule unchanged
            </span>
            {(puzzle.lastOutcome || puzzle.reps > 0 || puzzle.nextDueAt) && (
              <p className="text-fg-secondary" data-testid="review-history">
                {puzzle.lastOutcome && `Last: ${OUTCOME_LABEL[puzzle.lastOutcome]}`}
                {` · Streak: ${puzzle.reps}`}
                {puzzle.nextDueAt && ` · Next due: ${puzzle.nextDueAt.slice(0, 10)}`}
              </p>
            )}
          </div>
        )}

        <div className="space-y-1 rounded-container border border-border p-4">
          <p className="text-h2" data-testid="puzzle-prompt">
            {phase === "intro"
              ? "Watch the opponent's move…"
              : `Find the best move for ${color === "white" ? "White" : "Black"}`}
          </p>
          <p className="text-body-sm text-fg-secondary">
            {motifLabel ? `Theme: ${motifLabel}` : "From one of your mistakes"}
            {puzzle.isNew && <span className="ml-2 rounded-control bg-accent-subtle px-1.5 text-caption text-fg">new</span>}
          </p>
          {playedSan && (
            <p className="text-body-sm text-fg-tertiary">
              In the game you played <span className="font-mono text-fg">{playedSan}</span>
              {puzzle.winSwing !== null && ` (−${puzzle.winSwing.toFixed(0)}% win chance)`}.
            </p>
          )}
        </div>

        <div className="min-h-6 text-body-sm" data-testid="puzzle-feedback" aria-live="polite">
          {wrong && <span className="text-status-danger">Not the best move. Try again, or ask for a hint.</span>}
          {!wrong && phase === "opponent" && <span className="text-fg-secondary">…</span>}
          {!wrong && phase === "solve" && step > 0 && <span className="text-status-success">Correct. Keep going.</span>}
          {phase === "solved" && (
            <span className="text-status-success" data-testid="puzzle-solved">
              Solved{mistakes > 0 || hinted ? " (with help)" : ""}
            </span>
          )}
          {phase === "failed" && (
            <span className="text-status-warning">
              {practiceMode ? "Solution shown." : "Solution shown. This puzzle comes back tomorrow."}
            </span>
          )}
        </div>

        {explanationVisible && (
          <div className="max-w-prose space-y-2 border-l-2 border-border-strong pl-4 text-body-sm" data-testid="puzzle-explanation">
            <p className="text-label text-fg">Why this move?</p>
            {exp ? (
              <>
                <p className="font-semibold" data-testid="explanation-headline">
                  {exp.headline}
                </p>
                <p className="text-fg">{exp.whyBest}</p>
                {exp.whyPlayedWasBad && (
                  <p className="text-fg-secondary" data-testid="explanation-played">
                    Why {playedSan ?? "your move"} missed: {exp.whyPlayedWasBad}
                  </p>
                )}
                {exp.lineSan.length > 0 && (
                  <p className="font-mono text-caption text-fg" data-testid="explanation-line">
                    {formatLineSan(userStart, exp.lineSan)}
                  </p>
                )}
              </>
            ) : explanation.status === "error" ? (
              <p className="text-fg-secondary" data-testid="explanation-error">
                Couldn&apos;t load the explanation. The solution line is on the board.
              </p>
            ) : (
              <div className="space-y-2" aria-busy="true" data-testid="explanation-loading">
                <div className="h-4 w-2/3 animate-pulse rounded-control bg-surface-hover" />
                <div className="h-4 w-full animate-pulse rounded-control bg-surface-hover" />
              </div>
            )}
          </div>
        )}

        {!practiceMode && finished && review && (
          <p className="text-caption text-fg-tertiary" data-testid="puzzle-review">
            {`Next review in ${review.intervalDays} day${review.intervalDays === 1 ? "" : "s"} (${review.nextDueAt.slice(0, 10)}).`}
          </p>
        )}
        {!practiceMode && reviewError && !review && (
          <div className="flex items-center gap-3 text-caption" data-testid="puzzle-review-error">
            <span className="text-status-danger">{reviewError}</span>
            <button
              type="button"
              onClick={retrySave}
              disabled={saving}
              className="rounded-control border border-border-control px-2 py-0.5 hover:bg-surface-hover disabled:opacity-50"
              data-testid="retry-save"
            >
              {saving ? "Saving…" : "Retry save"}
            </button>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          {!finished ? (
            <>
              <button type="button" className={btn} onClick={hint} disabled={phase !== "solve"}>
                Hint
              </button>
              <button type="button" className={btn} onClick={showSolution} disabled={phase !== "solve"}>
                Show solution
              </button>
              {practiceMode && phase === "solve" && (
                <button type="button" className={btn} onClick={() => setShowExplanation((v) => !v)} data-testid="show-explanation">
                  {showExplanation ? "Hide explanation" : "Show explanation"}
                </button>
              )}
            </>
          ) : (
            <>
              {practiceMode && (
                <button type="button" className={btn} onClick={onReplay} data-testid="replay-puzzle">
                  Replay
                </button>
              )}
              <button
                type="button"
                onClick={onNext}
                className="rounded-control bg-fg text-canvas px-4 py-1.5 text-body-sm font-medium hover:opacity-90"
                data-testid="next-puzzle"
              >
                Next puzzle →
              </button>
            </>
          )}
          <Link
            href={`/games/${puzzle.gameId}?ply=${puzzle.ply - 1}`}
            className="ml-auto text-body-sm text-fg underline decoration-border-control underline-offset-4 hover:decoration-fg"
            data-testid="view-in-game"
          >
            View in game
          </Link>
        </div>
      </div>
    </div>
  );
}
