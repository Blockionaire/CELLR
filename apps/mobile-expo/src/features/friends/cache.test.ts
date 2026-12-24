import { QueryObserver } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fetchFriends, fetchRecommendations, fetchSharing } from "../../api/friends";
import { blocksKey, friendKey, friendsKey, recommendationsKey, sharingKey } from "../../api/keys";
import { fetchBlocks, SafetyNotReadyError } from "../../api/safety";
import { settle } from "../../test/fakes";
import { friendsApp, ME } from "../../test/friends-app";
import {
  AFTER_BLOCK,
  AFTER_REMOVAL,
  blockAndEvict,
  friendQuery,
  leaveVisit,
  refreshFriends,
  removeAndEvict,
  startVisit,
  unblockAndForget,
} from "./cache";
import { readThisVisit } from "./model";
import { createFriendWriter } from "./writes";

const FAY = "fay-id";
const GUS = "gus-id";

beforeEach(() => void vi.useFakeTimers({ toFake: ["Date"], now: 1_000_000 }));
afterEach(() => void vi.useRealTimers());

/** Ann (me) is friends with Fay and Gus, who both recommended something; Fay shares her ratings. */
async function world() {
  const app = friendsApp();
  const { friends, client, api } = app;
  friends.person(FAY, "fay", "FFFF2345", "Fay Fictief");
  friends.person(GUS, "gus", "GGGG2345", "Gus");
  friends.befriend(FAY, ME);
  friends.befriend(ME, GUS);
  friends.shares(ME, { cellar: "chosen" }, { cellar: [FAY, GUS] });
  friends.rated(FAY, [
    {
      id: "rating-1",
      producer: "Weingut Freund",
      wine: "Shared Riesling",
      year: 2021,
      type: "white",
      region: null,
      countryCode: "DE",
      stars: 4.5,
      words: [],
      note: "Fay's own note",
      tastedAt: "2026-12-01T20:00:00Z",
    },
  ]);
  friends.recommend(FAY, ME, "Try this");
  friends.recommend(GUS, ME, "This too");
  const lists = async () => {
    await client.fetchQuery({ queryKey: friendsKey(ME), queryFn: () => fetchFriends(api) });
    await client.fetchQuery({ queryKey: sharingKey(ME), queryFn: () => fetchSharing(api) });
    await client.fetchQuery({
      queryKey: recommendationsKey(ME),
      queryFn: () => fetchRecommendations(api),
    });
  };
  await lists();
  /** What useFriend does (hooks.ts), without React: one visit to Fay's page. */
  const visit = () => {
    vi.setSystemTime(Date.now() + 1000);
    const options = friendQuery(api, client, ME, FAY);
    let before = client.getQueryState(options.queryKey)?.dataUpdatedAt ?? 0;
    const observer = new QueryObserver(client, options);
    const close = observer.subscribe(() => undefined);
    return {
      close,
      result: () => observer.getCurrentResult(),
      view: () => readThisVisit(observer.getCurrentResult(), before),
      background: () => void (before = leaveVisit(client, ME, FAY)),
      foreground: () => {
        vi.setSystemTime(Date.now() + 1000);
        before = startVisit(client, ME, FAY);
      },
    };
  };
  const held = () =>
    JSON.stringify(
      client
        .getQueryCache()
        .getAll()
        .map((query) => query.state.data),
    );
  return { ...app, visit, held };
}
const fay = { userId: FAY, handle: "fay", displayName: "Fay Fictief", friendCode: "FFFF2345" };
const FAYS = ["Fay", "fay-id", "Shared Riesling", "Try this"];

describe("opening a friend's page", () => {
  it("shows nothing of an answer that was already there, before the new one or without it", async () => {
    const { visit, client, offline } = await world();
    const first = visit();
    expect(first.view()).toBeUndefined();
    await settle();
    expect(first.view()?.ratings).toHaveLength(1);

    // a second screen opens on the answer the first one still holds, and there is no connection
    offline();
    const second = visit();
    expect(client.getQueryData(friendKey(ME, FAY))).toBeDefined();
    expect(second.view()).toBeUndefined();
    await settle();
    expect(second.result().error).toMatchObject({ code: "NETWORK" });
    expect(second.view()).toBeUndefined();
  });

  it("asks again and shows only what they share now", async () => {
    const { visit, friends } = await world();
    const first = visit();
    await settle();
    friends.shares(FAY, { ratings: "none" });
    const second = visit();
    expect(second.view()).toBeUndefined();
    await settle();
    expect(second.view()).toMatchObject({ access: { ratings: false }, ratings: null });
    expect(first.view()?.ratings).toBeNull();
  });

  /** The next read's answer is made now and arrives when it is let through. */
  const slowRead = (app: Awaited<ReturnType<typeof world>>) => {
    const answer = app.network.getMockImplementation()!;
    let arrive = () => undefined as void;
    const waiting = new Promise<void>((resolve) => (arrive = resolve));
    app.network.mockImplementationOnce(async (input, init) => {
      const response = await answer(input, init);
      await waiting;
      return response;
    });
    return async () => {
      vi.setSystemTime(Date.now() + 1000);
      arrive();
      await settle();
    };
  };

  it("a read begun before the app went away does not count when it answers there or after", async () => {
    for (const when of ["away", "back"] as const) {
      const app = await world();
      const page = app.visit();
      await settle();
      const arrive = slowRead(app);
      void page.result().refetch();
      await settle();
      page.background();
      if (when === "away") await arrive();
      app.friends.shares(FAY, { ratings: "none" });
      app.offline(); // the read of the new visit fails
      page.foreground();
      expect(page.view()).toBeUndefined();
      await settle();
      if (when === "back") await arrive();
      expect(page.result().error).toMatchObject({ code: "NETWORK" });
      expect(page.view()).toBeUndefined();
      app.online();
      vi.setSystemTime(Date.now() + 1000);
      void page.result().refetch();
      await settle();
      expect(page.view()).toMatchObject({ ratings: null });
    }
  });

  it("nor does the page's first read, nor one begun in the background: coming back asks again", async () => {
    const app = await world();
    const first = slowRead(app);
    const page = app.visit();
    await settle();
    page.background();
    await first();
    expect(page.view()).toBeUndefined();
    const second = slowRead(app);
    void page.result().refetch(); // the connection came back while the app was away
    await settle();
    await second();
    app.offline();
    page.foreground();
    await settle();
    expect(page.view()).toBeUndefined();
    app.online();
    page.background();
    page.foreground();
    await settle();
    expect(page.view()?.ratings).toHaveLength(1);
  });

  it("keeps nothing once the page is closed", async () => {
    const { visit, client } = await world();
    const page = visit();
    await settle();
    page.close();
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(client.getQueryState(friendKey(ME, FAY))).toBeUndefined();
  });

  it("forgets them at once when the server says we are no friends, page still open and lists unreachable", async () => {
    const { visit, held, friends, offline, online, network } = await world();
    const page = visit();
    await settle();
    friends.end(ME, FAY);
    offline();
    network.mockImplementationOnce(async (input, init) => {
      online();
      const refused = await network.getMockImplementation()!(input, init);
      offline();
      return refused;
    });
    vi.setSystemTime(Date.now() + 1000);
    void page.result().refetch();
    await settle();
    expect(page.result().error).toMatchObject({ code: "NOT_FOUND" });
    expect(page.view()).toBeUndefined();
    for (const trace of FAYS) expect(held()).not.toContain(trace);
    expect(held()).toContain("This too"); // Gus is still there
  });
});

describe("removing a friend", () => {
  it("forgets them when the server said yes, though the screen is gone and the lists cannot be read", async () => {
    const { api, client, held, onlyMethod, visit, sent } = await world();
    const page = visit();
    await settle();
    page.close();
    for (const trace of FAYS) expect(held()).toContain(trace);
    let here = true;
    const write = createFriendWriter<{ ok: true }>({
      refresh: () => refreshFriends(client, ME, AFTER_REMOVAL),
      current: () => here,
    });
    onlyMethod("DELETE");
    const removing = write.run(FAY, () => removeAndEvict(api, client, ME, FAY));
    here = false; // back, before the answer
    expect(await removing).toEqual({ status: "dropped" });
    expect(sent()).toContain(`DELETE /friends/${FAY}`);
    for (const trace of FAYS) expect(held()).not.toContain(trace);
    expect(client.getQueryData(sharingKey(ME))).toMatchObject({ picks: { cellar: [GUS] } });
    expect(client.getQueryData(recommendationsKey(ME))).toMatchObject({ unseen: 1 });
  });

  it("keeps them when the server did not say yes", async () => {
    const { api, client, held, offline } = await world();
    offline();
    await expect(removeAndEvict(api, client, ME, FAY)).rejects.toMatchObject({ code: "NETWORK" });
    expect(held()).toContain("Try this");
  });

  it("is not undone by a list that was on its way from before", async () => {
    const { api, client, network, held } = await world();
    const old = network.getMockImplementation()!;
    let release = () => undefined as void;
    const waiting = new Promise<void>((resolve) => (release = resolve));
    network.mockImplementationOnce(async (input, init) => {
      const before = await old(input, init);
      await waiting;
      return before;
    });
    const late = client
      .fetchQuery({ queryKey: friendsKey(ME), queryFn: () => fetchFriends(api), staleTime: 0 })
      .catch(() => undefined);
    await settle();
    await removeAndEvict(api, client, ME, FAY);
    release();
    await late;
    await settle();
    expect(held()).not.toContain(FAY);
  });
});

describe("blocking someone", () => {
  /** What is held of Fay besides the list of people I block. */
  const heldElsewhere = (app: Awaited<ReturnType<typeof world>>) => {
    const blocks = JSON.stringify(app.client.getQueryData(blocksKey(ME)));
    return app.held().replace(blocks, "");
  };

  it("forgets them when the server said yes, though the screen is gone and nothing can be read", async () => {
    const app = await world();
    const { api, client, friends, onlyMethod, visit } = app;
    const page = visit();
    await settle();
    page.close();
    let here = true;
    const write = createFriendWriter<{ ok: true }>({
      refresh: () => refreshFriends(client, ME, AFTER_BLOCK),
      current: () => here,
    });
    onlyMethod("POST");
    const blocking = write.run(FAY, () => blockAndEvict(api, client, ME, fay));
    here = false; // back, before the answer
    expect(await blocking).toEqual({ status: "dropped" });
    for (const trace of FAYS) expect(heldElsewhere(app)).not.toContain(trace);
    expect(client.getQueryData(sharingKey(ME))).toMatchObject({ picks: { cellar: [GUS] } });
    expect(client.getQueryData(recommendationsKey(ME))).toMatchObject({ unseen: 1 });
    // they stand in the list of people I block, by name and without the code they were found by
    expect(client.getQueryData(blocksKey(ME))).toMatchObject({
      ready: true,
      people: [{ userId: FAY, displayName: "Fay Fictief", friendCode: null }],
    });
    expect(friends.blocks).toHaveLength(1);
    expect(friends.recommendationsTo(ME)).toHaveLength(1);
  });

  it("after a lost answer reads whom I block, and with them in it the block is there", async () => {
    const app = await world();
    const { api, client, friends, loseAnswer, sent } = app;
    loseAnswer();
    expect(await blockAndEvict(api, client, ME, fay)).toEqual({ ok: true });
    expect(sent().slice(-2)).toEqual(["POST /blocks", "GET /blocks"]);
    expect(friends.blocks).toHaveLength(1);
    for (const trace of FAYS) expect(heldElsewhere(app)).not.toContain(trace);
  });

  it("keeps them, unsure, when the list could not be read either; trying again blocks once", async () => {
    const { api, client, friends, held, loseAnswer, offline, online, network } = await world();
    const write = createFriendWriter<{ ok: true }>({
      refresh: () => refreshFriends(client, ME, AFTER_BLOCK),
      current: () => true,
    });
    const run = () => write.run(FAY, () => blockAndEvict(api, client, ME, fay));
    offline();
    loseAnswer(); // the block arrives, its answer and everything after it do not
    expect(await run()).toMatchObject({ status: "failed", uncertain: true });
    expect(held()).toContain("Try this");
    online();
    network.mockClear();
    expect(await run()).toMatchObject({ status: "done" });
    expect(friends.blocks).toHaveLength(1);
    expect(held()).not.toContain("Try this");
  });

  it("does not take a refusal for a block: nobody there, or a server that cannot block", async () => {
    const { api, client, friends, held } = await world();
    const nobody = { ...fay, userId: "nobody" };
    await expect(blockAndEvict(api, client, ME, nobody)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    friends.rules.safety = false;
    expect(await fetchBlocks(api)).toEqual({ ready: false, people: [] });
    const refused = await blockAndEvict(api, client, ME, fay).catch((e: unknown) => e);
    expect(refused).toBeInstanceOf(SafetyNotReadyError);
    expect(held()).toContain("Try this");
    expect(client.getQueryData(blocksKey(ME))).toBeUndefined();
    // a definite no: the screen does not say that it may have happened
    const write = createFriendWriter({ refresh: async () => undefined, current: () => true });
    expect(await write.run(FAY, () => blockAndEvict(api, client, ME, fay))).toMatchObject({
      status: "failed",
      uncertain: false,
    });
  });

  it("asks and touches nothing once someone else signed in", async () => {
    const { api, client, held, network, sent, session } = await world();
    const answer = network.getMockImplementation()!;
    network.mockImplementationOnce(async (input, init) => {
      await answer(input, init);
      session.epoch += 1;
      throw new TypeError("Network request failed");
    });
    await expect(blockAndEvict(api, client, ME, fay)).rejects.toBeInstanceOf(Error);
    expect(sent().at(-1)).toBe("POST /blocks");
    expect(held()).toContain("Try this");
  });

  it("unblocking takes them off the list and brings nothing else back", async () => {
    const app = await world();
    const { api, client, friends, loseAnswer, offline } = app;
    await blockAndEvict(api, client, ME, fay);
    offline();
    await expect(unblockAndForget(api, client, ME, FAY)).rejects.toMatchObject({ code: "NETWORK" });
    expect(client.getQueryData(blocksKey(ME))).toMatchObject({ people: [{ userId: FAY }] });
    app.online();
    loseAnswer();
    await expect(unblockAndForget(api, client, ME, FAY)).rejects.toMatchObject({ code: "NETWORK" });
    await unblockAndForget(api, client, ME, FAY); // the same again is fine
    expect(friends.blocks).toEqual([]);
    expect(client.getQueryData(blocksKey(ME))).toEqual({ ready: true, people: [] });
    expect((await fetchFriends(api)).friends.map((f) => f.userId)).toEqual([GUS]);
  });
});
