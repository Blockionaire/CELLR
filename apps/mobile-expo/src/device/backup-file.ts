import { Directory, File, FileMode, Paths } from "expo-file-system";
import { pickerClosed, type BackupDevice } from "../features/import/backup";
import { BACKUP_FOLDER } from "./photo-file-system";

/**
 * iOS's own file picker (Files, iCloud Drive, On My iPhone) for the old app's backup, for features/import/backup.ts.
 * It is expo-file-system's, so no other module is needed. iOS hands over a copy in the app's temporary folder
 * (`asCopy`, FilePickingUtils.swift) and leaves the person's file alone. That copy is moved at once into a folder of its
 * own in the app's cache, which every wipe and every start empties (photo-file-system.ts): after the app was killed
 * while it was read, that is the only thing that still knows of it.
 *
 * Text files can be chosen too (JSON is a kind of text to iOS, and some apps save a .json as plain text). What is in it
 * is checked when it is read.
 */
export const backupDevice: BackupDevice = {
  async pick(own) {
    // The older of its two forms, on purpose: the one with options answers every failure as "closed" (File.ts).
    const result = await File.pickFileAsync(undefined, "text/*").catch((error: unknown) => {
      if (pickerClosed(error)) return null;
      throw error;
    });
    if (!result || Array.isArray(result)) return null;
    own(result.uri);
    const { name, size } = result; // before the move, which gives it another name
    const folder = new Directory(Paths.cache, BACKUP_FOLDER);
    if (!folder.exists) folder.create({ intermediates: true });
    const copy = new File(folder, `${Date.now()}.json`);
    own(copy.uri);
    await result.move(copy);
    return { name, size, uri: copy.uri };
  },
  open(uri) {
    const handle = new File(uri).open(FileMode.ReadOnly);
    return { read: (length) => handle.readBytes(length), close: () => handle.close() };
  },
};
