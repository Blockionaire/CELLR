import { describe, expect, it } from "vitest";
import {
  DomainError,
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
import type { ProfileText } from "./texts";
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
  country_code: "FR",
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
  texts: kept = null,
  searches = 1,
  merged,
  wine: becomes,
}: {
  stored: InsightOutput | null;
  /** The household's texts in other languages (0101). Null: without that database step. */
  texts?: ProfileText[] | "unreadable" | null;
  /** How many searches an answer says it did. */
  searches?: number;
  /** The profile a merge of two wines puts there while the AI is writing; "gone": taken away with a wrong producer. */
  merged?: InsightOutput | "gone";
  /** What else happens to the wine then. "going": it goes only once the answer is being saved. */
  wine?: "another maker" | "gone" | "going";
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
  let filled = 0;
  let broken = false;
  let wine: typeof becomes;
  /** As the database: nothing is written for a wine that is not there. */
  const mustBeThere = () => {
    if (broken) throw new Error("database unavailable");
    if (wine === "going") wine = "gone";
    if (wine === "gone") throw new Error("catalog_scope_mismatch");
  };
  const { claims } = memorySpendClaims(); // one for the household, whoever asks
  const texts = Array.isArray(kept) ? [...kept] : [];
  const repo = {
    getInsight: async () => ({ row }),
    listTexts: async () => {
      if (kept === "unreadable") throw new Error("database unavailable");
      return kept && [...texts];
    },
    saveText: async (_h: string, _v: string, text: ProfileText) => {
      mustBeThere();
      const i = texts.findIndex((t) => t.language === text.language);
      texts.splice(i < 0 ? texts.length : i, 1, text);
      return kept !== null;
    },
    saveInsight: async (_h: string, _v: string, i: InsightRow, over: string | null) => {
      mustBeThere();
      if ((row?.generatedAt ?? null) !== over) return "changed";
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
      wine = becomes;
      if (merged)
        row =
          merged === "gone"
            ? { output: null, model: null, generatedAt: null, myValueCents: 700 }
            : {
                output: merged,
                model: "m",
                generatedAt: "2026-12-02T10:00:00Z",
                myValueCents: 700,
              };
      const asked: Locale = request.user.includes("Language: Dutch") ? "nl" : "en";
      return {
        ok: true as const,
        value: request.parse(answer(asked)),
        consulted: [],
        usage: { model: "m2", tokensIn: 1, tokensOut: 1, latencyMs: 1, webSearchCalls: searches },
      };
    },
  } as unknown as LlmProvider;
  /** What a member of this household uses, who reads CELLR in `locale`. */
  const reads = (locale: Locale) =>
    createInsightsService({
      repo,
      household: async () => ({ id: "h1", currency: "EUR" }),
      vintage: async () => {
        if (wine === "gone") throw new DomainError("NOT_FOUND");
        const producer = wine === "another maker" ? "The right one" : "P";
        return {
          vintageId: "v1",
          year: 2015,
          wine: { id: "w", producer, name: "N", type: "red", region: null, countryCode: null },
          bottles: [],
        } as unknown as VintageDetail;
      },
      fillWine: async () => void (filled += 1),
      locale: async () => locale,
      alone: async () => {
        if (alone === "unknown") throw new Error("database unavailable");
        return typeof alone === "function" ? alone() : alone;
      },
      llm,
      spendClaims: claims,
      spend: async () => void (spent += 1),
      recordUsage: async () => {},
      sleep: async () => {},
    });
  return {
    reads,
    calls,
    saves,
    texts,
    spent: () => spent,
    filled: () => filled,
    failSaves: () => void (broken = true),
    stored: () => row?.output ?? null,
  };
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
    // alone when they ask and right before it is paid for, and no longer when the answer is there
    const w = cellar({ stored: profile("nl"), alone: () => (asked += 1) <= 2 });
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

  it("somebody joined before it was paid for: nothing is asked or paid, and the stored text is what they get", async () => {
    let asked = 0;
    const w = cellar({ stored: profile("nl"), alone: () => (asked += 1) === 1 });
    const { insight } = await w.reads("en").generate("v1", { rewriteIn: "en" });
    expect(insight).toMatchObject({ language: "nl", rewriteIn: null });
    expect(w.calls).toHaveLength(0);
    expect(w.spent()).toBe(0);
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

describe("a household that keeps a text in more than one language (0101)", () => {
  const text = (language: string, output: InsightOutput, day = "05"): ProfileText => ({
    language,
    output,
    model: "m1",
    generatedAt: `2026-12-${day}T10:00:00.000Z`,
  });

  it("each reads their own, for free, with what the household says the wine is worth", async () => {
    const value = { lowCents: 1000, highCents: 2000, currency: "EUR", basis: "Shops" };
    const w = cellar({
      stored: profile("nl", { value }),
      texts: [text("en", profile("en"))],
      shared: { en: profile("en", { summary: "The shared one is for the wines of the world." }) },
      alone: false,
    });
    expect((await w.reads("en").get("v1")).insight).toMatchObject({
      language: "en",
      model: "m1",
      rewriteIn: null,
      output: { summary: WORDS.en.summary, value },
    });
    expect((await w.reads("nl").get("v1")).insight).toMatchObject({
      language: "nl",
      output: { summary: WORDS.nl.summary },
    });
    expect(w.spent()).toBe(0);
  });

  it("with others in the household it can be written too: once, next to the text that is there", async () => {
    const w = cellar({ stored: profile("nl"), texts: [], alone: false });
    expect((await w.reads("en").get("v1")).insight?.rewriteIn).toBe("en");
    // nothing but that button writes it
    await w.reads("en").generate("v1");
    await w.reads("en").reuse("v1");
    await w.reads("en").generate("v1", { automatic: true, rewriteIn: "en" });
    expect(w.calls).toHaveLength(0);

    const { insight } = await w.reads("en").generate("v1", { rewriteIn: "en" });
    expect(insight).toMatchObject({ language: "en", output: { summary: WORDS.en.summary } });
    expect(w.texts.map((t) => t.language)).toEqual(["en"]);
    expect(w.saves).toEqual([]);
    expect(w.stored()).toEqual(profile("nl"));
    // the second member with that language, or a second tap, pays nothing
    await w.reads("en").generate("v1", { rewriteIn: "en" });
    expect(w.calls).toHaveLength(1);
    expect(w.spent()).toBe(1);
  });

  it("two at the same moment pay once", async () => {
    const w = cellar({ stored: profile("nl"), texts: [], alone: false });
    const both = await Promise.all([
      w.reads("en").generate("v1", { rewriteIn: "en" }),
      w.reads("en").generate("v1", { rewriteIn: "en" }),
    ]);
    expect(both.map((v) => v.insight?.language)).toEqual(["en", "en"]);
    expect(w.calls).toHaveLength(1);
  });

  it("also somebody alone keeps the first one: going back to that language is free", async () => {
    const w = cellar({ stored: profile("nl"), texts: [] });
    await w.reads("en").generate("v1", { rewriteIn: "en" });
    expect(w.stored()).toEqual(profile("nl"));
    expect((await w.reads("nl").get("v1")).insight?.language).toBe("nl");
    expect(w.calls).toHaveLength(1);
  });

  it("a text a merge kept without its language is found by its words", async () => {
    const w = cellar({
      stored: profile("nl"),
      texts: [text("und-1", profile("nl"), "06"), text("und-2", profile("en"))],
    });
    expect((await w.reads("en").get("v1")).insight).toMatchObject({
      language: "en",
      output: { summary: WORDS.en.summary },
    });
  });

  it("the text stored as theirs goes before a newer one that a merge brought along; between equals the newest", async () => {
    const mine = profile("en", { tasting: "The one they know, with the taste of cedar." });
    const w = cellar({
      stored: profile("nl"),
      texts: [text("und-1", profile("en"), "09"), text("en", mine), text("und-2", mine, "10")],
    });
    const { insight } = await w.reads("en").get("v1");
    expect(insight?.output.tasting).toBe(mine.tasting);
    expect(insight?.generatedAt).toBe("2026-12-05T10:00:00.000Z");
    // one that says it is theirs and is not, is not theirs
    const wrong = cellar({
      stored: profile("nl"),
      texts: [text("en", profile("nl"), "09"), text("und-1", profile("en")), text("und-2", mine)],
    });
    expect((await wrong.reads("en").get("v1")).insight?.output.tasting).toBe(WORDS.en.tasting);
    const equals = cellar({
      stored: profile("nl"),
      texts: [text("und-1", profile("en")), text("und-2", mine, "06")],
    });
    expect((await equals.reads("en").get("v1")).insight?.output.tasting).toBe(mine.tasting);
  });

  it("a main text whose language is not clear: theirs is looked for and read, and else nothing is done by itself", async () => {
    const unclear = profile("nl", { summary: "Cassis, cedar.", tasting: "Merlot." });
    const w = cellar({ stored: unclear, texts: [text("en", profile("en"))], alone: false });
    expect((await w.reads("en").get("v1")).insight).toMatchObject({
      language: "en",
      output: { summary: WORDS.en.summary },
    });
    // asking about it is asking about the one they read, which is current
    expect((await w.reads("en").generate("v1")).insight?.language).toBe("en");

    const none = await w.reads("nl").get("v1");
    expect(none.insight).toMatchObject({ language: null, output: { summary: "Cassis, cedar." } });
    expect(none.insight?.rewriteIn).toBeUndefined();
    await w.reads("nl").generate("v1", { rewriteIn: "nl" });
    expect(w.calls).toHaveLength(0);
    expect(w.stored()).toEqual(unclear);
  });

  describe("two wines are merged while the AI is writing", () => {
    it("the profile the merge put there stays, and the answer is kept next to it", async () => {
      const w = cellar({ stored: null, texts: [], merged: profile("en"), alone: false });
      const { insight } = await w.reads("nl").generate("v1");
      expect(insight).toMatchObject({ language: "nl", output: { summary: WORDS.nl.summary } });
      expect(w.stored()).toEqual(profile("en"));
      expect(w.texts.map((t) => t.language)).toEqual(["nl"]);
      expect((await w.reads("en").get("v1")).insight?.language).toBe("en");
      expect(w.calls).toHaveLength(1);
    });

    it("without a place for it (0101) the stored one stays too, and the reader gets their answer this once", async () => {
      const w = cellar({ stored: null, texts: null, merged: profile("en"), alone: false });
      expect((await w.reads("nl").generate("v1")).insight?.language).toBe("nl");
      expect(w.stored()).toEqual(profile("en"));
      expect((await w.reads("nl").get("v1")).insight?.language).toBe("en");
    });

    // whether it is the first text of this wine, or one to go next to another
    const asks = [
      { what: "a first profile", stored: null, rewriteIn: undefined },
      { what: "a text in another language", stored: profile("nl"), rewriteIn: "en" as const },
    ];
    for (const { what, stored, rewriteIn } of asks) {
      for (const wine of ["gone", "going"] as const)
        it(`${what}, and the wine is ${wine}: the person gets the answer, told that it is not kept, and no error`, async () => {
          const w = cellar({ stored, texts: [], wine });
          const { insight } = await w.reads("en").generate("v1", { rewriteIn });
          expect(insight).toMatchObject({
            language: "en",
            output: { summary: WORDS.en.summary },
            kept: false,
          });
          expect(w.calls).toHaveLength(1);
          expect(w.texts).toEqual([]);
          expect(w.saves).toEqual([]);
        });

      for (const [then, merged] of [
        ["the profile went with it", "gone"],
        ["the right one has a profile already", profile("nl", { style: "Of the right one" })],
      ] as const)
        it(`${what}, and the producer was wrong (${then}): it is not kept for the right one`, async () => {
          const w = cellar({ stored, texts: [], merged, wine: "another maker" });
          const { insight } = await w.reads("en").generate("v1", { rewriteIn });
          expect(insight).toMatchObject({ language: "en", kept: false });
          expect(w.texts).toEqual([]);
          expect(w.saves).toEqual([]);
          expect(w.filled()).toBe(0);
          const after = (await w.reads("en").get("v1")).insight;
          expect(after?.output.style).toBe(merged === "gone" ? undefined : "Of the right one");
        });
    }

    it("a text next to a profile that is another by now is not kept, also when nothing else shows it", async () => {
      for (const merged of ["gone", profile("nl", { style: "Another" })] as const) {
        const w = cellar({ stored: profile("nl"), texts: [], merged });
        const { insight } = await w.reads("en").generate("v1", { rewriteIn: "en" });
        expect(insight).toMatchObject({ language: "en", kept: false });
        expect(w.texts).toEqual([]);
      }
    });

    it("a save that fails for another reason is still an error; and what is kept says nothing", async () => {
      const failing = cellar({ stored: profile("nl"), texts: [] });
      failing.failSaves();
      await expect(failing.reads("en").generate("v1", { rewriteIn: "en" })).rejects.toThrow(
        "database unavailable",
      );
      const fine = cellar({ stored: profile("nl"), texts: [] });
      const { insight } = await fine.reads("en").generate("v1", { rewriteIn: "en" });
      expect(insight?.kept).toBeUndefined();
      expect(fine.filled()).toBe(1);
    });

    it("a profile that was taken away because of a wrong producer does not come back", async () => {
      const older = profile("en", { version: 1, flavors: [] });
      const w = cellar({ stored: older, texts: [], merged: "gone" });
      await w.reads("en").generate("v1");
      expect(w.calls).toHaveLength(1);
      expect(w.stored()).toBeNull();
      expect(w.texts).toEqual([]);
    });
  });

  it("the shared one goes first when asked, and is not stored", async () => {
    const w = cellar({ stored: profile("nl"), texts: [], shared: { en: profile("en") } });
    const { insight } = await w.reads("en").generate("v1", { rewriteIn: "en" });
    expect(insight?.language).toBe("en");
    expect(w.calls).toHaveLength(0);
    expect(w.texts).toEqual([]);
  });

  it("an older one is filled in in its own language, and the other stays as it was", async () => {
    const older = profile("en", { version: 1, flavors: [] });
    const w = cellar({ stored: profile("nl"), texts: [text("en", older)], alone: false });
    await w.reads("en").generate("v1");
    expect(w.calls[0]!.user).toContain("Language: English");
    expect(w.texts).toHaveLength(1);
    expect(w.texts[0]!.output.version).toBe(PROFILE_VERSION);
    expect(w.stored()).toEqual(profile("nl"));
  });

  it("without a search nothing is written next to a text that is there, and no second call is paid", async () => {
    const w = cellar({ stored: profile("nl"), texts: [], searches: 0 });
    await expect(w.reads("en").generate("v1", { rewriteIn: "en" })).rejects.toBeTruthy();
    expect(w.calls).toHaveLength(1);
    expect(w.texts).toEqual([]);
  });

  it("when the texts cannot be read, the page is as stored, and nothing is offered or paid", async () => {
    const w = cellar({ stored: profile("nl"), texts: "unreadable" });
    expect((await w.reads("en").get("v1")).insight).toMatchObject({
      language: "nl",
      rewriteIn: null,
    });
    await expect(w.reads("en").generate("v1", { rewriteIn: "en" })).rejects.toBeTruthy();
    expect(w.calls).toHaveLength(0);
  });
});
