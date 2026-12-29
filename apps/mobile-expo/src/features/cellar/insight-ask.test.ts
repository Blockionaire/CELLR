import {
  AI_CONSENT_VERSIONS,
  InsightOutputSchema,
  type VintageInsightView,
  type WineSummary,
} from "@cellr/domain";
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchInsight, fetchMe } from "../../api/cellar";
import { ApiError, createApiClient, type Fetch } from "../../api/client";
import { createUnsureWithdrawals } from "../../api/consent";
import { PAID_ASK_TIMEOUT_MS } from "../../api/insight";
import { withWriteFaults } from "../../api/faults";
import { meKey, wineInsightKey } from "../../api/keys";
import { createPersonRecovery, type PersonRecovery } from "../../auth/person-recovery";
import { createSessionManager } from "../../auth/session";
import { createTokenStore } from "../../auth/token-store";
import { ENVIRONMENTS } from "../../config/env";
import { createAiConsentGate, meReader } from "../../scan/consent-gate";
import { scopeOf } from "../../scan/scope";
import { fakeCellr } from "../../test/fake-cellr";
import {
  deferred,
  fakeStorage,
  fakeWipeParts,
  jsonResponse,
  settle,
  tokens,
} from "../../test/fakes";
import { wipeCleaners } from "../../wipe";
import { createCellarWrites } from "./actions";
import { errorText } from "./errors";
import {
  ASK_SLOW_MS,
  ASK_WAIT,
  askProblem,
  createInsightAsk,
  markOf,
  offersAgain,
  settledAsk,
  type AskFor,
  type AskKind,
} from "./insight-ask";
import { askKey, createInsightAsks } from "./insight-asks";

/**
 * ASKING THE AI, OVER THE REAL CLIENT: the session, API client, query cache and consent gate as runtime.ts wires them,
 * against the in-memory stand-in for CELLR's API, which counts every AI call. A page is what useInsightAsk makes of the
 * asks under way (insight-asks.ts): it subscribes while it is open and passes on a tap.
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

/** The server found no price and kept that. */
const MISSED: Partial<VintageInsightView> = {
  priceMiss: {
    lookedUpAt: "2026-12-20T10:00:00Z",
    otherVintages: {
      cents: 1800,
      currency: "EUR",
      fromYear: 2020,
      toYear: 2021,
      sources: [{ name: "Shop", url: "https://shop.example/w" }],
    },
  },
  nextValuationAt: "2027-01-03T10:00:00Z",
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
  const asks = createInsightAsks();
  const session = createSessionManager({
    store: createTokenStore({
      storage: fakeStorage(),
      environment: "local",
      environments: ENVIRONMENTS,
      binding: "local|a|b",
    }),
    refresh: async () => tokens(2),
    now: () => 5_000,
    cleaners: wipeCleaners({ ...fakeWipeParts(queryClient).parts, insightAsks: asks }),
  });
  await session.restore();
  await session.adopt(tokens(1));
  /** Set by a test: answers instead of the server, or null to let the request through. */
  const line = {
    cut: (_method: string, _path: string): Response | null => null,
    /** Set by a test: the server has the request, and its answer waits for this. */
    slow: null as Promise<void> | null,
  };
  const network = vi.fn<Fetch>(async (input, init) => {
    const path = new URL(input).pathname.replace("/api/v1", "");
    const answer = line.cut(init.method ?? "GET", path) ?? (await server.fetch(input, init));
    if (init.method === "POST" && line.slow)
      await Promise.race([
        line.slow,
        new Promise((_, reject) =>
          init.signal?.addEventListener("abort", () => reject(new Error("aborted"))),
        ),
      ]);
    return answer;
  });
  const { fetch, faults } = withWriteFaults(network);
  let recoverPerson: PersonRecovery = Object.assign(async () => undefined, {
    household: async () => undefined,
  });
  const api = createApiClient({
    baseUrl: "http://192.168.1.20:3000",
    session,
    fetch,
    onPersonChanged: (userId) => void recoverPerson(userId),
    expectedHousehold: () => scopeOf(session.getSnapshot().userId, queryClient).householdId,
    onHouseholdChanged: () => void recoverPerson.household(),
  });
  recoverPerson = createPersonRecovery({
    api,
    session,
    client: queryClient,
    dropScan: () => asks.clear(),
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
  const sleep = vi.fn(async (_ms: number) => undefined as void);
  /** Opens a wine's page: this wine's, of this kind and for Ann, unless said otherwise. */
  const open = (
    other: { userId?: string; householdId?: string; vintageId?: string; kind?: AskKind } = {},
  ) => {
    const id = { userId: ANN, householdId: h.id, vintageId: VINTAGE, kind, ...other };
    const own = wineInsightKey(id.userId, id.householdId, id.vintageId);
    const name = askKey(id);
    const seen: string[] = [];
    const leave = asks.subscribe(name, () => seen.push(asks.state(name).step));
    return {
      seen,
      leave,
      state: () => asks.state(name),
      dismiss: () => asks.dismiss(name),
      ask: (what?: AskFor) =>
        asks.ask(
          name,
          (links) =>
            createInsightAsk({
              links,
              kind: id.kind,
              api,
              gate,
              userId: id.userId,
              vintageId: id.vintageId,
              stillHere: () => {
                const now = scopeOf(currentUser(), queryClient);
                return now.userId === id.userId && now.householdId === id.householdId;
              },
              shown: () => queryClient.getQueryData(own),
              keep: (view) => queryClient.setQueryData(own, view),
              refresh: createCellarWrites({ api, queryClient, userId: id.userId }).refresh,
              sleep,
            }),
          what,
        ),
    };
  };
  const ask = open();
  const steps = ask.seen;
  const posts = () => server.requests.filter((r) => r.method === "POST");
  return {
    server,
    h,
    unsure,
    session,
    queryClient,
    faults,
    line,
    writes: createCellarWrites({ api, queryClient, userId: ANN }),
    api,
    asks,
    open,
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
    s.ask.leave();
    s.open();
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

  it("a profile the server could not keep stays on the page, also when the page is read again after it", async () => {
    const s = await stack("profile");
    const before = s.shown();
    s.h.ai = () => ({ insight: { ...PROFILE.insight!, kept: false } });
    let reads = 0;
    s.line.cut = (method, path) => {
      if (method !== "GET" || !path.endsWith("/insight")) return null;
      reads += 1;
      return jsonResponse(200, before);
    };
    // the page is open: what is made out of date is read again
    const close = new QueryObserver(s.queryClient, {
      queryKey: s.key,
      queryFn: () => fetchInsight(s.api, VINTAGE),
      staleTime: Infinity,
    }).subscribe(() => undefined);
    expect(await s.ask.ask()).toEqual({ step: "done" });
    expect(reads).toBe(1);
    expect(s.shown()?.insight).toMatchObject({ kept: false, output: { style: "Full-bodied red" } });
    close();
  });

  it("only the rewrite button names a language, not another tap on a page that offers it", async () => {
    const s = await stack("profile");
    s.queryClient.setQueryData<VintageInsightView>(s.key, (view) => ({
      ...view!,
      insight: { ...PROFILE.insight!, language: "nl", rewriteIn: "en" },
    }));
    await s.ask.ask();
    expect(s.posts().at(-1)!.body).toEqual({});
    await s.ask.ask({ rewriteIn: "en" });
    expect(s.posts().at(-1)!.body).toEqual({ rewriteIn: "en" });
    // the next plain tap is a plain one again
    await s.ask.ask();
    expect(s.posts().at(-1)!.body).toEqual({});
  });

  it("trying again, also after the consent was given, asks what the tap before asked", async () => {
    const s = await stack("profile", { consent: "none" });
    expect(await s.ask.ask({ rewriteIn: "en" })).toEqual({ step: "consent" });
    expect(s.posts()).toEqual([]);
    s.server.setConsent(ANN, CURRENT);
    await s.ask.ask("again");
    expect(s.posts().at(-1)!.body).toEqual({ rewriteIn: "en" });
  });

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

  it("no price, and the server kept that: the page shows it, from one request", async () => {
    const s = await stack("value");
    s.h.ai = () => MISSED;
    expect(await s.ask.ask()).toEqual({ step: "done" });
    expect(s.shown()).toMatchObject({ ...MISSED, valuation: null });
    expect(s.server.aiCalls).toHaveLength(1);
    // asked again by a page that does not know it yet: refused before anything is paid, and shown there too
    expect(await s.ask.ask()).toEqual({ step: "done" });
    expect(s.server.aiCalls).toHaveLength(1);
  });

  it("no price, but the answer was lost: what the server kept is found, and nothing is asked again", async () => {
    const s = await stack("value");
    s.line.cut = (method) => (method === "POST" ? cutOff() : null);
    s.sleep.mockImplementation(async () => void s.h.insights.set(VINTAGE, MISSED));
    expect(await s.ask.ask()).toEqual({ step: "done" });
    expect(s.shown()?.priceMiss).toEqual(MISSED.priceMiss);
    expect(s.server.aiCalls).toEqual([]);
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

  it("leaving while it waits: it goes on, and what the server stored is there", async () => {
    const s = await stack("profile");
    s.line.cut = (method) => (method === "POST" ? cutOff() : null);
    s.sleep.mockImplementation(async () => {
      s.ask.leave();
      if (s.sleep.mock.calls.length === 2) s.h.insights.set(VINTAGE, PROFILE);
    });
    expect(await s.ask.ask()).toEqual({ step: "done" });
    expect(s.shown()?.insight?.output.summary).toBe("A ripe, fictional red.");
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

describe("an answer that takes long (the paid asks wait longer than other requests)", () => {
  /** The server has the request at once, and its answer comes after `ms`. */
  async function slow(kind: AskKind, ms: number) {
    const s = await stack(kind);
    vi.useFakeTimers();
    s.line.slow = new Promise<void>((answer) => setTimeout(answer, ms));
    return s;
  }
  afterEach(() => void vi.useRealTimers());

  it("no trustworthy price after 40 s: one request, that sentence, and no second try offered with it", async () => {
    const s = await slow("value", 40_000);
    s.h.ai = () => null;
    const asked = s.ask.ask();
    await vi.advanceTimersByTimeAsync(40_000);
    const state = await asked;
    expect(state).toMatchObject({ step: "failed", uncertain: false });
    if (state.step !== "failed") return;
    expect(askProblem("value", state.error)).toBe("noPrice");
    expect(offersAgain("value", state)).toBe(false);
    expect(s.steps).toEqual(["asking", "waiting", "failed"]);
    expect(s.posts()).toHaveLength(1);
    expect(s.server.aiCalls).toHaveLength(1);
    expect(s.sleep).not.toHaveBeenCalled(); // nothing stored is looked for: the server said how it ended
  });

  it.each(["profile", "value"] as const)(
    "a %s that comes after 50 s is shown; meanwhile the page may be left and opened again",
    async (kind) => {
      const s = await slow(kind, 50_000);
      const asked = s.ask.ask();
      await vi.advanceTimersByTimeAsync(ASK_SLOW_MS - 1);
      expect(s.ask.state()).toEqual({ step: "asking" });
      await vi.advanceTimersByTimeAsync(1);
      expect(s.ask.state()).toEqual({ step: "waiting" });
      s.ask.leave();
      const again = s.open();
      expect(again.state()).toEqual({ step: "waiting" });
      const tapped = again.ask();
      await vi.advanceTimersByTimeAsync(50_000);
      expect(await Promise.all([asked, tapped])).toEqual([{ step: "done" }, { step: "done" }]);
      expect(s.posts()).toHaveLength(1);
      expect(s.server.aiCalls).toHaveLength(1);
      expect(markOf(kind, s.shown())).toBe("2026-12-20T10:00:00Z");
    },
  );

  it("longer than the app waits: what the server stored is read, and nothing is sent again", async () => {
    const s = await slow("profile", 200_000);
    const asked = s.ask.ask();
    await vi.advanceTimersByTimeAsync(PAID_ASK_TIMEOUT_MS);
    expect(await asked).toEqual({ step: "done" });
    expect(s.posts()).toHaveLength(1);
    expect(s.server.aiCalls).toHaveLength(1);
  });

  it("an answer in time never shows it as waiting", async () => {
    const s = await slow("value", ASK_SLOW_MS - 1);
    const asked = s.ask.ask();
    await vi.advanceTimersByTimeAsync(ASK_SLOW_MS * 2);
    expect(await asked).toEqual({ step: "done" });
    expect(s.steps).toEqual(["asking", "done"]);
  });
});

describe("an ask is held outside the page", () => {
  it.each(["profile", "value"] as const)(
    "a %s: left while it is on its way and opened again, the page shows it, and a tap sends nothing more",
    async (kind) => {
      const s = await stack(kind);
      const answer = deferred<void>();
      s.line.slow = answer.promise;
      const first = s.ask.ask();
      await settle();
      expect(s.posts()).toHaveLength(1);
      s.ask.leave();

      const again = s.open();
      expect(again.state()).toEqual({ step: "asking" });
      const second = again.ask();
      await settle();
      expect(s.posts()).toHaveLength(1);

      answer.resolve();
      expect(await Promise.all([first, second])).toEqual([{ step: "done" }, { step: "done" }]);
      expect(again.seen.at(-1)).toBe("done");
      expect(s.posts()).toHaveLength(1);
      expect(s.server.aiCalls).toHaveLength(1);
      expect(markOf(kind, s.shown())).toBe("2026-12-20T10:00:00Z");
    },
  );

  it("two open pages of one wine show the same ask, and two taps are one call", async () => {
    const s = await stack("value");
    const under = s.open();
    await Promise.all([s.ask.ask(), under.ask()]);
    expect(s.posts()).toHaveLength(1);
    expect(under.seen).toEqual(s.steps);
  });

  it("goes when it is settled and no page shows it: the next page starts at the start", async () => {
    const s = await stack("value");
    s.h.ai = () => null;
    const asked = s.ask.ask();
    await asked;
    expect(s.ask.state().step).toBe("failed");
    s.ask.leave();
    expect(s.open().state()).toEqual({ step: "idle" });
  });

  it("another wine and the other kind are asks of their own", async () => {
    const s = await stack("value");
    s.h.bottles.push({ ...s.h.bottles[0]!, id: "bottle-2", year: 2020 });
    const answer = deferred<void>();
    s.line.slow = answer.promise;
    const pages = [
      s.ask,
      s.open({ vintageId: "vintage-wine-a:2020" }),
      s.open({ kind: "profile" }),
    ];
    const asked = pages.map((page) => page.ask());
    await settle();
    expect(s.posts()).toHaveLength(3);
    answer.resolve();
    expect(await Promise.all(asked)).toEqual(pages.map(() => ({ step: "done" })));
  });

  it("goes at a sign-out: the next person starts clean, and never sees that answer", async () => {
    const s = await stack("value");
    const answer = deferred<void>();
    s.line.slow = answer.promise;
    const asked = s.ask.ask();
    await settle();
    await s.session.wipe();
    expect(s.ask.state()).toEqual({ step: "idle" });

    // Bob, in the same household, opens the same wine.
    s.server.member("user-b", s.h, "access-b");
    s.server.setConsent("user-b", CURRENT);
    await s.session.adopt({ ...tokens(1), accessToken: "access-b", userId: "user-b" });
    await s.queryClient.fetchQuery({ queryKey: meKey("user-b"), queryFn: () => fetchMe(s.api) });
    const bob = s.open({ userId: "user-b" });
    expect(bob.state()).toEqual({ step: "idle" });
    answer.resolve();
    expect(await asked).toEqual({ step: "idle" });
    expect(bob.seen).toEqual([]);
    expect(s.shown()).toBeUndefined();
    expect(s.queryClient.getQueryData(wineInsightKey("user-b", s.h.id, VINTAGE))).toBeUndefined();
    // His own tap is an ask of his own.
    s.line.slow = null;
    s.h.insights.clear();
    expect(await bob.ask()).toEqual({ step: "done" });
    expect(s.posts().map((r) => r.person)).toEqual([ANN, "user-b"]);
  });

  it("another household for a while: nothing lands there, and back in the first it is not paid for twice", async () => {
    const s = await stack("value");
    const answer = deferred<void>();
    s.line.slow = answer.promise;
    const asked = s.ask.ask();
    await settle();
    const readMe = () =>
      s.queryClient.fetchQuery({
        queryKey: meKey(ANN),
        queryFn: () => fetchMe(s.api),
        staleTime: 0,
      });
    const other = s.server.household("Household B", []);
    s.server.member(ANN, other, "access-1");
    await readMe();
    answer.resolve();
    await asked;
    expect(s.open({ householdId: other.id }).state()).toEqual({ step: "idle" });
    expect(s.shown()?.valuation).toBeNull();

    s.server.member(ANN, s.h, "access-1");
    await readMe();
    expect(await s.ask.ask()).toEqual({ step: "done" });
    expect(s.posts()).toHaveLength(1);
    expect(s.shown()?.valuation?.lowCents).toBe(2000);
  });
});

describe("a tap after an ask that ended unclear", () => {
  /** The first try never got an answer, and the page was left and opened again since. */
  async function unclear(kind: AskKind = "value") {
    const s = await stack(kind);
    s.line.cut = (method) => (method === "POST" ? cutOff() : null);
    expect(await s.ask.ask()).toMatchObject({ step: "failed", uncertain: true });
    s.line.cut = () => null;
    s.ask.leave();
    const page = s.open();
    expect(page.state()).toMatchObject({ step: "failed", uncertain: true });
    return { ...s, page };
  }

  it("reads the stored answer first: when it has arrived it is shown, and nothing is sent", async () => {
    const s = await unclear();
    s.h.insights.set(VINTAGE, VALUE);
    expect(await s.page.ask()).toEqual({ step: "done" });
    expect(s.posts()).toEqual([]);
    expect(s.shown()?.valuation?.highCents).toBe(3000);
  });

  it("sends nothing when the stored answer cannot be read, and stays unclear", async () => {
    const s = await unclear("profile");
    s.line.cut = (method) => (method === "GET" ? cutOff() : null);
    expect(await s.page.ask()).toMatchObject({ step: "failed", uncertain: true });
    expect(await s.page.ask()).toMatchObject({ step: "failed", uncertain: true });
    expect(s.posts()).toEqual([]);
  });

  it("no trustworthy price on that tap is a definite answer: nothing stays unclear", async () => {
    const s = await unclear();
    s.h.ai = () => null;
    const state = await s.page.ask();
    expect(state).toMatchObject({ step: "failed", uncertain: false });
    if (state.step === "failed") expect(offersAgain("value", state)).toBe(false);
    expect(s.posts()).toHaveLength(1);
    s.page.leave();
    expect(s.open().state()).toEqual({ step: "idle" });
  });

  it("asks once more when nothing was stored", async () => {
    const s = await unclear();
    expect(await s.page.ask()).toEqual({ step: "done" });
    expect(s.posts()).toHaveLength(1);
    s.page.leave();
    expect(s.open().state()).toEqual({ step: "idle" });
  });
});

describe("another request is already paying for this answer (server claim, migration 0087)", () => {
  const RUNNING = "This is already being looked up. Look again in a minute.";
  /** The server refuses this tap, because someone else in the household asked a moment ago. */
  async function refused(kind: AskKind) {
    const s = await stack(kind);
    let taps = 0;
    s.line.cut = (method) => {
      if (method !== "POST") return null;
      taps += 1;
      return jsonResponse(503, {
        error: { code: "AI_UNAVAILABLE", message: RUNNING, retryable: true },
      });
    };
    return { ...s, taps: () => taps };
  }
  const answers = { profile: PROFILE, value: VALUE };

  it.each(["profile", "value"] as const)(
    "a %s: the answer of the other request is waited for and shown, and nothing is sent again",
    async (kind) => {
      const s = await refused(kind);
      s.sleep.mockImplementation(async () => {
        if (s.sleep.mock.calls.length === 3) s.h.insights.set(VINTAGE, answers[kind]);
      });
      expect(await s.ask.ask()).toEqual({ step: "done" });
      expect(s.steps).toEqual(["asking", "waiting", "done"]);
      expect(s.taps()).toBe(1);
      expect(markOf(kind, s.shown())).toBe("2026-12-20T10:00:00Z");
      expect(s.server.aiCalls).toEqual([]);
    },
  );

  it.each(["profile", "value"] as const)(
    "a %s that does not come in time: said as still being looked up, never as looked up already",
    async (kind) => {
      const s = await refused(kind);
      const state = await s.ask.ask();
      // uncertain: the page offers no "try again" next to it (ai-ask.tsx)
      expect(state).toMatchObject({ step: "failed", uncertain: true, before: null });
      const { error } = state as { error: unknown };
      expect(askProblem(kind, error)).toBeNull();
      expect(errorText(error)).toEqual({ key: "known.beingAsked" });
      expect(s.sleep.mock.calls.length * ASK_WAIT.everyMs).toBe(ASK_WAIT.forMs[kind]);
    },
  );

  it.each(["profile", "value"] as const)(
    "a %s: the next tap reads the stored answer first, and sends nothing when it is there",
    async (kind) => {
      const s = await refused(kind);
      await s.ask.ask();
      s.ask.leave();
      const page = s.open();
      s.h.insights.set(VINTAGE, answers[kind]);
      expect(await page.ask()).toEqual({ step: "done" });
      expect(s.taps()).toBe(1);
      expect(s.server.aiCalls).toEqual([]);
    },
  );
});

describe("what the page says in its own words", () => {
  const refusal = (code: "NOT_FOUND" | "CONFLICT", message: string) =>
    new ApiError(code, message, false);

  it("no trustworthy price is that sentence only, not every 404", () => {
    const none = refusal("NOT_FOUND", "No price with a trustworthy source was found.");
    expect(askProblem("value", none)).toBe("noPrice");
    expect(askProblem("profile", none)).toBeNull();
    expect(askProblem("value", refusal("NOT_FOUND", "We couldn't find that wine."))).toBeNull();
  });

  it("only a definite failure that says nothing about the wine offers to ask again", () => {
    const failed = (error: ApiError, uncertain = false) =>
      ({ step: "failed", error, uncertain, before: null }) as const;
    const away = new ApiError("AI_UNAVAILABLE", "", true);
    expect(offersAgain("value", failed(away))).toBe(true);
    expect(offersAgain("profile", failed(away))).toBe(true);
    expect(offersAgain("value", failed(away, true))).toBe(false);
    expect(offersAgain("value", failed(refusal("CONFLICT", "")))).toBe(false);
    const none = refusal("NOT_FOUND", "No price with a trustworthy source was found.");
    expect(offersAgain("value", failed(none))).toBe(false);
  });

  it("a value looked up already that cannot be read is said by the app, never as the server's sentence", async () => {
    const s = await stack("value");
    s.h.insights.set(VINTAGE, VALUE);
    s.line.cut = (method, path) =>
      method === "GET" && path.endsWith("/insight") ? cutOff() : null;
    const state = await s.ask.ask();
    expect(state).toMatchObject({ step: "failed", uncertain: false });
    expect(askProblem("value", (state as { error: unknown }).error)).toBe("lookedUp");
  });
});

describe("the household an ask is for (R-NAT-7)", () => {
  it("is named on the profile, the value and the household's own value", async () => {
    const s = await stack("profile");
    await s.ask.ask();
    await s.open({ kind: "value" }).ask();
    await s.writes.saveMyValue(VINTAGE, 4500);
    const sent = s.server.requests.filter((r) => r.method !== "GET");
    expect(sent.map((r) => [r.method, r.household])).toEqual([
      ["POST", s.h.id],
      ["POST", s.h.id],
      ["PUT", s.h.id],
    ]);
  });

  it.each(["profile", "value"] as const)(
    "a %s refused because another one is active now: not asked, not sent again, and said",
    async (kind) => {
      const s = await stack(kind);
      const other = s.server.household("Household B", []);
      s.line.cut = (method) => {
        // Switched on another device, after the gate read GET /me and before the request arrived.
        if (method === "POST") s.server.member(ANN, other, "access-1");
        return null;
      };
      const state = await s.ask.ask();
      expect(state).toMatchObject({ step: "failed", uncertain: false });
      expect(errorText((state as { error: unknown }).error)).toEqual({ key: "HOUSEHOLD_CHANGED" });
      await settle();
      expect(s.posts()).toHaveLength(1);
      expect(s.sleep).not.toHaveBeenCalled();
      expect(s.server.aiCalls).toEqual([]);
      // Nothing is left of it: the page of that wine starts at the start.
      s.ask.leave();
      expect(s.open().state()).toEqual({ step: "idle" });
    },
  );
});
