import {
  AI_CONSENT_VERSIONS,
  InsightOutputSchema,
  type VintageInsightView,
  type WineSummary,
} from "@cellr/domain";
import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { fetchInsight, fetchMe } from "../../api/cellar";
import { ApiError, createApiClient, type Fetch } from "../../api/client";
import { createUnsureWithdrawals } from "../../api/consent";
import { withWriteFaults } from "../../api/faults";
import { meKey, wineInsightKey } from "../../api/keys";
import { createPersonRecovery } from "../../auth/person-recovery";
import { createSessionManager } from "../../auth/session";
import { createTokenStore } from "../../auth/token-store";
import { ENVIRONMENTS } from "../../config/env";
import { createAiConsentGate, meReader } from "../../scan/consent-gate";
import { scopeOf } from "../../scan/scope";
import { fakeCellr } from "../../test/fake-cellr";
import { fakeStorage, jsonResponse, tokens } from "../../test/fakes";
import { createCellarWrites } from "./actions";
import { ASK_WAIT, createInsightAsk, markOf, settledAsk, type AskKind } from "./insight-ask";

/**
 * ASKING THE AI, OVER THE REAL CLIENT: the session, API client, query cache and consent gate as runtime.ts wires them,
 * against the in-memory stand-in for CELLR's API, which counts every AI call.
 */

const WINE: WineSummary = {
  id: "wine-a",
  producer: "Domaine Fictif",
  name: "Cuvée Alpha",
  type: "red",
  countryCode: "FR",
  region: null,
};
const VINTAGE = "vintage-wine-a:2019";
const ANN = "user-a";
const CURRENT = {
  purpose: "wine" as const,
  version: AI_CONSENT_VERSIONS.wine,
  givenAt: "2026-12-01T00:00:00Z",
  withdrawnAt: null,
  revision: 1,
};
const PROFILE: Partial<VintageInsightView> = {
  insight: {
    output: InsightOutputSchema.parse({
      summary: "A ripe, fictional red.",
      style: "Full-bodied red",
      grapes: [],
      tasting: "",
      serving: null,
      decantMinutes: null,
      pairings: [],
      aging: "",
      confidence: "high",
    }),
    model: "m",
    generatedAt: "2026-12-20T10:00:00Z",
  },
};
const VALUE: Partial<VintageInsightView> = {
  valuation: {
    lowCents: 2000,
    highCents: 3000,
    currency: "EUR",
    basis: "",
    sources: [],
    valuedAt: "2026-12-20T10:00:00Z",
  },
  nextValuationAt: "2027-01-19T10:00:00Z",
};

async function stack(kind: AskKind, options: { consent?: "given" | "none" } = {}) {
  const server = fakeCellr();
  const h = server.household("Household A", [WINE]);
  h.bottles.push({
    id: "bottle-1",
    wineId: WINE.id,
    year: 2019,
    imageId: null,
    locationId: null,
    row: null,
    col: null,
  });
  h.ai = (asked) => (asked === "profile" ? PROFILE : VALUE);
  server.member(ANN, h, "access-1");
  server.askConsent();
  if (options.consent !== "none") server.setConsent(ANN, CURRENT);

  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  const session = createSessionManager({
    store: createTokenStore({
      storage: fakeStorage(),
      environment: "local",
      environments: ENVIRONMENTS,
      binding: "local|a|b",
    }),
    refresh: async () => tokens(2),
    now: () => 5_000,
    cleaners: [() => queryClient.clear()],
  });
  await session.restore();
  await session.adopt(tokens(1));
  /** Set by a test: answers instead of the server, or null to let the request through. */
  const line = { cut: (_method: string, _path: string): Response | null => null };
  const network = vi.fn<Fetch>(async (input, init) => {
    const path = new URL(input).pathname.replace("/api/v1", "");
    return line.cut(init.method ?? "GET", path) ?? server.fetch(input, init);
  });
  const { fetch, faults } = withWriteFaults(network);
  let recoverPerson: (refusedFor: string | null) => Promise<void> = async () => undefined;
  const api = createApiClient({
    baseUrl: "http://192.168.1.20:3000",
    session,
    fetch,
    onPersonChanged: (userId) => void recoverPerson(userId),
  });
  recoverPerson = createPersonRecovery({
    api,
    session,
    client: queryClient,
    dropScan: () => undefined,
  });
  const currentUser = () => session.getSnapshot().userId;
  const unsure = createUnsureWithdrawals();
  const gate = createAiConsentGate({
    readMe: meReader({ api, client: queryClient, currentUser }),
    unsure,
    production: true,
  });
  // The page is open: who it is for, and what is stored.
  await queryClient.fetchQuery({ queryKey: meKey(ANN), queryFn: () => fetchMe(api) });
  const key = wineInsightKey(ANN, h.id, VINTAGE);
  await queryClient.fetchQuery({ queryKey: key, queryFn: () => fetchInsight(api, VINTAGE) });
  const shown = () => queryClient.getQueryData<VintageInsightView>(key);
  const steps: string[] = [];
  const sleep = vi.fn(async (_ms: number) => undefined as void);
  const ask = createInsightAsk({
    kind,
    api,
    gate,
    userId: ANN,
    vintageId: VINTAGE,
    stillHere: () => {
      const now = scopeOf(currentUser(), queryClient);
      return now.userId === ANN && now.householdId === h.id;
    },
    shown,
    keep: (view) => queryClient.setQueryData(key, view),
    refresh: createCellarWrites({ api, queryClient, userId: ANN }).refresh,
    onChange: (state) => steps.push(state.step),
    sleep,
  });
  const posts = () => server.requests.filter((r) => r.method === "POST");
  return {
    server,
    h,
    unsure,
    session,
    queryClient,
    faults,
    line,
    ask,
    steps,
    sleep,
    shown,
    posts,
    key,
  };
}

const cutOff = (): never => {
  throw new TypeError("Network request failed");
};

describe("asking the AI about a wine", () => {
  it("opening the page asks nothing: only ask() does", async () => {
    const s = await stack("profile");
    s.ask.enter();
    s.ask.leave();
    s.ask.enter();
    expect(s.posts()).toEqual([]);
    expect(s.server.aiCalls).toEqual([]);
    expect(s.ask.state()).toEqual({ step: "idle" });
  });

  it.each([
    ["profile", "/insight"],
    ["value", "/value"],
  ] as const)(
    "a %s: with consent, one tap is one call, and the answer is shown",
    async (kind, end) => {
      const s = await stack(kind);
      const [first, second] = await Promise.all([s.ask.ask(), s.ask.ask()]);
      expect(first).toEqual({ step: "done" });
      expect(second).toEqual({ step: "done" });
      expect(s.posts().map((r) => r.path)).toEqual([
        `/cellar/${encodeURIComponent(VINTAGE)}${end}`,
      ]);
      expect(s.server.aiCalls).toEqual([`${kind} ${VINTAGE}`]);
      expect(markOf(kind, s.shown())).toBe("2026-12-20T10:00:00Z");
      expect(s.steps).toEqual(["asking", "done"]);
    },
  );

  it("without consent nothing is sent, and the page asks the person; after they allowed it, it goes", async () => {
    const s = await stack("profile", { consent: "none" });
    expect(await s.ask.ask()).toEqual({ step: "consent" });
    expect(s.posts()).toEqual([]);

    s.server.setConsent(ANN, CURRENT);
    expect(await s.ask.ask()).toEqual({ step: "done" });
    expect(s.server.aiCalls).toHaveLength(1);
  });

  it("not now: back to the start, nothing sent", async () => {
    const s = await stack("value", { consent: "none" });
    await s.ask.ask();
    s.ask.dismiss();
    expect(s.ask.state()).toEqual({ step: "idle" });
    expect(s.posts()).toEqual([]);
  });

  it("consent withdrawn after the gate said yes: the server refuses, and the page asks the person", async () => {
    const s = await stack("value");
    s.line.cut = (method) => {
      if (method === "POST") s.server.setConsent(ANN, null);
      return null;
    };
    expect(await s.ask.ask()).toEqual({ step: "consent" });
    expect(s.server.aiCalls).toEqual([]);
  });

  it("a withdrawal tapped after the gate said yes, while the token is renewed, stops the retry", async () => {
    const s = await stack("profile");
    let refused = 0;
    s.line.cut = (method) => {
      if (method !== "POST" || refused) return null;
      refused += 1;
      s.server.member(ANN, s.h, "access-2");
      s.unsure.set(ANN, true); // on the consent screen, before the renewed request goes
      return jsonResponse(401, { error: { code: "UNAUTHENTICATED", message: "" } });
    };
    expect(await s.ask.ask()).toEqual({ step: "consent" });
    expect(refused).toBe(1);
    expect(s.posts()).toEqual([]);
    expect(s.server.aiCalls).toEqual([]);
  });

  it("consent that cannot be read sends nothing, and says so", async () => {
    const s = await stack("profile");
    s.line.cut = (_method, path) => (path === "/me" ? cutOff() : null);
    const state = await s.ask.ask();
    expect(state).toMatchObject({ step: "failed", uncertain: false });
    expect(s.posts()).toEqual([]);
  });

  it("an answer that got lost is read from what the server stored: never a second AI call", async () => {
    const s = await stack("profile");
    s.faults.dropNextWriteResponse();
    expect(await s.ask.ask()).toEqual({ step: "done" });
    expect(s.steps).toEqual(["asking", "waiting", "done"]);
    expect(s.server.aiCalls).toHaveLength(1);
    expect(s.shown()?.insight?.output.summary).toBe("A ripe, fictional red.");
  });

  it("an answer that takes longer than the app waits is shown when the server has it", async () => {
    const s = await stack("value");
    s.line.cut = (method) => (method === "POST" ? cutOff() : null);
    s.sleep.mockImplementation(async () => {
      if (s.sleep.mock.calls.length === 3) s.h.insights.set(VINTAGE, VALUE);
    });
    expect(await s.ask.ask()).toEqual({ step: "done" });
    expect(s.sleep).toHaveBeenCalledTimes(3);
    expect(s.shown()?.valuation?.highCents).toBe(3000);
    expect(s.posts()).toEqual([]); // the one that was cut off never arrived, and none was sent after it
  });

  it("stops waiting in the end, uncertain; an answer that is stored later settles it", async () => {
    const s = await stack("value");
    s.line.cut = (method) => (method === "POST" ? cutOff() : null);
    const state = await s.ask.ask();
    expect(state).toMatchObject({ step: "failed", uncertain: true, before: null });
    expect(s.sleep.mock.calls.length * ASK_WAIT.everyMs).toBe(ASK_WAIT.forMs.value);
    expect(settledAsk(state, "value", s.shown())).toBe(state);
    expect(settledAsk(state, "value", { ...s.shown()!, ...VALUE })).toEqual({ step: "done" });
  });

  it("offline while waiting: two reads that fail end it", async () => {
    const s = await stack("profile");
    s.line.cut = (method, path) =>
      method === "POST" || path.endsWith("/insight") ? cutOff() : null;
    expect(await s.ask.ask()).toMatchObject({ step: "failed", uncertain: true });
    expect(s.sleep).toHaveBeenCalledTimes(1);
  });

  it("no trustworthy price: a definite answer, nothing to wait for", async () => {
    const s = await stack("value");
    s.h.ai = () => null;
    const state = await s.ask.ask();
    expect(state).toMatchObject({ step: "failed", uncertain: false });
    expect((state as { error: ApiError }).error.code).toBe("NOT_FOUND");
    expect(s.sleep).not.toHaveBeenCalled();
  });

  it("a value someone else looked up meanwhile is shown instead of the refusal", async () => {
    const s = await stack("value");
    s.h.insights.set(VINTAGE, VALUE); // the page still shows none
    expect(await s.ask.ask()).toEqual({ step: "done" });
    expect(s.server.aiCalls).toEqual([]);
    expect(s.shown()?.valuation?.lowCents).toBe(2000);
  });

  it("leaving before it was sent sends nothing", async () => {
    const s = await stack("profile");
    const asked = s.ask.ask();
    s.ask.leave();
    expect(await asked).toEqual({ step: "idle" });
    expect(s.posts()).toEqual([]);
  });

  it("leaving while it waits stops the reading", async () => {
    const s = await stack("profile");
    s.line.cut = (method) => (method === "POST" ? cutOff() : null);
    s.sleep.mockImplementation(async () => s.ask.leave());
    expect(await s.ask.ask()).toEqual({ step: "idle" });
    expect(s.sleep).toHaveBeenCalledTimes(1);
  });

  it("signed out while it is on its way: nothing is kept or shown", async () => {
    const s = await stack("profile");
    s.line.cut = (method) => {
      if (method === "POST") void s.session.wipe();
      return null;
    };
    expect(await s.ask.ask()).toEqual({ step: "idle" });
    expect(s.shown()).toBeUndefined();
  });

  it("the server says the session is someone else's: back to the start, never sent again", async () => {
    const s = await stack("profile");
    let sent = 0;
    s.line.cut = (method) => {
      if (method !== "POST") return null;
      sent += 1;
      return jsonResponse(409, { error: { code: "PERSON_CHANGED", message: "" } });
    };
    expect(await s.ask.ask()).toEqual({ step: "idle" });
    expect(sent).toBe(1);
    expect(s.server.aiCalls).toEqual([]);
  });

  it("another household became active before it was sent: nothing is sent", async () => {
    const s = await stack("profile");
    const other = s.server.household("Household B", []);
    s.server.member(ANN, other, "access-1"); // GET /me, read by the gate, says so
    expect(await s.ask.ask()).toEqual({ step: "idle" });
    expect(s.posts()).toEqual([]);
  });
});
