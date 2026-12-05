import Link from "next/link";
import type { ReactNode } from "react";

/** Shared body for not-found and error pages: what happened, then where to go. No dead ends. */
export function ErrorState({
  title,
  body,
  links,
  action,
  testId,
}: {
  title: string;
  body: string;
  links: { href: string; label: string }[];
  action?: ReactNode;
  testId: string;
}) {
  return (
    <section className="max-w-prose space-y-4 py-16" data-testid={testId}>
      <h1 className="text-h1">{title}</h1>
      <p className="text-body text-fg-secondary">{body}</p>
      <div className="flex items-center gap-6 pt-2">
        {action}
        {links.map((l) => (
          <Link key={l.href} href={l.href} className="text-label text-fg underline decoration-border-control underline-offset-4 hover:decoration-fg">
            {l.label}
          </Link>
        ))}
      </div>
    </section>
  );
}
