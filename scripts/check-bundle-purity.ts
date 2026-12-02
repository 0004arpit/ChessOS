/**
 * Bundle purity guard (CI): the browser bundle must never contain server-only code, secrets,
 * the core engine internals, or a local-development Supabase URL.
 *
 *   pnpm check:bundle                 # scans apps/web/.next/static (run after `pnpm build`)
 *   pnpm check:bundle path/to/static  # another directory
 *
 * Exits 1 listing every hit. Checks:
 *   - forbidden terms (server-only modules, admin client, engine internals, local URLs);
 *   - any JWT whose `role` claim is not "anon" (a service_role key would be "service_role");
 *   - `sb_secret_` followed by key material (the bare library format check is allowed);
 *   - the value of SUPABASE_SERVICE_ROLE_KEY itself, when it is set in the environment.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const root = process.argv[2] ?? "apps/web/.next/static";

const FORBIDDEN = [
  "SUPABASE_SERVICE_ROLE_KEY",
  "createAdminClient",
  "insights-store",
  "hitRateLimit",
  "acquire_import_lease",
  "explainPuzzle",
  "seeMove",
  "createsPinOrSkewer",
  "tacticMotifsOfMove",
  "BOOK_LINES",
  // A local Supabase URL inlined at build time always has a port (http://127.0.0.1:54321).
  // The bare strings "127.0.0.1" and "http://localhost:9999" are supabase-js library code (its
  // allowed-hosts list and a GoTrue default), present in every build, so they are NOT matched.
  "127.0.0.1:",
  "localhost:5432", // 54321 API, 54322 DB, 54323 Studio, 54324 Mailpit
];

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

let files: string[];
try {
  files = walk(root);
} catch {
  console.error(`[check-bundle] ${root} not found. Run \`pnpm build\` first.`);
  process.exit(1);
}
if (files.length === 0) {
  console.error(`[check-bundle] ${root} is empty.`);
  process.exit(1);
}

const problems: string[] = [];
const secretValue = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
const JWT = /eyJ[A-Za-z0-9_-]{8,}\.(eyJ[A-Za-z0-9_-]{8,})\.[A-Za-z0-9_-]{8,}/g;
const SB_SECRET_KEY = /sb_secret_[A-Za-z0-9_-]{16,}/;

for (const file of files) {
  const text = readFileSync(file, "utf8");
  const rel = relative(root, file);
  for (const term of FORBIDDEN) if (text.includes(term)) problems.push(`${rel}: contains "${term}"`);
  if (SB_SECRET_KEY.test(text)) problems.push(`${rel}: contains sb_secret_ key material`);
  if (secretValue && secretValue.length > 20 && text.includes(secretValue)) problems.push(`${rel}: contains the SUPABASE_SERVICE_ROLE_KEY value`);
  for (const m of text.matchAll(JWT)) {
    let role = "undecodable";
    try {
      role = String((JSON.parse(Buffer.from(m[1]!, "base64url").toString("utf8")) as { role?: unknown }).role);
    } catch {
      /* keep "undecodable" */
    }
    if (role !== "anon") problems.push(`${rel}: embeds a JWT with role "${role}"`);
  }
}

if (problems.length > 0) {
  console.error(`[check-bundle] FAILED: ${problems.length} problem(s) in ${files.length} files under ${root}`);
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}
console.log(`[check-bundle] OK: ${files.length} files under ${root}; 0 forbidden terms, no non-anon JWTs, no secret keys.`);
