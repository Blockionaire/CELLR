import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import type { ConfigContext } from "expo/config";
import { afterEach, describe, expect, it, vi } from "vitest";
import appConfig from "../../app.config";
import pkg from "../../package.json";
import appName from "./app-name.json";

/** What Apple and the person see of a build, before the app has run a line: app.config.ts and assets/. */
const root = new URL("../../", import.meta.url);
const read = () => appConfig({ config: {} } as ConfigContext);
const config = read();
const plugin = (name: string): Record<string, unknown> => {
  const found = config.plugins?.find((p) => (Array.isArray(p) ? p[0] : p) === name);
  return (Array.isArray(found) ? found[1] : {}) as Record<string, unknown>;
};
/** Every source file of the app, for what the config says about it. */
const sources = readdirSync(new URL("src", root), { recursive: true, encoding: "utf8" })
  .filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f))
  .map((f) => readFileSync(new URL(`src/${f.replaceAll("\\", "/")}`, root), "utf8"))
  .join("\n");

afterEach(() => vi.unstubAllEnvs());

describe("what a build may do", () => {
  it("asks for the camera alone, and says in both languages what it does with it", () => {
    const text = plugin("expo-image-picker");
    expect(text.photosPermission).toBe(false);
    expect(text.microphonePermission).toBe(false);
    expect(plugin("expo-secure-store").faceIDPermission).toBe(false);
    const locales = config.locales as Record<string, { ios: Record<string, string> }>;
    expect(Object.keys(locales)).toEqual(["en", "nl"]);
    expect(locales.en?.ios.NSCameraUsageDescription).toBe(text.cameraPermission);
    // The two things src/device/camera.ts is used for: a wine label and the profile photo.
    expect(locales.en?.ios.NSCameraUsageDescription).toMatch(/wine labels.*profile photo/);
    expect(locales.nl?.ios.NSCameraUsageDescription).toMatch(/wijnetiketten.*profielfoto/);
    for (const { ios } of Object.values(locales)) {
      expect(ios.CFBundleDisplayName).toBe(appName.name);
      expect(Object.keys(ios).sort()).toEqual(["CFBundleDisplayName", "NSCameraUsageDescription"]);
    }
  });

  it("takes pictures only: the live camera brings no microphone, no sound and no barcode reader", () => {
    const camera = plugin("expo-camera");
    expect(camera.cameraPermission).toBe(plugin("expo-image-picker").cameraPermission);
    // left out, each of these three would be switched on (expo-camera's own plugin)
    expect(camera.microphonePermission).toBe(false);
    expect(camera.recordAudioAndroid).toBe(false);
    expect(camera.barcodeScannerEnabled).toBe(false);
    const live = readFileSync(new URL("src/device/live-camera.tsx", root), "utf8");
    expect(live).toContain('mode="picture"');
    expect(live).toMatch(/^\s+mute$/m);
    expect(sources).not.toMatch(/recordAsync|useMicrophonePermissions|MicrophonePermissionsAsync/);
  });

  it("reads the phone's tilt from the accelerometer alone, and asks for no motion permission", () => {
    expect(plugin("expo-sensors").motionPermission).toBe(false);
    const used = [
      ...sources.matchAll(
        /\b(Accelerometer|Gyroscope|DeviceMotion|Magnetometer|Barometer|Pedometer|LightSensor)\b/g,
      ),
    ];
    expect(new Set(used.map(([name]) => name))).toEqual(new Set(["Accelerometer"]));
    expect(config.ios?.infoPlist?.NSMotionUsageDescription).toBeUndefined();
  });

  it("asks at run time for nothing else than that", () => {
    const asked = [...sources.matchAll(/request\w*Permissions?\w*/g)].map(([name]) => name);
    expect(new Set(asked)).toEqual(new Set(["requestCameraPermissionsAsync"]));
  });

  it("lists English and Dutch", () => {
    expect(plugin("expo-localization").supportedLocales).toEqual({ ios: ["en", "nl"] });
    expect(config.ios?.infoPlist?.CFBundleAllowMixedLocalizations).toBe(true);
  });

  it("is for the iPhone, upright, light and dark", () => {
    expect(config.platforms).toEqual(["ios"]);
    expect(config.ios?.supportsTablet).toBe(false);
    expect(config.orientation).toBe("portrait");
    expect(config.userInterfaceStyle).toBe("automatic");
  });

  it("does nothing in the background, opens for no website and uses https alone", () => {
    const { ios } = config;
    expect(ios?.infoPlist?.UIBackgroundModes).toBeUndefined();
    expect(ios?.associatedDomains).toBeUndefined();
    expect(ios?.entitlements).toBeUndefined();
    expect(ios?.infoPlist?.NSAppTransportSecurity).toEqual({ NSAllowsArbitraryLoads: false });
    for (const name of ["expo-notifications", "expo-background-task", "expo-location"])
      expect(Object.keys(pkg.dependencies)).not.toContain(name);
  });

  it("answers the encryption question: the system's own alone", () => {
    expect(config.ios?.config?.usesNonExemptEncryption).toBe(false);
    // A cipher of the app's own would change that answer. expo-crypto is used for random ids only.
    const used = [...sources.matchAll(/import (.+) from "expo-crypto"/g)].map(([, names]) => names);
    expect(new Set(used)).toEqual(new Set(["{ randomUUID }"]));
  });

  it("gives each variant an identifier of its own, and stops an unready build", () => {
    expect(config.ios?.bundleIdentifier).toBe(appName.bundleId);
    expect(config.scheme).toBe(appName.bundleId);
    vi.stubEnv("CELLR_APP_VARIANT", "preview");
    expect(read).toThrow(/This build is not ready/);
  });
});

/** A PNG's size and whether it can be transparent (IHDR's colour type 4 or 6, or a tRNS chunk). */
function png(file: string) {
  const bytes = readFileSync(new URL(file, root));
  expect(bytes.subarray(1, 4).toString("latin1"), file).toBe("PNG");
  return {
    width: bytes.readUInt32BE(16),
    height: bytes.readUInt32BE(20),
    alpha: [4, 6].includes(bytes[25] ?? 0) || bytes.includes("tRNS"),
    sha: createHash("sha256").update(bytes).digest("hex"),
  };
}

/** The icons and splash pictures a new Expo project starts with (expo-template-default and -blank 58.0.41). */
const EXPO_DEFAULTS = [
  "7a667804bb80a6a424a5daf18a2599c4f32237cf06fe78fc0de45dbb09e0eccf",
  "119462bb78eb240a65c869fc067ee599639b3cb5a41953f25c07b17d2a8c7e0f",
  "27b060a757a29038c9618586baa0ba3894dbe60d084c6059df497ff429c2d92f",
  "5f4c0a732b6325bf4071d9124d2ae67e037cb24fcc9c482ef82bea742109a3b8",
];

describe("the pictures", () => {
  const icon = config.ios?.icon as { light: string; dark: string; tinted: string };
  const splash = plugin("expo-splash-screen") as { image: string; dark: { image: string } };
  const icons = [icon.light, icon.dark, icon.tinted];
  /** The wine that fills the splash glass (ui/filling-glass.tsx): the app's own picture, not a setting of the build. */
  const wine = "./assets/splash-wine.png";
  const all = [...icons, splash.image, splash.dark.image, wine];

  it("the icon has its three states: 1024 square, without transparency", () => {
    for (const file of icons)
      expect(png(file), file).toMatchObject({ width: 1024, height: 1024, alpha: false });
    expect(config.icon).toBe(icon.light);
  });

  it("the splash glass is see-through, one per appearance", () => {
    for (const file of [splash.image, splash.dark.image]) expect(png(file).alpha, file).toBe(true);
  });

  it("the wine is see-through and as large as the glass it fills, so the two lie on one another", () => {
    const { width, height } = png(splash.image);
    expect(png(splash.dark.image)).toMatchObject({ width, height });
    expect(png(wine)).toMatchObject({ width, height, alpha: true });
  });

  it("are six different files of our own, none of them Expo's default, and no other is in assets/", () => {
    const shas = all.map((file) => png(file).sha);
    expect(new Set(shas).size).toBe(6);
    for (const sha of shas) expect(EXPO_DEFAULTS).not.toContain(sha);
    // these six, and the brand folder with the CELLR mark the Racks view presses into a capsule (below)
    const there = readdirSync(new URL("assets", root)).filter((f) => f !== "brand");
    expect(there.map((f) => `./assets/${f}`).toSorted()).toEqual(all.toSorted());
    // `pnpm icons` draws them from this.
    expect(existsSync(new URL("../../brand/cellr-logo.png", root))).toBe(true);
  });

  it("the CELLR mark in assets/brand is the website's own, and the only file there", () => {
    expect(readdirSync(new URL("assets/brand", root))).toEqual(["logo-mark.png"]);
    expect(png("./assets/brand/logo-mark.png").sha).toBe(
      png("../web/public/brand/logo-mark.png").sha,
    );
  });
});
