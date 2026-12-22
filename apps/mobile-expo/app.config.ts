import type { ConfigContext, ExpoConfig } from "expo/config";
import appName from "./src/config/app-name.json";

/**
 * The app's configuration (replaces app.json). Read by Expo CLI and EAS on the computer that builds; nothing here is
 * secret, and nothing here names an account, a project or a host: those come from the build's environment
 * (README, "Configuration"). The variables the app itself reads at run time are in src/config/env.ts.
 *
 * - CELLR_APP_VARIANT: development, preview or production (eas.json sets it per profile; unset is production). The
 *   development and preview variants get their own bundle identifier, so they can sit next to the store app.
 * - CELLR_IOS_BUNDLE_ID: replaces the bundle identifier below, whole, for any variant.
 * - CELLR_EAS_PROJECT_ID: the Expo project's id, which `eas init` creates. Kept out of Git (docs/TOOLS.md).
 *
 * The bundle identifier, the slug and the scheme become permanent once an app record or an Expo project uses them.
 */
const APP_NAME = appName.name; // src/config/app-name.ts
const BUNDLE_ID = "com.blockionaire.winecellar";

const VARIANT_SUFFIX = { development: ".dev", preview: ".preview", production: "" } as const;
type Variant = keyof typeof VARIANT_SUFFIX;

function variant(): Variant {
  const value = process.env.CELLR_APP_VARIANT?.trim() || "production";
  if (!(value in VARIANT_SUFFIX)) {
    throw new Error(`CELLR_APP_VARIANT must be one of: ${Object.keys(VARIANT_SUFFIX).join(", ")}.`);
  }
  return value as Variant;
}

export default ({ config }: ConfigContext): ExpoConfig => {
  const bundleIdentifier =
    process.env.CELLR_IOS_BUNDLE_ID?.trim() || `${BUNDLE_ID}${VARIANT_SUFFIX[variant()]}`;
  const projectId = process.env.CELLR_EAS_PROJECT_ID?.trim();
  return {
    ...config,
    name: APP_NAME,
    slug: "winecellar",
    version: "0.1.0",
    scheme: BUNDLE_ID,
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
          cameraPermission: `${APP_NAME} uses the camera to photograph a wine label.`,
          photosPermission: `${APP_NAME} opens one photo of a wine label that you pick.`,
          microphonePermission: false,
        },
      ],
    ],
    extra: projectId ? { eas: { projectId } } : {},
  };
};
