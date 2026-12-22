import type { ConfigContext, ExpoConfig } from "expo/config";

/**
 * The app's configuration (replaces app.json). Read by Expo CLI and EAS on the computer that builds; nothing here is
 * secret, and nothing here names an account, a project or a host: those come from the build's environment
 * (README, "Configuration"). The variables the app itself reads at run time are in src/config/env.ts.
 *
 * - CELLR_IOS_BUNDLE_ID: the iOS bundle identifier. The owner's decision D3 (docs/mobile/NATIVE-APP-PLAN.md §6) is
 *   still open, so without it the build gets a placeholder that can never ship: Expo Go ignores it, and an EAS build
 *   for TestFlight needs the real one set as an EAS environment variable.
 * - CELLR_EAS_PROJECT_ID: the Expo project's id, which `eas init` creates. Kept out of Git (docs/TOOLS.md).
 */
const PLACEHOLDER_BUNDLE_ID = "com.example.cellr.unset";

export default ({ config }: ConfigContext): ExpoConfig => {
  const bundleIdentifier = process.env.CELLR_IOS_BUNDLE_ID?.trim() || PLACEHOLDER_BUNDLE_ID;
  const projectId = process.env.CELLR_EAS_PROJECT_ID?.trim();
  return {
    ...config,
    name: "CELLR",
    slug: "cellr",
    version: "0.1.0",
    scheme: "cellr",
    orientation: "portrait",
    // Maison when the iPhone is light, Noir when it is dark (src/ui/theme.ts).
    userInterfaceStyle: "automatic",
    platforms: ["ios"],
    ios: {
      bundleIdentifier,
      supportsTablet: false,
      config: { usesNonExemptEncryption: false },
    },
    plugins: [
      "expo-router",
      "expo-font",
      "expo-localization",
      "expo-web-browser",
      ["expo-secure-store", { faceIDPermission: false }],
      [
        "expo-splash-screen",
        {
          backgroundColor: "#f6f1e9", // Maison's canvas
          dark: { backgroundColor: "#0e090b" }, // Noir's canvas
        },
      ],
      [
        "expo-image-picker",
        {
          cameraPermission: "CELLR uses the camera to photograph a wine label.",
          photosPermission: "CELLR opens one photo of a wine label that you pick.",
          microphonePermission: false,
        },
      ],
    ],
    extra: projectId ? { eas: { projectId } } : {},
  };
};
