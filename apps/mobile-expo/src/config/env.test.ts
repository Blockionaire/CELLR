import { describe, expect, it } from "vitest";
import { parseConfig, type RawEnv } from "./env";

const LOCAL: RawEnv = {
  EXPO_PUBLIC_CELLR_ENV: "local",
  EXPO_PUBLIC_API_BASE_URL: "http://192.168.1.20:3000",
  EXPO_PUBLIC_SUPABASE_URL: "http://192.168.1.20:54321",
  EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_localstack_0000000000",
};
const STAGING: RawEnv = {
  EXPO_PUBLIC_CELLR_ENV: "staging",
  EXPO_PUBLIC_API_BASE_URL: "https://api.staging.test",
  EXPO_PUBLIC_SUPABASE_URL: "https://auth.staging.test",
  EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_staging_0000000000",
};
const problems = (raw: RawEnv): string[] => {
  const result = parseConfig(raw);
  return result.ok ? [] : result.problems;
};
/** A legacy key: a JWT whose payload names its role. Built here, so no such literal sits in the repository. */
const legacyKey = (role: string) =>
  ["header", globalThis.btoa(JSON.stringify({ role })).replace(/=+$/, ""), "signature"].join(".");

describe("build-time configuration", () => {
  it("accepts a local build over plain http and binds the session to it", () => {
    expect(parseConfig(LOCAL)).toEqual({
      ok: true,
      config: {
        environment: "local",
        apiBaseUrl: "http://192.168.1.20:3000",
        supabaseUrl: "http://192.168.1.20:54321",
        supabasePublishableKey: "sb_publishable_localstack_0000000000",
        binding: "local|http://192.168.1.20:3000|http://192.168.1.20:54321",
      },
    });
  });

  it("accepts a staging build over https, and drops a trailing slash", () => {
    const result = parseConfig({
      ...STAGING,
      EXPO_PUBLIC_API_BASE_URL: "https://api.staging.test/",
    });
    expect(result).toMatchObject({ ok: true, config: { apiBaseUrl: "https://api.staging.test" } });
  });

  it("binds two builds with different origins differently", () => {
    const a = parseConfig(LOCAL);
    const b = parseConfig({ ...LOCAL, EXPO_PUBLIC_API_BASE_URL: "http://192.168.1.99:3000" });
    expect(a.ok && b.ok && a.config.binding !== b.config.binding).toBe(true);
  });

  it("names every variable that is missing, and never a value", () => {
    expect(
      problems({
        EXPO_PUBLIC_CELLR_ENV: undefined,
        EXPO_PUBLIC_API_BASE_URL: " ",
        EXPO_PUBLIC_SUPABASE_URL: undefined,
        EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "",
      }),
    ).toEqual([
      "EXPO_PUBLIC_CELLR_ENV is not set.",
      "EXPO_PUBLIC_API_BASE_URL is not set.",
      "EXPO_PUBLIC_SUPABASE_URL is not set.",
      "EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY is not set.",
    ]);
  });

  it("knows no production environment", () => {
    expect(problems({ ...STAGING, EXPO_PUBLIC_CELLR_ENV: "production" })).toEqual([
      "EXPO_PUBLIC_CELLR_ENV must be one of: local, staging.",
    ]);
  });

  it("refuses plain http outside the local environment", () => {
    expect(problems({ ...STAGING, EXPO_PUBLIC_API_BASE_URL: "http://api.staging.test" })).toEqual([
      "EXPO_PUBLIC_API_BASE_URL must use https (plain http is accepted for the local environment only).",
    ]);
  });

  it.each([
    ["not a URL", "api.staging.test", "is not a URL."],
    ["a path", "https://api.staging.test/api/v1", "must be an origin, without a path."],
    ["credentials", "https://user:pw@api.staging.test", "must not carry credentials."],
    ["a query", "https://api.staging.test?x=1", "must not carry a query or a fragment."],
    ["another scheme", "ftp://api.staging.test", "must use https"],
  ])("refuses an API address with %s", (_, value, expected) => {
    const found = problems({ ...STAGING, EXPO_PUBLIC_API_BASE_URL: value });
    expect(found.join(" ")).toContain(expected);
    expect(found.join(" ")).not.toContain(value); // the value itself is never echoed
  });

  it("refuses a Supabase secret key, without repeating it", () => {
    const secret = ["sb", "secret", "0123456789abcdef"].join("_");
    const found = problems({ ...STAGING, EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: secret });
    expect(found).toEqual([
      "EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY holds a Supabase secret key. Only the publishable key may ship in a client.",
    ]);
    expect(found.join(" ")).not.toContain(secret);
  });

  it("refuses a legacy service-role key, and accepts a legacy anon key", () => {
    expect(
      problems({ ...STAGING, EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: legacyKey("service_role") }),
    ).toEqual([
      "EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY holds a service-role key. Only the publishable key may ship in a client.",
    ]);
    expect(
      problems({ ...STAGING, EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: legacyKey("anon") }),
    ).toEqual([]);
  });
});
