import type { Cleaner } from "../auth/session";
import type { LocalPhoto } from "../api/scan";
import type { PhotoFiles } from "./flow";

/**
 * EVERY PHOTO FILE THIS APP WRITES: the camera's original (deleted at once), the upload copy and the small copy.
 * Each one is registered the moment it exists (device/camera.ts), deleted when its scan ends, and whatever is left
 * is deleted on every wipe, together with the folders the two Expo modules write into (contract §3.5: "any file
 * written for the household").
 *
 * The folders are a second line, not the first: expo-image-picker 58 writes into `<caches>/ImagePicker` only when
 * the cache path does not end with a slash, and straight into `<caches>` when it does (MediaHandler.swift,
 * `generateUrl`). The registry knows every file either way, but only in memory: after the app was killed between a
 * photo and its deletion, the sweep is the only line, so it also deletes photos lying loose in the cache directory
 * (device/photo-file-system.ts). A launch whose last wipe did not finish runs it again (auth/cleanup-record.ts).
 *
 * The one file "Download my data" makes (features/account/export.ts) is registered here too, and its folder is
 * swept with the others, on a wipe and at every start. So is the app's copy of a backup of the old Wijnkelder app while
 * it is read (features/import/backup.ts).
 *
 * AND AT EVERY START (`sweep`, called by runtime.ts once everything is wired, before the first screen): the photo
 * files a killed app left behind are deleted. The list is taken at once, before anything of this launch can take a
 * photo, so a file of this launch is never on it; each file is deleted on its own turn, so the start is never slowed
 * or held up; a file that cannot be deleted is left without a word and is on the next start's list again.
 *
 * A NEW USER OF THE REGISTRY whose photo files must outlive a restart (a batch kept on the device to go on with)
 * says so with `keep`, before the sweep starts (when it is wired in runtime.ts): the sweep asks every keeper right
 * before it deletes a file and leaves every file a keeper names. Files of this launch need nothing: `add` them as
 * now (the sweep never deletes a registered file either).
 */

/** What the registry needs from the device (device/photo-file-system.ts). All may throw. */
export interface PhotoFileSystem {
  /** A file's bytes, for the upload. */
  readFile(uri: string): Promise<Uint8Array>;
  /** Deletes a file if it is there. */
  deleteFile(uri: string): void | Promise<void>;
  /** Deletes the folders the camera modules write into, with everything in them, if they are there. */
  deleteModuleFolders(): void | Promise<void>;
  /**
   * Every photo file the camera modules may have left in this app's cache: in their folders and loose in the cache
   * directory. At once (no wait), so that the list is taken before anything else can write a photo.
   */
  listPhotoFiles(): readonly string[];
}

export interface PhotoFileRegistry extends PhotoFiles {
  add(uri: string): void;
  /** Deletes these files. Never throws: a file that stays is deleted again on the next wipe. */
  forget(photo: LocalPhoto | readonly string[]): Promise<void>;
  /** The files still on the device, as far as the registry knows. */
  pending(): readonly string[];
  /**
   * Files that must outlive a restart, named by `wanted` whenever the sweep asks (it may change). Call it before the
   * sweep starts. Returns the undoing.
   */
  keep(wanted: () => Iterable<string>): () => void;
  /**
   * Deletes the photo files an earlier launch left behind: not a registered one, not one a keeper names. Never throws
   * and never holds up the start: what stays is deleted at the next start.
   */
  sweep(): Promise<void>;
  /** Deletes every file and the module folders; throws when something could not be deleted. */
  wipe: Cleaner;
  /**
   * How many wipes have started. The camera notes it before it writes and compares after: a photo whose files were
   * made while a wipe ran belongs to nobody and is deleted at once, whatever the wipe already saw.
   */
  wipes(): number;
}

const urisOf = (photo: LocalPhoto | readonly string[]): readonly string[] =>
  Array.isArray(photo)
    ? photo
    : [(photo as LocalPhoto).uri, (photo as LocalPhoto).thumbUri].filter(
        (u): u is string => typeof u === "string",
      );

/** Lets the app go on between two deletions of the sweep. */
const nextTurn = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

export function createPhotoFileRegistry(fs: PhotoFileSystem): PhotoFileRegistry {
  const files = new Set<string>();
  const keepers = new Set<() => Iterable<string>>();
  let wipes = 0;

  const wanted = (uri: string): boolean => {
    for (const keeper of keepers) {
      try {
        for (const kept of keeper()) if (kept === uri) return true;
      } catch {
        return true; // a keeper that cannot say: nothing is deleted on a guess
      }
    }
    return false;
  };

  const remove = async (uri: string): Promise<unknown> => {
    try {
      await fs.deleteFile(uri);
      files.delete(uri);
      return null;
    } catch (error) {
      return error;
    }
  };

  return {
    add: (uri) => {
      files.add(uri);
    },
    async forget(photo) {
      for (const uri of urisOf(photo)) await remove(uri);
    },
    read: (uri) => fs.readFile(uri),
    pending: () => [...files],
    keep(source) {
      keepers.add(source);
      return () => void keepers.delete(source);
    },
    sweep() {
      let listed: readonly string[];
      try {
        listed = fs.listPhotoFiles();
      } catch {
        return Promise.resolve(); // silent: the next start lists again
      }
      return (async () => {
        for (const uri of listed) {
          await nextTurn();
          if (files.has(uri) || wanted(uri)) continue;
          try {
            await fs.deleteFile(uri);
          } catch {
            // silent: it is on the next start's list again
          }
        }
      })();
    },
    wipes: () => wipes,
    async wipe() {
      wipes += 1;
      const failures: unknown[] = [];
      for (const uri of [...files]) {
        const error = await remove(uri);
        if (error) failures.push(error);
      }
      try {
        await fs.deleteModuleFolders();
      } catch (error) {
        failures.push(error);
      }
      if (failures.length > 0) throw new Error(`${failures.length} photo file(s) were not deleted`);
    },
  };
}
