import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { buildStats, type StatsBottle, type ValueMonth } from "@cellr/domain";
import { InsightsScreen } from "./insights-screen";

/** The Insights page as the server draws it, with the real English and Dutch texts. */
const lang = vi.hoisted(() => ({ locale: "en" as "en" | "nl" }));

vi.mock("next-intl/server", async () => {
  const { createTranslator } = await import("next-intl");
  const messages = {
    en: (await import("../../../messages/en.json")).default,
    nl: (await import("../../../messages/nl.json")).default,
  };
  return {
    getLocale: async () => lang.locale,
    getTranslations: async (namespace: string) =>
      createTranslator({
        locale: lang.locale,
        messages: messages[lang.locale],
        namespace,
      } as never),
  };
});

const bottle = (n: number): StatsBottle => ({
  vintageId: `vintage-${n}`,
  wineId: `wine-${n}`,
  producer: "Producer",
  wineName: `Wine ${n}`,
  type: "red",
  year: 2018,
  region: null,
  appellation: null,
  countryCode: "FR",
  priceCents: null,
});

async function draw(bottles: number, locale: "en" | "nl"): Promise<string> {
  lang.locale = locale;
  const stats = buildStats({
    bottles: Array.from({ length: bottles }, (_, i) => bottle(i)),
    opened: [],
    scores: [],
    values: [],
    currency: "EUR",
    now: new Date("2026-12-23T12:00:00Z"),
  });
  return renderToStaticMarkup(await InsightsScreen({ stats }));
}

describe("Insights: the word under a count", () => {
  it("is singular for one bottle, under the stage tile and in the ring of kinds", async () => {
    const en = await draw(1, "en");
    expect(en).not.toContain(">bottles<");
    expect(en.split(">bottle<").length - 1).toBe(2);
    const nl = await draw(1, "nl");
    expect(nl).not.toContain(">flessen<");
    expect(nl.split(">fles<").length - 1).toBe(2);
  });

  it("is plural for more than one", async () => {
    const en = await draw(2, "en");
    expect(en).not.toContain(">bottle<");
    expect(en.split(">bottles<").length - 1).toBe(2);
    const nl = await draw(2, "nl");
    expect(nl).not.toContain(">fles<");
    expect(nl.split(">flessen<").length - 1).toBe(2);
  });
});

describe("Insights: a month without a known value", () => {
  const month = (at: string, cents: number, bottles: number, valued: number): ValueMonth => ({
    month: at,
    cents,
    bottles,
    valued,
  });
  async function page(valueByMonth: ValueMonth[], locale: "en" | "nl" = "en"): Promise<string> {
    lang.locale = locale;
    const stats = buildStats({
      bottles: [bottle(1)],
      opened: [],
      scores: [],
      values: [{ vintageId: "vintage-1", valueCents: 40_000, currency: "EUR" }],
      currency: "EUR",
      now: new Date("2026-12-23T12:00:00Z"),
    });
    return renderToStaticMarkup(await InsightsScreen({ stats: { ...stats, valueByMonth } }));
  }
  /** The value over time only: the drawing, what stands under it, and the list for a screen reader. */
  async function value(valueByMonth: ValueMonth[], locale: "en" | "nl" = "en") {
    const html = await page(valueByMonth, locale);
    const figure = html.split("<figure").find((part) => part.includes("value-area"))!;
    return {
      html,
      line: /<path d="([^"]*)" fill="none"/.exec(figure)![1]!,
      dots: /data-testid="value-alone" d="([^"]*)"/.exec(figure)?.[1] ?? null,
      end: figure.includes("<circle"),
      range: /<span>([^<]*–[^<]*)<\/span>/.exec(figure)![1]!,
      read: [...figure.matchAll(/<li>([^<]*)<\/li>/g)].map((m) => m[1]!),
    };
  }
  const months = [
    month("2026-08", 30_000, 2, 1),
    month("2026-09", 40_000, 2, 2),
    month("2026-10", 0, 2, 0),
    month("2026-11", 35_000, 1, 1),
    month("2026-12", 0, 1, 0),
  ];

  it("breaks the line, stands as a dot when it is known on its own, and is no zero anywhere", async () => {
    const { html, line, dots, end, range, read } = await value(months);
    expect(line.match(/M/g)).toHaveLength(2);
    expect(line.match(/L/g)).toHaveLength(1);
    expect(dots?.match(/M/g)).toHaveLength(1);
    expect(end).toBe(false); // the last month is not known
    expect(range).toBe("€300 – €400");
    expect(read).toEqual([
      "Aug 26: €300",
      "Sep 26: €400",
      "Oct 26: No value known",
      "Nov 26: €350",
      "Dec 26: No value known",
    ]);
    expect(html).toContain("Where the line stops, no value was known that month.");
  });

  it("says it in Dutch", async () => {
    const { html, read } = await value(months, "nl");
    expect(read[2]).toMatch(/: Geen waarde bekend$/);
    expect(html).toContain("Waar de lijn stopt, was die maand geen waarde bekend.");
  });

  it("with nothing known at all, says only that: no empty drawing and no range of zeros", async () => {
    const html = await page([month("2026-11", 0, 2, 0), month("2026-12", 0, 2, 0)]);
    expect(html).toContain(">No value known</p>");
    for (const gone of ["value-area", "€0", "value-gap"]) expect(html).not.toContain(gone);
  });

  it("an empty cellar was worth nothing: that is known, and there is no gap to explain", async () => {
    const { html, line, dots, end, range, read } = await value([
      month("2026-10", 30_000, 1, 1),
      month("2026-11", 0, 0, 0),
      month("2026-12", 40_000, 1, 1),
    ]);
    expect(line.match(/M/g)).toHaveLength(1);
    expect([dots, end, range]).toEqual([null, true, "€0 – €400"]);
    expect(read[1]).toBe("Nov 26: €0");
    expect(html).not.toContain("value-gap");
  });
});
