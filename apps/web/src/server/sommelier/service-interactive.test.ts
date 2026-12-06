import { describe, expect, it, vi } from "vitest";
import {
  drinkAnnotation,
  InteractiveAnswerSchema,
  KEPT_ANSWER_BYTES_MAX,
  keptAnswerBytes,
  parseSommelierParts,
  SOMMELIER_PARTS,
  whereAnnotation,
  wineStock,
  type AskSommelier,
  type CellarItem,
  type SommelierAnswer,
} from "@cellr/domain";
import type { GenerateObjectRequest, LlmProvider } from "@/server/ai/types";
import type { SommelierIntelligence } from "./intelligence";
import { createSommelierService, type SommelierAskContext, type SommelierDeps } from "./service";

/**
 * THE SWITCH `sommelier_interactive` (Sommelier Interactive UX 1.0, blueprint §3.1–3.2). On, an answer in the general
 * chat carries the app's own counted facts for its wines (`answer.interactive`); off, every answer is exactly what it
 * was. It is independent of every V1+ part: with each of the 32 combinations of parts, the request to the model, what
 * is spent and read, the log line and the rest of the answer are identical with the switch on and off.
 */

const NOW = new Date("2026-12-01T12:00:00.000Z");
const ART = "0a1b2c3d-0000-4000-8000-00000000a471";

const wine = (n: number, over: Partial<CellarItem>): CellarItem => ({
  vintageId: `${(0x700000 + n).toString(16)}ee-0000-4000-8000-000000000000`,
  wineId: `w${n}`,
  producer: `Producer ${n}`,
  wineName: `Wine ${n}`,
  type: "red",
  year: 2018,
  region: "Tuscany",
  countryCode: "IT",
  count: 1,
  places: ["Fridge"],
  unplaced: 0,
  image: null,
  favorite: false,
  rating: null,
  drink: {
    source: "ai",
    reliable: true,
    uncertain: false,
    phase: "peak",
    from: 2024,
    until: 2032,
    urgency: 5,
    yearsUntilOpen: null,
    yearsLeft: 6,
    position: 0.4,
  },
  ...over,
});

const TIGNANELLO = wine(1, {
  producer: "Antinori",
  wineName: "Tignanello",
  appellation: "Toscana",
  count: 3,
  reserved: { count: 1, title: "Anniversary", on: null },
  formats: [
    { ml: 1500, count: 1 },
    { ml: 750, count: 2 },
  ],
  places: ["Fridge", "Rack A"],
  art: { id: ART, width: 600, height: 1800 },
});
const BAROLO = wine(2, {
  producer: "G.D. Vajra",
  wineName: "Barolo Albe",
  appellation: "Barolo",
  region: "Piedmont",
  year: 2019,
  count: 2,
});
const CHABLIS = wine(3, {
  producer: "William Fèvre",
  wineName: "Chablis",
  appellation: "Chablis",
  type: "white",
  region: "Burgundy",
  countryCode: "FR",
  year: 2022,
  count: 4,
});
const CELLAR = [TIGNANELLO, BAROLO, CHABLIS];
const ref = (i: CellarItem) => i.vintageId.replace(/-/g, "").slice(0, 6);

interface Options {
  /** Another cellar than the three wines above. */
  cellar?: CellarItem[];
  parts?: string;
  interactive?: boolean;
  model?: "down" | "none";
  refs?: string[];
  text?: string;
  courses?: Array<{ course: number; ref: string | null; why: string }>;
  kept?: { cards: string[]; asked: boolean } | null;
  intelligence?: SommelierIntelligence;
  fallback?: SommelierDeps["fallback"];
}

async function ask(request: AskSommelier, options: Options = {}) {
  const asked: GenerateObjectRequest<unknown>[] = [];
  const reads = { cellar: 0, storage: 0, racks: 0, profiles: 0, taste: 0, kept: 0, tonight: 0 };
  const spent = { chat: 0, engine: 0, usage: 0 };
  const llm: LlmProvider = {
    async generateObject<T>(req: GenerateObjectRequest<T>) {
      asked.push(req as GenerateObjectRequest<unknown>);
      const usage = { model: "chat-model", tokensIn: 600, tokensOut: 80, latencyMs: 900 };
      if (options.model === "down")
        return { ok: false as const, kind: "unavailable" as const, message: "down", usage };
      return {
        ok: true as const,
        value: req.parse({
          answer: options.text ?? "Open the Tignanello, or the Barolo.",
          bottle_refs: options.refs ?? [ref(TIGNANELLO), ref(BAROLO)],
          verdict: "match",
          buy: [],
          used_taste: false,
          courses: options.courses ?? [],
        }),
        usage,
      };
    },
  };
  const info = vi.spyOn(console, "info").mockImplementation(() => {});
  const service = createSommelierService({
    cellar: async () => {
      reads.cellar++;
      const items = options.cellar ?? CELLAR;
      return { items, bottleCount: items.reduce((s, i) => s + i.count, 0) };
    },
    storage: async () => {
      reads.storage++;
      return [];
    },
    racks: async () => {
      reads.racks++;
      return { units: [], unplaced: [] };
    },
    tonight: async (r) => {
      reads.tonight++;
      return {
        dish: r.dish,
        occasion: r.occasion,
        picks: [{ vintageId: CHABLIS.vintageId } as never],
        considered: 3,
      };
    },
    taste: async () => {
      reads.taste++;
      return null;
    },
    llm: options.model === "none" ? null : llm,
    ...(options.parts !== undefined ? { parts: parseSommelierParts(options.parts) } : {}),
    ...(options.interactive !== undefined ? { interactive: options.interactive } : {}),
    ...(options.intelligence ? { intelligence: options.intelligence } : {}),
    ...(options.fallback ? { fallback: options.fallback } : {}),
    profiles: async () => {
      reads.profiles++;
      return new Map();
    },
    now: () => NOW,
    // A clock that does not move: the model's timeout is the same number in every run.
    clockMs: () => 1_000,
    spend: async () => {
      spent.chat++;
    },
    spendEngine: async () => {
      spent.engine++;
    },
    householdId: async () => "h1",
    locale: async () => "en",
    recordUsage: async () => {
      spent.usage++;
    },
  });
  const context: SommelierAskContext | undefined =
    options.kept === undefined
      ? undefined
      : {
          shown: async () => {
            reads.kept++;
            return options.kept ?? null;
          },
        };
  const answer = await service.ask(request, undefined, context);
  // Everything logged, without the one field that is a duration.
  const logged = info.mock.calls.map((c) => {
    const { ms, ...line } = JSON.parse(String(c[0])) as Record<string, unknown>;
    expect(typeof ms).toBe("number");
    return line;
  });
  info.mockRestore();
  // What the model was asked, without the functions (the same code either way; they cannot be compared).
  const requests = asked.map((request) => {
    const rest: Record<string, unknown> = { ...request };
    delete rest.parse;
    delete rest.timeLeftMs;
    return rest;
  });
  return { answer, requests, reads, spent, logged };
}

const one = (text: string): AskSommelier => ({ messages: [{ role: "user", text }] });
const ADVICE = one("What goes with roast lamb?");
const STOCK: AskSommelier = {
  messages: [
    { role: "user", text: "Tell me about the Tignanello." },
    { role: "assistant", text: "The Tignanello 2018 is a powerful Tuscan." },
    { role: "user", text: "Do I have enough of it for 6 people?" },
  ],
  shown: [TIGNANELLO.vintageId],
};
const WHICH: AskSommelier = {
  messages: [
    { role: "user", text: "What goes with roast lamb?" },
    { role: "assistant", text: "Open the Tignanello, or the Barolo." },
    { role: "user", text: "How many of these do I have?" },
  ],
  shown: [TIGNANELLO.vintageId, BAROLO.vintageId],
};
const FACTS = one("How many bottles do I have?");

/** Every question kind the service tells apart, each with what the fake model points at. */
const SCENARIOS: Array<[string, AskSommelier, Options]> = [
  ["advice with cards", ADVICE, {}],
  ["advice for guests", one("What goes with roast lamb for 6 people?"), {}],
  ["advice without a card", ADVICE, { refs: [] }],
  ["how to serve a wine", one("How should I serve the Tignanello?"), { refs: [ref(TIGNANELLO)] }],
  [
    "a menu",
    one(
      "Dinner for 6 people: oysters to start, then roast lamb, and for dessert a chocolate fondant. Which wine with each course?",
    ),
    {
      refs: [ref(CHABLIS), ref(TIGNANELLO)],
      courses: [
        { course: 1, ref: ref(CHABLIS), why: "Crisp with the oysters." },
        { course: 2, ref: ref(TIGNANELLO), why: "Firm enough for the lamb." },
        { course: 3, ref: null, why: "Nothing in the cellar is sweet enough." },
      ],
    },
  ],
  ["two wines compared", one("The Tignanello or the Barolo tonight?"), {}],
  ["one wine's stock", STOCK, {}],
  ["which wine is meant", WHICH, {}],
  ["the cellar's facts", FACTS, { refs: [] }],
  ["where a wine lies", one("Where is my Chablis?"), { refs: [ref(CHABLIS)] }],
  ["the model is down", ADVICE, { model: "down" }],
  ["no model at all", ADVICE, { model: "none" }],
  ["tonight", { ...one("Steak tonight"), mode: "tonight", budget: "mid" }, {}],
];

/** All 32 combinations of the five V1+ parts, and no parts setting at all. */
const PART_SETS: Array<string | undefined> = [
  undefined,
  ...Array.from({ length: 2 ** SOMMELIER_PARTS.length }, (_, mask) =>
    SOMMELIER_PARTS.filter((_, bit) => mask & (1 << bit)).join(","),
  ),
];

describe("the switch is independent of every Sommelier part", () => {
  it("is tried with every combination of parts", () => {
    expect(PART_SETS).toHaveLength(33);
    expect(new Set(PART_SETS).size).toBe(33);
  });

  it("the scenarios do ask the model, log, and carry the part (the comparison is not of nothing)", async () => {
    const all = SOMMELIER_PARTS.join(",");
    const runs: Array<{ name: string; run: Awaited<ReturnType<typeof ask>> }> = [];
    for (const [name, request, options] of SCENARIOS)
      runs.push({ name, run: await ask(request, { ...options, parts: all, interactive: true }) });
    const names = (keep: (run: Awaited<ReturnType<typeof ask>>) => boolean) =>
      runs.filter((r) => keep(r.run)).map((r) => r.name);
    expect(names((r) => r.requests.length === 1)).toEqual([
      "advice with cards",
      "advice for guests",
      "advice without a card",
      "how to serve a wine",
      "a menu",
      "two wines compared",
      "the cellar's facts",
      "where a wine lies",
      "the model is down",
      "tonight",
    ]);
    expect(names((r) => r.logged.length === 1)).toEqual(SCENARIOS.map(([name]) => name));
    expect(names((r) => r.answer.interactive !== undefined)).toEqual([
      "advice with cards",
      "advice for guests",
      "how to serve a wine",
      "a menu",
      "two wines compared",
      "one wine's stock",
      "the model is down",
      "no model at all",
    ]);
    expect(names((r) => r.answer.annotations !== undefined)).toContain("how to serve a wine");
    expect(names((r) => r.answer.menu != null)).toEqual(["a menu"]);
    expect(names((r) => r.answer.quantity != null)).toContain("advice for guests");
  });

  for (const [name, request, options] of SCENARIOS)
    it(`${name}: the same model request, spending, reads, log and answer, on and off`, async () => {
      for (const parts of PART_SETS) {
        const base = { ...options, ...(parts !== undefined ? { parts } : {}) };
        const off = await ask(request, { ...base, interactive: false });
        const absent = await ask(request, base);
        const on = await ask(request, { ...base, interactive: true });
        const label = `parts: ${parts ?? "(unset)"}`;
        // Off, and not set at all: no part, and the very same answer.
        expect("interactive" in off.answer, label).toBe(false);
        expect(absent.answer, label).toEqual(off.answer);
        // On: nothing the model is asked changes, and no call is added or left out.
        expect(on.requests, label).toEqual(off.requests);
        expect(on.spent, label).toEqual(off.spent);
        expect(on.reads, label).toEqual(off.reads);
        // The log line has the same keys and values: the part adds none.
        expect(on.logged, label).toEqual(off.logged);
        // The answer is the same answer, with at most the part added.
        const { interactive, ...rest } = on.answer;
        expect(rest, label).toEqual(off.answer);
        if (interactive !== undefined)
          expect(InteractiveAnswerSchema.safeParse(interactive).success, label).toBe(true);
      }
    });
});

describe("which answers carry the part", () => {
  const on = (request: AskSommelier, options: Options = {}) =>
    ask(request, { interactive: true, ...options });

  it("an answer with cards: its cards, in order, counted from the cellar read for the answer", async () => {
    const { answer } = await on(ADVICE);
    expect(answer.bottles.map((b) => b.vintageId)).toEqual([
      TIGNANELLO.vintageId,
      BAROLO.vintageId,
    ]);
    expect(answer.interactive).toEqual({
      v: 1,
      countedAt: NOW.toISOString(),
      wines: [TIGNANELLO, BAROLO].map((item) => ({
        vintageId: item.vintageId,
        art: item.art ?? null,
        stock: wineStock(item),
        drink: drinkAnnotation(item.drink),
        where: whereAnnotation(item),
        serving: null,
      })),
    });
  });

  it("a plain answer with cards (no model) carries it too", async () => {
    const { answer, requests } = await on(ADVICE, { model: "none" });
    expect(requests).toHaveLength(0);
    expect(answer.source).toBe("basic");
    expect(answer.bottles.length).toBeGreaterThan(0);
    expect(answer.interactive?.wines.map((w) => w.vintageId)).toEqual(
      answer.bottles.map((b) => b.vintageId),
    );
  });

  it("a stock answer about one wine: that wine, with no model asked", async () => {
    for (const parts of [undefined, "annotate,quantities"]) {
      const { answer, requests } = await on(STOCK, parts ? { parts } : {});
      expect(requests).toHaveLength(0);
      expect(answer.stock?.wine?.vintageId).toBe(TIGNANELLO.vintageId);
      expect(answer.interactive?.wines).toHaveLength(1);
      expect(answer.interactive!.wines[0]).toEqual({
        vintageId: TIGNANELLO.vintageId,
        art: TIGNANELLO.art,
        // The planner's stock is the answer's stock.
        stock: answer.stock!.wine,
        drink: drinkAnnotation(TIGNANELLO.drink),
        where: whereAnnotation(TIGNANELLO),
        // A stock answer has no annotations: no serving facts, with `annotate` on as well.
        serving: null,
      });
      expect(answer.annotations).toBeUndefined();
    }
  });

  it("none for: a question asked back, the cellar's facts, a where question, an answer without cards", async () => {
    const which = await on(WHICH);
    expect(which.answer.stock).toMatchObject({ wine: null });
    expect(which.answer.bottles.length).toBe(2);
    expect("interactive" in which.answer).toBe(false);

    const facts = await on(FACTS, { model: "none" });
    expect(facts.answer.basic).toBe("facts");
    expect("interactive" in facts.answer).toBe(false);

    // A question of fact the model worded, with the wine's card: still an answer of fact.
    const where = await on(one("Where is my Chablis?"), { refs: [ref(CHABLIS)] });
    expect(where.answer.bottles.map((b) => b.vintageId)).toEqual([CHABLIS.vintageId]);
    expect("interactive" in where.answer).toBe(false);

    const none = await on(ADVICE, { refs: [] });
    expect(none.answer.bottles).toEqual([]);
    expect("interactive" in none.answer).toBe(false);
  });

  it("never for Tonight, with a model or without", async () => {
    const tonight: AskSommelier = { ...one("Steak tonight"), mode: "tonight", budget: "mid" };
    for (const model of [undefined, "none", "down"] as const) {
      const { answer } = await on(tonight, {
        ...(model ? { model } : {}),
        parts: "annotate,quantities",
      });
      expect("interactive" in answer, String(model)).toBe(false);
    }
    // The same question in the general chat has cards, and the part.
    expect((await on(one("Steak tonight"))).answer.interactive).toBeDefined();
  });

  it("never for the engines' plan (`sommelier_engine`) or the fallback's plan", async () => {
    const plan = { kind: "pairing", picks: [{ vintageId: TIGNANELLO.vintageId }], state: {} };
    const bottle = { vintageId: TIGNANELLO.vintageId } as SommelierAnswer["bottles"][number];
    const intelligence = {
      readsDish: () => true,
      plan: async () => ({ plan, bottles: [bottle], otherBottles: [], personal: false }),
    } as unknown as SommelierIntelligence;
    const engines = await on(ADVICE, { intelligence });
    expect(engines.answer.plan).toBeDefined();
    expect(engines.answer.bottles).toHaveLength(1);
    expect("interactive" in engines.answer).toBe(false);

    const fallback = (async () => ({
      source: "basic",
      text: null,
      basic: "pairing",
      bottles: [bottle],
      reason: "ai-off",
      plan,
    })) as unknown as NonNullable<SommelierDeps["fallback"]>;
    const planned = await on(ADVICE, { model: "none", parts: "fallback", fallback });
    expect(planned.answer.plan).toBeDefined();
    expect("interactive" in planned.answer).toBe(false);
  });
});

describe("the part never makes an answer too large to keep", () => {
  // The reviewer's worst case: eight courses, eight wines, each in twelve places with long names, `annotate` on.
  const places = (n: number) =>
    Array.from({ length: 12 }, (_, i) => `${"é".repeat(116)} ${n}.${i}`.slice(0, 120));
  const cellar = (long: boolean) =>
    Array.from({ length: 8 }, (_, i) =>
      wine(20 + i, { count: 12, places: long ? places(i) : ["Fridge"] }),
    );
  const menu = (items: CellarItem[]) => ({
    interactive: true,
    parts: "annotate,menu",
    cellar: items,
    refs: items.map(ref),
    text: "A wine for each course. ".repeat(40),
    courses: items.map((item, i) => ({
      course: i + 1,
      ref: ref(item),
      why: `Course ${i + 1}: ${"its fruit and structure carry the dish. ".repeat(140)}`,
    })),
  });
  const QUESTION = one(
    "Dinner for 8 people: oysters, then soup, then turbot, then risotto, then duck, then venison, then cheese, then chocolate tart. Which wines?",
  );

  it("the worst case is kept: the part is left off, the answer is whole", async () => {
    const items = cellar(true);
    const { answer } = await ask(QUESTION, menu(items));
    const without = await ask(QUESTION, { ...menu(items), interactive: false });
    expect(answer).not.toHaveProperty("interactive");
    expect(answer).toEqual(without.answer);
    expect(answer.bottles).toHaveLength(8);
    expect(answer.annotations).toHaveLength(8);
    expect(keptAnswerBytes(answer)).toBeLessThanOrEqual(KEPT_ANSWER_BYTES_MAX);
    // Not for another reason: the same menu from a cellar with short place names carries its part.
    const short = await ask(QUESTION, menu(cellar(false)));
    expect(short.answer.interactive?.wines).toHaveLength(8);
    expect(keptAnswerBytes(short.answer)).toBeLessThanOrEqual(KEPT_ANSWER_BYTES_MAX);
  });
});

describe("serving facts are the answer's own annotations, or none", () => {
  it("with `annotate` on: the very facts of the annotation of the same wine", async () => {
    const { answer } = await ask(ADVICE, { interactive: true, parts: "annotate" });
    expect(answer.annotations).toHaveLength(2);
    for (const annotation of answer.annotations!) {
      const w = answer.interactive!.wines.find((x) => x.vintageId === annotation.vintageId)!;
      expect(annotation.serving).not.toBeNull();
      expect(w.serving).toEqual(annotation.serving);
      // The other facts the two share are the same facts.
      expect(w.drink).toEqual(annotation.drink);
      expect(w.where).toEqual(annotation.where);
    }
  });

  it("with `annotate` off: none, whatever else is on, and the profiles are not read for it", async () => {
    for (const parts of [undefined, "", "check", "quantities,menu,fallback,check"]) {
      const { answer, reads } = await ask(ADVICE, {
        interactive: true,
        ...(parts !== undefined ? { parts } : {}),
      });
      expect(answer.annotations, String(parts)).toBeUndefined();
      expect(answer.interactive!.wines.map((w) => w.serving)).toEqual([null, null]);
      expect(reads.profiles).toBe(0);
    }
  });

  it("an answer that arrives with annotations while `annotate` is off does not lend them", async () => {
    // Not a path the service has today (annotations are only made by `annotate`); held here so it stays that way.
    const bottle = {
      vintageId: TIGNANELLO.vintageId,
      producer: "Antinori",
      wineName: "Tignanello",
    } as SommelierAnswer["bottles"][number];
    const fallback = (async () => ({
      source: "basic",
      text: null,
      basic: "pairing",
      bottles: [bottle],
      reason: "ai-off",
      annotations: [
        {
          vintageId: TIGNANELLO.vintageId,
          drink: drinkAnnotation(TIGNANELLO.drink),
          serving: {
            tempC: { min: 1, max: 2 },
            fridgeMinutes: 240,
            decant: null,
            glass: "small",
            basis: "style",
            tier: "colour",
          },
          reserved: null,
          where: whereAnnotation(TIGNANELLO),
        },
      ],
    })) as unknown as NonNullable<SommelierDeps["fallback"]>;
    const { answer } = await ask(ADVICE, {
      interactive: true,
      model: "none",
      parts: "fallback",
      fallback,
    });
    expect(answer.annotations).toHaveLength(1);
    expect(answer.interactive!.wines[0]!.serving).toBeNull();
  });
});
