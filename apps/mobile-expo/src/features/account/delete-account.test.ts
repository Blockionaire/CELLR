import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { ApiError } from "../../api/client";
import { meKey } from "../../api/keys";
import type { CleanedMarker } from "../../auth/cleanup-record";
import type { InstallMarker } from "../../auth/install-marker";
import { createSessionManager } from "../../auth/session";
import { createTokenStore } from "../../auth/token-store";
import { RenewalError, type TokenSet } from "../../auth/tokens";
import { ENVIRONMENTS } from "../../config/env";
import { deferred, fakeStorage, fakeWipeParts, settle, tokens } from "../../test/fakes";
import { wipeCleaners } from "../../wipe";
import { createAccountDeletion } from "./delete-account";

const KEY = "cellr.session.local";

/** The session manager as runtime.ts wires it, signed in as A, with A's profile in the query cache. */
async function signedIn(
  refresh = vi.fn<(...args: [string]) => Promise<TokenSet>>(async () => tokens(2)),
) {
  const storage = fakeStorage();
  const store = createTokenStore({
    storage,
    environment: "local",
    environments: ENVIRONMENTS,
    binding: "local|a|b",
  });
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  const { parts, imageCache, review } = fakeWipeParts(queryClient);
  const marker = { present: true };
  const installMarker: Pick<InstallMarker, "remove" | "write"> = {
    remove: () => {
      marker.present = false; // synchronously, as the file delete is (device/install-marker-file.ts)
      return Promise.resolve();
    },
    write: async () => void (marker.present = true),
  };
  const cleanedFile = { present: true };
  const cleaned: CleanedMarker = {
    exists: async () => cleanedFile.present,
    remove: () => {
      cleanedFile.present = false;
      return Promise.resolve();
    },
    write: async () => void (cleanedFile.present = true),
  };
  const session = createSessionManager({
    store,
    refresh,
    now: () => 5_000,
    installMarker,
    cleanedMarker: cleaned,
    cleaners: wipeCleaners(parts),
  });
  await session.adopt(tokens(1));
  queryClient.setQueryData(meKey("user-a"), { userId: "user-a", displayName: "Ann" });
  return {
    storage,
    session,
    queryClient,
    imageCache,
    review,
    marker,
    cleaned,
    cleanedFile,
    refresh,
  };
}

const lost = () => new ApiError("NETWORK", "", true);

/** The app killed now and launched again, over the same Keychain and markers: what does it open? */
async function nextLaunch(app: Awaited<ReturnType<typeof signedIn>>) {
  const store = createTokenStore({
    storage: app.storage,
    environment: "local",
    environments: ENVIRONMENTS,
    binding: "local|a|b",
  });
  const next = createSessionManager({
    store,
    refresh: async () => tokens(3),
    now: () => 5_000,
    beforeFirstRead: async () => {
      if (!app.marker.present) app.storage.items.clear(); // install-marker.ts: no marker, every item deleted
    },
    cleanedMarker: app.cleaned,
  });
  await next.restore();
  return next.getSnapshot();
}

describe("deleting the account (App Store 5.1.1(v))", () => {
  it("deleted: the whole device is wiped through the session manager, and the person is signed out", async () => {
    const app = await signedIn();
    const send = vi.fn(async () => undefined);
    const deletion = createAccountDeletion({ send, session: app.session });
    const outcome = await deletion.delete(" ann@example.org ");
    expect(send).toHaveBeenCalledWith(" ann@example.org ");
    expect(outcome).toEqual({ step: "deleted", wipeIncomplete: false });
    expect(app.session.getSnapshot()).toEqual({ status: "signedOut", userId: null });
    expect(app.storage.items.has(KEY)).toBe(false);
    expect(app.queryClient.getQueryCache().getAll()).toEqual([]);
    expect(app.imageCache.cleared).toBe(1);
    expect(app.review.forgotten).toBe(1); // what counted towards a rating (features/review)
    expect(app.marker.present).toBe(true); // written back once the Keychain holds nothing old
  });

  it("takes the install marker away before it sends, so a launch after a kill opens no deleted account", async () => {
    const app = await signedIn();
    const answer = deferred<void>();
    const deletion = createAccountDeletion({ send: () => answer.promise, session: app.session });
    const deleting = deletion.delete("ann@example.org");
    await settle();
    expect(app.marker.present).toBe(false); // the app killed now: the next launch deletes before it reads
    expect(deletion.state()).toEqual({ step: "sending" });
    expect(app.session.getSnapshot().status).toBe("signedIn");
    answer.resolve();
    await deleting;
  });

  it("refused (the only owner of a shared household): certain, nothing is wiped and the person stays signed in", async () => {
    const app = await signedIn();
    const refusal = new ApiError(
      "CONFLICT",
      "You are the only owner of Kelder, which still has other people in it. Remove them or delete the household first.",
      false,
      null,
      409,
    );
    const deletion = createAccountDeletion({
      send: async () => {
        throw refusal;
      },
      session: app.session,
    });
    expect(await deletion.delete("ann@example.org")).toEqual({ step: "refused", error: refusal });
    expect(app.session.getSnapshot().status).toBe("signedIn");
    expect(app.storage.items.has(KEY)).toBe(true);
    expect(app.refresh).not.toHaveBeenCalled(); // a certain answer needs no check
    expect(app.marker.present).toBe(true); // put back: the next launch opens this session again
  });

  it("after a refusal the next launch is still signed in (the install and cleaned markers back)", async () => {
    const app = await signedIn();
    const deletion = createAccountDeletion({
      send: async () => {
        throw new ApiError("VALIDATION", "That is not your address.", false, null, 422);
      },
      session: app.session,
    });
    expect((await deletion.delete("someone@example.org")).step).toBe("refused");
    // The next launch, over the same Keychain and markers: no fresh-install wipe, no cleaner owed, signed in.
    expect(await nextLaunch(app)).toEqual({ status: "signedIn", userId: "user-a" });
  });

  it("a sign-out begun before the deletion stands: its refusal puts nothing back, and a kill before the wipe opens nothing", async () => {
    const app = await signedIn();
    const deletion = createAccountDeletion({
      send: async () => {
        throw new ApiError("CONFLICT", "Only owner.", false, null, 409);
      },
      session: app.session,
    });
    app.session.markEnding(); // a sign-out begins (auth/sign-out.ts) and waits for the server
    expect((await deletion.delete("ann@example.org")).step).toBe("refused");
    await settle();
    expect(app.marker.present).toBe(false);
    expect(app.cleanedFile.present).toBe(false); // the sign-out's cleaners are still owed
    // Killed before the sign-out's wipe: the next launch deletes the session before it reads it.
    expect(await nextLaunch(app)).toEqual({ status: "signedOut", userId: null });
  });

  it("a sign-out begun while the refusal is on its way stands too, also after a kill before its wipe", async () => {
    const app = await signedIn();
    const answer = deferred<void>();
    const deletion = createAccountDeletion({
      send: async () => {
        await answer.promise;
        throw new ApiError("CONFLICT", "Only owner.", false, null, 409);
      },
      session: app.session,
    });
    const deleting = deletion.delete("ann@example.org");
    await settle();
    app.session.markEnding(); // the sign-out begins after the deletion
    answer.resolve();
    expect((await deleting).step).toBe("refused");
    await settle();
    expect(app.marker.present).toBe(false);
    expect(await nextLaunch(app)).toEqual({ status: "signedOut", userId: null });
  });

  it("a sign-out that came while the refusal was on its way wins: the marker stays away", async () => {
    const app = await signedIn();
    const answer = deferred<void>();
    const deletion = createAccountDeletion({
      send: async () => {
        await answer.promise;
        throw new ApiError("CONFLICT", "Only owner.", false, null, 409);
      },
      session: app.session,
    });
    const deleting = deletion.delete("ann@example.org");
    await settle();
    app.session.markEnding(); // a sign-out begins (auth/sign-out.ts), before its wipe
    answer.resolve();
    expect((await deleting).step).toBe("refused");
    expect(app.marker.present).toBe(false); // a kill now must not open the session being signed out
    await app.session.wipe();
    expect(app.marker.present).toBe(true); // back once the Keychain holds nothing old
    expect(app.storage.items.has(KEY)).toBe(false);
  });

  it("409 ACCOUNT_NOT_DELETED is certain: the server sends it only when Auth certainly refused to delete", async () => {
    const app = await signedIn();
    const deletion = createAccountDeletion({
      send: async () => {
        throw new ApiError(
          "ACCOUNT_NOT_DELETED",
          "Your account is still there: deleting it didn't work this time. Try again.",
          true,
          null,
          409,
        );
      },
      session: app.session,
    });
    expect((await deletion.delete("ann@example.org")).step).toBe("refused");
    expect(app.refresh).not.toHaveBeenCalled();
    expect(await nextLaunch(app)).toEqual({ status: "signedIn", userId: "user-a" });
  });

  it("any 5xx, a 404, or an answer this app does not know promises nothing: checked, and the markers stay away", async () => {
    for (const error of [
      new ApiError(
        "INTERNAL",
        "Something went wrong on our side. Please try again.",
        true,
        null,
        500,
      ),
      new ApiError("INTERNAL", "", true, null, 502), // a 5xx without a body
      // An older server's sentence, also sent when Auth's answer was lost after it had deleted: no exception.
      new ApiError(
        "INTERNAL",
        "We couldn't finish deleting your account. Try again.",
        true,
        null,
        500,
      ),
      new ApiError("NOT_FOUND", "Not found.", false, null, 404),
      new ApiError("CONFLICT", "Only owner.", false, null, 503), // a known code on a 5xx: not certain
      new ApiError("ACCOUNT_NOT_DELETED", "", true, null, 404),
      new ApiError("ACCOUNT_NOT_DELETED", "", true, null, 408), // a known code with another status than its own
      new ApiError("ACCOUNT_NOT_DELETED", "", true), // no status: not an answer of the server
      new ApiError("PIN_INVALID", "Not on the list.", false, null, 422), // a code not on the list
      new ApiError("INTERNAL", "", false, null, 409), // a 4xx whose body this app could not read
    ]) {
      const app = await signedIn();
      const deletion = createAccountDeletion({
        send: async () => {
          throw error;
        },
        session: app.session,
      });
      expect((await deletion.delete("ann@example.org")).step).toBe("stillThere"); // the renewal works
      expect(app.refresh).toHaveBeenCalledTimes(1);
      await settle();
      expect(app.marker.present).toBe(false); // the deletion may still be under way: never put back
    }
  });

  it("a lost answer after the server deleted it: the check's renewal is refused, the device is wiped, and the person is told", async () => {
    const refresh = vi.fn<(...args: [string]) => Promise<TokenSet>>(async () => {
      throw new RenewalError("refused"); // deleting the account deleted its sessions
    });
    const app = await signedIn(refresh);
    const send = vi.fn(async () => {
      throw lost();
    });
    const deletion = createAccountDeletion({ send, session: app.session });
    expect(await deletion.delete("ann@example.org")).toEqual({
      step: "ended",
      wipeIncomplete: false,
    });
    expect(send).toHaveBeenCalledTimes(1); // never resent
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(app.session.getSnapshot().status).toBe("signedOut");
    expect(app.storage.items.has(KEY)).toBe(false);
    expect(app.queryClient.getQueryCache().getAll()).toEqual([]);
  });

  it("a lost answer when nothing was deleted: the renewal works, so the account is still there and the person may try again", async () => {
    const app = await signedIn();
    const send = vi
      .fn<(email: string) => Promise<void>>()
      .mockRejectedValueOnce(lost())
      .mockResolvedValueOnce(undefined);
    const deletion = createAccountDeletion({ send, session: app.session });
    expect(await deletion.delete("ann@example.org")).toEqual({ step: "stillThere" });
    expect(app.session.getSnapshot().status).toBe("signedIn");
    expect(send).toHaveBeenCalledTimes(1);
    expect((await deletion.delete("ann@example.org")).step).toBe("deleted"); // the person's own retry
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("offline for the check too: still unknown, said plainly; checking again later settles it", async () => {
    const refresh = vi
      .fn<(...args: [string]) => Promise<TokenSet>>()
      .mockRejectedValueOnce(new RenewalError("unavailable"))
      .mockRejectedValueOnce(new RenewalError("refused"));
    const app = await signedIn(refresh);
    const error = lost();
    const deletion = createAccountDeletion({
      send: async () => {
        throw error;
      },
      session: app.session,
    });
    expect(await deletion.delete("ann@example.org")).toEqual({ step: "uncertain", error });
    expect(app.session.getSnapshot().status).toBe("signedIn");
    expect((await deletion.check()).step).toBe("ended");
    expect(app.session.getSnapshot().status).toBe("signedOut");
  });

  it("a second tap while it is on its way sends nothing", async () => {
    const app = await signedIn();
    const answer = deferred<void>();
    const send = vi.fn(() => answer.promise);
    const deletion = createAccountDeletion({ send, session: app.session });
    const first = deletion.delete("ann@example.org");
    expect((await deletion.delete("ann@example.org")).step).toBe("sending");
    answer.resolve();
    await first;
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("the session ending while it is sent (a 401 whose renewal was refused): signed out, told, nothing resent", async () => {
    const refresh = vi.fn<(...args: [string]) => Promise<TokenSet>>(async () => {
      throw new RenewalError("refused");
    });
    const app = await signedIn(refresh);
    const send = vi.fn(async () => {
      await app.session.renew("access-1").catch((error: unknown) => {
        throw error; // SessionEndedError, as the API client passes it on
      });
    });
    const deletion = createAccountDeletion({ send, session: app.session });
    expect((await deletion.delete("ann@example.org")).step).toBe("ended");
    expect(send).toHaveBeenCalledTimes(1);
    expect(app.storage.items.has(KEY)).toBe(false);
  });

  it("says so when part of the wipe failed", async () => {
    const app = await signedIn();
    app.storage.failing.delete = true;
    app.storage.failing.set = true;
    const deletion = createAccountDeletion({ send: async () => undefined, session: app.session });
    expect(await deletion.delete("ann@example.org")).toEqual({
      step: "deleted",
      wipeIncomplete: true,
    });
    expect(app.session.getSnapshot().status).toBe("signedOut");
    expect(app.session.wipeIncomplete()).toBe(true);
  });
});
