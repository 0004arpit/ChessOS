/**
 * Position-cache keys. A position is identified by the first four FEN fields
 * (board, side to move, castling rights, en-passant square); the halfmove clock and
 * fullmove number are dropped so transpositions share a cache entry.
 */

/** Keeps only the first four FEN fields. Throws on input that can't be a FEN. */
export function normalizeFen(fen: string): string {
  const parts = fen.trim().split(/\s+/);
  if (parts.length < 4) throw new Error(`not a FEN: ${fen.slice(0, 100)}`);
  return parts.slice(0, 4).join(" ");
}

const FNV_OFFSET = 0xcbf29ce484222325n;
const FNV_PRIME = 0x100000001b3n;
const MASK_64 = (1n << 64n) - 1n;
const MASK_53 = (1n << 53n) - 1n;

/**
 * position_cache.fen_key: FNV-1a 64-bit hash of the normalized FEN, truncated to 53 bits.
 * 53 bits keeps the value a safe JS integer, so it survives PostgREST's JSON numbers
 * without precision loss (a full int64 would not). Collisions at ~2^-53 per pair are
 * irrelevant for a per-user cache of at most tens of thousands of positions.
 */
export function fenKey(fen: string): number {
  const s = normalizeFen(fen);
  let h = FNV_OFFSET;
  for (let i = 0; i < s.length; i++) {
    h ^= BigInt(s.charCodeAt(i) & 0xff);
    h = (h * FNV_PRIME) & MASK_64;
  }
  return Number(h & MASK_53);
}

export function sideToMove(fen: string): "w" | "b" {
  return fen.split(" ")[1] === "b" ? "b" : "w";
}
