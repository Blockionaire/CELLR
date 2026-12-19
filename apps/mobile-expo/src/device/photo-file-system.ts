import { Directory, File, Paths } from "expo-file-system";
import type { PhotoFileSystem } from "../scan/photo-files";

/**
 * Deleting photo files, for scan/photo-files.ts. Every path is inside this app's own cache directory: the two
 * folders are the ones expo-image-picker and expo-image-manipulator write into there.
 */
const MODULE_FOLDERS = ["ImagePicker", "ImageManipulator"] as const;

export const photoFileSystem: PhotoFileSystem = {
  readFile: (uri) => new File(uri).bytes(),
  deleteFile(uri) {
    const file = new File(uri);
    if (file.exists) file.delete();
  },
  deleteModuleFolders() {
    for (const name of MODULE_FOLDERS) {
      const folder = new Directory(Paths.cache, name);
      if (folder.exists) folder.delete();
    }
  },
};
