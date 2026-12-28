import { Directory, File, Paths } from "expo-file-system";
import type { BatchFiles } from "../scan/batch-keep";

/**
 * The kept batch's files (docs/mobile/KEPT-BATCH.md), in the app's own Documents: a photo that was not read yet is
 * nowhere else, and iOS empties `Library/Caches` when the phone is full, which is when a large batch is at risk.
 *
 * Documents goes into iCloud and computer back-ups, and expo-file-system cannot leave a file out of them. What such a
 * back-up holds is sealed with a key that never leaves this phone's Keychain (scan/batch-keep.ts): it cannot be read
 * there, nor on a phone it is put back on.
 *
 * Each is written next to the old one and then moved over it, so that a kill halfway leaves the old one whole.
 */
const FOLDER = "BulkScan";

export function batchFiles(environment: string): BatchFiles {
  const folder = () => new Directory(Paths.document, FOLDER);
  const prefix = `${environment}.`;
  const fileOf = (name: string) => new File(folder(), `${prefix}${name}`);
  /** Not a name `list` gives: what a kill left of it is written over by the next write. */
  const half = () => new File(folder(), `half.${environment}`);
  return {
    async list() {
      const dir = folder();
      if (!dir.exists) return [];
      return dir
        .list()
        .filter((entry) => entry.name.startsWith(prefix))
        .map((entry) => entry.name.slice(prefix.length));
    },
    async read(name) {
      const file = fileOf(name);
      return file.exists ? await file.bytes() : null;
    },
    async write(name, bytes) {
      const dir = folder();
      if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
      const next = half();
      if (next.exists) next.delete();
      next.create();
      next.write(bytes);
      await next.move(fileOf(name), { overwrite: true });
    },
    async delete(name) {
      const file = fileOf(name);
      if (file.exists) file.delete();
    },
    async clear() {
      // the whole folder: also what a kill halfway left
      const dir = folder();
      if (dir.exists) dir.delete();
    },
  };
}
