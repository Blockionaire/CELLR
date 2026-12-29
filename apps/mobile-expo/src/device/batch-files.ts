import { Directory, File, Paths } from "expo-file-system";
import { wholeFiles, type Disk } from "../scan/batch-disk";
import type { BatchFiles } from "../scan/batch-keep";
import type { PhotoFileRegistry } from "../scan/photo-files";
import { BATCH_FOLDER } from "./photo-file-system";

/**
 * The kept batch's files (docs/mobile/KEPT-BATCH.md), in the app's own Documents: a photo that was not read yet is
 * nowhere else, and iOS empties `Library/Caches` when the phone is full, which is when a large batch is at risk.
 *
 * Documents goes into iCloud and computer back-ups, and expo-file-system cannot leave a file out of them. What such a
 * back-up holds is sealed with a key that never leaves this phone's Keychain (scan/batch-keep.ts): it cannot be read
 * there, nor on a phone it is put back on.
 *
 * How a file is replaced so that a kill never costs one: scan/batch-disk.ts.
 */
const FOLDER = "BulkScan";
/** One scan that is not saved yet, kept the same way (scan/kept-scan.ts). */
export const ONE_SCAN_FOLDER = "SingleScan";

export function batchFiles(environment: string, inFolder = FOLDER): BatchFiles {
  const folder = () => new Directory(Paths.document, inFolder);
  const prefix = `${environment}.`;
  const fileOf = (name: string) => new File(folder(), `${prefix}${name}`);
  const disk: Disk = {
    async list() {
      const dir = folder();
      if (!dir.exists) return [];
      return dir
        .list()
        .filter((entry) => entry.name.startsWith(prefix))
        .map((entry) => entry.name.slice(prefix.length));
    },
    has: async (name) => fileOf(name).exists,
    async read(name) {
      const file = fileOf(name);
      return file.exists ? await file.bytes() : null;
    },
    async write(name, bytes) {
      const dir = folder();
      if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
      const file = fileOf(name);
      if (file.exists) file.delete();
      file.create();
      file.write(bytes);
    },
    // without `overwrite`: that deletes first, and is two steps
    move: async (from, to) => void (await fileOf(from).move(fileOf(to))),
    async delete(name) {
      const file = fileOf(name);
      if (file.exists) file.delete();
    },
    async clear() {
      const dir = folder();
      if (dir.exists) dir.delete();
    },
  };
  return wholeFiles(disk);
}

/**
 * Puts a picture of the kept batch, or of the one kept scan, in the cache, where the screen can show it, and answers where. It is a photo file
 * like any other from then on (scan/photo-files.ts); one made while a wipe ran is nobody's, and goes at once.
 */
export const showPicture =
  (photos: Pick<PhotoFileRegistry, "add" | "forget" | "wipes">) =>
  async (name: string, picture: Uint8Array): Promise<string> => {
    const wipes = photos.wipes();
    const dir = new Directory(Paths.cache, BATCH_FOLDER);
    if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
    const file = new File(dir, `${name}.jpg`);
    photos.add(file.uri);
    if (file.exists) file.delete();
    file.create();
    file.write(picture);
    if (photos.wipes() === wipes) return file.uri;
    await photos.forget([file.uri]);
    throw new Error("Everything was wiped meanwhile.");
  };
