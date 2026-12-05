import type { ReactNode } from "react";
import { Suspense } from "react";
import { AppNav } from "@/components/shell/AppNav";
import { UserMenu } from "@/components/shell/UserMenu";
import { Wordmark } from "@/components/shell/Wordmark";
import { getSession } from "@/lib/auth/session";
import { loadOverview } from "@/lib/data/overview";

/**
 * App shell for the signed-in pages. It is NOT the auth boundary: layouts don't re-render on
 * client navigation between sibling pages, so the proxy gate plus each page's
 * `requirePageSession()` stay responsible for that. The shell only reads the (cached) session for
 * the email shown in the user menu.
 */
export default async function AppLayout({ children }: { children: ReactNode }) {
  const { user } = await getSession();
  return (
    <>
      <header className="sticky top-0 z-(--z-sticky) border-b border-border bg-canvas" data-testid="app-header">
        <div className="mx-auto flex h-14 max-w-content items-center gap-10 px-8">
          <Wordmark href="/dashboard" />
          <AppNav
            puzzlesCount={
              <Suspense fallback={null}>
                <PuzzlesDue />
              </Suspense>
            }
          />
          <div className="ml-auto">
            <UserMenu email={user?.email ?? null} />
          </div>
        </div>
      </header>
      <main id="main" className="mx-auto max-w-content px-8 py-10">
        {children}
      </main>
    </>
  );
}

/** Due-puzzle count next to the Puzzles nav item; streams in without blocking the shell. */
async function PuzzlesDue() {
  const { supabase, user } = await getSession();
  if (!user) return null;
  const { overview, error } = await loadOverview(supabase);
  if (error || overview.puzzlesDue === 0) return null;
  return (
    <span className="font-mono text-caption tabular-nums text-fg-tertiary" data-testid="nav-puzzles-due">
      <span className="sr-only">, due now: </span>
      {overview.puzzlesDue}
    </span>
  );
}
