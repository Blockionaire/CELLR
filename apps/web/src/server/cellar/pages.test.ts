import { describe, expect, it, vi } from "vitest";
import { CELLAR_PAGES_MAX, cellarPageIds, utf8Bytes, type BottleArtRef } from "@cellr/domain";
import { NO_ANSWER, valuationQuestion } from "@/server/ai/prompts/valuation";
import type { Db } from "@/server/db/clients";
import { PAGE_SIZE } from "@/server/db/paging";
import { createInsightPages } from "@/server/insights/pages";
import { createInsightsRepository, windowOf } from "@/server/insights/repository";
import { createInsightsService, toInsightView, type InsightsDeps } from "@/server/insights/service";
import { createCellarPages, createVintagePages } from "./pages";
import { createCellarRepository } from "./repository";
import { createCellarService } from "./service";

vi.mock("server-only", () => ({}));

const NOW = new Date("2026-12-28T12:00:00Z");
const ME = "00000000-0000-4000-8000-0000000000aa";
const HOUSE = "00000000-0000-4000-8000-0000000000b1";
const OTHER_HOUSE = "00000000-0000-4000-8000-0000000000b2";
/** A readable id: `id("v", 3)` is always the same uuid. */
const id = (kind: "v" | "w" | "b" | "i" | "t" | "x", n: number) =>
  `${{ v: "a", w: "b", b: "c", i: "d", t: "e", x: "f" }[kind]}0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

type Row = Record<string, unknown>;
type Tables = Record<string, Row[]>;

const splitColumns = (columns: string) => {
  const parts: string[] = [];
  let depth = 0;
  let part = "";
  for (const c of columns) {
    if (c === "(") depth++;
    if (c === ")") depth--;
    if (c === "," && depth === 0) {
      parts.push(part.trim());
      part = "";
    } else part += c;
  }
  return [...parts, part.trim()].map((p) => p.split(/[!(]/)[0]!);
};

/**
 * The data API as far as these reads use it: it filters, sorts by every key in turn, gives only the columns asked for
 * and never more than PAGE_SIZE rows. Anything that is not a read does not exist here, so a write would throw.
 */
function database(tables: Tables, broken: Record<string, { code: string }> = {}) {
  const asked: Array<{ table: string; ids: number }> = [];
  const from = (table: string) => ({
    select: (columns: string) => {
      let rows = [...(tables[table] ?? [])];
      const question = { table, ids: 0 };
      asked.push(question);
      const keys: Array<{ column: string; sign: 1 | -1 }> = [];
      const at = (r: Row, path: string) =>
        path.split(".").reduce<unknown>((v, k) => (v as Row | null)?.[k], r) ?? null;
      const answer = (from: number, count: number) => {
        const error = broken[table] ?? null;
        if (error) return { data: null, error };
        const sorted = [...rows].sort((a, b) => {
          for (const { column, sign } of keys) {
            const [x, y] = [String(at(a, column)), String(at(b, column))];
            if (x !== y) return x < y ? -sign : sign;
          }
          return 0;
        });
        const wanted = splitColumns(columns);
        return {
          data: sorted.slice(from, from + Math.min(count, PAGE_SIZE)).map((r) => {
            for (const c of wanted)
              if (!(c in r)) throw new Error(`${table} has no ${c} in this test`);
            return Object.fromEntries(wanted.map((c) => [c, r[c]]));
          }),
          error: null,
        };
      };
      const query = {
        eq: (c: string, v: unknown) => ((rows = rows.filter((r) => at(r, c) === v)), query),
        in: (c: string, v: unknown[]) => {
          question.ids = Math.max(question.ids, v.length);
          rows = rows.filter((r) => v.includes(at(r, c)));
          return query;
        },
        not: (c: string, _: string, v: unknown) => (
          (rows = rows.filter((r) => at(r, c) !== v)),
          query
        ),
        or: (filter: string) => {
          const columns = filter.split(",").map((f) => /^(\w+)\.not\.is\.null$/.exec(f)![1]!);
          rows = rows.filter((r) => columns.some((c) => at(r, c) !== null));
          return query;
        },
        order: (column: string, { ascending = true }: { ascending?: boolean } = {}) => (
          keys.push({ column, sign: ascending ? 1 : -1 }),
          query
        ),
        range: async (from: number, to: number) => answer(from, to - from + 1),
        // a question without a last word is answered when it is awaited
        then: (done: (a: ReturnType<typeof answer>) => unknown) => done(answer(0, PAGE_SIZE)),
        limit: (count: number) =>
          Object.assign(Promise.resolve(answer(0, count)), { maybeSingle: query.maybeSingle }),
        maybeSingle: async (): Promise<{ data: unknown; error: unknown }> => {
          const { data, error } = answer(0, 1);
          return { data: data?.[0] ?? null, error };
        },
      };
      return query;
    },
  });
  return { db: { from } as unknown as Db, asked };
}

const profile = (over: Row = {}) => ({
  ...{ summary: "A wine", style: "Full", grapes: ["Syrah"], tasting: "Dark fruit" },
  ...{ serving: null, decantMinutes: null, pairings: [], aging: "Keeps", confidence: "high" },
  ...{ version: 1, value: null, drinkWindow: { from: 2027, until: 2033 }, ...over },
});

const vintage = (n: number, wine = n): Row => ({
  id: id("v", n),
  year: 2018,
  wines: {
    ...{ id: id("w", wine), name: `Wine ${wine}`, wine_type: "red", region: "Rhône" },
    ...{ country_code: "FR", appellation: "Cornas", producers: { name: `Producer ${wine}` } },
  },
});
const bottle = (n: number, of: number, over: Row = {}): Row => ({
  ...{ id: id("b", n), household_id: HOUSE, vintage_id: id("v", of), status: "in_cellar" },
  ...{ location_id: null, loc_row: null, loc_col: null, cellar_locations: null },
  ...{ purchase_price_cents: null, currency: null, purchased_at: null, opened_at: null },
  ...{ created_at: "2026-01-01T10:00:00Z", format_ml: 750 },
  ...{ front_image_id: null, back_image_id: null, ...over },
});
const image = (n: number, household = HOUSE): Row => ({
  ...{ id: id("i", n), household_id: household, blur_color: "#321", width: 480, height: 640 },
  ...{ texture_path: null, created_by: ME },
});
const tasting = (n: number, of: number, over: Row = {}): Row => ({
  ...{ id: id("t", n), household_id: HOUSE, vintage_id: id("v", of), bottle_id: null },
  ...{ user_id: ME, score: 4, descriptors: [], note: `Note ${n}` },
  ...{ tasted_at: "2026-03-01T10:00:00Z", updated_at: "2026-03-01T10:00:00Z" },
  ...{ profiles: { display_name: "Someone" }, ...over },
});
const insight = (of: number, over: Row = {}): Row => ({
  ...{ household_id: HOUSE, vintage_id: id("v", of), output: profile(), model: "m" },
  ...{ generated_at: "2026-05-01T10:00:00Z", my_value_cents: null, ...over },
});
const valuation = (n: number, of: number, over: Row = {}): Row => ({
  ...{ id: id("x", n), household_id: HOUSE, vintage_id: id("v", of), currency: "EUR" },
  ...{ low_cents: 1000 + n, high_cents: 2000 + n, basis: "Shops", sources: [] },
  ...{ valued_at: "2026-06-01T10:00:00Z", ...over },
});
/** A look-up that found no price; without anything else: about the wine as it is now. */
const miss = (of: number, over: Row = {}): Row => ({
  ...{ household_id: HOUSE, vintage_id: id("v", of), other_vintages: null },
  question: valuationQuestion({
    ...{ producer: `Producer ${of === 2 ? 1 : of}`, wine: `Wine ${of === 2 ? 1 : of}` },
    ...{ year: 2018, region: "Rhône", country: "FR", currency: "EUR" },
  }),
  ...{ looked_up_at: "2026-12-20T10:00:00Z", ...over },
});
const extras = (n: number, of: number, over: Row = {}): Row => ({
  ...{ bottle_id: id("b", n), household_id: HOUSE, acquired_how: "gift", gift_from: "A friend" },
  ...{ occasion_title: null, occasion_on: null },
  bottles: { status: "in_cellar", vintage_id: id("v", of) },
  ...over,
});

/** A cellar with everything a wine's page can have, and next to it what must never be in it. */
function cellar(): Tables {
  const placed = (label: string, row: number, col: number) => ({
    ...{ location_id: id("x", 900), loc_row: row, loc_col: col, cellar_locations: { label } },
  });
  return {
    wine_vintages: [1, 2, 3, 4, 5, 6, 7].map((n) => vintage(n, n === 2 ? 1 : n)),
    bottles: [
      // 1: placed, unplaced, two prices, two currencies, opened, removed; the photo is on the removed one
      bottle(1, 1, { ...placed("Rack", 2, 1), purchase_price_cents: 3000, currency: "EUR" }),
      bottle(2, 1, { ...placed("Rack", 1, 1), purchase_price_cents: 5000, currency: "SEK" }),
      bottle(3, 1, { front_image_id: id("i", 1), format_ml: 1500 }),
      bottle(4, 1, { status: "opened", opened_at: "2026-02-01T10:00:00Z" }),
      bottle(5, 1, {
        ...{ status: "removed", created_at: "2026-09-01T10:00:00Z" },
        ...{ front_image_id: id("i", 2), back_image_id: id("i", 3) },
      }),
      // 2: another year of the same wine, only the household's own value, thirteen opened
      bottle(10, 2),
      ...Array.from({ length: 13 }, (_, i) =>
        bottle(20 + i, 2, {
          ...{ status: "opened", opened_at: `2026-02-${String(i + 1).padStart(2, "0")}T10:00:00Z` },
          purchase_price_cents: 1000 * i,
        }),
      ),
      // 3: nothing known but the bottle; 4: only opened ones, one photo row gone and one that is not theirs
      bottle(40, 3),
      bottle(41, 4, { status: "opened", front_image_id: id("i", 99), back_image_id: id("i", 50) }),
      // 5: only another household has it; 6: only a removed one; 7: nobody
      bottle(50, 5, { household_id: OTHER_HOUSE, front_image_id: id("i", 50) }),
      bottle(60, 6, { status: "removed" }),
      // the other household also has wine 1
      bottle(51, 1, {
        ...{ household_id: OTHER_HOUSE, created_at: "2026-12-01T10:00:00Z" },
        front_image_id: id("i", 50),
      }),
    ],
    bottle_images: [image(1), image(2), image(3), image(50, OTHER_HOUSE)],
    tastings: [
      tasting(1, 1),
      tasting(2, 1, { tasted_at: "2026-04-01T10:00:00Z", user_id: OTHER_HOUSE, score: null }),
      tasting(3, 1), // at the same moment as the first
      tasting(4, 1, { household_id: OTHER_HOUSE, note: "Not theirs" }),
      tasting(5, 2),
    ],
    vintage_insights: [
      insight(1),
      insight(2, { output: null, model: null, generated_at: null, my_value_cents: 4200 }),
      insight(4, { output: profile({ confidence: "low" }) }),
      insight(5, { household_id: OTHER_HOUSE, my_value_cents: 9 }),
      { ...insight(3), output: { not: "a profile" } },
    ],
    vintage_valuations: [
      valuation(1, 1, { valued_at: "2026-04-01T10:00:00Z" }),
      valuation(2, 1, { valued_at: "2026-12-10T10:00:00Z" }),
      valuation(3, 1, { valued_at: "2026-05-01T10:00:00Z", currency: "USD" }),
      valuation(4, 1, { household_id: OTHER_HOUSE, valued_at: "2026-12-20T10:00:00Z" }),
    ],
    // 1: from before the last value; 2: about the wine as it is; 3: about what it was called before; 4: no answer
    valuation_misses: [
      miss(1, { looked_up_at: "2026-05-15T10:00:00Z" }),
      miss(2, {
        other_vintages: {
          ...{ cents: 2500, currency: "EUR", fromYear: 2018, toYear: 2020 },
          sources: [{ name: "Shop", url: "https://shop.example/wine" }],
        },
      }),
      miss(3, { question: "0".repeat(64) }),
      miss(4, { question: NO_ANSWER }),
      miss(5, { household_id: OTHER_HOUSE }),
    ],
    bottle_extras: [
      extras(3, 1),
      extras(1, 1, { occasion_title: "Birthday", occasion_on: "2027-05-01" }),
      extras(4, 1, { bottles: { status: "opened", vintage_id: id("v", 1) } }),
      extras(51, 1, { household_id: OTHER_HOUSE }),
    ],
    vintage_profile_texts: [],
    favorites: [{ user_id: ME, wine_id: id("w", 3) }],
  };
}

const never = (what: string) => () => {
  throw new Error(`${what} must never be asked for`);
};

/** The two ways to the same pages: the wine's own three routes, and the one for many. As in services.ts. */
function services(tables: Tables, broken: Record<string, { code: string }> = {}, language = "en") {
  const single = database(tables, broken);
  const batch = database(tables, broken);
  const now = () => NOW;
  const household = async () => ({ id: HOUSE, currency: "EUR" });
  const bottleArt = async (wineIds: string[]) =>
    new Map(
      wineIds
        .filter((w) => w === id("w", 1))
        .map((w) => [w, { id: id("i", 7) } as unknown as BottleArtRef]),
    );
  const insightsRepo = createInsightsRepository(single.db);
  const cellarService = createCellarService(
    { ...createCellarRepository(single.db), getActiveHousehold: household },
    { userId: ME, now, bottleArt, drinkWindows: () => insights.windows() },
  );
  const insights = createInsightsService({
    repo: insightsRepo,
    household,
    vintage: (v: string) => cellarService.vintage(v),
    now,
    llm: null,
    locale: async () => language,
    spend: never("a budget"),
    spendClaims: { claim: never("a claim"), running: never("a claim"), release: never("a claim") },
    recordUsage: never("usage"),
  } as unknown as InsightsDeps);
  const pages = createCellarPages({
    userId: ME,
    household,
    vintages: createVintagePages(batch.db),
    insights: createInsightPages(batch.db),
    favorites: () => createCellarRepository(batch.db).listFavoriteWineIds(ME),
    bottleArt,
    insightView: toInsightView,
    locale: async () => language,
    windowOf,
    now,
  });
  return {
    pages,
    asked: batch.asked,
    one: async (vintageId: string) => ({
      page: await cellarService.vintage(vintageId),
      insight: await insights.get(vintageId),
      extras: await insights.listExtras(vintageId),
    }),
  };
}

const ids = (...n: number[]) => n.map((i) => id("v", i));

describe("the pages of many wines in one answer", () => {
  it("each is exactly what the wine's own three routes answer, in the order asked", async () => {
    const { pages, one } = services(cellar());
    const answer = await pages.pages(ids(3, 1, 4, 2));
    expect(answer.items).toEqual([
      await one(id("v", 3)),
      await one(id("v", 1)),
      await one(id("v", 4)),
      await one(id("v", 2)),
    ]);
    expect(answer).toMatchObject({ householdId: HOUSE, missing: [], more: [] });
    // and that is something: the test's cellar really has all of it
    const [, first, opened, second] = answer.items;
    expect(first!.page.bottles.map((b) => b.id)).toEqual([id("b", 2), id("b", 1), id("b", 3)]);
    expect(first!.page).toMatchObject({
      image: { id: id("i", 2) },
      backImage: { id: id("i", 3) },
      art: { id: id("i", 7) },
      drink: { source: "ai", from: 2027, until: 2033 },
      averagePriceCents: 3000,
    });
    expect(first!.page.tastings.map((t) => [t.id, t.mine])).toEqual([
      [id("t", 2), false],
      [id("t", 1), true],
      [id("t", 3), true],
    ]);
    expect(first!.insight.valueHistory).toHaveLength(2);
    expect(first!.insight.nextValuationAt).not.toBeNull();
    expect(first!.extras.items.map((e) => e.bottleId)).toEqual([id("b", 1), id("b", 3)]);
    expect(opened!.page).toMatchObject({
      bottles: [],
      image: null,
      backImage: null,
      drink: { source: "estimate" },
    });
    expect(second!.page.opened).toHaveLength(12);
    expect(second!.insight.myValueCents).toBe(4200);
    // no price was found for it, and it can be looked up again two weeks later; the other ones say nothing any more
    expect(second!.insight.priceMiss).toMatchObject({
      lookedUpAt: "2026-12-20T10:00:00Z",
      otherVintages: { cents: 2500, fromYear: 2018, toYear: 2020 },
    });
    expect(second!.insight.nextValuationAt).not.toBeNull();
    for (const item of [answer.items[0], first, opened]) expect(item!.insight.priceMiss).toBeNull();
    expect(answer.items[0]!.page.wine.favorite).toBe(true);
  });

  it("one that is gone, another household's, nobody's or no id at all: each only named, and all the same", async () => {
    const { pages, one } = services(cellar());
    const answer = await pages.pages([
      ...ids(5, 1, 6, 7, 99),
      "not-an-id",
      "00000000-0000-0000-0000-00000000000g",
    ]);
    expect(answer.items.map((i) => i.page.vintageId)).toEqual(ids(1));
    expect(answer.missing).toEqual([
      ...ids(5, 6, 7, 99),
      "not-an-id",
      "00000000-0000-0000-0000-00000000000g",
    ]);
    expect(answer.more).toEqual([]);
    const text = JSON.stringify(answer);
    for (const theirs of ["Not theirs", id("i", 50), id("b", 51)])
      expect(text).not.toContain(theirs);
    // and it is what the wine's own page calls not found
    for (const gone of ids(5, 6, 7, 99))
      await expect(one(gone)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("nothing but malformed ids: named, and the database is asked nothing", async () => {
    const { pages, asked } = services(cellar());
    expect(await pages.pages(["x", "y"])).toEqual({
      householdId: HOUSE,
      items: [],
      missing: ["x", "y"],
      more: [],
    });
    expect(asked).toEqual([]);
  });

  it("an id asked twice, or in capitals, comes once", () => {
    const a = id("v", 1);
    expect(cellarPageIds(` ${a},${a.toUpperCase()},, x ,${a}`)).toEqual([a, "x"]);
    expect(cellarPageIds("")).toEqual([]);
    expect(cellarPageIds(" , ")).toEqual([]);
  });

  it(`more than ${CELLAR_PAGES_MAX}: the first ones are answered, the others named to ask for again`, async () => {
    const many = Array.from({ length: CELLAR_PAGES_MAX + 3 }, (_, i) => i + 1);
    const { pages, asked } = services({
      ...cellar(),
      wine_vintages: many.map((n) => vintage(n)),
      bottles: many.map((n) => bottle(n, n)),
    });
    const answer = await pages.pages(ids(...many));
    expect(answer.items).toHaveLength(CELLAR_PAGES_MAX);
    expect(answer.more).toEqual(ids(...many.slice(CELLAR_PAGES_MAX)));
    expect(answer.missing).toEqual([]);
    // as many questions for fifty as for one, and none with a longer list than fifty (it travels in an address)
    const forOne = services(cellar());
    await forOne.pages.pages(ids(1));
    expect(asked.length).toBeLessThanOrEqual(forOne.asked.length);
    expect(asked.length).toBeLessThanOrEqual(12);
    expect(Math.max(...asked.map((q) => q.ids))).toBeLessThanOrEqual(CELLAR_PAGES_MAX);
  });

  it("very long notes: what does not fit is named, in order, and asking for it again always gets everything", async () => {
    const tables = cellar();
    const long = "é".repeat(2000);
    tables.tastings = [1, 2, 3].flatMap((of) =>
      Array.from({ length: 5 }, (_, i) => tasting(of * 100 + i, of, { note: long })),
    );
    const { pages, one } = services(tables);
    // smaller than any single one of them: still one at a time, never none
    const got: string[] = [];
    let ask = ids(3, 99, 1, 2);
    let rounds = 0;
    while (ask.length > 0) {
      const answer = await pages.pages(ask, { maxBytes: 100 });
      expect(answer.items).toHaveLength(1);
      expect(answer.items[0]).toEqual(await one(answer.items[0]!.page.vintageId));
      got.push(...answer.items.map((i) => i.page.vintageId));
      ask = answer.more;
      expect(++rounds).toBeLessThanOrEqual(3);
    }
    expect(got).toEqual(ids(3, 1, 2));
    // counted in bytes, not in characters: two of them fit, and the answer is no larger than allowed
    const size = async (n: number) => utf8Bytes(JSON.stringify(await one(id("v", n))));
    const two = (await size(1)) + (await size(2));
    const fits = await pages.pages(ids(1, 2, 3), { maxBytes: two });
    expect([fits.items.length, fits.more]).toEqual([2, ids(3)]);
    const tight = await pages.pages(ids(1, 2, 3), { maxBytes: two - 1 });
    expect([tight.items.length, tight.more]).toEqual([1, ids(2, 3)]);
  });

  it("more rows than the data API gives at once: none is missing, and one wine's many do not push out another's", async () => {
    const tables = cellar();
    const at = (i: number) =>
      new Date(Date.parse("2020-01-01T00:00:00Z") + i * 60_000).toISOString();
    tables.bottles = [
      ...Array.from({ length: 700 }, (_, i) => bottle(1000 + i, 1, { created_at: at(i) })),
      ...Array.from({ length: 450 }, (_, i) => bottle(3000 + i, 2, { created_at: at(5000 + i) })),
    ];
    tables.tastings = Array.from({ length: 1300 }, (_, i) =>
      tasting(1000 + i, i < 1250 ? 1 : 2, { tasted_at: at(5000 - i) }),
    );
    tables.vintage_valuations = Array.from({ length: 1100 }, (_, i) =>
      valuation(1000 + i, i < 1050 ? 1 : 2, { valued_at: at(5000 - i) }),
    );
    const { pages, one } = services(tables);
    const answer = await pages.pages(ids(1, 2));
    expect(answer.items).toEqual([await one(id("v", 1)), await one(id("v", 2))]);
    expect(answer.items[1]!.page.bottles).toHaveLength(450);
    expect(answer.items[1]!.page.tastings).toHaveLength(50);
    expect(answer.items[1]!.insight.valueHistory).toHaveLength(50);
  });

  it("a profile the household also has in the person's language is in theirs, as on the wine's own page (0101)", async () => {
    const dutch = profile({
      summary: "Dit is een krachtige rode wijn met diepte en een lange afdronk.",
    });
    const tables = cellar();
    tables.vintage_insights = [1, 2].map((n) =>
      insight(n, {
        output: profile({
          summary: "This is the second wine of the estate, with depth and a long finish.",
        }),
      }),
    );
    const text = { language: "nl", output: dutch, model: "m2", generated_at: "2026-12-01" };
    tables.vintage_profile_texts = [
      { ...text, household_id: HOUSE, vintage_id: id("v", 1) },
      { ...text, household_id: OTHER_HOUSE, vintage_id: id("v", 2) },
    ];
    const summaries = async (language: string, broken = {}) =>
      (await services(tables, broken, language).pages.pages(ids(1, 2))).items.map(
        (i) => i.insight.insight?.language,
      );
    expect(await summaries("nl")).toEqual(["nl", "en"]);
    expect(await summaries("en")).toEqual(["en", "en"]);
    // without the texts it is what the household keeps: never a cellar that cannot be saved
    expect(await summaries("nl", { vintage_profile_texts: { code: "57014" } })).toEqual([
      ...["en", "en"],
    ]);
    const { pages, one } = services(tables, {}, "nl");
    const [first] = (await pages.pages(ids(1))).items;
    expect(first!.insight.insight).toMatchObject({ language: "nl", rewriteIn: null });
    expect(first!.insight.insight).toEqual((await one(id("v", 1))).insight.insight);

    // also next to a stored one whose language is not clear, and without a text of theirs that one is as it is
    const unclear = profile({ summary: "Cassis, cedar.", tasting: "Merlot." });
    tables.vintage_insights = [1, 2].map((n) => insight(n, { output: unclear }));
    expect(await summaries("nl")).toEqual(["nl", null]);
    const again = services(tables, {}, "nl");
    const items = (await again.pages.pages(ids(1, 2))).items.map((i) => i.insight.insight);
    expect(items[0]).toEqual((await again.one(id("v", 1))).insight.insight);
    expect(items[1]).toEqual((await again.one(id("v", 2))).insight.insight);
  });

  it("a database step not taken yet says so as the single routes do; another failure is an error, never half a page", async () => {
    const missing = { code: "PGRST205" };
    const off = {
      ...{ vintage_insights: missing, vintage_valuations: missing, bottle_extras: missing },
      ...{ tastings: missing, valuation_misses: missing },
    };
    const { pages, one } = services(cellar(), off);
    const answer = await pages.pages(ids(1));
    expect(answer.items).toEqual([await one(id("v", 1))]);
    expect(answer.items[0]).toMatchObject({
      insight: { ready: false, valuationsReady: false },
      extras: { ready: false, items: [] },
    });
    for (const table of [
      "wine_vintages",
      "bottles",
      "tastings",
      "vintage_insights",
      "valuation_misses",
      "bottle_extras",
    ])
      await expect(
        services(cellar(), { [table]: { code: "57014" } }).pages.pages(ids(1)),
      ).rejects.toBeTruthy();
  });
});

describe("the pages can only read", () => {
  // The test's database has `select` and nothing else, so a write or a database function would have thrown above.
  // That the AI is out of reach is a matter of what the service is given: nothing it could ask it with.
  it("services.ts gives them no AI, no budget, no claim and none of the server's own writes", async () => {
    const { readFileSync } = await import("node:fs");
    const { fileURLToPath } = await import("node:url");
    const read = (path: string) =>
      readFileSync(fileURLToPath(new URL(path, import.meta.url)), "utf8");
    const wiring = /cellarPages: createCellarPages\(\{([\s\S]*?)\n    \}\),/.exec(
      read("../services.ts"),
    );
    expect(wiring).not.toBeNull();
    const given = [...wiring![1]!.matchAll(/^      (\w+)/gm)].map((m) => m[1]);
    expect(given).toEqual([
      ...["userId", "household", "vintages", "insights", "favorites", "bottleArt"],
      ...["insightView", "locale", "windowOf"],
    ]);
    expect(wiring![1]).not.toMatch(/llm|spend|claim|limiter|calls|writ|insightsRepo/i);
    for (const file of ["./pages.ts", "../insights/pages.ts"]) {
      const code = read(file);
      expect(code).not.toMatch(/from "@\/server\/(ai|privileged|ratelimit)/);
      expect(code).not.toMatch(/\.(insert|update|upsert|delete|rpc)\(/);
    }
    const route = read("../../app/api/v1/cellar/pages/route.ts");
    expect([...route.matchAll(/export const (\w+)/g)].map((m) => m[1])).toEqual(["GET"]);
  });
});
