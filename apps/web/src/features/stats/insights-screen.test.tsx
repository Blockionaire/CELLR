import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { buildStats, type StatsBottle } from "@cellr/domain";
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
