import type { Database } from "@/lib/supabase/database.types";

type Enums = Database["public"]["Enums"];

// DESIGN.md §3.2 and §6 "Badge": colored text plus the word itself. No filled pills.
const RESULT_STYLE: Record<Enums["game_result"], string> = {
  win: "text-result-win",
  loss: "text-result-loss",
  draw: "text-result-draw",
};

const STATUS_STYLE: Record<Enums["analysis_status"], string> = {
  pending: "text-fg-tertiary",
  queued: "text-fg-secondary",
  running: "text-status-warning",
  done: "text-fg-secondary",
  failed: "text-status-danger",
};

const base = "inline-flex items-center text-label";

export function ResultBadge({ result }: { result: Enums["game_result"] }) {
  return <span className={`${base} ${RESULT_STYLE[result]}`}>{result}</span>;
}

export function StatusBadge({ status }: { status: Enums["analysis_status"] }) {
  return <span className={`${base} ${STATUS_STYLE[status]}`}>{status === "done" ? "analyzed" : status}</span>;
}

export function ColorDot({ color }: { color: Enums["piece_color"] }) {
  return (
    <span
      title={color}
      aria-label={color}
      className={`inline-block size-2.5 rounded-full ring-1 ring-border-control ${color === "white" ? "bg-eval-white" : "bg-eval-black"}`}
    />
  );
}
