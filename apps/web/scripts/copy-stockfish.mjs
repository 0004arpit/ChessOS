// Copies the Stockfish 19 lite single-threaded engine (JS + WASM) into
// public/stockfish/ so the browser can load it as a plain Web Worker script.
// The single-threaded build needs no SharedArrayBuffer, so no COOP/COEP headers.
// The .js file finds its .wasm by swapping its own URL's extension, so both
// files must keep the same base name and sit side by side.
//
// Supply-chain guard (audit SEC-13): the engine runs as a same-origin Worker, so the exact
// package version and the SHA-256 of both engine files are pinned. A different version or a
// tampered file fails predev/prebuild instead of being served to users.
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const EXPECTED_VERSION = "19.0.1";
const EXPECTED_SHA256 = {
  "bin/stockfish-19-lite-single.js": "ccb130d7ff29408531c47d859a49f91d59d4f482d05a53eb1a3231a4f624c91a",
  "bin/stockfish-19-lite-single.wasm": "ee4f115bdb2d32cadf96cada104a05b5ec257d7ad6f57582190b49bc71f096de",
};

const require = createRequire(import.meta.url);
const pkgJson = require.resolve("stockfish/package.json");
const pkgDir = dirname(pkgJson);
const outDir = join(dirname(fileURLToPath(import.meta.url)), "..", "public", "stockfish");

const { version } = JSON.parse(readFileSync(pkgJson, "utf8"));
if (version !== EXPECTED_VERSION) {
  throw new Error(`[copy-stockfish] expected stockfish@${EXPECTED_VERSION}, found ${version}. Update the pins on purpose.`);
}
for (const [file, expected] of Object.entries(EXPECTED_SHA256)) {
  const actual = createHash("sha256").update(readFileSync(join(pkgDir, file))).digest("hex");
  if (actual !== expected) throw new Error(`[copy-stockfish] SHA-256 mismatch for ${file}: ${actual}`);
}

const files = [
  ["bin/stockfish-19-lite-single.js", "stockfish-19-lite-single.js"],
  ["bin/stockfish-19-lite-single.wasm", "stockfish-19-lite-single.wasm"],
  ["Copying.txt", "COPYING.txt"], // GPL-3.0 license travels with the binary
];

mkdirSync(outDir, { recursive: true });
for (const [from, to] of files) {
  copyFileSync(join(pkgDir, from), join(outDir, to));
}
console.log(`[copy-stockfish] verified stockfish@${version} (sha256) and copied ${files.length} files to public/stockfish/`);
