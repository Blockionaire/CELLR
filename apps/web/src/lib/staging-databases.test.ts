import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import approved from "../../../../scripts/catalog-tools/approved-targets.json" with { type: "json" };
import { PRODUCTION_DATABASE_HOSTS } from "./smart-cellar-write-target";
import { APPROVED_STAGING_DATABASE_HOSTS } from "./staging-databases";

describe("APPROVED_STAGING_DATABASE_HOSTS", () => {
  it("is the catalogue tools' reviewed list of staging projects, as API hosts, and nothing more", () => {
    expect(APPROVED_STAGING_DATABASE_HOSTS).toEqual(
      approved.staging_project_refs.map((ref) => `${ref}.supabase.co`),
    );
  });

  it("never holds production", () => {
    for (const host of PRODUCTION_DATABASE_HOSTS)
      expect(APPROVED_STAGING_DATABASE_HOSTS).not.toContain(host);
  });

  it("cannot be changed while the app runs", () => {
    expect(Object.isFrozen(APPROVED_STAGING_DATABASE_HOSTS)).toBe(true);
  });

  it("is read by the server's environment module only: no page or client component ships the staging project's name", () => {
    const src = path.resolve(import.meta.dirname, "..");
    const walk = (dir: string): string[] =>
      fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const file = path.join(dir, entry.name);
        return entry.isDirectory() ? walk(file) : [file];
      });
    const importers = walk(src)
      .filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file))
      .filter((file) =>
        /from\s+["'][^"']*staging-databases["']/.test(fs.readFileSync(file, "utf8")),
      )
      .map((file) => path.relative(src, file).split(path.sep).join("/"));
    expect(importers).toEqual(["server/env.ts"]);
  });
});
