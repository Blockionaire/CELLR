import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import PrototypesIndex from "./page";

/**
 * /design/prototypes behind its gate (lib/cellar-gallery-gate.ts, asked through `isPrototypeGalleryEnabled`), in
 * the environments it can find itself in. The prototypes are unreleased designs: a flag alone must never open
 * them on a production deployment.
 */
const VARIABLES = ["DESIGN_GALLERY", "VERCEL", "VERCEL_ENV", "VERCEL_TARGET_ENV"];
function environment(set: Record<string, string>) {
  for (const name of VARIABLES) vi.stubEnv(name, undefined);
  for (const [name, value] of Object.entries(set)) vi.stubEnv(name, value);
}
/** What Next throws for each answer: a 404, or a redirect to the first screen. */
function answer(): string {
  try {
    PrototypesIndex();
  } catch (error) {
    return String((error as { digest?: string }).digest);
  }
  return "rendered";
}

describe("/design/prototypes", () => {
  beforeEach(() => environment({}));
  afterEach(() => vi.unstubAllEnvs());

  it("local development: open", () => {
    environment({ NODE_ENV: "development" });
    expect(answer()).toContain("/design/prototypes/home");
  });

  it("a Vercel preview that asked for it: open", () => {
    environment({
      NODE_ENV: "production",
      VERCEL: "1",
      VERCEL_ENV: "preview",
      DESIGN_GALLERY: "1",
    });
    expect(answer()).toContain("/design/prototypes/home");
  });

  it("a Vercel preview that did not ask: not found", () => {
    environment({ NODE_ENV: "production", VERCEL: "1", VERCEL_ENV: "preview" });
    expect(answer()).toContain("404");
  });

  it("a Vercel production deployment: not found, even with DESIGN_GALLERY=1", () => {
    environment({
      NODE_ENV: "production",
      VERCEL: "1",
      VERCEL_ENV: "production",
      DESIGN_GALLERY: "1",
    });
    expect(answer()).toContain("404");
  });

  it("a production build that does not say where it runs: not found, even with DESIGN_GALLERY=1", () => {
    environment({ NODE_ENV: "production", DESIGN_GALLERY: "1" });
    expect(answer()).toContain("404");
  });

  it("every route file under it asks the same gate, and none the wider one of /design", () => {
    for (const file of ["layout.tsx", "page.tsx", "[screen]/page.tsx"]) {
      const source = readFileSync(join(__dirname, file), "utf8");
      expect(source, file).toContain("if (!isPrototypeGalleryEnabled()) notFound();");
      expect(source, file).not.toContain("isDesignGalleryEnabled");
    }
  });
});
