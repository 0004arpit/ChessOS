"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Chessboard } from "react-chessboard";
import { MOTIF_LABELS, type TacticMotif } from "@chessos/core";
import { type TrainerPuzzle, fenAfter, judgeMove, sanOf, userColorOf } from "@/lib/puzzles/trainer";

const BOARD_PX = 520;
const OPPONENT_DELAY_MS = 550;

type Phase = "intro" | "solve" | "opponent" | "solved" | "failed";
type Outcome = "solved" | "hint" | "failed";

interface ReviewResult {
  nextDueAt: string;
  intervalDays: number;
  easeFactor: number;
}

export function PuzzleTrainer({ puzzles, due }: { puzzles: TrainerPuzzle[]; due: number }) {
  const [index, setIndex] = useState(0);
  const [stats, setStats] = useState({ solved: 0, failed: 0 });
  const puzzle = puzzles[index];

  if (!puzzle) {
    return (
      <div className="rounded-lg border border-neutral-800 p-6 text-sm" data-testid="trainer-done">
        <p className="text-base font-semibold">Session complete.</p>
        <p className="mt-1 text-neutral-400">
          {stats.solved} solved · {stats.failed} failed. Reload to see what is due next.
        </p>
      </div>
    );
  }
  return (
    <PuzzleBoard
      key={puzzle.id}
      puzzle={puzzle}
      position={index + 1}
      total={puzzles.length}
      due={Math.max(0, due - index)}
      onDone={(o) => setStats((s) => (o === "failed" ? { ...s, failed: s.failed + 1 } : { ...s, solved: s.solved + 1 }))}
      onNext={() => setIndex((i) => i + 1)}
    />
  );
}

function PuzzleBoard({
  puzzle,
  position,
  total,
  due,
  onDone,
  onNext,
}: {
  puzzle: TrainerPuzzle;
  position: number;
  total: number;
  due: number;
  onDone: (o: Outcome) => void;
  onNext: () => void;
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
  const attempt = useRef<{ outcome: Outcome; timeMs: number } | null>(null);
  const counted = useRef(false);
  const [saving, setSaving] = useState(false);

  const record = useCallback(
    async (outcome: Outcome) => {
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
    [onDone, puzzle.id],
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

  const squareStyles: Record<string, React.CSSProperties> = {};
  if (lastMove) {
    for (const s of [lastMove.slice(0, 2), lastMove.slice(2, 4)]) squareStyles[s] = { background: "rgba(250,204,21,0.35)" };
  }
  if (selected) squareStyles[selected] = { background: "rgba(56,189,248,0.45)" };
  if (hintSquare) squareStyles[hintSquare] = { background: "rgba(34,197,94,0.55)", boxShadow: "inset 0 0 0 3px rgb(34,197,94)" };
  if (wrong) squareStyles[wrong] = { background: "rgba(239,68,68,0.6)" };

  const motifLabel = puzzle.motif && puzzle.motif in MOTIF_LABELS ? MOTIF_LABELS[puzzle.motif as TacticMotif] : null;
  const playedSan = puzzle.playedMove ? sanOf(userStart, puzzle.playedMove) : null;
  const finished = phase === "solved" || phase === "failed";
  const btn = "rounded border border-neutral-700 px-3 py-1.5 text-sm hover:bg-neutral-800 disabled:opacity-40";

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
            darkSquareStyle: { backgroundColor: "#6b8e4e" },
            lightSquareStyle: { backgroundColor: "#eeeed2" },
          }}
        />
      </div>

      <div className="flex min-w-0 flex-1 flex-col gap-4">
        <div className="flex items-center justify-between text-sm text-neutral-400">
          <span data-testid="puzzle-progress">
            Puzzle {position} of {total}
          </span>
          <span data-testid="puzzle-due">Due: {due}</span>
        </div>

        <div className="space-y-1 rounded-lg border border-neutral-800 p-4">
          <p className="text-lg font-semibold" data-testid="puzzle-prompt">
            {phase === "intro"
              ? "Watch the opponent's move…"
              : `Find the best move for ${color === "white" ? "White" : "Black"}`}
          </p>
          <p className="text-sm text-neutral-400">
            {motifLabel ? `Theme: ${motifLabel}` : "From one of your mistakes"}
            {puzzle.isNew && <span className="ml-2 rounded bg-sky-500/20 px-1.5 text-xs text-sky-300">new</span>}
          </p>
          {playedSan && (
            <p className="text-sm text-neutral-500">
              In the game you played <span className="font-mono text-neutral-300">{playedSan}</span>
              {puzzle.winSwing !== null && ` (−${puzzle.winSwing.toFixed(0)}% win chance)`}.
            </p>
          )}
        </div>

        <div className="min-h-6 text-sm" data-testid="puzzle-feedback" aria-live="polite">
          {wrong && <span className="text-red-400">✗ Not the best move. Try again, or ask for a hint.</span>}
          {!wrong && phase === "opponent" && <span className="text-neutral-400">…</span>}
          {!wrong && phase === "solve" && step > 0 && <span className="text-emerald-400">✓ Correct, keep going.</span>}
          {phase === "solved" && (
            <span className="text-emerald-400" data-testid="puzzle-solved">
              ✓ Solved{mistakes > 0 || hinted ? " (with help)" : ""}!
            </span>
          )}
          {phase === "failed" && <span className="text-orange-400">Solution shown. This puzzle comes back tomorrow.</span>}
        </div>

        {finished && review && (
          <p className="text-xs text-neutral-500" data-testid="puzzle-review">
            {`Next review in ${review.intervalDays} day${review.intervalDays === 1 ? "" : "s"} (${review.nextDueAt.slice(0, 10)}).`}
          </p>
        )}
        {reviewError && !review && (
          <div className="flex items-center gap-3 text-xs" data-testid="puzzle-review-error">
            <span className="text-red-400">{reviewError}</span>
            <button
              type="button"
              onClick={retrySave}
              disabled={saving}
              className="rounded border border-neutral-600 px-2 py-0.5 hover:bg-neutral-800 disabled:opacity-50"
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
            </>
          ) : (
            <button
              type="button"
              onClick={onNext}
              className="rounded bg-sky-600 px-4 py-1.5 text-sm font-medium hover:bg-sky-500"
              data-testid="next-puzzle"
            >
              Next puzzle →
            </button>
          )}
          <Link
            href={`/games/${puzzle.gameId}?ply=${puzzle.ply - 1}`}
            className="ml-auto text-sm text-sky-400 hover:underline"
            data-testid="view-in-game"
          >
            View in game
          </Link>
        </div>
      </div>
    </div>
  );
}
