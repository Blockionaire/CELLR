import { Directory, File, Paths } from "expo-file-system";
import type { PhotoFileSystem } from "../scan/photo-files";

/**
 * Deleting photo files, for scan/photo-files.ts. Every path is inside this app's own cache directory: the two
 * folders are the ones expo-image-picker and expo-image-manipulator write into there.
 *
 * And a third place: expo-image-picker writes its original straight into the cache directory itself when the cache
 * path ends with a slash (photo-files.ts). The registry knows such a file only in memory, so after the app was
 * killed between the photo and its deletion, nothing knows it any more. A photo lying loose in the cache directory
 * can only be one of those (this app writes nothing else there, and expo-image keeps its disk cache in a folder of
 * its own), so the folder sweep deletes those too.
 */
const MODULE_FOLDERS = ["ImagePicker", "ImageManipulator"] as const;

/** Where "Download my data" writes its one file (device/export-file.ts): swept with the photo folders. */
export const EXPORT_FOLDER = "DataExport";

/** A photo file's name, as the picker and the manipulator write them (JPEG, PNG, HEIC). */
export const isLoosePhoto = (name: string): boolean => /\.(jpe?g|png|heic|heif)$/i.test(name);

export const photoFileSystem: PhotoFileSystem = {
  readFile: (uri) => new File(uri).bytes(),
  deleteFile(uri) {
    const file = new File(uri);
    if (file.exists) file.delete();
  },
  deleteModuleFolders() {
    for (const name of [...MODULE_FOLDERS, EXPORT_FOLDER]) {
      const folder = new Directory(Paths.cache, name);
      if (folder.exists) folder.delete();
    }
    const cache = new Directory(Paths.cache);
    if (!cache.exists) return;
    for (const entry of cache.list())
      if (entry instanceof File && isLoosePhoto(entry.name)) entry.delete();
  },
};
