import { createHash } from "node:crypto";
import eas from "../../eas.json";
import { describe, expect, it, vi } from "vitest";
import { PRODUCTION_HOST_SHA256, parseConfig, type RawEnv } from "./env";
import { sha256Hex } from "./sha256";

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
        friends: true,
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

  it("knows three environments, and nothing else", () => {
    expect(problems({ ...STAGING, EXPO_PUBLIC_CELLR_ENV: "prod" })).toEqual([
      "EXPO_PUBLIC_CELLR_ENV must be one of: local, staging, production.",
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
    const secret = ["sb", "secret", "dummy"].join("_");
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

  it.each([
    ["another vendor's secret key", ["sk", "dummy"].join("-")],
    ["a word", "notakey"],
    ["the prefix alone", "sb_publishable_"],
    ["a legacy key of another role", legacyKey("authenticated")],
    ["a JWT-shaped value without a role", ["header", globalThis.btoa("{}"), "signature"].join(".")],
  ])("accepts nothing but a publishable key: refuses %s, without repeating it", (_, key) => {
    const found = problems({ ...STAGING, EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: key });
    expect(found).toEqual([
      "EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY is not a publishable key (sb_publishable_…, or a legacy key whose role is anon). Only the publishable key may ship in a client.",
    ]); // the exact sentence: the value is never echoed
  });
});

describe("the production-host guard", () => {
  // Made-up hosts standing in for production's: the real list holds hashes only, never a production host.
  const hashOf = (host: string) => createHash("sha256").update(host).digest("hex");
  const forbidden = { api: hashOf("api.forbidden.test"), supabase: hashOf("auth.forbidden.test") };
  const PRODUCTION: RawEnv = {
    EXPO_PUBLIC_CELLR_ENV: "production",
    EXPO_PUBLIC_API_BASE_URL: "https://api.forbidden.test",
    EXPO_PUBLIC_SUPABASE_URL: "https://auth.forbidden.test",
    EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_production_0000000000",
  };

  it("accepts a production build that names production's own hosts, and binds the session to it", () => {
    expect(parseConfig(PRODUCTION, { production: forbidden })).toEqual({
      ok: true,
      config: {
        environment: "production",
        apiBaseUrl: "https://api.forbidden.test",
        supabaseUrl: "https://auth.forbidden.test",
        supabasePublishableKey: "sb_publishable_production_0000000000",
        binding: "production|https://api.forbidden.test|https://auth.forbidden.test",
        friends: false,
      },
    });
  });

  it("refuses a production build that names any other host, for either URL", () => {
    expect(
      problems2({ ...PRODUCTION, EXPO_PUBLIC_API_BASE_URL: "https://api.staging.test" }, forbidden),
    ).toEqual(["EXPO_PUBLIC_API_BASE_URL must name production's own host in a production build."]);
    expect(
      problems2(
        { ...PRODUCTION, EXPO_PUBLIC_SUPABASE_URL: "https://auth.staging.test" },
        forbidden,
      ),
    ).toEqual(["EXPO_PUBLIC_SUPABASE_URL must name production's own host in a production build."]);
    // a subdomain of production's host is another host
    expect(
      problems2(
        { ...PRODUCTION, EXPO_PUBLIC_API_BASE_URL: "https://x.api.forbidden.test" },
        forbidden,
      ),
    ).toEqual(["EXPO_PUBLIC_API_BASE_URL must name production's own host in a production build."]);
  });

  it("refuses a production build whose two hosts are swapped", () => {
    expect(
      problems2(
        {
          ...PRODUCTION,
          EXPO_PUBLIC_API_BASE_URL: "https://auth.forbidden.test",
          EXPO_PUBLIC_SUPABASE_URL: "https://api.forbidden.test",
        },
        forbidden,
      ),
    ).toEqual([
      "EXPO_PUBLIC_API_BASE_URL must name production's own host in a production build.",
      "EXPO_PUBLIC_SUPABASE_URL must name production's own host in a production build.",
    ]);
  });

  it("refuses a production build over plain http", () => {
    expect(
      problems2(
        { ...PRODUCTION, EXPO_PUBLIC_API_BASE_URL: "http://api.forbidden.test" },
        forbidden,
      ),
    ).toEqual([
      "EXPO_PUBLIC_API_BASE_URL must use https (plain http is accepted for the local environment only).",
    ]);
  });

  it("refuses a production build in a development bundle, and accepts it in a release bundle", () => {
    expect(parseConfig(PRODUCTION, { production: forbidden, development: true })).toEqual({
      ok: false,
      problems: [
        "EXPO_PUBLIC_CELLR_ENV is production, but this is a development bundle. Production is for release builds only.",
      ],
    });
    expect(parseConfig(PRODUCTION, { production: forbidden, development: false }).ok).toBe(true);
    // a development bundle may still talk to staging and the local stack
    expect(parseConfig(STAGING, { production: forbidden, development: true }).ok).toBe(true);
    expect(parseConfig(LOCAL, { production: forbidden, development: true }).ok).toBe(true);
  });

  it.each(["local", "staging"])("refuses production's hosts in a %s build", (environment) => {
    const raw = { ...PRODUCTION, EXPO_PUBLIC_CELLR_ENV: environment };
    expect(problems2(raw, forbidden)).toEqual([
      "EXPO_PUBLIC_API_BASE_URL points at a host this client must never use (production).",
      "EXPO_PUBLIC_SUPABASE_URL points at a host this client must never use (production).",
    ]);
  });

  it("refuses a listed host for the API and for Supabase, whatever the environment is called", () => {
    expect(
      problems2(
        { ...STAGING, EXPO_PUBLIC_API_BASE_URL: "https://API.forbidden.test:8443" },
        forbidden,
      ),
    ).toEqual([
      "EXPO_PUBLIC_API_BASE_URL points at a host this client must never use (production).",
    ]);
    expect(
      problems2({ ...LOCAL, EXPO_PUBLIC_SUPABASE_URL: "http://auth.forbidden.test" }, forbidden),
    ).toEqual([
      "EXPO_PUBLIC_SUPABASE_URL points at a host this client must never use (production).",
    ]);
  });

  it("lets other hosts through, a subdomain of a listed one included (the list holds exact names)", () => {
    expect(problems2(STAGING, forbidden)).toEqual([]);
    expect(
      problems2(
        { ...STAGING, EXPO_PUBLIC_API_BASE_URL: "https://x.api.forbidden.test" },
        forbidden,
      ),
    ).toEqual([]);
  });

  it.each([
    ["a trailing dot", "https://api.forbidden.test."],
    ["two trailing dots", "https://api.forbidden.test.."],
    ["a percent-encoded dot", "https://api.forbidden.test%2e"],
    ["an ideographic full stop", "https://api.forbidden.test\u3002"],
    ["a fullwidth full stop", "https://api.forbidden.test\uff0e"],
    ["a halfwidth ideographic full stop", "https://api.forbidden.test\uff61"],
  ])("refuses a listed host written with %s (DNS names the same host)", (_how, url) => {
    for (const name of ["EXPO_PUBLIC_API_BASE_URL", "EXPO_PUBLIC_SUPABASE_URL"] as const)
      expect(problems2({ ...STAGING, [name]: url }, forbidden)).toContain(
        `${name} points at a host this client must never use (production).`,
      );
  });

  it.each([
    ["a percent-encoded dot", "api.forbidden.test%2E"],
    ["an ideographic full stop", "api.forbidden.test\u3002"],
    ["a fullwidth full stop", "api.forbidden.test\uff0e"],
  ])("refuses it also from a URL parser that hands %s over unmapped", (_how, rawHost) => {
    const Real = URL;
    class Unmapping extends Real {
      override get hostname() {
        return rawHost;
      }
    }
    vi.stubGlobal("URL", Unmapping);
    try {
      expect(
        problems2({ ...STAGING, EXPO_PUBLIC_API_BASE_URL: "https://placeholder.test" }, forbidden),
      ).toContain(
        "EXPO_PUBLIC_API_BASE_URL points at a host this client must never use (production).",
      );
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("refuses any host written with a trailing dot, listed or not", () => {
    expect(
      problems2(
        { ...STAGING, EXPO_PUBLIC_API_BASE_URL: "https://staging.example.test." },
        forbidden,
      ),
    ).toEqual(["EXPO_PUBLIC_API_BASE_URL must name its host without a trailing dot."]);
  });

  it("is filled: production's API host and Supabase project host (two hashes, no host name)", () => {
    const hashes = [PRODUCTION_HOST_SHA256.api, PRODUCTION_HOST_SHA256.supabase];
    expect(new Set(hashes).size).toBe(2);
    for (const hash of hashes) expect(hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("guards the real build the same way: production's hashes are what the default checks against", () => {
    // Without made-up hashes, a production build pointing at a test host is refused, and a staging build is not.
    expect(problems({ ...PRODUCTION })).toEqual([
      "EXPO_PUBLIC_API_BASE_URL must name production's own host in a production build.",
      "EXPO_PUBLIC_SUPABASE_URL must name production's own host in a production build.",
    ]);
    expect(problems(STAGING)).toEqual([]);
  });

  it.each([
    "",
    "abc",
    "api.forbidden.test",
    "x".repeat(55),
    "y".repeat(64),
    "z".repeat(200),
    "café.test",
  ])("hashes like node:crypto (%#)", (text) => {
    expect(sha256Hex(text)).toBe(hashOf(text));
  });
});

describe("the friends area's switch (guideline 1.2, STORE-SUBMISSION.md §7)", () => {
  const production: RawEnv = {
    EXPO_PUBLIC_CELLR_ENV: "production",
    EXPO_PUBLIC_API_BASE_URL: "https://api.forbidden.test",
    EXPO_PUBLIC_SUPABASE_URL: "https://auth.forbidden.test",
    EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_production_0000000000",
  };
  const hash = (host: string) => createHash("sha256").update(host).digest("hex");
  const hosts = { api: hash("api.forbidden.test"), supabase: hash("auth.forbidden.test") };
  const friends = (raw: RawEnv, value?: string) => {
    const result = parseConfig(
      { ...raw, EXPO_PUBLIC_CELLR_FRIENDS: value },
      raw === production ? { production: hosts } : {},
    );
    return result.ok ? result.config.friends : result.problems;
  };

  it("is off in a production build that says nothing, and on in every other build", () => {
    expect(friends(production)).toBe(false);
    expect(friends(production, " ")).toBe(false);
    expect(friends(STAGING)).toBe(true);
    expect(friends(LOCAL)).toBe(true);
  });

  it("does what it says, in every build", () => {
    expect(friends(production, "on")).toBe(true);
    expect(friends(production, "off")).toBe(false);
    expect(friends(STAGING, "off")).toBe(false);
    expect(friends(LOCAL, "on")).toBe(true);
  });

  it("in production anything but exactly 'on' is off, and the app still starts", () => {
    for (const value of ["true", "1", "ON", "On", " on", "on ", "yes", "off,on"])
      expect(friends(production, value)).toBe(false);
  });

  it("refuses any other value elsewhere, rather than guess", () => {
    for (const value of ["true", "1", "ON"])
      expect(friends(STAGING, value)).toEqual([
        "EXPO_PUBLIC_CELLR_FRIENDS must be one of: on, off.",
      ]);
  });

  it("is off in the production build profile and on in the preview one (eas.json)", () => {
    expect(eas.build.production.env.EXPO_PUBLIC_CELLR_FRIENDS).toBe("off");
    expect(eas.build.preview.env.EXPO_PUBLIC_CELLR_FRIENDS).toBe("on");
  });
});

function problems2(raw: RawEnv, production: { api: string; supabase: string }): string[] {
  const result = parseConfig(raw, { production });
  return result.ok ? [] : result.problems;
}
