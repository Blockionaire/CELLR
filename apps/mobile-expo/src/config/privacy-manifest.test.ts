import { existsSync, readFileSync, readdirSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { ConfigContext } from "expo/config";
import { beforeAll, describe, expect, it } from "vitest";
import appConfig from "../../app.config";

/**
 * The privacy manifest against what is installed and what is sent. App Store Connect refuses an upload that uses a
 * required-reason API without its reason, and it does not read every static pod's own manifest
 * (https://docs.expo.dev/guides/apple-privacy/), so app.config.ts repeats them.
 *
 * A native package that is added, or one that declares something new after an update, fails here until a person has
 * read its PrivacyInfo.xcprivacy and written it down below.
 */
const app = fileURLToPath(new URL("../../", import.meta.url));
const manifest = appConfig({ config: {} } as ConfigContext).ios?.privacyManifests;

type Reasons = Record<string, string[]>;
const NONE: Reasons = {};

/** Every package with iOS code of its own, and the reasons its manifests name. */
const REVIEWED: Record<string, Reasons> = {
  "@expo/dom-webview": NONE,
  "@expo/log-box": NONE,
  expo: NONE,
  "expo-asset": NONE,
  // 58.0.7: no PrivacyInfo.xcprivacy, and its Swift (UIVisualEffectView) uses no required-reason API (read 2026-12-24)
  "expo-blur": NONE,
  "expo-camera": NONE,
  "expo-constants": { UserDefaults: ["CA92.1"] },
  "expo-crypto": NONE,
  "expo-file-system": {
    DiskSpace: ["85F4.1", "E174.1"],
    FileTimestamp: ["0A2A.1", "3B52.1"],
  },
  "expo-font": NONE,
  "expo-gl": NONE,
  "expo-glass-effect": NONE,
  "expo-haptics": NONE,
  "expo-image": NONE,
  "expo-image-manipulator": NONE,
  "expo-image-picker": NONE,
  "expo-keep-awake": NONE,
  "expo-linear-gradient": NONE,
  "expo-linking": NONE,
  "expo-localization": { UserDefaults: ["CA92.1"] },
  "expo-modules-core": NONE,
  "expo-modules-jsi": NONE,
  "expo-network": NONE,
  "expo-router": NONE,
  "expo-secure-store": NONE,
  "expo-splash-screen": NONE,
  "expo-status-bar": NONE,
  // 58.0.3: no PrivacyInfo.xcprivacy, and its Swift uses no required-reason API (read 2026-12-28)
  "expo-store-review": NONE,
  "expo-symbols": NONE,
  "expo-web-browser": NONE,
  "react-native": {
    FileTimestamp: ["C617.1"],
    SystemBootTime: ["35F9.1"],
    UserDefaults: ["CA92.1"],
  },
  "react-native-gesture-handler": NONE,
  // The app uses neither. They are optional peers of Expo's packages, installed (pnpm.overrides pins them), and what
  // is installed is built in.
  "react-native-reanimated": NONE,
  "react-native-safe-area-context": NONE,
  "react-native-screens": NONE,
  "react-native-svg": NONE,
  "react-native-webview": NONE, // ships no manifest and names no such API (read at 14.0.1)
  "react-native-worklets": NONE,
};

/**
 * Pods from outside npm that those packages bring in, with the reasons in their own repositories (read 2026-12-24;
 * nothing in node_modules can tell).
 */
const OUTSIDE_PODS: Record<string, Reasons> = {
  SDWebImage: { FileTimestamp: ["C617.1"] },
  SDWebImageAVIFCoder: NONE,
  SDWebImageSVGCoder: NONE,
  SDWebImageWebPCoder: NONE,
  "libavif/libdav1d": NONE,
};

/**
 * A podspec that lies in a package and is not built: expo-camera's barcode reader (and its ZXingObjC), which
 * app.config.ts switches off. store-config.test.ts holds that switch; without it these pods need looking at.
 */
const NOT_BUILT = ["ExpoCameraBarcodeScanning.podspec"];

/** React Native's own pods, which its manifests above cover, and Expo's. */
const KNOWN_PODS =
  /^(React|RCT|Yoga|hermes-engine|RNWorklets|ExpoModules|react-native-safe-area-context)/;

/** Reasons a dependency names that this app does not repeat, and why. */
const NOT_REPEATED: Record<string, string> = {
  "0A2A.1": "for a third-party SDK's wrapper functions alone; an app may not declare it",
  "85F4.1": "for showing the free disk space to the person, which the app never does",
};

/** Left out on purpose (pnpm.overrides in the root package.json); neither is native. */
const LEFT_OUT = ["css-select", "css-tree"];

interface Package {
  dependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
}
const json = (path: string) => JSON.parse(readFileSync(path, "utf8")) as Package;

/** A package as Node finds it from a folder (pnpm's links followed). */
function find(from: string, name: string): string | null {
  for (let dir = from; ; dir = dirname(dir)) {
    const at = join(dir, "node_modules", name);
    if (existsSync(join(at, "package.json"))) return realpathSync(at);
    if (dirname(dir) === dir) return null;
  }
}

const podspecs = (at: string): string[] =>
  [at, join(at, "ios"), join(at, "apple")]
    .filter((dir) => existsSync(dir))
    .flatMap((dir) =>
      readdirSync(dir)
        .filter((f) => f.endsWith(".podspec") && !NOT_BUILT.includes(f))
        .map((f) => join(dir, f)),
    );

function manifests(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (["node_modules", "android", "local-maven-repo"].includes(entry.name)) return [];
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return manifests(path);
    return entry.name.endsWith(".xcprivacy") ? [path] : [];
  });
}

/** Category to reasons, from the property list's text. */
function reasonsIn(files: string[]): Reasons {
  const found: Record<string, Set<string>> = {};
  for (const file of files) {
    let category = "";
    for (const [token] of readFileSync(file, "utf8").matchAll(
      /NSPrivacyAccessedAPICategory\w+|\b[0-9A-F]{4}\.\d\b/g,
    )) {
      if (token.startsWith("NSPrivacy"))
        category = token.replace("NSPrivacyAccessedAPICategory", "");
      else (found[category] ??= new Set()).add(token);
    }
  }
  return Object.fromEntries(Object.entries(found).map(([k, v]) => [k, [...v].sort()]));
}

const installed = new Map<string, string>(); // name to folder, those with iOS code
const missing = new Set<string>();

beforeAll(() => {
  const seen = new Set<string>();
  const queue = [app];
  for (let from = queue.pop(); from; from = queue.pop()) {
    const { dependencies = {}, peerDependencies = {} } = json(join(from, "package.json"));
    for (const name of [...Object.keys(dependencies), ...Object.keys(peerDependencies)]) {
      const at = find(from, name);
      if (!at) {
        if (name in dependencies && !LEFT_OUT.includes(name)) missing.add(name);
        continue;
      }
      if (seen.has(at)) continue;
      seen.add(at);
      queue.push(at);
      if (podspecs(at).length > 0) installed.set(name, at);
    }
  }
}, 60_000);

describe("required-reason APIs", () => {
  const declared: Reasons = Object.fromEntries(
    (manifest?.NSPrivacyAccessedAPITypes ?? []).map((api) => [
      api.NSPrivacyAccessedAPIType.replace("NSPrivacyAccessedAPICategory", ""),
      api.NSPrivacyAccessedAPITypeReasons,
    ]),
  );

  it("every native package installed has been looked at", () => {
    expect([...missing], "not installed: run pnpm install").toEqual([]);
    expect([...installed.keys()].sort()).toEqual(Object.keys(REVIEWED).sort());
  });

  it("each one still declares what was written down", () => {
    const now = Object.fromEntries(
      [...installed].map(([name, at]) => [name, reasonsIn(manifests(at))]),
    );
    for (const [name, reasons] of Object.entries(now))
      expect(reasons, name).toEqual(REVIEWED[name]);
  }, 60_000);

  it("and so do the pods that come from outside npm", () => {
    const outside = [...installed.values()]
      .flatMap(podspecs)
      .flatMap((file) => [
        ...readFileSync(file, "utf8").matchAll(/\.dependency\s*\(?\s*['"]([^'"]+)['"]/g),
      ])
      .map(([, name = ""]) => name)
      .filter((name) => !KNOWN_PODS.test(name));
    expect([...new Set(outside)].sort()).toEqual(Object.keys(OUTSIDE_PODS).sort());
  });

  it("the barcode reader's pod is not one of those Expo builds", () => {
    const at = join(installed.get("expo-camera") ?? "", "expo-module.config.json");
    const { apple } = JSON.parse(readFileSync(at, "utf8")) as { apple: { podspecPath: string[] } };
    expect(apple.podspecPath).toEqual(["ios/ExpoCamera.podspec"]);
  });

  it("the app declares each of those reasons, except the ones that are not about an app like this", () => {
    const needed: Record<string, Set<string>> = {};
    for (const reasons of [...Object.values(REVIEWED), ...Object.values(OUTSIDE_PODS)])
      for (const [category, list] of Object.entries(reasons))
        for (const reason of list)
          if (!(reason in NOT_REPEATED)) (needed[category] ??= new Set()).add(reason);
    const sorted = (r: Record<string, Iterable<string>>) =>
      Object.fromEntries(Object.entries(r).map(([k, v]) => [k, [...v].sort()]));
    expect(sorted(declared)).toEqual(sorted(needed));
  });
});

/**
 * What each file of src/api sends to the server, by Apple's names for it. The App Privacy answers
 * (docs/mobile/STORE-SUBMISSION.md, section 3) and app.config.ts list the same types. A new file needs a line here,
 * and a type that is not declared yet needs those two changed first.
 */
const SENDS: Record<string, string[]> = {
  "add-lookup": [], // the random keys of adds, to read which went in: it keeps nothing
  bottles: ["OtherUserContent", "PurchaseHistory"],
  catalog: ["OtherUserContent"],
  cellar: [],
  client: ["UserID"], // the session's token on every call
  consent: ["OtherUserContent"],
  contribution: ["OtherUserContent"], // a yes or no: whether the wines they add may help the shared list
  export: [],
  extras: ["OtherUserContent"],
  faults: [], // development only: drops an answer
  feedback: ["CustomerSupport"],
  friends: ["Name", "OtherUserContent"],
  home: [],
  "household-header": [],
  households: ["OtherUserContent"],
  import: ["OtherUserContent", "PurchaseHistory"],
  insight: ["ProductInteraction"], // each call is counted for the person's AI budget
  journal: [],
  keys: [],
  me: ["Name", "EmailAddress", "PhotosorVideos"],
  multipart: [],
  photos: ["PhotosorVideos"],
  places: ["OtherUserContent"],
  "query-cache": [],
  safety: ["CustomerSupport"],
  scan: ["PhotosorVideos", "ProductInteraction"],
  "scan-sessions": ["OtherUserContent"],
  "server-profiles": [], // talks to no server: remembers in memory which adds the server profiles itself
  "smart-places": ["OtherUserContent"], // a new place's design: its shelves, zones and set temperatures
  stats: [],
  taste: ["OtherUserContent"],
  tastings: ["OtherUserContent"],
  wines: ["OtherUserContent"],
  wishlist: ["OtherUserContent"],
  "write-runner": [],
};

/**
 * What leaves the phone without passing src/api: the robot check's page (ui/robot-check-view.tsx) is Cloudflare's to
 * read, and Cloudflare sees the phone's internet address and technical details of its browser. Apple counts what a web
 * view inside an app collects as the app's. An internet address is personal data, so it is declared as linked, like the rest.
 */
const SENDS_ELSEWHERE = ["OtherDataTypes"];

describe("collected data", () => {
  const types = manifest?.NSPrivacyCollectedDataTypes ?? [];
  const names = types.map((t) =>
    t.NSPrivacyCollectedDataType.replace("NSPrivacyCollectedDataType", ""),
  );

  it("every file that talks to the server says what it sends", () => {
    const files = readdirSync(join(app, "src/api"))
      .filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"))
      .map((f) => f.replace(/\.ts$/, ""));
    expect(files.sort()).toEqual(Object.keys(SENDS).sort());
  });

  it("what is sent is declared, and nothing more", () => {
    expect([...names].sort()).toEqual(
      [...new Set([...Object.values(SENDS).flat(), ...SENDS_ELSEWHERE])].sort(),
    );
  });

  it("is linked to the person, for the app to work, never for tracking", () => {
    expect(manifest?.NSPrivacyTracking).toBe(false);
    expect(manifest?.NSPrivacyTrackingDomains).toEqual([]);
    for (const type of types)
      expect(type).toMatchObject({
        NSPrivacyCollectedDataTypeLinked: true,
        NSPrivacyCollectedDataTypeTracking: false,
        NSPrivacyCollectedDataTypePurposes: ["NSPrivacyCollectedDataTypePurposeAppFunctionality"],
      });
  });

  it("no package that measures, advertises or reports crashes is installed", () => {
    const direct = Object.keys(json(join(app, "package.json")).dependencies ?? {});
    expect(
      direct.filter((n) =>
        /sentry|firebase|analytics|segment|amplitude|insights|admob|ads|tracking/.test(n),
      ),
    ).toEqual([]);
  });
});
