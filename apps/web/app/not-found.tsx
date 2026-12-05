import type { Metadata } from "next";
import { ErrorState } from "@/components/ui/ErrorState";

export const metadata: Metadata = { title: "Not found · Chessus" };

export default function NotFound() {
  return (
    <main id="main" className="mx-auto max-w-content px-8 py-10">
      <ErrorState
        testId="not-found"
        title="Page not found"
        body="There is no page at this address. It may have moved, or the link may be mistyped."
        links={[
          { href: "/dashboard", label: "Go to dashboard" },
          { href: "/", label: "Chessus home" },
        ]}
      />
    </main>
  );
}
