import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { adviceOpenIn } from "./smart-cellar-advice-gate";
import { builderAccessIn } from "./smart-cellar-builder-gate";
import { cellarGalleryOpenIn } from "./cellar-gallery-gate";
import { demoOriginsIn } from "./demo-origins";
import { buildIsolationIn, environmentLabelIn, runtimeIsolationIn } from "./database-isolation";
import { smartCellarAccessIn, writesMayOpenIn } from "./smart-cellar-gate";
import { placementAccessIn } from "./smart-cellar-placement-gate";
import { productionReleaseIn } from "./smart-cellar-release";
import {
  internalPreviewIn,
  smartCellarMayShowIn,
  smartCellarRendererOpenIn,
} from "./smart-cellar-renderer-gate";
import { PRODUCTION_DATABASE_HOSTS } from "./smart-cellar-write-target";
import { APPROVED_STAGING_DATABASE_HOSTS } from "./staging-databases";
import { stagingDeploymentIn } from "./staging-deployment";

/** Production's own database host, taken from the list in code rather than written out again. */
const PROD = PRODUCTION_DATABASE_HOSTS[0]!;
/** A stand-in for an approved staging project (the real list is passed in by server/env.ts). */
const STAGING = "approvedstaging.supabase.co";
const HOSTS = [STAGING];

/** A Vercel production deployment, as `cellr-staging`'s production target is one. */
const VERCEL_PRODUCTION = {
  NODE_ENV: "production",
  VERCEL: "1",
  VERCEL_ENV: "production",
  VERCEL_TARGET_ENV: "production",
  VERCEL_URL: "deployment.example.test",
};
const STAGING_DEPLOYMENT = { ...VERCEL_PRODUCTION, NEXT_PUBLIC_SUPABASE_URL: `https://${STAGING}` };
const PRODUCTION_DEPLOYMENT = { ...VERCEL_PRODUCTION, NEXT_PUBLIC_SUPABASE_URL: `https://${PROD}` };
/** What `cellr-staging` is configured with besides its database: the Smart Cellar settings of a preview. */
const FEATURES = {
  CELLR_SMART_CELLAR: "write",
  CELLR_SMART_CELLAR_WRITE_DATABASE: STAGING,
  CELLR_SMART_CELLAR_3D: "1",
  CELLR_SMART_CELLAR_BUILDER: "1",
  CELLR_SMART_CELLAR_PLACEMENT: "1",
  CELLR_SMART_CELLAR_ADVICE: "1",
  DESIGN_GALLERY: "1",
};

describe("stagingDeploymentIn", () => {
  it("is a Vercel production deployment on an approved staging project", () => {
    expect(stagingDeploymentIn(STAGING_DEPLOYMENT, HOSTS)).toBe(true);
    // VERCEL_TARGET_ENV unset is still production (lib/smart-cellar-release.ts)
    expect(
      stagingDeploymentIn({ ...STAGING_DEPLOYMENT, VERCEL_TARGET_ENV: undefined }, HOSTS),
    ).toBe(true);
  });

  it("reads the address the one way every judgement does: case, a trailing dot, invisible edges", () => {
    for (const url of [
      `https://${STAGING.toUpperCase()}`,
      `https://${STAGING}.`,
      `  https://${STAGING}/  `,
      `\u00A0\u200Bhttps://${STAGING}\n`,
      `https://${STAGING}/rest/v1`,
    ])
      expect(
        stagingDeploymentIn({ ...VERCEL_PRODUCTION, NEXT_PUBLIC_SUPABASE_URL: url }, HOSTS),
      ).toBe(true);
  });

  it("is never production's database, in any spelling, even if production were on the list", () => {
    const listed = [...HOSTS, ...PRODUCTION_DATABASE_HOSTS];
    for (const url of [
      `https://${PROD}`,
      `https://${PROD.toUpperCase()}`,
      `https://${PROD}.`,
      `https://${PROD}..`,
      ` https://${PROD} `,
      `\uFEFFhttps://${PROD}\u200B`,
      `http://${PROD}`,
    ])
      for (const hosts of [HOSTS, listed])
        expect(
          stagingDeploymentIn({ ...VERCEL_PRODUCTION, NEXT_PUBLIC_SUPABASE_URL: url }, hosts),
        ).toBe(false);
  });

  it("fails closed on a database nobody approved, an unreadable one, or none", () => {
    for (const url of [
      undefined,
      "",
      "   ",
      "not a url",
      `ftp://${STAGING}`,
      `https://user:pass@${STAGING}`,
      "https://another.supabase.co",
      `https://${STAGING}.evil.test`,
      `https://evil.${STAGING}`,
      "https://db.example.com", // a custom domain could be production's
      "http://localhost:54321", // the local stack is not the staging deployment
    ])
      expect(
        stagingDeploymentIn({ ...VERCEL_PRODUCTION, NEXT_PUBLIC_SUPABASE_URL: url }, HOSTS),
      ).toBe(false);
  });

  it("fails closed with no approved hosts", () => {
    expect(stagingDeploymentIn(STAGING_DEPLOYMENT, [])).toBe(false);
  });

  it("is a production deployment only: never a preview, a custom environment, or a build without markers", () => {
    for (const env of [
      { ...STAGING_DEPLOYMENT, VERCEL_ENV: "preview", VERCEL_TARGET_ENV: "preview" },
      { ...STAGING_DEPLOYMENT, VERCEL_TARGET_ENV: "staging" }, // a custom environment
      { ...STAGING_DEPLOYMENT, VERCEL_TARGET_ENV: "Production" },
      { ...STAGING_DEPLOYMENT, VERCEL_TARGET_ENV: "production " },
      { ...STAGING_DEPLOYMENT, VERCEL_ENV: "Production" },
      { ...STAGING_DEPLOYMENT, VERCEL_ENV: " production" },
      { ...STAGING_DEPLOYMENT, VERCEL_ENV: "development" },
      { ...STAGING_DEPLOYMENT, VERCEL_ENV: undefined },
      { ...STAGING_DEPLOYMENT, VERCEL: undefined },
      { ...STAGING_DEPLOYMENT, VERCEL: "true" },
      { NODE_ENV: "production", NEXT_PUBLIC_SUPABASE_URL: `https://${STAGING}` },
    ])
      expect(stagingDeploymentIn(env, HOSTS)).toBe(false);
  });

  it("the real approved list never makes production a staging deployment", () => {
    expect(stagingDeploymentIn(PRODUCTION_DEPLOYMENT, APPROVED_STAGING_DATABASE_HOSTS)).toBe(false);
    for (const host of APPROVED_STAGING_DATABASE_HOSTS)
      expect(
        stagingDeploymentIn(
          { ...VERCEL_PRODUCTION, NEXT_PUBLIC_SUPABASE_URL: `https://${host}` },
          APPROVED_STAGING_DATABASE_HOSTS,
        ),
      ).toBe(true);
  });
});

describe("the staging deployment behaves as a preview for every Smart Cellar gate", () => {
  const env = { ...STAGING_DEPLOYMENT, ...FEATURES };
  const api = smartCellarAccessIn(env, HOSTS);
  const placement = placementAccessIn(env, api, HOSTS);

  it("reads and writes (the write target is the declared staging database)", () => {
    expect(writesMayOpenIn(env, HOSTS)).toBe(true);
    expect(api).toEqual({ reads: true, writes: true });
  });

  it("shows the renderer, the Rack Builder (which saves), placement (which writes) and advice", () => {
    expect(internalPreviewIn(env, HOSTS)).toBe(true);
    expect(smartCellarMayShowIn(env, HOSTS)).toBe(true);
    expect(smartCellarRendererOpenIn(env, api, HOSTS)).toBe(true);
    expect(builderAccessIn(env, api, HOSTS)).toEqual({
      open: true,
      canSave: true,
      saveBlockedBy: null,
    });
    expect(placement).toEqual({ open: true, canWrite: true, depth: false });
    expect(adviceOpenIn(env, placement, HOSTS)).toBe(true);
  });

  it("still needs each gate's own setting, as a preview does", () => {
    expect(smartCellarAccessIn(STAGING_DEPLOYMENT, HOSTS)).toEqual({ reads: false, writes: false });
    expect(
      smartCellarAccessIn({ ...STAGING_DEPLOYMENT, CELLR_SMART_CELLAR: "read" }, HOSTS),
    ).toEqual({ reads: true, writes: false });
    expect(smartCellarRendererOpenIn({ ...env, CELLR_SMART_CELLAR_3D: "" }, api, HOSTS)).toBe(
      false,
    );
  });

  it("writes only to the database it declared, as a preview does", () => {
    for (const declared of [undefined, "", PROD, "another.supabase.co", `https://${STAGING}`]) {
      const undeclared = { ...env, CELLR_SMART_CELLAR_WRITE_DATABASE: declared };
      const access = smartCellarAccessIn(undeclared, HOSTS);
      expect(access).toEqual({ reads: true, writes: false });
      expect(builderAccessIn(undeclared, access, HOSTS).saveBlockedBy).toBe("database");
    }
  });

  it("is not the production release, and gains no production write authority", () => {
    expect(productionReleaseIn(env)).toBe(false);
    expect(productionReleaseIn({ ...env, CELLR_SMART_CELLAR_PRODUCTION_DATABASE: STAGING })).toBe(
      false,
    );
  });

  it("without the approved hosts (the default) it is a production deployment again, and closed", () => {
    const closed = smartCellarAccessIn(env);
    expect(closed).toEqual({ reads: true, writes: false });
    expect(writesMayOpenIn(env)).toBe(false);
    expect(internalPreviewIn(env)).toBe(false);
    expect(builderAccessIn(env, closed).open).toBe(false);
    expect(placementAccessIn(env, closed).open).toBe(false);
  });
});

describe("production does not change", () => {
  const env = { ...PRODUCTION_DEPLOYMENT, ...FEATURES, CELLR_SMART_CELLAR_WRITE_DATABASE: PROD };

  it("without the release, every Smart Cellar gate stays closed and nothing writes, approved hosts or not", () => {
    for (const hosts of [[], HOSTS, APPROVED_STAGING_DATABASE_HOSTS, [...HOSTS, PROD]]) {
      const api = smartCellarAccessIn(env, hosts);
      expect(api).toEqual({ reads: true, writes: false });
      expect(writesMayOpenIn(env, hosts)).toBe(false);
      expect(internalPreviewIn(env, hosts)).toBe(false);
      expect(smartCellarRendererOpenIn(env, api, hosts)).toBe(false);
      expect(builderAccessIn(env, api, hosts)).toEqual({
        open: false,
        canSave: false,
        saveBlockedBy: null,
      });
      expect(placementAccessIn(env, api, hosts).open).toBe(false);
    }
  });

  it("the authorized release opens exactly as before", () => {
    const released = { ...env, CELLR_SMART_CELLAR_PRODUCTION_DATABASE: PROD };
    for (const hosts of [[], HOSTS]) {
      const api = smartCellarAccessIn(released, hosts);
      expect(api).toEqual({ reads: true, writes: true });
      expect(smartCellarMayShowIn(released, hosts)).toBe(true);
      // the release is production, not an internal preview
      expect(internalPreviewIn(released, hosts)).toBe(false);
    }
  });

  it("an unknown database on production's markers stays closed", () => {
    const unknown = {
      ...VERCEL_PRODUCTION,
      ...FEATURES,
      NEXT_PUBLIC_SUPABASE_URL: "https://another.supabase.co",
      CELLR_SMART_CELLAR_WRITE_DATABASE: "another.supabase.co",
    };
    const api = smartCellarAccessIn(unknown, HOSTS);
    expect(api).toEqual({ reads: true, writes: false });
    expect(smartCellarMayShowIn(unknown, HOSTS)).toBe(false);
  });

  it("a custom environment on the staging database stays closed", () => {
    const custom = { ...STAGING_DEPLOYMENT, ...FEATURES, VERCEL_TARGET_ENV: "staging" };
    const api = smartCellarAccessIn(custom, HOSTS);
    expect(api).toEqual({ reads: true, writes: false });
    expect(smartCellarMayShowIn(custom, HOSTS)).toBe(false);
  });
});

describe("the gates the staging deployment does NOT open (decisions of 2026-12-20)", () => {
  const env = {
    ...STAGING_DEPLOYMENT,
    ...FEATURES,
    CELLR_DEMO_ORIGINS: "https://demo.example.test",
  };

  it("the design galleries stay closed: the address is public, and the native app needs none", () => {
    expect(cellarGalleryOpenIn(env)).toBe(false);
  });

  it("the demonstration's extra origins stay ignored", () => {
    expect(demoOriginsIn(env as NodeJS.ProcessEnv).size).toBe(0);
  });

  it("preview isolation is unchanged: built, served, and labelled staging", () => {
    expect(buildIsolationIn(env, HOSTS)).toEqual({ allowed: true });
    expect(runtimeIsolationIn(env)).toEqual({ allowed: true });
    expect(environmentLabelIn(env, HOSTS)).toBe("staging");
  });
});

describe("server/env.ts", () => {
  it("hands the approved staging hosts to every Smart Cellar gate", () => {
    const source = fs.readFileSync(path.resolve(import.meta.dirname, "../server/env.ts"), "utf8");
    for (const gate of [
      "smartCellarAccessIn",
      "smartCellarRendererOpenIn",
      "builderAccessIn",
      "placementAccessIn",
      "adviceOpenIn",
    ]) {
      const call = new RegExp(`return ${gate}\\(([^;]*)\\);`).exec(source);
      expect(call, gate).not.toBeNull();
      expect(call?.[1], gate).toContain("APPROVED_STAGING_DATABASE_HOSTS");
    }
  });
});
