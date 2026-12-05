import type { Metadata } from "next";
import Link from "next/link";
import { z } from "zod";
import { ColorDot, ResultBadge, StatusBadge } from "@/components/badges";
import { requirePageSession } from "@/lib/auth/session";
import { loadOverview } from "@/lib/data/overview";
import { BatchAnalyzePanel } from "./BatchAnalyzePanel";
import { ImportPanel } from "./ImportPanel";
import { PruneGamesPanel } from "./PruneGamesPanel";

export const metadata: Metadata = { title: "Games · Chessus" };

const PAGE_SIZE = 25;

const filtersSchema = z.object({
  color: z.enum(["white", "black"]).optional().catch(undefined),
  result: z.enum(["win", "loss", "draw"]).optional().catch(undefined),
  tc: z.enum(["bullet", "blitz", "rapid", "daily", "classical"]).optional().catch(undefined),
  status: z.enum(["pending", "done"]).optional().catch(undefined),
  // Opponent search: only username characters, so it is safe inside a PostgREST or() filter.
  q: z
    .string()
    .transform((s) => s.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 25))
    .optional()
    .catch(undefined),
  page: z.coerce.number().int().min(1).max(1000).catch(1).default(1),
});
type Filters = z.infer<typeof filtersSchema>;

export default async function GamesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[]>> }) {
  const { supabase, user } = await requirePageSession("/games");

  const raw = Object.fromEntries(Object.entries(await searchParams).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v]));
  const f = filtersSchema.parse(raw);

  let query = supabase
    .from("games")
    .select(
      "id, played_at, user_color, result, time_class, time_control, white_username, black_username, white_rating, black_rating, eco, opening, analysis_status, account_id",
      { count: "exact" },
    )
    .eq("user_id", user.id)
    .order("played_at", { ascending: false })
    .range((f.page - 1) * PAGE_SIZE, f.page * PAGE_SIZE - 1);
  if (f.color) query = query.eq("user_color", f.color);
  if (f.result) query = query.eq("result", f.result);
  if (f.tc) query = query.eq("time_class", f.tc);
  if (f.status) query = query.eq("analysis_status", f.status);
  if (f.q) query = query.or(`white_username.ilike.*${f.q}*,black_username.ilike.*${f.q}*`);

  // One parallel batch: the page of games (exact count for the pager), linked accounts, and the
  // stored / pending / quota counters from user_overview() (was 3 separate queries).
  const [{ data: games, count, error }, { data: accounts }, { overview, error: overviewErr }] = await Promise.all([
    query,
    supabase.from("chess_accounts").select("id, username, last_synced_at").eq("user_id", user.id).order("created_at"),
    loadOverview(supabase),
  ]);
  // Fail loudly (error boundary) rather than show "0 of 0 games stored" when the counters are missing.
  if (overviewErr) throw new Error(`Could not load your game counters: ${overviewErr}`);
  const total = overview.games;
  const pendingCount = overview.pending;
  const pages = Math.max(1, Math.ceil((count ?? 0) / PAGE_SIZE));

  return (
    <div className="space-y-8">
      <header className="flex items-start justify-between">
        <div>
          <h1 className="text-h1">Games</h1>
          <p className="text-body-sm text-fg-secondary" data-testid="games-stored">
            {total.toLocaleString("en-US")} of {overview.quota.toLocaleString("en-US")} games stored
          </p>
          <PruneGamesPanel total={total} />
        </div>
        {/* Next steps in the flow (import → analyze → insights → puzzles), not a second nav. */}
        <p className="flex gap-6 text-label">
          <Link href="/insights" className="text-fg-secondary hover:text-fg" data-testid="insights-link">
            See your insights →
          </Link>
          <Link href="/puzzles" className="text-fg-secondary hover:text-fg" data-testid="puzzles-link">
            Train puzzles →
          </Link>
        </p>
      </header>

      <ImportPanel accounts={(accounts ?? []).map((a) => ({ username: a.username, lastSyncedAt: a.last_synced_at }))} />
      <BatchAnalyzePanel pendingCount={pendingCount} />

      <section className="space-y-3">
        <FilterBar f={f} />
        {error && <p className="text-body-sm text-status-danger">Could not load games.</p>}
        {games && games.length === 0 ? (
          <p className="max-w-prose text-body text-fg-secondary">
            No games yet. Connect a Chess.com username or upload a PGN above.
          </p>
        ) : (
          <div className="overflow-hidden rounded-container border border-border">
          <table className="w-full text-body-sm" data-testid="games-table">
            <caption className="sr-only">Your games</caption>
            <thead className="bg-surface text-left text-label text-fg-secondary">
              <tr>
                <th scope="col" className="py-2 pr-3 pl-3 font-medium">Date</th>
                <th scope="col" className="py-2 pr-3 font-medium">Opponent</th>
                <th scope="col" className="py-2 pr-3 font-medium">Result</th>
                <th scope="col" className="py-2 pr-3 font-medium">Time</th>
                <th scope="col" className="py-2 pr-3 font-medium">Opening</th>
                <th scope="col" className="py-2 pr-3 font-medium">Analysis</th>
              </tr>
            </thead>
            <tbody>
              {games?.map((g) => {
                const white = g.user_color === "white";
                const opp = white ? g.black_username : g.white_username;
                const oppRating = white ? g.black_rating : g.white_rating;
                return (
                  <tr key={g.id} className="border-t border-border hover:bg-surface-hover">
                    <td className="py-2 pr-3 pl-3 font-mono whitespace-nowrap tabular-nums text-fg-tertiary">
                      <Link href={`/games/${g.id}`} className="hover:text-fg">
                        {new Date(g.played_at).toISOString().slice(0, 10)}
                      </Link>
                    </td>
                    <td className="py-2 pr-3">
                      <Link href={`/games/${g.id}`} className="flex items-center gap-2 hover:underline">
                        <ColorDot color={g.user_color} />
                        <span>{opp ?? "Unknown"}</span>
                        {oppRating !== null && <span className="font-mono tabular-nums text-fg-tertiary">{oppRating}</span>}
                        {!g.account_id && <span className="text-caption text-fg-tertiary">PGN</span>}
                      </Link>
                    </td>
                    <td className="py-2 pr-3">
                      <ResultBadge result={g.result} />
                    </td>
                    <td className="py-2 pr-3 whitespace-nowrap text-fg">
                      {g.time_class}
                      {g.time_control && <span className="text-fg-tertiary"> · {g.time_control}</span>}
                    </td>
                    <td className="max-w-xs truncate py-2 pr-3 text-fg" title={g.opening ?? undefined}>
                      {g.eco && <span className="mr-1 font-mono text-caption text-fg-tertiary">{g.eco}</span>}
                      {g.opening ?? "—"}
                    </td>
                    <td className="py-2 pr-3">
                      <StatusBadge status={g.analysis_status} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          </div>
        )}
        <Pager f={f} pages={pages} />
      </section>
    </div>
  );
}

function hrefWith(f: Filters, patch: Partial<Filters>) {
  const merged = { ...f, ...patch };
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(merged)) if (v !== undefined && v !== "" && !(k === "page" && v === 1)) sp.set(k, String(v));
  const s = sp.toString();
  return s ? `/games?${s}` : "/games";
}

function FilterBar({ f }: { f: Filters }) {
  const sel = "rounded-control border border-border-control bg-surface px-2 py-1.5 text-body-sm";
  return (
    <form method="get" action="/games" className="flex flex-wrap items-center gap-2">
      <input name="q" defaultValue={f.q ?? ""} placeholder="Opponent" className={`${sel} w-44`} />
      <select name="color" defaultValue={f.color ?? ""} className={sel}>
        <option value="">Any color</option>
        <option value="white">White</option>
        <option value="black">Black</option>
      </select>
      <select name="result" defaultValue={f.result ?? ""} className={sel}>
        <option value="">Any result</option>
        <option value="win">Win</option>
        <option value="loss">Loss</option>
        <option value="draw">Draw</option>
      </select>
      <select name="tc" defaultValue={f.tc ?? ""} className={sel}>
        <option value="">Any time control</option>
        {["bullet", "blitz", "rapid", "daily", "classical"].map((t) => (
          <option key={t} value={t}>
            {t}
          </option>
        ))}
      </select>
      <select name="status" defaultValue={f.status ?? ""} className={sel}>
        <option value="">Any analysis</option>
        <option value="done">Analyzed</option>
        <option value="pending">Not analyzed</option>
      </select>
      <button type="submit" className="rounded-control bg-surface-hover px-3 py-1.5 text-body-sm hover:bg-surface-hover">
        Filter
      </button>
      <Link href="/games" className="text-body-sm text-fg-secondary hover:text-fg">
        Clear
      </Link>
    </form>
  );
}

function Pager({ f, pages }: { f: Filters; pages: number }) {
  if (pages <= 1) return null;
  const link = "rounded-control border border-border-strong px-3 py-1 text-body-sm hover:bg-surface-hover";
  return (
    <nav className="flex items-center justify-end gap-3 text-body-sm">
      {f.page > 1 && (
        <Link className={link} href={hrefWith(f, { page: f.page - 1 })}>
          ← Newer
        </Link>
      )}
      <span className="text-fg-secondary">
        Page {f.page} of {pages}
      </span>
      {f.page < pages && (
        <Link className={link} href={hrefWith(f, { page: f.page + 1 })}>
          Older →
        </Link>
      )}
    </nav>
  );
}
