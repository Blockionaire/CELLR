import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import eas from "../../eas.json";
import appName from "./app-name.json";
import {
  VARIANTS,
  assertBuild,
  buildProblems,
  identityProblems,
  projectIdOf,
  stageOf,
  type Stage,
  type Variant,
} from "./build-check";

const sha = (host: string) => createHash("sha256").update(host).digest("hex");
const PRODUCTION = { api: sha("api.live.net"), supabase: sha("auth.live.net") };
const IDENTITY = { name: "A name", bundleId: "eu.somebody.cellar" };
const PROJECT = "11111111-2222-4333-8444-555555555555";

const STAGING = {
  EXPO_PUBLIC_API_BASE_URL: "https://api.staging.net",
  EXPO_PUBLIC_SUPABASE_URL: "https://auth.staging.net",
  EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_0000000000",
};
const LIVE = {
  ...STAGING,
  EXPO_PUBLIC_API_BASE_URL: "https://api.live.net",
  EXPO_PUBLIC_SUPABASE_URL: "https://auth.live.net",
};
const SERVER: Record<Variant, typeof STAGING> = {
  development: STAGING,
  preview: STAGING,
  production: LIVE,
};
const profiles = Object.keys(VARIANTS) as Variant[];

/** What EAS puts together for a profile: the variables of its environment, and eas.json's own over them. */
const envOf = (profile: Variant, more: Record<string, string | undefined> = {}) => ({
  CELLR_EAS_PROJECT_ID: PROJECT,
  ...SERVER[profile],
  ...eas.build[profile].env,
  ...more,
});
const check = (
  env: Record<string, string | undefined>,
  stage: Stage = "complete",
  identity = IDENTITY,
) => buildProblems({ env, identity, stage, production: PRODUCTION });

describe("the build profiles (eas.json)", () => {
  it.each(profiles)("%s passes with its own environment's values", (profile) => {
    expect(check(envOf(profile))).toEqual([]);
  });

  it("are the three variants, each reading the EAS environment of its own name", () => {
    const { base, ...rest } = eas.build;
    expect(Object.keys(rest).sort()).toEqual([...profiles].sort());
    for (const profile of profiles) {
      expect(eas.build[profile].environment).toBe(profile);
      expect(eas.build[profile].env.CELLR_APP_VARIANT).toBe(profile);
      expect(eas.build[profile].extends).toBe("base");
    }
    // The repository's own pnpm, not the one EAS's machine happens to have.
    const root = JSON.parse(
      readFileSync(new URL("../../../../package.json", import.meta.url), "utf8"),
    ) as { packageManager: string };
    expect(`pnpm@${base.pnpm}`).toBe(root.packageManager);
  });

  it("hold no address, key or id: those are the owner's to set", () => {
    const names = new Set(profiles.flatMap((p) => Object.keys(eas.build[p].env)));
    expect([...names].sort()).toEqual([
      "CELLR_APP_VARIANT",
      "EXPO_PUBLIC_CELLR_ENV",
      "EXPO_PUBLIC_CELLR_FRIENDS",
    ]);
    expect(JSON.stringify(eas)).not.toMatch(/https?:|sb_|ascAppId|appleId|projectId/);
  });
});

describe("the wrong environment", () => {
  it.each(["development", "preview"] as const)("%s never gets production's hosts", (profile) => {
    for (const name of ["EXPO_PUBLIC_API_BASE_URL", "EXPO_PUBLIC_SUPABASE_URL"] as const)
      expect(check(envOf(profile, { [name]: LIVE[name] }))).toEqual([
        `${name} points at a host this client must never use (production).`,
      ]);
  });

  it("production gets production's hosts and no other", () => {
    for (const name of ["EXPO_PUBLIC_API_BASE_URL", "EXPO_PUBLIC_SUPABASE_URL"] as const)
      expect(check(envOf("production", { [name]: STAGING[name] }))).toEqual([
        `${name} must name production's own host in a production build.`,
      ]);
  });

  it("is refused on the owner's computer already, before anything is uploaded", () => {
    expect(check(envOf("production", STAGING), "computer")).toHaveLength(2);
    expect(check(envOf("preview", LIVE), "computer")).toHaveLength(2);
  });

  it("a profile cannot say it is another environment, and its hosts are still judged by its own", () => {
    expect(check(envOf("production", { ...STAGING, EXPO_PUBLIC_CELLR_ENV: "staging" }))).toEqual([
      "EXPO_PUBLIC_CELLR_ENV must be production in a production build.",
      "EXPO_PUBLIC_API_BASE_URL must name production's own host in a production build.",
      "EXPO_PUBLIC_SUPABASE_URL must name production's own host in a production build.",
    ]);
    expect(check(envOf("preview", { EXPO_PUBLIC_CELLR_ENV: "local" }))).toHaveLength(1);
  });

  it("a variant that is not the profile that runs is refused", () => {
    expect(check(envOf("preview", { EAS_BUILD_PROFILE: "production" }))).toEqual([
      "CELLR_APP_VARIANT is not the build profile that runs (EAS_BUILD_PROFILE).",
    ]);
    expect(check(envOf("preview", { EAS_BUILD_PROFILE: "preview" }))).toEqual([]);
  });
});

describe("a value that is missing or a placeholder", () => {
  it.each(profiles)("%s names every one that is missing", (profile) => {
    for (const name of Object.keys(envOf(profile))) {
      const found = check(envOf(profile, { [name]: undefined }));
      expect(found.length, name).toBeGreaterThan(0);
      expect(found.join("\n")).toContain(name);
    }
  });

  it("knows a placeholder, and never repeats a value", () => {
    const values = {
      EXPO_PUBLIC_API_BASE_URL: [
        "https://YOUR-STAGING-HOST.net",
        "https://api.example.com",
        "https://localhost",
        "https://192.168.1.20",
        "https://api.staging.test",
      ],
      EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: ["sb_publishable_...", "sb_publishable_placeholder"],
    };
    for (const [name, wrong] of Object.entries(values))
      for (const value of wrong) {
        const found = check(envOf("preview", { [name]: value }));
        expect(found, value).toEqual([
          `${name} is still a placeholder, or an address only one computer knows.`,
        ]);
        expect(found.join()).not.toContain(value);
      }
    expect(check(envOf("preview", { CELLR_EAS_PROJECT_ID: "your-project" }))).toEqual([
      "CELLR_EAS_PROJECT_ID is not a project id.",
    ]);
  });

  it("refuses a server key in a build, as the app itself would", () => {
    const secret = ["sb", "secret", "0000"].join("_");
    expect(check(envOf("preview", { EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: secret }))).toEqual([
      expect.stringContaining("holds a Supabase secret key"),
    ]);
  });
});

describe("the name and the bundle identifier (app-name.json)", () => {
  it("no build starts with a placeholder", () => {
    for (const bundleId of ["", " ", "com.example.winecellar", "com.yourcompany.app"])
      expect(identityProblems({ ...IDENTITY, bundleId }), bundleId).toEqual([
        expect.stringContaining("still a placeholder"),
      ]);
    expect(identityProblems({ ...IDENTITY, bundleId: "winecellar" })).toHaveLength(1);
    expect(identityProblems({ ...IDENTITY, bundleId: "eu.some body.app" })).toHaveLength(1);
    expect(identityProblems({ ...IDENTITY, bundleId: "com.blockionaire.app" })).toHaveLength(1);
    expect(identityProblems({ ...IDENTITY, name: " " })).toHaveLength(1);
    expect(identityProblems({ ...IDENTITY, name: "x".repeat(31) })).toHaveLength(1);
    expect(identityProblems(IDENTITY)).toEqual([]);
  });

  it("is a placeholder, or an identifier a build accepts: nothing in between", () => {
    const found = identityProblems(appName);
    if (found.length > 0) expect(found).toEqual([expect.stringContaining("still a placeholder")]);
  });

  it("stands in no other file that a build reads", () => {
    for (const file of ["../../app.config.ts", "../../eas.json", "../../package.json"])
      expect(readFileSync(new URL(file, import.meta.url), "utf8"), file).not.toContain(
        appName.bundleId,
      );
  });
});

describe("where the configuration is read", () => {
  it("asks nothing of Expo Go, the checks and `eas init`", () => {
    expect(stageOf({})).toBe("none");
    expect(check({}, "none", { name: "", bundleId: "" })).toEqual([]);
  });

  it("lets eas-cli read the profile first and fetch the environment's variables after that", () => {
    const first = { CELLR_EAS_PROJECT_ID: PROJECT, ...eas.build.preview.env };
    expect(stageOf(first)).toBe("computer");
    expect(check(first, "computer")).toEqual([]);
    // One of the three is there, so they have been fetched: the others are really missing.
    const { EXPO_PUBLIC_API_BASE_URL } = STAGING;
    expect(check({ ...first, EXPO_PUBLIC_API_BASE_URL }, "computer")).toEqual([
      "EXPO_PUBLIC_SUPABASE_URL is not set.",
      "EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY is not set.",
    ]);
  });

  it("wants everything on EAS's own machine, which names the project itself", () => {
    expect(stageOf({ EAS_BUILD: "true" })).toBe("complete");
    const env = envOf("preview", { CELLR_EAS_PROJECT_ID: undefined });
    expect(check(env)).toHaveLength(1);
    expect(check({ ...env, EAS_BUILD_PROJECT_ID: PROJECT })).toEqual([]);
    expect(projectIdOf({ EAS_BUILD_PROJECT_ID: PROJECT })).toBe(PROJECT);
    expect(check(eas.build.preview.env)).toHaveLength(4);
  });

  it("throws with the whole list", () => {
    const input = { env: { EAS_BUILD: "true" }, identity: IDENTITY, stage: "complete" } as const;
    expect(() => assertBuild(input)).toThrow(/not ready[\s\S]*CELLR_APP_VARIANT is not set/);
  });
});
