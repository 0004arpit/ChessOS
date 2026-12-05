import Link from "next/link";
import { signOut } from "@/lib/auth/actions";

/**
 * Account menu: a native <details> disclosure, so it works without client JS. Holds the signed-in
 * email, a link to the landing page and sign-out (a server-action form, available on every
 * app page).
 */
export function UserMenu({ email }: { email: string | null }) {
  return (
    <details className="group relative" data-testid="user-menu">
      <summary className="flex h-8 cursor-pointer list-none items-center rounded-control px-2 text-label text-fg-secondary hover:bg-surface-hover hover:text-fg [&::-webkit-details-marker]:hidden">
        <span className="max-w-56 truncate">{email ?? "Account"}</span>
      </summary>
      <div className="absolute right-0 z-(--z-dropdown) mt-1 w-56 rounded-container border border-border-strong bg-canvas py-1">
        <p className="truncate px-3 py-2 text-caption text-fg-tertiary">{email ?? "Signed in"}</p>
        <Link href="/" className="block px-3 py-2 text-body-sm text-fg-secondary hover:bg-surface-hover hover:text-fg">
          Chessus home
        </Link>
        <form action={signOut}>
          <button
            type="submit"
            className="block w-full px-3 py-2 text-left text-body-sm text-fg-secondary hover:bg-surface-hover hover:text-fg"
            data-testid="sign-out"
          >
            Sign out
          </button>
        </form>
      </div>
    </details>
  );
}
