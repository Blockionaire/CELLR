import { describe, expect, it } from "vitest";
import { addWorth, worthEach, worthOf } from "./worth";

const bottle = (formatMl?: number) => (formatMl === undefined ? {} : { formatMl });
const MAGNUM = bottle(1500);
const HALF = bottle(375);
const lookedUp = (valueCents: number, currency = "EUR") => ({ valueCents, currency });
const own = (valueCents: number) => ({ valueCents, currency: null });
const none = { cents: null, counted: 0, unknown: 0, otherCurrency: 0 };

describe("what bottles are worth together", () => {
  it("a looked-up value is one 75 cl bottle's: a magnum or a half bottle has none", () => {
    expect(worthOf([bottle(), bottle(750), MAGNUM, HALF], lookedUp(3500), "EUR")).toEqual({
      cents: 7000,
      counted: 2,
      unknown: 2,
      otherCurrency: 0,
    });
    expect(worthOf([MAGNUM], lookedUp(3500), "EUR")).toEqual({ ...none, unknown: 1 });
  });

  it("the household's own value is of the bottles they have, whatever size those are", () => {
    expect(worthOf([MAGNUM, MAGNUM], own(12000), "EUR")).toMatchObject({
      cents: 24000,
      counted: 2,
    });
    // of several sizes it can only be meant for the standard one
    expect(worthEach([MAGNUM, bottle()], own(5000), "EUR")).toEqual(["unknown", 5000]);
    expect(worthOf([MAGNUM, HALF], own(5000), "EUR")).toEqual({
      ...{ ...none, unknown: 2 },
      own: true,
    });
  });

  it("says when the value is the household's own, and says nothing of it otherwise, nor of a sum", () => {
    expect(worthOf([bottle()], own(5000), "EUR")).toEqual({
      ...{ ...none, cents: 5000, counted: 1 },
      own: true,
    });
    for (const other of [lookedUp(5000), null])
      expect(worthOf([bottle()], other, "EUR")).not.toHaveProperty("own");
    expect(addWorth([worthOf([bottle()], own(1000), "EUR")])).not.toHaveProperty("own");
  });

  it("a value in another currency is never added, and said apart from one that is not known", () => {
    expect(worthOf([bottle(), MAGNUM], lookedUp(20000, "SEK"), "EUR")).toEqual({
      ...none,
      unknown: 1,
      otherCurrency: 1,
    });
  });

  it("nothing is known without a value: a price paid does not stand in for one", () => {
    const paid = { formatMl: 750, priceCents: 9000 };
    expect(worthOf([paid], null, "EUR")).toEqual({ ...none, unknown: 1 });
  });
});

describe("several wines together", () => {
  it("adds up what is known and what is left out", () => {
    expect(
      addWorth([
        worthOf([bottle(), MAGNUM], lookedUp(1000), "EUR"),
        worthOf([bottle()], lookedUp(1000, "SEK"), "EUR"),
      ]),
    ).toEqual({ cents: 1000, counted: 1, unknown: 1, otherCurrency: 1 });
    expect(addWorth([])).toEqual(none);
  });

  it("an answer that says no worth for one of them says none for the whole", () => {
    expect(addWorth([worthOf([bottle()], own(1000), "EUR"), undefined])).toBeNull();
  });
});
