/**
 * V1 golden: what Sommelier V1 sends to its model and what it answers, with no V1+ part on (CELLR_SOMMELIER unset,
 * empty, or naming nothing that is a part), pinned to a committed record. V1 must not change while V1+ parts are
 * built around it; the other tests compare V1 with V1 (parts off against parts off) and would stay green if V1
 * itself changed. This one fails on any change to:
 *
 * - the v6 prompt: `SOMMELIER_SYSTEM`, `SOMMELIER_SCHEMA` and `SOMMELIER_VERSION`, pinned by hash below (v7 is built
 *   from v6, so an edit to v6 changes V1 and v7 together);
 * - for each scenario: V1's exact request to the model (task, model kind, system prompt, user message, schema name,
 *   schema, max output tokens, timeout), what it spent and recorded, what it read, what it logged, and its exact answer.
 *
 * The record is `__golden__/v1-golden.snap` (JSON; the `.snap` extension keeps Prettier from reflowing it).
 *
 * Updating it deliberately, for a reviewed change to V1 (never to get a red test green):
 *   1. `pnpm --filter @cellr/web exec vitest run src/server/sommelier/v1-golden.test.ts -u` rewrites the record.
 *   2. A change to the v6 prompt or schema also fails the hash pin: put the hashes the failure prints in `V6` below,
 *      and give the prompt a new `SOMMELIER_VERSION` (the usage records and evaluations tell prompts apart by it).
 *   3. Read the record's diff in the pull request: every changed line is a change to what the person sees or what
 *      the model is asked, and says so in the description.
 *
 * The setup is a minimal copy of service.test.ts's fakes (that file is not shared on purpose: its fixtures move with
 * its own tests, which would move the golden).
 */
import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import {
  AskSommelierSchema,
  DomainError,
  parseSommelierParts,
  type AskSommelier,
  type CellarItem,
  type RawSommelier,
  type SommelierParts,
  type StorageUnitView,
  type TonightView,
} from "@cellr/domain";
import type { GenerateObjectRequest, LlmProvider } from "@/server/ai/types";
import {
  SOMMELIER_SCHEMA,
  SOMMELIER_SYSTEM,
  SOMMELIER_VERSION,
} from "@/server/ai/prompts/sommelier";

const logged = vi.hoisted(() => [] as Array<{ level: string; event: string }>);
vi.mock("@/server/log", () => ({
  logInfo: (event: string) => logged.push({ level: "info", event }),
  logWarn: (event: string) => logged.push({ level: "warn", event }),
  logError: (event: string) => logged.push({ level: "error", event }),
}));

const { createSommelierService } = await import("./service");

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

/** The v6 prompt as V1 sends it. A change here is a new prompt version: see the header. */
const V6 = {
  version: "sommelier_chat@v6",
  system: "9e26932f655c0d50c14600d8e22150631ccc1edd5149710bd69924f2ceb8f68b",
  schema: "98729e5ab68ebebfcef766817cbfbf564ce01d0b412facb653df0922d29cf519",
};

describe("the v6 prompt is pinned", () => {
  it("SOMMELIER_VERSION, SOMMELIER_SYSTEM and SOMMELIER_SCHEMA are exactly the reviewed v6", () => {
    expect(SOMMELIER_VERSION).toBe(V6.version);
    expect(sha256(SOMMELIER_SYSTEM), "SOMMELIER_SYSTEM changed").toBe(V6.system);
    expect(sha256(JSON.stringify(SOMMELIER_SCHEMA)), "SOMMELIER_SCHEMA changed").toBe(V6.schema);
  });
});

// ---- The world V1 answers in (fixed: every id, name and number is part of the record) -------------------------

const drink = {
  source: "estimate",
  reliable: false,
  uncertain: false,
  phase: "peak",
  from: 2014,
  until: 2030,
  urgency: 5,
  yearsUntilOpen: null,
  yearsLeft: 4,
  position: 0.5,
} as const;
const item = (n: number, over: Partial<CellarItem>): CellarItem => ({
  vintageId: `${(0x700000 + n).toString(16)}dd-0000-4000-8000-000000000000`,
  wineId: `w${n}`,
  producer: `Producer ${n}`,
  wineName: `Wine ${n}`,
  type: "red",
  year: 2015,
  region: "Bordeaux",
  countryCode: "FR",
  count: 2,
  places: ["Fridge"],
  unplaced: 0,
  image: null,
  favorite: false,
  rating: null,
  drink: { ...drink },
  ...over,
});
const CELLAR: CellarItem[] = [
  item(1, { producer: "Château Margaux", wineName: "Pavillon Rouge", count: 3 }),
  item(2, {
    producer: "Bollinger",
    wineName: "Special Cuvée",
    type: "sparkling",
    year: null,
    region: "Champagne",
  }),
  item(3, {
    producer: "Antinori",
    wineName: "Tignanello",
    year: 2018,
    count: 6,
    region: "Tuscany",
    countryCode: "IT",
    reserved: { count: 2, title: "Anniversary", on: null },
    drink: { ...drink, phase: "ready", from: 2022, until: 2035 },
  }),
  item(4, {
    producer: "William Fèvre",
    wineName: "Chablis Premier Cru",
    type: "white",
    year: 2020,
    region: "Burgundy",
    places: ["Cellar rack"],
    drink: { ...drink, phase: "past", from: 2022, until: 2025, yearsLeft: -1 },
  }),
];
const STORAGE: StorageUnitView[] = [];
const ref = (i: CellarItem) => i.vintageId.replace(/-/g, "").slice(0, 6);
const [margaux, bollinger, tignanello, chablis] = CELLAR as [
  CellarItem,
  CellarItem,
  CellarItem,
  CellarItem,
];

type Model =
  { answer: RawSommelier } | { fails: "unavailable" | "invalid" | "timeout" | "budget" } | "none";

interface Scenario {
  texts: string[];
  mode?: "tonight";
  budget?: "mid";
  locale: "en" | "nl";
  cellar: CellarItem[];
  model: Model;
  /** The chat budget is used up. */
  limited?: boolean;
}

const SCENARIOS: Record<string, Scenario> = {
  "pairing, English": {
    texts: ["What goes with roast lamb?"],
    locale: "en",
    cellar: CELLAR,
    model: {
      answer: {
        answer: "Open the Pavillon Rouge: its ripe Bordeaux fruit suits the lamb.",
        bottle_refs: [ref(margaux), "nosuch", ref(tignanello)],
        verdict: "match",
        buy: [],
        used_taste: false,
      },
    },
  },
  "pairing, Dutch": {
    texts: ["Wat past bij gegrilde zalm?"],
    locale: "nl",
    cellar: CELLAR,
    model: {
      answer: {
        answer: "De Chablis kan, maar is wat licht voor gegrilde zalm.",
        bottle_refs: [ref(chablis)],
        verdict: "partial",
        buy: [
          { wine: "Pouilly-Fuissé, bv. Domaine Ferret", why: "Voller wit.", price: "ongeveer €30" },
        ],
        used_taste: false,
      },
    },
  },
  "a follow-up": {
    texts: [
      "What should I open this weekend?",
      "The Tignanello is ready; two of its six bottles are reserved for your anniversary.",
      "And with oysters on Friday?",
    ],
    locale: "en",
    cellar: CELLAR,
    model: {
      answer: {
        answer: "With oysters, the Bollinger.",
        bottle_refs: [ref(bollinger)],
        verdict: "match",
        buy: [],
        used_taste: false,
      },
    },
  },
  "tonight, with a budget": {
    texts: ["Wat drinken we vanavond bij Thaise curry?"],
    mode: "tonight",
    budget: "mid",
    locale: "nl",
    cellar: CELLAR,
    model: {
      answer: {
        answer: "Niets in je kelder past echt bij de pittige curry.",
        bottle_refs: [],
        verdict: "none",
        buy: [
          {
            wine: "Riesling Kabinett, bv. Dr. Loosen",
            why: "Zoetje tegen de pit.",
            price: "ongeveer €18",
          },
        ],
        used_taste: false,
      },
    },
  },
  "a question of fact": {
    texts: ["How many bottles of Tignanello do I have?"],
    locale: "en",
    cellar: CELLAR,
    model: {
      answer: {
        answer: "You have 6 bottles of Tignanello 2018; 2 are reserved.",
        bottle_refs: [ref(tignanello)],
        verdict: "not_pairing",
        buy: [],
        used_taste: false,
      },
    },
  },
  "the model is down": {
    texts: ["What goes with roast lamb?"],
    locale: "en",
    cellar: CELLAR,
    model: { fails: "unavailable" },
  },
  "the model's answer fails its check": {
    texts: ["What goes with roast lamb?"],
    locale: "en",
    cellar: CELLAR,
    model: { fails: "invalid" },
  },
  "no model configured": {
    texts: ["What goes with roast lamb?"],
    locale: "en",
    cellar: CELLAR,
    model: "none",
  },
  "the chat budget is used up": {
    texts: ["Which wine should I open tonight?"],
    locale: "en",
    cellar: CELLAR,
    model: { answer: { answer: "Never asked.", bottle_refs: [] } },
    limited: true,
  },
  "an empty cellar": {
    texts: ["What should I open?"],
    locale: "en",
    cellar: [],
    model: { answer: { answer: "Never asked.", bottle_refs: [] } },
  },
  "an empty cellar, tonight": {
    texts: ["What goes with a cheese board?"],
    mode: "tonight",
    locale: "en",
    cellar: [],
    model: {
      answer: {
        answer: "Your cellar is empty; a Jura Savagnin would suit the cheese.",
        bottle_refs: [],
        verdict: "none",
        buy: [{ wine: "Arbois Savagnin, e.g. Tissot", why: "Nutty.", price: "about €25" }],
        used_taste: false,
      },
    },
  },
};

/** CELLR_SOMMELIER values with no part on: each must give the same record. */
const NO_PARTS: Array<[string, SommelierParts | undefined]> = [
  ["absent", undefined],
  ["empty", parseSommelierParts("")],
  ["blank", parseSommelierParts(" , ")],
  ["names that are not parts", parseSommelierParts("all,sommelier_engine")],
];

async function run(scenario: Scenario, parts: SommelierParts | undefined) {
  const record = {
    requests: [] as Array<Record<string, unknown>>,
    spent: 0,
    usage: [] as Array<{ householdId: string | null; task: string; status: string }>,
    tonight: [] as Array<{ dish: string | null; occasion: string }>,
    storageRead: 0,
    racksRead: 0,
  };
  logged.length = 0;
  const llm: LlmProvider = {
    async generateObject<T>(request: GenerateObjectRequest<T>) {
      record.requests.push({
        task: request.task,
        model: request.model,
        systemSha256: sha256(request.system),
        user: request.user,
        schemaName: request.schemaName,
        jsonSchemaSha256: sha256(JSON.stringify(request.jsonSchema)),
        maxOutputTokens: request.maxOutputTokens,
        timeoutMs: request.timeoutMs,
        ...(request.temperature !== undefined ? { temperature: request.temperature } : {}),
        ...(request.webSearch !== undefined ? { webSearch: request.webSearch } : {}),
        ...(request.images !== undefined ? { images: request.images.length } : {}),
      });
      const usage = { model: "chat-model", tokensIn: 600, tokensOut: 80, latencyMs: 900 };
      const model = scenario.model;
      if (model === "none") throw new Error("unreachable: no model");
      if ("fails" in model) return { ok: false as const, kind: model.fails, usage };
      return { ok: true as const, value: request.parse(model.answer), usage };
    },
  };
  const items = scenario.cellar;
  const service = createSommelierService({
    cellar: async () => ({
      items,
      bottleCount: items.reduce((s, i) => s + i.count, 0),
      wineCount: items.length,
    }),
    storage: async () => {
      record.storageRead += 1;
      return STORAGE;
    },
    racks: async () => {
      record.racksRead += 1;
      return { units: [], unplaced: [] };
    },
    tonight: async (request): Promise<TonightView> => {
      record.tonight.push({ dish: request.dish, occasion: request.occasion });
      return {
        dish: request.dish,
        occasion: request.occasion,
        considered: items.length,
        personal: false,
        picks: items.slice(0, 2).map((i, idx) => ({
          slot: (["best", "alternative"] as const)[idx]!,
          match: "good" as const,
          reasons: [],
          vintageId: i.vintageId,
          bottleId: `b${idx}`,
          producer: i.producer,
          wineName: i.wineName,
          type: i.type,
          year: i.year,
          region: i.region,
          countryCode: i.countryCode,
          count: i.count,
          place: null,
          drinkPhase: i.drink.phase,
        })),
      };
    },
    llm: scenario.model === "none" ? null : llm,
    ...(parts ? { parts } : {}),
    now: () => new Date("2026-11-23T12:00:00Z"),
    spend: async () => {
      if (scenario.limited) throw new DomainError("RATE_LIMITED");
      record.spent += 1;
    },
    householdId: async () => "h1",
    locale: async () => scenario.locale,
    recordUsage: async ({ householdId, task, status }) => {
      record.usage.push({ householdId, task, status });
    },
  });
  // As the route hands it over: parsed, with its defaults.
  const request: AskSommelier = AskSommelierSchema.parse({
    messages: scenario.texts.map((text, i) => ({
      role: i % 2 === (scenario.texts.length - 1) % 2 ? "user" : "assistant",
      text,
    })),
    ...(scenario.mode ? { mode: scenario.mode } : {}),
    ...(scenario.budget ? { budget: scenario.budget } : {}),
  });
  const models: string[] = [];
  const answer = await service.ask(request, { model: (id) => models.push(id) });
  return { ...record, logged: [...logged], observedModels: models, answer };
}

describe("V1 golden: every scenario, with no V1+ part on, is exactly the committed record", () => {
  it("records the same request and answer for each scenario, whatever 'no part' looks like", async () => {
    const scenarios: Record<string, unknown> = {};
    for (const [name, scenario] of Object.entries(SCENARIOS)) {
      // One after another: the log is shared.
      const runs = [];
      for (const [, parts] of NO_PARTS) runs.push(await run(scenario, parts));
      const [first, ...others] = runs;
      for (const [k, other] of others.entries())
        expect(other, `${name}: CELLR_SOMMELIER ${NO_PARTS[k + 1]![0]}`).toEqual(first);
      scenarios[name] = first;
    }
    const golden = {
      prompt: {
        version: SOMMELIER_VERSION,
        systemSha256: sha256(SOMMELIER_SYSTEM),
        jsonSchemaSha256: sha256(JSON.stringify(SOMMELIER_SCHEMA)),
      },
      scenarios,
    };
    await expect(`${JSON.stringify(golden, null, 2)}\n`).toMatchFileSnapshot(
      "./__golden__/v1-golden.snap",
    );
  });

  it("every request V1 sends is the v6 prompt and schema", async () => {
    for (const scenario of Object.values(SCENARIOS)) {
      const { requests } = await run(scenario, undefined);
      for (const r of requests) {
        expect(r.systemSha256).toBe(V6.system);
        expect(r.jsonSchemaSha256).toBe(V6.schema);
        expect(r.schemaName).toBe("sommelier_answer");
        expect(r.maxOutputTokens).toBe(900);
      }
    }
  });
});
