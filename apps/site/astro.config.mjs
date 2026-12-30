import { fileURLToPath } from "node:url";
import { defineConfig } from "astro/config";

// Which wine labels the site shows: a folder in labels/ (labels/README.md).
const labels = process.env.CELLR_LABELS || "own";

export default defineConfig({
  output: "static",
  trailingSlash: "never",
  build: { format: "file" },
  devToolbar: { enabled: false },
  vite: {
    resolve: {
      alias: { "@labels": fileURLToPath(new URL(`./labels/${labels}`, import.meta.url)) },
    },
    build: { assetsInlineLimit: 0, chunkSizeWarningLimit: 900 }, // scripts stay files: the security policy allows no inline ones
  },
});
