import { readFileSync } from "node:fs";
import { join } from "node:path";
import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { createApiClient, type Fetch } from "../../api/client";
import type { ContributionView } from "../../api/contribution";
import { contributionKey } from "../../api/keys";
import { saveContribution } from "./contribution";

const ME = "user-a";
const KEY = contributionKey(ME);

/** The real client and cache over one person's choice, where the owner collects unless someone says no. */
function setup() {
  let contribute: boolean | null = null;
  const view = (): ContributionView => ({
    mode: "opt_out",
    contribute,
    active: contribute !== false,
  });
  const session = { epoch: 1 };
  const answer: Fetch = async (_url, init) => {
    if (init.method === "PUT")
      contribute = (JSON.parse(String(init.body)) as { contribute: boolean }).contribute;
    return new Response(JSON.stringify(view()), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };
  const network = vi.fn<Fetch>(answer);
  const api = createApiClient({
    baseUrl: "https://cellr.test",
    session: {
      accessToken: async () => "access-a",
      renew: async () => "access-a",
      epoch: () => session.epoch,
    },
    fetch: network,
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(KEY, view());
  const lost = () => Promise.reject(new TypeError("Network request failed"));
  return {
    network,
    answer,
    lost,
    session,
    saved: () => contribute,
    shown: () => client.getQueryData<ContributionView>(KEY),
    save: (to: boolean) => saveContribution(api, client, ME, to),
    methods: () => network.mock.calls.map(([, init]) => init.method),
  };
}

describe("saving whether I help the shared wine list", () => {
  it("shows what the server says", async () => {
    const s = setup();
    expect(s.shown()).toEqual({ mode: "opt_out", contribute: null, active: true });
    expect(await s.save(false)).toEqual({ mode: "opt_out", contribute: false, active: false });
    expect(s.shown()?.active).toBe(false);
    await s.save(true);
    expect(s.shown()).toEqual({ mode: "opt_out", contribute: true, active: true });
    expect(s.methods()).toEqual(["PUT", "PUT"]);
  });

  it("a lost answer to a change that was saved is a saved change, sent once", async () => {
    const s = setup();
    s.network.mockImplementationOnce(async (url, init) => {
      await s.answer(url, init);
      return s.lost();
    });
    expect(await s.save(false)).toMatchObject({ contribute: false, active: false });
    expect(s.shown()?.active).toBe(false);
    expect(s.methods()).toEqual(["PUT", "GET"]);
  });

  it("a change that never arrived is a failure, and the choice shown stays what it was", async () => {
    const s = setup();
    s.network.mockImplementationOnce(s.lost);
    await expect(s.save(false)).rejects.toMatchObject({ code: "NETWORK" });
    expect(s.saved()).toBeNull();
    expect(s.shown()?.active).toBe(true);
  });

  it("nothing can be read either: the failure is said, and nothing is claimed", async () => {
    const s = setup();
    s.network.mockImplementation(s.lost);
    await expect(s.save(false)).rejects.toMatchObject({ code: "NETWORK" });
    expect(s.shown()?.active).toBe(true);
  });

  it("a refusal is not asked about again", async () => {
    const s = setup();
    s.network.mockImplementationOnce(
      async () =>
        new Response(JSON.stringify({ error: { code: "CONFLICT", message: "Not yet." } }), {
          status: 409,
          headers: { "content-type": "application/json" },
        }),
    );
    await expect(s.save(false)).rejects.toMatchObject({ code: "CONFLICT" });
    expect(s.methods()).toEqual(["PUT"]);
  });

  it("an answer after the sign-out is stored for nobody", async () => {
    const s = setup();
    s.network.mockImplementationOnce(async (url, init) => {
      const response = await s.answer(url, init);
      s.session.epoch++;
      return response;
    });
    await expect(s.save(false)).rejects.toBeInstanceOf(Error);
    expect(s.shown()?.contribute).toBeNull();
  });
});

describe("where it is said", () => {
  const read = (...path: string[]) =>
    readFileSync(join(__dirname, ...path), "utf8").replace(/\s+/g, " ");

  it("on Profile only while CELLR collects, with a failed read said instead of a guess", () => {
    const section = read("contribution-section.tsx");
    expect(section).toContain('if (view.mode === "off") return null;');
    expect(section).toContain('message={t("mobile.profile.loadFailed")}');
    expect(section).toMatch(/<Button needsConnection/);
    expect(read("profile-screen.tsx")).toContain("<ContributionSection");
  });

  it("under the viewfinder, for one label and for several, only while my wines count", () => {
    const scanner = read("..", "add", "scanner-screen.tsx");
    expect(scanner).toContain("useContribution(scope).data?.active === true");
    expect(scanner).toMatch(/\{helps \? \( <Text[^>]*> \{t\("profile\.catalog\.scanNote"\)\}/);
  });
});
