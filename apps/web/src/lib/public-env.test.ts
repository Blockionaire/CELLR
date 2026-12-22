import { afterEach, describe, expect, it, vi } from "vitest";
import { PreviewIsolationError, databaseKindIn } from "./database-isolation";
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
  it("returns the address normalised the way preview isolation reads it, not the schema's version", () => {
    for (const raw of [
      `\u00A0${ok.NEXT_PUBLIC_SUPABASE_URL}`,
      `\u200B${ok.NEXT_PUBLIC_SUPABASE_URL}\uFEFF`,
      `${ok.NEXT_PUBLIC_SUPABASE_URL}\n`,
    ])
      expect(parsePublicEnv({ ...ok, NEXT_PUBLIC_SUPABASE_URL: raw }).supabaseUrl).toBe(
        ok.NEXT_PUBLIC_SUPABASE_URL,
      );
    // nothing but invisible characters is no address, and says so by name
    expect(() => parsePublicEnv({ ...ok, NEXT_PUBLIC_SUPABASE_URL: "\u200B\u00A0" })).toThrowError(
      /NEXT_PUBLIC_SUPABASE_URL/,
    );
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

  // Production's address behind a character nobody sees: the schema trims some of these away and would hand the
  // clients production's address, so the judgement must read it the same way (`databaseAddressIn`)
  const production = `https://${PRODUCTION_DATABASE_HOSTS[0]}`;
  const hidden = [
    `\u00A0${production}`,
    `\uFEFF${production}`,
    `${production}\u00A0`,
    `\u3000${production}`,
    `\u200B${production}`,
    `\u2060${production}\u200F`,
  ];

  it("a preview never gets production's address behind invisible characters", async () => {
    for (const url of hidden) {
      const getPublicEnv = await load({
        VERCEL: "1",
        VERCEL_ENV: "preview",
        NEXT_PUBLIC_SUPABASE_URL: url,
      });
      let thrown: unknown;
      try {
        getPublicEnv();
      } catch (error) {
        thrown = error;
      }
      // (the module was loaded afresh, so its class is not this file's: compare by name)
      expect((thrown as Error | undefined)?.name, JSON.stringify(url)).toBe(
        PreviewIsolationError.name,
      );
      // refused as production, not merely as an address it could not read
      expect((thrown as PreviewIsolationError).reason, JSON.stringify(url)).toBe("preview");
    }
  });

  it("the clients are given exactly the address that was judged", async () => {
    const staging = "https://abcdefghijklmnopqrst.supabase.co";
    const cases: [Record<string, string>, string, string][] = [
      ...hidden.map((url): [Record<string, string>, string, string] => [
        { VERCEL: "1", VERCEL_ENV: "production" },
        url,
        production,
      ]),
      [{ VERCEL: "1", VERCEL_ENV: "preview" }, `\u00A0${staging}\u200B`, staging],
      [{}, `\uFEFFhttp://localhost:54321\n`, "http://localhost:54321"],
    ];
    for (const [markers, url, expected] of cases) {
      const getPublicEnv = await load({ ...markers, NEXT_PUBLIC_SUPABASE_URL: url });
      const { supabaseUrl } = getPublicEnv();
      expect(supabaseUrl, JSON.stringify(url)).toBe(expected);
      // and it is the same kind of database as the one judged
      expect(databaseKindIn({ NEXT_PUBLIC_SUPABASE_URL: supabaseUrl }, [])).toBe(
        databaseKindIn({ NEXT_PUBLIC_SUPABASE_URL: url }, []),
      );
    }
  });
});
