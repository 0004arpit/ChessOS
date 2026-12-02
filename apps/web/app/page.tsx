import type { Metadata } from "next";
import Link from "next/link";
import { getSupabasePublicEnv } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = {
  title: "ChessOS · Turn your Chess.com games into personalized tactics training",
  description:
    "Import your Chess.com games, analyze them with Stockfish 19 in your browser, find your recurring tactical weaknesses and train them with spaced-repetition puzzles from your own mistakes.",
};

const FEATURES = [
  {
    title: "Selective Chess.com & PGN import",
    body: "Sync your public Chess.com games by count, time class or a single game link, or upload PGN files. Up to 1,500 games, and closed months are never downloaded twice.",
    icon: "⇣",
  },
  {
    title: "In-browser Stockfish 19 analysis",
    body: "Every move is analyzed on your own computer: Lichess-aligned accuracy, opening-book detection, best moves and an eval graph — one game at a time or as a batch queue.",
    icon: "♞",
  },
  {
    title: "Weakness insights & SEE tactics",
    body: "Static exchange evaluation spots the forks, hanging pieces and back-rank mates you missed or allowed, and ranks your weaknesses with links to every example position.",
    icon: "◎",
  },
  {
    title: "Personalized SM-2 puzzles",
    body: "Your own blunders become puzzles that come back on a spaced-repetition schedule, each with a plain-English explanation of why the best move works.",
    icon: "✓",
  },
] as const;

export default async function HomePage() {
  // Public page: the session (if any) only decides which button to show. Without Supabase env vars
  // (fresh checkout) or when the auth lookup fails, render the signed-out view instead of a 500.
  let user: { id: string } | null = null;
  if (getSupabasePublicEnv()) {
    try {
      const supabase = await createClient();
      user = (await supabase.auth.getUser()).data.user;
    } catch {
      user = null;
    }
  }
  const cta = user
    ? { href: "/dashboard", label: "Go to Dashboard →" }
    : { href: "/login", label: "Get started — sign in" };

  return (
    <div className="space-y-20 py-6">
      <section className="mx-auto max-w-3xl space-y-6 text-center" data-testid="hero">
        <p className="text-sm font-medium tracking-wide text-sky-400">ChessOS · for players under 2000</p>
        <h1 className="text-5xl font-bold leading-tight tracking-tight">
          Turn your Chess.com games into personalized tactics training
        </h1>
        <p className="text-lg text-neutral-400">
          Find the mistakes you keep making, understand why they lose, and practise them until they stop — using
          nothing but your own games.
        </p>
        <div className="flex items-center justify-center gap-4">
          <Link
            href={cta.href}
            className="rounded-lg bg-sky-600 px-6 py-3 text-base font-semibold hover:bg-sky-500"
            data-testid="landing-cta"
          >
            {cta.label}
          </Link>
          {!user && <span className="text-sm text-neutral-500">Free · email magic link or Google / GitHub</span>}
        </div>
      </section>

      <section className="grid grid-cols-2 gap-6" aria-label="Features" data-testid="features">
        {FEATURES.map((f) => (
          <article key={f.title} className="space-y-2 rounded-xl border border-neutral-800 bg-neutral-900/40 p-6">
            <div className="flex items-center gap-3">
              <span aria-hidden className="flex h-9 w-9 items-center justify-center rounded-lg bg-sky-500/10 text-lg text-sky-300">
                {f.icon}
              </span>
              <h2 className="text-lg font-semibold">{f.title}</h2>
            </div>
            <p className="text-sm leading-relaxed text-neutral-400">{f.body}</p>
          </article>
        ))}
      </section>

      <section className="mx-auto max-w-3xl rounded-xl border border-neutral-800 p-6 text-sm text-neutral-400">
        <h2 className="mb-2 text-base font-semibold text-neutral-200">How it works</h2>
        <ol className="list-decimal space-y-1 pl-5">
          <li>Sign in and link your Chess.com username (or upload a PGN).</li>
          <li>Analyze games: Stockfish runs in your browser tab, nothing to install.</li>
          <li>Open Insights to see your weakest motifs, then train them in Puzzles.</li>
        </ol>
      </section>

      <footer className="border-t border-neutral-800 pt-6 text-center text-xs text-neutral-500" data-testid="landing-footer">
        Free and privacy-first: the chess engine runs in your browser, so there is no server engine cost and your
        games are only visible to you. Desktop browsers only. Not affiliated with Chess.com or Lichess.
      </footer>
    </div>
  );
}
