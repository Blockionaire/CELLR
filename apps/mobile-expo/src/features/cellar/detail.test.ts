import { bottlePrice, type TastingView, type VintageInsightView } from "@cellr/domain";
import { describe, expect, it } from "vitest";
import { mineFor, spotOf, wineFacts, yearsLeftOf } from "./detail";
import { DRINK, bottle, detail } from "./fixtures";

const tasting = (overrides: Partial<TastingView>): TastingView => ({
  id: "t-1",
  vintageId: "v-1",
  bottleId: "o-1",
  userId: "user-a",
  userName: null,
  score: 8,
  descriptors: [],
  note: null,
  tastedAt: "2026-12-02T20:00:00Z",
  mine: true,
  ...overrides,
});

const insight = (overrides: Partial<VintageInsightView>): VintageInsightView =>
  ({
    ready: true,
    insight: null,
    myValueCents: null,
    currency: "EUR",
    valuationsReady: true,
    valuation: null,
    valueHistory: [],
    nextValuationAt: null,
    ...overrides,
  }) as VintageInsightView;

const fridge = { locationId: "u-1", locationLabel: "Wine fridge" };

describe("what the wine's page shows", () => {
  it("one bottle: its place and its own spot", () => {
    const facts = wineFacts(detail({ bottles: [bottle({ ...fridge, row: 2, col: 3 })] }), null);
    expect(facts.count).toBe(1);
    expect(facts.place).toEqual({ label: "Wine fridge", more: 0 });
    expect(facts.placeDetail).toEqual({ kind: "spot", row: 2, col: 3 });
  });

  it("several bottles: the first place, how many others, and how many spots", () => {
    const facts = wineFacts(
      detail({
        bottles: [
          bottle({ id: "b-1", ...fridge, row: 1, col: 1 }),
          bottle({ id: "b-2", ...fridge, row: 1, col: 2 }),
          bottle({ id: "b-3" }),
        ],
      }),
      null,
    );
    expect(facts.place).toEqual({ label: "Wine fridge", more: 1 });
    expect(facts.placeDetail).toEqual({ kind: "spots", count: 2, unplaced: 1 });
    expect(facts.groups.map((g) => [g.label, g.bottles.length])).toEqual([
      ["Wine fridge", 2],
      [null, 1],
    ]);
  });

  it("no bottles left: no place at all", () => {
    expect(wineFacts(detail(), null)).toMatchObject({ count: 0, place: null, placeDetail: null });
  });

  it("shows the drinking window only when it is certain enough, and the years left while it is open", () => {
    const sure = { ...DRINK, phase: "peak" as const, from: 2024, until: 2030, yearsLeft: 4.4 };
    expect(wineFacts(detail({ drink: sure }), null)).toMatchObject({
      window: { from: 2024, until: 2030 },
      yearsLeft: 4,
    });
    expect(wineFacts(detail({ drink: { ...sure, uncertain: true } }), null).window).toBeNull();
    expect(yearsLeftOf({ ...sure, phase: "youthful" as never })).toBeNull();
    expect(yearsLeftOf({ ...sure, yearsLeft: 0.3 })).toBeNull();
  });

  it("its worth only from a stored value, never made up, and against what was paid", () => {
    const paid = detail({ averagePriceCents: 2000 });
    expect(wineFacts(paid, undefined)).toMatchObject({ worthCents: null, delta: null });
    expect(wineFacts(paid, insight({ ready: false, myValueCents: 3000 })).worthCents).toBeNull();
    expect(wineFacts(paid, insight({ myValueCents: 2500 }))).toMatchObject({
      averageCents: 2000,
      worthCents: 2500,
      delta: 0.25,
    });
    expect(wineFacts(detail(), insight({ myValueCents: 2500 })).delta).toBeNull();
    // the tile says it when no page states the bottle size, never of one's own value
    const unsure = {
      lowCents: 2500,
      highCents: 2500,
      currency: "EUR",
      basis: "",
      sources: [{ name: "Shop", url: "https://shop.example/w", sizeUnknown: true as const }],
      valuedAt: "2026-12-01T00:00:00Z",
    };
    expect(wineFacts(paid, insight({ valuation: unsure })).worthSizeUnsure).toBe(true);
    expect(
      wineFacts(paid, insight({ valuation: unsure, myValueCents: 2500 })).worthSizeUnsure,
    ).toBe(false);
  });

  it("a SEK bottle in a household that keeps euros: its own price in SEK, no worth against paid across currencies", () => {
    const sek = bottle({ id: "b-sek", priceCents: 20000, currency: "SEK" });
    const eur = bottle({ id: "b-eur", priceCents: 2000, currency: "EUR" });
    // the server's mean counts the euro price only (money.ts) and names the SEK bottle
    const mixed = detail({
      bottles: [sek, eur],
      averagePriceCents: 2000,
      currency: "EUR",
      uncounted: [{ currency: "SEK", count: 1 }],
    });
    const shown = bottlePrice(sek, mixed.currency, "en")!;
    expect(shown).toContain("SEK");
    expect(shown).not.toContain("€");
    expect(bottlePrice(eur, mixed.currency, "en")).toBe("€20.00");

    const valuedInSek = insight({
      valuation: {
        lowCents: 25000,
        highCents: 35000,
        currency: "SEK",
        basis: "",
        sources: [],
        valuedAt: "2026-12-01T00:00:00Z",
      },
    });
    expect(wineFacts(mixed, valuedInSek)).toMatchObject({
      averageCents: 2000,
      worthCents: 30000,
      worthCurrency: "SEK",
      delta: null,
    });
    // the household's own value is in its currency, so it is set against what was paid
    expect(wineFacts(mixed, insight({ myValueCents: 2500 }))).toMatchObject({
      worthCurrency: "EUR",
      delta: 0.25,
    });
  });

  it("the latest purchase, the scores and the added and opened days", () => {
    const facts = wineFacts(
      detail({
        bottles: [
          bottle({ id: "b-1", purchasedAt: "2025-03-01" }),
          bottle({ id: "b-2", purchasedAt: "2026-01-15" }),
        ],
        opened: [bottle({ id: "o-1", status: "opened", openedAt: "2026-12-02T20:00:00Z" })],
        tastings: [tasting({ score: 8 }), tasting({ id: "t-2", mine: false, score: 6 })],
      }),
      null,
    );
    expect(facts.latestPurchase).toBe("2026-01-15");
    expect(facts.summary).toEqual({ average: 3.5, count: 2 });
    expect(facts.history).toEqual([
      { kind: "opened", day: "2026-12-02", count: 1 },
      { kind: "added", day: "2026-11-01", count: 3 },
    ]);
  });

  it("'How was it?' is for the newest opened bottle you have not rated yet", () => {
    const opened = [
      bottle({ id: "o-2", status: "opened" }),
      bottle({ id: "o-1", status: "opened" }),
    ];
    const rated = detail({ opened, tastings: [tasting({ bottleId: "o-2" })] });
    expect(wineFacts(rated, null).rateTarget?.id).toBe("o-1");
    expect(mineFor(rated, "o-2")?.id).toBe("t-1");
    const allRated = detail({
      opened,
      tastings: [tasting({ bottleId: "o-2" }), tasting({ id: "t-3", bottleId: "o-1" })],
    });
    expect(wineFacts(allRated, null).rateTarget?.id).toBe("o-2");
    expect(wineFacts(detail(), null).rateTarget).toBeNull();
  });

  it("keeps notes about bottles no longer listed as 'earlier'", () => {
    const facts = wineFacts(
      detail({
        opened: [bottle({ id: "o-1", status: "opened" })],
        tastings: [tasting({}), tasting({ id: "t-old", bottleId: "gone" })],
      }),
      null,
    );
    expect(facts.earlier.map((t) => t.id)).toEqual(["t-old"]);
  });

  it("a bottle's spot, or none", () => {
    expect(spotOf(bottle({ ...fridge, row: 1, col: 2 }))).toEqual({
      label: "Wine fridge",
      row: 1,
      col: 2,
    });
    expect(spotOf(bottle({ ...fridge }))).toBeNull();
  });
});
