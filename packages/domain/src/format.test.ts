import { afterEach, describe, expect, it, vi } from "vitest";
import { formatDay, formatMoney, formatOwnDay } from "./format";

/** Intl puts (narrow) no-break spaces between amount and symbol; compare with plain ones. */
const plain = (text: string) => text.replace(/[\u00a0\u202f]/g, " ");

describe("formatMoney", () => {
  it("writes cents in the viewer's number format, in both languages", () => {
    expect(plain(formatMoney(2450, "EUR", "nl"))).toBe("€ 24,50");
    expect(plain(formatMoney(2450, "EUR", "en"))).toBe("€24.50");
    expect(plain(formatMoney(123456, "EUR", "nl"))).toBe("€ 1.234,56");
    expect(plain(formatMoney(123456, "EUR", "en"))).toBe("€1,234.56");
  });

  it("uses the household's currency", () => {
    expect(plain(formatMoney(2450, "GBP", "en"))).toBe("£24.50");
    expect(plain(formatMoney(2450, "CHF", "nl"))).toBe("CHF 24,50");
  });

  it("falls back to euros without a currency, and to plain digits when the currency can't be written", () => {
    expect(formatMoney(2450, null, "nl")).toBe(formatMoney(2450, "EUR", "nl"));
    expect(formatMoney(2450, "EURO", "nl")).toBe("24.50");
    expect(formatMoney(0, null, "en")).toBe(formatMoney(0, "EUR", "en"));
  });
});

describe("formatDay", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("writes a calendar day in both languages", () => {
    expect(formatDay("2026-10-12", "en")).toBe("Oct 12, 2026");
    expect(formatDay("2026-10-12", "nl")).toBe("12 okt 2026");
  });

  it("never moves a calendar day, whatever the device's time zone", () => {
    for (const zone of ["Pacific/Auckland", "Europe/Amsterdam", "America/Los_Angeles", "UTC"]) {
      vi.stubEnv("TZ", zone);
      expect(formatDay("2026-01-01", "nl"), zone).toBe("1 jan 2026");
      expect(formatDay("2026-12-31", "en"), zone).toBe("Dec 31, 2026");
    }
  });

  it("reads a timestamp's day in UTC", () => {
    expect(formatDay("2026-10-12T23:30:00+02:00", "en")).toBe("Oct 12, 2026");
    expect(formatDay("2026-10-12T01:00:00+02:00", "en")).toBe("Oct 11, 2026");
    expect(formatDay("2026-10-12T10:00:00Z", "nl")).toBe("12 okt 2026");
  });

  it("or in the reader's own time zone, for the day something happened", () => {
    const late = "2026-12-24T23:30:00Z";
    vi.stubEnv("TZ", "Europe/Amsterdam");
    expect(formatOwnDay(late, "nl")).toBe("25 dec 2026");
    vi.stubEnv("TZ", "America/Los_Angeles");
    expect(formatOwnDay(late, "en")).toBe("Dec 24, 2026");
    expect(formatOwnDay("2026-12-24", "en")).toBe("Dec 24, 2026");
  });

  it("refuses a string that is not a date, as before", () => {
    expect(() => formatDay("", "en")).toThrow(RangeError);
    expect(() => formatDay("not a day", "nl")).toThrow(RangeError);
  });
});
