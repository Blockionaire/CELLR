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
 *
 * What the store needs from this file (docs/mobile/STORE-SUBMISSION.md, section 1, with the sources):
 * - the icon in three states and the splash screen's glass, from `pnpm icons` (scripts/generate-icons.mjs);
 * - one permission, the camera, explained in English and Dutch (CAMERA_TEXT); the photo library and the microphone
 *   keys are removed, because picking a photo needs no permission and the app records no sound;
 * - the privacy manifest: the required-reason APIs the dependencies declare, copied here because App Store Connect
 *   does not read every static pod's own manifest, and the data the app collects, as in the App Privacy answers;
 * - no non-exempt encryption (HTTPS only), so App Store Connect does not ask on every upload;
 * - iPhone only, portrait (docs/mobile/NATIVE-APP-PLAN.md: iPad is not in v1).
 */
const APP_NAME = appName.name; // src/config/app-name.ts
const BUNDLE_ID = "com.blockionaire.winecellar";

/**
 * The one permission, said per language: what the camera is for and when it is used. Written into each language's
 * InfoPlist.strings, next to the name under the icon; English is also the Info.plist's own value (the image picker's
 * plugin below).
 */
const CAMERA_TEXT = {
  en: `${APP_NAME} uses the camera to photograph wine labels, so that it can read the label and find the wine, and to take your profile photo if you want one.`,
  nl: `${APP_NAME} gebruikt de camera om wijnetiketten te fotograferen, zodat het etiket gelezen en de wijn gevonden wordt, en om je profielfoto te maken als je dat wilt.`,
} as const;

const LOCALES = Object.fromEntries(
  Object.entries(CAMERA_TEXT).map(([lang, text]) => [
    lang,
    { ios: { CFBundleDisplayName: APP_NAME, NSCameraUsageDescription: text } },
  ]),
);

/** Every data type the App Privacy answers list: linked to the person, never tracking, for the app's own use. */
const COLLECTED = [
  "NSPrivacyCollectedDataTypeName", // the display name (api/me.ts)
  "NSPrivacyCollectedDataTypeEmailAddress", // the sign-in address (auth/supabase-gateway.ts)
  "NSPrivacyCollectedDataTypePhotosorVideos", // label photos and the profile photo (api/scan.ts, api/photos.ts, api/me.ts)
  "NSPrivacyCollectedDataTypeCustomerSupport", // feedback (api/feedback.ts)
  "NSPrivacyCollectedDataTypeOtherUserContent", // wines, places, tastings, households
  "NSPrivacyCollectedDataTypePurchaseHistory", // what a bottle cost, when and where it was bought (api/bottles.ts)
  "NSPrivacyCollectedDataTypeUserID", // the account id the server keys everything on
  "NSPrivacyCollectedDataTypeProductInteraction", // the server's per-person AI usage rows (budgets)
].map((type) => ({
  NSPrivacyCollectedDataType: type,
  NSPrivacyCollectedDataTypeLinked: true,
  NSPrivacyCollectedDataTypeTracking: false,
  NSPrivacyCollectedDataTypePurposes: ["NSPrivacyCollectedDataTypePurposeAppFunctionality"],
}));

/**
 * The required-reason APIs, as the dependencies' own PrivacyInfo.xcprivacy files declare them (expo-constants,
 * expo-localization, expo-file-system, react-native), keeping only the reasons that describe this app: 0A2A.1 is for
 * SDKs alone, and 85F4.1 is for showing the free space to the person, which the app never does.
 */
const ACCESSED_APIS = [
  {
    NSPrivacyAccessedAPIType: "NSPrivacyAccessedAPICategoryUserDefaults",
    NSPrivacyAccessedAPITypeReasons: ["CA92.1"],
  },
  {
    NSPrivacyAccessedAPIType: "NSPrivacyAccessedAPICategoryFileTimestamp",
    NSPrivacyAccessedAPITypeReasons: ["C617.1"],
  },
  {
    NSPrivacyAccessedAPIType: "NSPrivacyAccessedAPICategorySystemBootTime",
    NSPrivacyAccessedAPITypeReasons: ["35F9.1"],
  },
  {
    NSPrivacyAccessedAPIType: "NSPrivacyAccessedAPICategoryDiskSpace",
    NSPrivacyAccessedAPITypeReasons: ["E174.1"],
  },
];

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
    icon: "./assets/icon.png",
    ios: {
      bundleIdentifier,
      supportsTablet: false,
      // iOS 18 and later: the Home Screen's dark and tinted states (1024 px, square, no transparency).
      icon: {
        light: "./assets/icon.png",
        dark: "./assets/icon-dark.png",
        tinted: "./assets/icon-tinted.png",
      },
      // Sets ITSAppUsesNonExemptEncryption to NO: the app uses HTTPS and the system's keychain, nothing of its own.
      config: { usesNonExemptEncryption: false },
      // Lets the system pick the Dutch strings (LOCALES) for a phone set to Dutch.
      infoPlist: { CFBundleAllowMixedLocalizations: true },
      privacyManifests: {
        NSPrivacyTracking: false,
        NSPrivacyTrackingDomains: [],
        NSPrivacyCollectedDataTypes: COLLECTED,
        NSPrivacyAccessedAPITypes: ACCESSED_APIS,
      },
    },
    // The permission text and the name under the icon, per language (InfoPlist.strings).
    locales: LOCALES,
    plugins: [
      "expo-router",
      "expo-font",
      "expo-localization",
      "expo-web-browser",
      ["expo-secure-store", { faceIDPermission: false }],
      [
        "expo-splash-screen",
        {
          image: "./assets/splash-icon.png", // the glass in ink
          imageWidth: 100,
          resizeMode: "contain",
          backgroundColor: "#f6f1e9", // Maison's canvas
          dark: { image: "./assets/splash-icon-dark.png", backgroundColor: "#0e090b" }, // Noir's canvas
        },
      ],
      [
        "expo-image-picker",
        {
          cameraPermission: CAMERA_TEXT.en,
          // false removes the key: the system's photo picker needs no permission for images.
          photosPermission: false,
          microphonePermission: false,
        },
      ],
    ],
    extra: projectId ? { eas: { projectId } } : {},
  };
};
