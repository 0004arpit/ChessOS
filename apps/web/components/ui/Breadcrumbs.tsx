import Link from "next/link";
import { Fragment } from "react";

export interface Crumb {
  label: string;
  href?: string;
}

/** Path back to the parent pages. The last crumb is the current page (DESIGN.md §6). */
export function Breadcrumbs({ items }: { items: Crumb[] }) {
  return (
    <nav aria-label="Breadcrumb" data-testid="breadcrumbs">
      <ol className="flex items-center gap-2 text-label text-fg-secondary">
        {items.map((c, i) => {
          const last = i === items.length - 1;
          return (
            <Fragment key={`${i}:${c.label}`}>
              {i > 0 && (
                <li aria-hidden className="text-fg-tertiary">
                  /
                </li>
              )}
              <li className={last ? "truncate text-fg" : undefined}>
                {last || !c.href ? (
                  <span aria-current={last ? "page" : undefined}>{c.label}</span>
                ) : (
                  <Link href={c.href} className="hover:text-fg">
                    {c.label}
                  </Link>
                )}
              </li>
            </Fragment>
          );
        })}
      </ol>
    </nav>
  );
}
