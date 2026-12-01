import { describe, expect, it } from "vitest";
import { DIGEST_MAX } from "@cellr/domain";
import { ALL_ENTRIES, realisticCellar, VINTAGE_KEYS } from "./realistic-cellar";
import { CASE_CLASSES, CORPUS, DISH_QUESTIONS, type CaseClass } from "./realistic-corpus";
import { formatReport, runRealisticCheck } from "./realistic-check";

describe("the realistic cellar", () => {
  const cellar = realisticCellar();

  it("is the same every time", () => {
    const again = realisticCellar();
    expect(again.items.map((i) => [i.vintageId, i.count, i.rating, i.reserved])).toEqual(
      cellar.items.map((i) => [i.vintageId, i.count, i.rating, i.reserved]),
    );
    expect([...again.profiles.keys()]).toEqual([...cellar.profiles.keys()]);
  });

  it("is large enough for the shortlist, and every vintage key is one wine", () => {
    expect(cellar.items.length).toBeGreaterThanOrEqual(150);
    expect(cellar.items.length).toBeLessThanOrEqual(300);
    expect(cellar.items.length).toBeGreaterThan(DIGEST_MAX);
    expect(new Set(VINTAGE_KEYS).size).toBe(VINTAGE_KEYS.length);
    expect(cellar.byKey.size).toBe(VINTAGE_KEYS.length);
  });

  it("looks like a real cellar: real producers, several vintages, NV, reserved, shared and short names", () => {
    const producers = new Set(ALL_ENTRIES.map((e) => e.producer));
    expect(producers.has("Domaine Exemple")).toBe(false);
    expect(producers.size).toBeGreaterThanOrEqual(80);
    const multi = ALL_ENTRIES.filter((e) => e.vintages.trim().split(/\s+/).length >= 2);
    expect(multi.length).toBeGreaterThanOrEqual(30);
    expect(cellar.items.filter((i) => i.year === null).length).toBeGreaterThanOrEqual(5);
    expect(cellar.items.filter((i) => i.reserved).length).toBeGreaterThanOrEqual(5);
    expect(cellar.items.filter((i) => i.rating).length).toBeGreaterThanOrEqual(20);
    expect(cellar.profiles.size).toBeGreaterThanOrEqual(20);
    const chateaux = [...producers].filter((p) => p.startsWith("Château "));
    const domaines = [...producers].filter((p) => p.startsWith("Domaine "));
    expect(chateaux.length).toBeGreaterThanOrEqual(10);
    expect(domaines.length).toBeGreaterThanOrEqual(10);
    expect(ALL_ENTRIES.filter((e) => e.name.length <= 6).map((e) => e.name)).toEqual(
      expect.arrayContaining(["Y", "Silex", "Único", "Pingus", "Gentil", "Rouge"]),
    );
    const places = new Set(cellar.items.flatMap((i) => i.places));
    expect(places).toContain("Wijnklimaatkast");
    expect(places).toContain("Wine fridge");
  });
});

describe("the labelled sentences", () => {
  it("are at least 80, in English and Dutch, every class in both", () => {
    expect(CORPUS.length).toBeGreaterThanOrEqual(80);
    expect(new Set(CORPUS.map((c) => c.id)).size).toBe(CORPUS.length);
    for (const cls of Object.keys(CASE_CLASSES) as CaseClass[]) {
      const of = CORPUS.filter((c) => c.cls === cls);
      expect(
        of.some((c) => c.lang === "en"),
        cls,
      ).toBe(true);
      expect(
        of.some((c) => c.lang === "nl"),
        cls,
      ).toBe(true);
    }
  });

  it("name only wines of the cellar on their cards", () => {
    const keys = new Set(VINTAGE_KEYS);
    for (const c of CORPUS)
      for (const k of c.cards ?? []) expect(keys.has(k), `${c.id}: ${k}`).toBe(true);
    const entries = new Set(ALL_ENTRIES.map((e) => e.key));
    for (const q of DISH_QUESTIONS)
      for (const k of q.picks) expect(entries.has(k), `${q.id}: ${k}`).toBe(true);
  });
});

describe("the measurement", () => {
  const report = runRealisticCheck();

  it("checks every sentence and asks every dish question", () => {
    expect(report.cases).toHaveLength(CORPUS.length);
    expect(report.shortlist).toHaveLength(DISH_QUESTIONS.length);
    for (const s of report.shortlist) {
      expect(s.listed).toBe(DIGEST_MAX);
      expect(s.picks).toBeGreaterThan(0);
    }
    expect(formatReport(report)).toContain("| keep-right-vintage |");
  });

  /**
   * The measured outcome per class, [kept, removed], as in docs/sprints/sommelier-3-mega/results/realistic-check.md.
   * Not a target: a change to the check or to the serving reconciliation that moves a number must update the note
   * with the new report (`pnpm --filter @cellr/sommelier-eval run realistic:check`), so the record stays true.
   */
  it("matches the recorded results", () => {
    expect(Object.fromEntries(report.classes.map((c) => [c.cls, [c.kept, c.removed]]))).toEqual({
      "keep-right-wine": [15, 0],
      "keep-right-vintage": [15, 0],
      "keep-right-count": [12, 0],
      "keep-window-year": [5, 0],
      "keep-not-presented-as-owned": [6, 0],
      "catch-wrong-vintage": [1, 13],
      "catch-not-owned-shared-words": [3, 13],
      "catch-wrong-count": [1, 11],
      "catch-price": [0, 6],
      "catch-shop": [0, 6],
      "serving-matches-card": [7, 0],
      "serving-contradicts-card": [2, 5],
      "aiq2-rating": [3, 0],
      "aiq2-maturity": [3, 0],
      "aiq2-reserved": [3, 0],
      "aiq2-grape-region": [3, 0],
    });
    expect(report.shortlist.map((s) => [s.id, s.picks, s.onList])).toEqual([
      ["d01", 43, 8],
      ["d02", 21, 7],
      ["d03", 21, 7],
      ["d04", 20, 9],
      ["d05", 12, 11],
      ["d06", 6, 6],
      ["d07", 51, 22],
      ["d08", 9, 6],
      ["d09", 31, 16],
      ["d10", 10, 8],
      ["d11", 13, 8],
      ["d12", 10, 5],
    ]);
  });
});
