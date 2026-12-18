import { describe, expect, it } from "vitest";
import approved from "../../../../scripts/catalog-tools/approved-targets.json" with { type: "json" };
import { PRODUCTION_DATABASE_HOSTS } from "@/lib/smart-cellar-write-target";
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
});
