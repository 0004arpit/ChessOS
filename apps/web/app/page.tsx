import Link from "next/link";

export default function HomePage() {
  return (
    <div className="space-y-4">
      <h1 className="text-3xl font-bold">ChessOS</h1>
      <p className="text-neutral-400">Game analysis for players under 2000. Works with Chess.com games.</p>
      <div className="flex gap-6">
        <Link className="text-sky-400 underline" href="/dashboard">
          Dashboard →
        </Link>
        <Link className="text-sky-400 underline" href="/games">
          Games →
        </Link>
        <Link className="text-sky-400 underline" href="/spike">
          Stockfish timing spike →
        </Link>
      </div>
    </div>
  );
}
