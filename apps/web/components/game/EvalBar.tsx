import { formatEval, winPercentFromEval } from "@chessus/core";

/** Vertical eval bar; White's share fills from White's side of the board. */
export function EvalBar({ value, orientation }: { value: number | null; orientation: "white" | "black" }) {
  const white = value === null ? 50 : winPercentFromEval(value);
  const label = value === null ? "–" : formatEval(value);
  const whiteAtBottom = orientation === "white";
  const whiteAhead = value === null || value >= 0;
  return (
    <div
      className="relative w-7 overflow-hidden rounded bg-neutral-800 text-[10px] font-semibold"
      style={{ height: "100%" }}
      data-testid="eval-bar"
      aria-label={`Evaluation ${label}`}
    >
      <div
        className="absolute inset-x-0 bg-neutral-100 transition-[height] duration-300 ease-out"
        style={{ height: `${white}%`, [whiteAtBottom ? "bottom" : "top"]: 0 }}
      />
      <span
        className={`absolute inset-x-0 text-center ${whiteAhead ? "text-neutral-900" : "text-neutral-100"}`}
        style={{ [whiteAhead === whiteAtBottom ? "bottom" : "top"]: 4 }}
        data-testid="eval-label"
      >
        {label}
      </span>
    </div>
  );
}
