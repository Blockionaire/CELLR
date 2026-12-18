import { afterEach, describe, expect, it, vi } from "vitest";
import { parsePublicEnv } from "./public-env";
import { PRODUCTION_DATABASE_HOSTS } from "./smart-cellar-write-target";

describe("parsePublicEnv", () => {
  const ok = {
    NEXT_PUBLIC_SUPABASE_URL: "https://abc.supabase.co",
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_" + "x".repeat(20),
  };
  it("accepts a complete environment", () => {
    expect(parsePublicEnv(ok)).toEqual({
      supabaseUrl: ok.NEXT_PUBLIC_SUPABASE_URL,
      supabasePublishableKey: ok.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    });
  });
  it("names the missing variables but never echoes values", () => {
    expect(() =>
      parsePublicEnv({
        NEXT_PUBLIC_SUPABASE_URL: "not-a-url",
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "secret-ish-short",
      }),
    ).toThrowError(/NEXT_PUBLIC_SUPABASE_URL.*NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY/);
    try {
      parsePublicEnv({
        NEXT_PUBLIC_SUPABASE_URL: "not-a-url",
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "secret-ish-short",
      });
    } catch (e) {
      expect(String(e)).not.toMatch(/not-a-url|secret-ish-short/);
    }
  });
  it("fails when empty", () => {
    expect(() => parsePublicEnv({})).toThrow();
  });
});

describe("getPublicEnv (preview isolation at run time)", () => {
  const key = "sb_publishable_" + "x".repeat(20);
  const load = async (env: Record<string, string>) => {
    vi.resetModules();
    vi.unstubAllEnvs();
    for (const name of ["VERCEL", "VERCEL_ENV", "VERCEL_TARGET_ENV"]) vi.stubEnv(name, undefined);
    for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", key);
    return (await import("./public-env")).getPublicEnv;
  };
  afterEach(() => vi.unstubAllEnvs());

  it("a deployment that says it is a preview never gets the production address", async () => {
    const getPublicEnv = await load({
      VERCEL: "1",
      VERCEL_ENV: "preview",
      NEXT_PUBLIC_SUPABASE_URL: `https://${PRODUCTION_DATABASE_HOSTS[0]}`,
    });
    expect(() => getPublicEnv()).toThrowError(/Preview isolation/);
    // and it keeps refusing: nothing was cached by the first call
    expect(() => getPublicEnv()).toThrowError(/Preview isolation/);
  });

  it("a preview with an address that cannot be read is refused too", async () => {
    const getPublicEnv = await load({
      VERCEL: "1",
      VERCEL_ENV: "preview",
      NEXT_PUBLIC_SUPABASE_URL: `https://isolation@${PRODUCTION_DATABASE_HOSTS[0]}`,
    });
    expect(() => getPublicEnv()).toThrowError(/Preview isolation/);
  });

  it("a preview on another database is served", async () => {
    const getPublicEnv = await load({
      VERCEL: "1",
      VERCEL_ENV: "preview",
      NEXT_PUBLIC_SUPABASE_URL: "https://abcdefghijklmnopqrst.supabase.co",
    });
    expect(getPublicEnv().supabaseUrl).toBe("https://abcdefghijklmnopqrst.supabase.co");
  });

  it("production is served, with or without the platform's markers", async () => {
    const url = `https://${PRODUCTION_DATABASE_HOSTS[0]}`;
    for (const markers of [{ VERCEL: "1", VERCEL_ENV: "production" }, {}]) {
      const getPublicEnv = await load({ ...markers, NEXT_PUBLIC_SUPABASE_URL: url });
      expect(getPublicEnv().supabaseUrl).toBe(url);
    }
  });
});
