# Chessus

Game analysis and tactics training for Chess.com players under 2000. Live at <https://chessus.vercel.app>.

- Import your public Chess.com games (or upload PGN).
- Analyze them with Stockfish 19, which runs **in your browser** (a Web Worker), never on the server.
- Find recurring tactical weaknesses (forks, hanging pieces, pins, back-rank mates).
- Train them with spaced-repetition puzzles built from your own mistakes.

Desktop browsers only (≥ 1024 px). Not affiliated with Chess.com or Lichess.

## Stack

Next.js (App Router) + TypeScript on Vercel · Supabase (Postgres, Auth, row-level security) · chess.js and react-chessboard · Stockfish 19 lite single-threaded · Zod on every route · Vitest.

```
apps/web/            Next.js app: pages, route handlers, Web Worker
packages/core/       pure TypeScript chess logic: accuracy, SEE, tactic detectors, weakness math
scripts/             offline scripts (detector evaluation, bundle purity check)
supabase/migrations/ SQL schema and RLS policies
supabase/tests/      RLS policy tests against a local Supabase
```

## Getting started

Requirements: Node ≥ 20, pnpm (via `corepack enable`), Docker (for local Supabase).

```bash
pnpm install
pnpm db:start                      # local Supabase
cp .env.example apps/web/.env.local  # then fill in the values printed by `supabase status`
pnpm dev                           # http://localhost:3000
```

## Checks

| Command | What it does |
|---|---|
| `pnpm typecheck` | TypeScript across core, web, scripts and RLS tests |
| `pnpm test` | Unit tests (core + web) |
| `pnpm test:rls` | Row-level security tests (needs `pnpm db:start`) |
| `pnpm eval:detectors` | Tactic detector regression benchmark |
| `pnpm build` | Production build (copies and verifies the Stockfish files first) |
| `pnpm check:bundle` | Fails if secrets or server-only code reach the client bundle (run on a build without local env) |
| `pnpm audit --prod --audit-level high` | Dependency audit |

## Performance baseline (local)

`apps/web/scripts/perf-seed.mjs` creates a local-only account with 1,500 games, and
`apps/web/scripts/perf-measure.mjs` reports server timing, Supabase round trips and first-load JS per
route. Both refuse to run against a non-local Supabase. Usage is in the header of `perf-measure.mjs`.

## License

GPL-3.0 (Stockfish is GPL-3.0). See [LICENSE](LICENSE).
