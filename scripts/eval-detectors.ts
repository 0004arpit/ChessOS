/**
 * Detector precision / recall benchmark.
 *
 *   pnpm eval:detectors                                   # built-in labelled fixture (offline)
 *   pnpm eval:detectors --csv lichess_db_puzzle.csv       # a local Lichess puzzle CSV
 *   pnpm eval:detectors --csv puzzles.csv --limit 5000    # first N usable rows (default 5000)
 *   pnpm eval:detectors --verbose                         # also list every mismatch
 *
 * The Lichess CSV never leaves this machine. Themes are mapped with LICHESS_THEME_MAP
 * (fork, pin, skewer, hangingPiece, backRankMate, mateIn1, mateIn2); puzzles without any of them
 * are negative controls.
 */
import { createReadStream } from "node:fs";
import { createInterface } from "node:readline";
import { BUILTIN_CASES, type BenchCase, type BenchReport, caseFromLichessRow, runBenchmark } from "@chessos/core";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function loadCsv(path: string, limit: number): Promise<BenchCase[]> {
  const out: BenchCase[] = [];
  const rl = createInterface({ input: createReadStream(path), crlfDelay: Infinity });
  for await (const line of rl) {
    const c = caseFromLichessRow(line);
    if (c) out.push(c);
    if (out.length >= limit) break;
  }
  rl.close();
  return out;
}

const pct = (x: number | null) => (x === null ? "   —  " : `${(x * 100).toFixed(1).padStart(5)}%`);

function print(report: BenchReport, source: string, ms: number, verbose: boolean) {
  console.log(`\nDetector benchmark · ${source} · ${report.cases} positions · ${ms} ms\n`);
  const head = ["motif".padEnd(24), "TP".padStart(5), "FP".padStart(5), "FN".padStart(5), "Precision", "  Recall", "    F1"];
  console.log(head.join("  "));
  console.log("-".repeat(head.join("  ").length));
  for (const m of report.perMotif) {
    console.log(
      [m.motif.padEnd(24), String(m.tp).padStart(5), String(m.fp).padStart(5), String(m.fn).padStart(5), `   ${pct(m.precision)}`, ` ${pct(m.recall)}`, pct(m.f1)].join("  "),
    );
  }
  console.log("-".repeat(head.join("  ").length));
  const u = report.micro;
  console.log(["micro".padEnd(24), String(u.tp).padStart(5), String(u.fp).padStart(5), String(u.fn).padStart(5), `   ${pct(u.precision)}`, ` ${pct(u.recall)}`, pct(u.f1)].join("  "));
  const a = report.macro;
  console.log(["macro".padEnd(24), "".padStart(5), "".padStart(5), "".padStart(5), `   ${pct(a.precision)}`, ` ${pct(a.recall)}`, pct(a.f1)].join("  "));
  console.log(`\n${report.mismatches.length} position(s) where prediction ≠ label.`);
  if (verbose || report.cases <= 100) {
    for (const x of report.mismatches.slice(0, 50)) {
      console.log(`  ${x.id}: expected [${x.expected.join(", ")}] got [${x.predicted.join(", ")}]`);
    }
  }
}

const csv = arg("--csv");
const limit = Number(arg("--limit") ?? 5000);
if (!Number.isInteger(limit) || limit < 1) {
  console.error("--limit must be a positive integer");
  process.exit(2);
}
const cases = csv ? await loadCsv(csv, limit) : [...BUILTIN_CASES];
if (cases.length === 0) {
  console.error(`No usable puzzles found${csv ? ` in ${csv}` : ""}.`);
  process.exit(1);
}
const t0 = Date.now();
const report = runBenchmark(cases);
print(report, csv ? `Lichess CSV (${csv})` : "built-in fixture", Date.now() - t0, process.argv.includes("--verbose"));
