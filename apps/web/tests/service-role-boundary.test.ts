import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

// Guard for the CLAUDE.md hard rule: the Supabase service-role key never reaches client code.
const ROOT = join(import.meta.dirname, "..");
const SCAN = ["app", "components", "lib", "proxy.ts", "next.config.ts"];

function files(p: string): string[] {
  const abs = join(ROOT, p);
  if (statSync(abs).isFile()) return [abs];
  return readdirSync(abs).flatMap((f) => files(join(p, f)));
}

const sources = SCAN.flatMap(files)
  .filter((f) => /\.(ts|tsx|js|mjs)$/.test(f) && !f.endsWith(".test.ts"))
  .map((f) => ({ path: relative(ROOT, f), text: readFileSync(f, "utf8") }));

describe("service-role key boundary", () => {
  it("is only referenced from server-only modules", () => {
    for (const { path, text } of sources) {
      if (!/SERVICE_ROLE/.test(text)) continue;
      expect(text, `${path} must import "server-only"`).toMatch(/import\s+["']server-only["']/);
      expect(text, `${path} must not be a client module`).not.toMatch(/^\s*["']use client["']/m);
    }
  });

  it("is never exposed through a NEXT_PUBLIC_ variable", () => {
    for (const { path, text } of sources) {
      expect(text, path).not.toMatch(/NEXT_PUBLIC_[A-Z_]*SERVICE/);
    }
  });
});
