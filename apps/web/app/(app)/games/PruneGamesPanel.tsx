"use client";

import { IconChevronDown } from "@/components/ui/icons";

import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";

type Banner = { kind: "ok" | "error"; text: string } | null;

const PRESETS = [500, 1000] as const;
const TYPES = [
  { value: "", label: "any type" },
  { value: "rapid", label: "rapid" },
  { value: "blitz", label: "blitz" },
  { value: "bullet", label: "bullet" },
  { value: "daily", label: "daily" },
] as const;

/** "Manage storage": permanently remove the oldest N games (with their analysis), after confirming. */
export function PruneGamesPanel({ total }: { total: number }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [custom, setCustom] = useState("");
  const [timeClass, setTimeClass] = useState<(typeof TYPES)[number]["value"]>("");
  const [pending, setPending] = useState<number | null>(null); // count awaiting confirmation
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<Banner>(null);

  function ask(n: number) {
    if (!Number.isInteger(n) || n < 1 || n > 1500) {
      setBanner({ kind: "error", text: "Enter a whole number between 1 and 1500." });
      return;
    }
    setBanner(null);
    setPending(n);
  }

  async function confirm() {
    if (pending === null || busy) return;
    setBusy(true);
    try {
      const res = await fetch("/api/games/prune", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ count: pending, timeClass: timeClass || undefined }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        deletedCount?: number;
        analyzedDeletedCount?: number;
        remainingGames?: number | null;
        insights?: "updated" | "unchanged" | "failed";
        error?: { message?: string };
      };
      if (!res.ok) {
        setBanner({ kind: "error", text: json.error?.message ?? `Removal failed (${res.status}).` });
        return;
      }
      const n = json.deletedCount ?? 0;
      setBanner({
        kind: "ok",
        text:
          `Removed ${n} game${n === 1 ? "" : "s"}` +
          (json.analyzedDeletedCount
            ? ` (${json.analyzedDeletedCount} analyzed; ${json.insights === "failed" ? "Insights refresh failed — it will catch up after your next analysis" : "Insights updated"})`
            : "") +
          (typeof json.remainingGames === "number" ? `. ${json.remainingGames.toLocaleString("en-US")} games left.` : "."),
      });
      setPending(null);
      setCustom("");
      router.refresh();
    } catch {
      setBanner({ kind: "error", text: "Network error. Nothing was confirmed; reload to check." });
    } finally {
      setBusy(false);
    }
  }

  const btn = "rounded-control border border-border-strong px-2.5 py-1 text-caption hover:bg-surface-hover disabled:opacity-40";
  const typeLabel = timeClass ? ` ${timeClass}` : "";

  return (
    <div className="space-y-2" data-testid="prune-panel">
      <button type="button" className="inline-flex items-center gap-1.5 text-label text-fg-secondary hover:text-fg"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
      >
        Manage storage
        <IconChevronDown size={14} className={`transition-transform duration-(--duration-fast) ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div className="space-y-2 rounded-container border border-border p-3 text-body-sm">
          <form
            className="flex flex-wrap items-center gap-2"
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              ask(Math.floor(Number(custom)));
            }}
          >
            <span className="text-fg-secondary">Remove oldest</span>
            {PRESETS.map((n) => (
              <button key={n} type="button" className={btn} disabled={busy || total === 0} onClick={() => ask(n)}>
                {n.toLocaleString("en-US")}
              </button>
            ))}
            <input
              type="number"
              min={1}
              max={1500}
              value={custom}
              onChange={(e) => setCustom(e.target.value)}
              placeholder="N"
              aria-label="Number of oldest games to remove"
              className="w-20 rounded-control border border-border-control bg-surface px-2 py-1 text-caption"
            />
            <select
              value={timeClass}
              onChange={(e) => setTimeClass(e.target.value as typeof timeClass)}
              aria-label="Only remove games of type"
              className="rounded-control border border-border-control bg-surface px-2 py-1 text-caption"
            >
              {TYPES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
            <button type="submit" className={btn} disabled={busy || !custom}>
              Remove…
            </button>
          </form>

          {pending !== null && (
            <div role="alertdialog" aria-labelledby="prune-confirm" className="space-y-2 rounded-control border border-border bg-surface p-3" data-testid="prune-confirm">
              <p id="prune-confirm" className="text-status-danger">
                This permanently deletes your oldest {pending.toLocaleString("en-US")}
                {typeLabel} games along with their analysis, tactics, and puzzles, and updates your Insights.
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={confirm}
                  disabled={busy}
                  className="rounded-control bg-surface px-3 py-1 text-caption font-medium hover:bg-surface disabled:opacity-50"
                >
                  {busy ? "Deleting…" : `Delete ${pending.toLocaleString("en-US")} games`}
                </button>
                <button type="button" className={btn} onClick={() => setPending(null)} disabled={busy}>
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      )}
      {banner && (
        <p
          role="status"
          data-testid="prune-banner"
          className={`rounded-control border px-3 py-2 text-body-sm ${banner.kind === "ok" ? "border-border bg-surface text-status-success" : "border-border bg-surface text-status-danger"}`}
        >
          {banner.text}
        </p>
      )}
    </div>
  );
}
