import type { Me } from "@cellr/domain";
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { ApiError, PersonChangedError, type ApiClient } from "../api/client";
import { meKey } from "../api/keys";
import { deferred, settle } from "../test/fakes";
import { createPersonRecovery, type PersonRecovery } from "./person-recovery";

const ANN = "user-a";
const BOB = "user-b";
const me = (userId: string) => ({ userId }) as Me;
const offline = () => new ApiError("NETWORK", "", true);

/** The recovery over a real query cache; `answers` are what `GET /me` gives, in order. */
function setup(answers: (() => Promise<Me>)[], userId = ANN) {
  const current = { userId: userId as string | null, epoch: 1 };
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  let recover: PersonRecovery = Object.assign(async () => undefined, {
    household: async () => undefined,
  });
  const get = vi.fn(async () => {
    const answer = answers.shift();
    if (!answer) throw new Error("one GET /me too many");
    const requestedFor = current.userId;
    try {
      return await answer();
    } catch (error) {
      // as the API client does: told first, then thrown
      if (error instanceof PersonChangedError) void recover(requestedFor);
      throw error;
    }
  });
  const api = { get } as unknown as ApiClient;
  const wipe = vi.fn(async () => {
    current.epoch += 1;
    current.userId = null;
    await client.cancelQueries();
    client.clear();
  });
  const dropScan = vi.fn<(userId: string) => Promise<void>>(async () => undefined);
  recover = createPersonRecovery({
    api,
    session: {
      getSnapshot: () => ({ userId: current.userId }) as never,
      epoch: () => current.epoch,
      wipe,
    },
    client,
    dropScan,
  });
  /** The root layout's `GET /me`, mounted. */
  const watch = (user = ANN) => {
    const observer = new QueryObserver<Me>(client, {
      queryKey: meKey(user),
      queryFn: () => api.get<Me>("/me"),
    });
    return { observer, stop: observer.subscribe(() => undefined) };
  };
  return { current, client, get, wipe, dropScan, recover, watch };
}

describe("after a 409 PERSON_CHANGED", () => {
  it("the first GET /me refused, then the recovery offline: the mounted screen sees the error, and its retry works", async () => {
    const world = setup([
      () => Promise.reject(new PersonChangedError("someone else")),
      () => Promise.reject(offline()),
      async () => me(ANN),
    ]);
    const { observer, stop } = world.watch();
    await vi.waitFor(() => expect(observer.getCurrentResult().isError).toBe(true));
    expect(observer.getCurrentResult().isPending).toBe(false); // no endless opening screen
    expect(observer.getCurrentResult().error).toMatchObject({ code: "NETWORK" });
    expect(world.wipe).not.toHaveBeenCalled();
    await observer.refetch();
    expect(observer.getCurrentResult().data).toEqual(me(ANN));
    expect(world.get).toHaveBeenCalledTimes(3);
    stop();
  });

  it("the first GET /me refused once: the mounted screen gets the verified answer", async () => {
    const world = setup([
      () => Promise.reject(new PersonChangedError("someone else")),
      async () => me(ANN),
    ]);
    const { observer, stop } = world.watch();
    await vi.waitFor(() => expect(observer.getCurrentResult().data).toEqual(me(ANN)));
    expect(world.wipe).not.toHaveBeenCalled();
    expect(world.get).toHaveBeenCalledTimes(2);
    stop();
  });

  it("another request refused: the person's answers go, GET /me is read again for the mounted screen", async () => {
    const world = setup([async () => me(ANN), async () => ({ ...me(ANN), displayName: "new" })]);
    const { observer, stop } = world.watch();
    await vi.waitFor(() => expect(observer.getCurrentResult().isSuccess).toBe(true));
    world.client.setQueryData(["cellar", ANN, "h1"], { bottles: 1 });
    await world.recover(ANN);
    expect(world.dropScan).toHaveBeenCalledWith(ANN);
    expect(world.client.getQueryData(["cellar", ANN, "h1"])).toBeUndefined();
    expect(observer.getCurrentResult().data).toMatchObject({ displayName: "new" });
    stop();
  });

  it("refused again, or an answer about someone else: the session is wiped once, and no screen sees that answer", async () => {
    for (const answer of [
      () => Promise.reject(new PersonChangedError("again")),
      async () => me(BOB),
    ]) {
      const world = setup([answer]);
      const seen: unknown[] = [];
      world.client.getQueryCache().subscribe(({ query }) => seen.push(query.state.data));
      await world.recover(ANN);
      expect(world.wipe).toHaveBeenCalledTimes(1);
      expect(world.get).toHaveBeenCalledTimes(1);
      expect(seen).not.toContainEqual(me(BOB));
    }
  });

  it("one recovery at a time in a session", async () => {
    const answer = deferred<Me>();
    const world = setup([() => answer.promise]);
    const first = world.recover(ANN);
    const second = world.recover(ANN);
    answer.resolve(me(ANN));
    await Promise.all([first, second]);
    expect(world.get).toHaveBeenCalledTimes(1);
  });

  it("a refusal in the next session is not swallowed by the recovery of the one before", async () => {
    const slow = deferred<Me>();
    const world = setup([() => slow.promise, async () => me(BOB)]);
    const old = world.recover(ANN);
    await settle();
    expect(world.get).toHaveBeenCalledTimes(1);
    world.current.epoch += 1; // Ann signed out, Bob signed in
    world.current.userId = BOB;
    await world.recover(BOB);
    expect(world.client.getQueryData(meKey(BOB))).toEqual(me(BOB));
    slow.resolve(me(BOB)); // the old answer, about someone else by now: says nothing about Bob's session
    await old;
    expect(world.wipe).not.toHaveBeenCalled();
  });

  it("the session changed while the photo files were cleared: that recovery stops there", async () => {
    const cleared = deferred<void>();
    const world = setup([]);
    world.dropScan.mockImplementation(() => cleared.promise);
    const old = world.recover(ANN);
    world.current.epoch += 1;
    world.current.userId = BOB;
    cleared.resolve();
    await old;
    expect(world.get).not.toHaveBeenCalled();
    expect(world.wipe).not.toHaveBeenCalled();
  });
});

describe("after a 409 HOUSEHOLD_CHANGED (R-NAT-7)", () => {
  const moved = { userId: ANN, activeHouseholdId: "house-2" } as Me;

  it("GET /me is read again for the mounted screen, once for several refusals at once; nothing is cleaned up here", async () => {
    const answer = deferred<Me>();
    const world = setup([async () => me(ANN), () => answer.promise]);
    const { observer, stop } = world.watch();
    await vi.waitFor(() => expect(observer.getCurrentResult().data).toEqual(me(ANN)));
    const first = world.recover.household();
    const second = world.recover.household();
    await settle();
    answer.resolve(moved);
    await Promise.all([first, second]);
    expect(world.get).toHaveBeenCalledTimes(2);
    expect(observer.getCurrentResult().data).toEqual(moved);
    expect(world.dropScan).not.toHaveBeenCalled();
    expect(world.wipe).not.toHaveBeenCalled();
    stop();
  });

  it("while a person recovery of this session runs, that one owns it: one GET /me, one clean-up", async () => {
    const answer = deferred<Me>();
    const world = setup([() => answer.promise]);
    const person = world.recover(ANN);
    const household = world.recover.household();
    answer.resolve(me(ANN));
    await Promise.all([person, household]);
    expect(world.get).toHaveBeenCalledTimes(1);
    expect(world.dropScan).toHaveBeenCalledTimes(1);
    expect(world.wipe).not.toHaveBeenCalled();
  });

  it("offline: the mounted screen sees the failure and keeps what it showed; nobody is signed out", async () => {
    const world = setup([
      async () => me(ANN),
      async () => {
        throw offline();
      },
    ]);
    const { observer, stop } = world.watch();
    await vi.waitFor(() => expect(observer.getCurrentResult().data).toEqual(me(ANN)));
    await world.recover.household();
    expect(observer.getCurrentResult().isError).toBe(true);
    expect(observer.getCurrentResult().data).toEqual(me(ANN));
    expect(world.wipe).not.toHaveBeenCalled();
    stop();
  });

  it("signed out meanwhile: nothing is read", async () => {
    const world = setup([]);
    world.current.userId = null;
    await world.recover.household();
    expect(world.get).not.toHaveBeenCalled();
  });
});
