import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { COLUMNS, filledIn, judgePhoto } from "./columns";
import { compareReport } from "./compare-report";
import { compareWithToday, judge, parseKey, tally, type KeyEntry } from "./compare-score";
import { dryLines, madeUpAnswer } from "./dry-run";
import { judgedNote, withLimit } from "./plan";
import { LABEL_V3_SCHEMA, parseLabelV3, withEvidence, type LabelV3 } from "./label-v3";
import { openPurse, PurseEmpty } from "./purse";
import { mostItCosts, READERS, readPhoto, type ClaudeClient, type Lines } from "./readers";

const entry = (
  printed: KeyEntry["printed"]["value"],
  truth: KeyEntry["true"]["value"] = printed,
  more: Partial<KeyEntry["true"]> = {},
): KeyEntry => ({
  printed: { value: printed, sure: true },
  true: { value: truth, sure: true, ...more },
});

/** Made up: no real bottle. */
const PHOTO = {
  producer: entry("Domaine Voorbeeld"),
  name: entry("Cuvée Test"),
  vintage: entry(2019),
  type: entry(null, "red"),
  country: entry(null, "FR"),
  region: entry(null, "Bourgogne"),
  appellation: entry("Pommard"),
  grapes: entry(null, ["Pinot Noir"]),
};

const v3 = (over: Partial<LabelV3> = {}): LabelV3 => ({
  is_wine_label: true,
  text_lines: ["DOMAINE VOORBEELD", "Cuvée Test", "Appellation Pommard Contrôlée", "2019"],
  producer: "Domaine Voorbeeld",
  wine_name: "Cuvée Test",
  vintage: "2019",
  non_vintage: false,
  wine_type_words: "",
  wine_type: "",
  country_words: "",
  country_code: "",
  region: "",
  appellation: "Pommard",
  grapes: [],
  abv_percent: 0,
  volume_ml: 0,
  label_corners: [],
  confidence: { producer: "high", wine_name: "high", vintage: "high" },
  ...over,
});

describe("the stop on the money", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "purse-"));
  afterEach(() => rmSync(path.join(dir, "purse.jsonl"), { force: true }));

  it("refuses a request that could go over the limit, also with others still running", () => {
    const purse = openPurse(null, 100);
    purse.hold("a", 40);
    purse.hold("b", 40);
    expect(() => purse.hold("c", 40)).toThrow(PurseEmpty);
    purse.settle("a", 5);
    purse.hold("c", 40);
    expect(purse.total()).toBe(85);
  });

  it("keeps the whole amount when the cost never came back, and one limit over several runs", () => {
    const file = path.join(dir, "purse.jsonl");
    const first = openPurse(file, 100);
    first.hold("a", 60);
    first.settle("a", null);
    first.hold("b", 30);
    // cut off here
    const second = openPurse(file, 100);
    expect(second.total()).toBe(90);
    expect(() => second.hold("c", 11)).toThrow(PurseEmpty);
  });

  it("stops at a limit or a line that is no number, rather than let everything through", () => {
    expect(() => openPurse(null, Number.NaN).hold("a", 1)).toThrow(PurseEmpty);
    const file = path.join(dir, "purse.jsonl");
    for (const line of [
      '{"hold":"a","most":null}',
      '{"hold":"a","most":"5"}',
      '{"settle":"a","cost":-5}',
      '{"settle":"a"}',
      "null",
    ]) {
      writeFileSync(file, `${line}\n`);
      expect(() => openPurse(file, 100), line).toThrow(/cannot be read/);
    }
    const purse = openPurse(null, 100);
    purse.hold("a", 10);
    expect(() => purse.settle("a", Number.NaN)).toThrow(/cannot be read/);
    expect(purse.total()).toBe(10);
  });

  it("stops when a request cost more than was set aside for it", () => {
    const purse = openPurse(null, 100);
    purse.hold("a", 10);
    expect(() => purse.settle("a", 11)).toThrow(/more than/);
    expect(purse.total()).toBe(11);
  });
});

describe("what is fixed on the way", () => {
  const plan = { pilot: [1], frozen: "x", judged: { key: "k", scoring: "s" } };

  it("the first limit stays the limit", () => {
    const limited = withLimit(plan, 1.8);
    expect(limited).toEqual({ ...plan, limitUsd: 1.8 });
    expect(withLimit(limited!, 1.8)).toEqual(limited);
    expect(withLimit(limited!, 2)).toBeNull();
  });

  it("the report says when the key or the scoring is another one", () => {
    expect(judgedNote(plan, { key: "k", scoring: "s" })).toContain("are as they were");
    expect(judgedNote(plan, { key: "k2", scoring: "s" })).toMatch(/^CHANGED.*: the answer key\./);
    expect(judgedNote(plan, { key: "k2", scoring: "s2" })).toContain(
      "the answer key and the scoring",
    );
    expect(judgedNote({ pilot: [1], frozen: "x" }, plan.judged)).toContain("Not recorded");
    expect(judgedNote({ pilot: [1], frozen: null }, plan.judged)).toBe("");
  });
});

describe("one field against the key", () => {
  it("tells true from printed, and empty from wrong", () => {
    expect(judge("country", entry("FR"), "FR")).toBe("right");
    expect(judge("country", entry(null, "FR"), "FR")).toBe("added");
    expect(judge("country", entry(null, "FR"), "DE")).toBe("wrong");
    expect(judge("country", entry(null, "FR"), null)).toBe("empty");
    expect(judge("country", entry("FR"), null)).toBe("missed");
    expect(judge("vintage", entry(null), 2020)).toBe("wrong");
  });

  it("does not judge what the key is not sure of, unless the label settles it", () => {
    const unsure = { sure: false };
    expect(judge("producer", entry(null, null, unsure), "Someone")).toBe("unjudged");
    expect(judge("producer", entry("Voorbeeld", null, unsure), "Someone")).toBe("wrong");
    expect(judge("grapes", entry(null, ["Merlot"], unsure), ["Malbec"])).toBe("unjudged");
    // agreed beforehand: only these very words, and only as agreed
    const cutOff = entry("Huis Voorbeeld", "Huis Voorbeeld", {
      unjudged: ["Huis Voorbeeld Zonen"],
    });
    expect(judge("producer", cutOff, "HUIS VOORBEELD ZONEN")).toBe("unjudged");
    expect(judge("producer", cutOff, "Huis Voorbeeld")).toBe("right");
    expect(judge("producer", cutOff, "Zonen")).toBe("wrong");
  });

  it("knows a place under its other names", () => {
    expect(judge("region", entry("Burgundy", "Bourgogne"), "Bourgogne")).toBe("right");
    expect(judge("appellation", entry("Pommard"), "Appellation Pommard Contrôlée")).toBe("right");
    expect(judge("appellation", entry("Toscana"), "I.G.T. Toscana")).toBe("right");
    expect(judge("appellation", entry("Rioja"), "D.O.Ca. Rioja")).toBe("right");
    expect(judge("appellation", entry("Douro"), "PDO Douro")).toBe("right");
    expect(judge("appellation", entry("Saint-Émilion"), "Saint-Émilion Grand Cru")).toBe("wrong");
    const both = entry("Saint-Émilion", "Saint-Émilion", { accept: ["Saint-Émilion Grand Cru"] });
    expect(judge("appellation", both, "Saint-Émilion Grand Cru")).toBe("right");
  });

  it("takes a producer with or without the legal form of its company, and nothing else off", () => {
    for (const given of [
      "Bodegas Voorbeeld S.L.",
      "Bodegas Voorbeeld SA",
      "BODEGAS VOORBEELD, S.L.U.",
    ])
      expect(judge("producer", entry("Bodegas Voorbeeld"), given), given).toBe("right");
    expect(judge("producer", entry("Weingut Muster"), "Weingut Muster GmbH & Co. KG")).toBe(
      "right",
    );
    expect(judge("producer", entry("Voorbeeld SARL"), "Voorbeeld")).toBe("right");
    expect(judge("producer", entry("Voorbeeld"), "Ander S.L.")).toBe("wrong");
    expect(judge("name", entry("Alpha"), "Alpha SA")).toBe("wrong");
  });

  it("wants every printed grape, and none besides", () => {
    const printed = entry(["Shiraz", "Viognier"]);
    expect(judge("grapes", printed, ["Syrah", "Viognier"])).toBe("right");
    expect(judge("grapes", printed, ["Syrah"])).toBe("missed");
    expect(judge("grapes", printed, ["Syrah", "Viognier", "Merlot"])).toBe("wrong");
    expect(judge("grapes", entry(null, ["Merlot"]), ["Merlot"])).toBe("added");
    expect(judge("grapes", entry(null, ["Merlot"]), [])).toBe("empty");
  });

  it("refuses a key with a field missing", () => {
    const rest = { ...PHOTO, grapes: undefined };
    expect(() =>
      parseKey(JSON.parse(JSON.stringify({ photos: [{ photo: 1, fields: rest }] }))),
    ).toThrow(/grapes/);
    expect(parseKey({ photos: [{ photo: 1, fields: PHOTO }] }).size).toBe(1);
  });
});

describe("the rule agreed beforehand", () => {
  const outcome = (over: Partial<Record<keyof typeof PHOTO, string>>) =>
    tally(
      Object.keys(PHOTO).map((field) => ({
        photo: 1,
        field: field as never,
        verdict: (over[field as keyof typeof PHOTO] ?? "right") as never,
        given: "",
        flagged: false,
      })),
    );

  it("wants fewer wrong values and no more wrong countries", () => {
    const today = outcome({ region: "wrong", grapes: "wrong", type: "wrong" });
    expect(compareWithToday(today, outcome({})).better).toBe(true);
    expect(compareWithToday(today, today).better).toBe(false);
    expect(compareWithToday(today, outcome({ country: "wrong" })).better).toBe(false);
  });

  it("says so when the difference can be chance", () => {
    const { better, why } = compareWithToday(outcome({ region: "wrong" }), outcome({}));
    expect(better).toBe(true);
    expect(why.join()).toMatch(/chance/);
  });
});

describe("the candidate prompt", () => {
  it("asks for every field it checks", () => {
    expect([...LABEL_V3_SCHEMA.required].sort()).toEqual(Object.keys(v3()).sort());
    expect(() => parseLabelV3({ ...v3(), region: null })).toThrow();
  });

  it("leaves out a place, a grape and a year the copied words do not carry", () => {
    const { raw, dropped } = withEvidence(
      v3({ region: "Bourgogne", grapes: ["Pinot Noir"], vintage: "2018" }),
    );
    expect(raw).toMatchObject({ region: null, grapes: [], vintage: null, appellation: "Pommard" });
    expect(dropped).toEqual(["vintage", "region", "grapes"]);
  });

  it("wants words that name the country, not another country's place", () => {
    const lines = ["Product of France", "Rioja"];
    const read = (country_words: string, country_code: string) =>
      withEvidence(v3({ text_lines: lines, country_words, country_code })).raw.country_code;
    expect(read("Product of France", "FR")).toBe("FR");
    expect(read("Product of Italy", "IT")).toBeNull();
    expect(read("Rioja", "PT")).toBeNull();
  });

  it("keeps a producer it cannot find, with less confidence", () => {
    const { raw } = withEvidence(v3({ producer: "Voorbeeldhuis" }));
    expect(raw).toMatchObject({ producer: "Voorbeeldhuis", confidence: { producer: "low" } });
  });

  it("can be seen without that check", () => {
    const { raw, dropped } = withEvidence(v3({ region: "Bourgogne" }), false);
    expect(raw.region).toBe("Bourgogne");
    expect(dropped).toEqual([]);
  });
});

describe("the columns", () => {
  it("shows what our own rules add, and only there", () => {
    const answer = v3({ grapes: ["Shiraz"], text_lines: [...v3().text_lines, "Shiraz"] });
    const without = filledIn(answer, "v3", { evidence: true, rules: false }).got;
    expect(without).toMatchObject({ countryCode: null, region: null, grapes: ["Shiraz"] });
    const withRules = filledIn(answer, "v3", { evidence: true, rules: true }).got;
    expect(withRules).toMatchObject({
      countryCode: "FR",
      region: "Bourgogne",
      grapes: ["Syrah"],
    });
  });

  it("counts a wrong country the app points at apart", () => {
    const answer = {
      ...(madeUpAnswer("v2", PHOTO, 1) as object),
      country_code: "DE",
    };
    const country = (rules: boolean) =>
      judgePhoto(1, PHOTO, filledIn(answer, "v2", { evidence: true, rules })).find(
        (j) => j.field === "country",
      );
    expect(country(false)).toMatchObject({ verdict: "wrong", flagged: false });
    expect(country(true)).toMatchObject({ verdict: "wrong", flagged: true });
  });

  it("each belong to a reader", () => {
    expect(COLUMNS.every((c) => c.reader in READERS)).toBe(true);
  });
});

describe("a reader", () => {
  const photo = new Uint8Array([1, 2, 3]);
  const claudeAnswers = (message: object): Lines => ({
    openAiKey: "",
    fetcher: async () => {
      throw new Error("not for this one");
    },
    claude: { messages: { create: async () => message } } as unknown as ClaudeClient,
  });

  it.each(Object.keys(READERS))(
    "%s runs dry, and its cost stays under what was set aside",
    async (name) => {
      const purse = openPurse(null, 1_000_000);
      const reader = READERS[name]!;
      const reading = await readPhoto("x", reader, photo, dryLines(reader, PHOTO), purse);
      expect(reading.failed).toBeNull();
      expect(reading.answer).not.toBeNull();
      expect(purse.total()).toBe(reading.cost);
      expect(reading.cost).toBeGreaterThan(0);
      expect(reading.cost).toBeLessThan(mostItCosts(reader));
    },
  );

  it("asks OpenAI once: a misshapen answer is not asked for again", async () => {
    const fetcher = vi.fn(async () =>
      Response.json({
        choices: [{ message: { content: "{}" } }],
        usage: { prompt_tokens: 10, completion_tokens: 1 },
      }),
    );
    const purse = openPurse(null, 1_000_000);
    const lines = { ...claudeAnswers({}), fetcher: fetcher as unknown as typeof fetch };
    const reading = await readPhoto("x", READERS.A!, photo, lines, purse);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(reading).toMatchObject({ failed: "invalid", answer: null });
  });

  it("asks nothing when the money is gone", async () => {
    const fetcher = vi.fn();
    const lines = { ...claudeAnswers({}), fetcher: fetcher as unknown as typeof fetch };
    await expect(readPhoto("x", READERS.A!, photo, lines, openPurse(null, 1))).rejects.toThrow(
      PurseEmpty,
    );
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("takes a refused or cut-off answer of Claude for no answer, and still counts it", async () => {
    for (const stop_reason of ["refusal", "max_tokens", "schema_enforcement_failed"]) {
      const purse = openPurse(null, 1_000_000);
      const lines = claudeAnswers({
        stop_reason,
        content: [{ type: "text", text: JSON.stringify(v3()) }],
        usage: { input_tokens: 1000, output_tokens: 100 },
      });
      const reading = await readPhoto("x", READERS.E!, photo, lines, purse);
      expect(reading).toMatchObject({ failed: stop_reason, answer: null, cost: 150 });
      expect(purse.total()).toBe(150);
    }
  });

  it("asks Claude without retries, without thinking and in our shape", async () => {
    const create = vi.fn(async () => ({
      stop_reason: "end_turn",
      content: [{ type: "text", text: JSON.stringify(v3()) }],
      usage: { input_tokens: 1000, output_tokens: 100 },
    }));
    const lines = {
      ...claudeAnswers({}),
      claude: { messages: { create } } as unknown as ClaudeClient,
    };
    await readPhoto("x", READERS.E!, photo, lines, openPurse(null, 1_000_000));
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        model: "claude-haiku-5-5",
        thinking: { type: "disabled" },
        output_config: { format: { type: "json_schema", schema: LABEL_V3_SCHEMA } },
      }),
      expect.objectContaining({ maxRetries: 0 }),
    );
  });

  it("keeps the whole amount when no answer came back", async () => {
    const lines: Lines = {
      ...claudeAnswers({}),
      claude: {
        messages: {
          create: async () => Promise.reject(Object.assign(new Error(), { status: 529 })),
        },
      } as unknown as ClaudeClient,
    };
    const purse = openPurse(null, 1_000_000);
    const reading = await readPhoto("x", READERS.D!, photo, lines, purse);
    expect(reading).toMatchObject({ failed: "http 529", cost: null });
    expect(purse.total()).toBe(mostItCosts(READERS.D!));
  });
});

it("reports counts apart from values: only the second one names what a label says", () => {
  const key = new Map([
    [1, PHOTO],
    [2, PHOTO],
  ]);
  const answers = new Map(
    [1, 2].map((n) => [
      `A/${n}/1`,
      {
        answer: { ...(madeUpAnswer("v2", PHOTO, n) as object), country_code: "DE" },
        failed: null,
        tokensIn: 3000,
        tokensOut: 200,
        ms: 1000,
        cost: 500,
      },
    ]),
  );
  const { numbers, full } = compareReport({
    key,
    pilot: [1],
    answers,
    candidate: "x",
    note: "As it was.",
    dry: false,
  });
  expect(numbers).toContain("As it was.");
  expect(numbers).toContain("The other photos (1 photos)");
  expect(numbers).not.toContain("DE");
  expect(full).toContain("| country | wrong | DE | FR |");
});
