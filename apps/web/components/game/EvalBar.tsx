import { formatEval, winPercentFromEval } from "@chessus/core";

/**
 * Vertical eval bar; White's share fills from White's side of the board (DESIGN.md §8). The fill
 * is a full-height layer scaled with `transform: scaleY`, so a change animates on the compositor
 * (no height/layout animation). Reduced motion turns the transition off globally.
 */
export function EvalBar({ value, orientation }: { value: number | null; orientation: "white" | "black" }) {
  const white = value === null ? 50 : winPercentFromEval(value);
  const label = value === null ? "–" : formatEval(value);
  const whiteAtBottom = orientation === "white";
  const whiteAhead = value === null || value >= 0;
  return (
    <div
      className="relative w-7 overflow-hidden rounded-control bg-eval-black font-mono text-caption tabular-nums ring-1 ring-border-strong"
      style={{ height: "100%" }}
      data-testid="eval-bar"
      aria-label={`Evaluation ${label}`}
    >
      <div
        className={`absolute inset-0 bg-eval-white transition-transform duration-(--duration-base) ease-standard ${whiteAtBottom ? "origin-bottom" : "origin-top"}`}
        style={{ transform: `scaleY(${white / 100})` }}
      />
      <span
        className={`absolute inset-x-0 text-center ${whiteAhead ? "text-canvas" : "text-fg"}`}
        style={{ [whiteAhead === whiteAtBottom ? "bottom" : "top"]: 4 }}
        data-testid="eval-label"
      >
        {label}
      </span>
    </div>
  );
}
