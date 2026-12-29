import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { PROFILE_VERSION, type ImageRef, type InsightOutput } from "@cellr/domain";
import type { TastingRow } from "@/server/cellar/types";
import type { Db } from "@/server/db/clients";
import type { ProfileText } from "@/server/insights/texts";
import type { InsightRow } from "@/server/insights/types";
import { createWishlistRepository } from "./repository";
import {
  createWishlistService,
  WISH_CARD_TASTINGS,
  type WishCardReads,
  type WishlistDeps,
} from "./service";
import type { WishRow } from "./types";

vi.mock("server-only", () => ({}));

/** A profile good enough to be shared; `summary` says whose it is. */
const profile = (summary: string, over: Partial<InsightOutput> = {}): InsightOutput => ({
  summary,
  style: "Structured red",
  tasting: "Dried cherry.",
  aging: "",
  grapes: ["Tempranillo"],
  abvPercent: 14,
  serving: { minC: 16, maxC: 18 },
  decantMinutes: 60,
  drinkWindow: null,
  pairings: ["Roast lamb"],
  pairingKinds: ["lamb"],
  structure: { body: 4, tannin: 4, sweetness: 1, acidity: 3 },
  flavors: [{ group: "red_fruit", notes: ["Dried cherry"] }],
  version: PROFILE_VERSION,
  value: null,
  confidence: "high",
  evidence: "exact_wine",
  researched: true,
  sources: [{ name: "The maker", url: "https://maker.example/wine" }],
  ...over,
});
const stored = (output: InsightOutput | null): InsightRow => ({
  output,
  model: "m",
  generatedAt: "2026-11-01T00:00:00Z",
  myValueCents: 4200,
});
const photo = (id: string): ImageRef => ({ id, blurColor: null, width: 3, height: 4 });
const tasting = (id: string, vintageId: string, over: Partial<TastingRow> = {}): TastingRow => ({
  id,
  vintageId,
  bottleId: null,
  userId: "me",
  userName: "Ann",
  score: 8,
  descriptors: [],
  note: null,
  tastedAt: "2026-11-01T18:00:00Z",
  updatedAt: "2026-11-01T18:00:00Z",
  ...over,
});

interface World {
  year: number | null;
  /** The known vintages of the wine: [id, year, bottles in the cellar, label photo]. */
  vintages: Array<[string, number | null, number, string?]>;
  tastings: TastingRow[];
  own: Record<string, InsightRow>;
  /** The household's texts in other languages (0101), by vintage. */
  texts: Record<string, ProfileText[]> | "unreadable";
  shared: Array<{ year: number | null; output: unknown; generatedAt: string }>;
  art: () => Promise<Map<string, { id: string }>>;
  locale: string;
}

/** The household "mine" with the wish "x1", and the household "other" with "x2". */
function setup(over: Partial<World> = {}) {
  const world: World = {
    year: null,
    vintages: [["v16", 2016, 0]],
    tastings: [],
    own: {},
    texts: {},
    shared: [],
    art: async () => new Map(),
    locale: "en-GB",
    ...over,
  };
  const row = (id: string): WishRow => ({
    id,
    wineId: "w1",
    producer: "Maker",
    wineName: "Reserva",
    type: "red",
    region: "Rioja",
    countryCode: "ES",
    year: world.year,
    note: null,
    maxPriceCents: 3000,
    addedAt: "2026-12-01T00:00:00Z",
    addedById: "me",
  });
  const wishes: Record<string, WishRow[]> = { mine: [row("x1")], other: [row("x2")] };
  const asked: Array<[what: string, household: string, ids: readonly string[]]> = [];
  const languages: string[] = [];
  const of = <T>(entries: Array<[string, T]>, ids: readonly string[]) =>
    new Map(entries.filter(([id]) => ids.includes(id)));
  const never = async (): Promise<never> => {
    throw new Error("A card only reads its own wish.");
  };
  const deps = {
    userId: "me",
    household: async () => ({ id: "mine", currency: "EUR" }),
    repo: {
      get: async (household, id) => wishes[household]?.find((w) => w.id === id) ?? null,
      wine: async () => ({
        countryCode: "ES",
        appellation: "Rioja DOCa",
        grapes: ["Tempranillo", "Graciano"],
        vintages: world.vintages.map(([id, year]) => ({ id, year })),
      }),
      list: never,
      insert: never,
      update: never,
      remove: never,
    },
    wineExists: never,
    bottlesByWine: never,
    names: async () => new Map(),
    card: {
      vintages: {
        async vintages(household: string, ids: readonly string[]) {
          asked.push(["vintages", household, ids]);
          return of(
            world.vintages.map(([vintageId, year, count, image]) => [
              vintageId,
              {
                vintageId,
                year,
                image: image ? photo(image) : null,
                bottles: [
                  ...Array.from({ length: count }, () => ({ status: "in_cellar" })),
                  { status: "opened" },
                ],
              },
            ]),
            ids,
          );
        },
        async tastings(household: string, ids: readonly string[]) {
          asked.push(["tastings", household, ids]);
          return of(
            world.vintages.map(([id]) => [id, world.tastings.filter((t) => t.vintageId === id)]),
            ids,
          );
        },
      } as unknown as WishCardReads["vintages"],
      insights: {
        async insights(household, ids) {
          asked.push(["insights", household, ids]);
          return of(Object.entries(world.own), ids);
        },
        async texts(household, ids) {
          asked.push(["texts", household, ids]);
          if (world.texts === "unreadable") throw new Error("no such table");
          return of(Object.entries(world.texts), ids);
        },
      },
      sharedProfiles: async (_wineId, language) => {
        languages.push(language);
        return world.shared;
      },
      bottleArt: world.art as unknown as WishCardReads["bottleArt"],
      locale: async () => world.locale,
    },
  } satisfies WishlistDeps;
  return { service: createWishlistService(deps), asked, languages, deps };
}

describe("who may open a wish", () => {
  it("only its own household: another one's is not found, just as one that does not exist, and nothing is read", async () => {
    const { service, asked } = setup();
    const answers = await Promise.all(
      ["x2", "nowhere"].map((id) => service.card(id).catch((error: unknown) => error)),
    );
    expect(answers[0]).toMatchObject({ code: "NOT_FOUND" });
    expect(answers[1]).toEqual(answers[0]);
    expect(asked).toEqual([]);
    expect((await service.card("x1")).wish.id).toBe("x1");
  });

  it("everything beside the wish is asked of that household too", async () => {
    const { service, asked } = setup();
    await service.card("x1");
    expect(asked.map(([what]) => what).sort()).toEqual([
      "insights",
      "tastings",
      "texts",
      "vintages",
    ]);
    for (const [, household, ids] of asked) {
      expect(household).toBe("mine");
      expect(ids).toEqual(["v16"]);
    }
  });

  it("the database is asked for that wish in that household, whatever else the person may see", async () => {
    const filters: Array<[string, unknown]> = [];
    const query = {
      select: () => query,
      update: () => query,
      delete: () => query,
      then: (answer: (rows: { data: never[]; error: null }) => void) =>
        answer({ data: [], error: null }),
      eq: (column: string, value: unknown) => (filters.push([column, value]), query),
      maybeSingle: async () => ({ data: null, error: null }),
    };
    const repo = createWishlistRepository({ from: () => query } as unknown as Db);
    const thatOne = [
      ["household_id", "mine"],
      ["id", "x2"],
    ];
    expect(await repo.get("mine", "x2")).toBeNull();
    expect(filters.splice(0)).toEqual(thatOne);
    // changing and removing it ask the same
    expect(await repo.update("mine", "x2", { note: "changed" })).toBeNull();
    expect(filters.splice(0)).toEqual(thatOne);
    expect(await repo.remove("mine", "x2")).toBe(false);
    expect(filters).toEqual(thatOne);
  });
});

describe("what the card says", () => {
  it("the wine's own facts, the vintages in the cellar now, and how many there are", async () => {
    const { service } = setup({
      vintages: [
        ["nv", null, 1],
        ["v12", 2012, 2],
        ["v16", 2016, 0],
        ["v19", 2019, 1],
      ],
    });
    const card = await service.card("x1");
    expect(card).toMatchObject({
      currency: "EUR",
      wine: { appellation: "Rioja DOCa", grapes: ["Tempranillo", "Graciano"] },
      wish: { inCellar: 4, maxPriceCents: 3000, addedBy: { mine: true } },
    });
    // an opened bottle is not in the cellar: 2016 has no page to go to
    expect(card.vintages).toEqual([
      { vintageId: "v19", year: 2019, count: 1 },
      { vintageId: "v12", year: 2012, count: 2 },
      { vintageId: "nv", year: null, count: 1 },
    ]);
  });

  it("the label photo of the wished vintage, else of the nearest one", async () => {
    const vintages: World["vintages"] = [
      ["v12", 2012, 0, "photo-12"],
      ["v16", 2016, 0],
      ["v19", 2019, 0, "photo-19"],
    ];
    const image = async (year: number | null) =>
      (await setup({ year, vintages }).service.card("x1")).image?.id;
    expect(await image(2012)).toBe("photo-12");
    expect(await image(2016)).toBe("photo-19");
    expect(await image(null)).toBe("photo-19");
  });

  it("what the household said about any vintage of it, newest first, with its year and whose it is", async () => {
    const { service } = setup({
      vintages: [
        ["v12", 2012, 0],
        ["v16", 2016, 0],
      ],
      tastings: [
        tasting("old", "v16", { tastedAt: "2025-01-01T00:00:00Z" }),
        tasting("new", "v12", { userId: "housemate" }),
      ],
    });
    const { tastings } = await service.card("x1");
    expect(tastings.map((t) => [t.id, t.year, t.mine])).toEqual([
      ["new", 2012, false],
      ["old", 2016, true],
    ]);
    const many = Array.from({ length: 30 }, (_, i) => tasting(`t${i}`, "v16"));
    expect((await setup({ tastings: many }).service.card("x1")).tastings).toHaveLength(
      WISH_CARD_TASTINGS,
    );
  });

  it("a wine nobody ever had a vintage of is a card all the same", async () => {
    const { service, asked } = setup({ vintages: [] });
    expect(await service.card("x1")).toMatchObject({
      ...{ vintages: [], tastings: [], profile: null, image: null, art: null },
      wish: { inCellar: 0 },
    });
    expect(asked).toEqual([]);
  });

  it("opens without its bottle picture when the library cannot be read", async () => {
    const { service } = setup({ art: () => Promise.reject(new Error("down")) });
    expect((await service.card("x1")).art).toBeNull();
  });
});

describe("the profile on the card", () => {
  const vintages: World["vintages"] = [
    ["v12", 2012, 0],
    ["v16", 2016, 0],
  ];
  const shared = (year: number | null, output: unknown) => ({
    year,
    output,
    generatedAt: "2026-10-01T00:00:00Z",
  });
  const shown = async (over: Partial<World>) => {
    const { profile: found } = await setup({ vintages, ...over }).service.card("x1");
    return found && [found.year, found.output.summary];
  };

  it("is the one of the wished vintage, else of the nearest, and says of which year it is", async () => {
    const own = { v12: stored(profile("own 2012")), v16: stored(profile("own 2016")) };
    expect(await shown({ own, year: 2012 })).toEqual([2012, "own 2012"]);
    expect(await shown({ own, year: 2017 })).toEqual([2016, "own 2016"]);
    expect(await shown({ own })).toEqual([2016, "own 2016"]);
  });

  it("the household's own goes before the shared one of that year; a shared one of the very year before another", async () => {
    const own = { v12: stored(profile("own 2012")) };
    const both = [shared(2012, profile("shared 2012")), shared(2016, profile("shared 2016"))];
    expect(await shown({ own, shared: both, year: 2012 })).toEqual([2012, "own 2012"]);
    expect(await shown({ own, shared: both, year: 2016 })).toEqual([2016, "shared 2016"]);
  });

  it("a shared one is checked again, and read in the person's language", async () => {
    expect(await shown({ shared: [shared(2016, { summary: "broken" })] })).toBeNull();
    expect(
      await shown({ shared: [shared(2016, profile("unsure", { confidence: "low" }))] }),
    ).toBeNull();
    const dutch = setup({ locale: "nl" });
    await dutch.service.card("x1");
    expect(dutch.languages).toEqual(["nl"]);
  });

  it("is absent when there is none, also when only an own value was kept; that value stays off the card", async () => {
    expect(await shown({ own: { v16: stored(null) } })).toBeNull();
    const card = await setup({ own: { v16: stored(profile("own")) } }).service.card("x1");
    expect(JSON.stringify(card)).not.toContain("4200");
  });
});

describe("the language of the profile on the card", () => {
  const ENGLISH = "This is the second wine of the estate, with depth and a long finish.";
  const DUTCH = "Dit is een krachtige rode wijn met diepte en een lange afdronk uit een warm jaar.";
  const value = { lowCents: 2000, highCents: 3000 } as unknown as InsightOutput["value"];
  const dutch = stored(profile(DUTCH, { value }));
  const text = (summary: string, language = "en"): ProfileText => ({
    language,
    output: profile(summary),
    model: "m",
    generatedAt: "2026-12-05T00:00:00Z",
  });
  const shared = (year: number) => ({
    year,
    output: profile(`Shared: ${ENGLISH}`),
    generatedAt: "2026-10-01T00:00:00Z",
  });
  const shown = async (over: Partial<World>) =>
    (await setup({ year: 2016, own: { v16: dutch }, ...over }).service.card("x1")).profile;

  it("the household's own text in the person's language goes before its main one and before a shared one", async () => {
    const found = await shown({ texts: { v16: [text(ENGLISH)] }, shared: [shared(2016)] });
    expect(found).toMatchObject({
      ...{ year: 2016, language: "en", generatedAt: "2026-12-05T00:00:00Z" },
      // what it is worth is no matter of language: that stays the main one's
      output: { summary: ENGLISH, value },
    });
  });

  it("without one, the shared one in their language goes before the household's in another", async () => {
    const found = await shown({ shared: [shared(2016)] });
    expect(found).toMatchObject({ language: "en", output: { summary: `Shared: ${ENGLISH}` } });
  });

  it("with neither, the household's own is shown as it is, and says its language", async () => {
    expect(await shown({})).toMatchObject({ language: "nl", output: { summary: DUTCH } });
    // whoever reads Dutch has it as their own, also with a shared one there
    expect(await shown({ locale: "nl", shared: [shared(2016)] })).toMatchObject({
      ...{ language: "nl", output: { summary: DUTCH } },
    });
  });

  it("one that is not clear stays before the shared one, and claims no language; a text in theirs goes before it", async () => {
    const own = { v16: stored(profile("Structured.")) };
    const found = await shown({ own, shared: [shared(2016)] });
    expect(found).toMatchObject({ language: null, output: { summary: "Structured." } });
    expect(await shown({ own, texts: { v16: [text(ENGLISH)] } })).toMatchObject({
      ...{ language: "en", output: { summary: ENGLISH } },
    });
  });

  it("the nearest year still decides first: a text of another year does not go before this year's", async () => {
    const found = await shown({
      vintages: [
        ["v12", 2012, 0],
        ["v16", 2016, 0],
      ],
      own: { v12: dutch, v16: dutch },
      texts: { v12: [text(ENGLISH)] },
    });
    expect(found).toMatchObject({ year: 2016, language: "nl" });
  });

  it("opens with what is stored when the texts cannot be read", async () => {
    expect(await shown({ texts: "unreadable" })).toMatchObject({
      ...{ language: "nl", output: { summary: DUTCH } },
    });
  });
});

describe("opening a card costs nothing", () => {
  it("nothing it is given can ask the AI, spend a budget or write", () => {
    const { deps } = setup();
    expect(Object.keys(deps.card).sort()).toEqual([
      "bottleArt",
      "insights",
      "locale",
      "sharedProfiles",
      "vintages",
    ]);
    const services = readFileSync(join(__dirname, "..", "services.ts"), "utf8");
    const at = services.indexOf("createWishlistService({");
    const wiring = services.slice(at, services.indexOf("const scanRepo", at));
    expect(wiring).toContain("sharedProfiles:");
    expect(wiring).not.toMatch(/\bllm\b|spend|limiter|recordUsage|profileWrites|publishShared/);
    const service = readFileSync(join(__dirname, "service.ts"), "utf8");
    expect(service).not.toMatch(/@\/server\/(?:ai|privileged)\//);
  });
});
