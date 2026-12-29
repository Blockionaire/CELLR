import { describe, expect, it, vi } from "vitest";
import {
  estimateDrinkWindow,
  PROFILE_VERSION,
  type InsightOutput,
  type VintageDetail,
} from "@cellr/domain";
import type { LlmProvider } from "@/server/ai";
import { toTasteTastings } from "@/server/taste/service";
import { createInsightsService } from "./service";
import { memorySpendClaims } from "./spend-claims.testkit";
import type { InsightRow, InsightsRepository } from "./types";

vi.mock("server-only", () => ({}));

/**
 * `reuse`: the profile from what already exists, for a batch that checks many wines at once. The whole point is what
 * it does NOT do, so every test counts the model calls, the spends from the allowance and the research claims.
 */
const answer = {
  summary: "Pavillon Rouge, the second wine of Château Margaux.",
  style: "Elegant red",
  grapes: ["Cabernet Sauvignon"],
  tasting: "Cassis.",
  serving_temp_min_c: 16,
  serving_temp_max_c: 18,
  decant_minutes: 60,
  abv_percent: 13.5,
  pairings: ["Lamb"],
  aging: "Ten years.",
  body: 4,
  tannin: 4,
  sweetness: 1,
  acidity: 3,
  flavors: [{ group: "black_fruit", notes: ["Cassis"] }],
  pairing_kinds: ["lamb"],
  drink_from_year: 2024,
  drink_until_year: 2040,
  country_code: "FR",
  region: "Bordeaux",
  appellation: "Margaux",
  confidence: "high",
  evidence: "exact_wine",
  sources: [{ name: "Château Margaux", url: "https://www.chateau-margaux.com/pavillon" }],
};

function world(options: { sharedDown?: boolean; notSetUp?: boolean; saveFails?: boolean } = {}) {
  const rows = new Map<string, InsightRow & { cacheResult?: string }>();
  const shared = new Map<string, { output: InsightOutput; model: string; generatedAt: string }>();
  const counts = { model: 0, spent: 0, claims: 0, usage: 0, saves: 0 };

  function household(id: string, locale = "en") {
    const repo = {
      getInsight: async (h: string, v: string) =>
        options.notSetUp ? null : { row: rows.get(`${h}:${v}`) ?? null },
      listTexts: async () => null,
      saveInsight: async (
        h: string,
        v: string,
        i: { output: InsightOutput; model: string; generatedAt: string; cacheResult?: string },
      ) => {
        counts.saves += 1;
        if (options.saveFails) throw new Error("database unavailable");
        rows.set(`${h}:${v}`, {
          output: i.output,
          model: i.model,
          generatedAt: i.generatedAt,
          myValueCents: null,
          ...(i.cacheResult ? { cacheResult: i.cacheResult } : {}),
        });
        return true;
      },
      getShared: async (v: string, language: string) => {
        if (options.sharedDown) throw new Error("database unavailable");
        return { eligible: v !== "vOwn", profile: shared.get(`${v}:${language}`) ?? null };
      },
      listValuations: async () => [],
      getPriceMiss: async () => null,
      listWindows: async () => [],
    } as unknown as InsightsRepository;
    const llm: LlmProvider = {
      async generateObject(request) {
        counts.model += 1;
        return {
          ok: true as const,
          value: request.parse(answer),
          consulted: ["https://www.chateau-margaux.com/pavillon"],
          usage: {
            model: "research-model",
            tokensIn: 1,
            tokensOut: 1,
            latencyMs: 1,
            webSearchCalls: 1,
          },
        };
      },
    };
    return createInsightsService({
      repo,
      household: async () => ({ id, currency: "EUR" }),
      vintage: async (vintageId) =>
        ({
          vintageId,
          year: 2019,
          averagePriceCents: 4200,
          wine: {
            id: "w1",
            producer: "Château Margaux",
            name: "Pavillon Rouge",
            type: "red",
            region: "Bordeaux",
            countryCode: "FR",
            appellation: "Margaux",
          },
          bottles: [],
        }) as unknown as VintageDetail,
      locale: async () => locale,
      llm,
      spendClaims: memorySpendClaims().claims,
      spend: async () => void (counts.spent += 1),
      recordUsage: async () => void (counts.usage += 1),
      publishShared: async (entry) => {
        shared.set(`${entry.vintageId}:${entry.language}`, {
          output: entry.output,
          model: entry.model,
          generatedAt: entry.generatedAt,
        });
        return true;
      },
      claimShared: async () => {
        counts.claims += 1;
        return { mine: true, token: "t" };
      },
      releaseShared: async () => {},
    });
  }
  const reset = () => Object.assign(counts, { model: 0, spent: 0, claims: 0, usage: 0, saves: 0 });
  return { household, rows, shared, counts, reset };
}

const FREE = { model: 0, spent: 0, claims: 0, usage: 0 };

describe("reuse: a profile from what already exists", () => {
  it("nothing known: answers without a profile, and nothing was asked, spent, claimed or written", async () => {
    const w = world();
    const view = await w.household("A").reuse("v2019");
    expect(view).toMatchObject({ ready: true, insight: null });
    expect(w.counts).toEqual({ ...FREE, saves: 0 });
    expect(w.rows.size).toBe(0);
  });

  it("the household's own profile is given back as it is", async () => {
    const w = world();
    const written = await w.household("A").generate("vOwn");
    w.reset();
    const view = await w.household("A").reuse("vOwn");
    expect(view.insight).toEqual(written.insight);
    expect(w.counts).toEqual({ ...FREE, saves: 0 });
  });

  it("a profile another household had researched is taken over, for free, and kept", async () => {
    const w = world();
    await w.household("A").generate("v2019");
    expect(w.shared.size).toBe(1);
    w.reset();
    const view = await w.household("B").reuse("v2019");
    expect(view.insight?.output.summary).toContain("Pavillon Rouge");
    expect(view.insight?.output.version).toBe(PROFILE_VERSION);
    expect(w.counts).toEqual({ ...FREE, saves: 1 });
    expect(w.rows.get("B:v2019")).toMatchObject({ cacheResult: "hit", model: "research-model" });
    // and from then on it is simply the household's own: the paid call gives it back without paying either
    w.reset();
    await w.household("B").generate("v2019");
    expect(w.counts).toEqual({ ...FREE, saves: 0 });
  });

  it("a shared profile carries no value into the household", async () => {
    const w = world();
    await w.household("A").generate("v2019");
    const view = await w.household("B").reuse("v2019");
    expect(view.insight?.output.value).toBeNull();
  });

  it("only in the person's own language", async () => {
    const w = world();
    await w.household("A", "en").generate("v2019");
    w.reset();
    const view = await w.household("B", "nl").reuse("v2019");
    expect(view.insight).toBeNull();
    expect(w.counts).toEqual({ ...FREE, saves: 0 });
  });

  it("the shared cache down: no profile, no error, nothing spent", async () => {
    const w = world({ sharedDown: true });
    const view = await w.household("A").reuse("v2019");
    expect(view).toMatchObject({ ready: true, insight: null });
    expect(w.counts).toEqual({ ...FREE, saves: 0 });
  });

  it("a shared profile that cannot be kept is not an error: the wine has no profile yet", async () => {
    const w = world();
    await w.household("A").generate("v2019");
    const failing = world({ saveFails: true });
    failing.shared.set("v2019:en", w.shared.get("v2019:en")!);
    const view = await failing.household("B").reuse("v2019");
    expect(view.insight).toBeNull();
    expect(failing.counts).toMatchObject(FREE);
  });

  it("profiles not switched on: says so (ready false) and looks nothing up", async () => {
    const w = world({ notSetUp: true });
    const view = await w.household("A").reuse("v2019");
    expect(view).toMatchObject({ ready: false, insight: null });
    expect(w.counts).toEqual({ ...FREE, saves: 0 });
  });

  it("an older profile is left as it is: upgrading is not a batch's job", async () => {
    const w = world();
    await w.household("A").generate("vOwn");
    const row = w.rows.get("A:vOwn")!;
    // written long ago, without its research: `generate` would research it again (a paid call)
    w.rows.set("A:vOwn", {
      ...row,
      output: { ...row.output!, researched: false },
      generatedAt: "2020-01-01T00:00:00.000Z",
    });
    w.reset();
    const view = await w.household("A").reuse("vOwn");
    expect(view.insight?.generatedAt).toBe("2020-01-01T00:00:00.000Z");
    expect(w.counts).toEqual({ ...FREE, saves: 0 });
    // the contrast, so the test above means something:
    await w.household("A").generate("vOwn");
    expect(w.counts.model).toBeGreaterThan(0);
  });

  it("a vintage the person cannot see is refused before anything is read", async () => {
    const w = world();
    const service = createInsightsService({
      repo: {
        getInsight: async () => {
          throw new Error("must not be read");
        },
      } as unknown as InsightsRepository,
      household: async () => ({ id: "A", currency: "EUR" }),
      vintage: async () => {
        throw new Error("NOT_FOUND");
      },
      locale: async () => "en",
      llm: null,
      spendClaims: memorySpendClaims().claims,
      spend: async () => void (w.counts.spent += 1),
      recordUsage: async () => {},
    });
    await expect(service.reuse("v2019")).rejects.toThrow("NOT_FOUND");
    expect(w.counts.spent).toBe(0);
  });

  it("works where no AI is configured at all (reuse needs none)", async () => {
    const w = world();
    await w.household("A").generate("v2019");
    const row = w.rows.get("A:v2019")!;
    const service = createInsightsService({
      repo: {
        getInsight: async () => ({ row }),
        listTexts: async () => null,
        listValuations: async () => [],
        getPriceMiss: async () => null,
      } as unknown as InsightsRepository,
      household: async () => ({ id: "A", currency: "EUR" }),
      vintage: async () =>
        ({ year: 2019, wine: { countryCode: "FR" } }) as unknown as VintageDetail,
      locale: async () => "en",
      llm: null,
      spendClaims: memorySpendClaims().claims,
      spend: async () => {},
      recordUsage: async () => {},
    });
    expect((await service.reuse("v2019")).insight).not.toBeNull();
  });
});

/**
 * A wine without a profile (not written yet, waiting in a batch's queue, or failed) must be an ordinary wine for
 * everything that reads profiles: each reader below takes "no row" as "not known" and goes on.
 */
describe("a wine that has no profile yet", () => {
  it("the wine page gets a plain 'none yet' (the button), never an error or a pending state", async () => {
    const view = await world().household("A").get("v2019");
    expect(view).toMatchObject({ ready: true, insight: null, valuation: null, myValueCents: null });
  });

  it("the cellar and stats get no AI drinking window for it, and fall back to the table", async () => {
    const windows = await world().household("A").windows();
    expect(windows.get("v2019")).toBeUndefined();
    const estimated = estimateDrinkWindow({
      year: 2019,
      type: "red",
      region: "Bordeaux",
      countryCode: "FR",
      appellation: "Margaux",
      aiWindow: windows.get("v2019") ?? null,
    } as Parameters<typeof estimateDrinkWindow>[0]);
    expect(estimated).not.toBeNull();
    expect(estimated?.source).not.toBe("ai");
  });

  it("the taste profile counts its tasting, only without grapes and structure from a profile", () => {
    const [tasting] = toTasteTastings(
      [
        {
          wineId: "w1",
          vintageId: "v2019",
          producer: "Château Margaux",
          wineName: "Pavillon Rouge",
          year: 2019,
          type: "red",
          region: "Bordeaux",
          appellation: "Margaux",
          score: 92,
          curatedGrapes: [],
        } as unknown as Parameters<typeof toTasteTastings>[0][number],
      ],
      new Map(),
    );
    expect(tasting).toMatchObject({ vintageId: "v2019", score: 92, grapes: [], structure: null });
  });
});
