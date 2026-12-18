import { describe, expect, it } from "vitest";
import {
  PreviewIsolationError,
  assertBuildIsolation,
  assertRuntimeIsolation,
  buildIsolationIn,
  databaseKindIn,
  environmentLabelIn,
  runtimeIsolationIn,
} from "./database-isolation";
import { PRODUCTION_DATABASE_HOSTS } from "./smart-cellar-write-target";

const PRODUCTION_URL = `https://${PRODUCTION_DATABASE_HOSTS[0]}`;
const STAGING_URL = "https://abcdefghijklmnopqrst.supabase.co";
const LOCAL_URL = "http://localhost:54321";

const production = { VERCEL: "1", VERCEL_ENV: "production", NODE_ENV: "production" };
const preview = { VERCEL: "1", VERCEL_ENV: "preview", NODE_ENV: "production" };

describe("databaseKindIn", () => {
  it("knows production by its address, whatever the case or path", () => {
    expect(databaseKindIn({ NEXT_PUBLIC_SUPABASE_URL: PRODUCTION_URL })).toBe("production");
    expect(databaseKindIn({ NEXT_PUBLIC_SUPABASE_URL: `${PRODUCTION_URL.toUpperCase()}/` })).toBe(
      "production",
    );
    expect(databaseKindIn({ NEXT_PUBLIC_SUPABASE_URL: `${PRODUCTION_URL}/rest/v1` })).toBe(
      "production",
    );
  });

  it("knows production written as a fully qualified name, with a trailing dot", () => {
    // DNS resolves "host." to "host"; a deny-list must meet every spelling of the host
    for (const host of PRODUCTION_DATABASE_HOSTS) {
      expect(databaseKindIn({ NEXT_PUBLIC_SUPABASE_URL: `https://${host}.` })).toBe("production");
      expect(databaseKindIn({ NEXT_PUBLIC_SUPABASE_URL: `https://${host}..:443/rest/v1` })).toBe(
        "production",
      );
    }
    expect(databaseKindIn({ NEXT_PUBLIC_SUPABASE_URL: "http://localhost.:54321" })).toBe("local");
    expect(databaseKindIn({ NEXT_PUBLIC_SUPABASE_URL: "https://./" })).toBe("unknown");
  });

  it("every production address in the list counts", () => {
    for (const host of PRODUCTION_DATABASE_HOSTS)
      expect(databaseKindIn({ NEXT_PUBLIC_SUPABASE_URL: `https://${host}` })).toBe("production");
  });

  it("tells a hosted test database, the local stack and an unreadable address apart", () => {
    expect(databaseKindIn({ NEXT_PUBLIC_SUPABASE_URL: STAGING_URL })).toBe("test");
    expect(databaseKindIn({ NEXT_PUBLIC_SUPABASE_URL: LOCAL_URL })).toBe("local");
    expect(databaseKindIn({ NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321" })).toBe("local");
    expect(databaseKindIn({})).toBe("unknown");
    expect(databaseKindIn({ NEXT_PUBLIC_SUPABASE_URL: "not a url" })).toBe("unknown");
  });
});

describe("buildIsolationIn (strict)", () => {
  it("a Vercel production deployment may have the production database", () => {
    expect(buildIsolationIn({ ...production, NEXT_PUBLIC_SUPABASE_URL: PRODUCTION_URL })).toEqual({
      allowed: true,
    });
    expect(
      buildIsolationIn({
        ...production,
        VERCEL_TARGET_ENV: "production",
        NEXT_PUBLIC_SUPABASE_URL: PRODUCTION_URL,
      }),
    ).toEqual({ allowed: true });
  });

  it("a preview may not", () => {
    expect(buildIsolationIn({ ...preview, NEXT_PUBLIC_SUPABASE_URL: PRODUCTION_URL })).toEqual({
      allowed: false,
      reason: "preview",
    });
  });

  it("a preview may not by writing production's address with a trailing dot", () => {
    expect(
      buildIsolationIn({ ...preview, NEXT_PUBLIC_SUPABASE_URL: `${PRODUCTION_URL}./` }),
    ).toEqual({ allowed: false, reason: "preview" });
    expect(
      runtimeIsolationIn({ ...preview, NEXT_PUBLIC_SUPABASE_URL: `${PRODUCTION_URL}.` }),
    ).toEqual({ allowed: false, reason: "preview" });
  });

  it("empty or blank markers are no proof of production (fails closed)", () => {
    for (const blank of ["", "  "]) {
      expect(
        buildIsolationIn({
          VERCEL: "1",
          VERCEL_ENV: blank,
          NODE_ENV: "production",
          NEXT_PUBLIC_SUPABASE_URL: PRODUCTION_URL,
        }),
      ).toEqual({ allowed: false, reason: "unmarked" });
      expect(
        buildIsolationIn({
          ...production,
          VERCEL_TARGET_ENV: blank,
          NEXT_PUBLIC_SUPABASE_URL: PRODUCTION_URL,
        }),
      ).toEqual({ allowed: false, reason: "unmarked" });
    }
  });

  it("a custom environment may not, even when Vercel builds it as production", () => {
    expect(
      buildIsolationIn({
        ...production,
        VERCEL_TARGET_ENV: "staging",
        NEXT_PUBLIC_SUPABASE_URL: PRODUCTION_URL,
      }),
    ).toEqual({ allowed: false, reason: "preview" });
  });

  it("Vercel's development environment may not", () => {
    expect(
      buildIsolationIn({
        VERCEL: "1",
        VERCEL_ENV: "development",
        NODE_ENV: "development",
        NEXT_PUBLIC_SUPABASE_URL: PRODUCTION_URL,
      }),
    ).toEqual({ allowed: false, reason: "preview" });
  });

  it("a build nothing marks as production may not (fails closed)", () => {
    expect(
      buildIsolationIn({ NODE_ENV: "production", NEXT_PUBLIC_SUPABASE_URL: PRODUCTION_URL }),
    ).toEqual({ allowed: false, reason: "unmarked" });
    // half a marker is no marker
    expect(
      buildIsolationIn({
        VERCEL_ENV: "production",
        NODE_ENV: "production",
        NEXT_PUBLIC_SUPABASE_URL: PRODUCTION_URL,
      }),
    ).toEqual({ allowed: false, reason: "unmarked" });
    expect(
      buildIsolationIn({
        VERCEL: "1",
        NODE_ENV: "production",
        NEXT_PUBLIC_SUPABASE_URL: PRODUCTION_URL,
      }),
    ).toEqual({ allowed: false, reason: "unmarked" });
  });

  it("`next dev` on a developer's machine may not either: there is no exception for development", () => {
    expect(
      buildIsolationIn({ NODE_ENV: "development", NEXT_PUBLIC_SUPABASE_URL: PRODUCTION_URL }),
    ).toEqual({ allowed: false, reason: "unmarked" });
    // and it works as ever on the local stack and on staging
    for (const url of [STAGING_URL, LOCAL_URL])
      expect(buildIsolationIn({ NODE_ENV: "development", NEXT_PUBLIC_SUPABASE_URL: url })).toEqual({
        allowed: true,
      });
  });

  it("any deployment may have a database that is not production", () => {
    for (const url of [STAGING_URL, LOCAL_URL])
      for (const env of [production, preview, { NODE_ENV: "production" }])
        expect(buildIsolationIn({ ...env, NEXT_PUBLIC_SUPABASE_URL: url })).toEqual({
          allowed: true,
        });
  });

  it("a missing address is somebody else's error (the build has no secrets), not this one's", () => {
    expect(buildIsolationIn(preview)).toEqual({ allowed: true });
  });
});

describe("runtimeIsolationIn", () => {
  it("refuses a deployment that says it is not production", () => {
    expect(runtimeIsolationIn({ ...preview, NEXT_PUBLIC_SUPABASE_URL: PRODUCTION_URL })).toEqual({
      allowed: false,
      reason: "preview",
    });
    expect(
      runtimeIsolationIn({
        ...production,
        VERCEL_TARGET_ENV: "staging",
        NEXT_PUBLIC_SUPABASE_URL: PRODUCTION_URL,
      }),
    ).toEqual({ allowed: false, reason: "preview" });
  });

  it("never takes production down over a missing marker", () => {
    expect(runtimeIsolationIn({ ...production, NEXT_PUBLIC_SUPABASE_URL: PRODUCTION_URL })).toEqual(
      { allowed: true },
    );
    expect(runtimeIsolationIn({ NEXT_PUBLIC_SUPABASE_URL: PRODUCTION_URL })).toEqual({
      allowed: true,
    });
    expect(runtimeIsolationIn({ VERCEL: "1", NEXT_PUBLIC_SUPABASE_URL: PRODUCTION_URL })).toEqual({
      allowed: true,
    });
  });

  it("never takes production down over an empty or blank marker", () => {
    for (const blank of ["", "  "]) {
      expect(
        runtimeIsolationIn({
          ...production,
          VERCEL_TARGET_ENV: blank,
          NEXT_PUBLIC_SUPABASE_URL: PRODUCTION_URL,
        }),
      ).toEqual({ allowed: true });
      expect(
        runtimeIsolationIn({
          VERCEL: "1",
          VERCEL_ENV: blank,
          NEXT_PUBLIC_SUPABASE_URL: PRODUCTION_URL,
        }),
      ).toEqual({ allowed: true });
    }
    // a blank marker does not hide the other one's declaration
    expect(
      runtimeIsolationIn({
        VERCEL: "1",
        VERCEL_ENV: "",
        VERCEL_TARGET_ENV: "preview",
        NEXT_PUBLIC_SUPABASE_URL: PRODUCTION_URL,
      }),
    ).toEqual({ allowed: false, reason: "preview" });
  });

  it("leaves every other database alone", () => {
    expect(runtimeIsolationIn({ ...preview, NEXT_PUBLIC_SUPABASE_URL: STAGING_URL })).toEqual({
      allowed: true,
    });
    expect(runtimeIsolationIn({ ...preview, NEXT_PUBLIC_SUPABASE_URL: LOCAL_URL })).toEqual({
      allowed: true,
    });
  });
});

describe("the assertions", () => {
  it("throw an error that names the reason and no value", () => {
    const env = { ...preview, NEXT_PUBLIC_SUPABASE_URL: PRODUCTION_URL };
    for (const assert of [assertBuildIsolation, assertRuntimeIsolation]) {
      let thrown: unknown;
      try {
        assert(env);
      } catch (error) {
        thrown = error;
      }
      expect(thrown).toBeInstanceOf(PreviewIsolationError);
      const error = thrown as PreviewIsolationError;
      expect(error.reason).toBe("preview");
      expect(error.message).toContain("Preview isolation");
      expect(error.message).toContain("docs/review-environment/PREVIEW-ISOLATION.md");
      for (const host of PRODUCTION_DATABASE_HOSTS) expect(error.message).not.toContain(host);
    }
  });

  it("pass in silence where the database is allowed", () => {
    expect(() =>
      assertBuildIsolation({ ...production, NEXT_PUBLIC_SUPABASE_URL: PRODUCTION_URL }),
    ).not.toThrow();
    expect(() =>
      assertBuildIsolation({ ...preview, NEXT_PUBLIC_SUPABASE_URL: STAGING_URL }),
    ).not.toThrow();
    expect(() =>
      assertRuntimeIsolation({ ...production, NEXT_PUBLIC_SUPABASE_URL: PRODUCTION_URL }),
    ).not.toThrow();
  });
});

describe("environmentLabelIn", () => {
  it("labels a hosted database that is not production, and nothing else", () => {
    expect(environmentLabelIn({ ...preview, NEXT_PUBLIC_SUPABASE_URL: STAGING_URL })).toBe(
      "staging",
    );
    expect(environmentLabelIn({ ...production, NEXT_PUBLIC_SUPABASE_URL: PRODUCTION_URL })).toBe(
      null,
    );
    expect(environmentLabelIn({ ...preview, NEXT_PUBLIC_SUPABASE_URL: LOCAL_URL })).toBe(null);
    expect(environmentLabelIn({})).toBe(null);
  });
});
