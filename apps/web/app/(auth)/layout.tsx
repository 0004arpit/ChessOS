import Link from "next/link";
import type { ReactNode } from "react";
import { Wordmark } from "@/components/shell/Wordmark";

/** Minimal frame for sign-in: the wordmark and an explicit way back to the landing page. */
export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <header className="border-b border-border">
        <div className="mx-auto flex h-14 max-w-content items-center justify-between px-8">
          <Wordmark href="/" />
          <Link href="/" className="text-label text-fg-secondary hover:text-fg" data-testid="back-home">
            Back to home
          </Link>
        </div>
      </header>
      <main id="main" className="mx-auto max-w-content px-8 py-10">
        {children}
      </main>
    </>
  );
}
