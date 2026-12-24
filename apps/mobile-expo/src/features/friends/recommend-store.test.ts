import { describe, expect, it } from "vitest";
import { HOUSEHOLD_HEADER } from "../../api/household-header";
import { friendsApp, ME } from "../../test/friends-app";
import {
  createRecommendings,
  noteFrozen,
  recommendKey,
  type RecommendRound,
} from "./recommend-store";

const ALL = ["ben", "cas", "dee"];
const HOUSE = "house-a";
const KEY = recommendKey({ userId: ME, householdId: HOUSE, vintageId: "v1" });

function setup() {
  const app = friendsApp();
  for (const id of ALL) {
    app.friends.person(id, id, id.toUpperCase());
    app.friends.befriend(ME, id);
  }
  app.friends.rules.knowsKeys = true;
  let keys = 0;
  const store = createRecommendings(() => `key-${++keys}`);
  const here = { household: HOUSE };
  const send = (to: readonly string[], round: Partial<RecommendRound> = {}) =>
    store.send(KEY, {
      api: app.api,
      householdId: HOUSE,
      vintageId: "v1",
      stillHere: () => here.household === HOUSE,
      to,
      ...round,
    });
  const got = () => ALL.map((id) => app.friends.recommendationsTo(id).length);
  const bodies = () =>
    app.network.mock.calls.map(
      ([, init]) => JSON.parse(init.body as string) as { key: string; note: string },
    );
  /** The wine's page, open until the returned function is called. */
  const page = () => store.subscribe(KEY, () => undefined);
  return { ...app, store, here, send, got, bodies, page, now: () => store.state(KEY) };
}

describe("a recommendation belongs to the household it was made in", () => {
  it("names that household on every request, whichever is active by then", async () => {
    const { store, send, network } = setup();
    store.edit(KEY, { picked: ALL, note: "Try this" });
    await send(ALL);
    const named = network.mock.calls.map(([, init]) =>
      new Headers(init.headers).get(HOUSEHOLD_HEADER),
    );
    expect(named).toEqual([HOUSE, HOUSE, HOUSE]);
  });

  it("stops at a switch half-way: the rest is not sent, and it is known who has it", async () => {
    const { store, send, got, now, network, here } = setup();
    const answer = network.getMockImplementation()!;
    network.mockImplementationOnce(async (input, init) => {
      const response = await answer(input, init);
      here.household = "house-b";
      return response;
    });
    store.edit(KEY, { picked: ALL });
    await send(ALL);
    expect(got()).toEqual([1, 0, 0]);
    expect(network).toHaveBeenCalledTimes(1);
    expect(now()).toMatchObject({
      submission: { delivered: ["ben"], unsure: [] },
      picked: ["cas", "dee"],
      write: { status: "failed", uncertain: false, error: { code: "HOUSEHOLD_CHANGED" } },
    });
    // the other household's page of the same wine knows nothing of it
    const other = recommendKey({ userId: ME, householdId: "house-b", vintageId: "v1" });
    expect(store.state(other).submission.delivered).toEqual([]);
    here.household = HOUSE;
    await send(["cas", "dee"]);
    expect(got()).toEqual([1, 1, 1]);
    expect(now().finished).toBeNull(); // nobody looks: nothing is kept
  });
});

describe("a recommendation that is not finished outlives the wine's page", () => {
  it("a failure after leaving is there when the page opens again, and the same key goes with the repeat", async () => {
    const { store, send, got, now, loseAnswer, page, bodies } = setup();
    const leave = page();
    store.edit(KEY, { picked: ["ben", "cas"], note: "Try this" });
    loseAnswer();
    const sending = send(["ben", "cas"]);
    leave();
    await sending;

    const again = page();
    expect(now()).toMatchObject({
      submission: { key: "key-1", delivered: [], unsure: ["ben"] },
      picked: ["cas"],
      note: "Try this",
      write: { status: "failed", uncertain: true },
    });
    await send(["ben"]);
    expect(now()).toMatchObject({ submission: { delivered: ["ben"], unsure: [] }, finished: null });
    await send(["cas"]);
    expect(now()).toMatchObject({ finished: 2, picked: [], note: "" });
    expect(got()).toEqual([1, 1, 0]); // ben once, though sent to twice
    expect(new Set(bodies().map((b) => b.key))).toEqual(new Set(["key-1"]));
    again();
    expect(now().finished).toBeNull();
  });

  it("a page opened during the sending shows it, and a second tap sends nothing more", async () => {
    const { store, send, got, now, page, network } = setup();
    const leave = page();
    store.edit(KEY, { picked: ["ben"] });
    const sending = send(["ben"]);
    leave();
    page();
    expect(now().write.status).toBe("pending");
    await send(["ben"]);
    store.edit(KEY, { picked: ["dee"], note: "Late" }); // on its way: nothing changes
    store.giveUp(KEY);
    await sending;
    expect(network).toHaveBeenCalledTimes(1);
    expect(got()).toEqual([1, 0, 0]);
    expect(now()).toMatchObject({ finished: 1 });
  });

  it("goes when it is given up, and the next one has a key of its own", async () => {
    const { store, send, now, loseAnswer, page, bodies } = setup();
    page();
    store.edit(KEY, { picked: ["ben"] });
    loseAnswer();
    await send(["ben"]);
    store.giveUp(KEY);
    expect(now()).toMatchObject({
      submission: { unsure: [] },
      picked: [],
      write: { status: "idle" },
    });
    store.edit(KEY, { picked: ["ben"] });
    await send(["ben"]);
    expect(bodies().map((b) => b.key)).toEqual(["key-1", "key-2"]);
  });

  it("what was only ticked and typed goes with the page", () => {
    const { store, now, page } = setup();
    const leave = page();
    store.edit(KEY, { picked: ["ben"], note: "Draft" });
    expect(now().note).toBe("Draft");
    leave();
    expect(now()).toMatchObject({ picked: [], note: "" });
  });

  it("a cleared one stays away when its answer comes later", async () => {
    const { store, send, now, loseAnswer, page } = setup();
    page();
    store.edit(KEY, { picked: ["ben"], note: "Try this" });
    loseAnswer();
    const sending = send(["ben"]);
    store.clear();
    await sending;
    expect(now()).toMatchObject({
      submission: { unsure: [] },
      note: "",
      write: { status: "idle" },
    });
  });
});

describe("while it is unclear whether someone has it", () => {
  it("the text and who was sent to are fixed: the repeat is the same message", async () => {
    const { store, send, now, loseAnswer, page, bodies, friends } = setup();
    page();
    store.edit(KEY, { picked: ["ben", "cas"], note: "First text" });
    expect(noteFrozen(now())).toBe(false);
    loseAnswer();
    await send(["ben", "cas"]);
    expect(noteFrozen(now())).toBe(true);
    store.edit(KEY, { note: "Second text", picked: ["ben", "cas", "dee"] });
    expect(now()).toMatchObject({ note: "First text", picked: ["cas", "dee"] });
    await send(["ben"]);
    expect(bodies().map((b) => b.note)).toEqual(["First text", "First text"]);
    expect(friends.recommendationsTo("ben").map((r) => r.note)).toEqual(["First text"]);

    // clear now: the others have nothing yet, so what they get can be written
    expect(noteFrozen(now())).toBe(false);
    store.edit(KEY, { note: "Second text" });
    await send(["cas", "dee"]);
    expect(friends.recommendationsTo("cas").map((r) => r.note)).toEqual(["Second text"]);
    expect(now().finished).toBe(3);
  });

  it("the others can be sent to first; it is not finished until the unclear one is", async () => {
    const { store, send, now, loseAnswer, page } = setup();
    page();
    store.edit(KEY, { picked: ["ben", "cas"] });
    loseAnswer();
    await send(["ben", "cas"]);
    await send(["cas"]);
    expect(now()).toMatchObject({
      submission: { delivered: ["cas"], unsure: ["ben"] },
      finished: null,
    });
  });
});
