import { describe, expect, it, vi } from "vitest";
import { fetchMe } from "../../api/cellar";
import { createApiClient } from "../../api/client";
import { deleteHousehold, removeMember, setActiveHousehold } from "../../api/households";
import type { Unfinished } from "../../scan/batch-kept";
import { fakeCellr } from "../../test/fake-cellr";
import { jsonResponse } from "../../test/fakes";
import { createBatchWarning, leavingBatch, type LeavingBatch } from "./leaving-batch";
import { createHouseholdAdder, createRemovals } from "./writes";

/**
 * A household left with an unfinished batch: the question and the requests of the households' screens, against the
 * stand-in server. Which batch goes, of the real ones in memory and on the iPhone, is in scan/batch-continues.test.ts.
 */
const flow = (household: string, there = true) => {
  const batch: Unfinished = {
    userId: "user-a",
    householdId: household,
    photos: 2,
    bottles: 7,
    inMemory: 1,
    onDevice: 5,
  };
  return {
    batch,
    unfinished: vi.fn(async (id: string) => (there && id === household ? batch : null)),
    abandon: vi.fn(async () => undefined),
  };
};

/** The person is in Home (active) and Away; the next request of this kind fails when told to. */
function setup() {
  const server = fakeCellr();
  const home = server.household("Home");
  const away = server.household("Away");
  server.member("user-a", home, "access-a");
  server.belongTo("user-a", away, "owner");
  const net = { fails: false };
  const api = createApiClient({
    baseUrl: "http://192.168.1.20:3000",
    session: { accessToken: async () => "access-a", renew: async () => "access-a", epoch: () => 1 },
    fetch: async (input, init) => {
      if (net.fails && init.method !== "GET")
        return jsonResponse(429, {
          error: { code: "RATE_LIMITED", message: "Too many requests.", retryable: false },
        });
      return server.fetch(input, init);
    },
  });
  const invite = { home: () => server.invite(home), away: () => server.invite(away) };
  return { invite, home: home.id, away: away.id, net, api, batch: flow(home.id) };
}

/** The question, answered as told; what came of it. */
async function warn(
  batch: ReturnType<typeof flow>,
  householdId: string | null,
  answer: "yes" | "cancel",
  options: { always?: boolean; current?: () => boolean } = {},
) {
  const asked: (Unfinished | null)[] = [];
  let leaving: LeavingBatch | null = null;
  await createBatchWarning()({
    batch,
    householdId,
    current: options.current ?? (() => true),
    always: options.always ?? false,
    ask: (left, yes) => {
      asked.push(left);
      if (answer === "yes") yes();
    },
    then: (of) => (leaving = of),
  });
  return { asked, leaving: leaving as LeavingBatch | null };
}

describe("the question before a household is left", () => {
  it("cancelled: nothing is requested, and the batch stays", async () => {
    const { batch, home } = setup();
    const { asked, leaving } = await warn(batch, home, "cancel");
    expect(asked).toEqual([batch.batch]);
    expect(leaving).toBeNull();
    expect(batch.abandon).not.toHaveBeenCalled();
  });

  it("is not asked without a batch, unless the screen asks anyway", async () => {
    const none = flow("home", false);
    expect(await warn(none, "home", "cancel")).toMatchObject({
      asked: [],
      leaving: { left: null },
    });
    expect((await warn(none, "home", "cancel", { always: true })).asked).toEqual([null]);
    expect((await warn(none, null, "cancel")).leaving?.left).toBeNull();
  });

  it("is asked once by two taps, and not on a screen that went away meanwhile", async () => {
    const batch = flow("home");
    const question = createBatchWarning();
    const ask = vi.fn();
    const of = {
      batch,
      householdId: "home",
      current: () => true,
      always: false,
      ask,
      then: vi.fn(),
    };
    await Promise.all([question(of), question(of)]);
    expect(ask).toHaveBeenCalledTimes(1);
    await question(of);
    expect(ask).toHaveBeenCalledTimes(2);
    expect((await warn(batch, "home", "yes", { current: () => false })).leaving).toBeNull();
  });
});

describe("after the question", () => {
  it("another household active: the batch goes once the server said so", async () => {
    const { api, away, home, batch } = setup();
    const { leaving } = await warn(batch, home, "yes");
    const order: string[] = [];
    batch.abandon.mockImplementation(async () => void order.push("deleted"));
    await leaving!.switching(async () => {
      const me = await setActiveHousehold(api, away);
      order.push("switched");
      return { me };
    });
    expect(order).toEqual(["switched", "deleted"]);
    expect(batch.abandon).toHaveBeenCalledExactlyOnceWith(batch.batch);
  });

  it("a request that failed: the batch stays, whatever was asked", async () => {
    const { api, away, home, net, batch } = setup();
    const adder = createHouseholdAdder(api, (await fetchMe(api)).households);
    const { leaving } = await warn(batch, home, "yes");
    net.fails = true;
    await expect(
      leaving!.switching(async () => ({ me: await setActiveHousehold(api, away) })),
    ).rejects.toMatchObject({ code: "RATE_LIMITED" });
    await expect(leaving!.switching(() => adder.add("create", "New"))).rejects.toMatchObject({
      code: "RATE_LIMITED",
    });
    for (const send of [() => removeMember(api, home, "user-a"), () => deleteHousehold(api, home)])
      await expect(createRemovals().run("it", send, leaving!.gone)).rejects.toMatchObject({
        code: "RATE_LIMITED",
      });
    expect(batch.abandon).not.toHaveBeenCalled();
  });

  it("an invite code of the household that is active already: nothing was left, and the batch stays", async () => {
    const { api, invite, home, batch } = setup();
    const adder = createHouseholdAdder(api, (await fetchMe(api)).households);
    const { leaving } = await warn(batch, home, "yes");
    const { household } = await leaving!.switching(() => adder.add("join", invite.home()));
    expect(household.id).toBe(home);
    expect(batch.abandon).not.toHaveBeenCalled();
    await leaving!.switching(() => adder.add("join", invite.away()));
    expect(batch.abandon).toHaveBeenCalledTimes(1);
  });

  it("a household that was deleted: its batch goes", async () => {
    const { api, away } = setup();
    const batch = flow(away);
    const { leaving } = await warn(batch, away, "yes");
    await createRemovals().run("household", () => deleteHousehold(api, away), leaving!.gone);
    expect(batch.abandon).toHaveBeenCalledExactlyOnceWith(batch.batch);
  });

  it("deletes nothing that nobody was warned about, as when the iPhone did not say", async () => {
    const silent = { ...flow("home"), unfinished: () => Promise.reject(new Error("no answer")) };
    const leaving = await leavingBatch(silent, "home");
    expect(leaving.left).toBeNull();
    await leaving.gone();
    expect(silent.abandon).not.toHaveBeenCalled();
  });

  it("goes on when the iPhone could not delete it: it is asked about in the other household", async () => {
    const stuck = { ...flow("home"), abandon: () => Promise.reject(new Error("no")) };
    await expect((await leavingBatch(stuck, "home")).gone()).resolves.toBeUndefined();
  });
});
