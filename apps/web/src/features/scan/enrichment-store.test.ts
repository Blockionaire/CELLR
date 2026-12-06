import { describe, expect, it } from "vitest";
import type { PersistedEnrichment } from "./enrichment";
import {
  clearEnrichment,
  ENRICHMENT_RETENTION_MS,
  enrichmentKey,
  openEnrichmentStore,
} from "./enrichment-store";

/** A `localStorage` in memory. */
function memory(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    get length() {
      return data.size;
    },
    key: (i: number) => [...data.keys()][i] ?? null,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  };
}

const A = "user-1:house-1";
const B = "user-1:house-2";
const V1 = "00000000-0000-4000-8000-000000000001";
const V2 = "00000000-0000-4000-8000-000000000002";
const state = (over: Partial<PersistedEnrichment> = {}): PersistedEnrichment => ({
  declined: false,
  halt: null,
  autoPaid: 1,
  entries: [
    { vintageId: V1, state: "available", reason: null },
    { vintageId: V2, state: "failed", reason: "limit" },
  ],
  ...over,
});

describe("the profile queue kept on the device", () => {
  it("gives back what was saved, for its own scope only", () => {
    const storage = memory();
    openEnrichmentStore(A, { storage }).save(state({ declined: true, halt: "limit" }));
    expect(openEnrichmentStore(A, { storage }).load()).toEqual(
      state({ declined: true, halt: "limit" }),
    );
    expect(openEnrichmentStore(B, { storage }).load()).toBeNull();
  });

  it("holds ids, states and counters, and nothing else", () => {
    const storage = memory();
    openEnrichmentStore(A, { storage }).save({
      ...state(),
      // whatever a caller would add by mistake is written as given: the caller is the queue, which adds nothing
    });
    const raw = JSON.parse(storage.getItem(enrichmentKey(A))!) as Record<string, unknown>;
    expect(Object.keys(raw).sort()).toEqual([
      "autoPaid",
      "declined",
      "entries",
      "halt",
      "updatedAt",
      "v",
    ]);
    expect(Object.keys((raw.entries as object[])[0]!).sort()).toEqual([
      "reason",
      "state",
      "vintageId",
    ]);
  });

  it("forgets a record nobody touched for seven days, of any scope", () => {
    const storage = memory();
    let now = 1_000_000;
    openEnrichmentStore(A, { storage, now: () => now }).save(state());
    openEnrichmentStore(B, { storage, now: () => now }).save(state());
    now += ENRICHMENT_RETENTION_MS + 1;
    expect(openEnrichmentStore(A, { storage, now: () => now }).load()).toBeNull();
    // opening one scope's store tidied the other's old record away too
    expect(storage.data.size).toBe(0);
  });

  it("keeps a record that is just inside the seven days", () => {
    const storage = memory();
    let now = 1_000_000;
    openEnrichmentStore(A, { storage, now: () => now }).save(state());
    now += ENRICHMENT_RETENTION_MS - 1;
    expect(openEnrichmentStore(A, { storage, now: () => now }).load()).toEqual(state());
  });

  it("reads a damaged record as nothing, and a damaged entry as absent", () => {
    const at = Date.now();
    const broken = memory({ [enrichmentKey(A)]: "{not json" });
    expect(openEnrichmentStore(A, { storage: broken }).load()).toBeNull();
    const odd = memory();
    odd.setItem(
      enrichmentKey(A),
      JSON.stringify({
        v: 1,
        updatedAt: at,
        declined: "yes",
        halt: "offline",
        autoPaid: -3,
        entries: [
          { vintageId: V1, state: "working", reason: null },
          { vintageId: "<script>", state: "available" },
          { vintageId: V2, state: "available", reason: "limit" },
          null,
        ],
      }),
    );
    expect(openEnrichmentStore(A, { storage: odd }).load()).toEqual({
      declined: false,
      halt: null,
      autoPaid: 0,
      entries: [{ vintageId: V2, state: "available", reason: null }],
    });
  });

  it("another version of the record is not read", () => {
    const storage = memory({
      [enrichmentKey(A)]: JSON.stringify({ v: 2, updatedAt: Date.now(), entries: [] }),
    });
    expect(openEnrichmentStore(A, { storage }).load()).toBeNull();
  });

  it("works without any storage: nothing kept, nothing thrown", () => {
    const store = openEnrichmentStore(A, { storage: null });
    store.save(state());
    expect(store.load()).toBeNull();
    store.clear();
    expect(() => clearEnrichment(null)).not.toThrow();
  });

  it("never throws when the storage does", () => {
    const failing = {
      length: 1,
      key: () => {
        throw new Error("blocked");
      },
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("full");
      },
      removeItem: () => {
        throw new Error("blocked");
      },
    };
    const store = openEnrichmentStore(A, { storage: failing });
    expect(store.load()).toBeNull();
    expect(() => store.save(state())).not.toThrow();
    expect(() => store.clear()).not.toThrow();
    expect(() => clearEnrichment(failing)).not.toThrow();
  });

  it("clear removes this scope's record only", () => {
    const storage = memory({ unrelated: "kept" });
    openEnrichmentStore(A, { storage }).save(state());
    openEnrichmentStore(B, { storage }).save(state());
    openEnrichmentStore(A, { storage }).clear();
    expect([...storage.data.keys()].sort()).toEqual([enrichmentKey(B), "unrelated"].sort());
  });

  it("signing out removes every scope's record, leaves other keys, and stops stores opened before it", () => {
    const storage = memory({ unrelated: "kept" });
    const before = openEnrichmentStore(A, { storage });
    before.save(state());
    openEnrichmentStore(B, { storage }).save(state());
    clearEnrichment(storage);
    expect([...storage.data.keys()]).toEqual(["unrelated"]);
    // a call that was still on its way when the person signed out must not put the record back
    expect(before.stale()).toBe(true);
    before.save(state());
    expect(storage.data.size).toBe(1);
    // a store opened afterwards (signed in again) works as usual
    const after = openEnrichmentStore(A, { storage });
    expect(after.stale()).toBe(false);
    after.save(state());
    expect(after.load()).toEqual(state());
  });
});
