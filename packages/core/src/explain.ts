/**
 * Deterministic puzzle explanations (no AI): why the engine's move is best and why the move played
 * in the game wasn't, in plain English, derived from chess.js, attack maps and SEE.
 *
 * Rules run in a fixed priority order and the first that applies wins:
 *   mate → back-rank mate → fork → pin/skewer → promotion → hanging piece / winning capture →
 *   defensive save (escape check → stop a mate threat → save / defend a piece) → forcing check →
 *   positional fallback (never invents a tactic).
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
  findMateThreatStop,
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
  | "check"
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
  /** The rest of the line after the user's first move ("e5 Nf3"), never repeating u0.san. */
  const rest = lineSan.slice(1).join(" ");

  // Tier 1: checkmate at the end of the line.
  if (last.chessAfter.isCheckmate()) {
    const kSq = findKingSquare(last.fenAfter, last.chessAfter.turn() as Side);
    const movesToMate = Math.ceil(steps.length / 2);
    const middle = lineSan.slice(1, -1).join(" ");
    if (isBackRankMate(last.fenBefore, last.uci)) {
      return out(
        "back_rank",
        movesToMate === 1 ? "Delivers a back-rank checkmate" : `Forces a back-rank checkmate in ${movesToMate} moves`,
        movesToMate === 1
          ? `${u0.san} is checkmate: the king on ${kSq} is trapped on its back rank by its own pieces.`
          : `${u0.san} forces a back-rank mate: after ${middle}, ${last.san} is checkmate because the king on ${kSq} is boxed in by its own pieces.`,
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
        ? `${u0.san} is checkmate: the king on ${kSq} has no escape.`
        : `${u0.san} forces mate: after ${middle}, ${last.san} is checkmate.`,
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
    return out(
      "fork",
      `Forks the ${short(t1)} on ${t1.square} and ${short(t2)} on ${t2.square}`,
      `${u0.san} forks the opponent's ${short(t1)} on ${t1.square} and ${short(t2)} on ${t2.square}; only one of them can be saved.`,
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
    const front = pieceName(ps.frontPiece);
    const back = pieceName(ps.backPiece);
    if (ps.kind === "pin") {
      return out(
        "pin_or_skewer",
        `Pins the ${front} on ${ps.frontSquare} to the ${back}`,
        ps.backPiece === "k"
          ? `${u0.san} pins the ${front} on ${ps.frontSquare} against the king on ${ps.backSquare}, so it cannot move.`
          : `${u0.san} pins the ${front} on ${ps.frontSquare} against the ${back} on ${ps.backSquare}; if it moves, the ${back} is lost.`,
        hl,
      );
    }
    return out(
      "pin_or_skewer",
      `Skewers the ${front} on ${ps.frontSquare} to win the ${back}`,
      `${u0.san} skewers the ${front} on ${ps.frontSquare}: once it steps aside, the ${back} on ${ps.backSquare} is lost.`,
      hl,
    );
  }

  // Tier 4: promotion that keeps its material.
  if (u0.promotion && see(puzzleFen, u0.uci) > 0) {
    const to = u0.uci.slice(2, 4);
    return out(
      "promotion",
      `Promotes the pawn to a ${pieceName(u0.promotion)} on ${to}`,
      `${u0.san} promotes your pawn to a ${pieceName(u0.promotion)}, winning decisive material.`,
      [{ square: to, role: "attacker" }],
    );
  }

  // Tier 5: hanging piece / winning capture (SEE).
  const cap = findCaptureDetail(puzzleFen, u0.uci);
  if (cap && cap.isUndefended && cap.seeGainCp >= HANGING_GAIN) {
    return out(
      "hanging_piece",
      `Captures the undefended ${pieceName(cap.capturedPiece)} on ${cap.targetSquare}`,
      `${u0.san} wins the ${pieceName(cap.capturedPiece)} for free: nothing defends ${cap.targetSquare}.`,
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
      `${u0.san} takes the ${pieceName(cap.capturedPiece)}; even after all the recaptures you come out about ${pawns} pawns ahead.`,
      [{ square: cap.targetSquare, role: "target" }],
    );
  }

  // Tier 6: defensive save — escaping check, stopping a mate threat, saving or defending a piece.
  const def = findDefensiveDetail(puzzleFen, u0.uci);
  if (def?.kind === "escapes_check") {
    return out(
      "defensive_save",
      `Safely escapes check with ${u0.san}`,
      `${u0.san} gets out of check and keeps the best position.`,
      [{ square: def.toSquare, role: "saved" }],
    );
  }
  const threat = findMateThreatStop(puzzleFen, u0.uci);
  if (threat) {
    return out(
      "defensive_save",
      "Prevents immediate checkmate",
      `${u0.san} stops the opponent's mate threat (${threat.threatSan}).`,
      [{ square: threat.matingSquare, role: "saved" }],
    );
  }
  if (def?.kind === "saves_piece") {
    return out(
      "defensive_save",
      `Saves the attacked ${pieceName(def.piece)} on ${def.fromSquare}`,
      `${u0.san} takes the threatened ${pieceName(def.piece)} out of danger.`,
      [{ square: def.toSquare, role: "saved" }],
    );
  }
  if (def?.kind === "defends_piece" && def.savedPiece && def.savedSquare) {
    return out(
      "defensive_save",
      `Defends the ${pieceName(def.savedPiece)} on ${def.savedSquare}`,
      `${u0.san} protects your exposed ${pieceName(def.savedPiece)} on ${def.savedSquare}.`,
      [
        { square: def.toSquare, role: "attacker" },
        { square: def.savedSquare, role: "saved" },
      ],
    );
  }

  // Tier 6b: a forcing check that isn't a fork, pin or capture.
  if (u0.san.includes("+")) {
    return out(
      "check",
      `Gives check with ${u0.san}`,
      rest
        ? `${u0.san} is a forcing check the opponent must answer; the best line continues ${rest}.`
        : `${u0.san} is a forcing check the opponent must answer.`,
      [{ square: u0.uci.slice(2, 4), role: "attacker" }],
    );
  }

  // Tier 7: honest fallback.
  return out(
    "positional",
    `Best continuation: ${u0.san}`,
    rest ? `${u0.san} is the strongest move, continuing with ${rest}.` : `${u0.san} is the strongest move in this position.`,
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
