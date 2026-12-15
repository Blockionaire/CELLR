import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// The integration run (scripts/db-privacy-ledger-replay.sh): Postgres and MinIO must be up. It drives the app's own
// ledger code (apps/web/src/server/privacy-ledger), whose `server-only` marker is a no-op outside Next.
export default defineConfig({
  resolve: {
    alias: { "server-only": fileURLToPath(new URL("./test/server-only-stub.ts", import.meta.url)) },
  },
  test: {
    include: ["test/**/*.it.test.ts"],
    environment: "node",
    testTimeout: 240_000,
    hookTimeout: 240_000,
    fileParallelism: false,
  },
});
