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
  it("accepts a valid profile and says only how many keys it holds", () => {
    expect(approved(BASE)).toEqual({ ok: true, source: "approved", profile: BASE, keys: 2 });
    expect(approved({ ...BASE, CELLR_SMART_CELLAR: "read", CELLR_BULK_SCAN: "open" }).ok).toBe(
      true,
    );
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
  });

  it("refuses anything that is not a feature switch, without printing its name or value", () => {
    const reason = reasonOf({ ...BASE, SUPABASE_SERVICE_ROLE_KEY: "sb_secret_zz_canary" });
    expect(reason).toContain("1 key(s) that are not feature switches");
    expect(reason).not.toContain("SUPABASE_SERVICE_ROLE_KEY");
    expect(reason).not.toContain("zz_canary");
    expect(reasonOf({ ...BASE, CELLR_SMART_CELLAR_PRODUCTION_DATABASE: "db.example" })).toContain(
      "not feature switches",
    );
    expect(reasonOf({ ...BASE, CELLR_FEATURES: "https://example.invalid" })).toContain("URL");
    expect(reasonOf({ ...BASE, CELLR_SOMMELIER: 3 })).toContain("CELLR_SOMMELIER: not a string");
  });

  it("refuses unknown names, `all` and switches named without what they need", () => {
    const unknown = reasonOf({ ...BASE, CELLR_FEATURES: `${BASE.CELLR_FEATURES},zz_canary` });
    expect(unknown).toContain("CELLR_FEATURES: 1 unknown feature name(s)");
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
    ).toContain("without the switch they need");
    expect(
      reasonOf({ ...BASE, CELLR_FEATURES: `${BASE.CELLR_FEATURES},sommelier_buying` }),
    ).toContain("without the switch they need");
    expect(reasonOf({ ...BASE, CELLR_SOMMELIER: "annotate,quantities,zz_canary" })).toContain(
      "CELLR_SOMMELIER: 1 unknown part name(s)",
    );
    expect(reasonOf({ ...BASE, CELLR_SMART_CELLAR: "wide-open" })).toContain("off, read or write");
    expect(reasonOf({ ...BASE, CELLR_BULK_SCAN: "free" })).toContain("open or premium");
    expect(reasonOf({ ...BASE, CELLR_SCAN_BETA: "purchase_intel" })).toContain("CELLR_SCAN_BETA");
  });

  it("finds drift: 3103 and 3104 switch on nothing the profile does not, and 3104's parts are the profile's", () => {
    expect(
      reasonOf({ ...BASE, CELLR_FEATURES: "sources_panel,catalog_ratings,sommelier_interactive" }),
    ).toContain("drift: the milestone-1 server (3103) switches on 1 feature(s)");
    expect(
      reasonOf({ ...BASE, CELLR_FEATURES: "wine_search,sources_panel,catalog_ratings" }),
    ).toContain("drift: the interactive server (3104) switches on 1 feature(s)");
    expect(reasonOf({ ...BASE, CELLR_SOMMELIER: "annotate" })).toContain("Sommelier parts differ");
    expect(reasonOf({ ...BASE, CELLR_SOMMELIER: "annotate,quantities,check" })).toContain(
      "Sommelier parts differ",
    );
    expect(reasonOf({ CELLR_FEATURES: BASE.CELLR_FEATURES })).toContain("Sommelier parts differ");
    // more features than the two servers is fine: they each test a part of production
    expect(approved({ ...BASE, CELLR_FEATURES: `${BASE.CELLR_FEATURES},purchase_intel` }).ok).toBe(
      true,
    );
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
    expect(modulesOf(SYNTHETIC_PROFILE).features.purchase_intel).toBe(true);
  });
});
