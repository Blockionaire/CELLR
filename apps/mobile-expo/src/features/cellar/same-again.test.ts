import type { BottleView } from "@cellr/domain";
import { describe, expect, it } from "vitest";
import { sameAgain, sameAgainSaid } from "./same-again";

const bottle = (over: Partial<BottleView>): BottleView => ({
  id: "b",
  status: "in_cellar" as BottleView["status"],
  locationId: "fridge",
  locationLabel: "Fridge",
  row: 1,
  col: 1,
  priceCents: 2400,
  currency: "EUR",
  purchasedAt: "2026-11-02",
  addedAt: "2026-11-02T10:00:00Z",
  openedAt: null,
  formatMl: 750,
  ...over,
});

const TODAY = "2026-12-25";

describe("one more bottle, the same again", () => {
  it("goes in the place of the bottle added last", () => {
    const again = sameAgain(
      [
        bottle({
          id: "a",
          locationId: "rack",
          locationLabel: "Rack",
          addedAt: "2026-12-01T09:00:00Z",
        }),
        bottle({ id: "b", addedAt: "2026-11-02T10:00:00Z" }),
      ],
      "EUR",
      TODAY,
    );
    expect(again).toMatchObject({ locationId: "rack", place: "Rack" });
  });

  it("stays unplaced when the bottle added last was", () => {
    const again = sameAgain([bottle({ locationId: null, locationLabel: null })], "EUR", TODAY);
    expect(again).toMatchObject({ locationId: null, place: null });
  });

  it("carries the price over only when every bottle shares it, in the household's currency", () => {
    expect(sameAgain([bottle({}), bottle({ id: "c" })], "EUR", TODAY)?.priceCents).toBe(2400);
    // bought at different prices: which one would it be? none
    expect(
      sameAgain([bottle({}), bottle({ id: "c", priceCents: 2900 })], "EUR", TODAY)?.priceCents,
    ).toBeNull();
    // a price in another currency never stands as the household's
    expect(sameAgain([bottle({ currency: "GBP" })], "EUR", TODAY)?.priceCents).toBeNull();
    // one bottle with a price and one without: not shared
    expect(
      sameAgain([bottle({}), bottle({ id: "c", priceCents: null })], "EUR", TODAY)?.priceCents,
    ).toBeNull();
    // the household's currency unknown: no price
    expect(sameAgain([bottle({})], null, TODAY)?.priceCents).toBeNull();
  });

  it("carries the purchase day over only when the bottle added last was bought today", () => {
    expect(sameAgain([bottle({})], "EUR", TODAY)?.purchasedAt).toBeNull();
    expect(
      sameAgain([bottle({ purchasedAt: TODAY, addedAt: `${TODAY}T08:00:00Z` })], "EUR", TODAY)
        ?.purchasedAt,
    ).toBe(TODAY);
    // the last one added counts, not any bottle bought today
    expect(
      sameAgain(
        [
          bottle({ id: "a", purchasedAt: TODAY, addedAt: "2026-12-01T00:00:00Z" }),
          bottle({ id: "b", addedAt: "2026-12-20T00:00:00Z" }),
        ],
        "EUR",
        TODAY,
      )?.purchasedAt,
    ).toBeNull();
  });

  it("is nothing without a bottle to go by", () => {
    expect(sameAgain([], "EUR", TODAY)).toBeNull();
  });

  it("is the same size as the bottle added last, and nothing when its size is not known", () => {
    expect(sameAgain([bottle({ formatMl: 1500 })], "EUR", TODAY)?.formatMl).toBe(1500);
    expect(
      sameAgain(
        [
          bottle({ id: "a", formatMl: 1500, addedAt: "2026-12-01T00:00:00Z" }),
          bottle({ id: "b", formatMl: 375, addedAt: "2026-12-20T00:00:00Z" }),
        ],
        "EUR",
        TODAY,
      )?.formatMl,
    ).toBe(375);
    // an older server that does not say the size: no plus, rather than an ordinary bottle for a magnum
    const { formatMl, ...sizeless } = bottle({});
    expect(formatMl).toBe(750);
    expect(sameAgain([sizeless], "EUR", TODAY)).toBeNull();
  });
});

describe("what is said once it is added", () => {
  const again = sameAgain(
    [bottle({ purchasedAt: TODAY, addedAt: `${TODAY}T08:00:00Z` })],
    "EUR",
    TODAY,
  )!;

  it("says where it went, and the price and day it got", () => {
    expect(sameAgainSaid(again, { placed: 1, unplaced: 0, placeLabel: "Fridge" })).toEqual({
      where: "place",
      place: "Fridge",
      sizeCl: null,
      price: true,
      today: true,
    });
  });

  it("says the size when it is not an ordinary bottle", () => {
    const magnum = sameAgain([bottle({ formatMl: 1500 })], "EUR", TODAY)!;
    expect(sameAgainSaid(magnum, { placed: 1, unplaced: 0, placeLabel: "Fridge" }).sizeCl).toBe(
      150,
    );
  });

  it("says when its place was full, so it waits for a spot", () => {
    expect(sameAgainSaid(again, { placed: 0, unplaced: 1, placeLabel: null })).toMatchObject({
      where: "full",
      place: "Fridge",
    });
  });

  it("says it has no place when the one before it had none, nor a price or day it did not get", () => {
    const plain = sameAgain(
      [bottle({ locationId: null, locationLabel: null, priceCents: null })],
      "EUR",
      TODAY,
    )!;
    expect(sameAgainSaid(plain, { placed: 0, unplaced: 1, placeLabel: null })).toEqual({
      where: "none",
      place: null,
      sizeCl: null,
      price: false,
      today: false,
    });
  });

  it("after a full place, the next one has no place either, and says so", () => {
    // the one added into a full place came back unplaced: it is now the bottle added last
    const next = sameAgain(
      [
        bottle({ id: "a", addedAt: "2026-12-01T00:00:00Z" }),
        bottle({ id: "b", locationId: null, locationLabel: null, addedAt: `${TODAY}T08:00:00Z` }),
      ],
      "EUR",
      TODAY,
    )!;
    expect(next.locationId).toBeNull();
    expect(sameAgainSaid(next, { placed: 0, unplaced: 1, placeLabel: null }).where).toBe("none");
  });
});
