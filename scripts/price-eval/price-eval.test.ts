import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { VALUATION_LIMITS } from "@/server/ai/prompts/valuation";
import type { AiResult, AiUsage, LlmProvider } from "@/server/ai/types";
import { getAiEnv } from "@/server/env";
import { ask, reservationFor, type Saved } from "./ask";
import { APPROVED_USD_MICRO, openLedger } from "./ledger";
import { takeLock } from "./lock";
import { isInside, permission } from "./permission";
import { readReference } from "./reference";
import { compare, report, verdict } from "./report";
import { APP_DEFAULTS, shellDiffers } from "./settings";
import { tracing } from "./trace";
import { judgeNew, judgeOld, requestFor } from "./versions";
import { IN_ORDER, WINES } from "./wines";

// Every answer here is made up; nothing in this file sends a request.
const env = {
  apiKey: null,
  baseUrl: "https://ai.example/v1",
  visionModel: "gpt-6-luna",
  chatModel: "gpt-6-luna",
  adviceModel: "gpt-6-luna",
  reasoningEffort: "none",
} as const;
const usage = (over: Partial<AiUsage> = {}): AiUsage => ({
  model: "gpt-6-luna",
  tokensIn: 20_000,
  tokensOut: 1_000,
  webSearchCalls: 3,
  latencyMs: 1,
  reported: true,
  ...over,
});
const page = (over: object = {}) => ({
  name: "Shop",
  url: "https://shop.example/a",
  price: 10,
  vintage: 2019,
  bottle_ml: 750,
  same_wine: true,
  ...over,
});
const answered: AiResult<unknown> = {
  ok: true,
  value: { low: 10, high: 10, basis: "", sources: [page()] },
  usage: usage(),
  consulted: ["https://shop.example/a"],
};

let dir: string;
beforeEach(() => void (dir = mkdtempSync(path.join(tmpdir(), "price-eval-"))));
afterEach(() => rmSync(dir, { recursive: true, force: true }));
const file = () => path.join(dir, "ledger.jsonl");

async function run(
  answer: AiResult<unknown>,
  options: { max?: number; saved?: Saved[]; first?: AiResult<unknown> } = {},
) {
  const saved = options.saved ?? [];
  const said: string[] = [];
  let sent = 0;
  const provider = {
    generateObject: async () => ((sent += 1), (sent === 1 && options.first) || answer),
  } as unknown as LlmProvider;
  const ledger = openLedger(file(), options.max ?? APPROVED_USD_MICRO);
  const ended = await ask({
    env,
    provider,
    phase: "old",
    wines: WINES,
    ledger,
    has: (phase, id) => saved.some((s) => s.phase === phase && s.id === id),
    save: (s) => void saved.push(s),
    say: (line) => void said.push(line),
    httpStatus: () => 401,
  });
  return { ended, sent, saved, said, spent: ledger.spent() };
}

describe("nothing is sent without the owner", () => {
  const good = {
    phase: "old",
    ownerApproved: true,
    maxUsd: "2",
    key: "k\n",
    keyInRepository: false,
    shellDiffers: [],
  };
  it("needs the phase, the yes, a ceiling of at most $2 and a key", () => {
    expect(permission(good)).toEqual({ ok: true, phase: "old", maxMicro: 2_000_000, key: "k" });
    for (const bad of [
      { phase: undefined },
      { ownerApproved: false },
      { maxUsd: undefined },
      { maxUsd: "0" },
      { maxUsd: "2.01" },
      { maxUsd: "lots" },
      { key: null },
      { key: " \n" },
      { keyInRepository: true },
      { shellDiffers: ["baseUrl"] },
    ])
      expect(permission({ ...good, ...bad }).ok).toBe(false);
  });

  it("another address, model or effort in the shell is refused; the test's own are the app's defaults", () => {
    const names = ["BASE_URL", "MODEL_CHAT", "MODEL_VISION", "MODEL_ADVICE", "REASONING_EFFORT"];
    try {
      for (const name of names) vi.stubEnv(`AI_${name}`, "");
      vi.stubEnv("OPENAI_API_KEY", "the-shells-own");
      expect({ ...getAiEnv(), apiKey: null }).toEqual(APP_DEFAULTS);
      expect(shellDiffers(getAiEnv())).toEqual([]);
      vi.stubEnv("AI_BASE_URL", "https://elsewhere.example/v1");
      vi.stubEnv("AI_REASONING_EFFORT", "low");
      expect(shellDiffers(getAiEnv())).toEqual(["baseUrl", "reasoningEffort"]);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("knows a file inside the repository, on Windows in any case", () => {
    const root = path.resolve("some", "Repo");
    expect(isInside(root, path.join(root, "a", "key.txt"))).toBe(true);
    expect(isInside(root, path.join(root, "..key"))).toBe(true);
    for (const outside of ["key.txt", "Repo-2/key.txt"])
      expect(isInside(root, path.resolve("some", outside))).toBe(false);
    expect(isInside(root, path.join(root.toUpperCase(), "key.txt"))).toBe(
      process.platform === "win32",
    );
  });
});

describe("the $2.00", () => {
  it("is for all runs together, and a wine that was answered is not asked again", async () => {
    const first = await run(answered);
    expect(first).toMatchObject({ ended: "done", sent: 30 });
    const second = await run(answered, { saved: first.saved });
    expect(second).toMatchObject({ ended: "done", sent: 0, spent: first.spent });
    expect(() => openLedger(file(), APPROVED_USD_MICRO + 1)).toThrow();
  }, 30_000); // it writes some hundred lines to the disk, one by one

  it("stops before the call that might not fit", async () => {
    const one = reservationFor(env, "old", WINES[0]!);
    const r = await run(answered, { max: 2 * one });
    expect(r.ended).toBe("ceiling");
    expect(r.sent).toBeGreaterThan(0);
    expect(r.spent).toBeLessThanOrEqual(2 * one);
  });

  it("stops after one failure when it is the first call, and says the HTTP status", async () => {
    const r = await run({ ok: false, kind: "unavailable", usage: usage({ reported: false }) });
    expect(r).toMatchObject({ ended: "the first call failed", sent: 1, saved: [] });
    expect(r.said.at(-1)).toContain("HTTP 401");
    expect(r.spent).toBe(reservationFor(env, "old", WINES[0]!));
  });

  it("counts a call whose cost is unknown in full, and stops after three failures in a row", async () => {
    const lost = usage({ reported: false });
    const r = await run(
      { ok: false, kind: "timeout", usage: lost },
      { first: { ...answered, usage: lost } as AiResult<unknown> },
    );
    expect(r).toMatchObject({ ended: "failures", sent: 4 });
    // a time-out gave the person nothing: it is kept as that, and not paid for again
    expect(r.saved.map((s) => s.failed)).toEqual([null, "timeout", "timeout", "timeout"]);
    const held = WINES.slice(0, 4).reduce((sum, w) => sum + reservationFor(env, "old", w), 0);
    expect(r.spent).toBe(held);
  });

  it("counts a call that was sent and never came back", () => {
    openLedger(file(), APPROVED_USD_MICRO).reserve("old x", 60_000);
    expect(openLedger(file(), APPROVED_USD_MICRO).spent()).toBe(60_000);
  });

  it("stops when a call cost more than was held for it", async () => {
    const r = await run({ ...answered, usage: usage({ tokensIn: 900_000 }) });
    expect(r).toMatchObject({ ended: "over its reservation", sent: 1 });
  });

  it("only one paid run at a time; the place is given back afterwards", () => {
    const lock = path.join(dir, "running.lock");
    const giveBack = takeLock(lock);
    expect(() => takeLock(lock)).toThrow("Another paid run is busy");
    giveBack();
    takeLock(lock)();
    takeLock(lock)();
  });

  it("leaves room for all 30 with the new prompt, which goes first", () => {
    const all = WINES.reduce((sum, w) => sum + reservationFor(env, "new", w), 0);
    expect(all).toBeLessThan(APPROVED_USD_MICRO);
  });

  it("a ledger that is not right stops everything", () => {
    writeFileSync(file(), '[{"call":"x"}]');
    expect(() => openLedger(file(), APPROVED_USD_MICRO)).toThrow("cannot be read");
    expect(readFileSync(file(), "utf8")).toBe('[{"call":"x"}]');
  });
});

describe("the wines and the checks", () => {
  it("30 wines, ten of each kind, each with its own id", () => {
    expect(new Set(WINES.map((w) => w.id)).size).toBe(30);
    for (const group of ["supermarket", "wine shop", "classic"])
      expect(WINES.filter((w) => w.group === group)).toHaveLength(10);
    // asked one of each kind in turn, every one of them once
    expect(new Set(IN_ORDER).size).toBe(30);
    for (let i = 0; i < 30; i += 3)
      expect(IN_ORDER.slice(i, i + 3).map((w) => w.group)).toEqual([
        "supermarket",
        "wine shop",
        "classic",
      ]);
  });

  it("the old prompt is asked as it was, the new one as the app asks now", () => {
    const [before, after] = [requestFor("old", WINES[0]!), requestFor("new", WINES[0]!)];
    expect(before.user).not.toContain("market");
    expect(before.system).toHaveLength(1_496);
    expect(before).toMatchObject({ maxSearches: 4, maxOutputTokens: 700, timeoutMs: 60_000 });
    expect(after.user).toContain("Person's market: Netherlands and Belgium");
    // the app's own limits
    expect(after).toMatchObject(VALUATION_LIMITS);
    expect(reservationFor(env, "new", WINES[0]!)).toBeLessThan(
      reservationFor(env, "old", WINES[0]!),
    );
  });

  it("one answer, judged by the old and the new check", () => {
    const seen = ["https://shop.example/a"];
    const one = (over: object, range: object = { low: 10, high: 10 }) => ({
      ...range,
      basis: "",
      sources: [page(over)],
    });
    expect(judgeOld(one({}), seen, 2019).kind).toBe("value");
    expect(judgeOld(one({ bottle_ml: null }), seen, 2019).kind).toBe("none");
    expect(judgeNew(one({ bottle_ml: null }), seen, 2019).kind).toBe("value");
    expect(judgeOld(one({}, { low: null, high: null }), seen, 2019).kind).toBe("none");
    expect(judgeNew(one({}, { low: null, high: null }), seen, 2019).kind).toBe("value");
    expect(judgeNew(one({ vintage: 2020 }), seen, 2019)).toMatchObject({
      kind: "other vintages",
      reason: "other_vintage",
    });
  });

  it("the report says how it went, and PASS or FAIL over all 30 wines", () => {
    const save = (index: number, over: object): Saved => ({
      id: WINES[index]!.id,
      phase: "old",
      at: "2026-12-24T00:00:00Z",
      failed: null,
      answer: { low: 10, high: 10, basis: "", sources: [page(over)] },
      consulted: ["https://shop.example/a"],
      webCalls: 2,
      costMicro: 30_000,
      latencyMs: 20_000,
      trace: null,
    });
    const saved = WINES.map((w, i) =>
      save(i, { vintage: i === 4 ? 1999 : w.year, price: i === 7 ? null : 10 }),
    );
    const byHand = (eur: number) => ({ eur, page: "https://shop.example/b", seen: "2026-12-24" });
    const text = report("T", saved, "new", {
      [WINES[0]!.id]: byHand(11),
      [WINES[1]!.id]: byHand(50),
    });
    expect(text).toContain("with #352 alone the person sees a price: 28 of 30 (93%)");
    expect(text).toContain("with #353 too, a price or labelled other vintages: 29 of 30 (97%)");
    expect(text).toContain("reference price: 1 of 2");

    const ten = (eur: number, count = 10) =>
      Object.fromEntries(WINES.slice(10, 10 + count).map((w) => [w.id, byHand(eur)]));
    const good = verdict(saved, ten(11), []);
    expect(good).toContain("**#352 alone: PASS**");
    expect(good).toContain("by an AI agent with web search and page fetches: not by a person");
    expect(good).toContain("**With #353 too: PASS**");
    expect(verdict(saved, ten(50), [])).toContain("**#352 alone: FAIL**");
    expect(verdict(saved, ten(11), ["https://shop.example/a"])).toContain("**#352 alone: FAIL**");
    // too few reference prices, and nobody looked at the pages: said, not passed over
    expect(verdict(saved, ten(11, 9), null)).toContain(
      "**#352 alone: PASS on what could be judged (not enough to judge, not looked at yet)**",
    );
    // failed and unasked wines count as nothing found: 22 of 30 is less than 75%
    const some = saved.filter((_, i) => i !== 4 && i !== 7);
    const failed = some.map((s, i) => (i < 3 ? { ...s, failed: "timeout", answer: null } : s));
    expect(verdict(failed.slice(0, 25), {}, [])).toContain("22 of 30 (73%), needs 75%: FAIL");
    expect(verdict(failed.slice(0, 26), {}, [])).toContain("23 of 30 (77%), needs 75%: PASS");

    const fresh: Saved[] = [
      { ...saved[0]!, phase: "new", failed: "timeout", answer: null, costMicro: null },
      { ...saved[7]!, phase: "new", webCalls: 1, costMicro: 12_000, latencyMs: 8_000 },
    ];
    const took = compare(saved, fresh);
    expect(took).toContain("on the 2 wines");
    expect(took).toContain("| old | 2.0 | 2.0 | $0.0300 | $0.0300 | 20 s | 20 s | 0 | 0 |");
    expect(took).toContain("| new | 1.0 | 1.0 | $0.0120 | $0.0120 | 14 s | 20 s | 0 | 0 |");
  });

  it("a reference price says where and when it was read", () => {
    const id = WINES[0]!.id;
    const right = { eur: 9.99, page: "https://shop.example/a", seen: "2026-12-24" };
    expect(readReference({ [id]: right })).toEqual({ [id]: right });
    for (const bad of [
      { "not-a-wine-of-the-test": right },
      { [id]: 9.99 },
      { [id]: { ...right, page: "a shop" } },
      { [id]: { ...right, seen: undefined } },
      { [id]: { ...right, eur: 0 } },
      [],
    ])
      expect(() => readReference(bad)).toThrow("reference.json");
  });

  it("the raw answer is written down: statuses, addresses and lengths, never a page's text or the key", async () => {
    let sent: RequestInit | undefined;
    const answer = {
      status: "incomplete",
      incomplete_details: { reason: "max_output_tokens" },
      output: [
        {
          type: "web_search_call",
          status: "completed",
          action: { type: "search", sources: [{ url: "https://shop.example/a" }] },
          results: [{ url: "https://shop.example/a", snippet: "some page text" }],
        },
        {
          type: "web_search_call",
          status: "failed",
          action: { type: "open_page", url: "https://gone.example/a" },
        },
        {
          type: "message",
          content: [{ annotations: [{ type: "url_citation", url: "https://shop.example/a" }] }],
        },
      ],
    };
    const { fetcher, last, status } = tracing(async (_url, init) => {
      sent = init;
      return new Response(JSON.stringify(answer));
    });
    const response = await fetcher("https://ai.example/v1/responses", {
      headers: { authorization: "Bearer k-secret" },
      body: JSON.stringify({ model: "m", include: ["web_search_call.action.sources"] }),
    });
    expect(await response.json()).toEqual(answer);
    expect(status()).toBe(200);
    expect(JSON.parse(String(sent!.body))).toEqual({
      model: "m",
      include: ["web_search_call.action.sources", "web_search_call.results"],
    });
    expect(last()).toEqual({
      status: "incomplete",
      incomplete: "max_output_tokens",
      calls: [
        {
          status: "completed",
          type: "search",
          url: null,
          sources: ["https://shop.example/a"],
          results: [{ url: "https://shop.example/a", characters: 14 }],
        },
        {
          status: "failed",
          type: "open_page",
          url: "https://gone.example/a",
          sources: [],
          results: [],
        },
      ],
      cited: ["https://shop.example/a"],
    });
    expect(JSON.stringify(last())).not.toMatch(/k-secret|some page text/);
  });
});
