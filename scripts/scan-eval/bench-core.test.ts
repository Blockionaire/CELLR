import { describe, expect, it } from "vitest";
import type { CatalogSearchHit, WineSummary } from "@cellr/domain";
import {
  costOf,
  decide,
  judgeIdentity,
  judgeVintage,
  lookupRecords,
  stats,
  summarize,
  type BenchCatalog,
  type PhotoRun,
} from "./bench-core";

// Fictitious wines only: the pipeline is under test, not a brand.
const NOW = new Date("2026-12-04T00:00:00Z");
const canonical: WineSummary = {
  id: "c1",
  producer: "Domaine Fictif",
  name: "Cuvée Exemple",
  type: "red",
  countryCode: "FR",
  region: null,
  catalog: true,
  aliases: [],
};
const record = (producer: string, name: string, scope = "public"): CatalogSearchHit => ({
  kind: "record",
  wineId: null,
  recordId: `r-${name}`,
  producer,
  name,
  matchedAlias: null,
  type: "red",
  countryCode: "ES",
  region: null,
  source: "provider",
  verified: false,
  match: "exact",
  bottles: 0,
  provider: {
    id: "fixture",
    name: "Fixture",
    license: "CC BY 4.0",
    licenseUrl: null,
    attribution: null,
    scope: scope as "public",
    modified: false,
  },
  vintages: [],
});
const catalog: BenchCatalog = {
  wines: [canonical],
  records: [
    record("Bodegas Ficticias", "Viña Lejana"),
    record("Bodegas Ocultas", "Tinto", "pilot"),
  ],
};

describe("the benchmark's routes", () => {
  it("a CELLR wine named exactly: the text route in both pipelines", () => {
    const text = "DOMAINE FICTIF\nCuvée Exemple\n2018";
    for (const p of ["baseline", "new"] as const)
      expect(decide(text, catalog, p, NOW)).toMatchObject({
        route: "text",
        proposal: { id: "c1", year: 2018 },
      });
  });

  it("a source's record: the model in the baseline, the record route in the new pipeline", () => {
    const text = "BODEGAS FICTICIAS\nViña Lejana\n2020";
    expect(decide(text, catalog, "baseline", NOW).route).toBe("vision");
    expect(decide(text, catalog, "new", NOW)).toMatchObject({
      route: "record",
      proposal: { id: "r-Viña Lejana", year: 2020 },
    });
  });

  it("no text, or a source that is not public: the model", () => {
    expect(decide(null, catalog, "new", NOW).route).toBe("vision");
    expect(decide("BODEGAS OCULTAS\nTinto", catalog, "new", NOW).route).toBe("vision");
    expect(lookupRecords(catalog, ["bodegas ocultas", "tinto"])).toEqual([]);
  });
});

describe("scoring", () => {
  const p = { producer: "Bodegas Ficticias", name: "Viña Lejana", year: 2019, id: "x" };
  it("identity is strict: a near twin is wrong, not 'close enough'", () => {
    expect(judgeIdentity(p, { producer: "Bodegas Ficticias", wine: "Vina Lejana" })).toBe("right");
    expect(judgeIdentity(p, { producer: "Bodegas Ficticias", wine: "Viña Lejana Reserva" })).toBe(
      "wrong",
    );
    expect(judgeIdentity(p, { producer: "Bodegas Ficticias" })).toBe("unknown");
  });
  it("a vintage proposed must be the bottle's; none proposed for a dated bottle is 'unread', not wrong", () => {
    expect(judgeVintage(p, { vintage: 2019 })).toBe("right");
    expect(judgeVintage(p, { vintage: 2018 })).toBe("wrong");
    expect(judgeVintage({ ...p, year: null }, { vintage: 2018 })).toBe("unread");
    expect(judgeVintage({ ...p, year: null }, { vintage: null })).toBe("right");
    expect(judgeVintage(p, {})).toBe("unknown");
  });
  it("percentiles as percentile_cont", () => {
    expect(stats([1, 2, 3, 4])).toEqual({ n: 4, mean: 2.5, p50: 2.5, p90: 3.7, p95: 3.9 });
    expect(stats([])).toEqual({ n: 0, mean: null, p50: null, p90: null, p95: null });
  });
  it("cost: only the routes that reach the model, per scan and per 1 000 scans", () => {
    expect(costOf(["text", "record", "vision", "vision"], 1000)).toEqual({
      visionCalls: 2,
      perScanUsdMicro: 500,
      per1000ScansUsd: 0.5,
    });
  });
  it("summarize counts routes, ratios and wrong identifications", () => {
    const run = (
      route: "text" | "record" | "vision",
      identity: PhotoRun["identity"],
    ): PhotoRun => ({
      file: route,
      pipeline: "new",
      decision: {
        route,
        proposal: route === "vision" ? null : { ...p },
        reason: null,
      },
      identity,
      vintage: route === "vision" ? null : "right",
      ms: { prepare: 10, ocr: 200, lookup: 1, decide: 1 },
      coldOcr: false,
    });
    const s = summarize([run("text", "right"), run("record", "wrong"), run("vision", null)], 1000);
    expect(s.routes).toEqual({ text: 1, record: 1, vision: 1 });
    expect(s.identity).toEqual({ right: 1, wrong: 1, unknown: 0 });
    expect(s.aiFallbackRatio).toBeCloseTo(1 / 3);
    expect(s.ms.localNoModel.p50).toBe(212);
  });
});
