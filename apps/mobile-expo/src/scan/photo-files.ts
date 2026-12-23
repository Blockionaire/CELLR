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
 * The one file "Download my data" makes (features/account/export.ts) is registered here too, and its folder swept.
 */

/** What the registry needs from the device (device/photo-file-system.ts). All may throw. */
export interface PhotoFileSystem {
  /** A file's bytes, for the upload. */
  readFile(uri: string): Promise<Uint8Array>;
  /** Deletes a file if it is there. */
  deleteFile(uri: string): void | Promise<void>;
  /** Deletes the folders the camera modules write into, with everything in them, if they are there. */
  deleteModuleFolders(): void | Promise<void>;
}

export interface PhotoFileRegistry extends PhotoFiles {
  add(uri: string): void;
  /** Deletes these files. Never throws: a file that stays is deleted again on the next wipe. */
  forget(photo: LocalPhoto | readonly string[]): Promise<void>;
  /** The files still on the device, as far as the registry knows. */
  pending(): readonly string[];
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

export function createPhotoFileRegistry(fs: PhotoFileSystem): PhotoFileRegistry {
  const files = new Set<string>();
  let wipes = 0;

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
