"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

const ITEMS = [
  { href: "/dashboard", label: "Dashboard", id: "dashboard" },
  { href: "/games", label: "Games", id: "games" },
  { href: "/insights", label: "Insights", id: "insights" },
  { href: "/puzzles", label: "Puzzles", id: "puzzles" },
] as const;

/**
 * Primary navigation for the app shell. Client-side only so the active item follows client
 * navigation (the layout itself doesn't re-render between sibling pages). Active item: text
 * color plus a 2px accent bar under it, and aria-current (DESIGN.md §6, "Nav item").
 */
export function AppNav({ puzzlesCount }: { puzzlesCount?: ReactNode }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Main" data-testid="app-nav">
      <ul className="flex h-14 items-stretch gap-6">
        {ITEMS.map((item) => {
          const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
          return (
            <li key={item.href} className="flex">
              <Link
                href={item.href}
                aria-current={active ? "page" : undefined}
                data-testid={`nav-${item.id}`}
                className={`flex items-center gap-1.5 border-b-2 text-label transition-colors duration-(--duration-fast) ${
                  active ? "border-accent text-fg" : "border-transparent text-fg-secondary hover:text-fg"
                }`}
              >
                {item.label}
                {item.id === "puzzles" && puzzlesCount}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
