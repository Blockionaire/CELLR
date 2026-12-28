import {
  AI_CONSENT_VERSIONS,
  priceCard,
  type PriceCard,
  type PriceGapsView,
  type PriceStep,
} from "@cellr/domain";
import { QueryClient } from "@tanstack/react-query";
import { createTranslator } from "use-intl/core";
import { describe, expect, it, vi } from "vitest";
import { fetchMe } from "../../api/cellar";
import { createApiClient, type Fetch } from "../../api/client";
import { createUnsureWithdrawals } from "../../api/consent";
import { meKey } from "../../api/keys";
import { createSessionManager } from "../../auth/session";
import { createTokenStore } from "../../auth/token-store";
import { ENVIRONMENTS } from "../../config/env";
import { catalog } from "../../i18n/catalog";
import { createAiConsentGate, meReader } from "../../scan/consent-gate";
import { scopeOf } from "../../scan/scope";
import { fakeCellr } from "../../test/fake-cellr";
import { fakeStorage, fakeTextFile, fakeWipeParts, jsonResponse, tokens } from "../../test/fakes";
import { wipeCleaners } from "../../wipe";
import type { Translate } from "../places/copy";
import { priceLine } from "./copy";
import { createPriceRounds } from "./price-rounds";

/**
 * LOOKING UP MISSING PRICES, OVER THE REAL CLIENT: the session, API client and consent gate as runtime.ts wires them,
 * against the fake server, with `/cellar/prices` answered here. The rules of a round itself are the domain's
 * (price-rounds.test.ts there).
 */
const ANN = "user-a";
const CURRENT = {
  purpose: "wine" as const,
  version: AI_CONSENT_VERSIONS.wine,
  givenAt: "2026-12-01T00:00:00Z",
  withdrawnAt: null,
  revision: 1,
};
const [ONE, TWO] = [
  "11111111-1111-4111-8111-111111111111",
  "22222222-2222-4222-8222-222222222222",
] as const;

async function stack(options: { consent?: boolean; file?: ReturnType<typeof fakeTextFile> } = {}) {
  const server = fakeCellr();
  const h = server.household("Household A", []);
  server.member(ANN, h, "access-1");
  server.askConsent();
  if (options.consent !== false) server.setConsent(ANN, CURRENT);
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  const file = options.file ?? fakeTextFile();
  const prices = createPriceRounds(file);
  const session = createSessionManager({
    store: createTokenStore({
      storage: fakeStorage(),
      environment: "local",
      environments: ENVIRONMENTS,
      binding: "local|a|b",
    }),
    refresh: async () => tokens(2),
    now: () => 5_000,
    cleaners: wipeCleaners({ ...fakeWipeParts(queryClient).parts, priceRounds: prices }),
  });
  await session.restore();
  await session.adopt(tokens(1));

  const missing = new Set<string>([ONE, TWO]);
  /** The wines asked for, with the household each request named. */
  const asked: { id: string; household: string | undefined }[] = [];
  const line = {
    household: h.id,
    /** Set by a test: what the server says instead of "found"; throwing is no connection. */
    answer: (_id: string): PriceStep | Response | Promise<Response> => ({ result: "found" }),
    /** Set by a test: false without a connection, or with a saved copy on screen (offline/connection.ts). */
    mayWrite: true,
    /** How many requests someone waited for now, and that added up at every question for a price. */
    waiting: 0,
    waitedFor: 0,
    /** Set by a test: runs before every other request. */
    before: (_path: string): void => undefined,
  };
  const network = vi.fn<Fetch>(async (input, init) => {
    const path = new URL(input).pathname.replace("/api/v1", "");
    if (path !== "/cellar/prices") {
      line.before(path);
      return server.fetch(input, init);
    }
    if (init.method === "GET")
      return jsonResponse(200, {
        householdId: line.household,
        offered: true,
        monthDoneUntil: null,
        wines: [...missing].map((vintageId) => ({ vintageId, bottles: 1 })),
        withoutYear: 0,
        otherSize: 0,
      } satisfies PriceGapsView);
    const { vintageId } = JSON.parse(String(init.body)) as { vintageId: string };
    line.waitedFor += line.waiting;
    asked.push({
      id: vintageId,
      household: (init.headers as Record<string, string>)["x-cellr-household"],
    });
    const answer = await line.answer(vintageId);
    if (!("result" in answer)) return answer;
    if (answer.result === "found") missing.delete(vintageId);
    return jsonResponse(200, answer);
  });
  const scope = () => scopeOf(session.getSnapshot().userId, queryClient);
  const api = createApiClient({
    baseUrl: "http://192.168.1.20:3000",
    session,
    fetch: network,
    expectedHousehold: () => scope().householdId,
    mayWrite: () => line.mayWrite,
    onWaiting: (count) => void (line.waiting = count),
  });
  const unsure = createUnsureWithdrawals();
  const found = vi.fn();
  prices.connect({
    api,
    gate: createAiConsentGate({
      readMe: meReader({ api, client: queryClient, currentUser: () => scope().userId }),
      unsure,
      production: true,
    }),
    scope,
    found,
  });
  await queryClient.fetchQuery({ queryKey: meKey(ANN), queryFn: () => fetchMe(api) });
  const owner = { userId: ANN, householdId: h.id };
  return {
    server,
    h,
    session,
    queryClient,
    prices,
    file,
    missing,
    asked,
    line,
    unsure,
    found,
    owner,
  };
}

describe("the app's round", () => {
  it("asks each wine once, for the household it is of, and tells what shows prices", async () => {
    const app = await stack();
    const rounds = app.prices.of(app.owner);
    await rounds.open();
    expect(app.asked).toEqual([]);
    await rounds.start();
    expect(app.asked).toEqual([
      { id: ONE, household: app.h.id },
      { id: TWO, household: app.h.id },
    ]);
    expect(rounds.getView().round).toMatchObject({ found: 2, stop: null });
    expect(app.line.waitedFor).toBe(0); // nobody waits for them: the saved copy is filled meanwhile (offline/busy.ts)
    expect(app.found).toHaveBeenCalledExactlyOnceWith(ANN);
    expect(app.prices.of(app.owner)).toBe(rounds);
  });

  it("sends nothing without consent, and says so", async () => {
    const app = await stack({ consent: false });
    const rounds = app.prices.of(app.owner);
    await rounds.open();
    await rounds.start();
    expect(app.asked).toEqual([]);
    expect(rounds.getView().round).toMatchObject({ stop: "consent", done: 0 });
  });

  it("sends nothing when consent is withdrawn after the gate said yes", async () => {
    const app = await stack();
    const rounds = app.prices.of(app.owner);
    await rounds.open();
    const gate = vi.spyOn(app.unsure, "withdrawals");
    gate.mockReturnValueOnce(0).mockReturnValue(1);
    await rounds.start();
    expect(app.asked).toEqual([]);
    expect(rounds.getView().round).toMatchObject({ stop: "consent" });
  });

  it("does not leave a wine alone when the consent could not be read: nothing was sent", async () => {
    const app = await stack();
    const rounds = app.prices.of(app.owner);
    await rounds.open();
    app.line.before = () => {
      throw new Error("no connection");
    };
    await rounds.start();
    expect(app.asked).toEqual([]);
    expect(rounds.getView()).toMatchObject({
      askable: 2,
      resting: 0,
      round: { stop: "offline", open: 0 },
    });
  });

  it("stops while a saved copy is shown, leaves no wine alone for it, and goes on in front again", async () => {
    const app = await stack();
    const rounds = app.prices.of(app.owner);
    await rounds.open();
    app.line.mayWrite = false;
    await rounds.start();
    expect(app.asked).toEqual([]);
    expect(rounds.getView()).toMatchObject({
      askable: 2,
      resting: 0,
      round: { stop: "offline", open: 0 },
    });
    app.line.mayWrite = true;
    app.prices.wake();
    await vi.waitFor(() => expect(app.asked).toHaveLength(2), { timeout: 3_000 });
  });

  it("leaves a wine alone for a day when its answer never came, and goes on once in front again", async () => {
    const app = await stack();
    const rounds = app.prices.of(app.owner);
    await rounds.open();
    app.line.answer = () => {
      throw new Error("cut off");
    };
    await rounds.start();
    expect(rounds.getView().round).toMatchObject({ stop: "offline" });
    app.line.answer = () => ({ result: "found" });
    app.prices.wake();
    await vi.waitFor(() => expect(app.asked).toHaveLength(2), { timeout: 3_000 });
    await vi.waitFor(() => expect(rounds.getView().busy).toBe(false));
    expect(app.asked.map((a) => a.id)).toEqual([ONE, TWO]);
    expect(rounds.getView()).toMatchObject({ resting: 1, round: { found: 1, open: 1 } });
  });

  it.each([
    [
      "another household is active here",
      (app: Awaited<ReturnType<typeof stack>>) => {
        const me = app.queryClient.getQueryData<object>(meKey(ANN));
        app.queryClient.setQueryData(meKey(ANN), { ...me, activeHouseholdId: "other" });
      },
    ],
    [
      "the server lists another household",
      (app: Awaited<ReturnType<typeof stack>>) => {
        app.line.household = "other";
      },
    ],
  ])("asks for nothing when %s", async (_, change) => {
    const app = await stack();
    const rounds = app.prices.of(app.owner);
    await rounds.open();
    change(app);
    await rounds.start();
    expect(app.asked).toEqual([]);
  });

  it("goes on after the app was closed, without asking the first wine again", async () => {
    const file = fakeTextFile();
    const first = await stack({ file });
    const rounds = first.prices.of(first.owner);
    await rounds.open();
    first.line.answer = () => new Promise<Response>(() => undefined); // the app is closed while it waits
    void rounds.start();
    await vi.waitFor(() => expect(first.asked).toHaveLength(1));

    const next = await stack({ file: fakeTextFile(file.text) });
    // the same household, in the next launch
    const kept = JSON.parse(next.file.text ?? "{}") as Record<string, string>;
    next.file.text = JSON.stringify({ [`${ANN}:${next.h.id}`]: Object.values(kept)[0] });
    const again = next.prices.of(next.owner);
    await again.open();
    expect(next.asked.map((a) => a.id)).toEqual([TWO]);
    expect(again.getView().round).toMatchObject({ found: 1, open: 1 });
  });

  it("keeps ids and counts only, and a sign-out ends it and deletes the file", async () => {
    const app = await stack();
    const rounds = app.prices.of(app.owner);
    await rounds.open();
    let answer!: (response: Response) => void;
    app.line.answer = () => new Promise<Response>((resolve) => (answer = resolve));
    const work = rounds.start();
    await vi.waitFor(() => expect(app.asked).toHaveLength(1));
    expect(app.file.text).toContain(ONE);
    await app.session.wipe();
    expect(app.file.text).toBeNull();
    answer(jsonResponse(200, { result: "found" }));
    await work;
    expect(app.file.text).toBeNull();
    expect(app.asked).toHaveLength(1);
    expect(app.found).not.toHaveBeenCalled();
  });

  it("reports a file that could not be deleted, so that the next launch tries again", () => {
    const file = fakeTextFile("{}");
    file.remove = () => {
      throw new Error("no");
    };
    expect(() => createPriceRounds(file).clear()).toThrow("no");
  });

  it.each(["", "[]", "not json", '{"a":1}'])(
    "starts empty from a file that says %j",
    async (text) => {
      const app = await stack({ file: fakeTextFile(text) });
      const rounds = app.prices.of(app.owner);
      await rounds.open();
      expect(rounds.getView()).toMatchObject({ status: "ready", askable: 2, round: null });
    },
  );
});

describe("its words", () => {
  /** The real catalogue, failing on any missing or broken message. */
  const translator = (locale: "en" | "nl") =>
    createTranslator({
      locale,
      messages: catalog[locale],
      onError: (error) => {
        throw error;
      },
    }) as unknown as Translate;
  const base = {
    status: "ready" as const,
    offered: true,
    askable: 30,
    next: 25,
    resting: 1,
    withoutYear: 2,
    otherSize: 1,
    monthDoneUntil: null,
    busy: false,
    elsewhere: false,
    round: null,
  };
  const round = { total: 25, done: 4, found: 2, none: 1, open: 1, until: null };
  const cards: PriceCard[] = [
    priceCard(base)!,
    priceCard({ ...base, busy: true, round: { ...round, stop: null } })!,
    priceCard({ ...base, round: { ...round, stop: null } })!,
    priceCard({ ...base, status: "failed" })!,
    ...(
      ["hour", "month", "budget", "consent", "off", "away", "offline", "barren", "person"] as const
    ).map((stop) =>
      priceCard({ ...base, round: { ...round, stop, until: "2027-01-01T00:00:00.000Z" } })!,
    ),
  ];

  it.each(["en", "nl"] as const)("are all there in %s, without an amount of money", (locale) => {
    const t = translator(locale);
    for (const card of cards)
      for (const line of [card.status, ...card.notes])
        expect(priceLine(t, line, locale)).not.toMatch(/[$€]|USD|prices\./);
  });

  it("say how many wines and that it takes a while, before the tap", () => {
    const t = translator("en");
    const { status, notes, action, next } = priceCard(base)!;
    const all = [status, ...notes].map((l) => priceLine(t, l, "en")).join(" ");
    expect(all).toContain("30 wines in your cellar have no price yet.");
    expect(all).toContain("One round looks up 25 of these 30 wines.");
    expect(all).toContain("That can take a while");
    expect(action).toBe("start");
    expect(t("prices.start", { count: next })).toBe("Look up 25 prices");
  });
});
