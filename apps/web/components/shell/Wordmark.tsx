import Link from "next/link";

/** The product name as text. No logo mark (DESIGN.md §10: no decorative icons). */
export function Wordmark({ href }: { href: string }) {
  return (
    <Link href={href} className="text-h3 text-fg" data-testid="wordmark">
      Chessus
    </Link>
  );
}
