import { describe, expect, it } from "vitest";
import { friendsApp, ME } from "../../test/friends-app";
import { newSubmission, sendToEach, underWay, type Submission } from "./recommend-send";

const WINE = { vintageId: "v1", note: "Try this", householdId: "house-a", stillHere: () => true };
const ALL = ["ben", "cas", "dee"];

function setup() {
  const app = friendsApp();
  for (const id of ALL) {
    app.friends.person(id, id, id.toUpperCase());
    app.friends.befriend(ME, id);
  }
  let now = newSubmission("11111111-1111-4111-8111-111111111111");
  const send = (to: readonly string[]) =>
    sendToEach(app.api, now, WINE, to, (next: Submission) => (now = next));
  const got = () => ALL.map((id) => app.friends.recommendationsTo(id).length);
  return { ...app, send, got, now: () => now };
}

describe("recommending a wine to several friends", () => {
  it("reaches each of them once", async () => {
    const { send, got, now } = setup();
    expect(underWay(now())).toBe(false);
    expect((await send(ALL)).delivered).toEqual(ALL);
    expect(got()).toEqual([1, 1, 1]);
  });

  it("the hour's limit half-way: it is known who has it, and only the rest is sent later", async () => {
    const { send, got, now, friends } = setup();
    friends.rules.hourLeft = 1;
    await expect(send(ALL)).rejects.toMatchObject({ code: "RATE_LIMITED" });
    expect(now()).toMatchObject({ delivered: ["ben"], unsure: [] });
    expect(underWay(now())).toBe(true);
    friends.rules.hourLeft = 40;
    await send(ALL);
    expect(got()).toEqual([1, 1, 1]);
  });

  it("a lost answer: that friend may have it, and nobody after them was sent to", async () => {
    const { send, got, now, loseAnswer } = setup();
    await send(["ben"]);
    loseAnswer();
    await expect(send(["cas", "dee"])).rejects.toMatchObject({ code: "NETWORK" });
    expect(now()).toMatchObject({ delivered: ["ben"], unsure: ["cas"] });
    expect(got()).toEqual([1, 1, 0]);
  });

  it("sent again after a lost answer: once on a server that knows the key, twice on one that does not", async () => {
    for (const [knowsKeys, times] of [
      [true, 1],
      [false, 2],
    ] as const) {
      const { send, got, now, loseAnswer, friends } = setup();
      friends.rules.knowsKeys = knowsKeys;
      loseAnswer();
      await expect(send(["ben"])).rejects.toBeDefined();
      await send(["ben"]);
      expect(got()[0]).toBe(times);
      expect(now()).toMatchObject({ delivered: ["ben"], unsure: [] });
    }
  });

  it("stops when the session ends in between", async () => {
    const { send, got, network, session } = setup();
    const answer = network.getMockImplementation()!;
    network.mockImplementationOnce(async (input, init) => {
      const response = await answer(input, init);
      session.epoch = 2;
      return response;
    });
    await expect(send(ALL)).rejects.toBeDefined();
    expect(got()).toEqual([1, 0, 0]);
  });
});
