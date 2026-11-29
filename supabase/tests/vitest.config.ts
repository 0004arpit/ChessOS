import { defineConfig } from "vitest/config";

// RLS integration tests: need a running local stack (`pnpm db:start`).
export default defineConfig({
  test: {
    root: "supabase/tests",
    include: ["**/*.test.ts"],
    environment: "node",
    testTimeout: 30_000,
    hookTimeout: 60_000,
    fileParallelism: false,
  },
});
