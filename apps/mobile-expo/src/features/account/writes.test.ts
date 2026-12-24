import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { fetchMe } from "../../api/cellar";
import { createApiClient, type Fetch } from "../../api/client";
import { withWriteFaults } from "../../api/faults";
import { deleteHousehold, removeMember } from "../../api/households";
import { fakeCellr } from "../../test/fake-cellr";
import { jsonResponse } from "../../test/fakes";
import { settleActive } from "./cache";
import { createHouseholdAdder, createRemovals } from "./writes";

/**
 * Profile's household writes against the stand-in server (test/fake-cellr.ts), through the real API client: A is
 * signed in, the owner of "Household A" (active) and of "Household A2". `refuseNext` answers the next matching
 * request with a certain refusal (429) without it reaching the server; the debug switch drops a write's answer after
 * the server did it; `offline` lets nothing through.
 */
function setup() {
  const server = fakeCellr();
  const a = server.household("Household A");
  const a2 = server.household("Household A2");
  server.member("user-a", a, "access-a");
  server.belongTo("user-a", a2, "owner");
  const net = { offline: false, refuse: null as null | { method: string; path: RegExp } };
  const network = vi.fn<Fetch>(async (input, init) => {
    if (net.offline) throw new TypeError("Network request failed");
    const method = init.method ?? "GET";
    const path = new URL(input).pathname.replace(/^\/api\/v1/, "");
    if (net.refuse && net.refuse.method === method && net.refuse.path.test(path)) {
      net.refuse = null;
      return jsonResponse(429, {
        error: { code: "RATE_LIMITED", message: "Too many requests.", retryable: false },
      });
    }
    return server.fetch(input, init);
  });
  const { fetch, faults } = withWriteFaults(network);
  const api = createApiClient({
    baseUrl: "http://192.168.1.20:3000",
    session: { accessToken: async () => "access-a", renew: async () => "access-a", epoch: () => 1 },
    fetch,
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const sent = (method: string, path: RegExp) =>
    server.requests.filter((r) => r.method === method && path.test(r.path)).length;
  const refuseNext = (method: string, path: RegExp) => void (net.refuse = { method, path });
  const settle = () => settleActive({ api, client, userId: "user-a" });
  return { server, a, a2, net, faults, api, client, sent, refuseNext, settle };
}

const POST_HOUSEHOLDS = /^\/households$/;
const JOIN = /^\/households\/join$/;
const ACTIVE = /^\/households\/active$/;

describe("another household (createHouseholdAdder)", () => {
  it("makes one and makes it the active one, also when another one was", async () => {
    const s = setup();
    const adder = createHouseholdAdder(s.api, (await fetchMe(s.api)).households);
    const { household, me } = await adder.add("create", "Test 3");
    expect(me.activeHouseholdId).toBe(household.id);
    expect(s.sent("POST", POST_HOUSEHOLDS)).toBe(1);
    expect(s.server.householdsNamed("Test 3")).toHaveLength(1);
  });

  it("makes it in the currency chosen, and in euros when none was", async () => {
    const s = setup();
    const adder = createHouseholdAdder(s.api, (await fetchMe(s.api)).households);
    await adder.add("create", "In kronor", "SEK");
    await adder.add("create", "In euros");
    const bodies = s.server.requests
      .filter((r) => r.method === "POST" && POST_HOUSEHOLDS.test(r.path))
      .map((r) => r.body);
    expect(bodies).toEqual([
      { name: "In kronor", currency: "SEK" },
      { name: "In euros", currency: "EUR" },
    ]);
  });

  it("made, but refused when made active (429): trying again only makes it active, never a second one", async () => {
    const s = setup();
    const adder = createHouseholdAdder(s.api, (await fetchMe(s.api)).households);
    s.refuseNext("PUT", ACTIVE);
    await expect(adder.add("create", "Test 3")).rejects.toMatchObject({ code: "RATE_LIMITED" });
    expect(s.server.householdsNamed("Test 3")).toHaveLength(1);

    const { household, me } = await adder.add("create", "Test 3");
    expect(s.server.householdsNamed("Test 3")).toHaveLength(1);
    expect(s.sent("POST", POST_HOUSEHOLDS)).toBe(1);
    expect(s.sent("PUT", ACTIVE)).toBe(1); // the refused one never reached the server
    expect(me.activeHouseholdId).toBe(household.id);
  });

  it("joined, but refused when made active: trying again spends no second use of the code", async () => {
    const s = setup();
    const theirs = s.server.household("Theirs");
    s.server.member("user-t", theirs);
    const code = s.server.invite(theirs, { maxUses: 1 });
    const adder = createHouseholdAdder(s.api, (await fetchMe(s.api)).households);
    s.refuseNext("PUT", ACTIVE);
    await expect(adder.add("join", code)).rejects.toMatchObject({ code: "RATE_LIMITED" });

    const { me } = await adder.add("join", code); // a second join would be refused: the code's one use is spent
    expect(s.sent("POST", JOIN)).toBe(1);
    expect(me.activeHouseholdId).toBe(theirs.id);
  });

  it("a lost answer after the server made it: trying again finds it in GET /me and sends nothing again", async () => {
    const s = setup();
    const adder = createHouseholdAdder(s.api, (await fetchMe(s.api)).households);
    s.faults.dropNextWriteResponse();
    await expect(adder.add("create", "Test 4")).rejects.toMatchObject({ code: "NETWORK" });
    expect(s.server.householdsNamed("Test 4")).toHaveLength(1);

    const { household, me } = await adder.add("create", "Test 4");
    expect(s.sent("POST", POST_HOUSEHOLDS)).toBe(1);
    expect(s.server.householdsNamed("Test 4")).toHaveLength(1);
    expect(me.activeHouseholdId).toBe(household.id);
  });

  it("an attempt that never reached the server: GET /me shows none, so it is sent again, once", async () => {
    const s = setup();
    const adder = createHouseholdAdder(s.api, (await fetchMe(s.api)).households);
    s.net.offline = true;
    await expect(adder.add("create", "Test 5")).rejects.toMatchObject({ code: "NETWORK" });
    s.net.offline = false;
    await adder.add("create", "Test 5");
    expect(s.sent("POST", POST_HOUSEHOLDS)).toBe(1);
    expect(s.server.householdsNamed("Test 5")).toHaveLength(1);
  });

  it("a certain refusal of the write itself is sent again when the person tries again", async () => {
    const s = setup();
    const adder = createHouseholdAdder(s.api, (await fetchMe(s.api)).households);
    s.refuseNext("POST", POST_HOUSEHOLDS);
    await expect(adder.add("create", "Test 6")).rejects.toMatchObject({ code: "RATE_LIMITED" });
    await adder.add("create", "Test 6");
    expect(s.server.householdsNamed("Test 6")).toHaveLength(1);
  });
});

describe("removing, leaving and deleting (createRemovals)", () => {
  it("deleted, but settling the active household was refused: trying again only settles, and is done", async () => {
    const s = setup();
    const removals = createRemovals();
    const deleting = () =>
      removals.run("household", () => deleteHousehold(s.api, s.a.id), s.settle);
    s.refuseNext("GET", /^\/me$/);
    await expect(deleting()).rejects.toMatchObject({ code: "RATE_LIMITED" });
    expect(s.server.exists(s.a)).toBe(false);

    await expect(deleting()).resolves.toBeUndefined();
    expect(s.sent("DELETE", /^\/households\/[^/]+$/)).toBe(1);
    expect((await fetchMe(s.api)).activeHouseholdId).toBe(s.a2.id);
  });

  it("left, but settling failed: trying again does not leave a second time (a 404 shown as a failure)", async () => {
    const s = setup();
    s.server.member("user-b", s.a);
    s.server.role("user-b", "owner", s.a); // so A may leave
    const removals = createRemovals();
    const leaving = () =>
      removals.run("member:user-a", () => removeMember(s.api, s.a.id, "user-a"), s.settle);
    s.refuseNext("PUT", ACTIVE);
    await expect(leaving()).rejects.toMatchObject({ code: "RATE_LIMITED" });
    await expect(leaving()).resolves.toBeUndefined();
    expect(s.sent("DELETE", /\/members\//)).toBe(1);
    expect((await fetchMe(s.api)).activeHouseholdId).toBe(s.a2.id);
  });

  it("a lost answer after the server deleted it: the 404 of the retry means done, and it settles", async () => {
    const s = setup();
    const removals = createRemovals();
    const deleting = () =>
      removals.run("household", () => deleteHousehold(s.api, s.a.id), s.settle);
    s.faults.dropNextWriteResponse();
    await expect(deleting()).rejects.toMatchObject({ code: "NETWORK" });
    await expect(deleting()).resolves.toBeUndefined();
    expect(s.sent("DELETE", /^\/households\/[^/]+$/)).toBe(2);
    expect((await fetchMe(s.api)).activeHouseholdId).toBe(s.a2.id);
  });

  it("a 404 on the first try is not taken as done", async () => {
    const s = setup();
    const removals = createRemovals();
    await expect(
      removals.run("household", () => deleteHousehold(s.api, "no-such-household"), s.settle),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("someone removed, invited back and removed again is sent again", async () => {
    const s = setup();
    s.server.member("user-c", s.a);
    s.server.role("user-c", "member", s.a);
    const removals = createRemovals();
    const removing = () =>
      removals.run("member:user-c", () => removeMember(s.api, s.a.id, "user-c"));
    await removing();
    s.server.belongTo("user-c", s.a, "member");
    await removing();
    expect(s.sent("DELETE", /\/members\/user-c$/)).toBe(2);
  });
});
