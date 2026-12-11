import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/features/design/gallery", () => ({ Gallery: () => null }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));

import DesignPage, { generateMetadata } from "./page";

/**
 * /design behind its gate (lib/cellar-gallery-gate.ts, asked through `isDesignGalleryEnabled`), in the environments
 * it can find itself in. Until Redesign 2.0 phase 2a DESIGN_GALLERY=1 alone opened the page anywhere, a production
 * deployment included; it now follows the fail-closed rule of the galleries under it.
 */
const VARIABLES = ["DESIGN_GALLERY", "VERCEL", "VERCEL_ENV", "VERCEL_TARGET_ENV"];
function environment(set: Record<string, string>) {
  for (const name of VARIABLES) vi.stubEnv(name, undefined);
  for (const [name, value] of Object.entries(set)) vi.stubEnv(name, value);
}
/** "rendered", or what Next throws for "not found". */
async function answer(): Promise<string> {
  try {
    await DesignPage();
  } catch (error) {
    return String((error as { digest?: string }).digest);
  }
  return "rendered";
}

describe("/design", () => {
  beforeEach(() => environment({}));
  afterEach(() => vi.unstubAllEnvs());

  it("local development: open", async () => {
    environment({ NODE_ENV: "development" });
    expect(await answer()).toBe("rendered");
  });

  it("a Vercel preview that asked for it: open", async () => {
    environment({
      NODE_ENV: "production",
      VERCEL: "1",
      VERCEL_ENV: "preview",
      DESIGN_GALLERY: "1",
    });
    expect(await answer()).toBe("rendered");
  });

  it("a Vercel preview that did not ask: not found", async () => {
    environment({ NODE_ENV: "production", VERCEL: "1", VERCEL_ENV: "preview" });
    expect(await answer()).toContain("404");
  });

  it("a custom environment is not a preview: not found, even with DESIGN_GALLERY=1", async () => {
    environment({
      NODE_ENV: "production",
      VERCEL: "1",
      VERCEL_ENV: "preview",
      VERCEL_TARGET_ENV: "staging",
      DESIGN_GALLERY: "1",
    });
    expect(await answer()).toContain("404");
  });

  it("a Vercel production deployment: not found, even with DESIGN_GALLERY=1", async () => {
    environment({
      NODE_ENV: "production",
      VERCEL: "1",
      VERCEL_ENV: "production",
      DESIGN_GALLERY: "1",
    });
    expect(await answer()).toContain("404");
  });

  it("a production build that does not say where it runs: not found, even with DESIGN_GALLERY=1", async () => {
    environment({ NODE_ENV: "production", DESIGN_GALLERY: "1" });
    expect(await answer()).toContain("404");
  });

  it("is never for search engines, and closed it does not carry its name", () => {
    environment({ NODE_ENV: "development" });
    expect(generateMetadata()).toEqual({
      title: "Design system",
      robots: { index: false, follow: false },
    });
    environment({ NODE_ENV: "production", VERCEL: "1", VERCEL_ENV: "production" });
    expect(generateMetadata()).toEqual({ robots: { index: false, follow: false } });
    environment({ NODE_ENV: "production", DESIGN_GALLERY: "1" });
    expect(generateMetadata()).toEqual({ robots: { index: false, follow: false } });
  });

  it("the page asks the gate before it reads anything of the request", () => {
    const source = readFileSync(join(__dirname, "page.tsx"), "utf8");
    const gate = source.indexOf("if (!isDesignGalleryEnabled()) notFound();");
    expect(gate).toBeGreaterThan(-1);
    expect(gate).toBeLessThan(source.indexOf("cookies()"));
  });

  it("no gate in the server's environment reads the flag by itself any more", () => {
    const source = readFileSync(join(__dirname, "../../server/env.ts"), "utf8");
    expect(source).not.toContain("process.env.DESIGN_GALLERY");
  });
});
