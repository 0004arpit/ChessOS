import { z } from "zod";
import { MOVE_CLASSES, type GameReport, type Opening, type SideSummary } from "@chessos/core";

/**
 * game_analysis.summary (jsonb): per-side ACPL / class counts, book length and the detected
 * opening, so pages that aggregate many games don't have to replay PGNs.
 * `counts` is indexed by MOVE_CLASSES code.
 */
const sideSchema = z.object({
  acpl: z.number().nullable(),
  moves: z.number().int().nonnegative(),
  counts: z.array(z.number().int().nonnegative()).length(MOVE_CLASSES.length),
});
export const analysisSummarySchema = z.object({
  v: z.literal(1),
  bookPlies: z.number().int().nonnegative(),
  opening: z.object({ eco: z.string(), name: z.string() }).nullable(),
  white: sideSchema,
  black: sideSchema,
});
export type AnalysisSummary = z.infer<typeof analysisSummarySchema>;
export type SummarySide = z.infer<typeof sideSchema>;

const side = (s: SideSummary): SummarySide => ({
  acpl: s.acpl,
  moves: s.moves,
  counts: MOVE_CLASSES.map((c) => s.counts[c]),
});

export function summaryFromReport(report: GameReport, bookPlies: number, opening: Opening | null): AnalysisSummary {
  return { v: 1, bookPlies, opening, white: side(report.white), black: side(report.black) };
}

/** Null for rows saved before the summary existed, or anything malformed. */
export function parseSummary(json: unknown): AnalysisSummary | null {
  const r = analysisSummarySchema.safeParse(json);
  return r.success ? r.data : null;
}
