import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi, type Mock } from "vitest";
import { QueryClient } from "@tanstack/react-query";
import { cellarKey, meKey } from "../api/keys";
import { ENVIRONMENTS } from "../config/env";
import { createHint } from "../features/cellar/once-hint";
import { entrances } from "../features/home/tonight-motion";
import { movedNotes } from "../features/places/moved";
import { createReviewPrompt } from "../features/review/prompt";
import { readLog } from "../features/review/rules";
import { lastTaken } from "../features/places/rack3d/last-taken";
import {
  deferred,
  fakeHintMarker,
  fakeStorage,
  fakeWipeParts,
  jsonResponse,
  settle,
  tokens,
} from "../test/fakes";
import { createSessionManager } from "./session";
import { wipeKeychainOnFreshInstall } from "./install-marker";
import { createServerSignOut, signOut, type EndServerSession } from "./sign-out";
import { createTokenStore } from "./token-store";
import { RenewalError, SignedOutError, type TokenSet } from "./tokens";
import { wipeCleaners, type WipeParts } from "../wipe";

const KEY = "cellr.session.local";
const NOW = 5_000;
const BASE = "http://192.168.1.20:3000";

/** A server that ends the session at once. */
const ended: EndServerSession = async () => "ended";

/** The sign-out route as the app calls it, answering with these statuses in turn. */
function server(...statuses: number[]) {
  const fetch = vi.fn(async (_url: string, _init: RequestInit) =>
    jsonResponse(statuses.shift() ?? 500),
  );
  const sent = () =>
    fetch.mock.calls.map(([, init]) => (init.headers as Record<string, string>).authorization);
  return { fetch, sent, endServerSession: createServerSignOut({ baseUrl: BASE, fetch }) };
}

/**
 * The app as it is wired in runtime.ts: Keychain, session and query cache, with the cleaners runtime.ts uses
 * (wipe.ts), plus one probe standing in for any cleaner added later.
 */
function app(
  refresh = vi.fn<(...args: [string]) => Promise<TokenSet>>(async () => tokens(2)),
  own: Partial<WipeParts> = {},
) {
  const storage = fakeStorage();
  const store = createTokenStore({
    storage,
    environment: "local",
    environments: ENVIRONMENTS,
    binding: "local|a|b",
  });
  // gcTime Infinity: no garbage-collection timers left running after a test
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  const probeCleaner = vi.fn();
  const session = createSessionManager({
    store,
    refresh,
    now: () => NOW,
    cleaners: [...wipeCleaners({ ...fakeWipeParts(queryClient).parts, ...own }), probeCleaner],
  });
  return { storage, session, queryClient, probeCleaner, refresh };
}

/** Household A, signed in, with its cellar in the query cache. */
async function signedInAsA(refresh?: Mock<(...args: [string]) => Promise<TokenSet>>) {
  const ctx = app(refresh);
  await ctx.session.adopt(tokens(1));
  ctx.queryClient.setQueryData(meKey("user-a"), { userId: "user-a", activeHouseholdId: "house-a" });
  ctx.queryClient.setQueryData(cellarKey("user-a", "house-a"), {
    items: [{ wineName: "Château Fictif" }],
    bottleCount: 2,
  });
  return ctx;
}

const cached = (client: QueryClient) =>
  JSON.stringify(
    client
      .getQueryCache()
      .getAll()
      .map((q) => q.state.data),
  );

describe("sign-out", () => {
  it("tells the server with the bearer token, then leaves nothing of the account on the device", async () => {
    const { session, storage, queryClient, probeCleaner } = await signedInAsA();
    const fetch = vi.fn(async () => jsonResponse(204));
    const endServerSession = createServerSignOut({ baseUrl: "http://192.168.1.20:3000", fetch });

    const result = await signOut({ session, endServerSession });

    expect(result).toEqual({ serverSessionEnded: true });
    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("http://192.168.1.20:3000/api/v1/auth/sign-out");
    expect(init.method).toBe("POST");
    expect(init.credentials).toBe("omit");
    // named like every other request (the person header), with the person of this very token
    expect(init.headers).toEqual({
      authorization: "Bearer access-1",
      "x-cellr-ai-consent": "1",
      "x-cellr-person": "user-a",
    });

    // the Keychain
    expect(storage.items.size).toBe(0);
    // memory
    expect(session.getSnapshot()).toEqual({ status: "signedOut", userId: null });
    await expect(session.accessToken()).rejects.toBeInstanceOf(SignedOutError);
    // cached answers
    expect(queryClient.getQueryCache().getAll()).toEqual([]);
    expect(cached(queryClient)).not.toContain("Château Fictif");
    // every other cleaner
    expect(probeCleaner).toHaveBeenCalledTimes(1);
  });

  it("the next person inherits nothing of what counts towards a rating, after a sign-out and when another account signs in", async () => {
    for (const leave of ["sign-out", "another account"]) {
      const file = { text: null as string | null };
      const review = createReviewPrompt({
        on: true,
        now: () => 1_000,
        device: {
          possible: () => true,
          clear: () => true,
          available: async () => true,
          ask: async () => undefined,
          read: () => file.text,
          write: (text) => void (file.text = text),
          remove: () => void (file.text = null),
        },
      });
      const { session } = app(undefined, { review });
      await session.adopt(tokens(1));
      review.good();
      review.good();
      expect(readLog(file.text).good).toBe(2);

      if (leave === "sign-out") await signOut({ session, endServerSession: ended });
      else await session.adopt(tokens(3));
      expect(file.text).toBeNull();
    }
    const runtime = readFileSync(join(__dirname, "..", "runtime.ts"), "utf8");
    expect(runtime).toMatch(/wipeCleaners\(\{[^}]*\breview,/);
  });

  it("forgets which bottles were looked at: Home's entrances, the ring in 3D and what was just moved, for the next person of the household", async () => {
    // the app's own memories, not doubles
    const { session } = app(undefined, { entrances, lastTaken, movedNotes });
    await session.adopt(tokens(1));
    entrances.arrive("wine-1", { turned: false, reduced: false });
    lastTaken.set("rack-1", "bottle-1");
    const spot = { locationId: null, row: null, col: null };
    movedNotes.add("home", "wine-1", {
      steps: [{ bottleId: "b", from: spot, to: spot }],
      place: "Rack",
    });

    await signOut({ session, endServerSession: ended });

    expect(entrances.seen("wine-1")).toBe(false);
    expect(lastTaken.size).toBe(0);
    expect(movedNotes.of("home", "wine-1")).toEqual([]);
    // runtime.ts hands the wipe these, and the screens keep none of their own
    const source = (...path: string[]) => readFileSync(join(__dirname, "..", ...path), "utf8");
    expect(source("runtime.ts")).toMatch(
      /wipeCleaners\(\{[^}]*\bentrances,\s+lastTaken,\s+movedNotes,/,
    );
    expect(source("features", "home", "tonight.tsx")).not.toContain("new Entrances");
    expect(source("features", "places", "rack3d", "rack-3d-view.tsx")).not.toContain("new Map");
  });

  it.each(["swipeHint", "turnHint"])(
    "gives the next person on this phone the %s too",
    async (name) => {
      const marker = fakeHintMarker();
      const hint = createHint(marker);
      const { session } = app(undefined, { [name]: hint });
      await session.adopt(tokens(1));
      await hint.take();
      await signOut({ session, endServerSession: ended });
      expect(marker.there).toBe(false);
      expect(await hint.take()).toBe(true);
      const runtime = readFileSync(join(__dirname, "..", "runtime.ts"), "utf8");
      expect(runtime).toMatch(new RegExp(`wipeCleaners\\(\\{[^}]*\\b${name},`));
    },
  );

  it("never sends the bearer without its person: a token the session cannot name is not sent, the device is still wiped", async () => {
    const { session, storage } = await signedInAsA();
    const fetch = vi.fn(async () => jsonResponse(204));
    const endServerSession = createServerSignOut({ baseUrl: "http://192.168.1.20:3000", fetch });
    const result = await signOut({ session: { ...session, person: () => null }, endServerSession });
    expect(fetch).not.toHaveBeenCalled();
    expect(result).toEqual({ serverSessionEnded: false });
    expect(storage.items.size).toBe(0);
    expect(session.getSnapshot()).toEqual({ status: "signedOut", userId: null });
  });

  it("tells the server before it wipes: the token is still there to be sent", async () => {
    const { session, storage } = await signedInAsA();
    const order: string[] = [];
    await signOut({
      session,
      endServerSession: async (accessToken) => {
        order.push(
          `server (${accessToken}, keychain ${storage.items.has(KEY) ? "full" : "empty"})`,
        );
        return "ended";
      },
    });
    order.push(`after (keychain ${storage.items.has(KEY) ? "full" : "empty"})`);
    expect(order).toEqual(["server (access-1, keychain full)", "after (keychain empty)"]);
  });

  it.each([
    ["the phone is offline", async () => Promise.reject(new TypeError("Network request failed"))],
    [
      "the server answers with an error",
      async () => Promise.reject(new Error("sign-out answered 500")),
    ],
  ])("wipes all the same when %s", async (_, endServerSession) => {
    const { session, storage, queryClient, probeCleaner } = await signedInAsA();

    const result = await signOut({ session, endServerSession });

    expect(result).toEqual({ serverSessionEnded: false });
    expect(storage.items.size).toBe(0);
    expect(session.getSnapshot().status).toBe("signedOut");
    expect(queryClient.getQueryCache().getAll()).toEqual([]);
    expect(probeCleaner).toHaveBeenCalledTimes(1);
  });

  it("does not wait for a server that never answers", async () => {
    const { session, storage } = await signedInAsA();
    const aborted = vi.fn();
    const result = await signOut({
      session,
      timeoutMs: 5,
      endServerSession: (_token, signal) =>
        new Promise<never>(() => {
          signal.addEventListener("abort", aborted);
        }),
    });
    expect(result).toEqual({ serverSessionEnded: false });
    expect(aborted).toHaveBeenCalledTimes(1); // the request was cancelled, not left running
    expect(storage.items.size).toBe(0);
  });

  it("renews an access token that is about to expire first, so the server can still end the session", async () => {
    const ctx = app();
    await ctx.session.adopt(tokens(1, { expiresAt: NOW + 5 }));
    const endServerSession = vi.fn(ended);

    expect(await signOut({ session: ctx.session, endServerSession })).toEqual({
      serverSessionEnded: true,
    });
    expect(ctx.refresh).toHaveBeenCalledTimes(1);
    expect(endServerSession).toHaveBeenCalledWith("access-2", expect.anything(), "user-a");
    expect(ctx.storage.items.size).toBe(0);
  });

  it("wipes without the server when that renewal cannot be made, and never stores its late answer", async () => {
    const gate = deferred<TokenSet>();
    const ctx = app(vi.fn<(...args: [string]) => Promise<TokenSet>>(() => gate.promise));
    await ctx.session.adopt(tokens(1, { expiresAt: NOW - 1 }));
    const endServerSession = vi.fn(ended);

    const result = await signOut({ session: ctx.session, endServerSession, timeoutMs: 5 });
    expect(result).toEqual({ serverSessionEnded: false });
    expect(endServerSession).not.toHaveBeenCalled();

    gate.resolve(tokens(2)); // Auth answers after the person has signed out
    await settle();
    expect(ctx.storage.items.size).toBe(0);
    expect(ctx.session.getSnapshot().status).toBe("signedOut");
  });

  it("is still a sign-out when the session had already ended on the server", async () => {
    const ctx = app(
      vi.fn<(...args: [string]) => Promise<TokenSet>>(async () => {
        throw new RenewalError("refused");
      }),
    );
    await ctx.session.adopt(tokens(1, { expiresAt: NOW - 1 }));
    const result = await signOut({ session: ctx.session, endServerSession: vi.fn(ended) });
    expect(result).toEqual({ serverSessionEnded: false });
    expect(ctx.storage.items.size).toBe(0);
  });

  it("drops an answer that was still on its way when the person signed out", async () => {
    const { session, queryClient } = await signedInAsA();
    const answer = deferred<unknown>();
    const fetching = queryClient
      .fetchQuery({
        queryKey: cellarKey("user-a", "house-a"),
        queryFn: () => answer.promise,
        staleTime: 0,
      })
      .catch(() => "cancelled");
    await settle();

    await signOut({ session, endServerSession: ended });
    answer.resolve({ items: [{ wineName: "Château Fictif" }], bottleCount: 2 });
    await fetching;
    await settle();

    expect(queryClient.getQueryCache().getAll()).toEqual([]);
  });

  it("a sign-out of A that finishes after A's session ended and B signed in leaves B signed in", async () => {
    const { session, storage } = await signedInAsA();
    const answer = deferred<"ended">();
    const signingOut = signOut({ session, endServerSession: () => answer.promise });
    await settle();
    // Meanwhile A's session ended by itself (a refused renewal wipes it) and B signed in.
    await session.wipe();
    await session.adopt(tokens(8, { userId: "user-b" }));
    answer.resolve("ended");
    await signingOut;

    expect(session.getSnapshot()).toEqual({ status: "signedIn", userId: "user-b" });
    expect(await session.accessToken()).toBe("access-8");
    expect(storage.items.get(KEY)).toContain("user-b");
  });

  it("reports a Keychain item it could not remove, with everything else already gone", async () => {
    const { session, storage, queryClient } = await signedInAsA();
    storage.failing.delete = true;
    storage.failing.set = true; // no tombstone either
    await expect(signOut({ session, endServerSession: ended })).rejects.toThrow(
      "The session was not removed completely.",
    );
    expect(session.getSnapshot().status).toBe("signedOut");
    expect(queryClient.getQueryCache().getAll()).toEqual([]);
  });
});

describe("sign-out whose session ends by itself on the way (a refused renewal wipes quietly)", () => {
  async function aboutToExpireWithRefusal() {
    const ctx = app(
      vi.fn<(...args: [string]) => Promise<TokenSet>>(async () => {
        throw new RenewalError("refused");
      }),
    );
    await ctx.session.adopt(tokens(1, { expiresAt: NOW + 10 }));
    return ctx;
  }

  it("reports a Keychain delete that failed in that quiet wipe, instead of swallowing it", async () => {
    const { session, storage } = await aboutToExpireWithRefusal();
    storage.failing.delete = true;
    storage.failing.set = true;
    await expect(signOut({ session, endServerSession: ended })).rejects.toThrow(
      "The session was not removed completely.",
    );
    expect(session.getSnapshot().status).toBe("signedOut");
  });

  it("tries that delete again, and is a clean sign-out when it works the second time", async () => {
    const { session, storage } = await aboutToExpireWithRefusal();
    const deleteItem = storage.deleteItem.bind(storage);
    let failures = 1;
    storage.failing.set = true; // no tombstone: only the retried delete can remove it
    storage.deleteItem = async (key) => {
      if (failures-- > 0) throw new Error("keychain delete failed");
      await deleteItem(key);
    };
    expect(await signOut({ session, endServerSession: ended })).toEqual({
      serverSessionEnded: false,
    });
    expect(storage.items.has(KEY)).toBe(false);
  });
});

describe("sign-out when the server answers 401 (it could not verify the token, and ended nothing)", () => {
  it("renews once, asks again with the new token, and then wipes", async () => {
    const { session, storage, queryClient, refresh } = await signedInAsA();
    const { fetch, sent, endServerSession } = server(401, 204);

    const result = await signOut({ session, endServerSession });

    expect(result).toEqual({ serverSessionEnded: true });
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(refresh).toHaveBeenCalledWith("refresh-1");
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(sent()).toEqual(["Bearer access-1", "Bearer access-2"]);
    // the renewed pair did not outlive the sign-out either
    expect(storage.items.size).toBe(0);
    expect(session.getSnapshot()).toEqual({ status: "signedOut", userId: null });
    expect(queryClient.getQueryCache().getAll()).toEqual([]);
  });

  it("keeps the renewed pair in the Keychain until the server has been asked again", async () => {
    const { session, storage } = await signedInAsA();
    const seen: string[] = [];
    const answers: ("unauthenticated" | "ended")[] = ["unauthenticated", "ended"];
    await signOut({
      session,
      endServerSession: async (accessToken) => {
        seen.push(`${accessToken}: ${storage.items.get(KEY)?.includes(accessToken)}`);
        return answers.shift() ?? "ended";
      },
    });
    // each token was the stored one at the moment it was sent: the new pair was written before it was used
    expect(seen).toEqual(["access-1: true", "access-2: true"]);
    expect(storage.items.size).toBe(0);
  });

  it("does not argue with a second 401: one renewal, two requests, then the wipe", async () => {
    const { session, storage, refresh } = await signedInAsA();
    const { fetch, endServerSession } = server(401, 401, 204);

    const result = await signOut({ session, endServerSession });

    expect(result).toEqual({ serverSessionEnded: false });
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(storage.items.size).toBe(0);
    expect(session.getSnapshot().status).toBe("signedOut");
  });

  it("stops when the renewal is refused: the session was over already, and the device is wiped", async () => {
    const refresh = vi.fn<(...args: [string]) => Promise<TokenSet>>(async () => {
      throw new RenewalError("refused");
    });
    const { session, storage, queryClient, probeCleaner } = await signedInAsA(refresh);
    const { fetch, endServerSession } = server(401, 204);

    const result = await signOut({ session, endServerSession });

    expect(result).toEqual({ serverSessionEnded: false });
    expect(fetch).toHaveBeenCalledTimes(1); // nothing left to ask with
    expect(storage.items.size).toBe(0);
    expect(queryClient.getQueryCache().getAll()).toEqual([]);
    expect(probeCleaner).toHaveBeenCalled();
  });

  it("wipes all the same when Supabase Auth cannot be reached for the renewal", async () => {
    const refresh = vi.fn<(...args: [string]) => Promise<TokenSet>>(async () => {
      throw new RenewalError("unavailable");
    });
    const { session, storage } = await signedInAsA(refresh);
    const { fetch, endServerSession } = server(401, 204);

    expect(await signOut({ session, endServerSession })).toEqual({ serverSessionEnded: false });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(storage.items.size).toBe(0);
    expect(session.getSnapshot().status).toBe("signedOut");
  });

  it("does not wait for a renewal that never answers, and never stores its late answer", async () => {
    const gate = deferred<TokenSet>();
    const { session, storage } = await signedInAsA(
      vi.fn<(...args: [string]) => Promise<TokenSet>>(() => gate.promise),
    );
    const { fetch, endServerSession } = server(401, 204);

    const result = await signOut({ session, endServerSession, timeoutMs: 5 });
    expect(result).toEqual({ serverSessionEnded: false });
    expect(fetch).toHaveBeenCalledTimes(1);

    gate.resolve(tokens(2));
    await settle();
    expect(storage.items.size).toBe(0);
    expect(session.getSnapshot().status).toBe("signedOut");
  });

  it("shares the one renewal with an API call that was refused at the same moment (single-flight)", async () => {
    const gate = deferred<TokenSet>();
    const refresh = vi.fn<(...args: [string]) => Promise<TokenSet>>(() => gate.promise);
    const { session, storage } = await signedInAsA(refresh);
    const { sent, endServerSession } = server(401, 204);

    // a screen's request got its 401 first and is renewing
    const screen = session.renew("access-1").catch((error: unknown) => error);
    const signingOut = signOut({ session, endServerSession });
    await settle();
    gate.resolve(tokens(2));

    expect(await signingOut).toEqual({ serverSessionEnded: true });
    expect(await screen).toBe("access-2");
    expect(refresh).toHaveBeenCalledTimes(1); // the refresh token was presented once
    expect(sent()).toEqual(["Bearer access-1", "Bearer access-2"]);
    expect(storage.items.size).toBe(0);
  });

  it("uses the token another caller already renewed to, without renewing again", async () => {
    const { session, refresh } = await signedInAsA();
    const answers: ("unauthenticated" | "ended")[] = ["unauthenticated", "ended"];
    const seen: string[] = [];

    const result = await signOut({
      session,
      endServerSession: async (accessToken) => {
        seen.push(accessToken);
        // while the server was answering 401, a screen's request renewed the session
        if (seen.length === 1) await session.renew("access-1");
        return answers.shift() ?? "ended";
      },
    });

    expect(result).toEqual({ serverSessionEnded: true });
    expect(seen).toEqual(["access-1", "access-2"]);
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});

describe("the next account on the same phone (protocol T10)", () => {
  it("finds nothing of the previous household: Keychain, memory and caches hold only its own", async () => {
    const { session, storage, queryClient } = await signedInAsA();
    await signOut({ session, endServerSession: ended });

    await session.adopt(tokens(9, { userId: "user-b" }));
    queryClient.setQueryData(cellarKey("user-b", "house-b"), {
      items: [{ wineName: "Quinta do Teste" }],
      bottleCount: 2,
    });

    expect(await session.accessToken()).toBe("access-9");
    const keychain = [...storage.items.values()].join();
    expect(keychain).toContain("user-b");
    expect(keychain).not.toMatch(/user-a|access-1|refresh-1/);
    expect(cached(queryClient)).toContain("Quinta do Teste");
    expect(cached(queryClient)).not.toMatch(/Fictif|house-a|user-a/);
    expect(queryClient.getQueryData(cellarKey("user-a", "house-a"))).toBeUndefined();
  });

  it("signing in over a session that was never signed out wipes it first, caches included", async () => {
    const { session, queryClient, probeCleaner } = await signedInAsA();
    await session.adopt(tokens(9, { userId: "user-b" }));
    expect(queryClient.getQueryCache().getAll()).toEqual([]);
    expect(probeCleaner).toHaveBeenCalledTimes(1);
    expect(session.getSnapshot().userId).toBe("user-b");
  });
});

describe("the server sign-out call", () => {
  const call = (status: number) =>
    createServerSignOut({ baseUrl: "http://h", fetch: vi.fn(async () => jsonResponse(status)) })(
      "access-1",
      new AbortController().signal,
    );

  it("counts only a 2xx as done", async () => {
    expect(await call(204)).toBe("ended");
    expect(await call(200)).toBe("ended");
  });

  it("reports a 401 as such: the caller renews and asks again", async () => {
    expect(await call(401)).toBe("unauthenticated");
  });

  it.each([403, 429, 500, 503])(
    "treats a %i as a failure, not as a reason to renew",
    async (status) => {
      await expect(call(status)).rejects.toThrow(`sign-out answered ${status}`);
    },
  );
});

describe("a sign-out interrupted while it waits for the server (re-review of #267)", () => {
  it("is not undone by a restart: the marker goes before the server is asked, the token stays for the server", async () => {
    const storage = fakeStorage();
    const marker = {
      present: true,
      async exists() {
        return marker.present;
      },
      async write() {
        marker.present = true;
      },
      async remove() {
        marker.present = false;
      },
    };
    const launch = () => {
      const store = createTokenStore({
        storage,
        environment: "local",
        environments: ENVIRONMENTS,
        binding: "local|a|b",
      });
      return createSessionManager({
        store,
        refresh: vi.fn(async () => tokens(2)),
        now: () => NOW,
        installMarker: marker,
        beforeFirstRead: () => wipeKeychainOnFreshInstall(marker, store),
      });
    };
    const session = launch();
    await session.restore();
    await session.adopt(tokens(1));
    const answer = deferred<"ended">();
    const endServerSession = vi.fn<EndServerSession>(() => answer.promise); // the server is slow
    const signingOut = signOut({ session, endServerSession });
    await settle();
    expect(endServerSession).toHaveBeenCalledWith("access-1", expect.anything(), "user-a"); // still sent to the server
    expect(marker.present).toBe(false); // ...and the intention is already on disk
    // The app is killed here. The next launch deletes the session before reading it.
    const relaunch = launch();
    await relaunch.restore();
    expect(relaunch.getSnapshot()).toEqual({ status: "signedOut", userId: null });
    answer.resolve("ended");
    await signingOut;
  });
});
