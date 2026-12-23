import { describe, expect, it } from "vitest";
import { deferred } from "../test/fakes";
import { createCleanupRecord, type CleanedMarker } from "./cleanup-record";

interface Sandbox extends CleanedMarker {
  present: boolean;
  failing: { exists: boolean; write: boolean; remove: boolean };
  slowWrite: Promise<void> | null;
}

function sandbox(present: boolean): Sandbox {
  const marker: Sandbox = {
    present,
    failing: { exists: false, write: false, remove: false },
    /** When set, a write waits for it before the file appears: something can come in between. */
    slowWrite: null,
    async exists() {
      if (marker.failing.exists) throw new Error("unreadable");
      return marker.present;
    },
    async write() {
      if (marker.failing.write) throw new Error("not written");
      if (marker.slowWrite) await marker.slowWrite;
      marker.present = true;
    },
    async remove() {
      if (marker.failing.remove) throw new Error("not deleted");
      marker.present = false;
    },
  };
  return marker;
}

describe("the cleanup record", () => {
  it("owes before anything is cleared: the marker is gone synchronously", () => {
    const marker = sandbox(true);
    createCleanupRecord(marker).owe();
    expect(marker.present).toBe(false);
  });

  it("writes the marker back when every cleaner has run", async () => {
    const marker = sandbox(true);
    const record = createCleanupRecord(marker);
    const debt = record.owe();
    await record.settle(debt);
    expect(marker.present).toBe(true);
    expect(record.unrecorded()).toBe(false);
  });

  it("does not write it back for a debt that a newer one replaced", async () => {
    const marker = sandbox(true);
    const record = createCleanupRecord(marker);
    const first = record.owe();
    record.owe();
    await record.settle(first);
    expect(marker.present).toBe(false);
  });

  it("takes it away again when a new debt came while it was being written", async () => {
    const marker = sandbox(true);
    const record = createCleanupRecord(marker);
    const debt = record.owe();
    const gate = deferred<void>();
    marker.slowWrite = gate.promise;
    const settling = record.settle(debt);
    record.owe(); // a new wipe, while the file is being written
    gate.resolve();
    await settling;
    expect(marker.present).toBe(false);
  });

  it("is owed at launch when the marker is missing or unreadable, not when it is there", async () => {
    expect(await createCleanupRecord(sandbox(true)).owedAtLaunch()).toBe(false);
    expect(await createCleanupRecord(sandbox(false)).owedAtLaunch()).toBe(true);
    const unreadable = sandbox(true);
    unreadable.failing.exists = true;
    expect(await createCleanupRecord(unreadable).owedAtLaunch()).toBe(true);
  });

  it("says when a debt is not on disk (the marker could not be taken away)", async () => {
    const marker = sandbox(true);
    marker.failing.remove = true;
    const record = createCleanupRecord(marker);
    record.owe();
    await Promise.resolve();
    expect(record.unrecorded()).toBe(true);
    marker.failing.remove = false;
    record.owe();
    await Promise.resolve();
    expect(record.unrecorded()).toBe(false);
  });

  it("never throws when the marker cannot be written back: the next launch runs the cleaners again", async () => {
    const marker = sandbox(true);
    const record = createCleanupRecord(marker);
    const debt = record.owe();
    marker.failing.write = true;
    await expect(record.settle(debt)).resolves.toBeUndefined();
    expect(marker.present).toBe(false);
  });

  it("without a marker owes nothing at launch and keeps nothing on disk, as before", async () => {
    const record = createCleanupRecord();
    expect(await record.owedAtLaunch()).toBe(false);
    await record.settle(record.owe());
    expect(record.unrecorded()).toBe(false);
  });
});
