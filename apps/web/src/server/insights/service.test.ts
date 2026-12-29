import { describe, expect, it, vi } from "vitest";
import {
  DomainError,
  ERROR_MESSAGES,
  InsightOutputSchema,
  PROFILE_VERSION,
  type Valuation,
  type VintageDetail,
} from "@cellr/domain";
import type { AiResult, LlmProvider } from "@/server/ai";
import { planCall } from "@/server/ai/models";
import { estimateCost } from "@/server/ai/pricing";
import {
  VALUATION_VERSION,
  valuationQuestion,
  type ValuationFacts,
} from "@/server/ai/prompts/valuation";
import type { PriceLookupCount } from "@/server/privileged/price-lookups";
import { createInsightsService, type InsightsDeps, PAID_CALL_MS, toInsightView } from "./service";
import { memorySpendClaims } from "./spend-claims.testkit";
import type { InsightRow, InsightsRepository, StoredPriceMiss } from "./types";

vi.mock("server-only", () => ({}));

const usage = { model: "test-model", tokensIn: 10, tokensOut: 20, latencyMs: 5 };
const raw = {
  summary: "A ripe red.",
  style: "Full-bodied red",
  grapes: ["Merlot"],
  tasting: "Plum.",
  serving_temp_min_c: 16,
  serving_temp_max_c: 18,
  decant_minutes: 30,
  abv_percent: 13.5,
  pairings: ["Lamb"],
  aging: "A decade.",
  body: 4,
  tannin: 4,
  sweetness: 1,
  acidity: 3,
  flavors: [{ group: "black_fruit" as const, notes: ["Plum"] }],
  pairing_kinds: ["lamb" as const],
  drink_from_year: 2020,
  drink_until_year: 2035,
  country_code: "FR",
  region: "Bordeaux",
  appellation: "Pauillac",
  confidence: "medium" as const,
  evidence: "producer" as const,
  sources: [] as Array<{ name: string; url: string }>,
};

const detail = {
  vintageId: "v1",
  year: 2015,
  averagePriceCents: 3000,
  wine: {
    id: "w1",
    producer: "Margaux",
    name: "Pavillon",
    type: "red",
    region: "Bordeaux",
    countryCode: "FR",
    appellation: null,
  },
  bottles: [{ id: "b1" }, { id: "b2" }],
} as unknown as VintageDetail;

/** What is asked about `detail`, and its fingerprint. */
const facts: Omit<ValuationFacts, "language"> = {
  producer: "Margaux",
  wine: "Pavillon",
  year: 2015,
  region: "Bordeaux",
  country: "FR",
  currency: "EUR",
};
const question = valuationQuestion(facts);

function setup(
  over: Partial<InsightsDeps> = {},
  answer: AiResult<unknown> = { ok: true, value: raw, usage },
) {
  const saved: unknown[] = [];
  const repo: InsightsRepository = {
    getInsight: vi.fn(async () => ({ row: null }) as { row: null } | null),
    saveInsight: vi.fn(async (_h, _v, i) => (saved.push(i), true)),
    listTexts: vi.fn(async () => null),
    saveText: vi.fn(async () => false),
    saveMyValue: vi.fn(async () => true),
    listValues: vi.fn(async () => []),
    listPriced: vi.fn(async () => ({ valued: [], unsure: [], missed: [] })),
    listWindows: vi.fn(async () => []),
    listForCellar: vi.fn(async () => null),
    reservedBottles: vi.fn(async () => []),
    listExtras: vi.fn(async () => []),
    saveExtras: vi.fn(async () => true),
    reminders: vi.fn(async () => []),
    listValuations: vi.fn(async () => [] as Valuation[] | null),
    addValuation: vi.fn(async () => true),
    getPriceMiss: vi.fn(async () => null as StoredPriceMiss | null),
    savePriceMiss: vi.fn(async () => true),
    allValuations: vi.fn(async () => []),
    listOwnValues: vi.fn(async () => new Map<string, number>()),
    getShared: vi.fn(async () => ({ eligible: false, profile: null })),
  };
  const llm: LlmProvider = {
    // A web-search request that comes back has run a search, unless the answer says otherwise.
    generateObject: vi.fn(async (req) =>
      answer.ok
        ? {
            ...answer,
            value: req.parse(answer.value),
            usage: req.webSearch ? { webSearchCalls: 1, ...answer.usage } : answer.usage,
          }
        : answer,
    ) as LlmProvider["generateObject"],
  };
  const recorded: string[] = [];
  const counted: PriceLookupCount[] = [];
  const service = createInsightsService({
    repo,
    household: async () => ({ id: "h1", currency: "EUR" }),
    vintage: async () => detail,
    locale: async () => "nl",
    llm,
    spendClaims: memorySpendClaims().claims,
    spend: async () => {},
    now: () => new Date("2026-12-20T12:00:00Z"),
    recordUsage: async (e) => void recorded.push(e.status),
    countPriceLookup: (c) => void counted.push(c),
    today: () => "2026-12-20",
    ...over,
  });
  return { service, repo, llm, saved, recorded, counted };
}

const storedProfile = (
  version: number,
  confidence: "low" | "medium" | "high" = "high",
  researched = version >= PROFILE_VERSION,
) =>
  InsightOutputSchema.parse({
    researched,
    summary: "The words the person read first.",
    style: "Full",
    grapes: ["Merlot"],
    tasting: "Plum.",
    serving: null,
    decantMinutes: 30,
    pairings: ["Lamb"],
    aging: "A decade.",
    confidence,
    version,
  });

describe("a profile stays as it was written", () => {
  it("a complete profile is given back as it is, without asking the AI", async () => {
    const base = setup();
    const getInsight = vi.fn(async () => ({
      row: {
        output: storedProfile(PROFILE_VERSION),
        model: "m",
        generatedAt: "2026-01-01",
        myValueCents: null,
      },
    }));
    const s = setup({ repo: { ...base.repo, getInsight } });
    const view = await s.service.generate("v1");
    expect(view.insight?.output.summary).toBe("The words the person read first.");
    expect(s.llm.generateObject).not.toHaveBeenCalled();
    expect(base.saved).toHaveLength(0);
  });

  it("an older generic profile that was not sure of itself is written again, once, from research", async () => {
    const base = setup();
    const getInsight = vi.fn(async () => ({
      row: {
        output: storedProfile(5, "low"),
        model: "m",
        generatedAt: "2026-01-01",
        myValueCents: null,
      },
    }));
    const s = setup({ repo: { ...base.repo, getInsight, saveInsight: base.repo.saveInsight } });
    await s.service.generate("v1");
    expect(base.saved[0]).toMatchObject({
      output: { summary: "A ripe red.", version: PROFILE_VERSION, evidence: "producer" },
    });
    expect(vi.mocked(s.llm.generateObject).mock.calls[0]![0]).toMatchObject({
      task: "wine_insight",
      webSearch: true,
      maxSearches: 2,
    });
  });

  it("an older profile is only filled in: its words stay", async () => {
    const base = setup();
    const getInsight = vi.fn(async () => ({
      row: { output: storedProfile(1), model: "m", generatedAt: "2026-01-01", myValueCents: null },
    }));
    const s = setup({ repo: { ...base.repo, getInsight, saveInsight: base.repo.saveInsight } });
    await s.service.generate("v1");
    expect(base.saved).toHaveLength(1);
    expect(base.saved[0]).toMatchObject({
      output: {
        summary: "The words the person read first.",
        decantMinutes: 30,
        structure: { body: 4 },
        version: PROFILE_VERSION,
      },
    });
  });
});

describe("research for a profile", () => {
  const stored = (output: ReturnType<typeof storedProfile>, generatedAt = "2026-01-01") =>
    vi.fn(async () => ({ row: { output, model: "m", generatedAt, myValueCents: null } }));

  it("must search; a new profile whose search failed is written without it, marked not researched", async () => {
    const answers = [
      { ok: false, kind: "timeout", usage } as const,
      { ok: true, value: raw, usage } as const,
    ];
    const base = setup();
    const llm: LlmProvider = {
      generateObject: vi.fn(async (req) => {
        const a = answers.shift()!;
        return a.ok ? { ...a, value: req.parse(a.value) } : a;
      }) as LlmProvider["generateObject"],
    };
    const s = setup({ llm, repo: base.repo });
    await s.service.generate("v1");
    const calls = vi.mocked(llm.generateObject).mock.calls.map((c) => c[0]);
    expect(calls[0]).toMatchObject({ webSearch: true, requireSearch: true, maxSearches: 2 });
    expect(calls[1]!.webSearch).toBeUndefined();
    expect(base.saved[0]).toMatchObject({ output: { researched: false, sources: [] } });
    expect(s.recorded).toEqual(["timeout", "ok"]);
  });

  it("an answer that came back without any search counts as not researched", async () => {
    const llm: LlmProvider = {
      generateObject: vi.fn(async (req) => ({
        ok: true as const,
        value: req.parse({ ...raw, evidence: "exact_wine", confidence: "high" }),
        usage: { ...usage, webSearchCalls: 0 },
        consulted: [],
      })) as LlmProvider["generateObject"],
    };
    const base = setup();
    await setup({ llm, repo: base.repo }).service.generate("v1");
    expect(base.saved[0]).toMatchObject({
      output: { researched: false, evidence: "producer", confidence: "medium" },
    });
  });

  it("a search that ran but found nothing exact is final; it is not researched again", async () => {
    const base = setup();
    await base.service.generate("v1");
    expect(base.saved[0]).toMatchObject({ output: { researched: true, evidence: "producer" } });
    const done = setup({
      repo: { ...base.repo, getInsight: stored(storedProfile(PROFILE_VERSION, "medium", true)) },
    });
    await done.service.generate("v1");
    expect(done.llm.generateObject).not.toHaveBeenCalled();
  });

  it("rewriting an existing profile: a failed search keeps the old one as it is", async () => {
    const base = setup({}, { ok: false, kind: "timeout", usage });
    const s = setup(
      { repo: { ...base.repo, getInsight: stored(storedProfile(5, "low")) } },
      { ok: false, kind: "timeout", usage },
    );
    await expect(s.service.generate("v1")).rejects.toMatchObject({ code: "AI_UNAVAILABLE" });
    expect(s.llm.generateObject).toHaveBeenCalledTimes(1); // no generic fallback
    expect(base.saved).toHaveLength(0);
  });

  it("a profile written without its search may research again a day later, explicitly", async () => {
    const base = setup();
    const unresearched = storedProfile(PROFILE_VERSION, "medium", false);
    const soon = setup({
      repo: { ...base.repo, getInsight: stored(unresearched, "2026-12-20T06:00:00Z") },
    });
    await soon.service.generate("v1");
    expect(soon.llm.generateObject).not.toHaveBeenCalled();
    const later = setup({ repo: { ...base.repo, getInsight: stored(unresearched, "2026-12-18") } });
    await later.service.generate("v1");
    expect(base.saved[0]).toMatchObject({ output: { researched: true, summary: "A ripe red." } });
  });

  it("origin is filled in only from the checked profile, never a loud style estimate", async () => {
    const fillWine = vi.fn(async () => ({}));
    await setup(
      { fillWine },
      { ok: true, value: { ...raw, confidence: "high", evidence: "style_estimate" }, usage },
    ).service.generate("v1");
    expect(fillWine).not.toHaveBeenCalled();
  });
});

describe("what a bottle is worth", () => {
  const offer = (url: string, price: number) => ({
    name: "Shop",
    url,
    price,
    vintage: 2015,
    bottle_ml: 750,
    same_wine: true,
  });
  const found = {
    basis: "Two shops.",
    sources: [offer("https://shop.example/w", 40), offer("https://cave.example/w", 60)],
  };
  const answer = (consulted: string[], sources: unknown[] = found.sources) =>
    ({ ok: true, value: { ...found, sources }, usage, consulted }) as AiResult<unknown>;
  const NO_PRICE = "No price with a trustworthy source was found.";
  const missed = (lookedUpAt: string, asked = question) => ({
    repo: {
      ...setup().repo,
      getPriceMiss: vi.fn(async () => ({ lookedUpAt, otherVintages: null, question: asked })),
    },
  });

  it("is looked up on the web, kept with its real sources, and accounted for", async () => {
    const s = setup(
      {},
      answer(["https://shop.example/w?utm_source=openai", "https://www.cave.example/w"]),
    );
    await s.service.valuate("v1");
    expect(s.repo.addValuation).toHaveBeenCalledWith(
      "h1",
      "v1",
      {
        lowCents: 4000,
        highCents: 6000,
        currency: "EUR",
        basis: "Two shops.",
        sources: [
          { name: "Shop", url: "https://shop.example/w" },
          { name: "Shop", url: "https://cave.example/w" },
        ],
      },
      "test-model",
    );
    const call = vi.mocked(s.llm.generateObject).mock.calls[0]![0];
    expect(call).toMatchObject({
      task: "wine_valuation",
      webSearch: true,
      maxSearches: 4,
      maxOutputTokens: 700,
      timeoutMs: PAID_CALL_MS.valuation,
    });
    expect(s.recorded).toEqual(["ok"]);
    expect(s.repo.savePriceMiss).not.toHaveBeenCalled();
    // words and numbers: no wine, page, price, person or household
    expect(s.counted).toEqual([
      { outcome: "value", reason: null, vintageGiven: true, searches: 1, sources: 2 },
    ]);
  });

  it("no completed search, or none that reported a page: a failure, booked as one, not a wine without a price", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const none: Array<{ consulted?: string[] }> = [{}, { consulted: [] }];
    for (const searched of none) {
      const s = setup({}, { ok: true, value: found, usage, ...searched });
      await expect(s.service.valuate("v1")).rejects.toMatchObject({ code: "AI_UNAVAILABLE" });
      expect(s.recorded).toEqual(["invalid_output"]);
      // no wait, and counted as what it is
      expect(s.repo.savePriceMiss).not.toHaveBeenCalled();
      expect(s.counted).toMatchObject([{ outcome: "failed", reason: "no_search", sources: 0 }]);
    }
    expect(warn).toHaveBeenCalledTimes(2);
    warn.mockRestore();
  });

  it("a call that times out or is cut off is paid once: the press ends there", async () => {
    for (const kind of ["timeout", "invalid"] as const) {
      const s = setup({}, { ok: false, kind, usage });
      await expect(s.service.valuate("v1")).rejects.toMatchObject({ code: "AI_UNAVAILABLE" });
      expect(s.llm.generateObject).toHaveBeenCalledTimes(1);
    }
  });

  it("what is held for one lookup covers the dearest of the 30 that were measured", async () => {
    const s = setup({}, answer(["https://shop.example/w"]));
    await s.service.valuate("v1");
    const call = vi.mocked(s.llm.generateObject).mock.calls[0]![0];
    const { model, maxOutputTokens } = planCall(
      {
        visionModel: "gpt-6-luna",
        chatModel: "gpt-6-luna",
        adviceModel: "gpt-6-luna",
        reasoningEffort: "none",
      },
      call,
    );
    const held = estimateCost({
      model,
      promptChars: call.system.length + call.user.length,
      images: 0,
      maxOutputTokens,
      webSearch: true,
      searches: call.maxSearches!,
    });
    // micro-USD; the room for long pages (../ai/pricing.ts) keeps a quarter free above it, not 3%
    expect(held).toBeGreaterThan(1.25 * 47_985);
  });

  it("a page without a bottle size is kept as such", async () => {
    const page = { ...offer("https://shop.example/w", 40), bottle_ml: null };
    const s = setup(
      {},
      {
        ok: true,
        value: { ...found, sources: [page] },
        usage,
        consulted: [page.url],
      },
    );
    await s.service.valuate("v1");
    expect(s.repo.addValuation).toHaveBeenCalledWith(
      "h1",
      "v1",
      expect.objectContaining({
        sources: [{ name: "Shop", url: page.url, sizeUnknown: true }],
      }),
      "test-model",
    );
  });

  it("without a page the search really opened, nothing is kept", async () => {
    // Same site, another page: not enough.
    const s = setup({}, answer(["https://elsewhere.example/", "https://shop.example/other"]));
    await expect(s.service.valuate("v1")).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(s.repo.addValuation).not.toHaveBeenCalled();
    expect(s.repo.savePriceMiss).toHaveBeenCalledWith("h1", "v1", {
      question,
      otherVintages: null,
    });
    expect(s.counted).toEqual([
      { outcome: "none", reason: "not_opened", vintageGiven: true, searches: 1, sources: 2 },
    ]);
  });

  it("only other vintages: kept as an indication with the miss, never as a value", async () => {
    const other = { ...found.sources[0]!, price: 18, vintage: 2019 };
    const s = setup({}, answer(["https://shop.example/w"], [other]));
    await expect(s.service.valuate("v1")).rejects.toMatchObject({
      code: "NOT_FOUND",
      message: NO_PRICE,
    });
    expect(s.repo.addValuation).not.toHaveBeenCalled();
    expect(s.repo.savePriceMiss).toHaveBeenCalledWith("h1", "v1", {
      question,
      otherVintages: {
        cents: 1800,
        currency: "EUR",
        fromYear: 2019,
        toYear: 2019,
        sources: [{ name: "Shop", url: "https://shop.example/w" }],
      },
    });
    expect(s.counted[0]).toMatchObject({ outcome: "other_vintages", reason: "other_vintage" });
  });

  it("a count that fails changes nothing about the lookup", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const countPriceLookup = () => {
      throw new Error("outside a request");
    };
    const s = setup({ countPriceLookup }, answer(["https://shop.example/w"]));
    await s.service.valuate("v1");
    expect(s.repo.addValuation).toHaveBeenCalledOnce();
    log.mockRestore();
  });

  it("a miss that cannot be kept is still told as no price", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const s = setup({}, answer(["https://elsewhere.example/"]));
    vi.mocked(s.repo.savePriceMiss).mockRejectedValueOnce(new Error("database unavailable"));
    await expect(s.service.valuate("v1")).rejects.toMatchObject({ message: NO_PRICE });
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });

  it("a failed call is no miss: another error, nothing kept, and it may be tried again at once", async () => {
    const failed = (kind: "timeout" | "consent", more = {}) =>
      ({ ok: false, kind, usage: { ...usage, ...more } }) as AiResult<unknown>;
    const s = setup({}, failed("timeout"));
    await expect(s.service.valuate("v1")).rejects.toMatchObject({ code: "AI_UNAVAILABLE" });
    expect(s.repo.savePriceMiss).not.toHaveBeenCalled();
    expect(s.counted).toEqual([
      { outcome: "failed", reason: "timeout", vintageGiven: true, searches: 0, sources: 0 },
    ]);
    // nothing was sent: no lookup to count
    const unsent = setup({}, failed("consent", { notSent: true }));
    await expect(unsent.service.valuate("v1")).rejects.toMatchObject({ code: "CONSENT_REQUIRED" });
    expect(unsent.counted).toEqual([]);
  });

  it("after a miss nothing is paid for two weeks, and the page says since and until when", async () => {
    const recent = setup(missed("2026-12-10T00:00:00Z"), answer(["https://shop.example/w"]));
    await expect(recent.service.valuate("v1")).rejects.toMatchObject({ code: "CONFLICT" });
    expect(recent.llm.generateObject).not.toHaveBeenCalled();
    const view = await recent.service.get("v1");
    expect(view).toMatchObject({ valuation: null, nextValuationAt: "2026-12-25T00:00:00.000Z" });
    expect(view.priceMiss).toEqual({ lookedUpAt: "2026-12-10T00:00:00Z", otherVintages: null });
    const old = setup(missed("2026-12-01T00:00:00Z"), answer(["https://shop.example/w"]));
    await old.service.valuate("v1");
    expect(old.llm.generateObject).toHaveBeenCalledOnce();
  });

  it("a corrected wine is another question: a person may look it up at once, nothing does so by itself", async () => {
    // Not a year: the bottles then go to another vintage, and the miss stays with the one it is about.
    const corrected: Partial<ValuationFacts>[] = [
      { producer: "Palmer" },
      { wine: "Alter Ego" },
      { region: "Margaux" },
      { country: "IT" },
      { currency: "SEK" },
    ];
    for (const change of corrected) {
      const before = valuationQuestion({ ...facts, ...change });
      expect(before, JSON.stringify(change)).not.toBe(question);
      const s = setup(missed("2026-12-19T00:00:00Z", before), answer(["https://shop.example/w"]));
      expect(await s.service.get("v1")).toMatchObject({ priceMiss: null, nextValuationAt: null });
      await expect(s.service.valuate("v1", { automatic: true })).rejects.toMatchObject({
        code: "CONFLICT",
      });
      expect(s.llm.generateObject).not.toHaveBeenCalled();
      await s.service.valuate("v1");
      expect(s.llm.generateObject).toHaveBeenCalledOnce();
    }
  });

  it("a profile that fills in the region or country starts no second paid look-up; two weeks later one may", async () => {
    const before = valuationQuestion({ ...facts, region: null, country: null });
    const at = async (lookedUpAt: string) => {
      const s = setup(missed(lookedUpAt, before), answer(["https://shop.example/w"]));
      const asked = await s.service.valuate("v1", { automatic: true }).then(
        () => "asked",
        (e: DomainError) => e.code,
      );
      return [asked, vi.mocked(s.llm.generateObject).mock.calls.length];
    };
    // now is 2026-12-20T12:00Z
    expect(await at("2026-12-06T12:01:00Z")).toEqual(["CONFLICT", 0]);
    expect(await at("2026-12-06T12:00:00Z")).toEqual(["asked", 1]);
  });

  it("so is the same wine asked by a better version of the search; the fingerprint names nothing", async () => {
    expect(question).toMatch(/^[0-9a-f]{64}$/);
    const { createHash } = await import("node:crypto");
    const of = (version: string) =>
      createHash("sha256")
        .update(JSON.stringify([version, "Margaux", "Pavillon", 2015, "Bordeaux", "FR", "EUR"]))
        .digest("hex");
    expect(of(VALUATION_VERSION)).toBe(question);
    expect(of("wine_valuation@v0")).not.toBe(question);
  });

  it("whether there is a miss cannot be read: an error, and nothing is paid", async () => {
    const s = setup({}, answer(["https://shop.example/w"]));
    vi.mocked(s.repo.getPriceMiss).mockRejectedValue(new DomainError("INTERNAL"));
    await expect(s.service.valuate("v1")).rejects.toMatchObject({ code: "INTERNAL" });
    expect(s.llm.generateObject).not.toHaveBeenCalled();
  });

  it("a miss from before the latest value is not shown and does not count", async () => {
    const over = missed("2026-10-01T00:00:00Z");
    const value: Valuation = {
      lowCents: 1000,
      highCents: 1000,
      currency: "EUR",
      basis: "",
      sources: [],
      valuedAt: "2026-11-10T00:00:00Z",
    };
    const s = setup({ repo: { ...over.repo, listValuations: vi.fn(async () => [value]) } });
    expect(await s.service.get("v1")).toMatchObject({ priceMiss: null, nextValuationAt: null });
  });

  it("a valuation that cannot be kept is an error, not a value shown as kept", async () => {
    const s = setup({}, answer(["https://shop.example/w"]));
    vi.mocked(s.repo.addValuation).mockResolvedValueOnce(false);
    await expect(s.service.valuate("v1")).rejects.toMatchObject({ code: "INTERNAL" });
  });

  it("at most once a month", async () => {
    const base = setup({}, answer(["https://shop.example/w"]));
    const recent: Valuation = {
      lowCents: 1,
      highCents: 2,
      currency: "EUR",
      basis: "",
      sources: [],
      valuedAt: "2026-12-01T00:00:00Z",
    };
    const s = setup(
      { repo: { ...base.repo, listValuations: vi.fn(async () => [recent]) } },
      answer(["https://shop.example/w"]),
    );
    // no English sentence with a raw date: the code's own text, which every client has in both languages
    await expect(s.service.valuate("v1")).rejects.toMatchObject({
      code: "CONFLICT",
      message: ERROR_MESSAGES.CONFLICT,
    });
    expect(s.llm.generateObject).not.toHaveBeenCalled();
  });

  it("needs the database step first", async () => {
    const base = setup();
    const s = setup({ repo: { ...base.repo, listValuations: vi.fn(async () => null) } });
    await expect(s.service.valuate("v1")).rejects.toMatchObject({ code: "INTERNAL" });
  });

  it("draws its history in one currency: the latest value's, never SEK and EUR on one line", async () => {
    const base = setup();
    const at = (valuedAt: string, currency: string, cents: number): Valuation => ({
      lowCents: cents,
      highCents: cents,
      currency,
      basis: "",
      sources: [],
      valuedAt,
    });
    const s = setup({
      repo: {
        ...base.repo,
        listValuations: vi.fn(async () => [
          at("2026-09-01T00:00:00Z", "EUR", 2000),
          at("2026-10-01T00:00:00Z", "SEK", 25000),
          at("2026-11-01T00:00:00Z", "EUR", 2200),
        ]),
      },
    });
    const view = await s.service.get("v1");
    expect(view.valuation?.currency).toBe("EUR");
    expect(view.valueHistory).toEqual([
      { cents: 2000, valuedAt: "2026-09-01T00:00:00Z" },
      { cents: 2200, valuedAt: "2026-11-01T00:00:00Z" },
    ]);
  });
});

describe("a wine profile", () => {
  it("is asked for in the person's language, checked, kept, and accounted for", async () => {
    const { service, llm, saved, recorded } = setup();
    const view = await service.generate("v1");
    expect(view.insight).toBeNull(); // the fake repo returns nothing when read back
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({
      model: "test-model",
      output: {
        version: PROFILE_VERSION,
        structure: { body: 4, tannin: 4, sweetness: 1, acidity: 3 },
        pairingKinds: ["lamb"],
        value: null,
      },
    });
    expect(recorded).toEqual(["ok"]);
    const call = vi.mocked(llm.generateObject).mock.calls[0]![0];
    expect(call.user).toContain("Language: Dutch");
    // what the household paid stays here (the wine has an average price of 30 euros)
    expect(call.user).not.toMatch(/paid|30/);
  });

  it("shows the grapes kept with the wine before its own, and its own where the wine has none", () => {
    const shown = (grapes?: string[]) =>
      toInsightView({
        found: {
          row: {
            output: { ...raw, grapes: ["Merlot"] },
            model: "m",
            generatedAt: "2026-12-01T00:00:00Z",
            myValueCents: null,
          } as unknown as InsightRow,
        },
        valuations: null,
        kept: null,
        detail: { ...detail, wine: { ...detail.wine, ...(grapes ? { grapes } : {}) } },
        currency: "EUR",
        now: new Date("2026-12-28T00:00:00Z"),
      }).insight?.output.grapes;
    expect(shown(["Syrah"])).toEqual(["Syrah"]);
    expect(shown([])).toEqual(["Merlot"]);
    expect(shown()).toEqual(["Merlot"]);
  });

  it("fills in only what the person left empty, and never overwrites", async () => {
    const fillWine = vi.fn(async () => ({}));
    const { service } = setup({ fillWine });
    await service.generate("v1");
    // region and country were already there; only the appellation was missing
    expect(fillWine).toHaveBeenCalledWith("w1", { appellation: "Pauillac" });

    // the reported mistake: Alsace on the label, another country from the AI. One place, or nothing at all.
    const mixed = vi.fn(async () => ({}));
    await setup({
      fillWine: mixed,
      vintage: async () => ({
        ...detail,
        wine: { ...detail.wine, region: "Alsace", countryCode: null, appellation: null },
      }),
    }).service.generate("v1");
    expect(mixed).not.toHaveBeenCalled();

    const sure = vi.fn(async () => ({}));
    await setup(
      { fillWine: sure },
      { ok: true, value: { ...raw, confidence: "low" }, usage },
    ).service.generate("v1");
    expect(sure).not.toHaveBeenCalled();

    // a refusal (shared catalogue wine) does not break the profile
    const refuse = vi.fn(async () => {
      throw new DomainError("FORBIDDEN");
    });
    await expect(setup({ fillWine: refuse }).service.generate("v1")).resolves.toBeTruthy();
  });

  it("is an error, and keeps nothing, when there is no AI, no budget, or no good answer", async () => {
    const none = setup({ llm: null });
    await expect(none.service.generate("v1")).rejects.toMatchObject({ code: "AI_UNAVAILABLE" });

    const spent = setup({
      spend: async () => {
        throw new DomainError("RATE_LIMITED");
      },
    });
    await expect(spent.service.generate("v1")).rejects.toMatchObject({ code: "RATE_LIMITED" });
    expect(spent.llm.generateObject).not.toHaveBeenCalled();

    // The research call failing is retried once without search; both are accounted for.
    const down = setup({}, { ok: false, kind: "timeout", usage });
    await expect(down.service.generate("v1")).rejects.toMatchObject({ code: "AI_UNAVAILABLE" });
    expect(down.saved).toHaveLength(0);
    expect(down.recorded).toEqual(["timeout", "timeout"]);
    const calls = vi.mocked(down.llm.generateObject).mock.calls.map((c) => c[0].webSearch);
    expect(calls).toEqual([true, undefined]);

    // Out of budget: no second try.
    const broke = setup({}, { ok: false, kind: "budget", usage });
    await expect(broke.service.generate("v1")).rejects.toMatchObject({ code: "AI_UNAVAILABLE" });
    expect(broke.recorded).toEqual(["budget_exhausted"]);

    // The person's own share used up: said so, with when it works again; no second try either.
    for (const [share, words] of [
      ["day", /today's AI limit for this.*tomorrow/],
      ["month", /this month's AI limit for this.*1st of next month/],
    ] as const) {
      const used = setup({}, { ok: false, kind: "budget", usage, share });
      for (const ask of [used.service.generate("v1"), used.service.valuate("v1")])
        await expect(ask).rejects.toMatchObject({
          code: "AI_UNAVAILABLE",
          message: expect.stringMatching(words) as string,
        });
      expect(used.recorded).toEqual(["budget_exhausted", "budget_exhausted"]);
    }

    const empty = setup({}, { ok: true, value: { ...raw, summary: " " }, usage });
    await expect(empty.service.generate("v1")).rejects.toMatchObject({ code: "AI_UNAVAILABLE" });
    expect(empty.saved).toHaveLength(0);
  });

  it("says plainly when the database step hasn't been taken", async () => {
    const { service, repo } = setup();
    vi.mocked(repo.saveInsight).mockResolvedValue(false);
    await expect(service.generate("v1")).rejects.toMatchObject({ code: "INTERNAL" });
    vi.mocked(repo.getInsight).mockResolvedValue(null);
    expect(await service.get("v1")).toMatchObject({ ready: false });
  });
});

describe("reminders", () => {
  it("looks from two weeks back to six weeks ahead and counts the days", async () => {
    const { service, repo } = setup();
    vi.mocked(repo.reminders).mockResolvedValue([
      {
        bottleId: "b1",
        vintageId: "v1",
        producer: "P",
        wineName: "W",
        year: 2015,
        title: "Christmas",
        on: "2026-12-25",
      },
    ]);
    const view = await service.reminders();
    expect(vi.mocked(repo.reminders).mock.calls[0]).toEqual(["h1", "2026-12-06", "2027-02-03"]);
    expect(view).toMatchObject({ ready: true, items: [{ title: "Christmas", daysUntil: 5 }] });
  });
});

describe("what we know about the bottles", () => {
  it("reads the extras of this vintage's bottles only", async () => {
    const { service, repo } = setup();
    await service.listExtras("v1");
    expect(repo.listExtras).toHaveBeenCalledWith(["b1", "b2"]);
  });
});

describe("reservations", () => {
  const row = (bottleId: string, vintageId: string, title: string, on: string | null) => ({
    bottleId,
    vintageId,
    title,
    on,
  });
  it("counts the bottles kept for an occasion that hasn't passed, and names the soonest", async () => {
    const { service, repo } = setup();
    vi.mocked(repo.reservedBottles).mockResolvedValue([
      row("b1", "v1", "New Year", "2027-01-01"),
      row("b2", "v1", "Christmas", "2026-12-25"),
      row("b3", "v1", "Someday", null),
      row("b4", "v2", "Last week", "2026-12-10"), // today is 2026-12-20: passed
      row("b5", "v3", "No day yet", null),
    ]);
    const { vintages, bottles } = await service.reservations();
    expect(vintages.get("v1")).toEqual({ count: 3, title: "Christmas", on: "2026-12-25" });
    expect(vintages.has("v2")).toBe(false);
    expect(vintages.get("v3")).toEqual({ count: 1, title: "No day yet", on: null });
    expect([...bottles].sort()).toEqual(["b1", "b2", "b3", "b5"]);
  });
  it("is simply empty when the database step hasn't been taken", async () => {
    const { service, repo } = setup();
    vi.mocked(repo.reservedBottles).mockResolvedValue(null);
    expect((await service.reservations()).vintages.size).toBe(0);
  });
});

describe("no profile or valuation without the person's consent", () => {
  const refused = {
    ok: false,
    kind: "consent",
    usage: { model: "", tokensIn: 0, tokensOut: 0, latencyMs: 0, notSent: true, reported: true },
  } as const;
  const noConsent = (over: Partial<InsightsDeps> = {}) => {
    const spend = vi.fn(async () => {});
    const claimShared = vi.fn(async () => ({ mine: true, token: "t" }));
    const s = setup({ spend, claimShared, ...over });
    s.llm.mayUse = vi.fn(async () => false);
    return { ...s, spend, claimShared };
  };

  it("a new profile: refused before any claim, spend or call, with its own error", async () => {
    const base = setup();
    // a shareable wine, so a claim would be taken if the check came later
    const getShared = vi.fn(async () => ({ eligible: true, profile: null }));
    const s = noConsent({ repo: { ...base.repo, getShared } });
    await expect(s.service.generate("v1")).rejects.toMatchObject({ code: "CONSENT_REQUIRED" });
    expect(s.llm.mayUse).toHaveBeenCalledWith("wine_insight");
    expect(s.llm.generateObject).not.toHaveBeenCalled();
    expect(s.spend).not.toHaveBeenCalled();
    expect(s.claimShared).not.toHaveBeenCalled();
    expect(s.recorded).toEqual([]);
    expect(s.saved).toHaveLength(0);
  });

  it("a profile that already exists is shown without consent: nothing is sent for it", async () => {
    const base = setup();
    const getInsight = vi.fn(async () => ({
      row: {
        output: storedProfile(PROFILE_VERSION),
        model: "m",
        generatedAt: "2026-01-01",
        myValueCents: null,
      },
    }));
    const s = noConsent({ repo: { ...base.repo, getInsight } });
    expect((await s.service.generate("v1")).insight?.output.summary).toBe(
      "The words the person read first.",
    );
    expect(s.llm.generateObject).not.toHaveBeenCalled();
  });

  it("withdrawn while researching: the search attempt is refused and no fallback without search is made", async () => {
    const s = setup({}, refused);
    s.llm.mayUse = vi.fn(async () => true);
    await expect(s.service.generate("v1")).rejects.toMatchObject({ code: "CONSENT_REQUIRED" });
    expect(s.llm.generateObject).toHaveBeenCalledTimes(1);
    expect(s.recorded).toEqual([]); // nothing was sent, so nothing is recorded
    expect(s.saved).toHaveLength(0);
  });

  it("withdrawn after a failed search: the fallback is refused, nothing is written", async () => {
    const answers: AiResult<unknown>[] = [{ ok: false, kind: "timeout", usage }, refused];
    const s = setup();
    vi.mocked(s.llm.generateObject).mockImplementation((async () =>
      answers.shift()!) as LlmProvider["generateObject"]);
    await expect(s.service.generate("v1")).rejects.toMatchObject({ code: "CONSENT_REQUIRED" });
    expect(s.llm.generateObject).toHaveBeenCalledTimes(2);
    expect(s.recorded).toEqual(["timeout"]); // the sent first call only
    expect(s.saved).toHaveLength(0);
  });

  it("a valuation: refused before the history is read or anything spent", async () => {
    const spendValuation = vi.fn(async () => {});
    const s = noConsent({ spendValuation });
    await expect(s.service.valuate("v1")).rejects.toMatchObject({ code: "CONSENT_REQUIRED" });
    expect(s.llm.mayUse).toHaveBeenCalledWith("wine_valuation");
    expect(s.llm.generateObject).not.toHaveBeenCalled();
    expect(spendValuation).not.toHaveBeenCalled();
    expect(s.repo.listValuations).not.toHaveBeenCalled();
    expect(s.repo.addValuation).not.toHaveBeenCalled();
    expect(s.recorded).toEqual([]);
  });

  it("a valuation refused at the attempt itself: nothing recorded or kept", async () => {
    const s = setup({}, refused);
    s.llm.mayUse = vi.fn(async () => true);
    await expect(s.service.valuate("v1")).rejects.toMatchObject({ code: "CONSENT_REQUIRED" });
    expect(s.repo.addValuation).not.toHaveBeenCalled();
    expect(s.recorded).toEqual([]);
  });
});
