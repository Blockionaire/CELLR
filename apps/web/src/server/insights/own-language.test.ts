import { describe, expect, it } from "vitest";
import {
  InsightOutputSchema,
  PROFILE_VERSION,
  type InsightOutput,
  type Locale,
  type VintageDetail,
} from "@cellr/domain";
import type { LlmProvider } from "@/server/ai";
import type { GenerateObjectRequest } from "@/server/ai/types";
import { createInsightsService } from "./service";
import { memorySpendClaims } from "./spend-claims.testkit";
import type { InsightRow, InsightsRepository } from "./types";

const WORDS: Record<Locale, { summary: string; tasting: string; notes: string }> = {
  en: {
    summary: "This is the second wine of the estate, with depth and a long finish.",
    tasting: "Cassis and cedar, with firm tannins that need the time.",
    notes: "blackcurrant",
  },
  nl: {
    summary: "Dit is een krachtige rode wijn met diepte en een lange afdronk.",
    tasting: "Cassis en cederhout, met stevige tannines uit een warm jaar.",
    notes: "zwarte bes",
  },
};

const profile = (language: Locale, over: Partial<InsightOutput> = {}): InsightOutput =>
  InsightOutputSchema.parse({
    ...WORDS[language],
    style: "",
    grapes: ["Merlot"],
    serving: null,
    decantMinutes: null,
    pairings: [],
    aging: "",
    flavors: [{ group: "black_fruit", notes: [WORDS[language].notes] }],
    version: PROFILE_VERSION,
    confidence: "high",
    evidence: "exact_wine",
    researched: true,
    sources: [{ name: "Estate", url: "https://estate.example/wine" }],
    ...over,
  });

/** What the model answers, in the language it was asked for. */
const answer = (language: Locale) => ({
  ...WORDS[language],
  style: "",
  grapes: ["Merlot"],
  serving_temp_min_c: null,
  serving_temp_max_c: null,
  decant_minutes: null,
  abv_percent: null,
  drink_from_year: null,
  drink_until_year: null,
  pairings: [],
  aging: "",
  body: null,
  tannin: null,
  sweetness: null,
  acidity: null,
  flavors: [],
  pairing_kinds: [],
  country_code: null,
  region: null,
  appellation: null,
  confidence: "high",
  evidence: "exact_wine",
  sources: [],
});

/** One household with one wine whose stored profile is in `stored`. */
function cellar({
  stored,
  shared = {},
  alone = true,
}: {
  stored: InsightOutput | null;
  shared?: Partial<Record<Locale, InsightOutput>>;
  alone?: boolean | "unknown" | (() => boolean);
}) {
  const at = "2026-12-01T10:00:00.000Z";
  let row: InsightRow | null = stored
    ? { output: stored, model: "m", generatedAt: at, myValueCents: null }
    : null;
  const calls: GenerateObjectRequest<unknown>[] = [];
  const saves: InsightOutput[] = [];
  let spent = 0;
  const repo = {
    getInsight: async () => ({ row }),
    saveInsight: async (_h: string, _v: string, i: InsightRow) => {
      row = { ...i, myValueCents: null };
      saves.push(i.output!);
      return true;
    },
    getShared: async (_v: string, language: Locale) => {
      const output = shared[language];
      return {
        eligible: false,
        profile: output ? { output, model: "shared", generatedAt: at } : null,
      };
    },
    listValuations: async () => [],
    getPriceMiss: async () => null,
  } as unknown as InsightsRepository;
  const llm = {
    generateObject: async (request: GenerateObjectRequest<unknown>) => {
      calls.push(request);
      const asked: Locale = request.user.includes("Language: Dutch") ? "nl" : "en";
      return {
        ok: true as const,
        value: request.parse(answer(asked)),
        consulted: [],
        usage: { model: "m2", tokensIn: 1, tokensOut: 1, latencyMs: 1, webSearchCalls: 1 },
      };
    },
  } as unknown as LlmProvider;
  /** What a member of this household uses, who reads CELLR in `locale`. */
  const reads = (locale: Locale) =>
    createInsightsService({
      repo,
      household: async () => ({ id: "h1", currency: "EUR" }),
      vintage: async () =>
        ({
          vintageId: "v1",
          year: 2015,
          wine: { id: "w", producer: "P", name: "N", type: "red", region: null, countryCode: null },
          bottles: [],
        }) as unknown as VintageDetail,
      locale: async () => locale,
      alone: async () => {
        if (alone === "unknown") throw new Error("database unavailable");
        return typeof alone === "function" ? alone() : alone;
      },
      llm,
      spendClaims: memorySpendClaims().claims,
      spend: async () => void (spent += 1),
      recordUsage: async () => {},
      sleep: async () => {},
    });
  return { reads, calls, saves, spent: () => spent, stored: () => row?.output ?? null };
}

describe("a stored profile in another language than the person's", () => {
  it("in the person's own language nothing is different", async () => {
    const { reads } = cellar({ stored: profile("en") });
    const { insight } = await reads("en").get("v1");
    expect(insight).toMatchObject({ language: "en", output: { summary: WORDS.en.summary } });
    expect(insight?.rewriteIn).toBeUndefined();
  });

  it("the shared profile in theirs is shown, for free, and the household's own stays as it was", async () => {
    const w = cellar({ stored: profile("nl"), shared: { en: profile("en") }, alone: false });
    const { insight } = await w.reads("en").get("v1");
    expect(insight).toMatchObject({
      language: "en",
      rewriteIn: null,
      output: { summary: WORDS.en.summary, flavors: [{ notes: ["blackcurrant"] }] },
    });
    expect(w.saves).toEqual([]);
    expect(w.calls).toHaveLength(0);
    // the other member keeps reading Dutch: each their own
    expect((await w.reads("nl").get("v1")).insight).toMatchObject({
      language: "nl",
      output: { summary: WORDS.nl.summary },
    });
  });

  it("without a shared one it is shown as it is, says its language, and can be written again", async () => {
    const w = cellar({ stored: profile("nl") });
    expect((await w.reads("en").get("v1")).insight).toMatchObject({
      language: "nl",
      rewriteIn: "en",
      output: { summary: WORDS.nl.summary },
    });
    expect(w.spent()).toBe(0);
  });

  it("written again only when they ask for that: one counted call, and then it is theirs", async () => {
    const w = cellar({ stored: profile("nl") });
    // what every other ask does (an older app, a batch, a wine added again): a current profile is given back
    await w.reads("en").generate("v1");
    await w.reads("en").reuse("v1");
    await w.reads("en").generate("v1", { automatic: true });
    await w.reads("en").generate("v1", { automatic: true, rewriteIn: "en" });
    expect(w.calls).toHaveLength(0);

    const { insight } = await w.reads("en").generate("v1", { rewriteIn: "en" });
    expect(w.calls).toHaveLength(1);
    expect(w.spent()).toBe(1);
    expect(w.calls[0]!.user).toContain("Language: English");
    expect(insight).toMatchObject({ language: "en", output: { summary: WORDS.en.summary } });
    // tapped twice: it is in their language now, so nothing is paid again
    await w.reads("en").generate("v1", { rewriteIn: "en" });
    expect(w.calls).toHaveLength(1);
  });

  it("a language that is not theirs any more is not written", async () => {
    const w = cellar({ stored: profile("nl") });
    await w.reads("nl").generate("v1", { rewriteIn: "en" });
    expect(w.calls).toHaveLength(0);
  });

  it.each([false, "unknown"] as const)(
    "somebody else may read it (alone: %s): not offered, and an ask changes nothing",
    async (alone) => {
      const w = cellar({ stored: profile("nl"), alone });
      expect((await w.reads("en").get("v1")).insight?.rewriteIn).toBeNull();
      await w.reads("en").generate("v1", { rewriteIn: "en" });
      expect(w.calls).toHaveLength(0);
      expect(w.stored()).toEqual(profile("nl"));
    },
  );

  it("somebody joined while it was written: the household's text stays, and the reader gets the new one", async () => {
    let asked = 0;
    // alone when the page is opened for it, and no longer when the answer is there
    const w = cellar({ stored: profile("nl"), alone: () => (asked += 1) === 1 });
    const { insight } = await w.reads("en").generate("v1", { rewriteIn: "en" });
    expect(w.calls).toHaveLength(1);
    expect(insight).toMatchObject({
      language: "en",
      rewriteIn: null,
      output: { summary: WORDS.en.summary },
    });
    expect(w.saves).toEqual([]);
    expect(w.stored()).toEqual(profile("nl"));
  });

  it("and so with a shared one that came meanwhile: shown, not stored", async () => {
    let asked = 0;
    const w = cellar({
      stored: profile("nl"),
      shared: { en: profile("en") },
      alone: () => (asked += 1) === 1,
    });
    const { insight } = await w.reads("en").generate("v1", { rewriteIn: "en" });
    expect(insight).toMatchObject({ language: "en", output: { summary: WORDS.en.summary } });
    expect(w.calls).toHaveLength(0);
    expect(w.saves).toEqual([]);
  });

  it("an older profile is filled in in the language it is in, never two in one text", async () => {
    const w = cellar({ stored: profile("nl", { version: 1, flavors: [] }) });
    await w.reads("en").generate("v1");
    expect(w.calls[0]!.user).toContain("Language: Dutch");
    expect(w.stored()?.summary).toBe(WORDS.nl.summary);
  });

  it("a text whose language is not clear is left alone", async () => {
    const w = cellar({ stored: profile("nl", { summary: "Cassis, cedar.", tasting: "Merlot." }) });
    const { insight } = await w.reads("en").get("v1");
    expect(insight?.language).toBeNull();
    expect(insight?.rewriteIn).toBeUndefined();
  });
});
