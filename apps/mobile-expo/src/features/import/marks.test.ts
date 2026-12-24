import { describe, expect, it } from "vitest";
import { fakeStorage } from "../../test/fakes";
import { createImportMarks, importMarksKey, type ImportMark } from "./marks";

const key = importMarksKey("local");
const A = { userId: "user-a", householdId: "house-1" };
const mark = (over: Partial<ImportMark> = {}): ImportMark => ({
  ...A,
  file: "file-1",
  at: 1_000,
  settles: 2_000,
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
      "file",
      "householdId",
      "settles",
      "state",
      "userId",
    ]);
  });
});
