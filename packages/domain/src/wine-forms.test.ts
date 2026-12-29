import { describe, expect, it } from "vitest";
import {
  BottleExtrasSchema,
  EMPTY_EXTRAS_DRAFT,
  extrasDraftOf,
  extrasInputOf,
  hasExtrasDraft,
  mergeCandidates,
  mergeFactsLost,
  mergeLostFacts,
  type MergeFacts,
  purchaseChanges,
  purchaseDraftOf,
  purchaseForm,
  ratingVintages,
  vintageFilterOf,
} from "./index";

/** The forms of a wine's page that the web and the app share: what they start with, and what they send. */

const paid = (priceCents: number | null, purchasedAt: string | null = null) => ({
  priceCents,
  purchasedAt,
});

describe("what you paid", () => {
  it("starts with what the bottles share, and says when their prices differ", () => {
    expect(purchaseDraftOf([paid(1250, "2026-03-01"), paid(1250, "2026-03-01")])).toEqual({
      draft: { price: "12.50", date: "2026-03-01", shop: "" },
      pricesDiffer: false,
      otherCurrency: null,
    });
    expect(purchaseDraftOf([paid(1250, "2026-03-01"), paid(null, "2026-04-01")])).toEqual({
      draft: { price: "", date: "", shop: "" },
      pricesDiffer: true,
      otherCurrency: null,
    });
    expect(purchaseDraftOf([])).toEqual({
      draft: { price: "", date: "", shop: "" },
      pricesDiffer: false,
      otherCurrency: null,
    });
  });

  it("sends only what changed", () => {
    const bottles = [paid(1250, "2026-03-01")];
    const { draft } = purchaseDraftOf(bottles);
    expect(purchaseChanges(bottles, draft)).toBeNull();
    expect(purchaseChanges(bottles, { ...draft, price: "12,5" })).toBeNull();
    expect(purchaseChanges(bottles, { ...draft, price: "€ 14" })).toEqual({ priceCents: 1400 });
    expect(purchaseChanges(bottles, { ...draft, date: "2026-03-02", shop: "The shop" })).toEqual({
      purchasedAt: "2026-03-02",
      purchasedFrom: "The shop",
    });
  });

  it("clears what was emptied, but keeps prices that differ", () => {
    const same = [paid(1250, "2026-03-01")];
    expect(purchaseChanges(same, { price: " ", date: "", shop: "" })).toEqual({
      priceCents: null,
      purchasedAt: null,
    });
    const differ = [paid(1000), paid(2000)];
    expect(purchaseChanges(differ, { price: "", date: "", shop: "" })).toBeNull();
    expect(purchaseChanges(differ, { price: "15", date: "", shop: "" })).toEqual({
      priceCents: 1500,
    });
  });

  it("never sends an untouched price over the one another member saved while the form was open", () => {
    const bottles = [paid(1250, "2026-03-01")];
    const form = purchaseForm(bottles);
    bottles[0]!.priceCents = 1500; // the page was fetched again: someone else changed it
    expect(form.changes(form.draft)).toBeNull();
    expect(form.changes({ ...form.draft, shop: "The shop" })).toEqual({
      purchasedFrom: "The shop",
    });
    expect(form.changes({ ...form.draft, price: "13" })).toEqual({ priceCents: 1300 });
  });

  it("a SEK price in a household that keeps euros: never offered next to the euro sign, kept when left empty", () => {
    const sek = { ...paid(20000, "2026-03-01"), currency: "SEK" };
    const form = purchaseForm([sek, { ...sek }], "EUR");
    expect(form.draft).toEqual({ price: "", date: "2026-03-01", shop: "" });
    expect(form).toMatchObject({ pricesDiffer: false, otherCurrency: "SEK" });
    // saving with the field empty leaves the SEK price (and its currency) alone
    expect(form.changes(form.draft)).toBeNull();
    expect(form.changes({ ...form.draft, date: "2026-03-02" })).toEqual({
      purchasedAt: "2026-03-02",
    });
    // a price typed in is the household's, as the server saves it
    expect(form.changes({ ...form.draft, price: "20" })).toEqual({ priceCents: 2000 });
  });

  it("one currency: the same form with or without the household's currency", () => {
    const eur = [
      { ...paid(1250, "2026-03-01"), currency: "EUR" },
      { ...paid(1250, "2026-03-01"), currency: null },
    ];
    const withIt = purchaseForm(eur, "EUR");
    const without = purchaseForm(
      eur.map(({ priceCents, purchasedAt }) => ({ priceCents, purchasedAt })),
    );
    expect(withIt.draft).toEqual(without.draft);
    expect(withIt.draft.price).toBe("12.50");
    expect(withIt.pricesDiffer).toBe(without.pricesDiffer);
    expect(withIt.otherCurrency).toBeNull();
    expect(withIt.changes({ ...withIt.draft, price: "" })).toEqual(
      without.changes({ ...without.draft, price: "" }),
    );
  });

  it("says when the price does not read as money", () => {
    expect(purchaseChanges([paid(null)], { price: "cheap", date: "", shop: "" })).toBe("price");
  });
});

describe("about this bottle", () => {
  it("goes from what is known to the form and back without losing anything", () => {
    const known = {
      acquiredHow: "gift",
      giftFrom: "Someone",
      occasionTitle: "New Year",
      occasionOn: "2026-12-31",
    } as const;
    expect(BottleExtrasSchema.parse(extrasInputOf(extrasDraftOf(known)))).toEqual(known);
    expect(extrasDraftOf(undefined)).toBe(EMPTY_EXTRAS_DRAFT);
    expect(BottleExtrasSchema.parse(extrasInputOf(EMPTY_EXTRAS_DRAFT))).toEqual({
      acquiredHow: null,
      giftFrom: null,
      occasionTitle: null,
      occasionOn: null,
    });
  });

  it("knows whether anything was said", () => {
    expect(hasExtrasDraft(EMPTY_EXTRAS_DRAFT)).toBe(false);
    expect(hasExtrasDraft({ ...EMPTY_EXTRAS_DRAFT, giftFrom: "Someone" })).toBe(false);
    expect(hasExtrasDraft({ ...EMPTY_EXTRAS_DRAFT, acquiredHow: "bought" })).toBe(true);
    expect(hasExtrasDraft({ ...EMPTY_EXTRAS_DRAFT, occasionTitle: " x" })).toBe(true);
  });
});

describe("the wines to merge with", () => {
  const wines = Array.from({ length: 40 }, (_, i) => ({
    id: `w-${i}`,
    name: `Cuvée ${i}`,
    producer: i === 7 ? "Château Fictif" : "Domaine Exemple",
  }));

  it("are the others, at most 30, found by name or producer without accents", () => {
    expect(mergeCandidates(wines, "w-0", "")).toHaveLength(30);
    expect(mergeCandidates(wines, "w-0", "").some((w) => w.id === "w-0")).toBe(false);
    expect(mergeCandidates(wines, "w-0", "chateau").map((w) => w.id)).toEqual(["w-7"]);
    expect(mergeCandidates(wines, "w-7", "chateau")).toEqual([]);
  });
});

describe("the vintages of a ratings block", () => {
  const vintage = (year: number | null) => ({
    year,
    external: null,
    cellr: { scores: [], distribution: Array<number>(10).fill(0) },
  });

  it("are all together, then each one, with the page's own even without ratings", () => {
    const data = { vintages: [vintage(2020), vintage(2018), vintage(null)] };
    expect(ratingVintages(data, 2018)).toEqual(["all", 2020, 2018, "nv"]);
    expect(ratingVintages(data, 2019)).toEqual(["all", 2019, 2020, 2018, "nv"]);
    expect(ratingVintages(data, "all")).toEqual(["all", 2020, 2018, "nv"]);
    expect(ratingVintages({ vintages: [] }, vintageFilterOf(null))).toEqual(["all", "nv"]);
  });
});

describe("what a merge takes away of the wine that goes", () => {
  const facts = (over: Partial<MergeFacts> = {}): MergeFacts => ({
    shared: false,
    grapes: [],
    years: [],
    ...over,
  });
  const full = facts({ grapes: [{ id: 1, pct: 80 }], years: [{ year: 2015, abv: 13.5 }] });

  it("nothing, when the household's wine that stays has none of it, or the same", () => {
    expect(mergeFactsLost(full, facts())).toEqual({ shared: false, grapes: false, alcohol: false });
    expect(mergeFactsLost(full, full)).toEqual({ shared: false, grapes: false, alcohol: false });
    expect(mergeLostFacts(mergeFactsLost(full, full))).toBeNull();
  });
  it("its grapes, also when only the shares differ, and its alcohol of the same year", () => {
    const other = facts({ grapes: [{ id: 1, pct: 60 }], years: [{ year: 2015, abv: 14 }] });
    expect(mergeLostFacts(mergeFactsLost(full, other))).toBe("both");
    expect(
      mergeLostFacts(mergeFactsLost(full, facts({ years: [{ year: 2016, abv: 14 }] }))),
    ).toBeNull();
    expect(mergeLostFacts(mergeFactsLost(full, facts({ grapes: [{ id: 2, pct: null }] })))).toBe(
      "grapes",
    );
  });
  it("everything a shared catalogue wine does not have itself", () => {
    expect(mergeFactsLost(full, facts({ shared: true }))).toEqual({
      shared: true,
      grapes: true,
      alcohol: true,
    });
    expect(mergeFactsLost(full, { ...full, shared: true })).toEqual({
      shared: true,
      grapes: false,
      alcohol: false,
    });
    expect(mergeFactsLost(facts(), facts({ shared: true })).grapes).toBe(false);
  });
});
