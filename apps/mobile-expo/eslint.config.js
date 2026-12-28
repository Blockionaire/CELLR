// Flat config, as `npx expo lint` sets it up (https://docs.expo.dev/guides/using-eslint/), plus this app's own
// boundaries. They are lint errors, not guidelines: each one keeps a rule of docs/mobile/NATIVE-AUTH-CONTRACT.md
// from depending on someone remembering it.
const { defineConfig, globalIgnores } = require("eslint/config");
const expoConfig = require("eslint-config-expo/flat");

const TESTS = ["**/*.test.ts", "**/*.test.tsx"];

/** `no-restricted-imports` blocks must cover disjoint file sets: in flat config the last match replaces earlier ones. */
const NEVER = [
  {
    group: ["@react-native-async-storage/*"],
    message:
      "Tokens live in the Keychain only (contract §3.2). AsyncStorage is not used in this app.",
  },
  {
    group: ["@cellr/domain/intelligence", "@cellr/domain/intelligence/*", "**/packages/domain/**"],
    message: "The engines and their knowledge are server-only. Call /api/v1.",
  },
  {
    group: ["server-only", "**/apps/web/**", "@cellr/web", "@cellr/web/*"],
    message: "The client shares @cellr/domain with the server, nothing else.",
  },
  {
    group: [
      "react-native-svg/css",
      "react-native-svg/css/*",
      "react-native-svg/src/css/*",
      "react-native-svg/lib/*/css/*",
    ],
    message:
      "react-native-svg's CSS entry needs css-select and css-tree, which the root package.json removes (pnpm.overrides) for their audit advisories. Draw with the components from react-native-svg itself.",
  },
];
const SUPABASE = {
  group: ["@supabase/*"],
  message:
    "Only src/auth/supabase-gateway.ts talks to Supabase (Auth only). Data goes through /api/v1.",
};
const KEYCHAIN = {
  group: ["expo-secure-store"],
  message:
    "Only src/device/secure-storage.ts touches the Keychain, so every item gets the same protection.",
};
const CAMERA = {
  group: ["expo-image-picker", "expo-image-manipulator"],
  message:
    "Only src/device/camera.ts takes photos, so every photo file is registered and wiped (scan/photo-files.ts).",
};
const LIVE_CAMERA = {
  group: ["expo-camera"],
  message:
    "Only src/device/live-camera.tsx shows the live camera: pictures only, never sound, its files handed to src/device/camera.ts.",
};
const WEB_VIEW = {
  group: ["react-native-webview", "react-native-webview/*"],
  message:
    "Only src/ui/robot-check-view.tsx shows a web page inside the app: CELLR's own robot check, and no other page.",
};
const OWN_FILES = [
  "src/auth/supabase-gateway.ts",
  "src/device/secure-storage.ts",
  "src/device/camera.ts",
  "src/device/live-camera.tsx",
  "src/ui/robot-check-view.tsx",
];

module.exports = defineConfig([
  globalIgnores(["dist/**", "dist-plain/**", ".expo/**", "ios/**", "android/**", "expo-env.d.ts"]),
  expoConfig,
  {
    files: ["src/**/*.{ts,tsx}"],
    ignores: [...OWN_FILES, ...TESTS],
    rules: {
      "no-restricted-imports": [
        "error",
        { patterns: [...NEVER, SUPABASE, KEYCHAIN, CAMERA, LIVE_CAMERA, WEB_VIEW] },
      ],
    },
  },
  {
    files: ["src/ui/robot-check-view.tsx"],
    rules: {
      "no-restricted-imports": [
        "error",
        { patterns: [...NEVER, SUPABASE, KEYCHAIN, CAMERA, LIVE_CAMERA] },
      ],
    },
  },
  {
    files: ["src/auth/supabase-gateway.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        { patterns: [...NEVER, KEYCHAIN, CAMERA, LIVE_CAMERA, WEB_VIEW] },
      ],
    },
  },
  {
    files: ["src/device/secure-storage.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        { patterns: [...NEVER, SUPABASE, CAMERA, LIVE_CAMERA, WEB_VIEW] },
      ],
    },
  },
  {
    files: ["src/device/camera.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        { patterns: [...NEVER, SUPABASE, KEYCHAIN, LIVE_CAMERA, WEB_VIEW] },
      ],
    },
  },
  {
    files: ["src/device/live-camera.tsx"],
    rules: {
      "no-restricted-imports": [
        "error",
        { patterns: [...NEVER, SUPABASE, KEYCHAIN, CAMERA, WEB_VIEW] },
      ],
    },
  },
  {
    files: ["src/**/*.{ts,tsx}"],
    ignores: TESTS,
    rules: {
      // A token, an e-mail address or a household's data must never reach a log (contract §3.2).
      "no-console": "error",
    },
  },
  {
    // Build-time configuration is read in exactly one file; Expo only inlines the literal dot-notation form.
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/config/env.ts", ...TESTS],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: "MemberExpression[object.name='process'][property.name='env']",
          message: "Read configuration through src/config/env.ts.",
        },
      ],
    },
  },
]);
