import { Directory, File, Paths } from "expo-file-system";
import type { PhotoFileSystem } from "../scan/photo-files";

/**
 * Deleting photo files, for scan/photo-files.ts. Every path is inside this app's own cache directory: the three
 * folders are the ones expo-image-picker, expo-image-manipulator and expo-camera write into there.
 *
 * And a third place: expo-image-picker writes its original straight into the cache directory itself when the cache
 * path ends with a slash (photo-files.ts). The registry knows such a file only in memory, so after the app was
 * killed between the photo and its deletion, nothing knows it any more. A photo lying loose in the cache directory
 * can only be one of those (this app writes nothing else there, and expo-image keeps its disk cache in a folder of
 * its own), so the folder sweep deletes those too.
 */
const MODULE_FOLDERS = ["ImagePicker", "ImageManipulator", "Camera"] as const;

/** Where "Download my data" writes its one file (device/export-file.ts): swept with the photo folders. */
export const EXPORT_FOLDER = "DataExport";

/** Where a chosen backup of the old app lies while it is read (device/backup-file.ts): swept with them too. */
export const BACKUP_FOLDER = "BackupImport";

/**
 * Where the 3D cellar's label photo lies for the moment between its download and its upload to the GPU
 * (features/places/rack3d/label-file.ts): swept with them too, after a kill in between.
 */
export const LABEL_FOLDER = "Labels3D";

/**
 * Where the small pictures of a Bulk Scan batch that is opened again lie for its list (device/batch-files.ts): the batch
 * itself keeps them sealed, so these go like any other photo file.
 */
export const BATCH_FOLDER = "BulkScanList";

const SWEPT_FOLDERS = [...MODULE_FOLDERS, EXPORT_FOLDER, BACKUP_FOLDER, LABEL_FOLDER, BATCH_FOLDER];

/** A photo file's name, as the picker and the manipulator write them (JPEG, PNG, HEIC). */
export const isLoosePhoto = (name: string): boolean => /\.(jpe?g|png|heic|heif)$/i.test(name);

/** The files in a folder, and in the folders inside it (the modules' own layout may nest). */
function filesIn(folder: Directory, into: string[]): void {
  if (!folder.exists) return;
  for (const entry of folder.list()) {
    if (entry instanceof File) into.push(entry.uri);
    else if (entry instanceof Directory) filesIn(entry, into);
  }
}

export const photoFileSystem: PhotoFileSystem = {
  listPhotoFiles() {
    const found: string[] = [];
    for (const name of SWEPT_FOLDERS) filesIn(new Directory(Paths.cache, name), found);
    const cache = new Directory(Paths.cache);
    if (cache.exists)
      for (const entry of cache.list())
        if (entry instanceof File && isLoosePhoto(entry.name)) found.push(entry.uri);
    return found;
  },
  readFile: (uri) => new File(uri).bytes(),
  deleteFile(uri) {
    const file = new File(uri);
    if (file.exists) file.delete();
  },
  deleteModuleFolders() {
    for (const name of SWEPT_FOLDERS) {
      const folder = new Directory(Paths.cache, name);
      if (folder.exists) folder.delete();
    }
    const cache = new Directory(Paths.cache);
    if (!cache.exists) return;
    for (const entry of cache.list())
      if (entry instanceof File && isLoosePhoto(entry.name)) entry.delete();
  },
};
