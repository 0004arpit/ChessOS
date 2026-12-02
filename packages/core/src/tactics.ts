/**
 * Deterministic tactic / weakness detector (v2).
 *
 * For the user's inaccuracies, mistakes and blunders it looks at:
 *   - the position before the move, the move played and the engine's best move there,
 *   - the position after the move and the engine's best reply (the opponent's punishment),
 *   - the eval swing,
 * and labels at most one tactical motif (first match wins, in the order below) plus at most one
 * phase motif. For the user's best / excellent moves it labels tactics the user executed.
 * Roles: "found" = you played it; "missed" = you had it and didn't play it; "allowed" = your move
 * gave it to the opponent.
 *
 * Material questions ("is this piece really hanging?", "can the forking piece just be taken?")
 * are answered with a static exchange evaluation (SEE) that re-scans attackers after every
 * capture, so x-rays and batteries count. Precision is measured later against the Lichess puzzles.
 */
import { Chess } from "chess.js";
import {
  type MoveClass,
  type PlyStats,
  type Side,
  accuracyWinPercent,
  isMateEval,
  matePlies,
} from "./analysis";

export const DETECTOR_VERSION = 2;

/** Must match the public.tactic_motif enum. */
export const TACTIC_MOTIFS = [
  "missed_mate",
  "allowed_mate",
  "back_rank",
  "fork_or_double_attack",
  "pin_or_skewer",
  "hanging_piece",
  "missed_win",
  "opening_blunder",
  "endgame_blunder",
] as const;
export type TacticMotif = (typeof TACTIC_MOTIFS)[number];
export type TacticRole = "found" | "missed" | "allowed";

export const MOTIF_LABELS: Record<TacticMotif, string> = {
  missed_mate: "Missed mate",
  allowed_mate: "Allowed mate",
  back_rank: "Back-rank mate",
  fork_or_double_attack: "Fork / double attack",
  pin_or_skewer: "Pin / skewer",
  hanging_piece: "Hanging piece",
  missed_win: "Missed win",
  opening_blunder: "Opening blunder",
  endgame_blunder: "Endgame blunder",
};

export interface TacticEvent {
  /** 1-based ply of the user's move. */
  ply: number;
  motif: TacticMotif;
  role: TacticRole;
  /** Mover's win% drop, 0-100. */
  evalSwing: number;
}

// ---------------------------------------------------------------------------
// Board helpers (square index = rank * 8 + file, a1 = 0, h8 = 63)
// ---------------------------------------------------------------------------

export type PieceType = "p" | "n" | "b" | "r" | "q" | "k";
interface Piece {
  type: PieceType;
  color: Side;
}
type Board = (Piece | null)[];


/** Square index (a1 = 0, h8 = 63) of an algebraic square name. */
export const sq = (name: string) => (name.charCodeAt(1) - 49) * 8 + (name.charCodeAt(0) - 97);
export const fileOf = (s: number) => s & 7;
export const rankOf = (s: number) => s >> 3;
/** Algebraic name ("e4") of a square index. */
export const sqName = (s: number) => `${String.fromCharCode(97 + fileOf(s))}${rankOf(s) + 1}`;

const PIECE_NAMES: Record<PieceType, string> = { p: "pawn", n: "knight", b: "bishop", r: "rook", q: "queen", k: "king" };
export const pieceName = (t: PieceType): string => PIECE_NAMES[t];

export function boardFromFen(fen: string): Board {
  const board: Board = new Array(64).fill(null);
  const rows = fen.split(" ")[0]!.split("/");
  rows.forEach((row, i) => {
    const rank = 7 - i;
    let file = 0;
    for (const ch of row) {
      if (ch >= "1" && ch <= "8") {
        file += Number(ch);
        continue;
      }
      const lower = ch.toLowerCase() as PieceType;
      board[rank * 8 + file] = { type: lower, color: ch === lower ? "b" : "w" };
      file++;
    }
  });
  return board;
}

const KNIGHT = [
  [1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2],
] as const;
const KING = [
  [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1],
] as const;
const DIAG = [[1, 1], [1, -1], [-1, 1], [-1, -1]] as const;
const ORTHO = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;

function slideDirs(t: PieceType): readonly (readonly [number, number])[] {
  if (t === "b") return DIAG;
  if (t === "r") return ORTHO;
  if (t === "q") return [...DIAG, ...ORTHO];
  return [];
}

const onBoard = (f: number, r: number) => f >= 0 && f < 8 && r >= 0 && r < 8;

/** Squares attacked by the piece on `from` (pseudo-legal: pins are ignored). */
export function attacksFrom(board: Board, from: number): number[] {
  const p = board[from];
  if (!p) return [];
  const f0 = fileOf(from);
  const r0 = rankOf(from);
  const out: number[] = [];
  const step = (deltas: readonly (readonly [number, number])[]) => {
    for (const [df, dr] of deltas) if (onBoard(f0 + df, r0 + dr)) out.push((r0 + dr) * 8 + f0 + df);
  };
  if (p.type === "n") step(KNIGHT);
  else if (p.type === "k") step(KING);
  else if (p.type === "p") step(p.color === "w" ? [[1, 1], [-1, 1]] : [[1, -1], [-1, -1]]);
  else {
    for (const [df, dr] of slideDirs(p.type)) {
      let f = f0 + df;
      let r = r0 + dr;
      while (onBoard(f, r)) {
        out.push(r * 8 + f);
        if (board[r * 8 + f]) break;
        f += df;
        r += dr;
      }
    }
  }
  return out;
}

/** Pieces of `by` that attack square `target`. */
export function attackersOf(board: Board, target: number, by: Side): number[] {
  const out: number[] = [];
  for (let s = 0; s < 64; s++) {
    if (board[s]?.color === by && attacksFrom(board, s).includes(target)) out.push(s);
  }
  return out;
}

/** Plays a UCI move with chess.js; null if illegal. `piece` is the promoted piece for promotions. */
export function play(fen: string, uci: string): { fen: string; chess: Chess; captured: PieceType | null; piece: PieceType } | null {
  try {
    const c = new Chess(fen);
    const m = c.move(uciMove(uci));
    return { fen: c.fen(), chess: c, captured: (m.captured as PieceType | undefined) ?? null, piece: m.promotion ?? m.piece };
  } catch {
    return null;
  }
}

/** chess.js move object for a UCI string (no `promotion: undefined` under exactOptionalPropertyTypes). */
export function uciMove(uci: string): { from: string; to: string; promotion?: string } {
  return uci.length > 4 ? { from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4]! } : { from: uci.slice(0, 2), to: uci.slice(2, 4) };
}

export const other = (s: Side): Side => (s === "w" ? "b" : "w");

// ---------------------------------------------------------------------------
// Static exchange evaluation
// ---------------------------------------------------------------------------

/** SEE piece values in centipawns. */
export const SEE_VALUE: Record<PieceType, number> = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 20000 };

/**
 * Net material (centipawns) won by the side moving the piece on `from` to `to`, if both sides then
 * keep recapturing on `to` with their least valuable attacker and may stop whenever continuing
 * would lose. Attackers are re-scanned after each capture, so a rook behind a rook (battery) or a
 * bishop behind a queen (x-ray) joins in. Pins are ignored; a king never captures into an attacked
 * square. A quiet move (empty `to`) scores 0 if the piece is safe there and negative if it hangs.
 *
 * Promotions: a pawn reaching rank 1/8 gains SEE_VALUE[promo] - SEE_VALUE.p and is worth the promoted
 * piece from then on (`promo` for the first move, default queen; recapturing pawns promote to a queen).
 */
export function seeMove(
  board0: readonly (Piece | null)[],
  from: number,
  to: number,
  promo?: string,
): number {
  const board = board0.slice();
  const mover = board[from];
  if (!mover) return 0;
  const lastRank = rankOf(to) === 0 || rankOf(to) === 7;
  const promoteTo = (p: Piece, choice?: string): Piece =>
    p.type === "p" && lastRank ? { type: (["q", "r", "b", "n"].includes(choice ?? "") ? choice : "q") as PieceType, color: p.color } : p;
  const promoGain = (before: Piece, after: Piece) => SEE_VALUE[after.type] - SEE_VALUE[before.type];
  let victim = board[to] ? SEE_VALUE[board[to]!.type] : 0;
  if (!board[to] && mover.type === "p" && fileOf(from) !== fileOf(to)) {
    // en passant: the captured pawn sits beside the capturing pawn
    const ep = rankOf(from) * 8 + fileOf(to);
    if (board[ep]?.type === "p") {
      victim = SEE_VALUE.p;
      board[ep] = null;
    }
  }
  let onSquare: Piece = promoteTo(mover, promo);
  const gain: number[] = [victim + promoGain(mover, onSquare)];
  board[from] = null;
  board[to] = onSquare;
  let side = other(mover.color);
  for (;;) {
    const attackers = attackersOf(board, to, side);
    if (attackers.length === 0) break;
    const next = attackers.reduce((a, b) => (SEE_VALUE[board[a]!.type] <= SEE_VALUE[board[b]!.type] ? a : b));
    const piece = board[next]!;
    if (piece.type === "k") {
      const probe = board.slice();
      probe[next] = null;
      probe[to] = piece;
      if (attackersOf(probe, to, other(side)).length > 0) break; // the king can't recapture into check
    }
    const landed = promoteTo(piece);
    gain.push(SEE_VALUE[onSquare.type] + promoGain(piece, landed) - gain[gain.length - 1]!);
    board[next] = null;
    board[to] = landed;
    onSquare = landed;
    side = other(side);
  }
  for (let d = gain.length - 1; d > 0; d--) gain[d - 1] = -Math.max(-gain[d - 1]!, gain[d]!);
  return gain[0]! || 0; // never -0
}

/** SEE of a UCI move in a FEN position (centipawns for the side making the move). */
export function see(fen: string, uci: string): number {
  return seeMove(boardFromFen(fen), sq(uci.slice(0, 2)), sq(uci.slice(2, 4)), uci[4]);
}

/**
 * The most side `by` can win by starting a capture sequence on `square` (0 if it shouldn't
 * capture at all). > 0 means the piece on `square` is en prise.
 */
export function seeOnSquare(board: readonly (Piece | null)[], square: number, by: Side): number {
  if (!board[square] || board[square]!.color === by) return 0;
  let best = 0;
  for (const a of attackersOf(board as Board, square, by)) best = Math.max(best, seeMove(board, a, square));
  return best;
}

/** Net SEE gain (cp) a capture must reach to count as winning a "hanging" piece. */
export const HANGING_GAIN = 250;

// ---------------------------------------------------------------------------
// Structured details (shared by the boolean detectors and the explanation engine)
// ---------------------------------------------------------------------------

export interface CaptureDetail {
  capturedPiece: PieceType;
  targetSquare: string;
  /** Nothing of the victim's side attacks the square after the capture (x-rays included). */
  isUndefended: boolean;
  /** Net material after all recaptures (SEE), centipawns for the capturing side. */
  seeGainCp: number;
  promotionPiece?: PieceType;
}

/** Details of a legal capturing move (including en passant), or null for a non-capture / illegal move. */
export function findCaptureDetail(fen: string, uci: string): CaptureDetail | null {
  const res = play(fen, uci);
  if (!res || !res.captured) return null;
  const toIdx = sq(uci.slice(2, 4));
  const enemySide = res.chess.turn() as Side;
  const detail: CaptureDetail = {
    capturedPiece: res.captured,
    targetSquare: uci.slice(2, 4),
    isUndefended: attackersOf(boardFromFen(res.fen), toIdx, enemySide).length === 0,
    seeGainCp: see(fen, uci),
  };
  if (uci.length > 4 && res.piece !== "p") detail.promotionPiece = res.piece;
  return detail;
}

/**
 * The move `uci` (by the side to move in `fen`) captures an UNDEFENDED knight or bigger (nothing of
 * the victim's side can recapture, x-rays included) and comes out at least HANGING_GAIN ahead (SEE).
 * Winning a defended piece in an exchange (e.g. rook takes a defended queen) is not a "hanging
 * piece" (Lichess's hangingPiece definition); the benchmark showed counting it cost precision.
 */
export function winsHangingPiece(fen: string, uci: string): boolean {
  const before = boardFromFen(fen);
  const mover = before[sq(uci.slice(0, 2))];
  const victim = before[sq(uci.slice(2, 4))];
  if (!mover || !victim || victim.color === mover.color || victim.type === "k") return false;
  if (SEE_VALUE[victim.type] < SEE_VALUE.n) return false;
  const d = findCaptureDetail(fen, uci);
  return d !== null && d.isUndefended && d.seeGainCp >= HANGING_GAIN;
}

export interface ForkTarget {
  piece: PieceType;
  square: string;
  isKing: boolean;
}

export interface ForkDetail {
  forkerPiece: PieceType;
  forkerSquare: string;
  /** King first, then by descending value, then by square name. */
  targets: ForkTarget[];
}

/**
 * After `uci`, the moved piece attacks >= 2 targets: the enemy king, or enemy pieces (knight or
 * bigger) it could take with a positive SEE. The forking piece itself must be safe: the enemy
 * can't win material by capturing it (SEE), which removes "forks" by a piece that is simply lost.
 */
export function findForkDetail(fen: string, uci: string): ForkDetail | null {
  const res = play(fen, uci);
  if (!res) return null;
  const board = boardFromFen(res.fen);
  const to = sq(uci.slice(2, 4));
  const attacker = board[to];
  if (!attacker) return null;
  const enemy = other(attacker.color);
  if (seeOnSquare(board, to, enemy) > 0) return null;
  const targets: ForkTarget[] = [];
  for (const s of attacksFrom(board, to)) {
    const t = board[s];
    if (!t || t.color !== enemy) continue;
    if (t.type === "k" || (SEE_VALUE[t.type] >= SEE_VALUE.n && seeMove(board, to, s) > 0)) {
      targets.push({ piece: t.type, square: sqName(s), isKing: t.type === "k" });
    }
  }
  if (targets.length < 2) return null;
  targets.sort(
    (a, b) =>
      Number(b.isKing) - Number(a.isKing) || SEE_VALUE[b.piece] - SEE_VALUE[a.piece] || a.square.localeCompare(b.square),
  );
  return { forkerPiece: attacker.type, forkerSquare: sqName(to), targets };
}

export function createsFork(fen: string, uci: string): boolean {
  return findForkDetail(fen, uci) !== null;
}

export interface PinOrSkewerDetail {
  kind: "pin" | "skewer";
  sliderPiece: PieceType;
  sliderSquare: string;
  frontPiece: PieceType;
  frontSquare: string;
  backPiece: PieceType;
  backSquare: string;
}

/**
 * After `uci`, a bishop / rook / queen on its destination lines up two enemy pieces, and it can't
 * simply be won back by the enemy (SEE):
 *   pin    = the front piece (knight or bigger, not the king) shields the king, or a rook/queen
 *            worth more than it;
 *   skewer = the front piece is the king or queen, and once it steps aside the piece behind
 *            (knight or bigger) can be taken with a positive SEE.
 */
export function findPinOrSkewerDetail(fen: string, uci: string): PinOrSkewerDetail | null {
  const res = play(fen, uci);
  if (!res) return null;
  const board = boardFromFen(res.fen);
  const from = sq(uci.slice(2, 4));
  const slider = board[from];
  if (!slider || !["b", "r", "q"].includes(slider.type)) return null;
  const enemy = other(slider.color);
  if (seeOnSquare(board, from, enemy) > 0) return null;
  for (const [df, dr] of slideDirs(slider.type)) {
    let f = fileOf(from) + df;
    let r = rankOf(from) + dr;
    const hits: number[] = [];
    while (onBoard(f, r) && hits.length < 2) {
      const p = board[r * 8 + f];
      if (p) {
        if (p.color !== enemy) break;
        hits.push(r * 8 + f);
      }
      f += df;
      r += dr;
    }
    if (hits.length < 2) continue;
    const [fs, bs] = hits as [number, number];
    const front = board[fs]!;
    const back = board[bs]!;
    const fv = SEE_VALUE[front.type];
    const bv = SEE_VALUE[back.type];
    const detail = (kind: "pin" | "skewer"): PinOrSkewerDetail => ({
      kind,
      sliderPiece: slider.type,
      sliderSquare: sqName(from),
      frontPiece: front.type,
      frontSquare: sqName(fs),
      backPiece: back.type,
      backSquare: sqName(bs),
    });
    const stepped = board.slice();
    stepped[fs] = null;
    const pin = front.type !== "k" && fv >= SEE_VALUE.n && (back.type === "k" || (bv > fv && bv >= SEE_VALUE.r));
    // A relative pin (back piece not the king) must actually win the back piece if the front
    // piece steps off the line; pinning against a defended equal-or-cheaper piece is just a trade.
    if (pin && (back.type === "k" || seeMove(stepped, from, bs) > 0)) return detail("pin");
    if ((front.type === "k" || front.type === "q") && bv >= SEE_VALUE.n && bv < fv) {
      // A skewer must keep winning material after EVERY reply (e.g. the king stepping to a square
      // that still guards the back piece turns it into a plain trade).
      if (seeMove(stepped, from, bs) > 0 && skewerHoldsAfterEveryReply(res.fen, from, fs, bs)) return detail("skewer");
    }
  }
  return null;
}

/**
 * One-ply check used by skewers: for every legal reply in `fen` (opponent to move), the slider on
 * `slider` still wins material by SEE on the front or back square — or the reply was a capture of
 * the slider that loses material for the opponent anyway.
 */
function skewerHoldsAfterEveryReply(fen: string, slider: number, front: number, back: number): boolean {
  const before = boardFromFen(fen);
  const sliderType = before[slider]?.type;
  const chess = new Chess(fen);
  for (const r of chess.moves({ verbose: true })) {
    if (sq(r.to) === slider) {
      if (seeMove(before, sq(r.from), slider) >= 0) return false; // the slider is simply won back
      continue;
    }
    chess.move(r);
    const after = boardFromFen(chess.fen());
    chess.undo();
    const me = after[slider];
    if (!me || me.type !== sliderType) return false;
    let best = 0;
    for (const t of [front, back]) {
      const p = after[t];
      if (p && p.color !== me.color && p.type !== "k" && SEE_VALUE[p.type] >= SEE_VALUE.n) best = Math.max(best, seeMove(after, slider, t));
    }
    if (best <= 0) return false;
  }
  return true;
}

export function createsPinOrSkewer(fen: string, uci: string): boolean {
  return findPinOrSkewerDetail(fen, uci) !== null;
}

/** Legal moves (UCI + SAN) that checkmate immediately for the side to move in `chess`. */
function mateInOneMoves(chess: Chess): { uci: string; san: string; to: string }[] {
  const out: { uci: string; san: string; to: string }[] = [];
  for (const m of chess.moves({ verbose: true })) {
    chess.move(m);
    if (chess.isCheckmate()) out.push({ uci: `${m.from}${m.to}${m.promotion ?? ""}`, san: m.san, to: m.to });
    chess.undo();
  }
  return out;
}

export interface MateThreatDetail {
  /** The opponent's mating move that `uci` prevents (SAN, e.g. "Qxf7#"). */
  threatSan: string;
  threatUci: string;
  /** The square the mate would have landed on. */
  matingSquare: string;
}

/**
 * The move `uci` stops a mate-in-1 threat: if it were the opponent's turn in `fen` they could mate
 * at once, and after `uci` they have no mating reply. The "opponent's turn" view flips the side to
 * move, which is only legal when the mover is NOT in check (then escaping check is the story);
 * the en-passant field is cleared because it belongs to the real side to move. Never throws.
 */
export function findMateThreatStop(fen: string, uci: string): MateThreatDetail | null {
  try {
    const now = new Chess(fen);
    if (now.inCheck()) return null;
    const parts = fen.trim().split(/\s+/);
    if (parts.length < 4) return null;
    parts[1] = parts[1] === "w" ? "b" : "w";
    parts[3] = "-";
    const flipped = new Chess(parts.join(" "));
    const threats = mateInOneMoves(flipped);
    if (threats.length === 0) return null;
    const res = play(fen, uci);
    if (!res || mateInOneMoves(res.chess).length > 0) return null;
    const t = threats[0]!;
    return { threatSan: t.san, threatUci: t.uci, matingSquare: t.to };
  } catch {
    return null;
  }
}

/** A threat worth reacting to (cp the enemy would win on a square). */
export const THREAT_SEE_MIN = 150;

export interface DefensiveDetail {
  kind: "escapes_check" | "saves_piece" | "defends_piece";
  piece: PieceType;
  fromSquare: string;
  toSquare: string;
  savedPiece?: PieceType;
  savedSquare?: string;
}

/**
 * Why a quiet-looking move is defensive, in priority order: it gets out of check; it moves a
 * threatened piece (not a pawn or king) to a safe square; or, landing safely itself, it removes
 * the threat to the most valuable other piece that was en prise.
 */
export function findDefensiveDetail(fen: string, uci: string): DefensiveDetail | null {
  const res = play(fen, uci);
  if (!res) return null;
  const chessBefore = new Chess(fen);
  const fromSquare = uci.slice(0, 2);
  const toSquare = uci.slice(2, 4);
  if (chessBefore.inCheck()) return { kind: "escapes_check", piece: res.piece, fromSquare, toSquare };

  const enemy = res.chess.turn() as Side;
  const boardBefore = boardFromFen(fen);
  const boardAfter = boardFromFen(res.fen);
  const fromIdx = sq(fromSquare);
  const toIdx = sq(toSquare);
  const moverBefore = boardBefore[fromIdx];
  if (
    moverBefore &&
    moverBefore.type !== "p" &&
    moverBefore.type !== "k" &&
    seeOnSquare(boardBefore, fromIdx, enemy) >= THREAT_SEE_MIN &&
    seeOnSquare(boardAfter, toIdx, enemy) <= 0
  ) {
    return { kind: "saves_piece", piece: moverBefore.type, fromSquare, toSquare };
  }

  if (seeOnSquare(boardAfter, toIdx, enemy) > 0) return null; // the moved piece walks into trouble
  let best = -1;
  for (let s = 0; s < 64; s++) {
    if (s === fromIdx) continue;
    const p = boardBefore[s];
    if (!p || p.color === enemy || p.type === "p" || p.type === "k") continue;
    if (seeOnSquare(boardBefore, s, enemy) < THREAT_SEE_MIN || seeOnSquare(boardAfter, s, enemy) > 0) continue;
    if (best < 0 || SEE_VALUE[p.type] > SEE_VALUE[boardBefore[best]!.type]) best = s;
  }
  if (best < 0) return null;
  return {
    kind: "defends_piece",
    piece: res.piece,
    fromSquare,
    toSquare,
    savedPiece: boardBefore[best]!.type,
    savedSquare: sqName(best),
  };
}

/** `uci` mates, with a rook or queen landing on the defender's back rank. */
export function isBackRankMate(fen: string, uci: string): boolean {
  const res = play(fen, uci);
  if (!res || !res.chess.isCheckmate()) return false;
  const defender = res.chess.turn() as Side;
  const attacker = other(defender);
  const board = boardFromFen(res.fen);
  const backRank = defender === "w" ? 0 : 7;
  const king = board.findIndex((p) => p?.type === "k" && p.color === defender);
  if (king < 0 || rankOf(king) !== backRank) return false;
  // Lichess's definition: every square in front of the king holds one of the defender's own pieces
  // that the attacker doesn't hit (the king is boxed in by its own men) ...
  const forward = defender === "w" ? 1 : -1;
  for (let df = -1; df <= 1; df++) {
    const f = fileOf(king) + df;
    if (f < 0 || f > 7) continue;
    const s = (backRank + forward) * 8 + f;
    if (board[s]?.color !== defender || attackersOf(board, s, attacker).length > 0) return false;
  }
  // ... and the check comes along the back rank.
  return attackersOf(board, king, attacker).some((s) => rankOf(s) === backRank);
}

/** Endgame: at most 6 knights / bishops / rooks / queens left in total (Lichess's divider rule). */
export function isEndgame(fen: string): boolean {
  return boardFromFen(fen).filter((p) => p && p.type !== "p" && p.type !== "k").length <= 6;
}

// ---------------------------------------------------------------------------
// Detector
// ---------------------------------------------------------------------------

/** Opening phase for "opening_blunder": the first 12 moves of each side. */
export const OPENING_PLIES = 24;
/** "missed_win": the mover had >= this win% (Lichess curve) before the move ... */
export const WINNING = 70;
/** ... and <= this after it. */
export const NOT_WINNING = 55;

const BAD: ReadonlySet<MoveClass> = new Set(["inaccuracy", "mistake", "blunder"]);
const GOOD: ReadonlySet<MoveClass> = new Set(["best", "excellent"]);

/** "found" forks / pins / captures only count when the mover is clearly better afterwards. */
export const FOUND_MIN_WIN = 60;

export interface DetectInput {
  /** FEN per position: fens[0] = start, fens[i] = after ply i. */
  fens: readonly string[];
  /** Played move (UCI) per ply. */
  playedMoves: readonly string[];
  /** White-POV encoded eval per position. */
  evals: readonly number[];
  /** Engine best move per position (null for terminal positions). */
  bestMoves: readonly (string | null)[];
  /** Per-ply classification (from analyseGame). */
  plies: readonly Pick<PlyStats, "mover" | "cls" | "winDrop">[];
  /** Only this side's moves are inspected. */
  side: Side;
}

/** Mover-POV mate in this eval: +1 = the mover mates, -1 = the mover gets mated, 0 = no mate. */
function mateFor(e: number, mover: Side): -1 | 0 | 1 {
  if (!isMateEval(e)) return 0;
  return (e > 0) === (mover === "w") ? 1 : -1;
}

export function detectTactics(input: DetectInput): TacticEvent[] {
  const { fens, playedMoves, evals, bestMoves, plies, side } = input;
  const events: TacticEvent[] = [];
  for (let i = 0; i < plies.length; i++) {
    const p = plies[i]!;
    if (p.mover !== side) continue;
    if (GOOD.has(p.cls)) {
      events.push(...detectFound(input, i));
      continue;
    }
    if (!BAD.has(p.cls)) continue;
    const ply = i + 1;
    const fenBefore = fens[i]!;
    const fenAfter = fens[i + 1]!;
    const played = playedMoves[i]!;
    const best = bestMoves[i] ?? null;
    const reply = bestMoves[i + 1] ?? null;
    const before = evals[i]!;
    const after = evals[i + 1]!;
    const swing = Math.round(Math.min(100, Math.max(0, p.winDrop)) * 10) / 10;
    const add = (motif: TacticMotif, role: TacticRole) => events.push({ ply, motif, role, evalSwing: swing });

    const tactical = ((): boolean => {
      // 1. Mates.
      if (mateFor(after, p.mover) === -1 && mateFor(before, p.mover) !== -1) {
        add("allowed_mate", "allowed");
        if (matePlies(after) === 1 && reply && isBackRankMate(fenAfter, reply)) add("back_rank", "allowed");
        return true;
      }
      if (mateFor(before, p.mover) === 1 && mateFor(after, p.mover) !== 1) {
        add("missed_mate", "missed");
        if (matePlies(before) === 1 && best && isBackRankMate(fenBefore, best)) add("back_rank", "missed");
        return true;
      }
      const playedBest = best === played;
      // 2. What the opponent can now do to us (allowed), then what we didn't do (missed).
      if (reply && createsFork(fenAfter, reply)) return add("fork_or_double_attack", "allowed"), true;
      if (best && !playedBest && createsFork(fenBefore, best)) return add("fork_or_double_attack", "missed"), true;
      if (reply && createsPinOrSkewer(fenAfter, reply)) return add("pin_or_skewer", "allowed"), true;
      if (best && !playedBest && createsPinOrSkewer(fenBefore, best)) return add("pin_or_skewer", "missed"), true;
      if (reply && winsHangingPiece(fenAfter, reply)) return add("hanging_piece", "allowed"), true;
      if (best && !playedBest && winsHangingPiece(fenBefore, best)) return add("hanging_piece", "missed"), true;
      return false;
    })();

    if (!tactical) {
      const sign = p.mover === "w" ? 1 : -1;
      const winBefore = sign > 0 ? accuracyWinPercent(before) : 100 - accuracyWinPercent(before);
      const winAfter = sign > 0 ? accuracyWinPercent(after) : 100 - accuracyWinPercent(after);
      if (winBefore >= WINNING && winAfter <= NOT_WINNING) add("missed_win", "missed");
    }

    // 3. Phase of the game, for mistakes and blunders only.
    if (p.cls === "mistake" || p.cls === "blunder") {
      if (isEndgame(fenBefore)) add("endgame_blunder", "allowed");
      else if (ply <= OPENING_PLIES) add("opening_blunder", "allowed");
    }
  }
  return events;
}

/** Mover's win% (Lichess accuracy curve) for a White-POV eval. */
function moverWin(e: number, mover: Side): number {
  return mover === "w" ? accuracyWinPercent(e) : 100 - accuracyWinPercent(e);
}

/**
 * Tactics the user executed on a best / excellent move (role "found"):
 *   - the move mates (missed_mate:found, plus back_rank:found for a back-rank mate);
 *   - otherwise, if the mover is clearly better afterwards (>= FOUND_MIN_WIN), the move itself is a
 *     SEE-sound fork, pin/skewer, or wins a hanging piece. A hanging-piece capture also needs the
 *     opponent's previous move to have been a mistake or blunder and must not be a plain
 *     recapture on the square the opponent just moved to, so ordinary trades don't count.
 * evalSwing = the win% the opponent's previous move gave away (the chance that was taken), or 0.
 */
/**
 * `uci` takes back on the square where the opponent's previous move `prevUci` (played from `prevFen`)
 * just captured something worth at least as much as what `uci` now takes: a plain trade, not a
 * hanging piece (Lichess's hangingPiece rule). Taking a knight that grabbed a pawn is NOT a recapture.
 */
export function isRecapture(prevFen: string, prevUci: string, fen: string, uci: string): boolean {
  const to = prevUci.slice(2, 4);
  if (to !== uci.slice(2, 4)) return false;
  const lost = boardFromFen(prevFen)[sq(to)];
  const taken = boardFromFen(fen)[sq(to)];
  return !!lost && !!taken && SEE_VALUE[lost.type] >= SEE_VALUE[taken.type];
}

/**
 * The tactical motifs a single move executes, judged from the position alone (no engine):
 *   - a move that checkmates → ["missed_mate"], plus "back_rank" for a back-rank mate (nothing else);
 *   - otherwise every SEE-sound motif that fires: fork, pin/skewer, hanging-piece capture.
 * Used by the "found" detector and by the detector benchmark (multi-label).
 */
export function tacticMotifsOfMove(fen: string, uci: string): TacticMotif[] {
  const res = play(fen, uci);
  if (!res) return [];
  if (res.chess.isCheckmate()) return isBackRankMate(fen, uci) ? ["missed_mate", "back_rank"] : ["missed_mate"];
  const out: TacticMotif[] = [];
  if (createsFork(fen, uci)) out.push("fork_or_double_attack");
  if (createsPinOrSkewer(fen, uci)) out.push("pin_or_skewer");
  if (winsHangingPiece(fen, uci)) out.push("hanging_piece");
  return out;
}

function detectFound(input: DetectInput, i: number): TacticEvent[] {
  const { fens, playedMoves, evals, plies } = input;
  const p = plies[i]!;
  const ply = i + 1;
  const played = playedMoves[i]!;
  const fenBefore = fens[i]!;
  const prev = i > 0 ? plies[i - 1] : undefined;
  const chance = prev && prev.mover !== p.mover ? Math.round(Math.min(100, Math.max(0, prev.winDrop)) * 10) / 10 : 0;
  const ev = (motif: TacticMotif): TacticEvent => ({ ply, motif, role: "found", evalSwing: chance });

  const res = play(fenBefore, played);
  if (!res) return [];
  if (res.chess.isCheckmate()) {
    return isBackRankMate(fenBefore, played) ? [ev("missed_mate"), ev("back_rank")] : [ev("missed_mate")];
  }
  if (moverWin(evals[i + 1]!, p.mover) < FOUND_MIN_WIN) return [];
  if (createsFork(fenBefore, played)) return [ev("fork_or_double_attack")];
  if (createsPinOrSkewer(fenBefore, played)) return [ev("pin_or_skewer")];
  if (winsHangingPiece(fenBefore, played)) {
    const punished = prev !== undefined && (prev.cls === "mistake" || prev.cls === "blunder");
    // Taking back after the opponent captured something at least as valuable is a trade.
    const recapture = i > 0 && isRecapture(fens[i - 1]!, playedMoves[i - 1]!, fenBefore, played);
    if (punished && !recapture) return [ev("hanging_piece")];
  }
  return [];
}
