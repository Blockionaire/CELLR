import {
  AI_CONSENT_VERSIONS,
  aiConsentViews,
  valueBasisOf,
  valueSizeUnsure,
  type ImageRef,
  type ValuationSource,
  type VintageInsightView,
} from "@cellr/domain";
import { wineConsentOf } from "../api/consent";
import { describe, expect, it } from "vitest";
import { cellarOf, longestStretch, meOf, pageOf, placed, racksOf } from "../test/fake-copy";
import {
  buildList,
  bulkOf,
  COPY_FORMAT,
  COPY_MAX_AGE_MS,
  COPY_PAGE_AT_MOST_MS,
  CATCH_UP_MS,
  LIST_MAX_BYTES,
  listEntries,
  bottlesMark,
  marksOf,
  NO_BOTTLES,
  parseWine,
  slimWine,
  unconfirmed,
  wineEntries,
  copyFrom,
  linksOf,
  parseList,
  serializeList,
  changedWines,
  COPY_PAGE_UNCONFIRMED_MS,
  withPlaces,
  type ListParts,
  type SavedList,
  type SavedWine,
} from "./copy-format";

const NOW = 1_800_000_000_000;
const A = "user-a";
const H = "house-a";

const parts = (ids: string[], more: Partial<ListParts> = {}): ListParts => ({
  me: { at: NOW, data: meOf(A, H) },
  householdId: H,
  cellar: { at: NOW, data: cellarOf(...ids) },
  racks: { at: NOW, data: racksOf(ids.map((id, i) => placed(id, `${id}-1`, 1, i + 1))) },
  ...more,
});
const copyOf = (ids: string[], more: Partial<ListParts> = {}): SavedList =>
  buildList(parts(ids, more))!;
/** What lies in the file, as text. */
const textOf = async (list: SavedList) => new TextDecoder().decode((await serializeList(list))!);
const wineText = (wine: SavedWine) => JSON.stringify(slimWine(wine));
const read = (copy: unknown, userId = A, now = NOW) => parseList(JSON.stringify(copy), userId, now);

describe("what is in the copy", () => {
  it("comes back as it was written, with every answer under the key its screen asks for", async () => {
    const copy = copyOf(["v1", "v2"]);
    const text = await textOf(copy);
    expect(text).toBe(JSON.stringify(copy));
    const back = parseList(text, A, NOW);
    expect(back).toEqual(copy);
    expect(listEntries(back!).map((e) => e.key)).toEqual([
      ["me", A],
      ["cellar", A, H],
      ["racks", A, H],
    ]);
    const extras = { at: NOW, data: { ready: true, items: [] } };
    const wine: SavedWine = { page: { at: NOW, data: pageOf("v1") }, extras };
    expect(parseWine(wineText(wine))).toEqual(wine);
    expect(wineEntries(back!, wine).map((e) => e.key)).toEqual([
      ["wine", A, H, "v1"],
      ["wine", A, H, "v1", "extras"],
    ]);
  });

  it("holds no e-mail address, photo, AI choice or other household", async () => {
    const consent = aiConsentViews(
      [
        {
          purpose: "wine",
          version: AI_CONSENT_VERSIONS.wine,
          givenAt: "x",
          withdrawnAt: null,
          revision: 1,
        },
      ],
      "c0000000-0000-4000-8000-000000000001",
    );
    const me = { at: NOW, data: meOf(A, H, { aiConsent: consent }) };
    const text = await textOf(copyOf(["v1"], { me }));
    for (const never of ["example.test", "avatars", "aiConsent", "house-other", "Elsewhere"])
      expect(text).not.toContain(never);
    // so what the copy shows is never a consent to read labels in a production build
    const shown = parseList(text, A, NOW)!.me.data;
    expect(wineConsentOf(shown, { production: true })).toEqual({ kind: "unreadable" });
  });

  it("is not made for a household that is not the active one, or not theirs", () => {
    expect(buildList(parts(["v1"], { me: { at: NOW, data: meOf(A, null) } }))).toBeNull();
    const switched = meOf(A, H, { activeHouseholdId: "house-other" });
    expect(buildList(parts(["v1"], { me: { at: NOW, data: switched } }))).toBeNull();
  });

  it("holds what the household wrote, with first names, but no user id of who wrote it and no link", async () => {
    const page = pageOf("v1");
    page.tastings = [
      {
        id: "t1",
        vintageId: "v1",
        bottleId: null,
        userId: "user-ben",
        userName: "Ben",
        score: 8,
        descriptors: [],
        note: "Plums",
        tastedAt: "2026-12-01T20:00:00Z",
        mine: false,
      },
    ];
    const link = { name: "A shop", url: "https://shop.example/wine" };
    const insight = {
      ready: true,
      insight: {
        output: { summary: "Dark", sources: [link] },
        model: "m",
        generatedAt: "2026-12-01T20:00:00Z",
      },
      valuation: { lowCents: 1000, highCents: 2000, sources: [link] },
    } as unknown as VintageInsightView;
    const wine = { page: { at: NOW, data: page }, insight: { at: NOW, data: insight } };
    const text = wineText(wine);
    for (const kept of ["Ben", "Plums", "Dark", "highCents"]) expect(text).toContain(kept);
    for (const never of ["user-ben", "shop.example", "A shop"]) expect(text).not.toContain(never);
    // nor the pages of what other years cost, when no price was found
    const missed = {
      ...{ ready: true, insight: null, valuation: null },
      priceMiss: {
        lookedUpAt: "2026-12-01T20:00:00Z",
        otherVintages: {
          ...{ cents: 2500, currency: "EUR", fromYear: 2018, toYear: 2020 },
          sources: [{ ...link, sizeUnknown: true }],
        },
      },
    } as unknown as VintageInsightView;
    const without = slimWine({ ...wine, insight: { at: NOW, data: missed } });
    expect(JSON.stringify(without)).not.toMatch(/shop\.example|A shop/);
    const other = without.insight!.data.priceMiss!.otherVintages!;
    expect(other).toMatchObject({ cents: 2500, fromYear: 2018, sources: [{ sizeUnknown: true }] });
    expect(linksOf(other.sources)).toEqual([]);
    // made again from itself it is the same
    const once = slimWine(wine);
    expect(slimWine(once)).toEqual(once);
  });

  it("keeps what a price says about itself, and from how many sites it is, without their names", async () => {
    const marked = (...sources: ValuationSource[]) => {
      const valuation = { lowCents: 1000, highCents: 2000, currency: "EUR", sources };
      const data = { ready: true, insight: null, myValueCents: null, valuation };
      const insight = { at: NOW, data: data as unknown as VintageInsightView };
      return { from: insight.data, wine: { page: { at: NOW, data: pageOf("v1") }, insight } };
    };
    const at = (host: string, more: Partial<ValuationSource> = {}): ValuationSource => ({
      name: "A shop",
      url: `https://${host}/wine?id=7`,
      ...more,
    });
    for (const sources of [
      [at("one.example", { sizeUnknown: true }), at("two.example", { sizeUnknown: true })],
      [at("one.example", { auction: true })],
      [at("one.example"), at("www.one.example")],
      [at("one.example"), at("two.example", { sizeUnknown: true, converted: true })],
    ]) {
      const { from, wine } = marked(...sources);
      const text = wineText(wine);
      expect(text).not.toMatch(/A shop|example|id=7/);
      const saved = parseWine(text)!.insight!.data;
      expect(valueSizeUnsure(saved)).toBe(valueSizeUnsure(from));
      expect(valueBasisOf(saved)).toBe(valueBasisOf(from));
      expect(saved.valuation!.sources).toHaveLength(sources.length);
      expect(linksOf(saved.valuation!.sources)).toEqual([]); // nothing to open
      expect(linksOf(sources)).toEqual(sources);
    }
  });

  it("holds nothing of what the AI wrote about what a value rests on: it can name a shop", async () => {
    const basis = "Offered by A shop";
    const data = {
      ready: true,
      myValueCents: null,
      insight: { output: { summary: "Dark", sources: [], value: { lowCents: 900, basis } } },
      valuation: { lowCents: 1000, highCents: 2000, basis, sources: [] },
    } as unknown as VintageInsightView;
    const insight = { at: NOW, data };
    const text = wineText({ page: { at: NOW, data: pageOf("v1") }, insight });
    expect(text).not.toContain("A shop");
    for (const kept of ["Dark", '"lowCents":900', '"lowCents":1000']) expect(text).toContain(kept);
    expect(data.valuation!.basis).toBe(basis);
  });

  it("does not say who added a photo: in the list, the places and the pages", async () => {
    const image: ImageRef = {
      id: "photo-1",
      blurColor: null,
      width: 1,
      height: 1,
      addedBy: "user-ben",
    };
    const all = parts(["v1", "v2"]);
    all.cellar.data.items[0]!.image = image;
    all.racks.data.units[0]!.bottles[0]!.image = image;
    all.racks.data.unplaced = [{ ...placed("v2", "v2-9", null), image }];
    const page = { ...pageOf("v1"), image, backImage: image };
    const made = () => buildList(all)!;
    const copy = made();
    const text = (await textOf(copy)) + wineText({ page: { at: NOW, data: page } });
    expect(text).not.toContain("user-ben");
    expect(text.match(/photo-1/g)).toHaveLength(5);
    expect(image.addedBy).toBe("user-ben"); // the app itself still knows
    // the same answers are the same objects again, so there is nothing new to write
    expect(made().cellar.data).toBe(copy.cellar.data);
    expect(made().racks.data).toBe(copy.racks.data);
  });

  it("a page goes after seven days, once the phone had ten minutes to fetch it again, and after fourteen anyway", () => {
    const ten = () => CATCH_UP_MS + 1;
    const week = NOW - COPY_PAGE_UNCONFIRMED_MS;
    expect(unconfirmed(week, NOW, ten)).toBe(false);
    expect(unconfirmed(week - 1, NOW, ten)).toBe(true);
    expect(unconfirmed(week - 1, NOW, () => 1000)).toBe(false); // back online a moment ago
    expect(unconfirmed(NOW - COPY_PAGE_AT_MOST_MS - 1, NOW, () => 0)).toBe(true);
    // asked for the time since the page was a week old, not for all of it
    const asked: number[] = [];
    unconfirmed(NOW - COPY_PAGE_AT_MOST_MS, NOW, (since) => (asked.push(since), 0));
    expect(asked).toEqual([NOW - COPY_PAGE_AT_MOST_MS + COPY_PAGE_UNCONFIRMED_MS]);
  });

  it("knows by a few characters whether the places have other bottles of a wine", () => {
    const racks = racksOf(
      [placed("v1", "b", 1, 1), placed("v2", "c", 1, 2)],
      [placed("v1", "a", null)],
    );
    const marks = marksOf(racks);
    expect(marks.get("v1")).toBe(bottlesMark(["a", "b"]));
    expect(marks.get("v2")).not.toBe(marks.get("v1"));
    expect(marks.has("v3")).toBe(false);
    for (const other of [["a"], ["ab"], ["b", "c"], []])
      expect(bottlesMark(other)).not.toBe(bottlesMark(["a", "b"]));
    expect(NO_BOTTLES).toBe(bottlesMark([]));
  });

  it("knows which wines a newer list says something else about, or has no more", async () => {
    const before = cellarOf("v1", "v2", "v3", "v4");
    before.items[1]!.notes = ["Ben: plums"];
    const after = structuredClone(before);
    after.items[1]!.notes = [];
    after.items.splice(2, 1);
    expect([...(await changedWines(before, after))]).toEqual(["v2", "v3"]);
    expect((await changedWines(before, structuredClone(before))).size).toBe(0);
  });

  it("does not take a new month, a value or a moved bottle for a change by the household", async () => {
    const before = cellarOf("v1", "v2");
    const january = structuredClone(before);
    for (const item of january.items) {
      item.drink = { ...item.drink, phase: "peak", position: 0.4, urgency: 2, yearsLeft: 4 };
      item.worth = { cents: 4000, counted: 1 } as NonNullable<typeof item.worth>;
      item.places = ["Fridge"];
      item.favorite = true;
      item.image = null;
    }
    expect([...(await changedWines(before, january))]).toEqual([]);
    // the server leaves `worth` out when it could not read it: that empties nothing either
    expect([...(await changedWines(january, before))]).toEqual([]);
  });

  const worth = (cents: number | null, own?: true) =>
    ({ cents, counted: 1, ...(own && { own }) }) as NonNullable<
      ReturnType<typeof cellarOf>["items"][number]["worth"]
    >;

  it("compares their own value of one bottle: another number of bottles is no other value", async () => {
    const before = cellarOf("v1", "v2");
    for (const item of before.items) item.worth = worth(4000, true);
    const drunk = structuredClone(before);
    drunk.items[0]!.worth = { ...worth(8000, true), counted: 2 };
    drunk.items[1]!.worth = worth(4100, true);
    expect([...(await changedWines(before, drunk))]).toEqual(["v2"]);
    // a value that could not be read says nothing
    const unread = structuredClone(before);
    for (const item of unread.items) delete item.worth;
    expect((await changedWines(before, unread)).size).toBe(0);
  });

  it.each<[string, (item: ReturnType<typeof cellarOf>["items"][number]) => void]>([
    ["a note", (i) => void (i.notes = ["Ben: plums"])],
    ["a score", (i) => void (i.rating = { average: 4, count: 1 })],
    ["the photo", (i) => void (i.image = { id: "p", blurColor: null, width: 1, height: 1 })],
    ["an occasion", (i) => void (i.reserved = { count: 1, title: "Birthday", on: null })],
    ["the name", (i) => void (i.wineName = "Another")],
    ["their own value", (i) => void (i.worth = worth(5000, true))],
    ["their own window", (i) => void (i.drink = { ...i.drink, source: "own" })],
  ])("takes %s for one, given as well as taken back", async (_, change) => {
    const without = cellarOf("v1", "v2");
    for (const item of without.items) item.worth = worth(4000);
    const withIt = structuredClone(without);
    change(withIt.items[0]!);
    expect([...(await changedWines(without, withIt))]).toEqual(["v1"]);
    expect([...(await changedWines(withIt, without))]).toEqual(["v1"]);
  });

  it("knows roughly how much a cellar holds", () => {
    const of = (change: (p: ListParts) => void) => {
      const all = parts(["v1", "v2"]);
      change(all);
      return bulkOf(all);
    };
    const now = of(() => undefined);
    expect(of((p) => void (p.cellar.data.items[0]!.favorite = true))).toBe(now);
    expect(of((p) => void p.cellar.data.items.pop())).not.toBe(now);
    expect(of((p) => void (p.cellar.data.items[0]!.notes = ["Plums"]))).not.toBe(now);
    expect(of((p) => void p.racks.data.units[0]!.bottles.pop())).not.toBe(now);
  });
});

describe("a wine's page held against the places fetched later", () => {
  const page = { at: NOW - 10, data: pageOf("v1", ["b1", "b2"], [1000, 3000]) };

  it("shows a moved bottle where it is now, and leaves out one that is gone, its price too", () => {
    const racks = { at: NOW, data: racksOf([placed("v1", "b1", 3, 4)]) };
    const now = withPlaces(page, racks)!;
    expect(now.bottles.map((b) => [b.id, b.row, b.col])).toEqual([["b1", 3, 4]]);
    expect(now.averagePriceCents).toBe(1000);
    const loose = withPlaces(page, {
      at: NOW,
      data: racksOf([], [placed("v1", "b1", null), placed("v1", "b2", null)]),
    })!;
    expect(loose.bottles.map((b) => [b.locationId, b.locationLabel, b.row])).toEqual([
      [null, null, null],
      [null, null, null],
    ]);
    expect(loose.averagePriceCents).toBe(2000);
  });

  it("stays the same object when nothing changed, or when the page is the newer one", () => {
    const same = racksOf([placed("v1", "b1", 1, 1), placed("v1", "b2", 1, 2)]);
    expect(withPlaces(page, { at: NOW, data: same })).toBe(page.data);
    expect(withPlaces(page, { at: NOW - 20, data: racksOf([]) })).toBe(page.data);
  });

  it("is left out when a bottle was added since: the page would be wrong", () => {
    const more = racksOf([
      placed("v1", "b1", 1, 1),
      placed("v1", "b2", 1, 2),
      placed("v1", "b3", 1, 3),
    ]);
    expect(withPlaces(page, { at: NOW, data: more })).toBeNull();
  });
});

describe("the bounds", () => {
  it("is no copy when the list and the places alone are too big", async () => {
    const copy = copyOf(["v1", "v2", "v3"]);
    const whole = (await serializeList(copy))!;
    expect(await serializeList(copy, whole.length)).toEqual(whole);
    expect(await serializeList(copy, whole.length - 1)).toBeNull();
  });

  it("is made in short stretches for a cellar of 2,000 bottles, so that a tap is never held up", async () => {
    const ids = Array.from({ length: 2_000 }, (_, i) => `v${i}`);
    const large = parts(ids);
    for (const item of large.cellar.data.items) item.notes = ["Plums, tobacco. ".repeat(20)];
    const copy = buildList(large)!;
    const again = structuredClone(large.cellar.data);
    const build = await longestStretch(async () => buildList(large));
    const compare = await longestStretch((pause) => changedWines(large.cellar.data, again, pause));
    const write = await longestStretch((pause) => serializeList(copy, LIST_MAX_BYTES, pause));
    for (const ms of [build, compare, write]) expect(ms).toBeLessThan(50);
    const size = (await serializeList(copy))!.length;
    if (process.env.MEASURE) console.log({ build, compare, write, size });
    expect(size).toBeLessThan(LIST_MAX_BYTES / 2);
  });
});

describe("a copy that may not be used is no copy, never a crash", () => {
  const copy = copyOf(["v1"]);

  it("damaged, cut off, another format, or not a copy at all", async () => {
    const text = await textOf(copy);
    expect(parseList(text.slice(0, -20), A, NOW)).toBeNull();
    for (const bad of ["", "null", "[]", "7", '"x"', "{}"])
      expect(parseList(bad, A, NOW)).toBeNull();
    expect(read({ ...copy, format: COPY_FORMAT + 1 })).toBeNull();
    expect(read({ ...copy, format: COPY_FORMAT - 1 })).toBeNull();
  });

  it("a part that has not the shape the screens read", () => {
    const broken: unknown[] = [
      { ...copy, cellar: { at: NOW, data: { items: "all", bottleCount: 1 } } },
      { ...copy, cellar: { at: "today", data: copy.cellar.data } },
      { ...copy, cellar: { at: NOW, data: { items: [{ vintageId: "v1" }], bottleCount: 1 } } },
      { ...copy, racks: { at: NOW, data: { units: [{ id: "rack-1" }], unplaced: [] } } },
      { ...copy, racks: undefined },
      {
        ...copy,
        me: { at: NOW, data: { ...copy.me.data, households: [], activeHouseholdId: null } },
      },
      { ...copy, me: { at: NOW, data: { ...copy.me.data, userId: "user-b" } } },
    ];
    for (const one of broken) expect(read(one)).toBeNull();
    for (const bad of ["", "null", "{}", '{"page":{"at":1,"data":{"vintageId":"v1"}}}'])
      expect(parseWine(bad)).toBeNull();
  });

  it("someone else's", () => {
    expect(read(copy, "user-b")).toBeNull();
  });

  it("older than thirty days, or from the future", () => {
    expect(copyFrom(copyOf(["v1"], { racks: { at: NOW - 5, data: racksOf([]) } }))).toBe(NOW - 5);
    expect(read(copy, A, NOW + COPY_MAX_AGE_MS)).not.toBeNull();
    expect(read(copy, A, NOW + COPY_MAX_AGE_MS + 1)).toBeNull();
    // the phone's clock was put back: then its age says nothing
    expect(read(copy, A, NOW - 2 * 86_400_000)).toBeNull();
    // one half too old is too old
    const half = { ...copy, racks: { at: NOW - COPY_MAX_AGE_MS - 1, data: copy.racks.data } };
    expect(read(half)).toBeNull();
  });
});
