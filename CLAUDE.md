# ChessOS

Desktop-only, multi-user Chess.com game analyzer for players under 2000. Free-tier architecture: Stockfish runs in a browser Web Worker, never on the server.

## Repo Layout
- `apps/web/` — Next.js (App Router), route handlers, Web Worker
- `packages/core/` — Pure TypeScript (no React, no DB): win%, accuracy, SEE, tactic detectors, weakness math
- `scripts/` — Offline scripts (Lichess puzzle evaluation, demo seeding)
- `supabase/migrations/` — SQL schema and RLS policies
- `docs/decisions/` — Short ADRs for major decisions

## Commands
- Typecheck: `pnpm typecheck`
- Unit tests: `pnpm test`
- Detector eval: `pnpm eval:detectors`

## Hard Rules
- Never run Stockfish or heavy compute in Next.js route handlers.
- Validate every API route input with Zod; validate submitted engine moves with `chess.js`.
- Never expose the Supabase service-role key to client code.
- Every user-owned table must have `user_id` and RLS enabled.
- Keep `packages/core` free of React and Supabase imports.
