import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

/**
 * One paid run at a time: two of them would each read the ledger before the other wrote to it. The file is made in one
 * step that fails when it is there. A run that was killed leaves it behind, and then a person looks before moving it.
 * Returns what gives it back: the file is renamed to `<path>.last`, so nothing is deleted.
 */
export function takeLock(path: string): () => void {
  mkdirSync(dirname(path), { recursive: true });
  try {
    writeFileSync(path, `${process.pid}\n`, { flag: "wx" });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    throw new Error(
      `Another paid run is busy, or one was stopped halfway. Only when none is running, rename ${path}.`,
    );
  }
  return () => renameSync(path, `${path}.last`);
}
