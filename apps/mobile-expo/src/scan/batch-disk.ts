import type { BatchFiles } from "./batch-keep";

/**
 * THE KEPT BATCH'S FILES, EACH WHOLE OR NOT THERE, over a disk that promises less (device/batch-files.ts). On iOS
 * expo-file-system moves a file over another by deleting that one first (ios/FileSystemPath.swift), so a kill in between
 * would leave neither under its name. So here no step ever replaces a file:
 *
 * 1. the new one is written as `<name>.half`: whatever a kill leaves of it is never looked at, and goes;
 * 2. whole, it becomes `<name>.next`;
 * 3. the old one is deleted, and the new one gets its name.
 *
 * A `.next` is therefore always whole. When its name is free, the kill came during step 3 and the move is finished; when
 * the old one is still there, that one stands: nobody was told that the new one was written.
 */
export interface Disk {
  list(): Promise<string[]>;
  has(name: string): Promise<boolean>;
  read(name: string): Promise<Uint8Array | null>;
  /** A kill or a full disk can leave a part of it. */
  write(name: string, bytes: Uint8Array): Promise<void>;
  /** One step. Never onto a name that is taken. */
  move(from: string, to: string): Promise<void>;
  /** Fine when it is not there. */
  delete(name: string): Promise<void>;
  /** Everything, whatever wrote it. */
  clear(): Promise<void>;
}

const HALF = ".half";
const NEXT = ".next";

export function wholeFiles(disk: Disk): BatchFiles {
  /** Ends what a kill cut off. */
  const settle = async (name: string) => {
    const next = `${name}${NEXT}`;
    if (!(await disk.has(next))) return;
    if (await disk.has(name)) await disk.delete(next);
    else await disk.move(next, name);
  };
  return {
    async list() {
      const names = new Set<string>();
      for (const name of await disk.list()) {
        if (name.endsWith(HALF)) await disk.delete(name);
        else if (name.endsWith(NEXT)) {
          await settle(name.slice(0, -NEXT.length));
          names.add(name.slice(0, -NEXT.length));
        } else names.add(name);
      }
      return [...names];
    },
    async read(name) {
      await settle(name);
      return disk.read(name);
    },
    async write(name, bytes) {
      await settle(name);
      const half = `${name}${HALF}`;
      try {
        await disk.write(half, bytes);
        if (!(await disk.has(name))) return await disk.move(half, name);
        await disk.move(half, `${name}${NEXT}`);
      } catch (error) {
        // on a full disk a half file is the last thing to leave lying about
        await disk.delete(half).catch(() => undefined);
        throw error;
      }
      await disk.delete(name);
      await disk.move(`${name}${NEXT}`, name);
    },
    async delete(name) {
      // the new one first: alone, it would be put in the old one's place
      await disk.delete(`${name}${NEXT}`);
      await disk.delete(name);
    },
    clear: () => disk.clear(),
  };
}
