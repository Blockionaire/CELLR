import { describe, expect, it } from "vitest";
import {
  PreviewIsolationError,
  assertConfigIsolation,
  assertRuntimeIsolation,
  buildIsolationIn,
  configIsolationIn,
  databaseKindIn,
  developmentIsolationIn,
  environmentLabelIn,
  runtimeIsolationIn,
  vercelProductionBuildIn,
} from "./database-isolation";
import { PRODUCTION_DATABASE_HOSTS } from "./smart-cellar-write-target";

// The rule is pure: the approved staging hosts are passed in. These are made up; the real list is
// lib/staging-databases.ts (tested there).
const STAGING_HOST = "abcdefghijklmnopqrst.supabase.co";
const STAGING = [STAGING_HOST];
const PRODUCTION_URL = `https://${PRODUCTION_DATABASE_HOSTS[0]}`;
const STAGING_URL = `https://${STAGING_HOST}`;
const LOCAL_URL = "http://localhost:54321";
// a name no list knows: a developer's own project, or production behind a custom domain or a proxy
const OTHER_URL = "https://db.example.com";
// set, but no host can be read from it
const UNREADABLE = [
  `https://isolation@${PRODUCTION_DATABASE_HOSTS[0]}`,
  "https://x:y@db.example.com",
  "not a url",
  "ftp://db.example.com",
  "https://./",
];

// Vercel's own production build: markers and the deployment's identity
const production = {
  VERCEL: "1",
  VERCEL_ENV: "production",
  VERCEL_URL: "cellr-abc123.vercel.app",
  VERCEL_DEPLOYMENT_ID: "dpl_abc123",
  NODE_ENV: "production",
};
const preview = {
  VERCEL: "1",
  VERCEL_ENV: "preview",
  VERCEL_URL: "cellr-def456.vercel.app",
  VERCEL_DEPLOYMENT_ID: "dpl_def456",
  NODE_ENV: "production",
};
// what `vercel env pull --environment=production` puts in `.env.local`: the markers, no deployment
const pulledFromProduction = {
  VERCEL: "1",
  VERCEL_ENV: "production",
  VERCEL_TARGET_ENV: "production",
};

const allowed = { allowed: true };
const refused = (reason: string) => ({ allowed: false, reason });

describe("databaseKindIn", () => {
  it("knows production by its address, whatever the case or path", () => {
    expect(databaseKindIn({ NEXT_PUBLIC_SUPABASE_URL: PRODUCTION_URL }, STAGING)).toBe(
      "production",
    );
    expect(
      databaseKindIn({ NEXT_PUBLIC_SUPABASE_URL: `${PRODUCTION_URL.toUpperCase()}/` }, STAGING),
    ).toBe("production");
    expect(databaseKindIn({ NEXT_PUBLIC_SUPABASE_URL: `${PRODUCTION_URL}/rest/v1` }, STAGING)).toBe(
      "production",
    );
  });

  it("knows production written as a fully qualified name, with a trailing dot", () => {
    // DNS resolves "host." to "host"
    for (const host of PRODUCTION_DATABASE_HOSTS) {
      expect(databaseKindIn({ NEXT_PUBLIC_SUPABASE_URL: `https://${host}.` }, STAGING)).toBe(
        "production",
      );
      expect(
        databaseKindIn({ NEXT_PUBLIC_SUPABASE_URL: `https://${host}..:443/rest/v1` }, STAGING),
      ).toBe("production");
    }
    expect(databaseKindIn({ NEXT_PUBLIC_SUPABASE_URL: "http://localhost.:54321" }, STAGING)).toBe(
      "local",
    );
    expect(databaseKindIn({ NEXT_PUBLIC_SUPABASE_URL: `${STAGING_URL}.` }, STAGING)).toBe(
      "staging",
    );
  });

  it("every production address in the list counts, even if it were on the staging list", () => {
    for (const host of PRODUCTION_DATABASE_HOSTS)
      expect(databaseKindIn({ NEXT_PUBLIC_SUPABASE_URL: `https://${host}` }, [host])).toBe(
        "production",
      );
  });

  it("staging is a positive match on the approved list, and nothing else is", () => {
    expect(databaseKindIn({ NEXT_PUBLIC_SUPABASE_URL: STAGING_URL }, STAGING)).toBe("staging");
    expect(databaseKindIn({ NEXT_PUBLIC_SUPABASE_URL: STAGING_URL }, [])).toBe("other");
    expect(databaseKindIn({ NEXT_PUBLIC_SUPABASE_URL: OTHER_URL }, STAGING)).toBe("other");
    // a name that merely contains the approved one is another name
    expect(
      databaseKindIn({ NEXT_PUBLIC_SUPABASE_URL: `https://${STAGING_HOST}.example.com` }, STAGING),
    ).toBe("other");
  });

  it("tells the local stack, an unreadable address and no address apart", () => {
    expect(databaseKindIn({ NEXT_PUBLIC_SUPABASE_URL: LOCAL_URL }, STAGING)).toBe("local");
    expect(databaseKindIn({ NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321" }, STAGING)).toBe(
      "local",
    );
    for (const url of UNREADABLE)
      expect(databaseKindIn({ NEXT_PUBLIC_SUPABASE_URL: url }, STAGING), url).toBe("unreadable");
    // only absent or blank is unknown
    expect(databaseKindIn({}, STAGING)).toBe("unknown");
    expect(databaseKindIn({ NEXT_PUBLIC_SUPABASE_URL: "" }, STAGING)).toBe("unknown");
    expect(databaseKindIn({ NEXT_PUBLIC_SUPABASE_URL: "   " }, STAGING)).toBe("unknown");
  });
});

// Invisible characters a pasted value can carry: the environment schema trims some of them away before the clients
// connect, the URL parser cannot read an address that still has them (`normalizedDatabaseAddress`; the full list is in
// database-address-normalisation.test.ts)
const INVISIBLE = [
  "\u00A0", // no-break space
  "\uFEFF", // byte order mark
  "\u200B", // zero-width space
  "\u2060", // word joiner
  "\u200F", // right-to-left mark
  "\u3000", // ideographic space
  "\u3164", // Hangul filler
  "\n",
];
const around = (url: string): string[] =>
  INVISIBLE.flatMap((char) => [`${char}${url}`, `${url}${char}`, `${char}${char}${url}${char}`]);

describe("an address behind invisible characters (read as the clients get it)", () => {
  it("production stays production, at the start or the end, in every judgement", () => {
    for (const url of around(PRODUCTION_URL)) {
      const env = { NEXT_PUBLIC_SUPABASE_URL: url };
      expect(databaseKindIn(env, STAGING), JSON.stringify(url)).toBe("production");
      expect(buildIsolationIn({ ...preview, ...env }, STAGING)).toEqual(refused("preview"));
      expect(buildIsolationIn({ ...pulledFromProduction, ...env }, STAGING)).toEqual(
        refused("unmarked"),
      );
      expect(developmentIsolationIn({ ...production, ...env }, STAGING)).toEqual(
        refused("development"),
      );
      expect(runtimeIsolationIn({ ...preview, ...env })).toEqual(refused("preview"));
      expect(environmentLabelIn({ ...production, ...env }, STAGING)).toBe(null);
    }
  });

  it("the approved staging list and the local stack match the same way", () => {
    for (const url of around(STAGING_URL)) {
      const env = { ...preview, NEXT_PUBLIC_SUPABASE_URL: url };
      expect(databaseKindIn(env, STAGING), JSON.stringify(url)).toBe("staging");
      expect(buildIsolationIn(env, STAGING)).toEqual(allowed);
      expect(environmentLabelIn(env, STAGING)).toBe("staging");
    }
    for (const url of around(LOCAL_URL))
      expect(buildIsolationIn({ ...preview, NEXT_PUBLIC_SUPABASE_URL: url }, STAGING)).toEqual(
        allowed,
      );
    for (const url of around(OTHER_URL))
      expect(buildIsolationIn({ ...preview, NEXT_PUBLIC_SUPABASE_URL: url }, STAGING)).toEqual(
        refused("unapproved"),
      );
  });

  it("credentials stay unreadable behind them; nothing but invisible characters is no address", () => {
    for (const url of around(`https://isolation@${PRODUCTION_DATABASE_HOSTS[0]}`))
      expect(runtimeIsolationIn({ ...preview, NEXT_PUBLIC_SUPABASE_URL: url })).toEqual(
        refused("unreadable"),
      );
    for (const char of INVISIBLE)
      expect(databaseKindIn({ NEXT_PUBLIC_SUPABASE_URL: char.repeat(3) }, STAGING)).toBe("unknown");
  });

  it("never takes production down: production behind them is served", () => {
    for (const url of around(PRODUCTION_URL))
      for (const env of [production, pulledFromProduction, {}])
        expect(runtimeIsolationIn({ ...env, NEXT_PUBLIC_SUPABASE_URL: url })).toEqual(allowed);
  });
});

describe("vercelProductionBuildIn", () => {
  it("needs the markers and the deployment's own identity", () => {
    expect(vercelProductionBuildIn(production)).toBe(true);
    expect(vercelProductionBuildIn({ ...production, VERCEL_DEPLOYMENT_ID: undefined })).toBe(true);
    expect(vercelProductionBuildIn({ ...production, VERCEL_URL: undefined })).toBe(true);
    expect(vercelProductionBuildIn({ ...production, VERCEL_TARGET_ENV: "production" })).toBe(true);
  });

  it("a file pulled from Production is no proof: it carries no deployment", () => {
    expect(vercelProductionBuildIn(pulledFromProduction)).toBe(false);
    for (const blank of ["", "  "])
      expect(
        vercelProductionBuildIn({
          ...pulledFromProduction,
          VERCEL_URL: blank,
          VERCEL_DEPLOYMENT_ID: blank,
        }),
      ).toBe(false);
  });

  it("a development run, a preview or a custom environment is never a production build", () => {
    expect(vercelProductionBuildIn({ ...production, NODE_ENV: "development" })).toBe(false);
    expect(vercelProductionBuildIn(preview)).toBe(false);
    expect(vercelProductionBuildIn({ ...production, VERCEL_TARGET_ENV: "staging" })).toBe(false);
    expect(vercelProductionBuildIn({ ...production, VERCEL: undefined })).toBe(false);
  });
});

describe("developmentIsolationIn (`next dev`)", () => {
  it("never gets production's database, whatever the markers say", () => {
    for (const env of [{}, pulledFromProduction, production, preview, { NODE_ENV: "development" }])
      expect(
        developmentIsolationIn({ ...env, NEXT_PUBLIC_SUPABASE_URL: PRODUCTION_URL }, STAGING),
      ).toEqual(refused("development"));
  });

  it("refuses an address that cannot be read", () => {
    for (const url of UNREADABLE)
      expect(developmentIsolationIn({ NEXT_PUBLIC_SUPABASE_URL: url }, STAGING), url).toEqual(
        refused("unreadable"),
      );
  });

  it("works as ever on the local stack, on staging and on a project of one's own", () => {
    for (const url of [LOCAL_URL, STAGING_URL, OTHER_URL])
      for (const env of [{}, pulledFromProduction, { VERCEL: "1", VERCEL_ENV: "development" }])
        expect(developmentIsolationIn({ ...env, NEXT_PUBLIC_SUPABASE_URL: url }, STAGING)).toEqual(
          allowed,
        );
    expect(developmentIsolationIn({}, STAGING)).toEqual(allowed);
  });
});

describe("buildIsolationIn (strict)", () => {
  it("a Vercel production build may have any database", () => {
    for (const url of [PRODUCTION_URL, STAGING_URL, LOCAL_URL, OTHER_URL, ...UNREADABLE]) {
      expect(buildIsolationIn({ ...production, NEXT_PUBLIC_SUPABASE_URL: url }, STAGING)).toEqual(
        allowed,
      );
      expect(
        buildIsolationIn(
          { ...production, VERCEL_TARGET_ENV: "production", NEXT_PUBLIC_SUPABASE_URL: url },
          STAGING,
        ),
      ).toEqual(allowed);
    }
  });

  it("a preview may not have production's address", () => {
    expect(
      buildIsolationIn({ ...preview, NEXT_PUBLIC_SUPABASE_URL: PRODUCTION_URL }, STAGING),
    ).toEqual(refused("preview"));
    expect(
      buildIsolationIn({ ...preview, NEXT_PUBLIC_SUPABASE_URL: `${PRODUCTION_URL}./` }, STAGING),
    ).toEqual(refused("preview"));
  });

  it("a preview may not have an address no list approves: it may be production under another name", () => {
    expect(buildIsolationIn({ ...preview, NEXT_PUBLIC_SUPABASE_URL: OTHER_URL }, STAGING)).toEqual(
      refused("unapproved"),
    );
    // the staging project too, when it is not on the approved list
    expect(buildIsolationIn({ ...preview, NEXT_PUBLIC_SUPABASE_URL: STAGING_URL }, [])).toEqual(
      refused("unapproved"),
    );
  });

  it("a preview may not have an address that cannot be read", () => {
    for (const url of UNREADABLE)
      expect(buildIsolationIn({ ...preview, NEXT_PUBLIC_SUPABASE_URL: url }, STAGING), url).toEqual(
        refused("unreadable"),
      );
  });

  it("a preview may have an approved staging project or the local stack", () => {
    for (const url of [STAGING_URL, LOCAL_URL, "http://127.0.0.1:54321"])
      expect(buildIsolationIn({ ...preview, NEXT_PUBLIC_SUPABASE_URL: url }, STAGING)).toEqual(
        allowed,
      );
  });

  it("empty or blank markers are no proof of production (fails closed)", () => {
    for (const blank of ["", "  "]) {
      expect(
        buildIsolationIn(
          { ...production, VERCEL_ENV: blank, NEXT_PUBLIC_SUPABASE_URL: PRODUCTION_URL },
          STAGING,
        ),
      ).toEqual(refused("unmarked"));
      expect(
        buildIsolationIn(
          { ...production, VERCEL_TARGET_ENV: blank, NEXT_PUBLIC_SUPABASE_URL: PRODUCTION_URL },
          STAGING,
        ),
      ).toEqual(refused("unmarked"));
    }
  });

  it("a custom environment may not, even when Vercel builds it as production", () => {
    expect(
      buildIsolationIn(
        { ...production, VERCEL_TARGET_ENV: "staging", NEXT_PUBLIC_SUPABASE_URL: PRODUCTION_URL },
        STAGING,
      ),
    ).toEqual(refused("preview"));
    expect(
      buildIsolationIn(
        { ...production, VERCEL_TARGET_ENV: "staging", NEXT_PUBLIC_SUPABASE_URL: OTHER_URL },
        STAGING,
      ),
    ).toEqual(refused("unapproved"));
  });

  it("Vercel's development environment may not", () => {
    expect(
      buildIsolationIn(
        {
          VERCEL: "1",
          VERCEL_ENV: "development",
          NODE_ENV: "development",
          NEXT_PUBLIC_SUPABASE_URL: PRODUCTION_URL,
        },
        STAGING,
      ),
    ).toEqual(refused("preview"));
  });

  it("a build nothing proves to be production may not (fails closed)", () => {
    expect(
      buildIsolationIn(
        { NODE_ENV: "production", NEXT_PUBLIC_SUPABASE_URL: PRODUCTION_URL },
        STAGING,
      ),
    ).toEqual(refused("unmarked"));
    // half a marker is no marker
    for (const half of [{ VERCEL_ENV: "production" }, { VERCEL: "1" }])
      expect(
        buildIsolationIn(
          { ...half, NODE_ENV: "production", NEXT_PUBLIC_SUPABASE_URL: PRODUCTION_URL },
          STAGING,
        ),
      ).toEqual(refused("unmarked"));
    // and an address no list approves is not allowed without the proof either
    expect(
      buildIsolationIn({ NODE_ENV: "production", NEXT_PUBLIC_SUPABASE_URL: OTHER_URL }, STAGING),
    ).toEqual(refused("unapproved"));
  });

  it("a build with a file pulled from Production may not: the markers are there, the deployment is not", () => {
    expect(
      buildIsolationIn(
        { ...pulledFromProduction, NEXT_PUBLIC_SUPABASE_URL: PRODUCTION_URL },
        STAGING,
      ),
    ).toEqual(refused("unmarked"));
    expect(
      buildIsolationIn(
        {
          ...pulledFromProduction,
          VERCEL_URL: "",
          VERCEL_DEPLOYMENT_ID: "",
          NEXT_PUBLIC_SUPABASE_URL: PRODUCTION_URL,
        },
        STAGING,
      ),
    ).toEqual(refused("unmarked"));
  });

  it("a build run as development never counts as production", () => {
    expect(
      buildIsolationIn(
        { ...production, NODE_ENV: "development", NEXT_PUBLIC_SUPABASE_URL: PRODUCTION_URL },
        STAGING,
      ),
    ).toEqual(refused("development"));
    expect(
      buildIsolationIn(
        { NODE_ENV: "development", NEXT_PUBLIC_SUPABASE_URL: PRODUCTION_URL },
        STAGING,
      ),
    ).toEqual(refused("development"));
  });

  it("any build may have the local stack or an approved staging project", () => {
    for (const url of [STAGING_URL, LOCAL_URL])
      for (const env of [production, preview, pulledFromProduction, { NODE_ENV: "production" }, {}])
        expect(buildIsolationIn({ ...env, NEXT_PUBLIC_SUPABASE_URL: url }, STAGING)).toEqual(
          allowed,
        );
  });

  it("a missing address is somebody else's error (the build has no secrets), not this one's", () => {
    expect(buildIsolationIn(preview, STAGING)).toEqual(allowed);
    expect(buildIsolationIn({ ...preview, NEXT_PUBLIC_SUPABASE_URL: " " }, STAGING)).toEqual(
      allowed,
    );
  });
});

describe("configIsolationIn (what next.config.ts judges)", () => {
  it("the development server: production refused even with production's markers", () => {
    for (const env of [pulledFromProduction, production])
      expect(
        configIsolationIn(
          { ...env, NEXT_PUBLIC_SUPABASE_URL: PRODUCTION_URL },
          { development: true, stagingHosts: STAGING },
        ),
      ).toEqual(refused("development"));
    // and a project of one's own works there
    expect(
      configIsolationIn(
        { NEXT_PUBLIC_SUPABASE_URL: OTHER_URL },
        { development: true, stagingHosts: STAGING },
      ),
    ).toEqual(allowed);
  });

  it("every other phase: the strict build judgement", () => {
    expect(
      configIsolationIn(
        { ...production, NEXT_PUBLIC_SUPABASE_URL: PRODUCTION_URL },
        { development: false, stagingHosts: STAGING },
      ),
    ).toEqual(allowed);
    expect(
      configIsolationIn(
        { ...preview, NEXT_PUBLIC_SUPABASE_URL: OTHER_URL },
        { development: false, stagingHosts: STAGING },
      ),
    ).toEqual(refused("unapproved"));
  });
});

describe("runtimeIsolationIn", () => {
  it("refuses a deployment that says it is not production", () => {
    expect(runtimeIsolationIn({ ...preview, NEXT_PUBLIC_SUPABASE_URL: PRODUCTION_URL })).toEqual(
      refused("preview"),
    );
    expect(
      runtimeIsolationIn({ ...preview, NEXT_PUBLIC_SUPABASE_URL: `${PRODUCTION_URL}.` }),
    ).toEqual(refused("preview"));
    expect(
      runtimeIsolationIn({
        ...production,
        VERCEL_TARGET_ENV: "staging",
        NEXT_PUBLIC_SUPABASE_URL: PRODUCTION_URL,
      }),
    ).toEqual(refused("preview"));
  });

  it("refuses an unreadable address on a deployment that says it is not production", () => {
    for (const url of UNREADABLE)
      expect(runtimeIsolationIn({ ...preview, NEXT_PUBLIC_SUPABASE_URL: url }), url).toEqual(
        refused("unreadable"),
      );
  });

  it("never takes production down: not over a missing marker, an unknown name or an odd address", () => {
    for (const url of [PRODUCTION_URL, OTHER_URL, STAGING_URL, LOCAL_URL, ...UNREADABLE])
      for (const env of [
        production,
        { ...production, VERCEL_URL: undefined, VERCEL_DEPLOYMENT_ID: undefined },
        pulledFromProduction,
        {},
        { VERCEL: "1" },
      ])
        expect(runtimeIsolationIn({ ...env, NEXT_PUBLIC_SUPABASE_URL: url }), url).toEqual(allowed);
  });

  it("never takes production down over an empty or blank marker", () => {
    for (const blank of ["", "  "]) {
      expect(
        runtimeIsolationIn({
          ...production,
          VERCEL_TARGET_ENV: blank,
          NEXT_PUBLIC_SUPABASE_URL: PRODUCTION_URL,
        }),
      ).toEqual(allowed);
      expect(
        runtimeIsolationIn({
          VERCEL: "1",
          VERCEL_ENV: blank,
          NEXT_PUBLIC_SUPABASE_URL: PRODUCTION_URL,
        }),
      ).toEqual(allowed);
    }
    // a blank marker does not hide the other one's declaration
    expect(
      runtimeIsolationIn({
        VERCEL: "1",
        VERCEL_ENV: "",
        VERCEL_TARGET_ENV: "preview",
        NEXT_PUBLIC_SUPABASE_URL: PRODUCTION_URL,
      }),
    ).toEqual(refused("preview"));
  });

  it("leaves every other database alone (the build judged those)", () => {
    for (const url of [STAGING_URL, LOCAL_URL, OTHER_URL])
      expect(runtimeIsolationIn({ ...preview, NEXT_PUBLIC_SUPABASE_URL: url })).toEqual(allowed);
  });
});

describe("the assertions", () => {
  const throws = (fn: () => void): PreviewIsolationError => {
    let thrown: unknown;
    try {
      fn();
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(PreviewIsolationError);
    return thrown as PreviewIsolationError;
  };

  it("throw an error that names the reason and no value", () => {
    const cases: [PreviewIsolationError, string][] = [
      [
        throws(() =>
          assertConfigIsolation(
            { ...preview, NEXT_PUBLIC_SUPABASE_URL: PRODUCTION_URL },
            { development: false, stagingHosts: STAGING },
          ),
        ),
        "preview",
      ],
      [
        throws(() =>
          assertConfigIsolation(
            { ...pulledFromProduction, NEXT_PUBLIC_SUPABASE_URL: PRODUCTION_URL },
            { development: false, stagingHosts: STAGING },
          ),
        ),
        "unmarked",
      ],
      [
        throws(() =>
          assertConfigIsolation(
            { ...pulledFromProduction, NEXT_PUBLIC_SUPABASE_URL: PRODUCTION_URL },
            { development: true, stagingHosts: STAGING },
          ),
        ),
        "development",
      ],
      [
        throws(() =>
          assertConfigIsolation(
            { ...preview, NEXT_PUBLIC_SUPABASE_URL: OTHER_URL },
            { development: false, stagingHosts: STAGING },
          ),
        ),
        "unapproved",
      ],
      [
        throws(() =>
          assertRuntimeIsolation({ ...preview, NEXT_PUBLIC_SUPABASE_URL: UNREADABLE[0] }),
        ),
        "unreadable",
      ],
      [
        throws(() =>
          assertRuntimeIsolation({ ...preview, NEXT_PUBLIC_SUPABASE_URL: PRODUCTION_URL }),
        ),
        "preview",
      ],
    ];
    for (const [error, reason] of cases) {
      expect(error.reason).toBe(reason);
      expect(error.message).toContain("Preview isolation");
      expect(error.message).toContain("docs/review-environment/PREVIEW-ISOLATION.md");
      for (const host of [...PRODUCTION_DATABASE_HOSTS, STAGING_HOST, "example.com"])
        expect(error.message).not.toContain(host);
    }
  });

  it("pass in silence where the database is allowed", () => {
    expect(() =>
      assertConfigIsolation(
        { ...production, NEXT_PUBLIC_SUPABASE_URL: PRODUCTION_URL },
        { development: false, stagingHosts: STAGING },
      ),
    ).not.toThrow();
    expect(() =>
      assertConfigIsolation(
        { ...preview, NEXT_PUBLIC_SUPABASE_URL: STAGING_URL },
        { development: false, stagingHosts: STAGING },
      ),
    ).not.toThrow();
    expect(() =>
      assertRuntimeIsolation({ ...production, NEXT_PUBLIC_SUPABASE_URL: PRODUCTION_URL }),
    ).not.toThrow();
  });
});

describe("environmentLabelIn", () => {
  it("labels an approved staging project, on any deployment", () => {
    for (const env of [preview, production, {}])
      expect(environmentLabelIn({ ...env, NEXT_PUBLIC_SUPABASE_URL: STAGING_URL }, STAGING)).toBe(
        "staging",
      );
  });

  it("labels nothing else: production, the local stack, a name it cannot place, no address", () => {
    expect(
      environmentLabelIn({ ...production, NEXT_PUBLIC_SUPABASE_URL: PRODUCTION_URL }, STAGING),
    ).toBe(null);
    // production reached under another name is not called staging
    expect(
      environmentLabelIn({ ...production, NEXT_PUBLIC_SUPABASE_URL: OTHER_URL }, STAGING),
    ).toBe(null);
    expect(environmentLabelIn({ ...preview, NEXT_PUBLIC_SUPABASE_URL: LOCAL_URL }, STAGING)).toBe(
      null,
    );
    expect(environmentLabelIn({ NEXT_PUBLIC_SUPABASE_URL: UNREADABLE[0] }, STAGING)).toBe(null);
    expect(environmentLabelIn({}, STAGING)).toBe(null);
    // and the staging project itself only when it is on the list
    expect(environmentLabelIn({ NEXT_PUBLIC_SUPABASE_URL: STAGING_URL }, [])).toBe(null);
  });
});
