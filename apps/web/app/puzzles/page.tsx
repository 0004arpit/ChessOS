import type { Metadata } from "next";
import Link from "next/link";
import { MOTIF_LABELS, TACTIC_MOTIFS, type TacticMotif } from "@chessus/core";
import { requirePageSession } from "@/lib/auth/session";
import type { PuzzleStatus, PuzzleTab, ReviewOutcome, TrainerPuzzle } from "@/lib/puzzles/trainer";
import { PuzzleTrainer } from "./PuzzleTrainer";

export const metadata: Metadata = { title: "Puzzles · Chessus" };

/** Puzzles handed to the trainer per page load on the Due tab. */
const SESSION_SIZE = 20;
/** Puzzles listed on the Solved / All tabs. */
const BROWSE_LIMIT = 100;

const TABS: { value: PuzzleTab; label: string }[] = [
  { value: "due", label: "Due" },
  { value: "solved", label: "Solved" },
  { value: "all", label: "All" },
];

const OUTCOMES: readonly string[] = ["solved", "hint", "failed"];

export default async function PuzzlesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { supabase, user } = await requirePageSession("/puzzles");
  const uid = user.id;

  const sp = await searchParams;
  const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  const rawStatus = first(sp.status);
  const tab: PuzzleTab = rawStatus === "solved" || rawStatus === "all" ? rawStatus : "due";
  const rawMotif = first(sp.motif);
  const motif = (TACTIC_MOTIFS as readonly string[]).includes(rawMotif ?? "") ? (rawMotif as TacticMotif) : null;

  // One parallel batch: per-motif counts for the tabs and chips, plus ONLY the puzzles this page
  // shows (ordered and cut in SQL). puzzle_queue joins each puzzle to its review and source game;
  // it runs as the user (security_invoker, RLS) and is also filtered by their id explicitly.
  // Explanations are not computed here: the trainer fetches one per puzzle on demand
  // (/api/puzzles/[id]/explanation), so the engine still never ships to the browser.
  let countRows;
  let rows;
  try {
    let list = supabase
      .from("puzzle_queue")
      .select(
        "id, game_id, ply, fen, setup_move, solution, motif, played_move, win_swing, has_review, is_due, due_at, reps, last_outcome, last_review_at, opponent, played_at",
      )
      .eq("user_id", uid);
    if (tab === "due") list = list.eq("is_due", true);
    if (tab === "solved") list = list.eq("is_solved", true);
    if (motif) list = list.eq("motif", motif);
    if (tab === "due") {
      // Overdue reviews first (oldest due date first), then new puzzles (newest first).
      list = list
        .order("has_review", { ascending: false })
        .order("due_at", { ascending: true, nullsFirst: false })
        .order("new_created_at", { ascending: false, nullsFirst: false })
        .order("new_ply", { ascending: true, nullsFirst: false });
    } else if (tab === "solved") {
      list = list.order("last_seen_at", { ascending: false, nullsFirst: false }).order("created_at", { ascending: false }).order("ply");
    } else {
      list = list.order("created_at", { ascending: false }).order("ply");
    }
    list = list.order("id").limit(tab === "due" ? SESSION_SIZE : BROWSE_LIMIT);

    const [c, l] = await Promise.all([supabase.rpc("puzzle_counts"), list]);
    if (c.error) throw new Error(c.error.message);
    if (l.error) throw new Error(l.error.message);
    countRows = c.data ?? [];
    rows = l.data ?? [];
  } catch (err) {
    console.error("[puzzles]", err instanceof Error ? err.message : err);
    return (
      <div className="space-y-4">
        <Header />
        <p className="text-red-400">Could not load your puzzles. Try again in a moment.</p>
      </div>
    );
  }

  const tabCount = (r: { due: number; solved: number; total: number }, t: PuzzleTab) =>
    t === "due" ? r.due : t === "solved" ? r.solved : r.total;
  const counts: Record<PuzzleTab, number> = { due: 0, solved: 0, all: 0 };
  for (const r of countRows) for (const t of ["due", "solved", "all"] as const) counts[t] += tabCount(r, t);
  const totalPuzzles = counts.all;
  const inTabCount = counts[tab];

  const motifCounts = new Map<string, number>();
  for (const r of countRows) if (r.motif && tabCount(r, tab) > 0) motifCounts.set(r.motif, tabCount(r, tab));
  const dueForMotif = motif ? (countRows.find((r) => r.motif === motif)?.due ?? 0) : counts.due;

  const session: TrainerPuzzle[] = rows.map((p) => ({
    id: p.id!,
    gameId: p.game_id!,
    ply: p.ply!,
    fen: p.fen!,
    setupMove: p.setup_move,
    solution: p.solution!,
    motif: p.motif,
    playedMove: p.played_move,
    winSwing: p.win_swing,
    isNew: !p.has_review,
    isDue: Boolean(p.is_due),
    status: (p.last_outcome === "failed" ? "failed" : p.is_due ? "due" : "solved") as PuzzleStatus,
    lastOutcome: p.last_outcome && OUTCOMES.includes(p.last_outcome) ? (p.last_outcome as ReviewOutcome) : null,
    reps: p.reps ?? 0,
    nextDueAt: p.due_at ?? null,
    lastReviewAt: p.last_review_at ?? null,
    opponent: p.opponent ?? null,
    playedAt: p.played_at ?? null,
  }));

  const href = (t: PuzzleTab, m: string | null) => {
    const q = new URLSearchParams();
    if (t !== "due") q.set("status", t);
    if (m) q.set("motif", m);
    const s = q.toString();
    return s ? `/puzzles?${s}` : "/puzzles";
  };
  const chip = (active: boolean) =>
    `rounded-full border px-3 py-1 text-xs ${active ? "border-sky-500 bg-sky-500/10 text-sky-200" : "border-neutral-700 text-neutral-400 hover:bg-neutral-800"}`;
  const tabCls = (active: boolean) =>
    `rounded-t border-b-2 px-4 py-2 text-sm ${active ? "border-sky-500 font-medium text-white" : "border-transparent text-neutral-400 hover:text-neutral-200"}`;

  return (
    <div className="space-y-6">
      <Header />
      <p className="text-sm text-neutral-400" data-testid="puzzle-summary">
        {totalPuzzles} puzzle{totalPuzzles === 1 ? "" : "s"} from your own games · {counts.due} due now. Solved
        puzzles come back after 1, 6, then more days; failed ones come back tomorrow.
      </p>

      <nav className="flex gap-1 border-b border-neutral-800" aria-label="Puzzle status" data-testid="status-tabs">
        {TABS.map((t) => (
          <Link key={t.value} href={href(t.value, motif)} className={tabCls(tab === t.value)} data-testid={`tab-${t.value}`} aria-current={tab === t.value ? "page" : undefined}>
            {t.label} <span className="text-xs text-neutral-500">({counts[t.value]})</span>
          </Link>
        ))}
      </nav>

      {motifCounts.size > 0 && (
        <nav className="flex flex-wrap gap-2" aria-label="Filter by theme">
          <Link href={href(tab, null)} className={chip(!motif)}>
            All themes ({inTabCount})
          </Link>
          {[...motifCounts.entries()]
            .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
            .map(([m, n]) => (
              <Link key={m} href={href(tab, m)} className={chip(motif === m)} data-testid={`motif-${m}`}>
                {MOTIF_LABELS[m as TacticMotif] ?? m} ({n})
              </Link>
            ))}
        </nav>
      )}

      {session.length === 0 ? (
        <div className="rounded-lg border border-neutral-800 p-5 text-sm text-neutral-400" data-testid="puzzles-empty">
          {totalPuzzles === 0 ? (
            <>
              No puzzles yet. They are made from your mistakes and blunders when you{" "}
              <Link href="/games" className="text-sky-400 hover:underline">
                analyze a game
              </Link>
              .
            </>
          ) : motif && inTabCount > 0 ? (
            <>
              No {tab === "all" ? "" : `${tab} `}puzzles with this theme.{" "}
              <Link href={href(tab, null)} className="text-sky-400 hover:underline">
                Show all themes
              </Link>
            </>
          ) : tab === "due" ? (
            <>
              Nothing due right now. Come back later, or{" "}
              <Link href={href("solved", null)} className="text-sky-400 hover:underline">
                replay solved puzzles
              </Link>
              .
            </>
          ) : tab === "solved" ? (
            <>
              No solved puzzles yet.{" "}
              <Link href={href("due", null)} className="text-sky-400 hover:underline">
                Start with the due ones
              </Link>
              .
            </>
          ) : (
            "No puzzles match."
          )}
        </div>
      ) : (
        <PuzzleTrainer
          key={`${tab}-${motif ?? "all"}`}
          mode={tab}
          puzzles={session}
          due={tab === "due" ? dueForMotif : counts.due}
          motifLabels={MOTIF_LABELS}
        />
      )}
    </div>
  );
}

function Header() {
  return (
    <div className="flex items-center justify-between">
      <h1 className="text-2xl font-bold">Puzzles</h1>
      <nav className="flex gap-4 text-sm">
        <Link href="/insights" className="text-sky-400 hover:underline">
          Insights
        </Link>
        <Link href="/games" className="text-sky-400 hover:underline">
          Games
        </Link>
        <Link href="/dashboard" className="text-sky-400 hover:underline">
          Dashboard
        </Link>
      </nav>
    </div>
  );
}
