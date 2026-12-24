import { describe, expect, it } from "vitest";
import { fakeStorage } from "../../test/fakes";
import { createImportMarks, importMarksKey, type ImportMark } from "./marks";

const key = importMarksKey("local");
const A = { userId: "user-a", householdId: "house-1" };
const mark = (over: Partial<ImportMark> = {}): ImportMark => ({
  ...A,
  file: "file-1",
  at: 1_000,
  busyFor: 1_000,
  state: "sent",
  ...over,
});

describe("which backups this phone sent", () => {
  it("are kept across a restart, per person and household, newest first", async () => {
    const storage = fakeStorage();
    const first = createImportMarks({ storage, key });
    await first.put(mark());
    await first.put(mark({ file: "file-2", at: 2_000, state: "done" }));
    await first.put(mark({ householdId: "house-2" }));
    await first.put(mark({ userId: "user-b" }));

    const second = createImportMarks({ storage, key });
    expect((await second.of(A)).map((m) => m.file)).toEqual(["file-2", "file-1"]);
    expect(await second.of({ userId: "user-b", householdId: "house-2" })).toEqual([]);
  });

  it("one per file: an answer takes the place of the sending, and a certain no takes it away", async () => {
    const storage = fakeStorage();
    const marks = createImportMarks({ storage, key });
    await marks.put(mark());
    await marks.put(mark({ at: 1_500, state: "done" }));
    expect(await marks.of(A)).toEqual([mark({ at: 1_500, state: "done" })]);
    await marks.remove(A, "file-1");
    expect(await marks.of(A)).toEqual([]);
    expect(storage.items.has(key)).toBe(false);
  });

  it("keeps the ten newest", async () => {
    const marks = createImportMarks({ storage: fakeStorage(), key });
    for (let i = 0; i < 12; i += 1) await marks.put(mark({ file: `file-${i}`, at: i }));
    const files = (await marks.of(A)).map((m) => m.file);
    expect(files).toHaveLength(10);
    expect(files).not.toContain("file-1");
  });

  it("a clock set back does not push out the one just sent", async () => {
    const marks = createImportMarks({ storage: fakeStorage(), key });
    for (let i = 0; i < 10; i += 1) await marks.put(mark({ file: `file-${i}`, at: 5_000 + i }));
    await marks.put(mark({ file: "now", at: 1 }));
    expect((await marks.of(A)).map((m) => m.file)).toContain("now");
  });

  it("a wipe clears what was being written before it, in the Keychain too", async () => {
    const storage = fakeStorage();
    const marks = createImportMarks({ storage, key });
    void marks.put(mark());
    await marks.clear();
    expect(storage.items.size).toBe(0);
    expect(await marks.of(A)).toEqual([]);
  });

  it("a wipe that could not delete the item says so", async () => {
    const storage = fakeStorage();
    const marks = createImportMarks({ storage, key });
    await marks.put(mark());
    storage.failing.delete = true;
    await expect(marks.clear()).rejects.toThrow();
  });

  it("a Keychain that cannot be read or written stops nothing", async () => {
    const storage = fakeStorage({ [key]: "not json" });
    expect(await createImportMarks({ storage, key }).of(A)).toEqual([]);
    const failing = fakeStorage();
    failing.failing.get = true;
    failing.failing.set = true;
    const marks = createImportMarks({ storage: failing, key });
    expect(await marks.of(A)).toEqual([]);
    await marks.put(mark());
    expect(await marks.of(A)).toEqual([mark()]); // known for this launch
  });

  it("an app closed while it read a backup says so once, in the next launch only", async () => {
    const storage = fakeStorage();
    const first = createImportMarks({ storage, key });
    await first.put(mark());
    await first.startReading(A);
    expect(await first.interrupted(A)).toBe(false); // it is being read right now
    expect((await first.of(A)).map((m) => m.file)).toEqual(["file-1"]);

    const next = createImportMarks({ storage, key });
    expect(await next.interrupted({ ...A, householdId: "house-2" })).toBe(false);
    expect(await next.interrupted(A)).toBe(true);
    expect(await next.interrupted(A)).toBe(false);
    expect(await next.of(A)).toEqual([mark()]);
  });

  it("a backup that was read leaves nothing of that", async () => {
    const storage = fakeStorage();
    const marks = createImportMarks({ storage, key });
    await marks.startReading(A);
    await marks.doneReading(A);
    expect(storage.items.has(key)).toBe(false);
    expect(await createImportMarks({ storage, key }).interrupted(A)).toBe(false);
  });

  it("holds nothing of the file but its fingerprint", async () => {
    const storage = fakeStorage();
    await createImportMarks({ storage, key }).put(mark());
    expect(Object.keys(JSON.parse(storage.items.get(key)!)[0]).sort()).toEqual([
      "at",
      "busyFor",
      "file",
      "householdId",
      "state",
      "userId",
    ]);
  });
});

describe("how long the server may still be busy with one", () => {
  /** A launch at this time on the phone's clock; each launch counts its own running time from somewhere else. */
  const launchAt = (storage: ReturnType<typeof fakeStorage>, at: number, running = 7) => {
    const clock = { now: at, running };
    const clocks = { now: () => clock.now, running: () => clock.running };
    return { clock, marks: createImportMarks({ storage, key }, clocks) };
  };
  const SENT = 1_000_000;

  it("runs on in the next launch, and only for the one that was sent", async () => {
    const storage = fakeStorage();
    const first = launchAt(storage, SENT);
    await first.marks.put(mark({ at: SENT, busyFor: 100 }));
    expect(await first.marks.busy(A)).toBe(true);
    expect(await first.marks.busy({ ...A, householdId: "house-2" })).toBe(false);

    const next = launchAt(storage, SENT + 60, 5_000);
    expect(await next.marks.busy(A)).toBe(true);
    next.clock.running += 39;
    expect(await next.marks.busy(A)).toBe(true);
    next.clock.running += 1;
    expect(await next.marks.busy(A)).toBe(false);
    expect(await launchAt(storage, SENT + 100).marks.busy(A)).toBe(false);

    await first.marks.put(mark({ at: SENT, busyFor: 100, state: "done" }));
    expect(await first.marks.busy(A)).toBe(false);
  });

  it.each([
    ["forward", 86_400_000],
    ["back", -86_400_000],
  ])("the phone's clock set %s while the app is open changes nothing", async (_, jump) => {
    const { clock, marks } = launchAt(fakeStorage(), SENT);
    await marks.put(mark({ at: SENT, busyFor: 100 }));
    clock.now += jump;
    expect(await marks.busy(A)).toBe(true);
    clock.running += 99;
    expect(await marks.busy(A)).toBe(true);
    clock.running += 1;
    expect(await marks.busy(A)).toBe(false);
  });

  it("a clock that stands before the mark in the next launch says nothing: the whole time again, not for ever", async () => {
    const storage = fakeStorage();
    await launchAt(storage, SENT).marks.put(mark({ at: SENT, busyFor: 100 }));
    const next = launchAt(storage, SENT - 86_400_000);
    expect(await next.marks.busy(A)).toBe(true);
    next.clock.running += 99;
    expect(await next.marks.busy(A)).toBe(true);
    next.clock.running += 1;
    expect(await next.marks.busy(A)).toBe(false);
    expect(await next.marks.of(A)).toHaveLength(1); // still a reason to ask
  });

  it("a clock set far ahead before the next launch ends the wait, never the question", async () => {
    const storage = fakeStorage();
    await launchAt(storage, SENT).marks.put(mark({ at: SENT, busyFor: 100 }));
    const next = launchAt(storage, SENT + 86_400_000);
    expect(await next.marks.busy(A)).toBe(false);
    expect(await next.marks.of(A)).toMatchObject([{ state: "sent" }]);
  });
});
