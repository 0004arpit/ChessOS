/** Engine builds and depths the server accepts in /api/analysis/save. */
export const ENGINE_ID = "sf19-lite-single";
export const ANALYSIS_DEPTHS = [12, 14, 16] as const;
export type AnalysisDepth = (typeof ANALYSIS_DEPTHS)[number];
export const DEPTH_PRESETS: { depth: AnalysisDepth; label: string }[] = [
  { depth: 12, label: "Quick (depth 12)" },
  { depth: 16, label: "Standard (depth 16)" },
];
export const CACHE_LOOKUP_MAX = 200;
/** PV moves kept per position (only critical plies are stored). */
export const MAX_PV = 10;
