/** Motifs whose detector hasn't reached the 80% precision bar on the Lichess benchmark yet. */
export const BETA_MOTIFS: ReadonlySet<string> = new Set(["pin_or_skewer"]);

const BETA_NOTE =
  "Pin / skewer detection is in beta: on our Lichess puzzle benchmark it is right about 6 times in 10, so treat these results as hints rather than facts.";

/** Small "beta" pill shown next to a motif label when that detector is still in beta. */
export function BetaBadge({ motif }: { motif: string }) {
  if (!BETA_MOTIFS.has(motif)) return null;
  return (
    <span
      title={BETA_NOTE}
      aria-label={`beta: ${BETA_NOTE}`}
      className="ml-1.5 cursor-help rounded-full border border-amber-500/40 bg-amber-500/10 px-1.5 py-px align-middle text-[10px] font-medium uppercase tracking-wide text-amber-300"
      data-testid="beta-badge"
    >
      beta
    </span>
  );
}
