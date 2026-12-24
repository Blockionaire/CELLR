import { parseWijnkelderBackup, slimWijnkelderBackup, type WijnkelderBackup } from "@cellr/domain";
import { MAX_IMPORT_LENGTH } from "../../api/import";
import type { PhotoFileRegistry } from "../../scan/photo-files";
import { fingerprint } from "./overlap";

/**
 * CHOOSING AND READING THE BACKUP. iOS's file picker hands the app a copy of the file; the copy is moved into a folder
 * of its own that every wipe and every start empties (device/backup-file.ts), read, and deleted at once, whatever
 * comes of it. The person's own file is never touched. The domain reads it and drops what CELLR does not use (the label
 * photos, which are most of its size): only that slim copy stays in memory, and only that is sent.
 */

/** A file the person chose, as iOS handed it over. */
export interface PickedFile {
  /** Its name, to show ("wijnkelder-backup-….json"). */
  name: string;
  /** In bytes; 0 when the phone does not say. */
  size: number;
  /** Where the app reads it: a copy of its own. */
  uri: string;
}

/** The device's side of it (device/backup-file.ts). */
export interface BackupDevice {
  /**
   * iOS's file picker. `own` is told the address of each copy before it is there, so that a wipe finds it. Null when
   * the person closed the picker.
   */
  pick(own: (uri: string) => void): Promise<PickedFile | null>;
  read(uri: string): Promise<string>;
}

/**
 * The most the file itself may weigh. The old app keeps every label photo in it as text (up to about half a megabyte
 * each), so tens of megabytes are normal; past this a phone may not have the memory to read it in one piece.
 */
export const MAX_FILE_BYTES = 150 * 1024 * 1024;

export type BackupProblem = "notJson" | "notWijnkelder" | "tooBig" | "fileTooBig" | "unreadable";

export interface ReadBackup {
  name: string;
  /** Slimmed: what is sent. */
  backup: WijnkelderBackup;
  file: string;
}

export type BackupChoice =
  | { status: "cancelled" }
  | { status: "refused"; problem: BackupProblem }
  | { status: "read"; value: ReadBackup };

export async function chooseBackup(options: {
  device: BackupDevice;
  files: Pick<PhotoFileRegistry, "add" | "forget">;
  /** Told once a file is chosen: from then on it takes a moment. */
  onReading: () => void;
}): Promise<BackupChoice> {
  const { device, files, onReading } = options;
  const copies: string[] = [];
  const own = (uri: string) => {
    copies.push(uri);
    files.add(uri);
  };
  let picked: PickedFile | null;
  let text: string;
  try {
    picked = await device.pick(own);
    if (!picked) return { status: "cancelled" };
    onReading();
    if (picked.size > MAX_FILE_BYTES) return { status: "refused", problem: "fileTooBig" };
    text = await device.read(picked.uri);
  } catch {
    return { status: "refused", problem: "unreadable" };
  } finally {
    await files.forget(copies);
  }
  const parsed = parseWijnkelderBackup(text);
  if (!parsed.ok)
    return {
      status: "refused",
      problem: parsed.error === "not-json" ? "notJson" : "notWijnkelder",
    };
  const backup = slimWijnkelderBackup(parsed.backup);
  if (JSON.stringify(backup).length > MAX_IMPORT_LENGTH)
    return { status: "refused", problem: "tooBig" };
  return { status: "read", value: { name: picked.name, backup, file: fingerprint(backup) } };
}
