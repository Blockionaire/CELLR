import js from "@eslint/js";
import globals from "globals";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: [
      "dist",
      ".astro",
      ".wrangler",
      "worker-configuration.d.ts",
      "labels/*",
      "!labels/own",
    ],
  },
  js.configs.recommended,
  {
    files: ["src/**/*.js", "public/**/*.js", "labels/**/*.js", "studio/*.js"],
    languageOptions: { globals: globals.browser },
  },
  {
    files: ["studio/shoot.mjs"],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
  },
  { files: ["*.config.*"], languageOptions: { globals: globals.node } },
  { files: ["**/*.ts"], extends: [tseslint.configs.strict] },
  { files: ["src/scripts/**/*.js"], rules: { "no-unused-expressions": "off" } },
);
