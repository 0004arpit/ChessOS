import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { buildInsights, MIN_OPENING_GAMES } from "@/lib/insights/build";
import { BetaBadge } from "@/components/BetaBadge";
import { createClient } from "@/lib/supabase/server";
import { fetchAllPages } from "@/lib/supabase/pages";

export const metadata: Metadata = { title: "Insights · Chessus" };

const pct = (n: number | null, digits = 1) => (n === null ? "—" : `${n.toFixed(digits)}%`);
const num = (n: number | null, digits = 0) => (n === null ? "—" : n.toFixed(digits));

const CONFIDENCE_STYLE = {
  low: "text-neutral-500",
  medium: "text-sky-300",
  high: "text-emerald-300",
} as const;

export default async function InsightsPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=/insights");
  const uid = user.id;

  // Every query runs as the user (RLS) and is also scoped to their id explicitly.
  let data;
  try {
    const [games, analyses, events, weaknesses] = await Promise.all([
      fetchAllPages((from, to) =>
        supabase
          .from("games")
          .select("id, played_at, user_color, result, eco, opening, white_username, black_username")
          .eq("user_id", uid)
          .order("id")
          .range(from, to),
      ),
      fetchAllPages((from, to) =>
        supabase
          .from("game_analysis")
          .select("game_id, accuracy_white, accuracy_black, summary")
          .eq("user_id", uid)
          .order("game_id")
          .range(from, to),
      ),
      fetchAllPages((from, to) =>
        supabase
          .from("tactic_events")
          .select("game_id, ply, motif, role, eval_swing")
          .eq("user_id", uid)
          .order("id")
          .range(from, to),
      ),
      fetchAllPages((from, to) =>
        supabase
          .from("weakness_scores")
          .select("motif, opportunities, misses, events, found, severity, shrunk_score, confidence")
          .eq("user_id", uid)
          .order("motif")
          .range(from, to),
      ),
    ]);
    data = buildInsights({ games, analyses, events, weaknesses });
  } catch (err) {
    console.error("[insights]", err instanceof Error ? err.message : err);
    return (
      <div className="space-y-4">
        <Header />
        <p className="text-red-400">Could not load your insights. Try again in a moment.</p>
      </div>
    );
  }
  const { overall, weaknesses, openings } = data;

  return (
    <div className="space-y-8">
      <Header />

      {overall.analyzed === 0 ? (
        <p className="rounded-lg border border-neutral-800 p-5 text-sm text-neutral-400" data-testid="insights-empty">
          No analyzed games yet. Open a game from{" "}
          <Link href="/games" className="text-sky-400 hover:underline">
            your games
          </Link>{" "}
          and click Analyze — your accuracy, weaknesses and openings show up here.
        </p>
      ) : null}

      <section className="space-y-3" data-testid="overall-stats">
        <h2 className="text-lg font-semibold">Overall</h2>
        <div className="grid grid-cols-4 gap-4">
          <Stat label="Analyzed games" value={`${overall.analyzed} / ${overall.games}`} testId="stat-analyzed" />
          <Stat label="Accuracy as White" value={pct(overall.accuracyAsWhite)} testId="stat-acc-white" />
          <Stat label="Accuracy as Black" value={pct(overall.accuracyAsBlack)} testId="stat-acc-black" />
          <Stat label="Average ACPL" value={num(overall.acpl)} testId="stat-acpl" />
        </div>
        <div className="grid grid-cols-3 gap-4">
          {(
            [
              ["blunder", "Blunders", "text-red-400"],
              ["mistake", "Mistakes", "text-orange-400"],
              ["inaccuracy", "Inaccuracies", "text-yellow-300"],
            ] as const
          ).map(([k, label, cls]) => (
            <div key={k} className="rounded-lg border border-neutral-800 p-4" data-testid={`rate-${k}`}>
              <div className={`text-sm ${cls}`}>{label}</div>
              <div className="mt-1 text-xl font-semibold tabular-nums">{num(overall.rates[k].perGame, 2)} / game</div>
              <div className="text-xs text-neutral-500">{pct(overall.rates[k].per100)} of your moves</div>
            </div>
          ))}
        </div>
        <p className="text-xs text-neutral-500">
          Accuracy uses Lichess&apos;s formula (volatility-weighted and harmonic mean). Book moves are not scored.
          {overall.moves > 0 && ` Based on ${overall.moves.toLocaleString("en-US")} of your moves.`}
        </p>
      </section>

      <section className="space-y-3" data-testid="weaknesses">
        <h2 className="text-lg font-semibold">Top weaknesses</h2>
        {weaknesses.length === 0 ? (
          <p className="text-sm text-neutral-500">Nothing recurring yet. Analyze more games to build your profile.</p>
        ) : (
          <ol className="space-y-3">
            {weaknesses.map((w, i) => (
              <li key={w.motif} className="rounded-lg border border-neutral-800 p-4" data-testid={`weakness-${w.motif}`}>
                <div className="flex items-baseline gap-3">
                  <span className="text-neutral-500 tabular-nums">{i + 1}.</span>
                  <span className="font-semibold">
                    {w.label}
                    <BetaBadge motif={w.motif} />
                  </span>
                  <span className="text-sm text-neutral-400">
                    in {w.games} of {w.opportunities} games · {w.events} time{w.events === 1 ? "" : "s"}
                    {w.severity !== null && ` · avg swing ${w.severity.toFixed(0)}%`}
                    {w.found > 0 && <span className="text-emerald-400"> · found it yourself {w.found}×</span>}
                  </span>
                  <span className={`ml-auto text-xs ${CONFIDENCE_STYLE[w.confidence]}`}>{w.confidence} confidence</span>
                  <Link href={`/puzzles?motif=${w.motif}`} className="text-xs text-sky-400 hover:underline">
                    Practice →
                  </Link>
                </div>
                <div className="mt-2 h-1.5 rounded bg-neutral-800">
                  <div
                    className="h-1.5 rounded bg-red-400/70"
                    style={{ width: `${Math.round((w.score ?? 0) * 100)}%` }}
                    title={`Score ${((w.score ?? 0) * 100).toFixed(0)}%`}
                  />
                </div>
                {w.examples.length > 0 && (
                  <ul className="mt-2 flex flex-wrap gap-2 text-xs">
                    {w.examples.map((e) => (
                      <li key={`${e.gameId}:${e.ply}`}>
                        <Link
                          href={`/games/${e.gameId}?ply=${e.ply}`}
                          className="inline-block rounded border border-neutral-700 px-2 py-1 hover:bg-neutral-800"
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
        <h2 className="text-lg font-semibold">Opening performance</h2>
        {openings.length === 0 ? (
          <p className="text-sm text-neutral-500">No games yet.</p>
        ) : (
          <>
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-neutral-500">
                  <th className="py-2 font-medium">Opening</th>
                  <th className="font-medium">As</th>
                  <th className="text-right font-medium">Games</th>
                  <th className="text-right font-medium">W / D / L</th>
                  <th className="text-right font-medium">Score</th>
                  <th className="text-right font-medium">Accuracy</th>
                </tr>
              </thead>
              <tbody>
                {openings.map((o) => (
                  <tr key={o.key} className="border-t border-neutral-800" data-testid="opening-row">
                    <td className="py-2">
                      {o.eco && <span className="mr-2 font-mono text-xs text-neutral-500">{o.eco}</span>}
                      {o.name}
                    </td>
                    <td className="capitalize text-neutral-400">{o.color}</td>
                    <td className="text-right tabular-nums">{o.games}</td>
                    <td className="text-right tabular-nums">
                      <span className="text-emerald-400">{o.wins}</span> / <span className="text-neutral-400">{o.draws}</span> /{" "}
                      <span className="text-red-400">{o.losses}</span>
                    </td>
                    <td className="text-right tabular-nums">{pct(o.score, 0)}</td>
                    <td className="text-right tabular-nums">
                      {pct(o.accuracy)}
                      {o.analyzed > 0 && o.analyzed < o.games && (
                        <span className="ml-1 text-xs text-neutral-600">({o.analyzed})</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="text-xs text-neutral-500">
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
    <div className="flex items-center justify-between">
      <h1 className="text-2xl font-bold">Insights</h1>
      <nav className="flex gap-4 text-sm">
        <Link href="/puzzles" className="text-sky-400 hover:underline" data-testid="puzzles-link">
          Puzzles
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

function Stat({ label, value, testId }: { label: string; value: string; testId: string }) {
  return (
    <div className="rounded-lg border border-neutral-800 p-4">
      <div className="text-xs text-neutral-500">{label}</div>
      <div className="mt-1 text-xl font-semibold tabular-nums" data-testid={testId}>
        {value}
      </div>
    </div>
  );
}
