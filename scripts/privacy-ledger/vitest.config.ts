import { defineConfig } from "vitest/config";

// Unit tests only. The integration run against Postgres and MinIO is scripts/db-privacy-ledger-replay.sh.
export default defineConfig({
  test: { include: ["test/**/*.test.ts"], exclude: ["test/**/*.it.test.ts"], environment: "node" },
});
