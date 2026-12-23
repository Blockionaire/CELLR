import { AI_CONSENT_VERSIONS, type Me } from "@cellr/domain";
import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { createApiClient, type Fetch } from "../../api/client";
import { createUnsureWithdrawals, wineConsentOf } from "../../api/consent";
import { meKey } from "../../api/keys";
import { fakeCellr } from "../../test/fake-cellr";
import { createConsentChanger } from "./changes";

const BASE = "http://192.168.1.20:3000";
const VERSION = AI_CONSENT_VERSIONS.wine;
const GEN = "c0000000-0000-4000-8000-000000000001";
/** The server's schema wants user ids as UUIDs. */
const A = "a0000000-0000-4000-8000-00000000000a";
const B = "b0000000-0000-4000-8000-00000000000b";
const seen = (revision: number, generation = GEN) => ({ revision, generation });

function setup() {
  const server = fakeCellr();
  server.askConsent();
  const home = server.household("Household A");
  server.member(A, home, "access-a");
  server.member(B, home, "access-b");
  let token = "access-a";
  let user: string | null = A;
  let generation = 0;
  const network = vi.fn<Fetch>((input, init) => server.fetch(input, init));
  const api = createApiClient({
    baseUrl: BASE,
    session: { accessToken: async () => token, renew: vi.fn(), epoch: () => generation },
    fetch: network,
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const unsure = createUnsureWithdrawals();
  const changer = (current = () => true) =>
    createConsentChanger({
      api,
      client,
      unsure,
      audience: { userId: A, generation, currentUser: () => user },
      current,
      production: false,
    });
  const patches = () => server.requests.filter((r) => r.method === "PATCH" && r.path === "/me");
  return {
    server,
    network,
    client,
    unsure,
    changer,
    patches,
    /** The token is B's now, while the app still takes A to be signed in (what the server's 409 guards against). */
    tokenOfB: () => {
      token = "access-b";
    },
    /** Signs A out and B in: another session generation and another token. */
    switchToB: () => {
      generation += 1;
      token = "access-b";
      user = B;
    },
  };
}

const cached = (client: QueryClient, userId: string) => client.getQueryData<Me>(meKey(userId));

describe("giving and withdrawing the wine consent", () => {
  it("Allow sends the shown version and the revision seen, and the answer goes into the cache", async () => {
    const ctx = setup();
    const result = await ctx.changer().allow(VERSION, seen(0));
    expect(result.status).toBe("done");
    expect(ctx.patches().map((r) => r.body)).toEqual([
      {
        aiConsent: {
          purpose: "wine",
          given: true,
          version: VERSION,
          revision: 0,
          generation: GEN,
          userId: A,
        },
      },
    ]);
    const me = cached(ctx.client, A)!;
    const consent = wineConsentOf(me, { production: false });
    expect(consent.kind === "known" && consent.view.current).toBe(true);
  });

  it("a refused grant is not repeated: GET /me is read again and the person decides", async () => {
    const ctx = setup();
    ctx.server.setConsent(A, {
      purpose: "wine",
      version: VERSION,
      givenAt: "x",
      withdrawnAt: "y",
      revision: 2,
    });
    const reads = () => ctx.server.requests.filter((r) => r.method === "GET" && r.path === "/me");
    ctx.client.setQueryData(meKey(A), { userId: A } as Me); // what the screen showed
    const before = reads().length;
    // seen at revision 1: the record moved on since (withdrawn on another device)
    const result = await ctx.changer().allow(VERSION, seen(1));
    expect(result.status).toBe("failed");
    expect(ctx.patches()).toHaveLength(1);
    await vi.waitFor(() => expect(reads().length).toBeGreaterThan(before));
    expect(ctx.server.consentOf(A)?.withdrawnAt).toBe("y");
  });

  it("a newer text is never agreed to on the person's behalf", async () => {
    const ctx = setup();
    const result = await ctx.changer().allow("wine-2020-01-01", seen(0));
    expect(result).toMatchObject({ status: "failed", uncertain: false });
    expect(ctx.server.consentOf(A)).toBeNull();
  });

  it("a withdrawal counts from the tap, and its answer settles it", async () => {
    const ctx = setup();
    await ctx.changer().allow(VERSION, seen(0));
    const changer = ctx.changer();
    const withdrawing = changer.withdraw();
    expect(ctx.unsure.has(A)).toBe(true);
    expect((await withdrawing).status).toBe("done");
    expect(ctx.unsure.has(A)).toBe(false);
    expect(ctx.server.consentOf(A)?.withdrawnAt).not.toBeNull();
  });

  it("a withdrawal without an answer stays unsure: no photo goes until it is settled", async () => {
    const ctx = setup();
    await ctx.changer().allow(VERSION, seen(0));
    ctx.network.mockImplementationOnce(() =>
      Promise.reject(new TypeError("Network request failed")),
    );
    const result = await ctx.changer().withdraw();
    expect(result).toMatchObject({ status: "failed", uncertain: true });
    expect(ctx.unsure.has(A)).toBe(true);
    expect(ctx.unsure.has(B)).toBe(false);
  });

  it("is never sent for another account than the one the screen was shown to", async () => {
    const ctx = setup();
    const changer = ctx.changer();
    ctx.switchToB();
    const result = await changer.allow(VERSION, seen(0));
    expect(result.status).toBe("dropped");
    expect(ctx.patches()).toEqual([]);
    expect(ctx.server.consentOf(A)).toBeNull();
    expect(ctx.server.consentOf(B)).toBeNull();
    expect(cached(ctx.client, B)).toBeUndefined();
  });

  it("a generation that moved on (a restored backup) is refused like a moved record, and not repeated", async () => {
    const ctx = setup();
    const result = await ctx
      .changer()
      .allow(VERSION, seen(0, "d0000000-0000-4000-8000-000000000002"));
    expect(result).toMatchObject({ status: "failed", uncertain: false });
    expect(ctx.patches()).toHaveLength(1);
    expect(ctx.server.consentOf(A)).toBeNull();
  });

  it("signed in as someone else now (409): what the app holds of A is dropped and GET /me read again", async () => {
    const ctx = setup();
    ctx.client.setQueryData(meKey(A), { userId: A } as Me);
    ctx.client.setQueryData(["cellar", A, "house-1"], { items: ["A's bottle"] });
    ctx.client.setQueryData(meKey(B), { userId: B } as Me);
    ctx.tokenOfB();
    const result = await ctx.changer().allow(VERSION, seen(0));
    expect(result.status).toBe("failed");
    expect(ctx.client.getQueryCache().findAll({ predicate: (q) => q.queryKey[1] === A })).toEqual(
      [],
    );
    expect(ctx.client.getQueryState(meKey(B))?.isInvalidated).toBe(true);
    expect(ctx.server.consentOf(A)).toBeNull();
    expect(ctx.server.consentOf(B)).toBeNull();
    expect(ctx.patches()).toHaveLength(1);
  });

  it("a server that cannot record a choice yet answers 409, and nothing is kept", async () => {
    const ctx = setup();
    ctx.server.setConsentGeneration(null);
    const result = await ctx.changer().allow(VERSION, seen(0));
    expect(result).toMatchObject({ status: "failed", uncertain: false });
    expect(ctx.server.consentOf(A)).toBeNull();
  });
});
