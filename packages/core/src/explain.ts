/**
 * Deterministic puzzle explanations (no AI): why the engine's move is best and why the move played
 * in the game wasn't, in plain English, derived from chess.js, attack maps and SEE.
 *
 * Rules run in a fixed priority order and the first that applies wins:
 *   mate → back-rank mate → fork → pin/skewer → promotion → hanging piece / winning capture →
 *   defensive save → positional fallback (never invents a tactic).
 */
import { Chess } from "chess.js";
import type { Side } from "./analysis";
import {
  HANGING_GAIN,
  type PieceType,
  type TacticMotif,
  boardFromFen,
  findCaptureDetail,
  findDefensiveDetail,
  findForkDetail,
  findPinOrSkewerDetail,
  isBackRankMate,
  pieceName,
  see,
  seeOnSquare,
  SEE_VALUE,
  sq,
  sqName,
  uciMove,
} from "./tactics";

export interface ExplainPuzzleInput {
  /**
   * Position BEFORE `setupMove` if `setupMove` is provided, otherwise right before
   * `solution[0]` (matching `puzzles.fen` and `puzzles.setup_move`).
   */
  fen: string;
  setupMove?: string | null | undefined;
  /** Engine PV from the user's decision position in UCI (`solution[0]` = user's move). */
  solution: readonly string[];
  /** UCI move actually played in the game from the user's decision position. */
  playedMove?: string | null | undefined;
  motif?: TacticMotif | null | undefined;
  /** Win% drop (0–100) from playing `playedMove`. */
  winSwing?: number | null | undefined;
}

export type ExplanationCategory =
  | "mate"
  | "back_rank"
  | "fork"
  | "pin_or_skewer"
  | "hanging_piece"
  | "winning_capture"
  | "promotion"
  | "defensive_save"
  | "positional";

export interface HighlightSquare {
  square: string;
  role: "target" | "attacker" | "saved";
}

export interface PuzzleExplanation {
  headline: string;
  whyBest: string;
  whyPlayedWasBad: string | null;
  lineSan: string[];
  category: ExplanationCategory;
  highlightSquares: HighlightSquare[];
}

/** A capture worth calling "winning material" even when the victim was defended. */
export const WINNING_CAPTURE_MIN = 150;

interface Step {
  uci: string;
  san: string;
  fenBefore: string;
  fenAfter: string;
  chessAfter: Chess;
  promotion: PieceType | null;
}

const FALLBACK: PuzzleExplanation = {
  headline: "Best continuation",
  whyBest: "Review the engine's recommended move.",
  whyPlayedWasBad: null,
  lineSan: [],
  category: "positional",
  highlightSquares: [],
};

function fallback(): PuzzleExplanation {
  return { ...FALLBACK, lineSan: [], highlightSquares: [] };
}

function findKingSquare(fen: string, side: Side): string {
  const board = boardFromFen(fen);
  const i = board.findIndex((p) => p?.type === "k" && p.color === side);
  return i >= 0 ? sqName(i) : "?";
}

/** Replays the solution until the first illegal move. */
function replay(puzzleFen: string, solution: readonly string[]): Step[] {
  const steps: Step[] = [];
  const c = new Chess(puzzleFen);
  for (const uci of solution) {
    const fenBefore = c.fen();
    let m;
    try {
      m = c.move(uciMove(uci));
    } catch {
      break;
    }
    steps.push({
      uci,
      san: m.san,
      fenBefore,
      fenAfter: c.fen(),
      chessAfter: new Chess(c.fen()),
      promotion: (m.promotion as PieceType | undefined) ?? null,
    });
  }
  return steps;
}

export function explainPuzzle(input: ExplainPuzzleInput): PuzzleExplanation {
  let puzzleFen: string;
  let steps: Step[];
  try {
    const start = new Chess(input.fen);
    if (input.setupMove) start.move(uciMove(input.setupMove));
    puzzleFen = start.fen();
    steps = replay(puzzleFen, Array.isArray(input.solution) ? input.solution : []);
  } catch {
    return fallback();
  }
  if (steps.length === 0) return fallback();

  let whyPlayedWasBad: string | null = null;
  try {
    whyPlayedWasBad = explainPlayedMove(puzzleFen, input.playedMove ?? null, input.winSwing ?? null);
  } catch {
    whyPlayedWasBad = null;
  }
  const lineSan = steps.map((s) => s.san);
  const out = (
    category: ExplanationCategory,
    headline: string,
    whyBest: string,
    highlightSquares: HighlightSquare[],
  ): PuzzleExplanation => ({ headline, whyBest, whyPlayedWasBad, lineSan, category, highlightSquares });

  try {
    return bestMoveRules(puzzleFen, steps, lineSan, out);
  } catch {
    return { ...fallback(), whyPlayedWasBad, lineSan };
  }
}

function bestMoveRules(
  puzzleFen: string,
  steps: Step[],
  lineSan: string[],
  out: (c: ExplanationCategory, h: string, w: string, hl: HighlightSquare[]) => PuzzleExplanation,
): PuzzleExplanation {
  const u0 = steps[0]!;
  const last = steps[steps.length - 1]!;

  // Tier 1: checkmate at the end of the line.
  if (last.chessAfter.isCheckmate()) {
    const kSq = findKingSquare(last.fenAfter, last.chessAfter.turn() as Side);
    const movesToMate = Math.ceil(steps.length / 2);
    if (isBackRankMate(last.fenBefore, last.uci)) {
      return out(
        "back_rank",
        movesToMate === 1 ? "Delivers a back-rank checkmate" : `Forces a back-rank checkmate in ${movesToMate} moves`,
        movesToMate === 1
          ? `${u0.san} delivers checkmate on the back rank because the opponent's king on ${kSq} is trapped behind its own pieces.`
          : `Starting with ${u0.san}, this line forces checkmate on the back rank (${last.san}) against the trapped king on ${kSq}.`,
        [
          { square: last.uci.slice(2, 4), role: "attacker" },
          { square: kSq, role: "target" },
        ],
      );
    }
    return out(
      "mate",
      movesToMate === 1 ? "Delivers checkmate" : `Forces checkmate in ${movesToMate} moves`,
      movesToMate === 1
        ? `${u0.san} leaves the opponent's king on ${kSq} with no escape.`
        : `The line starts with ${u0.san} and finishes with checkmate (${last.san}).`,
      [
        { square: u0.uci.slice(2, 4), role: "attacker" },
        { square: kSq, role: "target" },
      ],
    );
  }

  // Tier 2: fork / double attack.
  const fork = findForkDetail(puzzleFen, u0.uci);
  if (fork) {
    const t1 = fork.targets[0]!;
    const t2 = fork.targets[1]!;
    const short = (t: typeof t1) => (t.isKing ? "king" : pieceName(t.piece));
    const targetText = (t: typeof t1) => (t.isKing ? `king on ${t.square}` : `${pieceName(t.piece)} on ${t.square}`);
    return out(
      "fork",
      `Forks the ${short(t1)} on ${t1.square} and ${short(t2)} on ${t2.square}`,
      `${u0.san} moves the ${pieceName(fork.forkerPiece)} to ${fork.forkerSquare}, attacking the opponent's ${targetText(t1)} and ${targetText(t2)} at the same time.`,
      [
        { square: fork.forkerSquare, role: "attacker" },
        { square: t1.square, role: "target" },
        { square: t2.square, role: "target" },
      ],
    );
  }

  // Tier 3: pin / skewer.
  const ps = findPinOrSkewerDetail(puzzleFen, u0.uci);
  if (ps) {
    const hl: HighlightSquare[] = [
      { square: ps.sliderSquare, role: "attacker" },
      { square: ps.frontSquare, role: "target" },
      { square: ps.backSquare, role: "target" },
    ];
    if (ps.kind === "pin") {
      return out(
        "pin_or_skewer",
        `Pins the ${pieceName(ps.frontPiece)} on ${ps.frontSquare} to the ${pieceName(ps.backPiece)}`,
        `${u0.san} places the ${pieceName(ps.sliderPiece)} on ${ps.sliderSquare}, pinning the ${pieceName(ps.frontPiece)} on ${ps.frontSquare} against the ${pieceName(ps.backPiece)} on ${ps.backSquare}.`,
        hl,
      );
    }
    return out(
      "pin_or_skewer",
      `Skewers the ${pieceName(ps.frontPiece)} on ${ps.frontSquare} to win the ${pieceName(ps.backPiece)}`,
      `${u0.san} attacks the ${pieceName(ps.frontPiece)} on ${ps.frontSquare} with the ${pieceName(ps.sliderPiece)}, forcing it to step aside and exposing the ${pieceName(ps.backPiece)} on ${ps.backSquare}.`,
      hl,
    );
  }

  // Tier 4: promotion that keeps its material.
  if (u0.promotion && see(puzzleFen, u0.uci) > 0) {
    const to = u0.uci.slice(2, 4);
    return out(
      "promotion",
      `Promotes the pawn to a ${pieceName(u0.promotion)} on ${to}`,
      `${u0.san} promotes on ${to} to a ${pieceName(u0.promotion)}, winning decisive material.`,
      [{ square: to, role: "attacker" }],
    );
  }

  // Tier 5: hanging piece / winning capture (SEE).
  const cap = findCaptureDetail(puzzleFen, u0.uci);
  if (cap && cap.isUndefended && cap.seeGainCp >= HANGING_GAIN) {
    return out(
      "hanging_piece",
      `Captures the undefended ${pieceName(cap.capturedPiece)} on ${cap.targetSquare}`,
      `The ${pieceName(cap.capturedPiece)} on ${cap.targetSquare} has no defenders; ${u0.san} takes it cleanly for free.`,
      [
        { square: u0.uci.slice(0, 2), role: "attacker" },
        { square: cap.targetSquare, role: "target" },
      ],
    );
  }
  if (cap && cap.seeGainCp >= WINNING_CAPTURE_MIN) {
    const pawns = (cap.seeGainCp / 100).toFixed(1);
    return out(
      "winning_capture",
      `Wins material (+${pawns} pawns) on ${cap.targetSquare}`,
      `${u0.san} captures the ${pieceName(cap.capturedPiece)} on ${cap.targetSquare}, coming out about +${pawns} pawns ahead after all recaptures.`,
      [{ square: cap.targetSquare, role: "target" }],
    );
  }

  // Tier 6: defensive save.
  const def = findDefensiveDetail(puzzleFen, u0.uci);
  if (def?.kind === "escapes_check") {
    return out(
      "defensive_save",
      `Safely escapes check with ${u0.san}`,
      `${u0.san} resolves the check cleanly while maintaining the strongest position.`,
      [{ square: def.toSquare, role: "saved" }],
    );
  }
  if (def?.kind === "saves_piece") {
    return out(
      "defensive_save",
      `Saves the attacked ${pieceName(def.piece)} on ${def.fromSquare}`,
      `${u0.san} moves the threatened ${pieceName(def.piece)} out of danger to a safe square on ${def.toSquare}.`,
      [{ square: def.toSquare, role: "saved" }],
    );
  }
  if (def?.kind === "defends_piece" && def.savedPiece && def.savedSquare) {
    return out(
      "defensive_save",
      `Defends the ${pieceName(def.savedPiece)} on ${def.savedSquare}`,
      `${u0.san} brings the ${pieceName(def.piece)} to ${def.toSquare} to protect the exposed ${pieceName(def.savedPiece)} on ${def.savedSquare}.`,
      [
        { square: def.toSquare, role: "attacker" },
        { square: def.savedSquare, role: "saved" },
      ],
    );
  }

  // Tier 7: honest fallback.
  return out(
    "positional",
    `Best continuation: ${u0.san}`,
    lineSan.length > 1
      ? `${u0.san} is the engine's top move, continuing ${lineSan.join(" ")}.`
      : `${u0.san} is the strongest move in this position.`,
    [{ square: u0.uci.slice(2, 4), role: "attacker" }],
  );
}

/**
 * Why the move played in the game was worse, in priority order: the moved piece hangs; it allows
 * mate in one; it leaves another piece hanging; otherwise the win% it cost (or a generic note).
 * Null when there is no (legal) played move.
 */
export function explainPlayedMove(puzzleFen: string, playedMove: string | null, winSwing: number | null): string | null {
  if (!playedMove) return null;
  const c = new Chess(puzzleFen);
  let m;
  try {
    m = c.move(uciMove(playedMove));
  } catch {
    return null;
  }
  const playedSan = m.san;
  const movedPiece = ((m.promotion as PieceType | undefined) ?? (m.piece as PieceType)) as PieceType;
  const to = m.to;
  const enemy = c.turn() as Side;
  const boardBefore = boardFromFen(puzzleFen);
  const boardAfter = boardFromFen(c.fen());

  // Rule 1: the moved piece can be won.
  if (movedPiece !== "k" && seeOnSquare(boardAfter, sq(to), enemy) >= HANGING_GAIN) {
    return `Playing ${playedSan} leaves your ${pieceName(movedPiece)} vulnerable to capture on ${to}.`;
  }

  // Rule 2: allows mate in one.
  for (const reply of c.moves({ verbose: true })) {
    const probe = new Chess(c.fen());
    probe.move(reply);
    if (!probe.isCheckmate()) continue;
    const replyUci = `${reply.from}${reply.to}${reply.promotion ?? ""}`;
    return isBackRankMate(c.fen(), replyUci)
      ? `Playing ${playedSan} allows immediate back-rank checkmate (${reply.san}).`
      : `Playing ${playedSan} allows immediate checkmate (${reply.san}).`;
  }

  // Rule 3: another piece is newly left hanging.
  let hung = -1;
  for (let s = 0; s < 64; s++) {
    if (s === sq(to)) continue;
    const p = boardAfter[s];
    if (!p || p.color === enemy || p.type === "p" || p.type === "k") continue;
    if (seeOnSquare(boardBefore, s, enemy) < WINNING_CAPTURE_MIN && seeOnSquare(boardAfter, s, enemy) >= HANGING_GAIN) {
      if (hung < 0 || SEE_VALUE[p.type] > SEE_VALUE[boardAfter[hung]!.type]) hung = s;
    }
  }
  if (hung >= 0) {
    return `Playing ${playedSan} leaves your ${pieceName(boardAfter[hung]!.type)} on ${sqName(hung)} undefended.`;
  }

  // Rule 4: the cost in win%.
  if (typeof winSwing === "number" && Number.isFinite(winSwing) && winSwing >= 1) {
    return `In the game you played ${playedSan}, dropping your win chance by ${Math.round(winSwing)}%.`;
  }
  return `In the game you played ${playedSan}, which misses the stronger continuation.`;
}
