/** Lichess win-probability curve constant (lila WinPercent.winningChances; checked on day 5). */
export const WIN_PCT_K = 0.00368208;

/** Converts a centipawn eval (from White's POV) to White's win percentage (0–100). */
export function winPercent(cp: number): number {
  return 50 + 50 * (2 / (1 + Math.exp(-WIN_PCT_K * cp)) - 1);
}
