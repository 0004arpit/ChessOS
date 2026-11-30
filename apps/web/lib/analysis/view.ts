import { moveClassCode } from "@chessos/core";
import type { CriticalMoment } from "./submission";

const BOOK = moveClassCode("book");

/**
 * Leading "book" plies of saved classes. The server decided them (validateSubmission); the
 * viewer reads them back instead of re-detecting, so client and server never disagree.
 */
export function bookPliesOf(classes: readonly number[]): number {
  let n = 0;
  while (n < classes.length && classes[n] === BOOK) n++;
  return n;
}

/** Analysis as the viewer uses it (from game_analysis or a fresh /api/analysis/save response). */
export interface AnalysisView {
  engineId: string;
  depth: number;
  /** White-POV encoded eval per position. */
  evals: number[];
  /** Engine best move (UCI) per position; null for terminal positions. */
  bestMoves: (string | null)[];
  /** MOVE_CLASSES code per ply. */
  classes: number[];
  accuracyWhite: number | null;
  accuracyBlack: number | null;
  critical: CriticalMoment[];
}

/** Maps a game_analysis row to the viewer shape. */
export function analysisFromRow(row: {
  engine_id: string;
  depth: number;
  evals: number[];
  best_moves: string[];
  classes: number[];
  accuracy_white: number | null;
  accuracy_black: number | null;
  critical: unknown;
}): AnalysisView {
  return {
    engineId: row.engine_id,
    depth: row.depth,
    evals: row.evals,
    bestMoves: row.best_moves.map((m) => (m ? m : null)),
    classes: row.classes,
    accuracyWhite: row.accuracy_white,
    accuracyBlack: row.accuracy_black,
    critical: Array.isArray(row.critical) ? (row.critical as CriticalMoment[]) : [],
  };
}
