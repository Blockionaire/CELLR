import { defineConfig } from "vitest/config";

// Wall-clock timing checks (`*.timing.ts`): by hand on a quiet machine, never in `pnpm test` or the pull-request job,
// where a busy runner makes time comparisons flake. The unit tests prove the same properties by counting work.
//   pnpm --filter @cellr/domain test:timing
export default defineConfig({ test: { include: ["src/**/*.timing.ts"], environment: "node" } });
