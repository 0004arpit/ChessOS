import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { signOut } from "./actions";

export const metadata: Metadata = { title: "Dashboard · ChessOS" };

export default async function DashboardPage() {
  const supabase = await createClient();
  // getUser() asks the Auth server, so a revoked session can't render this page.
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=/dashboard");

  const { data: profile, error } = await supabase
    .from("profiles")
    .select("role, games_quota")
    .eq("id", user.id)
    .single();

  return (
    <div className="mx-auto mt-10 max-w-xl space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Dashboard</h1>
        <form action={signOut}>
          <button type="submit" className="rounded border border-neutral-600 px-4 py-2 text-sm hover:bg-neutral-900">
            Sign out
          </button>
        </form>
      </div>

      <dl className="grid grid-cols-[10rem_1fr] gap-y-2 rounded-lg border border-neutral-800 p-5 text-sm">
        <dt className="text-neutral-400">Email</dt>
        <dd data-testid="email">{user.email ?? "—"}</dd>
        <dt className="text-neutral-400">Role</dt>
        <dd data-testid="role">{profile?.role ?? "—"}</dd>
        <dt className="text-neutral-400">Games quota</dt>
        <dd data-testid="quota">{profile ? profile.games_quota.toLocaleString("en-US") : "—"}</dd>
      </dl>
      {error && <p className="text-sm text-red-400">Could not load your profile: {error.message}</p>}
      <div className="flex gap-3">
        <Link href="/games" className="inline-block rounded bg-sky-600 px-4 py-2 text-sm font-medium hover:bg-sky-500" data-testid="games-link">
          Your games →
        </Link>
        <Link
          href="/insights"
          className="inline-block rounded border border-neutral-600 px-4 py-2 text-sm font-medium hover:bg-neutral-900"
          data-testid="insights-link"
        >
          Insights →
        </Link>
        <Link
          href="/puzzles"
          className="inline-block rounded border border-neutral-600 px-4 py-2 text-sm font-medium hover:bg-neutral-900"
          data-testid="puzzles-link"
        >
          Puzzles →
        </Link>
      </div>
    </div>
  );
}
