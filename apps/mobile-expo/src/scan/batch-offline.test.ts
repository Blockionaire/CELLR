import { describe, expect, it, vi } from "vitest";
import { createApiClient, type Fetch } from "../api/client";
import { createConnection } from "../offline/connection";
import { jsonResponse } from "../test/fakes";
import { createBatchFlow, createBatchStore } from "./batch";
import type { ConsentAnswer } from "./consent-gate";

/**
 * A CELLAR WITHOUT A SIGNAL: the batch over the app's real API client and its real store of what the iPhone says about its
 * connection, wired as runtime.ts does. While that says no, the client itself refuses to send anything but reads.
 */
const flush = async () => {
  for (let i = 0; i < 15; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
};

const reading = () => ({
  image: { id: "image", blurColor: null, width: 1200, height: 1600 },
  outcome: "unread",
  facts: null,
  matches: [],
  reason: "not_a_label",
  labelCorners: null,
});

function phone() {
  const connection = createConnection();
  /** Whether there is a signal, whatever the iPhone says of it. */
  const at = { signal: true };
  const sent: string[] = [];
  const fetch = vi.fn<Fetch>(async (url) => {
    const path = new URL(String(url)).pathname.replace("/api/v1", "");
    if (!at.signal) throw new TypeError("Network request failed");
    sent.push(path);
    if (path === "/scan-sessions")
      return jsonResponse(200, { session: { id: "session-1", limit: 20, expiresAt: "x" } });
    if (path === "/scans") return jsonResponse(200, reading());
    if (path.endsWith("/items"))
      return jsonResponse(200, { status: "open", pending: 0, items: [] });
    return jsonResponse(200, {});
  });
  const api = createApiClient({
    baseUrl: "http://192.168.1.20:3000",
    session: { accessToken: async () => "access", renew: async () => "access", epoch: () => 0 },
    fetch,
    mayWrite: () => !connection.readOnly(),
    onAnswer: connection.answered,
  });
  let asksConsent = false;
  let photos = 0;
  const store = createBatchStore();
  const flow = createBatchFlow({
    api,
    store,
    camera: {
      take: async () => {
        const uri = `file:///${(photos += 1)}.jpg`;
        return { uri, thumbUri: `${uri}s`, width: 1200, height: 1600 };
      },
    } as never,
    files: {
      add: () => undefined,
      read: async () => new Uint8Array(3),
      forget: async () => undefined,
    } as never,
    newKey: () => `key-${photos}`,
    currentUser: () => "user-a",
    currentHousehold: () => "house-a",
    consent: {
      beforeSendingPhoto: async (): Promise<ConsentAnswer> => {
        if (asksConsent) await api.get("/me");
        return "granted";
      },
    },
    offline: connection.readOnly,
  });
  let mayWrite = true;
  connection.subscribe(() => {
    const before = mayWrite;
    mayWrite = !connection.readOnly();
    if (mayWrite && !before) flow.online();
  });
  flow.begin("user-a");
  return {
    at,
    flow,
    store,
    sent,
    askConsent: () => (asksConsent = true),
    shoot: async (n: number) => {
      for (let i = 0; i < n; i += 1) await flow.add("camera");
      await flush();
    },
    /** The iPhone says so, and it is so. */
    lose: () => {
      at.signal = false;
      connection.setPhoneOffline(true);
    },
    find: async () => {
      at.signal = true;
      connection.setPhoneOffline(false);
      await flush();
    },
    reads: () => store.get()!.items.map((i) => [i.read, i.sentIn]),
    scans: () => sent.filter((path) => path === "/scans").length,
  };
}

const READ = ["read", "session-1"];
const WAITS = ["waiting", null];

describe("a batch in a cellar without a signal", () => {
  it("keeps every photo waiting, and reads them by itself when there is a connection", async () => {
    const p = phone();
    await p.shoot(1);
    p.lose();
    await p.shoot(4);
    expect(p.store.get()!.stop).toEqual({ reason: "unreached" });
    expect(p.reads()).toEqual([READ, WAITS, WAITS, WAITS, WAITS]);
    // a tap changes nothing, and spoils nothing
    p.flow.resume();
    await flush();
    expect(p.reads()).toEqual([READ, WAITS, WAITS, WAITS, WAITS]);
    expect(p.scans()).toBe(1);

    await p.find();
    expect(p.store.get()!.stop).toBeNull();
    expect(p.reads()).toEqual([READ, READ, READ, READ, READ]);
    expect(p.scans()).toBe(5);
  });

  it("so too from the first photo on, and when it is the consent that cannot be asked", async () => {
    for (const consent of [false, true]) {
      const p = phone();
      if (consent) p.askConsent();
      p.lose();
      await p.shoot(3);
      expect(p.store.get()!.stop).toEqual({ reason: "unreached" });
      expect(p.reads()).toEqual([WAITS, WAITS, WAITS]);
      await p.find();
      expect(p.reads()).toEqual([READ, READ, READ]);
      expect(p.scans()).toBe(3);
    }
  });

  it("a consent that cannot be asked before the iPhone knows there is no signal costs no photo either", async () => {
    const p = phone();
    p.askConsent();
    p.at.signal = false;
    await p.shoot(2);
    expect(p.reads()).toEqual([WAITS, WAITS]);
    p.lose();
    await p.find();
    expect(p.reads()).toEqual([READ, READ]);
  });

  it("leaves alone what was filled in by hand meanwhile, and reads the others", async () => {
    const p = phone();
    p.lose();
    await p.shoot(3);
    p.flow.byHand("key-2");
    await p.find();
    expect(p.reads()).toEqual([READ, ["read", null], READ]);
    expect(p.scans()).toBe(2);
    expect(p.store.get()!.items[1]!.editingNew).toBe(true);
  });

  it("goes on only once the app is in front as well", async () => {
    const p = phone();
    p.lose();
    await p.shoot(2);
    p.flow.away();
    await p.find();
    expect(p.scans()).toBe(0);
    p.flow.back();
    await flush();
    expect(p.reads()).toEqual([READ, READ]);
  });

  it("waits for the bottles being added first", async () => {
    const p = phone();
    p.lose();
    await p.shoot(2);
    const { id } = p.store.get()!;
    p.store.update(id, (b) => ({ ...b, saving: true }));
    await p.find();
    expect(p.scans()).toBe(0);
    p.store.update(id, (b) => ({ ...b, saving: false }));
    await p.flow.save(); // the end of an add asks again
    await flush();
    expect(p.reads()).toEqual([READ, READ]);
  });
});
