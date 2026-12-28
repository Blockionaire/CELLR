import { describe, expect, it, vi } from "vitest";
import {
  PRICE_BARREN_STOP,
  PRICE_REST_DAYS,
  PRICE_ROUND_WINES,
  priceCard,
  priceGaps,
  PriceRounds,
  readKeptPrices,
  type KeptPrices,
  type PriceAnswer,
  type PriceGapsView,
  type PriceRest,
  type PriceRoundDeps,
  type PriceRoundView,
} from "./price-rounds";

const DAY = 86_400_000;
const ids = (n: number) =>
  Array.from({ length: n }, (_, i) => `w${String(i + 1).padStart(3, "0")}`);

describe("which wines have no price", () => {
  const bottle = (vintageId: string, over: object = {}) => ({
    vintageId,
    type: "red" as const,
    year: 2019,
    ...over,
  });

  it("is one entry per wine and year, however many bottles, most bottles first", () => {
    const view = priceGaps([bottle("a"), bottle("b"), bottle("b"), bottle("c")], new Set(["c"]));
    expect(view).toEqual({
      wines: [
        { vintageId: "b", bottles: 2 },
        { vintageId: "a", bottles: 1 },
      ],
      withoutYear: 0,
      otherSize: 0,
    });
  });

  it("leaves out a still wine without a year, and not a sparkling or fortified one", () => {
    const view = priceGaps(
      [
        bottle("still", { year: null }),
        bottle("bubbles", { year: null, type: "sparkling" }),
        bottle("port", { year: null, type: "fortified" }),
      ],
      new Set(),
    );
    expect(view.wines.map((w) => w.vintageId)).toEqual(["bubbles", "port"]);
    expect(view.withoutYear).toBe(1);
  });

  it("leaves out a wine without any 75 cl bottle, and counts the 75 cl ones of a mixed wine", () => {
    const view = priceGaps(
      [
        bottle("magnum", { formatMl: 1500 }),
        bottle("mixed", { formatMl: 1500 }),
        bottle("mixed", { formatMl: 750 }),
      ],
      new Set(),
    );
    expect(view).toEqual({
      wines: [{ vintageId: "mixed", bottles: 1 }],
      withoutYear: 0,
      otherSize: 1,
    });
  });
});

/** A cellar on a server that keeps what it found, and a device that keeps what it was told. */
function world(count: number, answers: Record<string, PriceAnswer | (() => PriceAnswer)> = {}) {
  const missing = new Set(ids(count));
  const asked: string[] = [];
  const device: { kept: string | null } = { kept: null };
  const clock = { now: 1_000_000_000_000 };
  const server = { down: false, monthDoneUntil: null as string | null };
  const onFound = vi.fn();
  const gaps = async (): Promise<PriceGapsView> => {
    if (server.down) throw new Error("no connection");
    return {
      householdId: "h",
      offered: true,
      monthDoneUntil: server.monthDoneUntil,
      wines: [...missing].map((vintageId) => ({ vintageId, bottles: 1 })),
      withoutYear: 0,
      otherSize: 0,
    };
  };
  const ask = async (id: string): Promise<PriceAnswer> => {
    asked.push(id);
    const answer = answers[id] ?? { result: "found" };
    const said = typeof answer === "function" ? answer() : answer;
    if (said.result === "found") missing.delete(id);
    return said;
  };
  /** The screen, opened on this device: a new one after every restart. */
  const device$ = (over: Partial<PriceRoundDeps> = {}) =>
    new PriceRounds({
      gaps,
      ask,
      load: () => readKeptPrices(device.kept),
      save: (kept: KeptPrices) => void (device.kept = JSON.stringify(kept)),
      now: () => clock.now,
      sleep: async () => undefined,
      onFound,
      ...over,
    });
  return { missing, asked, device, clock, server, onFound, answers, gaps, open: device$ };
}

describe("a round", () => {
  it("asks nothing before the tap, then each wine once, and says what came of it", async () => {
    const w = world(3, { w002: { result: "none" } });
    const rounds = w.open();
    await rounds.open();
    expect(rounds.getView()).toMatchObject({ offered: true, askable: 3, next: 3, round: null });
    expect(w.asked).toEqual([]);
    await rounds.start();
    expect(w.asked).toEqual(["w001", "w002", "w003"]);
    expect(rounds.getView()).toMatchObject({
      busy: false,
      askable: 0,
      resting: 1,
      round: { total: 3, done: 3, found: 2, none: 1, open: 0, stop: null },
    });
    expect(w.onFound).toHaveBeenCalledTimes(1);
  });

  it(`takes at most ${PRICE_ROUND_WINES} wines per tap`, async () => {
    const w = world(41);
    const rounds = w.open();
    await rounds.open();
    expect(rounds.getView()).toMatchObject({ askable: 41, next: PRICE_ROUND_WINES });
    await rounds.start();
    expect(w.asked).toHaveLength(PRICE_ROUND_WINES);
    expect(rounds.getView()).toMatchObject({ askable: 16, next: 16 });
    await rounds.start();
    expect(new Set(w.asked).size).toBe(41);
    expect(w.asked).toHaveLength(41);
  });

  it("goes on by itself after a restart, without asking again for what was asked", async () => {
    const w = world(4);
    let kill: () => void = () => undefined;
    const killed = new Promise<PriceAnswer>((r) => (kill = () => r({ result: "found" })));
    const first = w.open({
      ask: async (id) => {
        w.asked.push(id);
        if (id !== "w002") {
          w.missing.delete(id);
          return { result: "found" };
        }
        return killed; // the app is closed while this one is on its way
      },
    });
    await first.open();
    void first.start();
    await vi.waitFor(() => expect(w.asked).toEqual(["w001", "w002"]));
    w.missing.delete("w002"); // the server found it all the same
    const second = w.open();
    await second.open();
    expect(w.asked).toEqual(["w001", "w002", "w003", "w004"]);
    expect(second.getView().round).toMatchObject({ total: 4, done: 4, found: 4, open: 0 });
    first.end();
    kill();
  });

  it("does not ask again straight away for a wine whose answer never came", async () => {
    const w = world(2, { w001: { result: "lost" } });
    const rounds = w.open();
    await rounds.open();
    await rounds.start();
    expect(rounds.getView().round).toMatchObject({ stop: "offline", open: 1 });
    delete w.answers.w001;
    await rounds.wake();
    expect(w.asked).toEqual(["w001", "w002"]);
    expect(rounds.getView()).toMatchObject({ askable: 0, resting: 1 });
    w.clock.now += PRICE_REST_DAYS.open * DAY;
    await rounds.open();
    expect(rounds.getView()).toMatchObject({ askable: 1, resting: 0 });
  });

  it.each(["none", "open"] as const)(
    "counts a lost answer as the household's list says: %s",
    async (after) => {
      const w = world(2);
      const resting: PriceRest[] = [{ vintageId: "elsewhere", after: "open" }];
      w.answers.w001 = () => {
        w.missing.delete("w001");
        resting.push({ vintageId: "w001", after });
        w.server.down = true;
        return { result: "lost" };
      };
      const rounds = w.open({ gaps: async () => ({ ...(await w.gaps()), resting }) });
      await rounds.open();
      expect(rounds.getView()).toMatchObject({ askable: 2, resting: 1 });
      await rounds.start();
      w.server.down = false;
      await rounds.wake();
      expect(rounds.getView()).toMatchObject({
        askable: 0,
        resting: 2,
        round: { found: 1, none: 0, open: 0, [after]: 1, stop: null },
      });
    },
  );

  it("does not leave a wine alone that was never sent", async () => {
    const w = world(2, { w001: { result: "unsent" } });
    const rounds = w.open();
    await rounds.open();
    await rounds.start();
    expect(rounds.getView().round).toMatchObject({ stop: "offline", done: 0, open: 0 });
    delete w.answers.w001;
    await rounds.wake();
    expect(rounds.getView()).toMatchObject({ resting: 0, round: { found: 2, stop: null } });
  });

  it("goes on when the app came back before it heard that the connection was cut", async () => {
    const w = world(3);
    const rounds = w.open();
    w.answers.w001 = () => {
      void rounds.wake();
      return { result: "lost" };
    };
    await rounds.open();
    await rounds.start();
    expect(w.asked).toEqual(["w001", "w002", "w003"]);
    expect(rounds.getView().round).toMatchObject({ found: 2, open: 1, stop: null });
  });

  it("does not try again by itself when nothing woke it", async () => {
    const w = world(2, { w001: { result: "lost" } });
    const rounds = w.open();
    await rounds.open();
    await rounds.start();
    expect(w.asked).toEqual(["w001"]);
  });

  it("not now, when asked for consent, ends the round", async () => {
    const w = world(2, { w001: { result: "stop", why: "consent", until: null } });
    const rounds = w.open();
    await rounds.open();
    await rounds.start();
    expect(priceCard(rounds.getView())).toMatchObject({ consent: true });
    rounds.stop();
    expect(priceCard(rounds.getView())).toMatchObject({ consent: false, action: "start" });
  });

  it("counts a lost answer as found when the list says it was kept", async () => {
    const w = world(2);
    w.answers.w001 = () => {
      w.missing.delete("w001");
      w.server.down = true;
      return { result: "lost" };
    };
    const rounds = w.open();
    await rounds.open();
    await rounds.start();
    expect(rounds.getView().round).toMatchObject({ stop: "offline", done: 0 });
    w.server.down = false;
    await rounds.wake();
    expect(rounds.getView().round).toMatchObject({ found: 2, open: 0, stop: null });
    expect(w.asked).toEqual(["w001", "w002"]);
  });

  it("leaves a wine without a price alone for two weeks, also after a restart", async () => {
    const w = world(1, { w001: { result: "none" } });
    const rounds = w.open();
    await rounds.open();
    await rounds.start();
    w.clock.now += PRICE_REST_DAYS.none * DAY - 1;
    const later = w.open();
    await later.open();
    expect(later.getView()).toMatchObject({ askable: 0, next: 0, resting: 1, round: null });
    await later.start();
    expect(w.asked).toEqual(["w001"]);
    w.clock.now += 1;
    await later.open();
    expect(later.getView()).toMatchObject({ askable: 1, resting: 0 });
  });

  it.each(["hour", "month", "budget", "consent", "off"] as const)(
    "stops at once for %s, keeps the wine, and goes on with that same wine",
    async (why) => {
      const until = "2026-12-28T15:20:00.000Z";
      const w = world(3, { w002: { result: "stop", why, until } });
      const rounds = w.open();
      await rounds.open();
      await rounds.start();
      expect(w.asked).toEqual(["w001", "w002"]);
      expect(rounds.getView().round).toMatchObject({ stop: why, until, done: 1, total: 3 });
      // A restart does not go on by itself with what was stopped.
      const later = w.open();
      await later.open();
      expect(w.asked).toHaveLength(2);
      expect(later.getView().round).toMatchObject({ stop: why });
      delete w.answers.w002;
      await later.goOn();
      expect(w.asked).toEqual(["w001", "w002", "w002", "w003"]);
      expect(later.getView().round).toMatchObject({ stop: null, found: 3 });
    },
  );

  it("stops after two failures in a row", async () => {
    const w = world(4, { w002: { result: "failed" }, w003: { result: "failed" } });
    const rounds = w.open();
    await rounds.open();
    await rounds.start();
    expect(w.asked).toEqual(["w001", "w002", "w003"]);
    expect(rounds.getView().round).toMatchObject({ stop: "away", open: 2 });
  });

  it(`asks first after ${PRICE_BARREN_STOP} wines in a row without a price`, async () => {
    const none = Object.fromEntries(ids(9).map((id) => [id, { result: "none" } as const]));
    const w = world(9, none);
    const rounds = w.open();
    await rounds.open();
    await rounds.start();
    expect(w.asked).toHaveLength(PRICE_BARREN_STOP);
    expect(rounds.getView().round).toMatchObject({ stop: "barren" });
    await rounds.goOn();
    expect(w.asked).toHaveLength(9);
  });

  it("stops when the person says so, and keeps the answer that was on its way", async () => {
    const w = world(3);
    const rounds = w.open();
    w.answers.w001 = () => {
      rounds.stop();
      return { result: "found" };
    };
    await rounds.open();
    await rounds.start();
    expect(w.asked).toEqual(["w001"]);
    expect(rounds.getView()).toMatchObject({
      busy: false,
      askable: 2,
      round: { stop: "person", found: 1 },
    });
  });

  it("a wine that someone else is asking for, or priced, is not counted as found here", async () => {
    const w = world(3, { w001: { result: "busy" }, w002: { result: "known" } });
    const rounds = w.open();
    await rounds.open();
    await rounds.start();
    expect(rounds.getView().round).toMatchObject({ total: 2, found: 1, open: 1, none: 0 });
  });

  it("does nothing in a second tab, and shows what the first one keeps", async () => {
    const w = world(2);
    const rounds = w.open({ exclusive: async () => "busy" });
    await rounds.open();
    await rounds.start();
    expect(w.asked).toEqual([]);
    expect(rounds.getView()).toMatchObject({ elsewhere: true, busy: false });
    const other = w.open();
    await other.open();
    await other.start();
    rounds.adopt();
    expect(rounds.getView()).toMatchObject({ elsewhere: false, round: { found: 2 } });
  });

  it("waits, asking nothing more, when another household became active", async () => {
    const w = world(3, { w002: { result: "left" } });
    const rounds = w.open();
    await rounds.open();
    await rounds.start();
    expect(w.asked).toEqual(["w001", "w002"]);
    delete w.answers.w002;
    const back = w.open();
    await back.open();
    expect(w.asked).toEqual(["w001", "w002", "w002", "w003"]);
  });

  it("asks and keeps nothing more once the person signed out", async () => {
    const w = world(3);
    const rounds = w.open();
    w.answers.w001 = () => {
      rounds.end();
      w.device.kept = null;
      return { result: "found" };
    };
    await rounds.open();
    await rounds.start();
    await rounds.goOn();
    expect(w.asked).toEqual(["w001"]);
    expect(w.device.kept).toBeNull();
  });

  it("only the newest reading of the list settles anything", async () => {
    const w = world(2);
    const slow: Array<() => void> = [];
    const list = await new Promise<PriceGapsView>((r) =>
      r({
        householdId: "h",
        offered: true,
        monthDoneUntil: null,
        wines: [],
        withoutYear: 0,
        otherSize: 0,
      }),
    );
    let first = true;
    const rounds = w.open({
      gaps: async () => {
        if (first) {
          first = false;
          await new Promise<void>((r) => slow.push(r));
          return list;
        }
        return { ...list, wines: [...w.missing].map((vintageId) => ({ vintageId, bottles: 1 })) };
      },
    });
    const opening = rounds.open();
    await rounds.start();
    slow.forEach((go) => go());
    await opening;
    expect(w.asked).toEqual(["w001", "w002"]);
    expect(rounds.getView().round).toMatchObject({ total: 2, found: 2 });
  });

  it("says that the list could not be read, and asks nothing", async () => {
    const w = world(2);
    w.server.down = true;
    const rounds = w.open();
    await rounds.open();
    expect(rounds.getView().status).toBe("failed");
    await rounds.start();
    expect(w.asked).toEqual([]);
    w.server.down = false;
    await rounds.open();
    expect(rounds.getView()).toMatchObject({ status: "ready", askable: 2 });
  });
});

describe("what is kept on the device", () => {
  it("is ids, counts and moments, and nothing else", async () => {
    const w = world(3, {
      w002: { result: "none" },
      w003: { result: "stop", why: "hour", until: null },
    });
    const rounds = w.open();
    await rounds.open();
    await rounds.start();
    expect(JSON.parse(w.device.kept!)).toEqual({
      round: {
        left: ["w003"],
        total: 3,
        found: 1,
        none: 1,
        open: 0,
        running: false,
        stop: "hour",
        until: null,
        asking: null,
      },
      resting: { w002: w.clock.now + PRICE_REST_DAYS.none * DAY },
    });
  });

  it.each([null, "", "{", "3", "null", '{"round":3,"resting":{"a":"soon"}}'])(
    "reads %j without a round and without a word",
    (text) => {
      const kept = readKeptPrices(text);
      expect(kept?.round ?? null).toBeNull();
      expect(kept?.resting ?? {}).toEqual({});
    },
  );
});

describe("what the screens say", () => {
  const view = (over: Partial<PriceRoundView> = {}): PriceRoundView => ({
    status: "ready",
    offered: true,
    askable: 41,
    next: 25,
    resting: 0,
    withoutYear: 0,
    otherSize: 0,
    monthDoneUntil: null,
    busy: false,
    elsewhere: false,
    round: null,
    ...over,
  });
  const round = (over: Partial<NonNullable<PriceRoundView["round"]>> = {}) => ({
    total: 25,
    done: 25,
    found: 17,
    none: 8,
    open: 0,
    stop: null,
    until: null,
    ...over,
  });
  const keys = (card: ReturnType<typeof priceCard>) => card?.notes.map((n) => n.key);

  it("nothing where it is not offered, or where every wine has a price", () => {
    expect(priceCard(view({ offered: false }))).toBeNull();
    expect(priceCard(view({ askable: 0, next: 0 }))).toBeNull();
  });

  it("how many wines and that it takes a while, before the tap", () => {
    const card = priceCard(view({ withoutYear: 2 }));
    expect(card).toMatchObject({
      status: { key: "ready", values: { count: 41 } },
      action: "start",
      next: 25,
    });
    expect(card?.notes[0]).toEqual({ key: "round", values: { count: 25, all: 41 } });
    expect(keys(card)).toEqual(["round", "howLong", "withoutYear"]);
    expect(keys(priceCard(view({ askable: 3, next: 3 })))).toEqual(["howLong"]);
  });

  it("how far it is, and what came of it", () => {
    expect(
      priceCard(view({ busy: true, round: round({ done: 4, found: 3, none: 1 }) })),
    ).toMatchObject({ status: { key: "busy", values: { done: 4, total: 25 } }, action: "stop" });
    const done = priceCard(view({ askable: 16, next: 16, round: round() }));
    expect(done).toMatchObject({ status: { key: "finished" }, action: "start", next: 16 });
    expect(keys(done)).toEqual(["found", "none", "more", "howLong"]);
  });

  it.each([
    ["hour", "stopHour", "goOn"],
    ["month", "stopMonth", null],
    ["budget", "stopBudget", "goOn"],
    ["consent", "stopConsent", null],
    ["off", "stopOff", null],
    ["away", "stopAway", "goOn"],
    ["offline", "stopOffline", "goOn"],
    ["barren", "stopBarren", "goOn"],
    ["person", "stopPerson", "start"],
  ] as const)("why it stopped (%s), and the way on", (stop, key, action) => {
    const card = priceCard(view({ round: round({ done: 3, stop }) }));
    expect(card).toMatchObject({ status: { key }, action, consent: stop === "consent" });
  });

  it("from when it can go on, where that is known", () => {
    const until = "2026-12-28T15:20:00.000Z";
    expect(priceCard(view({ round: round({ stop: "hour", until }) }))?.status).toEqual({
      key: "stopHourUntil",
      until,
    });
    expect(priceCard(view({ monthDoneUntil: until }))).toMatchObject({
      status: { key: "ready" },
      notes: [{ key: "stopMonth", until }],
      action: null,
    });
  });

  it("why there is no button when every wine that is left has to wait or is left out", () => {
    expect(priceCard(view({ askable: 0, next: 0, resting: 3 }))).toMatchObject({
      status: { key: "allResting", values: { count: 3 } },
      action: null,
    });
    expect(priceCard(view({ askable: 0, next: 0, withoutYear: 1, otherSize: 1 }))).toMatchObject({
      status: { key: "leftOut", values: { count: 2 } },
      notes: [{ key: "withoutYear" }, { key: "otherSize" }],
    });
  });
});
