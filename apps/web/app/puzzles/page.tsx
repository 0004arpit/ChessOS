import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { MOTIF_LABELS, TACTIC_MOTIFS, type TacticMotif, explainPuzzle } from "@chessos/core";
import { createClient } from "@/lib/supabase/server";
import { fetchAllPages } from "@/lib/supabase/pages";
import type { PuzzleStatus, PuzzleTab, ReviewOutcome, TrainerPuzzle } from "@/lib/puzzles/trainer";
import { PuzzleTrainer } from "./PuzzleTrainer";

export const metadata: Metadata = { title: "Puzzles · ChessOS" };

/** Puzzles handed to the trainer per page load on the Due tab. */
const SESSION_SIZE = 20;
/** Puzzles listed on the Solved / All tabs. */
const BROWSE_LIMIT = 100;

const TABS: { value: PuzzleTab; label: string }[] = [
  { value: "due", label: "Due" },
  { value: "solved", label: "Solved" },
  { value: "all", label: "All" },
];

interface ReviewRow {
  puzzle_id: string;
  due_at: string;
  reps: number;
  last_outcome: string | null;
  last_review_at: string | null;
  interval_days: number;
  ease_factor: number;
}

const OUTCOMES: readonly string[] = ["solved", "hint", "failed"];

export default async function PuzzlesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=/puzzles");
  const uid = user.id;

  const sp = await searchParams;
  const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  const rawStatus = first(sp.status);
  const tab: PuzzleTab = rawStatus === "solved" || rawStatus === "all" ? rawStatus : "due";
  const rawMotif = first(sp.motif);
  const motif = (TACTIC_MOTIFS as readonly string[]).includes(rawMotif ?? "") ? (rawMotif as TacticMotif) : null;

  // RLS (own rows only) plus an explicit user_id filter on every query.
  let puzzles;
  let reviews: ReviewRow[];
  let games;
  try {
    [puzzles, reviews, games] = await Promise.all([
      fetchAllPages((from, to) =>
        supabase
          .from("puzzles")
          .select("id, game_id, ply, fen, setup_move, solution, motif, played_move, win_swing, created_at")
          .eq("user_id", uid)
          .order("id")
          .range(from, to),
      ),
      fetchAllPages((from, to) =>
        supabase
          .from("puzzle_reviews")
          .select("puzzle_id, due_at, reps, last_outcome, last_review_at, interval_days, ease_factor")
          .eq("user_id", uid)
          .order("puzzle_id")
          .range(from, to),
      ),
      fetchAllPages((from, to) =>
        supabase
          .from("games")
          .select("id, user_color, white_username, black_username, played_at")
          .eq("user_id", uid)
          .order("id")
          .range(from, to),
      ),
    ]);
  } catch (err) {
    console.error("[puzzles]", err instanceof Error ? err.message : err);
    return (
      <div className="space-y-4">
        <Header />
        <p className="text-red-400">Could not load your puzzles. Try again in a moment.</p>
      </div>
    );
  }

  const now = Date.now();
  const reviewById = new Map(reviews.map((r) => [r.puzzle_id, r]));
  const gameById = new Map(games.map((g) => [g.id, g]));
  const dueMsOf = (id: string) => {
    const r = reviewById.get(id);
    return r ? Date.parse(r.due_at) : Number.NaN;
  };
  const isDue = (id: string) => {
    const r = reviewById.get(id);
    const ms = dueMsOf(id);
    return !r || !Number.isFinite(ms) || ms <= now;
  };
  const isSolvedHistory = (r: ReviewRow | undefined) =>
    Boolean(r && (r.last_outcome === "solved" || r.last_outcome === "hint" || r.reps > 0));
  const statusOf = (id: string): PuzzleStatus => {
    if (reviewById.get(id)?.last_outcome === "failed") return "failed";
    return isDue(id) ? "due" : "solved";
  };
  const lastReviewMs = (id: string) => {
    const r = reviewById.get(id);
    const a = r?.last_review_at ? Date.parse(r.last_review_at) : Number.NaN;
    if (Number.isFinite(a)) return a;
    const d = dueMsOf(id);
    return Number.isFinite(d) ? d : Number.NEGATIVE_INFINITY;
  };
  type Row = (typeof puzzles)[number];
  const newestFirst = (a: Row, b: Row) => b.created_at.localeCompare(a.created_at) || a.ply - b.ply;

  const dueAll = puzzles.filter((p) => isDue(p.id));
  const solvedAll = puzzles.filter((p) => isSolvedHistory(reviewById.get(p.id)));
  const inTab: Row[] = tab === "due" ? dueAll : tab === "solved" ? solvedAll : puzzles;

  const motifCounts = new Map<string, number>();
  for (const p of inTab) if (p.motif) motifCounts.set(p.motif, (motifCounts.get(p.motif) ?? 0) + 1);

  const filtered = inTab.filter((p) => !motif || p.motif === motif);
  let selected: Row[];
  if (tab === "due") {
    // Overdue reviews first (oldest due date first), then new puzzles (newest first).
    selected = [...filtered]
      .sort((a, b) => {
        const ra = reviewById.has(a.id);
        const rb = reviewById.has(b.id);
        if (ra && rb) return dueMsOf(a.id) - dueMsOf(b.id);
        if (ra) return -1;
        if (rb) return 1;
        return newestFirst(a, b);
      })
      .slice(0, SESSION_SIZE);
  } else if (tab === "solved") {
    selected = [...filtered].sort((a, b) => lastReviewMs(b.id) - lastReviewMs(a.id) || newestFirst(a, b)).slice(0, BROWSE_LIMIT);
  } else {
    selected = [...filtered].sort(newestFirst).slice(0, BROWSE_LIMIT);
  }

  // Explanations are computed here, on the server: the engine never ships to the browser.
  const session: TrainerPuzzle[] = selected.map((p) => {
    const r = reviewById.get(p.id);
    const g = gameById.get(p.game_id);
    const opponent = g ? ((g.user_color === "white" ? g.black_username : g.white_username) ?? null) : null;
    return {
      id: p.id,
      gameId: p.game_id,
      ply: p.ply,
      fen: p.fen,
      setupMove: p.setup_move,
      solution: p.solution,
      motif: p.motif,
      playedMove: p.played_move,
      winSwing: p.win_swing,
      isNew: !r,
      isDue: isDue(p.id),
      status: statusOf(p.id),
      lastOutcome: r && r.last_outcome && OUTCOMES.includes(r.last_outcome) ? (r.last_outcome as ReviewOutcome) : null,
      reps: r?.reps ?? 0,
      nextDueAt: r?.due_at ?? null,
      lastReviewAt: r?.last_review_at ?? null,
      opponent,
      playedAt: g?.played_at ?? null,
      explanation: explainPuzzle({
        fen: p.fen,
        setupMove: p.setup_move,
        solution: p.solution,
        playedMove: p.played_move,
        motif: p.motif,
        winSwing: p.win_swing,
      }),
    };
  });

  const counts: Record<PuzzleTab, number> = { due: dueAll.length, solved: solvedAll.length, all: puzzles.length };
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
        {puzzles.length} puzzle{puzzles.length === 1 ? "" : "s"} from your own games · {dueAll.length} due now. Solved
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
            All themes ({inTab.length})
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
          {puzzles.length === 0 ? (
            <>
              No puzzles yet. They are made from your mistakes and blunders when you{" "}
              <Link href="/games" className="text-sky-400 hover:underline">
                analyze a game
              </Link>
              .
            </>
          ) : motif && inTab.length > 0 ? (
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
          due={tab === "due" ? filtered.length : dueAll.length}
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
