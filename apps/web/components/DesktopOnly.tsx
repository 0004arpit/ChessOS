import type { ReactNode } from "react";

/**
 * ChessOS is desktop-only. Below the `desktop` breakpoint (1024px) we hide the
 * app and show a notice instead. Pure CSS, so there is no hydration flash.
 */
export function DesktopOnly({ children }: { children: ReactNode }) {
  return (
    <>
      <div className="hidden min-h-screen desktop:block">{children}</div>
      <div className="flex min-h-screen items-center justify-center p-8 text-center desktop:hidden">
        <div className="max-w-sm space-y-2">
          <p className="text-lg font-semibold">Please use a desktop</p>
          <p className="text-sm text-neutral-400">
            ChessOS is built for screens at least 1024px wide. Open it on a laptop or desktop
            browser, or widen this window.
          </p>
        </div>
      </div>
    </>
  );
}
