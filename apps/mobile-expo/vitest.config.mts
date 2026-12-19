import { defineConfig } from "vitest/config";

// The unit tests cover this client's own rules (token store, renewal, sign-out, API client, configuration), which are
// plain TypeScript: no React Native module is loaded, so they run under Node with Vitest, like the rest of the
// repository. A test that renders a screen would need Expo's Jest preset instead (README, "Checks").
export default defineConfig({
  test: { include: ["src/**/*.test.ts"], environment: "node", clearMocks: true },
});
