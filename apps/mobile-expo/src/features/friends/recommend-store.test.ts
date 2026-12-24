import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { HOUSEHOLD_HEADER } from "../../api/household-header";
import { removeFriend } from "../../api/friends";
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
  /** My friends as this phone knows them, which the sheet hands over. */
  let known: readonly string[] = ALL;
  const send = (to: readonly string[], round: Partial<RecommendRound> = {}) =>
    store.send(KEY, {
      api: app.api,
      householdId: HOUSE,
      vintageId: "v1",
      stillHere: () => here.household === HOUSE,
      to,
      friends: known,
      ...round,
    });
  /** They are no friend any more, and this phone knows it. */
  const unfriend = async (id: string) => {
    await removeFriend(app.api, id);
    app.network.mockClear();
    known = known.filter((x) => x !== id);
  };
  const befriend = (id: string) => {
    app.friends.befriend(ME, id);
    known = [...known, id];
  };
  const dismiss = (id: string) => store.dismiss(KEY, id, known);
  /** Sent to each, and no answer came for any of them. */
  const unclear = async (...ids: string[]) => {
    for (const id of ids) {
      app.loseAnswer();
      await send([id]);
    }
  };
  const got = () => ALL.map((id) => app.friends.recommendationsTo(id).length);
  const bodies = () =>
    app.network.mock.calls.map(
      ([, init]) => JSON.parse(init.body as string) as { key: string; note: string },
    );
  /** The wine's page, open until the returned function is called. */
  const page = () => store.subscribe(KEY, () => undefined);
  const now = () => store.state(KEY);
  return {
    ...app,
    store,
    here,
    send,
    unfriend,
    befriend,
    dismiss,
    unclear,
    got,
    bodies,
    page,
    now,
  };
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

describe("two people who may have it", () => {
  it.each([
    ["ben", "cas"],
    ["cas", "ben"],
  ])("are sent the same again one at a time: first %s, then %s", async (first, second) => {
    const { store, send, unclear, got, now, page, bodies } = setup();
    page();
    store.edit(KEY, { picked: ["ben", "cas"], note: "Try this" });
    await unclear("ben", "cas");
    expect(now().submission).toMatchObject({ delivered: [], unsure: ["ben", "cas"] });

    await send([first]);
    expect(now()).toMatchObject({
      submission: { delivered: [first], unsure: [second] },
      finished: null,
    });
    expect(noteFrozen(now())).toBe(true);
    await send([second]);
    expect(now().finished).toBe(2);
    expect(got()).toEqual([1, 1, 0]);
    expect(new Set(bodies().map((b) => `${b.key} ${b.note}`))).toEqual(new Set(["key-1 Try this"]));
  });

  it("the first stops being a friend: never sent to again, and the second still is", async () => {
    const { store, send, unclear, unfriend, dismiss, now, page, network } = setup();
    page();
    store.edit(KEY, { picked: ["ben", "cas"] });
    await unclear("ben", "cas");
    await unfriend("ben");

    await send(["ben"]);
    expect(network).not.toHaveBeenCalled();
    await send(["ben", "cas"]);
    expect(network).toHaveBeenCalledTimes(1);
    expect(now()).toMatchObject({
      submission: { delivered: ["cas"], unsure: ["ben"] },
      write: { status: "done" },
      finished: null,
    });
    dismiss("ben");
    expect(now().finished).toBe(1);
    expect(network).toHaveBeenCalledTimes(1);
  });

  it("the entry of a former friend can be left at that first, and the second finishes it", async () => {
    const { store, send, unclear, unfriend, dismiss, now, page } = setup();
    page();
    store.edit(KEY, { picked: ["ben", "cas"], note: "Try this" });
    await unclear("ben", "cas");
    await unfriend("ben");
    dismiss("ben");
    expect(now()).toMatchObject({
      submission: { key: "key-1", unsure: ["cas"], dismissed: ["ben"] },
      note: "Try this",
      finished: null,
    });
    expect(noteFrozen(now())).toBe(true); // cas may still have it
    await send(["cas"]);
    expect(now().finished).toBe(1);
  });
});

describe("leaving it at that", () => {
  it("is for a former friend only, and not while something is on its way", async () => {
    const { store, send, unclear, unfriend, dismiss, now, page } = setup();
    page();
    store.edit(KEY, { picked: ["ben", "cas"] });
    await unclear("ben", "cas");
    dismiss("ben"); // still a friend: they can be sent the same again
    dismiss("dee"); // nothing was sent to them
    expect(now().submission).toMatchObject({ unsure: ["ben", "cas"], dismissed: [] });
    await unfriend("ben");
    const sending = send(["cas"]);
    dismiss("ben");
    await sending;
    expect(now().submission).toMatchObject({ delivered: ["cas"], unsure: ["ben"] });
  });

  it("of the only one finishes it with nobody counted", async () => {
    const { store, unclear, unfriend, dismiss, now, page } = setup();
    page();
    store.edit(KEY, { picked: ["ben"] });
    await unclear("ben");
    await unfriend("ben");
    dismiss("ben");
    expect(now()).toMatchObject({ finished: 0, submission: { unsure: [] } });
  });

  it("does not finish it while a friend is still ticked; a former friend who was is not waited for", async () => {
    const { store, send, unclear, unfriend, dismiss, now, page } = setup();
    page();
    store.edit(KEY, { picked: ALL });
    await unclear("ben");
    await unfriend("ben");
    await unfriend("cas");
    dismiss("ben");
    expect(now()).toMatchObject({ picked: ["dee"], finished: null });
    await send(["dee"]);
    expect(now().finished).toBe(1);
  });

  it("is for good: a friend once more, they are not offered or sent to in this recommendation", async () => {
    const { store, send, unclear, unfriend, befriend, dismiss, now, page, network } = setup();
    page();
    store.edit(KEY, { picked: ["ben", "cas"] });
    await unclear("ben");
    await unfriend("ben");
    dismiss("ben");
    befriend("ben");
    store.edit(KEY, { picked: ["ben", "cas"] });
    expect(now().picked).toEqual(["cas"]);
    await send(["ben", "cas"]);
    expect(network).toHaveBeenCalledTimes(1); // cas
    expect(now().finished).toBe(1);
  });
});

describe("someone ticked who removed me, before this phone knows it", () => {
  /** Only on the server: this phone's list still has them. */
  const removedMe = async (app: ReturnType<typeof setup>, id: string) => {
    await removeFriend(app.api, id);
    app.network.mockClear();
  };
  const NOT_THERE = { status: "failed", error: { code: "NOT_FOUND" } };

  it("the last one: refused, and the list that is read then finishes it with who has it", async () => {
    const app = setup();
    const { store, send, now, page, network } = app;
    page();
    store.edit(KEY, { picked: ["ben", "cas"], note: "Try this" });
    await removedMe(app, "cas");
    await send(["ben", "cas"]);
    expect(now()).toMatchObject({
      submission: { delivered: ["ben"], unsure: [] },
      picked: ["cas"],
      write: NOT_THERE,
      finished: null,
    });
    store.settle(KEY, ALL); // the list could not be read again yet
    expect(now().finished).toBeNull();
    store.settle(KEY, ["ben", "dee"]);
    expect(now()).toMatchObject({ finished: 1, picked: [], write: { status: "idle" } });
    expect(network).toHaveBeenCalledTimes(2);
  });

  it("does not finish it while someone else is ticked or unclear", async () => {
    const app = setup();
    const { store, send, unclear, now, page } = app;
    page();
    store.edit(KEY, { picked: ALL });
    await unclear("ben");
    await removedMe(app, "cas");
    await send(["cas", "dee"]);
    store.settle(KEY, ["ben", "dee"]);
    expect(now()).toMatchObject({ picked: ["dee"], finished: null });
    await send(["dee"]);
    expect(now()).toMatchObject({ submission: { unsure: ["ben"] }, finished: null });
  });

  it("the only one: nothing was sent, so the sheet stays with the refusal and the text", async () => {
    const app = setup();
    const { store, send, now, page } = app;
    page();
    store.edit(KEY, { picked: ["cas"], note: "Try this" });
    await removedMe(app, "cas");
    await send(["cas"]);
    store.settle(KEY, ["ben", "dee"]);
    expect(now()).toMatchObject({
      picked: [],
      note: "Try this",
      write: NOT_THERE,
      finished: null,
    });
  });

  it("changes nothing during a round, or when everyone ticked is a friend", async () => {
    const { store, send, now, page } = setup();
    page();
    store.edit(KEY, { picked: ["ben", "cas"] });
    await send(["ben"]);
    store.edit(KEY, { picked: [] }); // unticked by hand: someone else can still be chosen
    store.settle(KEY, ALL);
    expect(now().finished).toBeNull();
    store.edit(KEY, { picked: ["cas"] });
    const sending = send(["cas"]);
    store.settle(KEY, ["ben", "dee"]);
    expect(now()).toMatchObject({ picked: ["cas"], write: { status: "pending" } });
    await sending;
    expect(now().finished).toBe(2);
  });
});

describe("the sheet", () => {
  // The screens are not rendered in these tests: this holds what each warning does.
  const sheet = readFileSync(join(__dirname, "recommend.tsx"), "utf8");
  it("gives everyone who may have it a warning of their own, whose button is about them only", () => {
    expect(sheet).toContain("unsure.map((friendId");
    expect(sheet).toContain("send([friendId])");
    expect(sheet).toContain("dismiss(friendId)");
    expect(sheet).not.toContain("send(unsure)");
  });
  it("settles it whenever the friends list was read again", () => {
    expect(sheet).toMatch(/useEffect\(\(\) => \{\s+if \(list && !busy\)\s+recommendings\.settle\(/);
    expect(sheet).toContain("[recommendings, id, list, busy]");
  });
});
