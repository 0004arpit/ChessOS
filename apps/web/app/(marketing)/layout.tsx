import Link from "next/link";
import type { ReactNode } from "react";
import { Wordmark } from "@/components/shell/Wordmark";

/** Static marketing frame (no session lookup, so `/` stays prerendered). */
export default function MarketingLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <header className="border-b border-border">
        <div className="mx-auto flex h-14 max-w-content items-center justify-between px-8">
          <Wordmark href="/" />
          <nav aria-label="Site" className="flex items-center gap-6 text-label">
            <Link href="/login" className="text-fg-secondary hover:text-fg" data-testid="header-sign-in">
              Sign in
            </Link>
            <Link href="/dashboard" className="text-fg hover:text-fg-secondary" data-testid="header-open-app">
              Open app
            </Link>
          </nav>
        </div>
      </header>
      <main id="main" className="mx-auto max-w-content px-8 py-10">
        {children}
      </main>
    </>
  );
}
