import type { Metadata } from "next";
import Link from "next/link";
import {
  type InsightExampleRow,
  type InsightOpeningRow,
  type InsightOverallRow,
  buildInsights,
  EXAMPLES_PER_MOTIF,
  MIN_OPENING_GAMES,
} from "@/lib/insights/build";
import { BetaBadge } from "@/components/BetaBadge";
import { requirePageSession } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Insights · Chessus" };

const pct = (n: number | null, digits = 1) => (n === null ? "—" : `${n.toFixed(digits)}%`);
const num = (n: number | null, digits = 0) => (n === null ? "—" : n.toFixed(digits));

const CONFIDENCE_STYLE = {
  low: "text-fg-tertiary",
  medium: "text-fg",
  high: "text-fg",
} as const;

export default async function InsightsPage() {
  const { supabase, user } = await requirePageSession("/insights");
  const uid = user.id;

  // One parallel batch. The SQL functions aggregate in the database (they run as the user, under
  // RLS, and filter on auth.uid() themselves); weakness_scores is a handful of rows per user.
  let data;
  try {
    const [overall, examples, openings, weaknesses] = await Promise.all([
      supabase.rpc("insights_overall").maybeSingle(),
      supabase.rpc("insights_examples", { p_per_motif: EXAMPLES_PER_MOTIF }),
      supabase.rpc("insights_openings"),
      supabase
        .from("weakness_scores")
        .select("motif, opportunities, misses, events, found, severity, shrunk_score, confidence")
        .eq("user_id", uid)
        .order("motif"),
    ]);
    for (const r of [overall, examples, openings, weaknesses]) if (r.error) throw new Error(r.error.message);
    data = buildInsights({
      // The generated types mark SQL results non-null; avg() over no rows is null, hence the casts.
      overall: (overall.data as InsightOverallRow | null) ?? null,
      examples: (examples.data ?? []) as InsightExampleRow[],
      openings: (openings.data ?? []) as InsightOpeningRow[],
      weaknesses: weaknesses.data ?? [],
    });
  } catch (err) {
    console.error("[insights]", err instanceof Error ? err.message : err);
    return (
      <div className="space-y-4">
        <Header />
        <p className="text-status-danger">Could not load your insights. Try again in a moment.</p>
      </div>
    );
  }
  const { overall, weaknesses, openings } = data;

  return (
    <div className="space-y-12">
      <Header />

      {overall.analyzed === 0 ? (
        <p className="max-w-prose text-body text-fg-secondary" data-testid="insights-empty">
          No analyzed games yet. Open a game from{" "}
          <Link href="/games" className="text-fg underline decoration-border-control underline-offset-4 hover:decoration-fg">
            your games
          </Link>{" "}
          and click Analyze. Your accuracy, weaknesses and openings show up here.
        </p>
      ) : null}

      <section className="space-y-3" data-testid="overall-stats">
        <h2 className="text-h2">Overall</h2>
        <div className="grid grid-cols-4 divide-x divide-border border-y border-border">
          <Stat label="Analyzed games" value={`${overall.analyzed} / ${overall.games}`} testId="stat-analyzed" />
          <Stat label="Accuracy as White" value={pct(overall.accuracyAsWhite)} testId="stat-acc-white" />
          <Stat label="Accuracy as Black" value={pct(overall.accuracyAsBlack)} testId="stat-acc-black" />
          <Stat label="Average ACPL" value={num(overall.acpl)} testId="stat-acpl" />
        </div>
        <div className="grid grid-cols-4 divide-x divide-border border-b border-border">
          {(
            [
              ["blunder", "Blunders", "??", "text-move-blunder"],
              ["mistake", "Mistakes", "?", "text-move-mistake"],
              ["inaccuracy", "Inaccuracies", "?!", "text-move-inaccuracy"],
            ] as const
          ).map(([k, label, glyph, cls]) => (
            <div key={k} className="flex flex-col gap-1 px-6 py-5 first:pl-0" data-testid={`rate-${k}`}>
              <div className="text-label text-fg-secondary">
                {label} <span className={`font-mono ${cls}`}>{glyph}</span>
              </div>
              <div className="text-kpi tabular-nums">
                {num(overall.rates[k].perGame, 2)}
                <span className="text-h3 text-fg-tertiary"> / game</span>
              </div>
              <div className="font-mono text-caption tabular-nums text-fg-tertiary">{pct(overall.rates[k].per100)} of your moves</div>
            </div>
          ))}
        </div>
        <p className="text-caption text-fg-tertiary">
          Accuracy uses Lichess&apos;s formula (volatility-weighted and harmonic mean). Book moves are not scored.
          {overall.moves > 0 && ` Based on ${overall.moves.toLocaleString("en-US")} of your moves.`}
        </p>
      </section>

      <section className="space-y-3" data-testid="weaknesses">
        <h2 className="text-h2">Top weaknesses</h2>
        {weaknesses.length === 0 ? (
          <p className="text-body-sm text-fg-tertiary">Nothing recurring yet. Analyze more games to build your profile.</p>
        ) : (
          <ol className="border-t border-border">
            {weaknesses.map((w, i) => (
              <li key={w.motif} className="space-y-3 border-b border-border py-4" data-testid={`weakness-${w.motif}`}>
                <div className="flex items-baseline gap-3">
                  <span className="font-mono text-caption tabular-nums text-fg-tertiary">{i + 1}.</span>
                  <span className="text-h3">
                    {w.label}
                    <BetaBadge motif={w.motif} />
                  </span>
                  <span className="text-body-sm text-fg-secondary">
                    in {w.games} of {w.opportunities} games · {w.events} time{w.events === 1 ? "" : "s"}
                    {w.severity !== null && ` · avg swing ${w.severity.toFixed(0)}%`}
                    {w.found > 0 && <span> · found it yourself {w.found}×</span>}
                  </span>
                  <span className={`ml-auto text-caption ${CONFIDENCE_STYLE[w.confidence]}`}>{w.confidence} confidence</span>
                  <Link href={`/puzzles?motif=${w.motif}`} className="text-label text-fg-secondary hover:text-fg">
                    Practice →
                  </Link>
                </div>
                <div className="flex items-center gap-3">
                  <div className="h-1.5 flex-1 rounded-control bg-surface-hover" aria-hidden>
                    <div className="h-1.5 rounded-control bg-fg-secondary" style={{ width: `${Math.round((w.score ?? 0) * 100)}%` }} />
                  </div>
                  <span className="w-24 text-right font-mono text-caption tabular-nums text-fg-tertiary">
                    score {((w.score ?? 0) * 100).toFixed(0)}%
                  </span>
                </div>
                {w.examples.length > 0 && (
                  <ul className="flex flex-wrap gap-2 text-caption">
                    {w.examples.map((e) => (
                      <li key={`${e.gameId}:${e.ply}`}>
                        <Link
                          href={`/games/${e.gameId}?ply=${e.ply}&from=insights`}
                          className="inline-block rounded-control border border-border px-2 py-1 text-fg-secondary hover:bg-surface-hover hover:text-fg"
                          data-testid="weakness-example"
                        >
                          vs {e.opponent} · move {Math.ceil(e.ply / 2)} · {e.role} · −{e.swing.toFixed(0)}%
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ol>
        )}
      </section>

      <section className="space-y-3" data-testid="openings">
        <h2 className="text-h2">Opening performance</h2>
        {openings.length === 0 ? (
          <p className="text-body-sm text-fg-tertiary">No games yet.</p>
        ) : (
          <>
            <div className="overflow-hidden rounded-container border border-border">
            <table className="w-full text-body-sm">
              <caption className="sr-only">Results and accuracy by opening</caption>
              <thead className="bg-surface">
                <tr className="text-left text-label text-fg-secondary">
                  <th scope="col" className="px-3 py-2 font-medium">Opening</th>
                  <th scope="col" className="px-3 py-2 font-medium">As</th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">Games</th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">Win / draw / loss</th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">Score %</th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">Accuracy %</th>
                </tr>
              </thead>
              <tbody className="font-mono tabular-nums">
                {openings.map((o) => (
                  <tr key={o.key} className="border-t border-border" data-testid="opening-row">
                    <td className="px-3 py-2 font-sans">
                      {o.eco && <span className="mr-2 font-mono text-caption text-fg-tertiary">{o.eco}</span>}
                      {o.name}
                    </td>
                    <td className="px-3 font-sans capitalize text-fg-secondary">{o.color}</td>
                    <td className="px-3 text-right">{o.games}</td>
                    <td className="px-3 text-right">
                      <span className="text-result-win">{o.wins}</span> <span className="text-fg-tertiary">/</span>{" "}
                      <span className="text-result-draw">{o.draws}</span> <span className="text-fg-tertiary">/</span>{" "}
                      <span className="text-result-loss">{o.losses}</span>
                    </td>
                    <td className="px-3 text-right">{pct(o.score, 0)}</td>
                    <td className="px-3 text-right">
                      {pct(o.accuracy)}
                      {o.analyzed > 0 && o.analyzed < o.games && (
                        <span className="ml-1 text-caption text-fg-tertiary">({o.analyzed})</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
            <p className="max-w-prose text-caption text-fg-tertiary">
              Most-played openings first (at least {MIN_OPENING_GAMES} games when you have enough). Accuracy covers
              analyzed games only; the number in brackets is how many.
            </p>
          </>
        )}
      </section>
    </div>
  );
}

function Header() {
  return (
    <div className="flex items-baseline justify-between">
      <h1 className="text-h1">Insights</h1>
      <Link href="/puzzles" className="text-label text-fg-secondary hover:text-fg" data-testid="puzzles-link">
        Train puzzles →
      </Link>
    </div>
  );
}

function Stat({ label, value, testId }: { label: string; value: string; testId: string }) {
  return (
    <div className="flex flex-col gap-1 px-6 py-5 first:pl-0">
      <div className="text-label text-fg-secondary">{label}</div>
      <div className="text-kpi tabular-nums" data-testid={testId}>
        {value}
      </div>
    </div>
  );
}
