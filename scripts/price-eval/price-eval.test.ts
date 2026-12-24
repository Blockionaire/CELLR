import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { VALUATION_LIMITS } from "@/server/ai/prompts/valuation";
import type { AiResult, AiUsage, LlmProvider } from "@/server/ai/types";
import { ask, reservationFor, type Saved } from "./ask";
import { APPROVED_USD_MICRO, openLedger } from "./ledger";
import { permission } from "./permission";
import { asReleased, compare, hardest, report } from "./report";
import { tracing } from "./trace";
import { judgeNew, judgeOld, requestFor } from "./versions";
import { WINES } from "./wines";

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

async function run(answer: AiResult<unknown>, options: { max?: number; saved?: Saved[] } = {}) {
  const saved = options.saved ?? [];
  let sent = 0;
  const provider = {
    generateObject: async () => ((sent += 1), answer),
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
    say: () => {},
  });
  return { ended, sent, saved, spent: ledger.spent() };
}

describe("nothing is sent without the owner", () => {
  const good = { phase: "old", ownerApproved: true, maxUsd: "2", key: "k\n" };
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
    ])
      expect(permission({ ...good, ...bad }).ok).toBe(false);
  });
});

describe("the $2.00", () => {
  it("is for all runs together, and a wine that was answered is not asked again", async () => {
    const first = await run(answered);
    expect(first).toMatchObject({ ended: "done", sent: 30 });
    const second = await run(answered, { saved: first.saved });
    expect(second).toMatchObject({ ended: "done", sent: 0, spent: first.spent });
    expect(() => openLedger(file(), APPROVED_USD_MICRO + 1)).toThrow();
  });

  it("stops before the call that might not fit", async () => {
    const one = reservationFor(env, "old", WINES[0]!);
    const r = await run(answered, { max: 2 * one });
    expect(r.ended).toBe("ceiling");
    expect(r.sent).toBeGreaterThan(0);
    expect(r.spent).toBeLessThanOrEqual(2 * one);
  });

  it("counts a call whose cost is unknown in full, and stops after three failures in a row", async () => {
    const r = await run({ ok: false, kind: "timeout", usage: usage({ reported: false }) });
    expect(r).toMatchObject({ ended: "failures", sent: 3 });
    // a time-out gave the person nothing: it is kept as that, and not paid for again
    expect(r.saved.map((s) => s.failed)).toEqual(["timeout", "timeout", "timeout"]);
    const held = WINES.slice(0, 3).reduce((sum, w) => sum + reservationFor(env, "old", w), 0);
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

  it("the hardest wines are the ones without a price; the report says how it went", () => {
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
    expect(hardest(saved, 2).map((w) => w.id)).toEqual([WINES[7]!.id, WINES[4]!.id]);
    const text = report("T", saved, "new", { [WINES[0]!.id]: 11, [WINES[1]!.id]: 50 });
    expect(text).toContain("with #352 alone the person sees a price: 28 of 30 (93%)");
    expect(text).toContain("with #353 too, a price or labelled other vintages: 29 of 30 (97%)");
    expect(text).toContain("by hand: 1 of 2");

    // the new prompt's answer counts where it was asked, also when that was nothing
    const fresh: Saved[] = [
      { ...saved[0]!, phase: "new", failed: "timeout", answer: null, costMicro: null },
      { ...saved[7]!, phase: "new", webCalls: 1, costMicro: 12_000, latencyMs: 8_000 },
    ];
    const released = asReleased(saved, fresh);
    expect(released).toHaveLength(30);
    expect(report("T", released, "new")).toContain("#352 alone the person sees a price: 27 of 30");
    const took = compare(saved, fresh);
    expect(took).toContain("on the 2 wines");
    expect(took).toContain("| old | 2.0 | 2.0 | $0.0300 | $0.0300 | 20 s | 20 s | 0 | 0 |");
    expect(took).toContain("| new | 1.0 | 1.0 | $0.0120 | $0.0120 | 14 s | 20 s | 0 | 0 |");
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
    const { fetcher, last } = tracing(async (_url, init) => {
      sent = init;
      return new Response(JSON.stringify(answer));
    });
    const response = await fetcher("https://ai.example/v1/responses", {
      headers: { authorization: "Bearer k-secret" },
      body: JSON.stringify({ model: "m", include: ["web_search_call.action.sources"] }),
    });
    expect(await response.json()).toEqual(answer);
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
