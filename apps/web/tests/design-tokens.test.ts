import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";
import { color, contrastPairs, cssVariables, measure, typeScale } from "@/lib/design-tokens";

const css = readFileSync(fileURLToPath(new URL("../app/globals.css", import.meta.url)), "utf8");

/** Custom properties declared inside the first `@theme { … }` block. `--x-*: initial` resets are skipped. */
function themeVariables(source: string): Map<string, string> {
  const block = /@theme\s*\{([\s\S]*?)\n\}/.exec(source);
  if (!block) throw new Error("no @theme block in globals.css");
  const vars = new Map<string, string>();
  for (const m of block[1]!.matchAll(/^\s*(--[\w-]+)\s*:\s*([^;]+);/gm)) {
    if (m[1]!.endsWith("-*")) continue;
    vars.set(m[1]!, m[2]!.trim());
  }
  return vars;
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

describe("design tokens ↔ globals.css @theme", () => {
  const theme = themeVariables(css);

  test("every token is declared in @theme with the same value", () => {
    const drift = Object.entries(cssVariables)
      .filter(([k, v]) => theme.get(k) !== v)
      .map(([k, v]) => `${k}: tokens=${v} css=${theme.get(k) ?? "(missing)"}`);
    expect(drift).toEqual([]);
  });

  test("the default Tailwind palette is removed", () => {
    expect(css).toMatch(/@theme\s*\{\s*--color-\*:\s*initial;/);
  });

  test("@theme declares nothing that is not a token", () => {
    const extra = [...theme.keys()].filter((k) => !(k in cssVariables));
    expect(extra).toEqual([]);
  });
});

describe("design token rules", () => {
  test.each(contrastPairs.map((p) => [p.fg, p.bg, p.min] as const))("%s on %s ≥ %s:1", (fg, bg, min) => {
    expect(contrast(color[fg], color[bg])).toBeGreaterThanOrEqual(min);
  });

  test("disabled text is the only text color below AA, so it can't be mistaken for content", () => {
    expect(contrast(color["fg-disabled"], color.canvas)).toBeLessThan(4.5);
  });

  test("colors are 6-digit hex", () => {
    for (const v of Object.values(color)) expect(v).toMatch(/^#[0-9a-f]{6}$/);
  });

  test("type scale: line heights sit on the 4px grid and body text is ≥ 14px", () => {
    for (const [role, t] of Object.entries(typeScale)) {
      const lh = parseFloat(t.lineHeight) * 16;
      expect(lh % 4, `${role} line-height ${lh}px`).toBe(0);
      if (role !== "label" && role !== "caption") expect(parseFloat(t.size) * 16).toBeGreaterThanOrEqual(14);
    }
  });

  test("prose measure stays within 60–68ch", () => {
    expect(measure.prose).toBeGreaterThanOrEqual(measure.min);
    expect(measure.prose).toBeLessThanOrEqual(measure.max);
  });
});

describe("UI source uses semantic tokens only (DESIGN.md §2)", () => {
  const root = fileURLToPath(new URL("..", import.meta.url));
  const walk = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const p = join(dir, name);
      return statSync(p).isDirectory() ? walk(p) : p.endsWith(".tsx") ? [p] : [];
    });
  const files = [...walk(join(root, "app")), ...walk(join(root, "components"))];
  const PALETTE =
    /\b(?:text|bg|border|ring|divide|fill|stroke|decoration|outline|from|via|to|shadow|accent|caret|placeholder)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|white|black)\b/;
  const RAW_COLOR = /#[0-9a-fA-F]{3,8}\b|rgba?\(/;

  test.each(files.map((f) => [f.slice(root.length)]))("%s", (rel) => {
    const lines = readFileSync(join(root, rel), "utf8").split("\n");
    const bad = lines
      .map((l, i) => ({ l, n: i + 1 }))
      .filter(({ l }) => !/^\s*(\/\/|\*|\{\/\*)/.test(l) && (PALETTE.test(l) || RAW_COLOR.test(l)))
      .map(({ l, n }) => `${n}: ${l.trim()}`);
    expect(bad).toEqual([]);
  });
});
