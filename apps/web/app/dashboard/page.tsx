import type { Metadata } from "next";
import Link from "next/link";
import { MOTIF_LABELS, type TacticMotif } from "@chessus/core";
import { BetaBadge } from "@/components/BetaBadge";
import { ResultBadge, StatusBadge } from "@/components/badges";
import { requirePageSession } from "@/lib/auth/session";
import { loadOverview } from "@/lib/data/overview";
import { signOut } from "./actions";

export const metadata: Metadata = { title: "Dashboard · Chessus" };

const pct = (n: number | null) => (n === null ? "—" : `${n.toFixed(1)}%`);

export default async function DashboardPage() {
  const { supabase, user } = await requirePageSession("/dashboard");
  const uid = user.id;

  // One parallel batch, all as the user (RLS) and scoped to their id explicitly. The counters come
  // from the user_overview() SQL function instead of 5 counts plus a scan of every analysis.
  const [{ overview, error: overviewErr }, { data: weaknesses }, { data: recent }] = await Promise.all([
    loadOverview(supabase),
    supabase
      .from("weakness_scores")
      .select("motif, misses, opportunities, shrunk_score, confidence")
      .eq("user_id", uid)
      .gt("misses", 0)
      .order("shrunk_score", { ascending: false })
      .order("motif")
      .limit(3),
    supabase
      .from("games")
      .select("id, played_at, user_color, result, white_username, black_username, opening, eco, analysis_status, time_class")
      .eq("user_id", uid)
      .order("played_at", { ascending: false })
      .limit(5),
  ]);

  const quota = overview.quota;
  const games = overview.games;
  const analyzed = overview.analyzed;
  const due = overview.puzzlesDue;
  // Same display as before: "— / —" with no analyzed games, a bare "—" only when loading failed.
  const accuracyRows = overviewErr ? null : { white: overview.accuracyWhite, black: overview.accuracyBlack };

  return (
    <div className="mx-auto mt-6 max-w-5xl space-y-8">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">Dashboard</h1>
          <p className="text-sm text-neutral-500" data-testid="email">
            {user.email ?? "—"} · <span data-testid="role">{overview.role ?? "—"}</span>
          </p>
        </div>
        <form action={signOut}>
          <button type="submit" className="rounded border border-neutral-600 px-4 py-2 text-sm hover:bg-neutral-900">
            Sign out
          </button>
        </form>
      </div>
      {overviewErr && <p className="text-sm text-red-400">Could not load your profile: {overviewErr}</p>}

      {/* ---- stat cards ---- */}
      <section className="grid grid-cols-4 gap-4" data-testid="stat-cards">
        <Card label="Games stored" testId="stat-games">
          {games.toLocaleString("en-US")}{" "}
          <span className="text-base text-neutral-500">
            / <span data-testid="quota">{quota.toLocaleString("en-US")}</span>
          </span>
        </Card>
        <Card label="Analyzed games" testId="stat-analyzed">
          {analyzed.toLocaleString("en-US")}
          {games > 0 && <span className="text-base text-neutral-500"> ({Math.round((analyzed / games) * 100)}%)</span>}
        </Card>
        <Card label="Accuracy (White / Black)" testId="stat-accuracy">
          {accuracyRows ? (
            <>
              {pct(accuracyRows.white)} <span className="text-neutral-500">/</span> {pct(accuracyRows.black)}
            </>
          ) : (
            "—"
          )}
        </Card>
        <div className="flex flex-col justify-between rounded-lg border border-sky-700/50 bg-sky-500/5 p-4">
          <div>
            <div className="text-xs text-neutral-400">Puzzles due now</div>
            <div className="mt-1 text-2xl font-semibold tabular-nums" data-testid="stat-due">
              {due}
            </div>
          </div>
          <Link
            href="/puzzles"
            className={`mt-2 rounded px-3 py-1.5 text-center text-sm font-medium ${due > 0 ? "bg-sky-600 hover:bg-sky-500" : "border border-neutral-700 text-neutral-400 hover:bg-neutral-900"}`}
            data-testid="puzzles-link"
          >
            {due > 0 ? "Train now →" : "Puzzles →"}
          </Link>
        </div>
      </section>

      {games === 0 ? (
        <section className="rounded-lg border border-neutral-800 p-6 text-sm" data-testid="dashboard-empty">
          <p className="text-base font-semibold">Welcome to Chessus.</p>
          <p className="mt-1 text-neutral-400">
            Start by importing your Chess.com games or uploading a PGN. Then analyze them to get your accuracy, weaknesses
            and personal puzzles.
          </p>
          <Link href="/games" className="mt-3 inline-block rounded bg-sky-600 px-4 py-2 text-sm font-medium hover:bg-sky-500" data-testid="games-link">
            Import games →
          </Link>
        </section>
      ) : (
        <div className="grid grid-cols-5 gap-6">
          {/* ---- weaknesses ---- */}
          <section className="col-span-2 space-y-3" data-testid="top-weaknesses">
            <div className="flex items-baseline justify-between">
              <h2 className="text-lg font-semibold">Top weaknesses</h2>
              <Link href="/insights" className="text-sm text-sky-400 hover:underline" data-testid="insights-link">
                View all →
              </Link>
            </div>
            {weaknesses && weaknesses.length > 0 ? (
              <ol className="space-y-2">
                {weaknesses.map((w, i) => (
                  <li key={w.motif} className="rounded-lg border border-neutral-800 p-3" data-testid={`dash-weakness-${w.motif}`}>
                    <div className="flex items-baseline gap-2">
                      <span className="text-neutral-500">{i + 1}.</span>
                      <span className="font-medium">
                        {MOTIF_LABELS[w.motif as TacticMotif] ?? w.motif}
                        <BetaBadge motif={w.motif} />
                      </span>
                      <Link href={`/puzzles?motif=${w.motif}`} className="ml-auto text-xs text-sky-400 hover:underline">
                        Practice →
                      </Link>
                    </div>
                    <p className="text-xs text-neutral-500">
                      in {w.misses} of {w.opportunities} games · {w.confidence} confidence
                    </p>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="rounded-lg border border-neutral-800 p-4 text-sm text-neutral-500">
                {analyzed === 0 ? "Analyze a few games to see your weaknesses." : "No recurring weaknesses yet."}
              </p>
            )}
          </section>

          {/* ---- recent games ---- */}
          <section className="col-span-3 space-y-3" data-testid="recent-games">
            <div className="flex items-baseline justify-between">
              <h2 className="text-lg font-semibold">Recent games</h2>
              <div className="flex gap-4 text-sm">
                <Link href="/games" className="text-sky-400 hover:underline" data-testid="games-link">
                  Import / Batch analyze →
                </Link>
              </div>
            </div>
            <ul className="divide-y divide-neutral-800 rounded-lg border border-neutral-800">
              {(recent ?? []).map((g) => {
                const opponent = (g.user_color === "white" ? g.black_username : g.white_username) ?? "Opponent";
                return (
                  <li key={g.id}>
                    <Link href={`/games/${g.id}`} className="flex items-center gap-3 px-3 py-2 text-sm hover:bg-neutral-900" data-testid="recent-game">
                      <span className="w-20 shrink-0 text-xs text-neutral-500">{g.played_at.slice(0, 10)}</span>
                      <span className="w-32 shrink-0 truncate font-medium">vs {opponent}</span>
                      <ResultBadge result={g.result} />
                      <span className="min-w-0 flex-1 truncate text-xs text-neutral-400">
                        {g.eco && <span className="mr-1 font-mono text-neutral-500">{g.eco}</span>}
                        {g.opening ?? g.time_class}
                      </span>
                      <StatusBadge status={g.analysis_status} />
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        </div>
      )}
    </div>
  );
}

function Card({ label, testId, children }: { label: string; testId: string; children: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-neutral-800 p-4">
      <div className="text-xs text-neutral-400">{label}</div>
      <div className="mt-1 text-2xl font-semibold tabular-nums" data-testid={testId}>
        {children}
      </div>
    </div>
  );
}
