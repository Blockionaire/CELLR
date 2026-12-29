import { latestVintage, MAX_BOTTLES_PER_ADD } from "@cellr/domain";
import { describe, expect, it } from "vitest";
import { checkDetails, clampQuantity, EMPTY_DETAILS, parseDate, parseYear } from "./details";

const TODAY = "2026-12-22";

describe("the vintage", () => {
  it("is a year from 1800 until now, or NV", () => {
    expect(parseYear("2019", false)).toBe(2019);
    expect(parseYear(" 1800 ", false)).toBe(1800);
    expect(parseYear(String(latestVintage()), false)).toBe(latestVintage());
    expect(parseYear("1799", false)).toBeUndefined();
    expect(parseYear(String(latestVintage() + 1), false)).toBeUndefined();
    expect(parseYear("19", false)).toBeUndefined();
    expect(parseYear("", false)).toBeUndefined();
    expect(parseYear("whatever", true)).toBeNull();
  });
});

describe("the purchase date", () => {
  it("is optional, a real day, and not in the future", () => {
    expect(parseDate("", TODAY)).toBeNull();
    expect(parseDate("2026-12-22", TODAY)).toBe("2026-12-22");
    expect(parseDate("2024-02-29", TODAY)).toBe("2024-02-29");
    expect(parseDate("2025-02-29", TODAY)).toBeUndefined();
    expect(parseDate("2026-12-23", TODAY)).toBeUndefined();
    expect(parseDate("22-12-2026", TODAY)).toBeUndefined();
    expect(parseDate("1899-12-31", TODAY)).toBeUndefined();
  });
});

describe("the number of bottles", () => {
  it("stays within what the server takes", () => {
    expect(clampQuantity(0)).toBe(1);
    expect(clampQuantity(MAX_BOTTLES_PER_ADD + 1)).toBe(MAX_BOTTLES_PER_ADD);
    expect(clampQuantity(Number.NaN)).toBe(1);
    expect(clampQuantity(3)).toBe(3);
  });
});

describe("the details to send", () => {
  it("reads the form, blanks as none", () => {
    expect(checkDetails({ ...EMPTY_DETAILS, year: "2019", quantity: 6 }, TODAY)).toEqual({
      ok: true,
      details: { year: 2019, quantity: 6, priceCents: null, purchasedAt: null },
    });
    expect(
      checkDetails({ year: "", nv: true, quantity: 1, price: "12,50", date: "2026-01-02" }, TODAY),
    ).toEqual({
      ok: true,
      details: { year: null, quantity: 1, priceCents: 1250, purchasedAt: "2026-01-02" },
    });
  });

  it("names the first thing that is wrong, in the order of the form", () => {
    expect(checkDetails({ ...EMPTY_DETAILS, year: "20" }, TODAY)).toEqual({
      ok: false,
      problem: "year",
    });
    expect(checkDetails({ ...EMPTY_DETAILS, nv: true, quantity: 0 }, TODAY)).toEqual({
      ok: false,
      problem: "quantity",
    });
    expect(checkDetails({ ...EMPTY_DETAILS, nv: true, price: "lots" }, TODAY)).toEqual({
      ok: false,
      problem: "price",
    });
    expect(checkDetails({ ...EMPTY_DETAILS, nv: true, date: "2027-01-01" }, TODAY)).toEqual({
      ok: false,
      problem: "date",
    });
  });
});
