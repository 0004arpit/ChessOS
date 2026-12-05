import type { Metadata } from "next";
import Link from "next/link";
import { MOTIF_LABELS, type TacticMotif } from "@chessus/core";
import { BetaBadge } from "@/components/BetaBadge";
import { ResultBadge, StatusBadge } from "@/components/badges";
import { requirePageSession } from "@/lib/auth/session";
import { loadOverview } from "@/lib/data/overview";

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
    <div className="space-y-12">
      <header className="space-y-1">
        <h1 className="text-h1">Dashboard</h1>
        <p className="text-body-sm text-fg-tertiary" data-testid="email">
          {user.email ?? "—"} · <span data-testid="role">{overview.role ?? "—"}</span>
        </p>
      </header>
      {overviewErr && <p className="text-body-sm text-status-danger">Could not load your profile: {overviewErr}</p>}

      {/* KPI row: label above value, separated by hairlines, no boxes (DESIGN.md §6 "Stat"). */}
      <section className="grid grid-cols-12 divide-x divide-border border-y border-border" aria-label="Summary" data-testid="stat-cards">
        <Stat label="Games stored" testId="stat-games">
          {games.toLocaleString("en-US")}
          <span className="text-h3 text-fg-tertiary">
            {" / "}
            <span data-testid="quota">{quota.toLocaleString("en-US")}</span>
          </span>
        </Stat>
        <Stat label="Analyzed games" testId="stat-analyzed">
          {analyzed.toLocaleString("en-US")}
          {games > 0 && <span className="text-h3 text-fg-tertiary"> ({Math.round((analyzed / games) * 100)}%)</span>}
        </Stat>
        <Stat label="Accuracy, White / Black" testId="stat-accuracy">
          {accuracyRows ? (
            <>
              {pct(accuracyRows.white)} <span className="text-fg-tertiary">/</span> {pct(accuracyRows.black)}
            </>
          ) : (
            "—"
          )}
        </Stat>
        <Stat
          label="Puzzles due now"
          testId="stat-due"
          action={
            <Link
              href="/puzzles"
              className={
                due > 0
                  ? "inline-flex h-8 items-center rounded-control bg-fg px-3 text-label text-canvas hover:opacity-90"
                  : "text-label text-fg-secondary hover:text-fg"
              }
              data-testid="puzzles-link"
            >
              {due > 0 ? "Train now" : "Open puzzles"}
            </Link>
          }
        >
          {due}
        </Stat>
      </section>

      {games === 0 ? (
        <section className="max-w-prose space-y-3" data-testid="dashboard-empty">
          <h2 className="text-h2">Import your first games</h2>
          <p className="text-body text-fg-secondary">
            Import your Chess.com games or upload a PGN, then analyze them to get your accuracy, weaknesses and
            personal puzzles.
          </p>
          <Link
            href="/games"
            className="inline-flex h-8 items-center rounded-control bg-fg px-3 text-label text-canvas hover:opacity-90"
            data-testid="games-link"
          >
            Import games
          </Link>
        </section>
      ) : (
        <div className="grid grid-cols-12 gap-6">
          {/* ---- recent games ---- */}
          <section className="col-span-8 space-y-4" aria-labelledby="recent-title" data-testid="recent-games">
            <div className="flex items-baseline justify-between">
              <h2 id="recent-title" className="text-h2">
                Recent games
              </h2>
              <Link href="/games" className="text-label text-fg-secondary hover:text-fg" data-testid="games-link">
                All games, import and analyze →
              </Link>
            </div>
            <div className="overflow-hidden rounded-container border border-border">
              <table className="w-full text-body-sm">
                <caption className="sr-only">Your five most recent games</caption>
                <thead className="bg-surface text-label text-fg-secondary">
                  <tr>
                    <th scope="col" className="px-3 py-2 text-left font-medium">Date</th>
                    <th scope="col" className="px-3 py-2 text-left font-medium">Opponent</th>
                    <th scope="col" className="px-3 py-2 text-left font-medium">Result</th>
                    <th scope="col" className="px-3 py-2 text-left font-medium">Opening</th>
                    <th scope="col" className="px-3 py-2 text-right font-medium">Analysis</th>
                  </tr>
                </thead>
                <tbody>
                  {(recent ?? []).map((g) => {
                    const opponent = (g.user_color === "white" ? g.black_username : g.white_username) ?? "Opponent";
                    return (
                      <tr key={g.id} className="h-10 border-t border-border hover:bg-surface-hover" data-testid="recent-game">
                        <td className="px-3 font-mono tabular-nums text-fg-tertiary">{g.played_at.slice(0, 10)}</td>
                        <td className="max-w-40 truncate px-3">
                          <Link href={`/games/${g.id}`} className="text-fg hover:underline">
                            {opponent}
                          </Link>
                        </td>
                        <td className="px-3">
                          <ResultBadge result={g.result} />
                        </td>
                        <td className="max-w-64 truncate px-3 text-fg-secondary">
                          {g.eco && <span className="mr-1.5 font-mono text-fg-tertiary">{g.eco}</span>}
                          {g.opening ?? g.time_class}
                        </td>
                        <td className="px-3 text-right">
                          <StatusBadge status={g.analysis_status} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          {/* ---- weaknesses ---- */}
          <section className="col-span-4 space-y-4" aria-labelledby="weak-title" data-testid="top-weaknesses">
            <div className="flex items-baseline justify-between">
              <h2 id="weak-title" className="text-h2">
                Top weaknesses
              </h2>
              <Link href="/insights" className="text-label text-fg-secondary hover:text-fg" data-testid="insights-link">
                All insights →
              </Link>
            </div>
            {weaknesses && weaknesses.length > 0 ? (
              <ol className="border-t border-border">
                {weaknesses.map((w) => (
                  <li key={w.motif} className="space-y-1 border-b border-border py-3" data-testid={`dash-weakness-${w.motif}`}>
                    <div className="flex items-baseline gap-2">
                      <span className="text-body-sm font-medium text-fg">
                        {MOTIF_LABELS[w.motif as TacticMotif] ?? w.motif}
                        <BetaBadge motif={w.motif} />
                      </span>
                      <Link href={`/puzzles?motif=${w.motif}`} className="ml-auto text-label text-fg-secondary hover:text-fg">
                        Practice →
                      </Link>
                    </div>
                    <p className="text-caption text-fg-tertiary">
                      Missed in <span className="font-mono tabular-nums">{w.misses}</span> of{" "}
                      <span className="font-mono tabular-nums">{w.opportunities}</span> games · {w.confidence} confidence
                    </p>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="text-body-sm text-fg-tertiary">
                {analyzed === 0 ? "Analyze a few games to see your weaknesses." : "No recurring weaknesses yet."}
              </p>
            )}
          </section>
        </div>
      )}
    </div>
  );
}

function Stat({
  label,
  testId,
  action,
  children,
}: {
  label: string;
  testId: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="col-span-3 flex flex-col gap-1 px-6 py-5 first:pl-0">
      <div className="text-label text-fg-secondary">{label}</div>
      <div className="text-kpi tabular-nums" data-testid={testId}>
        {children}
      </div>
      {action && <div className="pt-2">{action}</div>}
    </div>
  );
}
