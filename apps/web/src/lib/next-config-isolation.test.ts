import { PHASE_DEVELOPMENT_SERVER, PHASE_PRODUCTION_BUILD } from "next/constants";
import { afterEach, describe, expect, it, vi } from "vitest";
import nextConfig from "../../next.config";
import { PRODUCTION_DATABASE_HOSTS } from "./smart-cellar-write-target";

// next.config.ts is where preview isolation is enforced before a build or a development server exists; this proves it
// passes its phase on. The rule itself: database-isolation.test.ts. The real `next build` and `next dev`:
// scripts/preview-isolation-check.mjs (CI).
const MARKERS = ["VERCEL", "VERCEL_ENV", "VERCEL_TARGET_ENV", "VERCEL_URL", "VERCEL_DEPLOYMENT_ID"];
const PRODUCTION_URL = `https://${PRODUCTION_DATABASE_HOSTS[0]}`;

function environment(env: Record<string, string>) {
  for (const name of MARKERS) vi.stubEnv(name, undefined);
  vi.stubEnv("NODE_ENV", "production");
  for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
}

describe("next.config.ts (preview isolation, by phase)", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("the development server is refused production's database, even with a file pulled from Production", () => {
    environment({
      VERCEL: "1",
      VERCEL_ENV: "production",
      VERCEL_TARGET_ENV: "production",
      VERCEL_URL: "cellr-abc123.vercel.app",
      NODE_ENV: "development",
      NEXT_PUBLIC_SUPABASE_URL: PRODUCTION_URL,
    });
    expect(() => nextConfig(PHASE_DEVELOPMENT_SERVER)).toThrowError(
      expect.objectContaining({ name: "PreviewIsolationError", reason: "development" }),
    );
  });

  it("a build with production's markers but no deployment is refused", () => {
    environment({
      VERCEL: "1",
      VERCEL_ENV: "production",
      VERCEL_TARGET_ENV: "production",
      NEXT_PUBLIC_SUPABASE_URL: PRODUCTION_URL,
    });
    expect(() => nextConfig(PHASE_PRODUCTION_BUILD)).toThrowError(
      expect.objectContaining({ reason: "unmarked" }),
    );
  });

  it("a preview build with an address no list approves is refused", () => {
    environment({
      VERCEL: "1",
      VERCEL_ENV: "preview",
      VERCEL_URL: "cellr-def456.vercel.app",
      NEXT_PUBLIC_SUPABASE_URL: "https://db.example.com",
    });
    expect(() => nextConfig(PHASE_PRODUCTION_BUILD)).toThrowError(
      expect.objectContaining({ reason: "unapproved" }),
    );
  });

  it("Vercel's production build gets its configuration", () => {
    environment({
      VERCEL: "1",
      VERCEL_ENV: "production",
      VERCEL_URL: "cellr-abc123.vercel.app",
      VERCEL_DEPLOYMENT_ID: "dpl_abc123",
      NEXT_PUBLIC_SUPABASE_URL: PRODUCTION_URL,
    });
    expect(nextConfig(PHASE_PRODUCTION_BUILD)).toMatchObject({ poweredByHeader: false });
  });

  it("the development server on the local stack gets its configuration", () => {
    environment({ NODE_ENV: "development", NEXT_PUBLIC_SUPABASE_URL: "http://localhost:54321" });
    expect(nextConfig(PHASE_DEVELOPMENT_SERVER)).toMatchObject({ poweredByHeader: false });
  });
});
