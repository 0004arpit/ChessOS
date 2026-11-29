import Link from "next/link";

export default function HomePage() {
  return (
    <div className="space-y-4">
      <h1 className="text-3xl font-bold">ChessOS</h1>
      <p className="text-neutral-400">Day-1 scaffold. Works with Chess.com games.</p>
      <Link className="text-sky-400 underline" href="/spike">
        Open the Stockfish timing spike →
      </Link>
    </div>
  );
}
