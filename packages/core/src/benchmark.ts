/**
 * Detector benchmark: labelled positions → per-motif precision / recall / F1.
 *
 * A case is the position the solver faces plus the solution line (UCI), exactly like a Lichess
 * puzzle after its first (opponent) move. The classifier mirrors how the app labels a tactic:
 *   - mates come from the line (the app knows them from the engine's mate score): if the line is
 *     legal and ends in checkmate within 3 plies → missed_mate (+ back_rank when the mating move is
 *     a rook/queen landing on the defender's back rank); a mating line suppresses other motifs;
 *   - fork / pin-skewer / hanging piece come from the position and the first move only, SEE-gated.
 */
import { Chess } from "chess.js";
import { type TacticMotif, isBackRankMate, isRecapture, tacticMotifsOfMove, uciMove } from "./tactics";

/** Motifs the benchmark scores (the detector's tactical motifs; phase motifs need game context). */
export const BENCH_MOTIFS = ["fork_or_double_attack", "pin_or_skewer", "hanging_piece", "back_rank", "missed_mate"] as const;
export type BenchMotif = (typeof BENCH_MOTIFS)[number];

export interface BenchCase {
  id: string;
  /** Position with the solver to move. */
  fen: string;
  /** Solution line in UCI, solver's move first. */
  line: string[];
  /** Ground-truth motifs (empty = negative control). */
  expected: BenchMotif[];
  /** The opponent's move that led to `fen`, and the position before it (Lichess puzzles have one). */
  prev?: { fen: string; uci: string };
}

/** Lichess puzzle themes → ChessOS motifs. */
export const LICHESS_THEME_MAP: Record<string, BenchMotif> = {
  fork: "fork_or_double_attack",
  pin: "pin_or_skewer",
  skewer: "pin_or_skewer",
  hangingPiece: "hanging_piece",
  backRankMate: "back_rank",
  mateIn1: "missed_mate",
  mateIn2: "missed_mate",
};

const MATE_LINE_PLIES = 3;

export function classifyCase(fen: string, line: readonly string[], prev?: { fen: string; uci: string }): BenchMotif[] {
  if (line.length === 0) return [];
  // Mates: from the line, like the engine's mate score in the app.
  if (line.length <= MATE_LINE_PLIES) {
    const c = new Chess(fen);
    let ok = true;
    let lastFen = fen;
    for (const m of line) {
      lastFen = c.fen();
      try {
        c.move(uciMove(m));
      } catch {
        ok = false;
        break;
      }
    }
    if (ok && c.isCheckmate()) {
      return isBackRankMate(lastFen, line[line.length - 1]!) ? ["missed_mate", "back_rank"] : ["missed_mate"];
    }
  }
  // Same rule as the app's "found" detector: taking back after a capture is a trade, not a hanging piece.
  const recapture = !!prev && isRecapture(prev.fen, prev.uci, fen, line[0]!);
  return tacticMotifsOfMove(fen, line[0]!).filter(
    (m): m is BenchMotif => (BENCH_MOTIFS as readonly TacticMotif[]).includes(m) && !(m === "hanging_piece" && recapture),
  );
}

export interface MotifScore {
  motif: BenchMotif;
  tp: number;
  fp: number;
  fn: number;
  precision: number | null;
  recall: number | null;
  f1: number | null;
}

export interface BenchReport {
  cases: number;
  perMotif: MotifScore[];
  micro: Omit<MotifScore, "motif">;
  macro: { precision: number | null; recall: number | null; f1: number | null };
  /** Cases where prediction and expectation differ. */
  mismatches: { id: string; expected: BenchMotif[]; predicted: BenchMotif[] }[];
}

const ratio = (a: number, b: number) => (b === 0 ? null : a / b);
const f1Of = (p: number | null, r: number | null) => (p === null || r === null ? null : p + r === 0 ? 0 : (2 * p * r) / (p + r));
const meanOf = (xs: (number | null)[]) => {
  const v = xs.filter((x): x is number => x !== null);
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
};

export function scoreBenchmark(results: { id: string; expected: BenchMotif[]; predicted: BenchMotif[] }[]): BenchReport {
  const perMotif = BENCH_MOTIFS.map((motif) => {
    let tp = 0;
    let fp = 0;
    let fn = 0;
    for (const r of results) {
      const e = r.expected.includes(motif);
      const p = r.predicted.includes(motif);
      if (e && p) tp++;
      else if (p) fp++;
      else if (e) fn++;
    }
    const precision = ratio(tp, tp + fp);
    const recall = ratio(tp, tp + fn);
    return { motif, tp, fp, fn, precision, recall, f1: f1Of(precision, recall) };
  });
  const tp = perMotif.reduce((a, m) => a + m.tp, 0);
  const fp = perMotif.reduce((a, m) => a + m.fp, 0);
  const fn = perMotif.reduce((a, m) => a + m.fn, 0);
  const mp = ratio(tp, tp + fp);
  const mr = ratio(tp, tp + fn);
  const sameSet = (a: BenchMotif[], b: BenchMotif[]) => a.length === b.length && a.every((x) => b.includes(x));
  return {
    cases: results.length,
    perMotif,
    micro: { tp, fp, fn, precision: mp, recall: mr, f1: f1Of(mp, mr) },
    macro: {
      precision: meanOf(perMotif.map((m) => m.precision)),
      recall: meanOf(perMotif.map((m) => m.recall)),
      f1: meanOf(perMotif.map((m) => m.f1)),
    },
    mismatches: results.filter((r) => !sameSet(r.expected, r.predicted)),
  };
}

export function runBenchmark(cases: readonly BenchCase[]): BenchReport {
  return scoreBenchmark(cases.map((c) => ({ id: c.id, expected: c.expected, predicted: classifyCase(c.fen, c.line, c.prev) })));
}

/**
 * Parses one Lichess puzzle CSV row (PuzzleId,FEN,Moves,Rating,RatingDeviation,Popularity,NbPlays,
 * Themes,GameUrl,OpeningTags). The FEN is before the opponent's move, so that move is applied first.
 * Returns null for the header, malformed rows or illegal setup moves.
 */
export function caseFromLichessRow(row: string): BenchCase | null {
  const cols = row.split(",");
  if (cols.length < 8 || cols[0] === "PuzzleId") return null;
  const [id, fen, moves, , , , , themes] = cols as [string, string, string, string, string, string, string, string];
  const uci = moves.trim().split(/\s+/);
  if (uci.length < 2) return null;
  let start: string;
  try {
    const c = new Chess(fen);
    c.move(uciMove(uci[0]!));
    start = c.fen();
  } catch {
    return null;
  }
  const expected = [...new Set(themes.split(/\s+/).map((t) => LICHESS_THEME_MAP[t]).filter((m): m is BenchMotif => !!m))];
  return { id, fen: start, line: uci.slice(1), expected, prev: { fen, uci: uci[0]! } };
}

// ---------------------------------------------------------------------------
// Built-in fixture: hand-labelled positions (legality is checked by a unit test).
// ---------------------------------------------------------------------------
const F = (id: string, fen: string, line: string, expected: BenchMotif[] = []): BenchCase => ({
  id,
  fen,
  line: line.split(" "),
  expected,
});

export const BUILTIN_CASES: readonly BenchCase[] = [
  // forks
  F("fork-royal-knight", "r3k3/8/8/1N6/8/8/8/4K3 w - - 0 1", "b5c7", ["fork_or_double_attack"]),
  F("fork-knight-king-queen", "6k1/8/2q5/3N4/8/8/8/4K3 w - - 0 1", "d5e7", ["fork_or_double_attack"]),
  F("fork-pawn-two-knights", "4k3/8/3n1n2/8/4P3/8/8/4K3 w - - 0 1", "e4e5", ["fork_or_double_attack"]),
  F("fork-queen-king-rook", "r5k1/8/8/8/8/8/8/3QK3 w - - 0 1", "d1d5", ["fork_or_double_attack"]),
  F("fork-bishop-two-rooks", "6k1/1r5r/8/8/8/8/2B5/4K3 w - - 0 1", "c2e4", ["fork_or_double_attack"]),
  F("fork-knight-queen-rook", "k2q3r/8/8/4N3/8/8/8/4K3 w - - 0 1", "e5f7", ["fork_or_double_attack"]),
  // pins & skewers
  F("pin-bishop-knight-king", "4kb2/8/8/8/8/8/3N3P/4K3 b - - 0 1", "f8b4", ["pin_or_skewer"]),
  F("pin-bishop-knight-queen", "3qk3/8/5n2/8/8/8/8/2B1K3 w - - 0 1", "c1g5", ["pin_or_skewer"]),
  F("pin-rook-bishop-king", "4k3/8/4b3/8/8/8/8/R5K1 w - - 0 1", "a1e1", ["pin_or_skewer"]),
  F("skewer-rook-king-rook", "4r3/8/8/4k3/8/8/8/R5K1 w - - 0 1", "a1e1", ["pin_or_skewer"]),
  F("skewer-bishop-queen-rook", "6k1/6r1/8/8/3q4/8/8/1RB1K3 w - - 0 1", "c1b2", ["pin_or_skewer"]),
  F("pin-bishop-knight-rook", "4k3/8/b7/8/8/3N4/8/5R1K b - - 0 1", "a6b5", ["pin_or_skewer"]),
  // hanging pieces
  F("hanging-knight-rook-takes", "4k3/8/8/3n4/8/8/8/3RK3 w - - 0 1", "d1d5", ["hanging_piece"]),
  F("hanging-bishop-rook-takes", "4k3/8/8/8/8/8/1b6/1R2K3 w - - 0 1", "b1b2", ["hanging_piece"]),
  F("hanging-rook-bishop-takes", "4k3/8/8/8/8/2r5/8/B3K3 w - - 0 1", "a1c3", ["hanging_piece"]),
  F("hanging-queen-knight-takes", "4k3/8/8/3q4/8/4N3/8/4K3 w - - 0 1", "e3d5", ["hanging_piece"]),
  F("hanging-knight-black-queen", "4k3/8/8/8/N6q/8/8/1K6 b - - 0 1", "h4a4", ["hanging_piece"]),
  // back-rank mates
  F("backrank-rook-m1", "6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1", "a1a8", ["back_rank", "missed_mate"]),
  F("backrank-black-rook-m1", "4r1k1/5ppp/8/8/8/8/R4PPP/6K1 b - - 0 1", "e8e1", ["back_rank", "missed_mate"]),
  F("backrank-doubled-rooks-m2", "2r3k1/5ppp/8/8/8/8/3R1PPP/3R2K1 w - - 0 1", "d2d8 c8d8 d1d8", ["back_rank", "missed_mate"]),
  F("backrank-queen-m1", "6k1/5ppp/8/8/8/8/5PPP/3Q2K1 w - - 0 1", "d1d8", ["back_rank", "missed_mate"]),
  // other mates
  F("mate-scholar", "r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4", "h5f7", ["missed_mate"]),
  F("mate-smothered", "6rk/6pp/8/6N1/8/8/8/6K1 w - - 0 1", "g5f7", ["missed_mate"]),
  F("mate-queen-king", "8/8/8/8/8/5K1k/8/6Q1 w - - 0 1", "g1g3", ["missed_mate"]),
  // negative controls: quiet moves, fair trades, unsound "tactics"
  F("neg-start-e4", "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", "e2e4"),
  F("neg-pawn-push", "4k3/8/8/8/8/8/4P3/4K3 w - - 0 1", "e2e4"),
  F("neg-italian-develop", "r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 3 3", "g8f6"),
  F("neg-king-step", "8/8/4k3/8/8/4K3/4P3/8 w - - 0 1", "e3d4"),
  F("neg-even-trade", "4k3/8/2n5/4n3/8/5N2/8/4K3 w - - 0 1", "f3e5"),
  F("neg-capture-defended", "4k3/8/2p5/3n4/8/8/8/3RK3 w - - 0 1", "d1d5"),
  // winning a DEFENDED queen with a rook is good, but not a "hanging piece" (Lichess definition)
  F("neg-defended-queen-exchange", "3r2k1/8/8/3q4/8/8/8/3RK3 w - - 0 1", "d1d5"),
  F("neg-fork-but-lost", "r2bk3/8/8/1N6/8/8/8/4K3 w - - 0 1", "b5c7"),
  F("neg-pin-but-lost", "4kb2/8/8/8/8/P7/3N4/4K3 b - - 0 1", "f8b4"),
  F("neg-queens-gambit", "rnbqkbnr/pppppppp/8/8/3P4/8/PPP1PPPP/RNBQKBNR b KQkq - 0 1", "d7d5"),
  F("neg-luft", "6k1/5ppp/8/8/8/8/5PPP/R5K1 b - - 0 1", "h7h6"),
  F("neg-single-attack", "4k3/8/8/3q4/8/8/4N3/4K3 w - - 0 1", "e2c3"),
  F("neg-castle", "r3k2r/pppq1ppp/2npbn2/4p3/2B1P3/2NP1N2/PPPQ1PPP/R3K2R w KQkq - 0 1", "e1g1"),
];
