import { describe, expect, it } from "vitest";
import {
  modulesOf,
  PROFILE_DOC,
  resolveProfile,
  SYNTHETIC_PROFILE,
  type Profile,
} from "../../e2e/profiles/production-profile";
import { INTERACTIVE_ENV, MILESTONE1_ENV } from "../../e2e/profiles/servers";

// Synthetic profiles only. A profile that passes contains everything 3103 and 3104 switch on.
const BASE: Profile = {
  CELLR_FEATURES: "wine_search,sources_panel,catalog_ratings,sommelier_interactive",
  CELLR_SOMMELIER: "annotate,quantities",
};
const approved = (value: unknown) =>
  resolveProfile({
    E2E_PRODUCTION_PROFILE: typeof value === "string" ? value : JSON.stringify(value),
  });
const reasonOf = (value: unknown) => {
  const result = approved(value);
  expect(result.ok).toBe(false);
  return result.ok ? "" : result.reason;
};

describe("the production-equivalent profile", () => {
  it("accepts a valid profile", () => {
    expect(approved(BASE)).toEqual({ ok: true, source: "approved", profile: BASE });
    expect(
      approved({
        ...BASE,
        CELLR_SMART_CELLAR: "read",
        CELLR_SMART_CELLAR_3D: "1",
        CELLR_SMART_CELLAR_ADVICE: "",
        CELLR_BULK_SCAN: "open",
      }).ok,
    ).toBe(true);
  });

  it("is missing when the secret is unset or empty, and invalid when it is not JSON", () => {
    for (const env of [{}, { E2E_PRODUCTION_PROFILE: "" }, { E2E_PRODUCTION_PROFILE: "  " }]) {
      const result = resolveProfile(env);
      expect(result).toMatchObject({ ok: false, missing: true });
      expect(!result.ok && result.reason).toContain(PROFILE_DOC);
    }
    expect(approved("CELLR_FEATURES=wine_search")).toMatchObject({ ok: false, missing: false });
    expect(reasonOf("[1,2]")).toContain("not a JSON object");
    expect(reasonOf("{}")).toContain("empty");
    expect(reasonOf(JSON.stringify(BASE, null, 2))).toContain("more than one line");
    // a key written twice: JSON.parse would silently keep the last one
    const twice = `{"CELLR_FEATURES":"wine_search","CELLR_FEATURES":"${BASE.CELLR_FEATURES}","CELLR_SOMMELIER":"${BASE.CELLR_SOMMELIER}"}`;
    expect(reasonOf(twice)).toContain("a key written twice");
  });

  it("refuses anything that is not a feature switch, without printing its name or value", () => {
    const reason = reasonOf({ ...BASE, SUPABASE_SERVICE_ROLE_KEY: "sb_secret_zz_canary" });
    expect(reason).toContain("a key that is not a feature switch");
    expect(reason).not.toMatch(/\d key/);
    expect(reason).not.toContain("SUPABASE_SERVICE_ROLE_KEY");
    expect(reason).not.toContain("zz_canary");
    expect(reasonOf({ ...BASE, CELLR_SMART_CELLAR_PRODUCTION_DATABASE: "db.example" })).toContain(
      "not a feature switch",
    );
    expect(reasonOf({ ...BASE, CELLR_FEATURES: "https://example.invalid" })).toContain("URL");
    expect(reasonOf({ ...BASE, CELLR_SOMMELIER: 3 })).toContain("CELLR_SOMMELIER: not a string");
  });

  it("refuses unknown names, `all` and switches named without what they need", () => {
    const unknown = reasonOf({ ...BASE, CELLR_FEATURES: `${BASE.CELLR_FEATURES},zz_canary` });
    expect(unknown).toContain("CELLR_FEATURES: an unknown feature name");
    expect(unknown).not.toContain("zz_canary");
    expect(reasonOf({ ...BASE, CELLR_FEATURES: `all,${BASE.CELLR_FEATURES}` })).toContain(
      "`all` is not allowed",
    );
    // community_reviews needs catalog_ratings; sommelier_buying needs sommelier_engine
    expect(
      reasonOf({
        ...BASE,
        CELLR_FEATURES: "wine_search,sources_panel,sommelier_interactive,community_reviews",
      }),
    ).toContain("without the switch it needs");
    expect(
      reasonOf({ ...BASE, CELLR_FEATURES: `${BASE.CELLR_FEATURES},sommelier_buying` }),
    ).toContain("without the switch it needs");
    expect(reasonOf({ ...BASE, CELLR_SOMMELIER: "annotate,quantities,zz_canary" })).toContain(
      "CELLR_SOMMELIER: an unknown part name",
    );
    expect(reasonOf({ ...BASE, CELLR_SOMMELIER: "annotate,".repeat(30) })).toContain(
      "CELLR_SOMMELIER: longer than 200",
    );
    expect(reasonOf({ ...BASE, CELLR_SMART_CELLAR: "wide-open" })).toContain("off, read, write");
    expect(reasonOf({ ...BASE, CELLR_SMART_CELLAR: "WRITE" })).toContain("off, read, write");
    // each gate by its own allowlist: exactly what the code reads as on ("1") or off
    expect(reasonOf({ ...BASE, CELLR_SMART_CELLAR_3D: "true" })).toContain(
      "CELLR_SMART_CELLAR_3D: not one of 0, 1",
    );
    expect(reasonOf({ ...BASE, CELLR_BULK_SCAN: "free" })).toContain("open, premium");
    expect(reasonOf({ ...BASE, CELLR_SCAN_BETA: "purchase_intel" })).toContain("CELLR_SCAN_BETA");
  });

  it("finds drift: 3103 and 3104 switch on no feature and no Sommelier part the profile does not", () => {
    expect(
      reasonOf({ ...BASE, CELLR_FEATURES: "sources_panel,catalog_ratings,sommelier_interactive" }),
    ).toContain("drift: the milestone-1 server (3103) switches on a feature");
    expect(
      reasonOf({ ...BASE, CELLR_FEATURES: "wine_search,sources_panel,catalog_ratings" }),
    ).toContain("drift: the interactive server (3104) switches on a feature");
    expect(reasonOf({ ...BASE, CELLR_SOMMELIER: "annotate" })).toContain(
      "drift: the interactive server (3104) switches on a Sommelier part",
    );
    expect(reasonOf({ CELLR_FEATURES: BASE.CELLR_FEATURES })).toContain("a Sommelier part");
    // one-way: more than the two servers is fine (each tests a part of production), so production's future values
    // never have to be written into the public servers.ts
    expect(approved({ ...BASE, CELLR_FEATURES: `${BASE.CELLR_FEATURES},purchase_intel` }).ok).toBe(
      true,
    );
    expect(approved({ ...BASE, CELLR_SOMMELIER: "annotate,quantities,check" }).ok).toBe(true);
  });

  it("the servers' own switches are what the drift check compares with", () => {
    const m1 = modulesOf(MILESTONE1_ENV).features;
    const ia = modulesOf(INTERACTIVE_ENV);
    expect(m1.wine_search && m1.sources_panel && m1.catalog_ratings).toBe(true);
    expect(ia.features.sommelier_interactive).toBe(true);
    expect([...ia.parts].sort()).toEqual(["annotate", "quantities"]);
  });

  it("the synthetic profile is valid, chosen only by name, and switches on a module production keeps off", () => {
    expect(resolveProfile({ E2E_PROFILE_SOURCE: "synthetic" })).toMatchObject({
      ok: true,
      source: "synthetic",
    });
    // the secret is ignored when the synthetic profile is asked for
    expect(
      resolveProfile({ E2E_PROFILE_SOURCE: "synthetic", E2E_PRODUCTION_PROFILE: "{" }),
    ).toMatchObject({ ok: true, source: "synthetic" });
    expect(resolveProfile({ E2E_PROFILE_SOURCE: "approved" })).toMatchObject({ missing: true });
    expect(resolveProfile({ E2E_PROFILE_SOURCE: "fallback" })).toMatchObject({
      ok: false,
      missing: false,
    });
    const synthetic = modulesOf(SYNTHETIC_PROFILE);
    expect(synthetic.features.purchase_intel && synthetic.features.scan_resolver).toBe(true);
    expect(synthetic.parts.has("check") && synthetic.parts.has("menu")).toBe(true);
  });
});
