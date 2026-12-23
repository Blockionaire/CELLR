import { describe, expect, it, vi } from "vitest";
import { ENVIRONMENTS } from "../config/env";
import { deferred, fakeStorage, settle, tokens } from "../test/fakes";
import { wipeKeychainOnFreshInstall, type InstallMarker } from "./install-marker";
import {
  createSessionManager,
  WipeIncompleteError,
  WipeStillRunningError,
  type SessionManager,
} from "./session";
import { signOut } from "./sign-out";
import { createTokenStore, type SecureStorage } from "./token-store";
import { RenewalError, SessionEndedError, type TokenSet } from "./tokens";

/**
 * RULE 8 (auth/session.ts): A FAILED CLEANER OUTLIVES A RESTART. Every test kills the app at one step and launches
 * it again. What survives a kill is what the phone keeps: the Keychain, the two markers in the app's sandbox and the
 * files in its cache folder. A killed launch does nothing more: every device call it still makes fails.
 */

const BINDING = "local|http://192.168.1.20:3000|http://192.168.1.20:54321";
const NOW = 5_000;

/** What the phone keeps between launches. */
function phone() {
  return {
    keychain: fakeStorage(),
    /** The install marker ("cellr-installed"). */
    installed: false,
    /** The "cleaned" marker ("cellr-cleaned"). */
    cleaned: false,
    /** Files of the person signed in, in the app's cache folder (a photo, the image cache). */
    files: new Set<string>(),
    /** The sandbox or the cache folder refusing something. */
    failing: {
      cleanedRead: false,
      cleanedWrite: false,
      cleanedRemove: false,
      files: false,
    },
  };
}
type Phone = ReturnType<typeof phone>;

/** One launch, wired as runtime.ts wires it. `kill()` ends the process: nothing it still does reaches the phone. */
function launch(
  device: Phone,
  options: { hang?: Promise<void>; wipeWaitMs?: number; refresh?: () => Promise<TokenSet> } = {},
) {
  let alive = true;
  let hang = options.hang;
  const live = () => {
    if (!alive) throw new Error("the app was killed");
  };
  const storage: SecureStorage = {
    getItem: async (key) => (live(), order.push("read"), device.keychain.getItem(key)),
    setItem: async (key, value) => (live(), device.keychain.setItem(key, value)),
    deleteItem: async (key) => (live(), device.keychain.deleteItem(key)),
  };
  const store = createTokenStore({
    storage,
    environment: "local",
    environments: ENVIRONMENTS,
    binding: BINDING,
  });
  // Synchronous underneath, like device/install-marker-file.ts: a removal is done before its promise is returned.
  const installMarker: InstallMarker = {
    exists: async () => (live(), device.installed),
    write: async () => {
      live();
      device.installed = true;
    },
    remove: async () => {
      live();
      device.installed = false;
    },
  };
  const cleanedMarker: InstallMarker = {
    exists: async () => {
      live();
      if (device.failing.cleanedRead) throw new Error("marker unreadable");
      return device.cleaned;
    },
    write: async () => {
      live();
      if (device.failing.cleanedWrite) throw new Error("The cleaned marker could not be written.");
      device.cleaned = true;
    },
    remove: async () => {
      live();
      if (device.failing.cleanedRemove) throw new Error("marker delete failed");
      device.cleaned = false;
    },
  };
  /** Every cleaner run of this launch, and what the session showed while it ran. */
  const runs: string[] = [];
  /** Cleaner runs and Keychain reads, in order. */
  const order: string[] = [];
  const deleteFiles = async () => {
    runs.push(session.getSnapshot().status);
    order.push("clean");
    if (hang) await hang;
    live();
    if (device.failing.files) throw new Error("photo files would not delete");
    device.files.clear();
  };
  const session: SessionManager = createSessionManager({
    store,
    refresh: options.refresh ?? (async () => tokens(2)),
    beforeFirstRead: () => wipeKeychainOnFreshInstall(installMarker, store),
    installMarker,
    cleanedMarker,
    cleaners: [deleteFiles],
    now: () => NOW,
    ...(options.wipeWaitMs ? { wipeWaitMs: options.wipeWaitMs } : {}),
  });
  return {
    session,
    runs,
    order,
    /** From now on every cleaner waits for `until`. */
    hangCleaners: (until: Promise<void>) => {
      hang = until;
    },
    kill: () => {
      alive = false;
    },
  };
}

/** A phone where A is signed in and has a photo on disk; the launch it happened in. */
async function signedInAsA(device = phone()) {
  const first = launch(device);
  await first.session.restore();
  await first.session.adopt(tokens(1));
  device.files.add("photo of A's label");
  return { device, first };
}

const keychainHolds = (device: Phone) =>
  [...device.keychain.items.values()].some((value) => value.startsWith("{"));

describe("a failed cleaner is remembered across a restart (session.ts, rule 8)", () => {
  describe("the first launch", () => {
    it("of a fresh install runs the cleaners once, before the Keychain is read, then writes the marker", async () => {
      const device = phone();
      const app = launch(device);
      await app.session.restore();
      expect(app.runs).toEqual(["restoring"]);
      expect(app.order).toEqual(["clean", "read"]);
      expect(device.cleaned).toBe(true);
      expect(app.session.getSnapshot().status).toBe("signedOut");
      expect(app.session.wipeIncomplete()).toBe(false);

      const next = launch(device);
      await next.session.restore();
      expect(next.runs).toEqual([]); // nothing owed: nothing runs
    });

    it("after an upgrade from a version without the marker runs them before the stored session is restored", async () => {
      const { device } = await signedInAsA();
      device.cleaned = false; // the old version had no such marker
      device.files.add("photo of the person before A"); // what the old version may have left behind

      const upgraded = launch(device);
      await upgraded.session.restore();
      expect(upgraded.runs).toEqual(["restoring"]);
      expect(upgraded.order).toEqual(["clean", "read"]);
      expect(device.files.size).toBe(0);
      expect(upgraded.session.getSnapshot()).toEqual({ status: "signedIn", userId: "user-a" });
      expect(device.cleaned).toBe(true);
    });

    it("after an upgrade, with a cleaner that fails, opens no session and keeps the next person out", async () => {
      const { device } = await signedInAsA();
      device.cleaned = false;
      device.failing.files = true;

      const upgraded = launch(device);
      await upgraded.session.restore();
      expect(upgraded.session.getSnapshot().status).toBe("signedOut");
      expect(upgraded.session.wipeIncomplete()).toBe(true); // the report, with "Try again"
      await expect(upgraded.session.adopt(tokens(5, { userId: "user-b" }))).rejects.toBeInstanceOf(
        WipeIncompleteError,
      );

      device.failing.files = false;
      await upgraded.session.finishWipe(); // "Try again"
      expect(upgraded.session.wipeIncomplete()).toBe(false);
      expect(device.cleaned).toBe(true);
      await upgraded.session.adopt(tokens(5, { userId: "user-b" }));
      expect(upgraded.session.getSnapshot().userId).toBe("user-b");
    });

    it("counts a marker it cannot read as missing", async () => {
      const { device } = await signedInAsA();
      device.failing.cleanedRead = true;
      const next = launch(device);
      await next.session.restore();
      expect(next.runs).toEqual(["restoring"]);
      expect(device.files.size).toBe(0);
      expect(next.session.getSnapshot().userId).toBe("user-a"); // the cleaners worked: A is back
    });
  });

  describe("A signs out, and the app is killed", () => {
    it("while the server is asked: the next launch deletes the session and runs the cleaners first", async () => {
      const { device, first } = await signedInAsA();
      const signingOut = signOut({
        session: first.session,
        endServerSession: () => new Promise(() => {}), // no answer before the kill
      });
      void signingOut;
      await settle();
      expect(device.cleaned).toBe(false); // recorded before anything else happened
      first.kill();

      const next = launch(device);
      await next.session.restore();
      expect(next.runs).toEqual(["restoring"]);
      expect(device.files.size).toBe(0);
      expect(keychainHolds(device)).toBe(false);
      expect(next.session.getSnapshot().status).toBe("signedOut");
      expect(next.session.wipeIncomplete()).toBe(false);
      await next.session.adopt(tokens(5, { userId: "user-b" }));
      expect(next.session.getSnapshot().userId).toBe("user-b");
    });

    it("while a cleaner runs: the next launch runs it again", async () => {
      const { device, first } = await signedInAsA();
      first.hangCleaners(new Promise(() => {})); // killed before it returns
      void first.session.wipe();
      await settle();
      expect(first.runs).toEqual(["restoring", "signedOut"]); // the launch's run, then the wipe's
      expect(device.cleaned).toBe(false);
      expect(device.files.size).toBe(1);
      first.kill();

      const next = launch(device);
      await next.session.restore();
      expect(next.runs).toEqual(["restoring"]);
      expect(device.files.size).toBe(0);
      expect(device.cleaned).toBe(true);
    });

    it("after the cleaners, before the marker came back: the next launch runs them once more, harmlessly", async () => {
      const { device, first } = await signedInAsA();
      device.failing.cleanedWrite = true; // as good as killed before the write
      await first.session.wipe(); // every cleaner ran: no error for the person
      expect(device.files.size).toBe(0);
      expect(device.cleaned).toBe(false);
      first.kill();
      device.failing.cleanedWrite = false;

      const next = launch(device);
      await next.session.restore();
      expect(next.runs).toEqual(["restoring"]);
      expect(device.cleaned).toBe(true);
      expect(next.session.wipeIncomplete()).toBe(false);
    });

    it("once the wipe finished: the next launch runs nothing", async () => {
      const { device, first } = await signedInAsA();
      await first.session.wipe();
      expect(device.cleaned).toBe(true);
      first.kill();

      const next = launch(device);
      await next.session.restore();
      expect(next.runs).toEqual([]);
      expect(next.session.wipeIncomplete()).toBe(false);
    });
  });

  describe("a cleaner that keeps failing", () => {
    it("keeps the next person out after any number of restarts, says so each time, and lets them in once it works", async () => {
      const { device, first } = await signedInAsA();
      device.failing.files = true;
      await expect(first.session.wipe()).rejects.toBeInstanceOf(WipeIncompleteError);
      first.kill();

      for (let restart = 0; restart < 2; restart += 1) {
        const next = launch(device);
        await next.session.restore();
        expect(next.runs).toEqual(["restoring"]); // tried again, before anything else
        expect(next.session.getSnapshot().status).toBe("signedOut");
        expect(next.session.wipeIncomplete()).toBe(true);
        const refused = await next.session
          .adopt(tokens(5, { userId: "user-b" }))
          .catch((error: unknown) => error);
        expect(refused).toBeInstanceOf(WipeIncompleteError);
        expect((refused as WipeIncompleteError).restartIsSafe).toBe(true); // a restart runs them again
        expect(keychainHolds(device)).toBe(false);
        expect(device.files.has("photo of A's label")).toBe(true);
        next.kill();
      }

      device.failing.files = false;
      const fixed = launch(device);
      await fixed.session.restore();
      expect(fixed.session.wipeIncomplete()).toBe(false);
      await fixed.session.adopt(tokens(5, { userId: "user-b" }));
      expect(device.files.size).toBe(0);
      expect(fixed.session.getSnapshot().userId).toBe("user-b");
    });

    it("also when the session ended by itself (a refused renewal), with no sign-out to report it", async () => {
      const device = phone();
      const first = launch(device, { refresh: () => Promise.reject(new RenewalError("refused")) });
      await first.session.restore();
      await first.session.adopt(tokens(1, { expiresAt: NOW + 10 }));
      device.files.add("photo of A's label");
      device.failing.files = true;
      await expect(first.session.accessToken()).rejects.toBeInstanceOf(SessionEndedError);
      await settle();
      expect(first.session.wipeIncomplete()).toBe(true);
      first.kill();

      const next = launch(device);
      await next.session.restore();
      expect(next.session.wipeIncomplete()).toBe(true);
      await expect(next.session.adopt(tokens(5, { userId: "user-b" }))).rejects.toBeInstanceOf(
        WipeIncompleteError,
      );
    });

    it("when its debt could not be recorded gives no restart advice, and Try again records it", async () => {
      const { device, first } = await signedInAsA();
      device.failing.cleanedRemove = true; // the marker stays: a restart would think all is clean
      device.failing.files = true;
      const failed = await first.session.wipe().catch((error: unknown) => error);
      expect(failed).toBeInstanceOf(WipeIncompleteError);
      expect((failed as WipeIncompleteError).restartIsSafe).toBe(false);
      expect(device.cleaned).toBe(true);

      device.failing.cleanedRemove = false;
      const again = await first.session.finishWipe().catch((error: unknown) => error);
      expect(again).toBeInstanceOf(WipeIncompleteError); // the cleaner still fails...
      expect((again as WipeIncompleteError).restartIsSafe).toBe(true); // ...but now a restart remembers it
      expect(device.cleaned).toBe(false);
      first.kill();

      const next = launch(device);
      await next.session.restore();
      expect(next.runs).toEqual(["restoring"]);
      expect(next.session.wipeIncomplete()).toBe(true);
    });

    it("a marker that cannot be taken away is harmless when every cleaner works", async () => {
      const { device, first } = await signedInAsA();
      device.failing.cleanedRemove = true;
      await first.session.wipe();
      expect(first.session.wipeIncomplete()).toBe(false);
      expect(device.files.size).toBe(0);
      first.kill();

      const next = launch(device);
      await next.session.restore();
      expect(next.runs).toEqual([]); // the marker is right: every cleaner ran
    });
  });

  describe("a cleaner that hangs at launch", () => {
    it("holds the launch up for `wipeWaitMs` at most, keeps sign-ins out while it runs, and lets them in after", async () => {
      vi.useFakeTimers();
      try {
        const { device, first } = await signedInAsA();
        await expect(
          (async () => {
            device.failing.files = true;
            await first.session.wipe();
          })(),
        ).rejects.toBeInstanceOf(WipeIncompleteError);
        first.kill();
        device.failing.files = false;

        const slow = deferred<void>();
        const next = launch(device, { hang: slow.promise, wipeWaitMs: 1_000 });
        const restoring = next.session.restore();
        await vi.advanceTimersByTimeAsync(1_000);
        await restoring;
        expect(next.session.getSnapshot().status).toBe("signedOut");
        expect(next.session.wipeIncomplete()).toBe(true);

        const signingIn = next.session
          .adopt(tokens(5, { userId: "user-b" }))
          .catch((error: unknown) => error);
        await vi.advanceTimersByTimeAsync(1_000);
        expect(await signingIn).toBeInstanceOf(WipeStillRunningError);
        expect(keychainHolds(device)).toBe(false);

        slow.resolve(); // the cleaner finishes late
        await vi.advanceTimersByTimeAsync(0);
        expect(next.session.wipeIncomplete()).toBe(false);
        expect(device.cleaned).toBe(true);
        await next.session.adopt(tokens(5, { userId: "user-b" }));
        expect(next.session.getSnapshot().userId).toBe("user-b");
        expect(next.runs).toEqual(["restoring"]); // once: never over B's session
      } finally {
        vi.useRealTimers();
      }
    });
  });
});
