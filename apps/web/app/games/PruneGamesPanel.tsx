"use client";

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

  const btn = "rounded border border-neutral-700 px-2.5 py-1 text-xs hover:bg-neutral-800 disabled:opacity-40";
  const typeLabel = timeClass ? ` ${timeClass}` : "";

  return (
    <div className="space-y-2" data-testid="prune-panel">
      <button type="button" className="text-xs text-neutral-400 underline-offset-2 hover:underline" onClick={() => setOpen((o) => !o)}>
        Manage storage {open ? "▴" : "▾"}
      </button>
      {open && (
        <div className="space-y-2 rounded-lg border border-neutral-800 p-3 text-sm">
          <form
            className="flex flex-wrap items-center gap-2"
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              ask(Math.floor(Number(custom)));
            }}
          >
            <span className="text-neutral-400">Remove oldest</span>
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
              className="w-20 rounded border border-neutral-700 bg-neutral-900 px-2 py-1 text-xs"
            />
            <select
              value={timeClass}
              onChange={(e) => setTimeClass(e.target.value as typeof timeClass)}
              aria-label="Only remove games of type"
              className="rounded border border-neutral-700 bg-neutral-900 px-2 py-1 text-xs"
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
            <div role="alertdialog" aria-labelledby="prune-confirm" className="space-y-2 rounded border border-red-500/40 bg-red-500/10 p-3" data-testid="prune-confirm">
              <p id="prune-confirm" className="text-red-200">
                This permanently deletes your oldest {pending.toLocaleString("en-US")}
                {typeLabel} games along with their analysis, tactics, and puzzles, and updates your Insights.
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={confirm}
                  disabled={busy}
                  className="rounded bg-red-600 px-3 py-1 text-xs font-medium hover:bg-red-500 disabled:opacity-50"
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
          className={`rounded border px-3 py-2 text-sm ${banner.kind === "ok" ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-200" : "border-red-500/40 bg-red-500/10 text-red-200"}`}
        >
          {banner.text}
        </p>
      )}
    </div>
  );
}
