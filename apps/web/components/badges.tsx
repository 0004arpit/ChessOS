import type { Database } from "@/lib/supabase/database.types";

type Enums = Database["public"]["Enums"];

const RESULT_STYLE: Record<Enums["game_result"], string> = {
  win: "bg-emerald-500/15 text-emerald-300 ring-emerald-500/30",
  loss: "bg-red-500/15 text-red-300 ring-red-500/30",
  draw: "bg-neutral-500/15 text-neutral-300 ring-neutral-500/30",
};

const STATUS_STYLE: Record<Enums["analysis_status"], string> = {
  pending: "text-neutral-400 ring-neutral-600",
  queued: "text-sky-300 ring-sky-600/50",
  running: "text-amber-300 ring-amber-500/50",
  done: "text-emerald-300 ring-emerald-500/50",
  failed: "text-red-300 ring-red-500/50",
};

const base = "inline-flex items-center rounded px-2 py-0.5 text-xs font-medium ring-1 ring-inset";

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
      className={`inline-block h-3 w-3 rounded-full ring-1 ring-neutral-500 ${color === "white" ? "bg-neutral-100" : "bg-neutral-900"}`}
    />
  );
}
