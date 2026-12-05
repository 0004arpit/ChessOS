/**
 * Loading placeholders shown by the route `loading.tsx` files while a page's data loads, so a
 * click gets an instant response instead of a frozen page. Pure server markup, no client JS.
 * Pulse only (opacity), no spinners. Shapes roughly match each page to limit layout shift.
 */
function Bar({ className = "" }: { className?: string }) {
  return <div className={`animate-pulse rounded-control bg-surface-hover ${className}`} />;
}

function Header() {
  return (
    <div className="flex items-center justify-between">
      <Bar className="h-7 w-40" />
      <Bar className="h-4 w-56" />
    </div>
  );
}

export function PageSkeleton({ variant }: { variant: "dashboard" | "list" | "board" | "insights" }) {
  return (
    <div className="space-y-8" aria-busy="true" aria-live="polite" data-testid="page-loading">
      <span className="sr-only">Loading…</span>
      <Header />
      {variant === "dashboard" && (
        <>
          <div className="grid grid-cols-4 gap-4">
            {[0, 1, 2, 3].map((i) => (
              <Bar key={i} className="h-24" />
            ))}
          </div>
          <div className="grid grid-cols-5 gap-6">
            <Bar className="col-span-2 h-56" />
            <Bar className="col-span-3 h-56" />
          </div>
        </>
      )}
      {variant === "list" && (
        <>
          <Bar className="h-32" />
          <div className="space-y-2">
            {Array.from({ length: 10 }, (_, i) => (
              <Bar key={i} className="h-8" />
            ))}
          </div>
        </>
      )}
      {variant === "board" && (
        <div className="flex gap-6">
          <Bar className="aspect-square w-120 shrink-0" />
          <div className="flex-1 space-y-3">
            <Bar className="h-24" />
            <Bar className="h-10" />
            <Bar className="h-64" />
          </div>
        </div>
      )}
      {variant === "insights" && (
        <>
          <div className="grid grid-cols-4 gap-4">
            {[0, 1, 2, 3].map((i) => (
              <Bar key={i} className="h-20" />
            ))}
          </div>
          <div className="space-y-3">
            {[0, 1, 2].map((i) => (
              <Bar key={i} className="h-24" />
            ))}
          </div>
          <Bar className="h-64" />
        </>
      )}
    </div>
  );
}
