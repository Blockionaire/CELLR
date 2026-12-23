import type { Me } from "@cellr/domain";
import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { fetchMe } from "../../api/cellar";
import { createApiClient, type Fetch } from "../../api/client";
import { withWriteFaults } from "../../api/faults";
import { meKey } from "../../api/keys";
import { fakeCellr } from "../../test/fake-cellr";
import { createHouseholdChooser } from "./household";

/**
 * The household step against the stand-in server (test/fake-cellr.ts): one person signed in without a household,
 * the real API client and query cache, and the debug switch that drops a write's answer after the server did it.
 */
function setup() {
  const server = fakeCellr();
  server.person("user-n", "access-n");
  const net = { offline: false, failNextMe: false };
  /** Offline: nothing reaches the server. `failNextMe`: the next `GET /me` gets no answer. */
  const network = vi.fn<Fetch>(async (input, init) => {
    const me = (init.method ?? "GET") === "GET" && input.endsWith("/me");
    if (net.offline || (me && net.failNextMe)) {
      if (me) net.failNextMe = false;
      throw new TypeError("Network request failed");
    }
    return server.fetch(input, init);
  });
  const { fetch, faults } = withWriteFaults(network);
  const api = createApiClient({
    baseUrl: "http://192.168.1.20:3000",
    session: {
      accessToken: async () => "access-n",
      renew: async () => "access-n",
      epoch: () => 1,
    },
    fetch,
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  let live = true;
  const chooser = async () => {
    const me = await fetchMe(api);
    return createHouseholdChooser(
      {
        api,
        reloadMe: () =>
          client.fetchQuery({
            queryKey: meKey("user-n"),
            queryFn: () => fetchMe(api),
            staleTime: 0,
          }),
        showMe: (answer) => client.setQueryData(meKey("user-n"), answer),
        current: () => live,
      },
      me.households,
    );
  };
  const writes = () =>
    server.requests.filter((r) => r.method !== "GET").map((r) => `${r.method} ${r.path}`);
  const cachedMe = () => client.getQueryData<Me>(meKey("user-n"));
  return { server, net, faults, chooser, writes, cachedMe, leave: () => void (live = false) };
}

describe("starting a household", () => {
  it("makes one, and GET /me in the cache names it, so the guard moves the person on", async () => {
    const s = setup();
    const result = await (await s.chooser()).create({ name: "Thuis", currency: "EUR" });
    expect(result).toMatchObject({ status: "done", household: { name: "Thuis" } });
    expect(s.cachedMe()?.activeHouseholdId).toBe(result.status === "done" && result.household.id);
    expect(s.writes()).toEqual(["POST /households"]);
  });

  it("after a lost answer, trying again finds the first one and makes no second household", async () => {
    const s = setup();
    const chooser = await s.chooser();
    s.faults.dropNextWriteResponse();
    const lost = await chooser.create({ name: "Thuis", currency: "EUR" });
    expect(lost).toMatchObject({ status: "failed", uncertain: true, error: { code: "NETWORK" } });
    expect(s.server.householdsNamed("Thuis")).toHaveLength(1); // the server did it

    const again = await chooser.create({ name: "Thuis", currency: "EUR" });
    expect(again).toMatchObject({ status: "done", foundAfterLostAnswer: true });
    expect(s.server.householdsNamed("Thuis")).toHaveLength(1);
    expect(s.writes()).toEqual(["POST /households"]); // sent once, by the first tap
    expect(s.cachedMe()?.activeHouseholdId).toBe(s.server.householdsNamed("Thuis")[0]!.id);
  });

  it("after a failure that did not reach the server, the person's next tap sends it once more", async () => {
    const s = setup();
    const chooser = await s.chooser();
    s.net.offline = true;
    expect(await chooser.create({ name: "Thuis", currency: "EUR" })).toMatchObject({
      status: "failed",
      uncertain: true, // the phone cannot tell "never sent" from "answer lost"
    });
    expect(s.server.householdsNamed("Thuis")).toHaveLength(0);
    // Back online: GET /me shows no new household, so the write is sent again, once.
    s.net.offline = false;
    expect((await chooser.create({ name: "Thuis", currency: "EUR" })).status).toBe("done");
    expect(s.server.householdsNamed("Thuis")).toHaveLength(1);
    expect(s.writes()).toEqual(["POST /households"]);
  });

  it("when the check itself fails, nothing is sent", async () => {
    const s = setup();
    const chooser = await s.chooser();
    s.faults.dropNextWriteResponse();
    await chooser.create({ name: "Thuis", currency: "EUR" });
    s.net.offline = true;
    expect(await chooser.create({ name: "Thuis", currency: "EUR" })).toMatchObject({
      status: "failed",
      uncertain: true,
    });
    expect(s.writes()).toEqual(["POST /households"]);
    expect(s.server.householdsNamed("Thuis")).toHaveLength(1);
  });

  it("sends nothing on a second tap while the first is on its way", async () => {
    const s = setup();
    const chooser = await s.chooser();
    const first = chooser.create({ name: "Thuis", currency: "EUR" });
    expect(await chooser.create({ name: "Thuis", currency: "EUR" })).toEqual({ status: "refused" });
    expect((await first).status).toBe("done");
    expect(s.server.householdsNamed("Thuis")).toHaveLength(1);
  });

  it("shows and stores nothing when the screen went away before the answer came", async () => {
    const s = setup();
    const chooser = await s.chooser();
    const making = chooser.create({ name: "Thuis", currency: "EUR" });
    s.leave();
    expect(await making).toEqual({ status: "dropped" });
  });
});

describe("joining with an invite code", () => {
  it("joins the household the code is for", async () => {
    const s = setup();
    const theirs = s.server.household("Huize Fictief");
    const code = s.server.invite(theirs);
    const result = await (await s.chooser()).join(code);
    expect(result).toMatchObject({ status: "done", household: { name: "Huize Fictief" } });
    expect(s.cachedMe()?.activeHouseholdId).toBe(theirs.id);
  });

  it("a wrong, an expired and a used-up code are one answer, and nothing changes", async () => {
    const s = setup();
    const theirs = s.server.household("Huize Fictief");
    const codes = [
      "0123456789ab",
      s.server.invite(theirs, { expired: true }),
      s.server.invite(theirs, { maxUses: 1, uses: 1 }),
    ];
    const chooser = await s.chooser();
    for (const code of codes)
      expect(await chooser.join(code)).toMatchObject({
        status: "failed",
        uncertain: false,
        error: { code: "INVITE_INVALID" },
      });
    expect(s.cachedMe()).toBeUndefined();
  });

  it("someone who already belongs is told so; the code is not spent; one tap opens the household", async () => {
    const s = setup();
    const theirs = s.server.household("Huize Fictief");
    s.server.belongTo("user-n", theirs); // in it, but it is not active (left on the web, say)
    const code = s.server.invite(theirs, { maxUses: 1 });
    const chooser = await s.chooser();
    const result = await chooser.join(code);
    expect(result).toMatchObject({ status: "alreadyMember", household: { id: theirs.id } });
    expect(s.writes()).toEqual(["POST /households/join"]);
    // The code still works for whoever it was meant for: its one use was not spent.
    s.server.person("user-o", "access-o");
    const other = await s.server.fetch("http://x/api/v1/households/join", {
      method: "POST",
      headers: { authorization: "Bearer access-o", "content-type": "application/json" },
      body: JSON.stringify({ code }),
    });
    expect(other.status).toBe(200);
    if (result.status !== "alreadyMember") return;
    expect(await chooser.open(result.household)).toMatchObject({ status: "done" });
    expect(s.cachedMe()?.activeHouseholdId).toBe(theirs.id);
  });

  it("after a lost answer that used the code's last use, trying again finds the household instead of a refusal", async () => {
    const s = setup();
    const theirs = s.server.household("Huize Fictief");
    const code = s.server.invite(theirs, { maxUses: 1 });
    const chooser = await s.chooser();
    s.faults.dropNextWriteResponse();
    expect(await chooser.join(code)).toMatchObject({ status: "failed", uncertain: true });
    const again = await chooser.join(code);
    expect(again).toMatchObject({
      status: "done",
      foundAfterLostAnswer: true,
      household: { id: theirs.id },
    });
    expect(s.writes()).toEqual(["POST /households/join"]);
  });
});

describe("a household that is there but not active", () => {
  it("is made the active one with PUT /households/active, sent once", async () => {
    const s = setup();
    const mine = s.server.household("Oud huishouden");
    s.server.belongTo("user-n", mine);
    const result = await (
      await s.chooser()
    ).open({
      id: mine.id,
      name: mine.name,
      currency: "EUR",
      role: "owner",
      memberCount: 1,
    });
    expect(result.status).toBe("done");
    expect(s.writes()).toEqual(["PUT /households/active"]);
    expect(s.cachedMe()?.activeHouseholdId).toBe(mine.id);
  });

  it("opening one they already had failed: starting a new one after that still makes the new one", async () => {
    const s = setup();
    const old = s.server.household("Oud huis");
    s.server.belongTo("user-n", old);
    const chooser = await s.chooser();
    s.net.failNextMe = true;
    const first = await chooser.open({
      id: old.id,
      name: old.name,
      currency: "EUR",
      role: "owner",
      memberCount: 1,
    });
    expect(first).toMatchObject({ status: "failed", pending: null });

    const second = await chooser.create({ name: "Nieuw huis", currency: "EUR" });
    expect(second).toMatchObject({ status: "done", household: { name: "Nieuw huis" } });
    expect(s.server.householdsNamed("Nieuw huis")).toHaveLength(1);
    expect(s.writes()).toEqual(["POST /households"]);
  });

  it("made, but its opening failed: kept as pending, and the next tap opens it instead of making another", async () => {
    const s = setup();
    const chooser = await s.chooser();
    s.net.failNextMe = true; // the household is made; the GET /me after it gets no answer
    const first = await chooser.create({ name: "Thuis", currency: "EUR" });
    expect(first).toMatchObject({ status: "failed", uncertain: false, pending: { name: "Thuis" } });
    expect(chooser.pending()?.name).toBe("Thuis");
    const second = await chooser.create({ name: "Thuis", currency: "EUR" });
    expect(second).toMatchObject({ status: "done", household: { name: "Thuis" } });
    expect(s.server.householdsNamed("Thuis")).toHaveLength(1);
    expect(s.cachedMe()?.activeHouseholdId).toBe(s.server.householdsNamed("Thuis")[0]!.id);
  });
});
