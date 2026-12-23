import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { AI_CONSENT_VERSIONS, type AiConsentPurpose } from "@cellr/domain";
import type { Db } from "@/server/db/clients";
import { aiConsentCheck } from "@/server/households/repository";
import { withBudget } from "./budget";
import {
  AI_TASK_PURPOSE,
  attemptGate,
  refusedForConsent,
  sentNothing,
  withConsent,
  type ConsentCheck,
} from "./consent";
import { createOpenAiProvider } from "./openai";
import type { AiTask, GenerateObjectRequest, LlmProvider } from "./types";

const env = {
  apiKey: "sk-test-secret",
  baseUrl: "https://ai.example/v1",
  visionModel: "vision-model",
  chatModel: "chat-model",
  adviceModel: "chat-model",
  reasoningEffort: "none" as const,
};
const Answer = z.object({ producer: z.string() });
const request = (
  over: Partial<GenerateObjectRequest<{ producer: string }>> = {},
): GenerateObjectRequest<{ producer: string }> => ({
  task: "label_extraction",
  model: "vision",
  system: "Read the label.",
  user: "Go.",
  schemaName: "answer",
  jsonSchema: { type: "object" },
  parse: (v) => Answer.parse(v),
  maxOutputTokens: 500,
  timeoutMs: 1000,
  ...over,
});
const reply = (content: string) =>
  new Response(
    JSON.stringify({
      choices: [{ message: { content } }],
      usage: { prompt_tokens: 900, completion_tokens: 60 },
    }),
    { status: 200, headers: { "content-type": "application/json" } },
  );

/** Counts every request that would leave for the provider. */
function network(...responses: Response[]) {
  const sent = vi.fn(async () => {
    const next = responses.shift();
    if (!next) throw new Error("no more responses");
    return next;
  });
  return { fetcher: sent as unknown as typeof fetch, sent };
}

/**
 * A session client that answers the consent read for one person (or fails), like RLS: a person reads only their own
 * rows, so another person's id finds nothing.
 */
function sessionDb(
  rows: Record<string, Partial<Record<AiConsentPurpose, Record<string, unknown>>>>,
  me: string,
  failure: { code: string; message: string } | null = null,
) {
  const reads: Array<{ userId: unknown; purpose: unknown }> = [];
  const db = {
    from: (table: string) => {
      expect(table).toBe("ai_consents");
      const filter: Record<string, unknown> = {};
      const chain = {
        select: () => chain,
        eq: (column: string, value: unknown) => {
          filter[column] = value;
          return chain;
        },
        maybeSingle: async () => {
          reads.push({ userId: filter.user_id, purpose: filter.purpose });
          if (failure) return { data: null, error: failure };
          const own = filter.user_id === me ? rows[me] : undefined;
          return { data: own?.[filter.purpose as AiConsentPurpose] ?? null, error: null };
        },
      };
      return chain;
    },
  };
  return { db: db as unknown as Db, reads };
}

const given = (purpose: AiConsentPurpose, over: Record<string, unknown> = {}) => ({
  purpose,
  text_version: AI_CONSENT_VERSIONS[purpose],
  given_at: "2026-12-22T10:00:00Z",
  withdrawn_at: null,
  revision: 1,
  ...over,
});

/** The provider as servicesFor builds it: consent outermost, then the budget, then the provider with the gate. */
function chain(check: ConsentCheck, fetcher: typeof fetch) {
  const hold = vi.fn(async () => "hold-1");
  const gate = attemptGate(check);
  const provider = withConsent(
    withBudget(
      createOpenAiProvider(env, fetcher, gate),
      () => ({ model: "vision-model", maxOutputTokens: 500 }),
      hold,
    ),
    gate,
  );
  return { provider, hold };
}

describe("every task needs a consent, and which", () => {
  it("label photos, shop photos, profiles and values are wine information; the chat is the Sommelier", () => {
    expect(AI_TASK_PURPOSE).toEqual({
      label_extraction: "wine",
      purchase_check: "wine",
      wine_insight: "wine",
      wine_valuation: "wine",
      sommelier_chat: "sommelier",
    });
  });

  it("the gate says yes only for a plain true, and asks for the task's own purpose", async () => {
    const check = vi.fn(async (p: AiConsentPurpose) => p === "wine");
    const gate = attemptGate(check);
    expect(await gate("label_extraction")).toBe(true);
    expect(await gate("sommelier_chat")).toBe(false);
    expect(check).toHaveBeenLastCalledWith("sommelier");
    expect(await attemptGate(async () => "yes" as unknown as boolean)("wine_insight")).toBe(false);
    expect(
      await attemptGate(async () => {
        throw new Error("database down");
      })("wine_insight"),
    ).toBe(false);
    expect(await gate("something_new" as AiTask)).toBe(false);
  });
});

describe("no external call without a current consent", () => {
  const states: Array<[string, Partial<Record<AiConsentPurpose, Record<string, unknown>>>]> = [
    ["never asked", {}],
    ["withdrawn", { wine: given("wine", { withdrawn_at: "2026-12-23T10:00:00Z", revision: 2 }) }],
    [
      "withdrawn before ever agreeing",
      { wine: given("wine", { text_version: null, given_at: null, withdrawn_at: "2026-12-23" }) },
    ],
    ["agreed to an older text", { wine: given("wine", { text_version: "wine-2020-01-01" }) }],
    ["agreed only to the Sommelier", { sommelier: given("sommelier") }],
    ["a purpose this code does not know", { wine: given("wine", { purpose: "marketing" }) }],
  ];
  for (const [name, rows] of states)
    it(`${name}: nothing sent, no budget held, and the answer says why`, async () => {
      const { db } = sessionDb({ me: rows }, "me");
      const { fetcher, sent } = network(reply(JSON.stringify({ producer: "X" })));
      const { provider, hold } = chain(aiConsentCheck(db, "me"), fetcher);
      const result = await provider.generateObject(request());
      expect(sent).not.toHaveBeenCalled();
      expect(hold).not.toHaveBeenCalled();
      expect(result).toMatchObject({ ok: false, kind: "consent", usage: { notSent: true } });
      expect(sentNothing(result)).toBe(true);
      expect(await provider.mayUse!("label_extraction")).toBe(false);
    });

  it("a consent record that cannot be read (a database error, the table missing): nothing sent", async () => {
    for (const failure of [
      { code: "57014", message: "canceling statement" },
      { code: "PGRST205", message: "table not found" },
    ]) {
      const { db } = sessionDb({ me: { wine: given("wine") } }, "me", failure);
      const { fetcher, sent } = network(reply(JSON.stringify({ producer: "X" })));
      const { provider, hold } = chain(aiConsentCheck(db, "me"), fetcher);
      expect(await provider.generateObject(request())).toMatchObject({ kind: "consent" });
      expect(sent).not.toHaveBeenCalled();
      expect(hold).not.toHaveBeenCalled();
    }
  });

  it("with a current consent the call goes out, read fresh as the person for the task's purpose", async () => {
    const { db, reads } = sessionDb({ me: { wine: given("wine") } }, "me");
    const { fetcher, sent } = network(reply(JSON.stringify({ producer: "Château X" })));
    const { provider, hold } = chain(aiConsentCheck(db, "me"), fetcher);
    expect(await provider.generateObject(request())).toMatchObject({
      ok: true,
      value: { producer: "Château X" },
    });
    expect(sent).toHaveBeenCalledTimes(1);
    expect(hold).toHaveBeenCalledTimes(1);
    // once in front of the budget, once right before the request
    expect(reads).toEqual([
      { userId: "me", purpose: "wine" },
      { userId: "me", purpose: "wine" },
    ]);
  });

  it("two people in one household with different answers: each gets their own", async () => {
    const rows = { a: { wine: given("wine") }, b: { wine: given("wine", { withdrawn_at: "x" }) } };
    const forA = network(reply(JSON.stringify({ producer: "A" })));
    const forB = network(reply(JSON.stringify({ producer: "B" })));
    const a = chain(aiConsentCheck(sessionDb(rows, "a").db, "a"), forA.fetcher);
    const b = chain(aiConsentCheck(sessionDb(rows, "b").db, "b"), forB.fetcher);
    expect((await a.provider.generateObject(request())).ok).toBe(true);
    expect(await b.provider.generateObject(request())).toMatchObject({ kind: "consent" });
    expect(forA.sent).toHaveBeenCalledTimes(1);
    expect(forB.sent).not.toHaveBeenCalled();
    // and a person's check never finds another person's consent (the session reads only its own rows)
    expect(await aiConsentCheck(sessionDb(rows, "b").db, "a")("wine")).toBe(false);
  });
});

describe("a withdrawal between attempts", () => {
  it("stops the repair: the first answer was unusable, the consent was withdrawn, nothing more is sent", async () => {
    let allowed = true;
    const gate = vi.fn(async () => allowed);
    const { fetcher, sent } = network(reply("not json"), reply(JSON.stringify({ producer: "X" })));
    const provider = createOpenAiProvider(
      env,
      async (...args) => {
        const response = await fetcher(...args);
        allowed = false; // withdrawn while the first answer was on its way
        return response;
      },
      gate,
    );
    const result = await provider.generateObject(request());
    expect(sent).toHaveBeenCalledTimes(1);
    expect(gate).toHaveBeenCalledTimes(2);
    // the first attempt was sent and paid for: its usage is kept, so it is recorded
    expect(result).toMatchObject({ ok: false, kind: "consent", usage: { tokensIn: 900 } });
    expect(result.usage.notSent).toBeUndefined();
    expect(sentNothing(result)).toBe(false);
  });

  it("a call with web search asks first too", async () => {
    const { fetcher, sent } = network();
    const result = await createOpenAiProvider(env, fetcher, async () => false).generateObject(
      request({ task: "wine_valuation", model: "chat", webSearch: true }),
    );
    expect(sent).not.toHaveBeenCalled();
    expect(result).toMatchObject({ ok: false, kind: "consent", usage: { notSent: true } });
  });

  it("withdrawn between the check in front of the budget and the request: nothing sent, the hold is kept for release", async () => {
    let checks = 0;
    const { fetcher, sent } = network(reply(JSON.stringify({ producer: "X" })));
    const { provider, hold } = chain(async () => ++checks === 1, fetcher);
    const result = await provider.generateObject(request());
    expect(hold).toHaveBeenCalledTimes(1);
    expect(sent).not.toHaveBeenCalled();
    expect(result).toMatchObject({ kind: "consent", usage: { notSent: true } });
    // a hold was taken: the usage is recorded, which releases it
    expect(result.usage.budgetHold).toBeDefined();
    expect(sentNothing(result)).toBe(false);
  });
});

describe("the consent gate in front of any provider", () => {
  it("never reaches the provider when the gate says no", async () => {
    const inner: LlmProvider = { generateObject: vi.fn() as never };
    const result = await withConsent(inner, async () => false).generateObject(request());
    expect(inner.generateObject).not.toHaveBeenCalled();
    expect(result).toEqual(refusedForConsent(""));
  });
});
