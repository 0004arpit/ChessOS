"use client";

import "./globals.css";

/** Last resort when the root layout itself fails: renders its own <html>. */
export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en">
      <body className="bg-canvas text-fg antialiased">
        <main id="main" className="mx-auto max-w-prose space-y-4 px-8 py-24" data-testid="global-error">
          <h1 className="text-h1">Chessus couldn&apos;t load</h1>
          <p className="text-body text-fg-secondary">An unexpected error stopped the page. Try again, or reload the home page.</p>
          <div className="flex items-center gap-6 pt-2">
            <button type="button" onClick={reset} className="h-8 rounded-control bg-fg px-3 text-label text-canvas hover:opacity-90">
              Try again
            </button>
            {/* A plain <a>: a full reload is the point when the app shell itself is broken. */}
            <a href="/" className="text-label text-fg underline decoration-border-control underline-offset-4">
              Chessus home
            </a>
          </div>
        </main>
      </body>
    </html>
  );
}
