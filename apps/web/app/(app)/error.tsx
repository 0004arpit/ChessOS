"use client";

import { ErrorState } from "@/components/ui/ErrorState";

/** Errors inside the app shell: the nav stays usable, and the page can retry in place. */
export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <ErrorState
      testId="app-error"
      title="This page couldn't load"
      body={`Something failed while loading your data. Try again; if it keeps happening, the reference below helps with debugging.${error.digest ? ` Reference: ${error.digest}` : ""}`}
      action={
        <button
          type="button"
          onClick={reset}
          className="h-8 rounded-control bg-fg px-3 text-label text-canvas hover:opacity-90"
        >
          Try again
        </button>
      }
      links={[{ href: "/dashboard", label: "Dashboard" }]}
    />
  );
}
