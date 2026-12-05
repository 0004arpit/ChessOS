import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Chessus · Turn your Chess.com games into personalized tactics training",
  description:
    "Import your Chess.com games, analyze them with Stockfish 19 in your browser, find your recurring tactical weaknesses and train them with spaced-repetition puzzles from your own mistakes.",
};

// Layout and rules: docs/design-system/DESIGN.md §15. Text rows, not icon cards.
const FEATURES = [
  {
    title: "Import",
    body: "Sync public Chess.com games by count, time class or a single game link, or upload PGN files. Up to 1,500 games; closed months are never downloaded twice.",
  },
  {
    title: "Analyze",
    body: "Stockfish 19 runs in your browser tab: Lichess-aligned accuracy, opening-book detection, best moves and an evaluation graph, one game at a time or as a queue.",
  },
  {
    title: "Find weaknesses",
    body: "Static exchange evaluation spots the forks, hanging pieces and back-rank mates you missed or allowed, then ranks them with a link to every example position.",
  },
  {
    title: "Train",
    body: "Your own blunders become puzzles that return on a spaced-repetition schedule, each with a plain-English explanation of why the best move works.",
  },
] as const;

const STEPS = [
  "Sign in and link your Chess.com username, or upload a PGN.",
  "Analyze games. The engine runs in your browser; nothing to install.",
  "Open Insights to see your weakest motifs, then train them in Puzzles.",
] as const;

export default function HomePage() {
  // Static page: no session lookup, so it is prerendered and served from the CDN. The CTA goes to
  // the dashboard either way; the proxy sends signed-out visitors to /login?next=/dashboard.
  return (
    <div className="space-y-24 py-8">
      <div className="grid grid-cols-12 items-start gap-6">
        <section className="col-span-7 space-y-6" data-testid="hero">
          <h1 className="text-display">Turn your Chess.com games into tactics training</h1>
          <p className="max-w-prose text-body text-fg-secondary">
            Chessus finds the mistakes you keep making, shows why they lose, and turns them into puzzles from your
            own games, so you practise exactly what costs you points.
          </p>
          <div className="space-y-3 pt-2">
            <Link
              href="/dashboard"
              className="inline-flex h-10 items-center rounded-control bg-fg px-4 text-label text-canvas hover:opacity-90"
              data-testid="landing-cta"
            >
              Open Chessus
            </Link>
            <p className="text-caption text-fg-tertiary">Free. Sign in with an email link, Google or GitHub.</p>
          </div>
        </section>

        <EvidenceSample />
      </div>

      <section className="space-y-6" aria-labelledby="features-title" data-testid="features">
        <h2 id="features-title" className="text-h2">
          What it does
        </h2>
        <dl className="border-t border-border">
          {FEATURES.map((f) => (
            <div key={f.title} className="grid grid-cols-12 gap-6 border-b border-border py-5">
              <dt className="col-span-3 text-h3">{f.title}</dt>
              <dd className="col-span-8 max-w-prose text-body-sm text-fg-secondary">{f.body}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="max-w-prose space-y-4" aria-labelledby="how-title">
        <h2 id="how-title" className="text-h2">
          How it works
        </h2>
        <ol className="list-decimal space-y-2 pl-7 text-body text-fg-secondary marker:font-mono marker:text-fg-tertiary">
          {STEPS.map((s) => (
            <li key={s} className="pl-1">
              {s}
            </li>
          ))}
        </ol>
        <p className="pt-2 font-mono text-caption tabular-nums text-fg-tertiary">
          Stockfish 19 · runs in your browser · up to 1,500 games · free
        </p>
      </section>

      <footer className="border-t border-border pt-6 text-caption text-fg-tertiary" data-testid="landing-footer">
        <p className="max-w-prose">
          Privacy first: the chess engine runs in your browser, so there is no server engine cost and your games are
          visible only to you. Desktop browsers only. Not affiliated with Chess.com or Lichess.
        </p>
      </footer>
    </div>
  );
}

/**
 * A static, labeled example of what an analysis shows: a mini eval graph with direct labels and
 * the move-list rows around the blunder. Illustrative data, marked as an example. No screenshots,
 * frames or shadows (DESIGN.md §15).
 */
function EvidenceSample() {
  // White's win% per ply for an illustrative 30-ply game; the drop at ply 23 is the blunder.
  const win = [50, 52, 51, 54, 53, 55, 57, 56, 58, 60, 59, 62, 61, 63, 64, 62, 65, 66, 64, 67, 68, 69, 70, 22, 23, 21, 20, 19, 18, 16, 15];
  const W = 400;
  const H = 120;
  const x = (i: number) => (i / (win.length - 1)) * W;
  const y = (p: number) => (1 - p / 100) * H;
  const line = win.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p).toFixed(1)}`).join(" ");
  const blunder = 23;

  return (
    <figure className="col-span-5 space-y-4" aria-labelledby="sample-caption">
      <figcaption id="sample-caption" className="text-label text-fg-secondary">
        Example analysis
      </figcaption>
      <div className="relative">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          preserveAspectRatio="none"
          className="block h-30 w-full rounded-container bg-eval-black ring-1 ring-border-strong"
          role="img"
          aria-label="Example evaluation graph: White is better until move 12, where Nxe5 is a blunder and the evaluation drops to minus 3.4."
        >
          <path d={`${line} L${W},${H} L0,${H} Z`} className="fill-eval-white" />
          <line x1={0} x2={W} y1={H / 2} y2={H / 2} className="stroke-eval-midline" strokeDasharray="4 4" strokeWidth={1} vectorEffect="non-scaling-stroke" />
          <circle cx={x(blunder)} cy={y(win[blunder]!)} r={4} className="fill-move-blunder stroke-canvas" strokeWidth={1} />
        </svg>
        <span
          aria-hidden
          className="absolute rounded-control bg-canvas px-1 font-mono text-caption whitespace-nowrap text-fg"
          style={{ left: `${(blunder / (win.length - 1)) * 100}%`, top: `${(y(win[blunder]!) / H) * 100}%`, transform: "translate(-100%, 8px)" }}
        >
          12. Nxe5<span className="text-move-blunder">??</span> −3.4
        </span>
      </div>

      <table className="w-full font-mono text-body-sm tabular-nums">
        <caption className="sr-only">Moves around the blunder</caption>
        <tbody>
          {[
            ["11.", "Bd3", "O-O"],
            ["12.", "Nxe5??", "Nxe5"],
            ["13.", "dxe5", "Qxd3"],
          ].map(([n, w, b]) => (
            <tr key={n} className="border-b border-border last:border-b-0">
              <td className="w-10 py-1.5 pr-2 text-right text-caption text-fg-tertiary">{n}</td>
              <td className={`py-1.5 pl-2 ${w!.endsWith("??") ? "bg-accent-subtle" : ""}`}>
                {w!.endsWith("??") ? (
                  <>
                    {w!.slice(0, -2)}
                    <span className="text-move-blunder">??</span>
                  </>
                ) : (
                  w
                )}
              </td>
              <td className="py-1.5 pl-2">{b}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <p className="text-body-sm text-fg-secondary">
        Hanging piece: after <span className="font-mono text-fg">12. Nxe5?? Nxe5 13. dxe5 Qxd3</span> White is a
        bishop down. This position becomes a puzzle in your queue.
      </p>
    </figure>
  );
}
