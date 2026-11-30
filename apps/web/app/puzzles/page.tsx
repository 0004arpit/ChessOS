import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { MOTIF_LABELS, TACTIC_MOTIFS, type TacticMotif } from "@chessos/core";
import { createClient } from "@/lib/supabase/server";
import { fetchAllPages } from "@/lib/supabase/pages";
import type { TrainerPuzzle } from "@/lib/puzzles/trainer";
import { PuzzleTrainer } from "./PuzzleTrainer";

export const metadata: Metadata = { title: "Puzzles · ChessOS" };

/** Puzzles handed to the trainer per page load. */
const SESSION_SIZE = 20;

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

  const rawMotif = (await searchParams).motif;
  const motifParam = Array.isArray(rawMotif) ? rawMotif[0] : rawMotif;
  const motif = (TACTIC_MOTIFS as readonly string[]).includes(motifParam ?? "") ? (motifParam as TacticMotif) : null;

  // RLS (own rows only) plus an explicit user_id filter on every query.
  let puzzles;
  let reviews;
  try {
    [puzzles, reviews] = await Promise.all([
      fetchAllPages((from, to) =>
        supabase
          .from("puzzles")
          .select("id, game_id, ply, fen, setup_move, solution, motif, played_move, win_swing, created_at")
          .eq("user_id", uid)
          .order("id")
          .range(from, to),
      ),
      fetchAllPages((from, to) =>
        supabase.from("puzzle_reviews").select("puzzle_id, due_at").eq("user_id", uid).order("puzzle_id").range(from, to),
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
  const dueAt = new Map(reviews.map((r) => [r.puzzle_id, Date.parse(r.due_at)]));
  const isDue = (id: string) => !dueAt.has(id) || dueAt.get(id)! <= now;
  const dueAll = puzzles.filter((p) => isDue(p.id));
  const motifCounts = new Map<string, number>();
  for (const p of dueAll) if (p.motif) motifCounts.set(p.motif, (motifCounts.get(p.motif) ?? 0) + 1);

  // Overdue reviews first (oldest due date first), then new puzzles (newest first).
  const due = dueAll
    .filter((p) => !motif || p.motif === motif)
    .sort((a, b) => {
      const da = dueAt.get(a.id);
      const db = dueAt.get(b.id);
      if (da !== undefined && db !== undefined) return da - db;
      if (da !== undefined) return -1;
      if (db !== undefined) return 1;
      return b.created_at.localeCompare(a.created_at) || a.ply - b.ply;
    });
  const session: TrainerPuzzle[] = due.slice(0, SESSION_SIZE).map((p) => ({
    id: p.id,
    gameId: p.game_id,
    ply: p.ply,
    fen: p.fen,
    setupMove: p.setup_move,
    solution: p.solution,
    motif: p.motif,
    playedMove: p.played_move,
    winSwing: p.win_swing,
    isNew: !dueAt.has(p.id),
  }));

  const chip = (active: boolean) =>
    `rounded-full border px-3 py-1 text-xs ${active ? "border-sky-500 bg-sky-500/10 text-sky-200" : "border-neutral-700 text-neutral-400 hover:bg-neutral-800"}`;

  return (
    <div className="space-y-6">
      <Header />
      <p className="text-sm text-neutral-400" data-testid="puzzle-summary">
        {puzzles.length} puzzle{puzzles.length === 1 ? "" : "s"} from your own games · {dueAll.length} due now. Solved
        puzzles come back after 1, 6, then more days; failed ones come back tomorrow.
      </p>

      {motifCounts.size > 0 && (
        <nav className="flex flex-wrap gap-2" aria-label="Filter by theme">
          <Link href="/puzzles" className={chip(!motif)}>
            All ({dueAll.length})
          </Link>
          {[...motifCounts.entries()]
            .sort((a, b) => b[1] - a[1])
            .map(([m, n]) => (
              <Link key={m} href={`/puzzles?motif=${m}`} className={chip(motif === m)} data-testid={`motif-${m}`}>
                {MOTIF_LABELS[m as TacticMotif] ?? m} ({n})
              </Link>
            ))}
        </nav>
      )}

      {session.length === 0 ? (
        <p className="rounded-lg border border-neutral-800 p-5 text-sm text-neutral-400" data-testid="puzzles-empty">
          {puzzles.length === 0 ? (
            <>
              No puzzles yet. They are made from your mistakes and blunders when you{" "}
              <Link href="/games" className="text-sky-400 hover:underline">
                analyze a game
              </Link>
              .
            </>
          ) : (
            "Nothing due right now. Come back later, or analyze more games."
          )}
        </p>
      ) : (
        <PuzzleTrainer key={motif ?? "all"} puzzles={session} due={due.length} />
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
