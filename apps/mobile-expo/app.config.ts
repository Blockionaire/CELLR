import type { ConfigContext, ExpoConfig } from "expo/config";
import appName from "./src/config/app-name.json";
import {
  VARIANTS,
  assertBuild,
  projectIdOf,
  stageOf,
  variantOf,
} from "./src/config/build-check.ts";

/**
 * The app's configuration (replaces app.json). Read by Expo CLI and EAS on the computer that builds; nothing here is
 * secret, and nothing here names an account, a project or a host: those come from the build's environment
 * (README, "Configuration"). The variables the app itself reads at run time are in src/config/env.ts.
 *
 * - CELLR_APP_VARIANT: development, preview or production (eas.json sets it per profile; unset is production). The
 *   development and preview variants get their own bundle identifier, so they can sit next to the store app.
 * - CELLR_EAS_PROJECT_ID: the Expo project's id, which `eas init` creates. Kept out of Git (docs/TOOLS.md). On EAS's
 *   own machine EAS_BUILD_PROJECT_ID says the same.
 *
 * The name and the bundle identifier are in src/config/app-name.json, and nowhere else. The identifier there is a
 * placeholder until the owner decides it: it becomes permanent with the first upload, as the slug does once an Expo
 * project has it. A build with a value that is missing, a placeholder or of the wrong environment stops here
 * (src/config/build-check.ts); Expo Go and the checks need none of them.
 *
 * What the store needs from this file (docs/mobile/STORE-SUBMISSION.md, section 1, with the sources):
 * - the icon in three states and the splash screen's glass, from `pnpm icons` (scripts/generate-icons.mjs);
 * - one permission, the camera, explained in English and Dutch (CAMERA_TEXT); the photo library and the microphone
 *   keys are removed, because picking a photo needs no permission and the app records no sound;
 * - the privacy manifest: the required-reason APIs the dependencies declare, copied here because App Store Connect
 *   does not read every static pod's own manifest, and the data the app collects, as in the App Privacy answers
 *   (src/config/privacy-manifest.test.ts holds both to the installed packages and to src/api);
 * - no non-exempt encryption (only iOS's own), so App Store Connect does not ask on every upload;
 * - iPhone only, portrait (docs/mobile/NATIVE-APP-PLAN.md: iPad is not in v1).
 */
const APP_NAME = appName.name; // src/config/app-name.ts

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

/** Every data type the App Privacy answers list. All linked to the person, none for tracking. */
const COLLECTED = [
  "NSPrivacyCollectedDataTypeName", // the display name (api/me.ts)
  "NSPrivacyCollectedDataTypeEmailAddress", // the sign-in address (auth/supabase-gateway.ts)
  "NSPrivacyCollectedDataTypePhotosorVideos", // label photos and the profile photo (api/scan.ts, api/photos.ts, api/me.ts)
  "NSPrivacyCollectedDataTypeCustomerSupport", // feedback (api/feedback.ts)
  "NSPrivacyCollectedDataTypeOtherUserContent", // wines, places, tastings, households
  "NSPrivacyCollectedDataTypePurchaseHistory", // what a bottle cost, when and where it was bought (api/bottles.ts)
  "NSPrivacyCollectedDataTypeUserID", // the account id the server keys everything on
  "NSPrivacyCollectedDataTypeProductInteraction", // the server's per-person AI usage rows (budgets)
  // What Cloudflare sees of the phone during the robot check before a code (ui/robot-check-view.tsx): its internet
  // address and technical details of its browser. That is personal data, so it is declared as linked, although CELLR
  // tells Cloudflare nothing about who it is. Declared from the first version on, also while the server has the check
  // off, because switching it on needs no new version of the app.
  "NSPrivacyCollectedDataTypeOtherDataTypes",
].map((type) => ({
  NSPrivacyCollectedDataType: type,
  NSPrivacyCollectedDataTypeLinked: true,
  NSPrivacyCollectedDataTypeTracking: false,
  NSPrivacyCollectedDataTypePurposes: ["NSPrivacyCollectedDataTypePurposeAppFunctionality"],
}));

/**
 * The required-reason APIs, as the dependencies' own PrivacyInfo.xcprivacy files declare them (expo-constants,
 * expo-localization, expo-file-system, react-native, and the SDWebImage pod of expo-image), keeping only the reasons
 * that describe this app: 0A2A.1 is for SDKs alone, and 85F4.1 is for showing the free space to the person, which the
 * app never does. 3B52.1 is for the size of a file the person picked: a backup of the old app (device/backup-file.ts).
 */
const ACCESSED_APIS = [
  {
    NSPrivacyAccessedAPIType: "NSPrivacyAccessedAPICategoryUserDefaults",
    NSPrivacyAccessedAPITypeReasons: ["CA92.1"],
  },
  {
    NSPrivacyAccessedAPIType: "NSPrivacyAccessedAPICategoryFileTimestamp",
    NSPrivacyAccessedAPITypeReasons: ["C617.1", "3B52.1"],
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

export default ({ config }: ConfigContext): ExpoConfig => {
  assertBuild({ env: process.env, identity: appName, stage: stageOf(process.env) });
  const bundleIdentifier = `${appName.bundleId}${VARIANTS[variantOf(process.env)].suffix}`;
  const projectId = projectIdOf(process.env);
  return {
    ...config,
    name: APP_NAME,
    slug: "winecellar",
    version: "1.0.0",
    scheme: bundleIdentifier, // the variant's own, so that two of them on one iPhone never answer for each other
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
      // Sets ITSAppUsesNonExemptEncryption to NO: the app uses HTTPS, the system's keychain and
      // CryptoKit's AES for the saved cellar (docs/mobile/SAVED-CELLAR.md): all iOS's own, nothing of its own.
      config: { usesNonExemptEncryption: false },
      infoPlist: {
        // Lets the system pick the Dutch strings (LOCALES) for a phone set to Dutch.
        CFBundleAllowMixedLocalizations: true,
        // Replaces the template's, which also allows plain http inside the local network: a build has https alone.
        NSAppTransportSecurity: { NSAllowsArbitraryLoads: false },
      },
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
      // CFBundleLocalizations: the two languages, for the App Store's list and the app's own language in Settings.
      ["expo-localization", { supportedLocales: { ios: Object.keys(CAMERA_TEXT) } }],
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
      [
        // The scanner's own viewfinder (src/device/live-camera.tsx): pictures only.
        "expo-camera",
        {
          cameraPermission: CAMERA_TEXT.en,
          // Left out, the plugin writes a microphone text: false removes the key, as the app records no sound.
          microphonePermission: false,
          recordAudioAndroid: false,
          // No barcodes are read: its extra pod (ZXingObjC) stays out of the build.
          barcodeScannerEnabled: false,
        },
      ],
      // The tilt of the phone, for the wine in the opening moment's glass (src/features/moments): the accelerometer
      // alone, which iOS gives without asking. false removes the motion text and the pod's motion permission code.
      ["expo-sensors", { motionPermission: false }],
    ],
    extra: projectId ? { eas: { projectId } } : {},
  };
};
