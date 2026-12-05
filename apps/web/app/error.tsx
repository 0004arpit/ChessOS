"use client";

import { ErrorState } from "@/components/ui/ErrorState";

/** Errors outside the app shell (landing, sign-in). */
export default function RootError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main id="main" className="mx-auto max-w-content px-8 py-10">
      <ErrorState
        testId="root-error"
        title="Something went wrong"
        body={`The page failed to load. Try again, or go back to the home page.${error.digest ? ` Reference: ${error.digest}` : ""}`}
        action={
          <button type="button" onClick={reset} className="h-8 rounded-control bg-fg px-3 text-label text-canvas hover:opacity-90">
            Try again
          </button>
        }
        links={[{ href: "/", label: "Chessus home" }]}
      />
    </main>
  );
}
