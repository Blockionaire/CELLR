import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cellarFigures, type CellarFigures } from "@cellr/domain";
import { createTranslator } from "use-intl/core";
import { describe, expect, it } from "vitest";
import { catalog } from "../../i18n/catalog";
import type { Translate } from "../places/copy";
import {
  bandRows,
  paceWords,
  standOutRows,
  vintageRows,
  volumeWords,
  withoutWords,
  yearRows,
} from "./figures-copy";

/** The real catalogue, failing on any missing or broken message. */
const translator = (locale: "en" | "nl") =>
  createTranslator({
    locale,
    messages: catalog[locale],
    onError: (error) => {
      throw error;
    },
  }) as unknown as Translate;
const en = translator("en");
const nl = translator("nl");
const plain = (text: string) => text.replace(/\u00a0/g, " ");

const wine = { vintageId: "v1", producer: "Domaine A", wineName: "Rouge", year: 2018 };
const figures = cellarFigures({
  bottles: [
    { ...wine, priceCents: 900 },
    { ...wine, priceCents: 15000 },
    { ...wine, vintageId: "v2", year: null, priceCents: 40000, formatMl: 1500 },
    { ...wine, priceCents: null },
  ],
  lives: [],
  values: [{ vintageId: "v1", valueCents: 3000, currency: "EUR" }],
  currency: "EUR",
  now: new Date("2026-12-24T12:00:00Z"),
});

describe("the cellar's other figures in words", () => {
  it("litres, with the bottles of another size counted at their own", () => {
    expect(volumeWords(en, figures.volume, "en")).toEqual({
      value: "3.75",
      note: "1 bottle of another size, counted at its own",
    });
    expect(volumeWords(en, { ml: 750, otherSizes: 0 }, "en").value).toBe("0.75");
    expect(volumeWords(en, { ml: 4500, otherSizes: 2 }, "en").note).toBe(
      "2 bottles of another size, counted at their own",
    );
    expect(volumeWords(nl, { ml: 13500, otherSizes: 0 }, "nl")).toEqual({
      value: "13,5",
      note: undefined,
    });
  });

  it("price bands, with an end below and an open one above", () => {
    const rows = bandRows(en, figures.prices.bands, "EUR", "en");
    expect(rows[0]).toMatchObject({ label: "Under €10", count: 1 });
    expect(rows[1]).toMatchObject({ label: "€10 to €20", count: 0 });
    expect(rows.at(-1)).toMatchObject({ label: "€120 and more", count: 1 });
    expect(plain(bandRows(nl, figures.prices.bands, "EUR", "nl")[1]!.label)).toBe("€ 10 tot € 20");
  });

  it("what is worth most and what cost most, each with what it leaves out", () => {
    const [worth, cost] = standOutRows(en, figures, "EUR", "en");
    expect(worth).toMatchObject({
      title: "Worth most now",
      wine: "Domaine A · Rouge · 2018",
      amount: "€30",
      source: null,
      without: ["Without 1 bottle whose value is not known."],
    });
    expect(cost).toMatchObject({
      title: "Cost most",
      wine: "Domaine A · Rouge · NV · 1.5 l",
      amount: "€400",
      source: "What was paid",
      without: ["1 bottle without a price not included."],
    });
    expect(standOutRows(en, { worthMost: null, costMost: null }, "EUR", "en")).toEqual([]);
    const source = (own: boolean) => standOutRows(en, figures, "EUR", "en", () => own)[0]!.source;
    expect(source(true)).toBe("Your own value");
    expect(source(false)).toBe("Estimate; its source is on the wine's page");
  });

  it("every reason a bottle is left out, a sentence each, in both languages", () => {
    const without = { otherSizes: 2, noPrice: 1, noDate: 3, otherCurrency: 1 };
    expect(withoutWords(en, without)).toEqual([
      "2 bottles of another size not included.",
      "1 bottle without a price not included.",
      "3 bottles without a valid purchase date not included.",
      "1 bottle priced in another currency not included.",
    ]);
    expect(withoutWords(nl, without)).toHaveLength(4);
    expect(withoutWords(en, { noPrice: 0 })).toEqual([]);
  });

  it("spending with this year first, and what came before the years shown at the end", () => {
    const spending: CellarFigures["spending"] = {
      years: [
        { year: 2025, cents: 0, bottles: 0 },
        { year: 2026, cents: 124000, bottles: 40 },
      ],
      earlier: { cents: 5000, bottles: 3 },
      counted: 43,
      noDate: 0,
      noPrice: 0,
      otherCurrency: 0,
    };
    expect(yearRows(en, spending, "EUR", "en").map((r) => `${r.label}: ${r.text}`)).toEqual([
      "2026: €1,240",
      "2025: €0",
      "Before 2025: €50",
    ]);
  });

  it("the pace and how long the cellar lasts, or what it takes to say so", () => {
    const pace = { opened: 24, months: 12, perMonth: 2, lastsYears: 3.26 };
    expect(paceWords(en, pace, "en")).toEqual({
      pace: "About 2 a month: 24 bottles opened in the last 12 months.",
      lasts: "At this pace, by volume, your cellar lasts about 3.3 years.",
    });
    expect(paceWords(nl, pace, "nl").lasts).toBe(
      "In dit tempo, naar inhoud, kun je ongeveer 3,3 jaar vooruit met je kelder.",
    );
    const lasts = (lastsYears: number | null) => paceWords(en, { ...pace, lastsYears }, "en").lasts;
    expect(lasts(0.5)).toContain("about 6 months");
    expect(lasts(1.02)).toContain("about 1 year.");
    expect(lasts(12.4)).toContain("about 12 years");
    expect(lasts(80)).toContain("more than 50 years");
    expect(lasts(null)).toContain("after three opened bottles");
    expect(paceWords(en, { ...pace, opened: 0 }, "en").pace).toBeNull();
  });

  it("the pace is worked out from the months it names, also in a short window", () => {
    const short = { opened: 3, months: 1.4, perMonth: 3 / 1.4, lastsYears: null };
    expect(paceWords(en, short, "en").pace).toBe(
      "About 2.1 a month: 3 bottles opened in the last 1.4 months.",
    );
    expect(paceWords(nl, short, "nl").pace).toBe(
      "Ongeveer 2,1 per maand: 3 flessen geopend in de laatste 1,4 maanden.",
    );
    expect(paceWords(en, { ...short, months: 0.4, perMonth: 3 }, "en").pace).toBe(
      "About 3 a month: 3 bottles opened in the last month.",
    );
  });

  it("what was spent says that removed bottles are not in it", () => {
    expect(en("mobile.mine.insights.figures.spendingNote")).toContain(
      "Bottles you removed are not included.",
    );
    expect(nl("mobile.mine.insights.figures.spendingNote")).toContain(
      "Flessen die je hebt verwijderd, zijn niet meegeteld.",
    );
  });

  it("vintages per year, those without one last", () => {
    expect(vintageRows(en, figures.vintages).map((r) => `${r.label}: ${r.count}`)).toEqual([
      "2018: 3",
      "Non-vintage: 1",
    ]);
    const many = Array.from({ length: 14 }, (_, i) => ({ year: 2005 + i, count: 1 }));
    expect(vintageRows(en, { years: many, none: 0 })[0]!.label).toBe("2005–2009");
  });
});

/** What the screen does with them, read from its source: a screen cannot be rendered in these tests. */
describe("on the Insights screen", () => {
  const read = (name: string) => readFileSync(join(__dirname, name), "utf8");

  it("shows them only when the server sent them, and the decades for an older one", () => {
    const screen = read("insights-screen.tsx");
    expect(screen).toContain("{figures ? <Pace");
    expect(screen).toContain('list("decades", stats.byDecade');
    for (const part of ["<Prices", "<StandOut", "<Spending"]) expect(screen).toContain(part);
  });

  it("says under every figure what it leaves out", () => {
    const parts = read("figures.tsx");
    expect(parts).toContain("<Without lines={withoutWords(t, prices)} />");
    expect(parts).toContain("<Without lines={row.without} />");
    expect(parts).toContain("<Without lines={withoutWords(t, spending)} />");
  });
});
