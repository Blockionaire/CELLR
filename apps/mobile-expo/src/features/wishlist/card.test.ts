import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { WishCardView, WishlistItem, WishlistView } from "@cellr/domain";
import { describe, expect, it, vi } from "vitest";
import { createTranslator } from "use-intl/core";
import { wishKey, wishlistKey, wishRatingsKey, wishSourcesKey } from "../../api/keys";
import type { ApiClient } from "../../api/client";
import { fetchWish } from "../../api/wishlist";
import { catalog } from "../../i18n/catalog";
import type { Translate } from "../places/copy";
import {
  addedByLine,
  cardFromList,
  firstWish,
  groupTitle,
  profileInAnother,
  profileYear,
  sourcedCard,
  sourcedProfile,
  WISH_START,
  wishChoices,
  wishGroups,
} from "./card";

const translate = (locale: "en" | "nl"): Translate =>
  createTranslator({ locale, messages: catalog[locale] }) as unknown as Translate;
const en = translate("en");
const nl = translate("nl");

const wish = (over: Partial<WishlistItem> = {}): WishlistItem => ({
  id: "w1",
  wineId: "wine-1",
  producer: "Weingut Muster",
  wineName: "Riesling Trocken",
  type: "white",
  region: "Mosel",
  countryCode: "DE",
  year: 2021,
  note: null,
  maxPriceCents: 1800,
  inCellar: 0,
  addedAt: "2026-12-20T10:00:00.000Z",
  ...over,
});
const other = wish({
  id: "w2",
  wineId: "wine-2",
  producer: "Domaine Exemple",
  wineName: "Rouge",
  type: "red",
  region: null,
  countryCode: "FR",
  year: null,
  maxPriceCents: null,
  inCellar: 3,
});
const list: WishlistView = { ready: true, currency: "EUR", items: [wish(), other] };

const titles = (t: Translate, locale: string, group: typeof WISH_START.group) =>
  wishGroups(list, { ...WISH_START, group }, locale).groups.map((g) =>
    groupTitle(t, g, { locale, currency: "EUR" }),
  );

describe("the wishlist's groups", () => {
  it("opens as it always was: one group without a title, in the server's order", () => {
    const { groups, found } = wishGroups(list, WISH_START, "en");
    expect(found).toBe(2);
    expect(groups.map((g) => g.wines.map((w) => w.wineId))).toEqual([["wine-1", "wine-2"]]);
    expect(titles(en, "en", "none")).toEqual([null]);
  });

  it("have titles in the person's own language", () => {
    expect(titles(en, "en", "country").sort()).toEqual(["France", "Germany"]);
    expect(titles(nl, "nl", "country").sort()).toEqual(["Duitsland", "Frankrijk"]);
    for (const group of ["type", "region", "price", "cellar"] as const) {
      const said = titles(en, "en", group);
      expect(said).toHaveLength(2);
      for (const title of [...said, ...titles(nl, "nl", group)]) {
        expect(title).toBeTruthy();
        expect(title).not.toContain("mobile.mine");
      }
    }
  });

  it("say it when a wine has no region or no price limit", () => {
    expect(titles(en, "en", "region")).toContain("Region not known");
    expect(titles(en, "en", "price")).toContain("No price limit");
  });

  it("find a country by its name in the person's language, and count what is left", () => {
    expect(wishGroups(list, { ...WISH_START, query: "duitsland" }, "nl").found).toBe(1);
    expect(wishGroups(list, { ...WISH_START, query: "duitsland" }, "en").found).toBe(0);
  });

  it("count the choices, not what was typed", () => {
    expect(wishChoices({ ...WISH_START, query: "riesling" })).toBe(0);
    expect(wishChoices({ query: "", sort: "name", group: "country" })).toBe(2);
  });

  it("open the first wish of a wine with several", () => {
    const any = wish({ id: "any", year: null });
    const { groups } = wishGroups({ ...list, items: [wish(), any] }, WISH_START, "en");
    expect(groups[0]!.wines).toHaveLength(1);
    expect(firstWish(groups[0]!.wines[0]!).id).toBe("any");
  });
});

describe("who added a wish", () => {
  it("is said by name, as you, as someone, or not at all", () => {
    expect(addedByLine(en, wish({ addedBy: { mine: false, name: "Sam" } }))).toBe("Added by Sam");
    expect(addedByLine(en, wish({ addedBy: { mine: true, name: "Sam" } }))).toBe("Added by you");
    expect(addedByLine(en, wish({ addedBy: { mine: false, name: null } }))).toBe(
      "Added by someone in your household",
    );
    expect(addedByLine(en, wish({ addedBy: null }))).toBeNull();
    expect(addedByLine(en, wish())).toBeNull();
  });
});

describe("the full card", () => {
  const output = { summary: "Dry." } as unknown as NonNullable<WishCardView["profile"]>["output"];
  const card = (over: Partial<WishCardView> = {}): WishCardView => ({
    ...cardFromList(list, "w1")!,
    ...over,
  });

  it("starts from what the list knows, and claims nothing it does not", () => {
    expect(cardFromList(list, "w1")).toMatchObject({
      wish: { id: "w1", producer: "Weingut Muster" },
      currency: "EUR",
      image: null,
      profile: null,
      vintages: [],
      tastings: [],
    });
    expect(cardFromList(list, "elsewhere")).toBeNull();
    expect(cardFromList(undefined, "w1")).toBeNull();
  });

  it("names the year a profile is about when it is not the vintage wished for", () => {
    const about = (year: number | null) => ({ year, output, generatedAt: "2026-12-01T00:00:00Z" });
    expect(profileYear(card())).toBeNull();
    expect(profileYear(card({ profile: about(2021) }))).toBeNull();
    expect(profileYear(card({ profile: about(2019) }))).toBe(2019);
    expect(profileYear(card({ wish: other, profile: about(2019) }))).toBe(2019);
  });

  it("says which language a profile is in when the person reads another, and nothing when that is not known", () => {
    const about = (language?: "en" | "nl" | null) =>
      card({
        profile: {
          ...{ year: 2021, output, generatedAt: "2026-12-01T00:00:00Z" },
          ...(language === undefined ? {} : { language }),
        },
      });
    expect(profileInAnother(about("nl"), "en-GB")).toBe("nl");
    expect(profileInAnother(about("en"), "nl")).toBe("en");
    expect(profileInAnother(about("nl"), "nl-NL")).toBeNull();
    expect(profileInAnother(about(null), "en")).toBeNull();
    // an older server does not say it
    expect(profileInAnother(about(), "en")).toBeNull();
    expect(profileInAnother(card(), "en")).toBeNull();
    const source = readFileSync(join(__dirname, "wish-screen.tsx"), "utf8");
    expect(source).toContain('t("insights.writtenIn"');
    expect(source).not.toContain("insights.rewriteIn");
  });

  it("gives the sources a wine without a price or a window, and no profile when there is none", () => {
    const page = sourcedCard(card({ wish: other }));
    expect(page.bottles).toEqual([
      { priceCents: null },
      { priceCents: null },
      { priceCents: null },
    ]);
    expect(page.drink).toEqual({ source: "estimate", from: null, until: null });
    expect(sourcedProfile(card())).toBeNull();
    expect(
      sourcedProfile(
        card({ profile: { year: 2021, output, generatedAt: "2026-12-01T00:00:00Z" } }),
      ),
    ).toMatchObject({ insight: { output }, valuation: null, myValueCents: null });
  });

  it("is kept as part of the wishlist, by person and household, and never as a cellar's wine", () => {
    for (const key of [wishKey, wishRatingsKey, wishSourcesKey]) {
      expect(key("u1", "h1", "w1").slice(0, 3)).toEqual(wishlistKey("u1", "h1").slice(0, 3));
      expect(key("u1", "h1", "w1")).not.toEqual(key("u1", "h2", "w1"));
      expect(key("u1", "h1", "w1")).not.toEqual(key("u2", "h1", "w1"));
      expect(key("u1", "h1", "w1")).not.toEqual(key("u1", "h1", "w2"));
    }
  });

  it("is asked for by its own address, whatever the id holds", async () => {
    const get = vi.fn(async () => card());
    const { signal } = new AbortController();
    await fetchWish({ get } as unknown as ApiClient, "a/b", signal);
    expect(get.mock.calls).toEqual([["/wishlist/a%2Fb", { signal }]]);
  });

  it("only reads when it opens: nothing on it asks for a new profile, a price or a photo", () => {
    const source = readFileSync(join(__dirname, "wish-screen.tsx"), "utf8");
    expect(source).not.toMatch(/api\/insight|askInsight|useInsight|\.post\(|\.put\(/);
    // nor are the parts of a wine's page here that have a paid button in them
    expect(source).not.toMatch(/<WineProfile\b|<WorthSection\b/);
    // the same parts as a wine's own page, so that both look alike
    const parts = ["TiltStage", "BottlePortrait", "WineTitle", "WineBar", "TasteSection"];
    const page = readFileSync(join(__dirname, "../cellar/wine-screen.tsx"), "utf8");
    for (const part of [...parts, "PairsSection", "RatingsSection", "SourcesSection"]) {
      expect(source).toContain(`<${part}`);
      expect(page).toContain(`<${part}`);
    }
  });
});
