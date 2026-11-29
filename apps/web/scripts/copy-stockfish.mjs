// Copies the Stockfish 19 lite single-threaded engine (JS + WASM) into
// public/stockfish/ so the browser can load it as a plain Web Worker script.
// The single-threaded build needs no SharedArrayBuffer, so no COOP/COEP headers.
// The .js file finds its .wasm by swapping its own URL's extension, so both
// files must keep the same base name and sit side by side.
import { copyFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const pkgDir = dirname(require.resolve("stockfish/package.json"));
const outDir = join(dirname(fileURLToPath(import.meta.url)), "..", "public", "stockfish");

const files = [
  ["bin/stockfish-19-lite-single.js", "stockfish-19-lite-single.js"],
  ["bin/stockfish-19-lite-single.wasm", "stockfish-19-lite-single.wasm"],
  ["Copying.txt", "COPYING.txt"], // GPL-3.0 license travels with the binary
];

mkdirSync(outDir, { recursive: true });
for (const [from, to] of files) {
  copyFileSync(join(pkgDir, from), join(outDir, to));
}
console.log(`[copy-stockfish] copied ${files.length} files to public/stockfish/`);
