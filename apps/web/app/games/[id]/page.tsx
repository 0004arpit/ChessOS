import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { analysisFromRow } from "@/lib/analysis/view";
import { createClient } from "@/lib/supabase/server";
import { GameViewer } from "./GameViewer";

export const metadata: Metadata = { title: "Game · ChessOS" };

/** `?ply=N` opens the board at that ply (links from /insights). Invalid values are ignored. */
const plyParam = z.coerce.number().int().min(0).max(2000);

export default async function GamePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const rawPly = (await searchParams).ply;
  const parsedPly = plyParam.safeParse(Array.isArray(rawPly) ? rawPly[0] : rawPly);
  const initialPly = parsedPly.success ? parsedPly.data : 0;

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect(`/login?next=/games/${id}`);

  // RLS: another user's game id simply returns no row -> 404 (no existence leak).
  const [{ data: game }, { data: analysis }] = await Promise.all([
    supabase
      .from("games")
      .select(
        "id, pgn, played_at, user_color, result, time_class, time_control, white_username, black_username, white_rating, black_rating, eco, opening, platform_game_url",
      )
      .eq("id", id)
      .maybeSingle(),
    supabase
      .from("game_analysis")
      .select("engine_id, depth, evals, best_moves, classes, accuracy_white, accuracy_black, critical")
      .eq("game_id", id)
      .maybeSingle(),
  ]);
  if (!game) notFound();

  const link = game.platform_game_url?.startsWith("https://www.chess.com/") ? game.platform_game_url : null;

  return (
    <div className="space-y-4">
      <nav className="text-sm">
        <Link href="/games" className="text-sky-400 hover:underline">
          ← Games
        </Link>
      </nav>
      <GameViewer
        key={`${game.id}:${initialPly}`}
        game={{
          id: game.id,
          pgn: game.pgn,
          playedAt: game.played_at,
          userColor: game.user_color,
          result: game.result,
          timeClass: game.time_class,
          timeControl: game.time_control,
          white: game.white_username ?? "White",
          black: game.black_username ?? "Black",
          whiteRating: game.white_rating,
          blackRating: game.black_rating,
          eco: game.eco,
          opening: game.opening,
          link,
        }}
        initialAnalysis={analysis ? analysisFromRow(analysis) : null}
        initialPly={initialPly}
      />
    </div>
  );
}
