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
import { cellarOf, meOf, pageOf, placed, racksOf } from "../test/fake-copy";
import {
  buildCopy,
  bulkOf,
  COPY_FORMAT,
  COPY_MAX_AGE_MS,
  COPY_MAX_BYTES,
  COPY_MAX_WINES,
  copyEntries,
  copyFrom,
  linksOf,
  parseCopy,
  serializeCopy,
  changedWines,
  COPY_PAGE_UNCONFIRMED_MS,
  withPlaces,
  type CopyParts,
  type SavedCopy,
  type SavedWine,
} from "./copy-format";

const NOW = 1_800_000_000_000;
const A = "user-a";
const H = "house-a";

const parts = (ids: string[], more: Partial<CopyParts> = {}): CopyParts => ({
  me: { at: NOW, data: meOf(A, H) },
  householdId: H,
  cellar: { at: NOW, data: cellarOf(...ids) },
  racks: { at: NOW, data: racksOf(ids.map((id, i) => placed(id, `${id}-1`, 1, i + 1))) },
  wines: new Map(
    ids.map((id, i): [string, SavedWine] => [id, { page: { at: NOW - i, data: pageOf(id) } }]),
  ),
  ...more,
});
const copyOf = (ids: string[], more: Partial<CopyParts> = {}): SavedCopy =>
  buildCopy(parts(ids, more), NOW)!;
/** What lies in the file, as text. */
const textOf = async (copy: SavedCopy) => new TextDecoder().decode((await serializeCopy(copy))!);
const read = (copy: unknown, userId = A, now = NOW) => parseCopy(JSON.stringify(copy), userId, now);

describe("what is in the copy", () => {
  it("comes back as it was written, with every answer under the key its screen asks for", async () => {
    const copy = copyOf(["v1", "v2"]);
    const text = await textOf(copy);
    expect(text).toBe(JSON.stringify(copy));
    const back = parseCopy(text, A, NOW);
    expect(back).toEqual(copy);
    expect(copyEntries(back!).map((e) => e.key)).toEqual([
      ["me", A],
      ["cellar", A, H],
      ["racks", A, H],
      ["wine", A, H, "v1"],
      ["wine", A, H, "v2"],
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
    const shown = parseCopy(text, A, NOW)!.me.data;
    expect(wineConsentOf(shown, { production: true })).toEqual({ kind: "unreadable" });
  });

  it("is not made for a household that is not the active one, or not theirs", () => {
    expect(buildCopy(parts(["v1"], { me: { at: NOW, data: meOf(A, null) } }), NOW)).toBeNull();
    const switched = meOf(A, H, { activeHouseholdId: "house-other" });
    expect(buildCopy(parts(["v1"], { me: { at: NOW, data: switched } }), NOW)).toBeNull();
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
    const wines = new Map([
      ["v1", { page: { at: NOW, data: page }, insight: { at: NOW, data: insight } }],
    ]);
    const copy = copyOf(["v1"], { wines });
    const text = await textOf(copy);
    for (const kept of ["Ben", "Plums", "Dark", "highCents"]) expect(text).toContain(kept);
    for (const never of ["user-ben", "shop.example", "A shop"]) expect(text).not.toContain(never);
    // built again from itself it is the same: nothing new to write
    const [again] = copyOf(["v1"], { wines: new Map([["v1", copy.wines[0]!]]) }).wines;
    expect(again!.page).toBe(copy.wines[0]!.page);
    expect(again!.insight).toBe(copy.wines[0]!.insight);
  });

  it("keeps what a price says about itself, and from how many sites it is, without their names", async () => {
    const marked = (...sources: ValuationSource[]) => {
      const valuation = { lowCents: 1000, highCents: 2000, currency: "EUR", sources };
      const data = { ready: true, insight: null, myValueCents: null, valuation };
      const insight = { at: NOW, data: data as unknown as VintageInsightView };
      const wines = new Map([["v1", { page: { at: NOW, data: pageOf("v1") }, insight }]]);
      return { from: insight.data, copy: copyOf(["v1"], { wines }) };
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
      const { from, copy } = marked(...sources);
      const text = await textOf(copy);
      expect(text).not.toMatch(/A shop|example|id=7/);
      const saved = parseCopy(text, A, NOW)!.wines[0]!.insight!.data;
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
    const wines = new Map([["v1", { page: { at: NOW, data: pageOf("v1") }, insight }]]);
    const text = await textOf(copyOf(["v1"], { wines }));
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
    const wines = new Map([["v1", { page: { at: NOW, data: page } }]]);
    const made = () => buildCopy({ ...all, wines }, NOW)!;
    const copy = made();
    const text = await textOf(copy);
    expect(text).not.toContain("user-ben");
    expect(text.match(/photo-1/g)).toHaveLength(5);
    expect(image.addedBy).toBe("user-ben"); // the app itself still knows
    // the same answers are the same objects again, so there is nothing new to write
    expect(made().cellar.data).toBe(copy.cellar.data);
    expect(made().racks.data).toBe(copy.racks.data);
  });

  it("keeps the page only of wines still in the list", () => {
    const gone = { ...parts(["v1", "v2"]), cellar: { at: NOW, data: cellarOf("v2") } };
    expect(buildCopy(gone, NOW)!.wines.map((w) => w.page.data.vintageId)).toEqual(["v2"]);
  });

  it("written by a phone that is online, keeps no page or part of one unconfirmed for seven days", () => {
    const old = NOW - COPY_PAGE_UNCONFIRMED_MS - 1;
    const extras = { ready: true, items: [] };
    const wines = new Map<string, SavedWine>([
      ["v1", { page: { at: old, data: pageOf("v1") } }],
      ["v2", { page: { at: NOW, data: pageOf("v2") }, extras: { at: old, data: extras } }],
      ["v3", { page: { at: old + 1, data: pageOf("v3") }, extras: { at: NOW, data: extras } }],
    ]);
    const kept = copyOf(["v1", "v2", "v3"], { wines });
    expect(kept.wines.map((w) => [w.page.data.vintageId, w.extras !== undefined])).toEqual([
      ["v2", false],
      ["v3", true],
    ]);
    // without a connection nothing is written, so there the copy's own thirty days are the limit
    expect(read(kept, A, NOW + 20 * 86_400_000)!.wines).toHaveLength(2);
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

  it.each<[string, (item: ReturnType<typeof cellarOf>["items"][number]) => void]>([
    ["a note", (i) => void (i.notes = ["Ben: plums"])],
    ["a score", (i) => void (i.rating = { average: 4, count: 1 })],
    ["the photo", (i) => void (i.image = { id: "p", blurColor: null, width: 1, height: 1 })],
    ["an occasion", (i) => void (i.reserved = { count: 1, title: "Birthday", on: null })],
    ["the name", (i) => void (i.wineName = "Another")],
    ["their own window", (i) => void (i.drink = { ...i.drink, source: "own" })],
  ])("takes %s for one, given as well as taken back", async (_, change) => {
    const without = cellarOf("v1", "v2");
    const withIt = structuredClone(without);
    change(withIt.items[0]!);
    expect([...(await changedWines(without, withIt))]).toEqual(["v1"]);
    expect([...(await changedWines(withIt, without))]).toEqual(["v1"]);
  });

  it("knows roughly how much a cellar holds", () => {
    const of = (change: (p: CopyParts) => void) => {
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
  it("drops the pages fetched longest ago until it fits, and is no copy when the list alone is too big", async () => {
    const copy = copyOf(["v1", "v2", "v3"]);
    const whole = (await serializeCopy(copy))!;
    expect(await serializeCopy(copy, whole.length)).toEqual(whole);
    const less = (await serializeCopy(copy, whole.length - 1))!;
    const smaller = parseCopy(new TextDecoder().decode(less), A, NOW)!;
    expect(smaller.wines.map((w) => w.page.data.vintageId)).toEqual(["v1", "v2"]);
    expect(smaller.cellar).toEqual(copy.cellar);
    expect(await serializeCopy(copy, 100)).toBeNull();
  });

  it("keeps at most so many pages", () => {
    const ids = Array.from({ length: COPY_MAX_WINES + 20 }, (_, i) => `v${i}`);
    expect(copyOf(ids).wines).toHaveLength(COPY_MAX_WINES);
  });

  it("is made in short stretches for a cellar of 2,000 bottles, so that a tap is never held up", async () => {
    const ids = Array.from({ length: 2_000 }, (_, i) => `v${i}`);
    const large = parts(ids);
    for (const item of large.cellar.data.items) item.notes = ["Plums, tobacco. ".repeat(20)];
    /** The longest time without a pause, of the best of three: another program may hold up one of them. */
    const longest = async (work: (pause: () => Promise<void>) => Promise<unknown>) => {
      const runs: number[] = [];
      for (let run = 0; run < 3; run += 1) {
        let since = performance.now();
        let most = 0;
        const lap = () => {
          most = Math.max(most, performance.now() - since);
        };
        await work(async () => {
          lap();
          await new Promise((resolve) => setTimeout(resolve, 0));
          since = performance.now();
        });
        lap();
        runs.push(most);
      }
      return Math.min(...runs);
    };
    const copy = buildCopy(large, NOW)!;
    const again = structuredClone(large.cellar.data);
    const build = await longest(async () => buildCopy(large, NOW));
    const compare = await longest((pause) => changedWines(large.cellar.data, again, pause));
    const write = await longest((pause) => serializeCopy(copy, COPY_MAX_BYTES, pause));
    for (const ms of [build, compare, write]) expect(ms).toBeLessThan(50);
    const size = (await serializeCopy(copy))!.length;
    if (process.env.MEASURE) console.log({ build, compare, write, size });
    expect(size).toBeLessThan(COPY_MAX_BYTES / 2);
  });
});

describe("a copy that may not be used is no copy, never a crash", () => {
  const copy = copyOf(["v1"]);

  it("damaged, cut off, another format, or not a copy at all", async () => {
    const text = await textOf(copy);
    expect(parseCopy(text.slice(0, -20), A, NOW)).toBeNull();
    for (const bad of ["", "null", "[]", "7", '"x"', "{}"])
      expect(parseCopy(bad, A, NOW)).toBeNull();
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
      { ...copy, wines: [{ page: { at: NOW, data: { vintageId: "v1" } } }] },
      {
        ...copy,
        me: { at: NOW, data: { ...copy.me.data, households: [], activeHouseholdId: null } },
      },
      { ...copy, me: { at: NOW, data: { ...copy.me.data, userId: "user-b" } } },
    ];
    for (const one of broken) expect(read(one)).toBeNull();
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
