/**
 * Chessus Design System tokens: the single source of truth for every value in
 * docs/design-system/DESIGN.md.
 *
 * `cssVariables` is mirrored, value for value, in the `@theme` block of app/globals.css, so
 * Tailwind generates the utilities (`bg-canvas`, `text-fg-secondary`, `text-h1`, `font-mono`, …).
 * tests/design-tokens.test.ts fails if the two drift apart, or if a text/background pair falls
 * below its WCAG contrast floor. To change a value, edit it here and in globals.css together.
 *
 * Dark only: there is no light theme (plan §3, out of scope).
 */

// ---------------------------------------------------------------------------------------------
// Color. Monochrome by default. A hue appears only when it encodes meaning, and every hue is
// paired with a non-color cue (a glyph, a word or a position). See DESIGN.md §3.
// ---------------------------------------------------------------------------------------------
export const color = {
  // Surfaces: one continuous canvas. `surface` is for inset regions (inputs, table headers,
  // the board frame), not for stacking cards.
  canvas: "#0a0a0a",
  surface: "#111111",
  "surface-hover": "#1a1a1a",

  // Lines. `border` is the default hairline separator; `border-strong` separates major regions;
  // `border-control` outlines interactive controls (≥ 3:1 non-text contrast, WCAG 1.4.11).
  border: "#262626",
  "border-strong": "#3d3d3d",
  "border-control": "#6e6e6e",

  // Text.
  fg: "#ededed", // primary: headings, body, data
  "fg-secondary": "#a1a1a1", // supporting text, column headers, labels
  "fg-tertiary": "#8f8f8f", // captions, timestamps, placeholders (still AA)
  "fg-disabled": "#525252", // disabled controls only; fails AA as text by design, never for content

  // The one interactive accent: focus ring, current selection (active ply, active nav item
  // marker), links in prose. Not for decoration and not for primary buttons (those are inverted
  // monochrome: fg on canvas).
  accent: "#52a8ff",
  "accent-subtle": "#0d2847", // background of the selected move; fg on it is 12.7:1

  // Move classification. Always rendered with its glyph (?? ? ?! ★); see DESIGN.md §8.
  "move-blunder": "#ff6166",
  "move-mistake": "#ff990a",
  "move-inaccuracy": "#f5d90a",
  "move-best": "#62c073",

  // Game result. Always rendered with the word (win / loss / draw).
  "result-win": "#62c073",
  "result-loss": "#ff6166",
  "result-draw": "#a1a1a1",

  // Status feedback (forms, analysis jobs). Always with a text label.
  "status-success": "#62c073",
  "status-warning": "#ff990a",
  "status-danger": "#ff6166",

  // Evaluation: the board's own colors carry the meaning (White's share is light). No hue.
  "eval-white": "#ededed",
  "eval-black": "#0a0a0a",
  "eval-midline": "#6e6e6e",

  // Board squares: desaturated so classification colors and the selection read on top.
  "board-light": "#c8c8c8",
  "board-dark": "#7a7a7a",
} as const;

export type ColorToken = keyof typeof color;

// ---------------------------------------------------------------------------------------------
// Typography. Geist Sans for language, Geist Mono for chess data. Sizes are rem at 16px root.
// Each role is [size, line-height, letter-spacing, weight].
// ---------------------------------------------------------------------------------------------
export const font = {
  sans: "var(--font-geist-sans), ui-sans-serif, system-ui, sans-serif",
  mono: "var(--font-geist-mono), ui-monospace, SFMono-Regular, Menlo, monospace",
} as const;

export const typeScale = {
  display: { size: "3rem", lineHeight: "3.25rem", tracking: "-0.04em", weight: "600" }, // 48/52, landing hero only
  h1: { size: "2rem", lineHeight: "2.5rem", tracking: "-0.03em", weight: "600" }, // 32/40, one per page
  h2: { size: "1.5rem", lineHeight: "2rem", tracking: "-0.02em", weight: "600" }, // 24/32, sections
  h3: { size: "1.125rem", lineHeight: "1.75rem", tracking: "-0.01em", weight: "600" }, // 18/28, sub-sections
  body: { size: "1rem", lineHeight: "1.5rem", tracking: "0em", weight: "400" }, // 16/24, prose
  "body-sm": { size: "0.875rem", lineHeight: "1.25rem", tracking: "0em", weight: "400" }, // 14/20, UI copy, tables
  label: { size: "0.8125rem", lineHeight: "1rem", tracking: "0em", weight: "500" }, // 13/16, controls, column headers
  caption: { size: "0.75rem", lineHeight: "1rem", tracking: "0em", weight: "400" }, // 12/16, meta, footnotes
  kpi: { size: "2rem", lineHeight: "2.5rem", tracking: "-0.03em", weight: "600" }, // 32/40, stat values (tabular)
} as const;

export type TypeRole = keyof typeof typeScale;

/** Prose measure, in ch. Body paragraphs use `max-w-prose` (65ch); never wider than 68ch. */
export const measure = { min: 60, prose: 65, max: 68 } as const;

// ---------------------------------------------------------------------------------------------
// Space, layout and shape.
// ---------------------------------------------------------------------------------------------
/** 4px base unit. Tailwind's `--spacing` multiplier; use steps 1 2 3 4 6 8 12 16 24 only. */
export const spacingUnit = "0.25rem";
export const spacingSteps = [1, 2, 3, 4, 6, 8, 12, 16, 24] as const;

export const breakpoint = {
  tablet: "48rem", // 768px
  desktop: "64rem", // 1024px: the app's minimum supported width (DesktopOnly gate)
  wide: "80rem", // 1280px
} as const;

/** Column grids. Only `desktop` is built today; tablet/mobile are specified for later (plan A1-b). */
export const grid = {
  desktop: { columns: 12, gutter: "1.5rem", margin: "2rem" },
  tablet: { columns: 6, gutter: "1rem", margin: "1.5rem" },
  mobile: { columns: 4, gutter: "1rem", margin: "1rem" },
  maxWidth: "75rem", // 1200px content width
} as const;

export const radius = {
  control: "0.375rem", // 6px: buttons, inputs, chips, move cells
  container: "0.5rem", // 8px: the board frame, tables, panels
} as const;

/** Icon sizes in px. Inline icons sit at text size; nothing larger than `lg` anywhere. */
export const iconSize = { sm: 14, md: 16, lg: 20 } as const;
export const iconStroke = 1.5;

// ---------------------------------------------------------------------------------------------
// Motion: stillness by default. Only transform and opacity, and only for state changes.
// Under prefers-reduced-motion every duration collapses to 0 (globals.css).
// ---------------------------------------------------------------------------------------------
export const duration = { fast: "120ms", base: "200ms", slow: "300ms" } as const;
export const easing = {
  standard: "cubic-bezier(0.2, 0, 0, 1)", // enter and state changes
  exit: "cubic-bezier(0.4, 0, 1, 1)",
} as const;

/** Stacking contract. Nothing else may set a z-index. */
export const zIndex = { base: "0", sticky: "100", dropdown: "200", overlay: "300", toast: "500" } as const;

// ---------------------------------------------------------------------------------------------
// The CSS mirror. Every key here must appear in the @theme block of app/globals.css with the
// same value, and vice versa (tests/design-tokens.test.ts).
// ---------------------------------------------------------------------------------------------
function buildCssVariables(): Record<string, string> {
  const vars: Record<string, string> = {};
  for (const [k, v] of Object.entries(color)) vars[`--color-${k}`] = v;
  vars["--font-sans"] = font.sans;
  vars["--font-mono"] = font.mono;
  for (const [k, t] of Object.entries(typeScale)) {
    vars[`--text-${k}`] = t.size;
    vars[`--text-${k}--line-height`] = t.lineHeight;
    vars[`--text-${k}--letter-spacing`] = t.tracking;
    vars[`--text-${k}--font-weight`] = t.weight;
  }
  vars["--spacing"] = spacingUnit;
  for (const [k, v] of Object.entries(breakpoint)) vars[`--breakpoint-${k}`] = v;
  vars["--container-content"] = grid.maxWidth;
  vars["--container-prose"] = `${measure.prose}ch`;
  for (const [k, v] of Object.entries(radius)) vars[`--radius-${k}`] = v;
  for (const [k, v] of Object.entries(easing)) vars[`--ease-${k}`] = v;
  for (const [k, v] of Object.entries(duration)) vars[`--duration-${k}`] = v;
  for (const [k, v] of Object.entries(zIndex)) vars[`--z-${k}`] = v;
  return vars;
}

export const cssVariables: Readonly<Record<string, string>> = buildCssVariables();

/**
 * Text/background pairs that must meet a minimum contrast ratio. 4.5 = WCAG AA body text;
 * 3 = non-text UI (control outlines, focus ring). Checked by tests/design-tokens.test.ts.
 */
export const contrastPairs: ReadonlyArray<{ fg: ColorToken; bg: ColorToken; min: number }> = [
  ...(["fg", "fg-secondary", "fg-tertiary", "accent"] as const).flatMap((fg) =>
    (["canvas", "surface", "surface-hover"] as const).map((bg) => ({ fg, bg, min: 4.5 })),
  ),
  ...(
    [
      "move-blunder",
      "move-mistake",
      "move-inaccuracy",
      "move-best",
      "result-win",
      "result-loss",
      "result-draw",
      "status-success",
      "status-warning",
      "status-danger",
    ] as const
  ).flatMap((fg) => (["canvas", "surface", "surface-hover"] as const).map((bg) => ({ fg, bg, min: 4.5 }))),
  { fg: "fg", bg: "accent-subtle", min: 4.5 },
  { fg: "canvas", bg: "fg", min: 4.5 }, // inverted primary button
  { fg: "border-control", bg: "canvas", min: 3 },
  { fg: "border-control", bg: "surface", min: 3 },
  { fg: "accent", bg: "canvas", min: 3 }, // focus ring
  { fg: "canvas", bg: "board-light", min: 4.5 }, // board coordinates (BOARD_NOTATION)
  { fg: "canvas", bg: "board-dark", min: 4.5 },
];

/**
 * Board overlays (square highlights and arrows). The chessboard library takes literal color
 * strings, so these are the token hues as rgba. Use these, never inline values (DESIGN.md §8).
 */
export const boardOverlay = {
  lastMove: "rgba(82, 168, 255, 0.25)", // accent
  selected: "rgba(82, 168, 255, 0.45)", // accent
  engineArrow: "rgba(82, 168, 255, 0.85)", // accent: engine's best move here
  betterArrow: "rgba(98, 192, 115, 0.85)", // move-best: what should have been played
  hint: "rgba(98, 192, 115, 0.5)", // move-best
  hintRing: "inset 0 0 0 3px rgb(98, 192, 115)",
  wrong: "rgba(255, 97, 102, 0.55)", // move-blunder
  // Puzzle-explanation rings; the explanation text names each square, so color is not the only cue.
  ringTarget: "inset 0 0 0 3px rgb(255, 153, 10)", // move-mistake: the piece that is lost
  ringAttacker: "inset 0 0 0 3px rgb(82, 168, 255)", // accent: the piece that does it
  ringSaved: "inset 0 0 0 3px rgb(98, 192, 115)", // move-best: the piece that is saved
} as const;

/** Board coordinates: small mono labels in the canvas ink, readable on both square colors (≥ 4.5:1, tested). */
export const BOARD_NOTATION = {
  color: "var(--color-canvas)",
  fontFamily: "var(--font-mono)",
  fontSize: "0.6875rem",
  fontWeight: 500,
} as const;
