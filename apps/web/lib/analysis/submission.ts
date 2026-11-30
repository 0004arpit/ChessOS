import { Chess } from "chess.js";
import { z } from "zod";
import {
  EVAL_CP_LIMIT,
  MATE_BASE,
  MATE_THRESHOLD,
  analyseGame,
  detectBook,
  encodeEval,
  moveClassCode,
  type GameReport,
  type Opening,
} from "@chessos/core";
import { ANALYSIS_DEPTHS, ENGINE_ID, MAX_PV } from "./config";
import { sideToMove } from "./fen";
import type { GamePosition } from "./positions";

const UCI = /^[a-h][1-8][a-h][1-8][qrbn]?$/;

export const analysisSubmissionSchema = z.object({
  gameId: z.uuid(),
  engineId: z.literal(ENGINE_ID),
  depth: z.union(ANALYSIS_DEPTHS.map((d) => z.literal(d)) as [z.ZodLiteral<12>, z.ZodLiteral<14>, z.ZodLiteral<16>]),
  evals: z.array(z.number().int().min(-MATE_BASE).max(MATE_BASE)).min(1).max(2001),
  bestMoves: z.array(z.string().regex(UCI).nullable()).min(1).max(2001),
  pvs: z.array(z.array(z.string().regex(UCI)).max(MAX_PV).nullable()).max(2001).optional(),
});
export type AnalysisSubmission = z.infer<typeof analysisSubmissionSchema>;

export interface CriticalMoment {
  ply: number;
  evalBefore: number;
  evalAfter: number;
  best: string | null;
  pv: string[];
}

export interface ValidatedAnalysis {
  evals: number[];
  bestMoves: (string | null)[];
  classes: number[];
  report: GameReport;
  critical: CriticalMoment[];
  /** Leading plies found in the opening book (classed "book", not scored). */
  bookPlies: number;
  opening: Opening | null;
}

/** Server-side eval for a game-over position (never trusted from the client). */
export function terminalEval(p: GamePosition): number {
  return p.terminal === "checkmate" ? encodeEval({ cp: null, mate: 0 }, sideToMove(p.fen)) : 0;
}

export function isLegalUci(fen: string, uci: string): boolean {
  try {
    new Chess(fen).move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    return true;
  } catch {
    return false;
  }
}

/** Plays a PV from `fen`; returns the longest legal prefix. */
export function legalPvPrefix(fen: string, pv: readonly string[]): string[] {
  const c = new Chess(fen);
  const out: string[] = [];
  for (const m of pv.slice(0, MAX_PV)) {
    try {
      c.move({ from: m.slice(0, 2), to: m.slice(2, 4), promotion: m[4] });
    } catch {
      break;
    }
    out.push(m);
  }
  return out;
}

/**
 * Checks an untrusted engine submission against the server's own replay of the game:
 * array lengths match, evals are in the encoded range, terminal positions are overridden,
 * every best move is legal (chess.js). Classes / accuracy are recomputed here, not trusted.
 */
export function validateSubmission(
  positions: readonly GamePosition[],
  sub: Pick<AnalysisSubmission, "evals" | "bestMoves" | "pvs">,
): { ok: true; value: ValidatedAnalysis } | { ok: false; message: string } {
  const n = positions.length;
  if (sub.evals.length !== n || sub.bestMoves.length !== n || (sub.pvs && sub.pvs.length !== n)) {
    return { ok: false, message: `expected ${n} positions` };
  }
  const evals: number[] = [];
  const bestMoves: (string | null)[] = [];
  for (let i = 0; i < n; i++) {
    const p = positions[i]!;
    if (p.terminal) {
      evals.push(terminalEval(p));
      bestMoves.push(null);
      continue;
    }
    const e = sub.evals[i]!;
    const abs = Math.abs(e);
    // cp in [-10000, 10000], or a mate score with at least 1 ply to go (0 plies = on-board mate only).
    if (!(abs <= EVAL_CP_LIMIT || (abs >= MATE_THRESHOLD && abs < MATE_BASE))) {
      return { ok: false, message: `eval out of range at position ${i}` };
    }
    const bm = sub.bestMoves[i];
    if (!bm || !isLegalUci(p.fen, bm)) return { ok: false, message: `illegal best move at position ${i}` };
    evals.push(e);
    bestMoves.push(bm);
  }

  // Book detection runs on the server's own replay, so the client can't choose which moves count.
  const { bookPlies, opening } = detectBook(positions.map((p) => p.fen));
  const report = analyseGame({
    evals,
    bestMoves,
    playedMoves: positions.slice(1).map((p) => p.uci!),
    firstMover: sideToMove(positions[0]!.fen),
    bookPlies,
  });

  const critical = report.critical.map((ply) => ({
    ply,
    evalBefore: evals[ply - 1]!,
    evalAfter: evals[ply]!,
    best: bestMoves[ply - 1] ?? null,
    pv: legalPvPrefix(positions[ply - 1]!.fen, sub.pvs?.[ply - 1] ?? []),
  }));

  return {
    ok: true,
    value: {
      evals,
      bestMoves,
      classes: report.plies.map((p) => moveClassCode(p.cls)),
      report,
      critical,
      bookPlies,
      opening,
    },
  };
}
