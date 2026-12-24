import { describe, expect, it, vi } from "vitest";
import { createPhotoFileRegistry } from "../../scan/photo-files";
import { fakeFiles } from "../../test/fakes";
import { chooseBackup, MAX_FILE_BYTES, type BackupDevice } from "./backup";
import { oldBackup, oldBottle } from "./fixtures";

const ORIGINAL = "file:///tmp/Inbox/wijnkelder-backup.json";
const COPY = "file:///caches/BackupImport/1.json";

/** A phone where the person picks a file with this in it (null: closes the picker). */
function phone(text: string | null, options: { size?: number; unreadable?: boolean } = {}) {
  const disk = fakeFiles();
  const files = createPhotoFileRegistry(disk.fs);
  const device: BackupDevice = {
    async pick(own) {
      if (text === null) return null;
      disk.files.add(ORIGINAL);
      own(ORIGINAL);
      own(COPY);
      disk.files.delete(ORIGINAL);
      disk.files.add(COPY);
      return { name: "wijnkelder-backup.json", size: options.size ?? text.length, uri: COPY };
    },
    read: vi.fn(async (uri: string) => {
      expect(files.pending()).toContain(uri); // a wipe would find it
      if (options.unreadable) throw new Error("not downloaded");
      return text!;
    }),
  };
  const onReading = vi.fn();
  return {
    disk,
    files,
    device,
    onReading,
    choose: () => chooseBackup({ device, files, onReading }),
  };
}

describe("choosing the backup", () => {
  it("reads it, keeps only what is sent, and deletes the app's copy", async () => {
    const photo = `data:image/jpeg;base64,${"A".repeat(20_000)}`;
    const p = phone(JSON.stringify({ ...oldBackup(), flessen: [oldBottle({ foto: photo })] }));
    const choice = await p.choose();
    expect(choice).toMatchObject({ status: "read", value: { name: "wijnkelder-backup.json" } });
    expect(JSON.stringify(choice)).not.toContain("base64");
    expect(p.onReading).toHaveBeenCalledOnce();
    expect(p.disk.files.size).toBe(0);
    expect(p.files.pending()).toEqual([]);
  });

  it("a closed picker is no problem", async () => {
    const p = phone(null);
    expect(await p.choose()).toEqual({ status: "cancelled" });
    expect(p.onReading).not.toHaveBeenCalled();
  });

  it.each([
    ["not json at all", "notJson"],
    [JSON.stringify({ app: "goals" }), "notWijnkelder"],
  ])("says what is wrong with %j", async (text, problem) => {
    const p = phone(text);
    expect(await p.choose()).toEqual({ status: "refused", problem });
    expect(p.disk.files.size).toBe(0);
  });

  it("a file the phone cannot open is said, and leaves nothing behind", async () => {
    const p = phone("{}", { unreadable: true });
    expect(await p.choose()).toEqual({ status: "refused", problem: "unreadable" });
    expect(p.disk.files.size).toBe(0);
  });

  it("a file too big for the phone's memory is not read at all", async () => {
    const p = phone("{}", { size: MAX_FILE_BYTES + 1 });
    expect(await p.choose()).toEqual({ status: "refused", problem: "fileTooBig" });
    expect(p.device.read).not.toHaveBeenCalled();
    expect(p.disk.files.size).toBe(0);
  });

  it("a cellar still too big without its photos is refused before it is sent", async () => {
    const flessen = Array.from({ length: 40 }, (_, i) =>
      oldBottle({ id: `f${i}`, notitie: "x".repeat(100_000) }),
    );
    expect(await phone(JSON.stringify(oldBackup({ flessen }))).choose()).toEqual({
      status: "refused",
      problem: "tooBig",
    });
  });

  it("a big real cellar is far under the limit once slimmed", async () => {
    // 1,000 different wines, each with a note, one opened bottle and a tasting note about it
    const each = <T>(make: (i: number) => T) => Array.from({ length: 1_000 }, (_, i) => make(i));
    const snapshot = oldBottle({ foto: "x".repeat(1_000) });
    const text = JSON.stringify(
      oldBackup({
        flessen: each((i) => oldBottle({ id: `f${i}`, notitie: "Een notitie van een regel." })),
        notities: each((i) => ({
          flesId: `f${i}`,
          datum: "2025-03-01",
          score: 4,
          tekst: "Rijp fruit, zachte tannine, lange afdronk. ".repeat(4),
          momentopname: snapshot,
        })),
        historie: each((i) => ({
          type: "gedronken",
          flesId: `f${i}`,
          aantal: 1,
          datum: "2025-03-01",
          momentopname: snapshot,
        })),
      }),
    );
    const choice = await phone(text).choose();
    expect(choice.status).toBe("read");
    if (choice.status === "read")
      expect(JSON.stringify(choice.value.backup).length).toBeLessThan(1.2 * 1024 * 1024);
  });
});
