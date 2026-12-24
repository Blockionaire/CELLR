import { describe, expect, it } from "vitest";
import { addWorth, worthOf, type WorthBottle } from "./worth";

const bottle = (over: Partial<WorthBottle> = {}): WorthBottle => ({
  priceCents: null,
  currency: "EUR",
  formatMl: 750,
  ...over,
});
const lookedUp = (valueCents: number, currency = "EUR") => ({ valueCents, currency });
const own = (valueCents: number) => ({ valueCents, currency: null });

describe("what bottles are worth together", () => {
  it("counts today's value where it is known, not what was paid", () => {
    expect(worthOf([bottle({ priceCents: 2000 }), bottle()], lookedUp(3500), "EUR")).toEqual({
      cents: 7000,
      counted: 2,
      atPrice: 0,
      unknown: 0,
      otherCurrency: 0,
    });
  });

  it("falls back on the price paid, bottle by bottle, and says so", () => {
    expect(worthOf([bottle({ priceCents: 2000 }), bottle()], null, "EUR")).toEqual({
      cents: 2000,
      counted: 1,
      atPrice: 1,
      unknown: 1,
      otherCurrency: 0,
    });
  });

  it("a looked-up value is of a 75 cl bottle: a magnum counts at what it cost, a half without a price not", () => {
    expect(
      worthOf(
        [bottle(), bottle({ formatMl: 1500, priceCents: 9000 }), bottle({ formatMl: 375 })],
        lookedUp(4000),
        "EUR",
      ),
    ).toEqual({ cents: 13000, counted: 2, atPrice: 1, unknown: 1, otherCurrency: 0 });
  });

  it("the household's own value counts for bottles of one size, whichever it is; else for the standard ones", () => {
    const magnum = bottle({ formatMl: 1500 });
    expect(worthOf([magnum, magnum], own(12000), "EUR").cents).toBe(24000);
    expect(worthOf([magnum, bottle()], own(5000), "EUR")).toMatchObject({
      cents: 5000,
      counted: 1,
      unknown: 1,
    });
  });

  it("never adds another currency, and never converts one", () => {
    expect(
      worthOf(
        [bottle({ priceCents: 20000, currency: "SEK" }), bottle({ priceCents: 1500 })],
        null,
        "EUR",
      ),
    ).toEqual({ cents: 1500, counted: 1, atPrice: 1, unknown: 0, otherCurrency: 1 });
    // a value in another currency gives way to a price in the household's
    expect(worthOf([bottle({ priceCents: 1500 })], lookedUp(20000, "SEK"), "EUR")).toMatchObject({
      cents: 1500,
      atPrice: 1,
    });
    expect(worthOf([bottle()], lookedUp(20000, "SEK"), "EUR")).toMatchObject({
      cents: null,
      otherCurrency: 1,
    });
  });

  it("a price without a currency is the household's; a price of zero says nothing about worth", () => {
    expect(worthOf([bottle({ priceCents: 900, currency: null })], null, "SEK").cents).toBe(900);
    expect(worthOf([bottle({ priceCents: 0 })], null, "EUR")).toMatchObject({
      cents: null,
      unknown: 1,
    });
  });

  it("adds vintages up; every bottle is in exactly one of the counts", () => {
    const a = worthOf([bottle({ priceCents: 1000 }), bottle()], null, "EUR");
    const b = worthOf([bottle({ priceCents: 1000, currency: "SEK" })], null, "EUR");
    const sum = addWorth([a, b])!;
    expect(sum).toEqual({ cents: 1000, counted: 1, atPrice: 1, unknown: 1, otherCurrency: 1 });
    expect(sum.counted + sum.unknown + sum.otherCurrency).toBe(3);
    expect(addWorth([b])!.cents).toBeNull();
  });

  it("an answer that says no worth for one of them says none for the whole", () => {
    expect(addWorth([worthOf([bottle({ priceCents: 1000 })], null, "EUR"), undefined])).toBeNull();
  });
});
