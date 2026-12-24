import {
  parseWijnkelderBackup,
  slimBackupTooBig,
  slimWijnkelderBackup,
  type WijnkelderBackup,
} from "@cellr/domain";
import type { PhotoFileRegistry } from "../../scan/photo-files";
import { fingerprint } from "./overlap";
import { readWithoutPhotos, type ByteSource, type ReadText } from "./read";

/**
 * CHOOSING AND READING THE BACKUP. iOS's file picker hands the app a copy of the file; the copy is moved into a folder
 * of its own that every wipe and every start empties (device/backup-file.ts), read, and deleted at once, whatever
 * comes of it. The person's own file is never touched. The label photos, which are most of its size, are left out while
 * it is read (read.ts); the domain then drops the rest CELLR does not use. Only that slim copy is kept and sent.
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
   * the person closed the picker; rejects when the picker, or taking over its copy, failed.
   */
  pick(own: (uri: string) => void): Promise<PickedFile | null>;
  open(uri: string): ByteSource;
}

/**
 * Whether a failure of the picker is the person closing it: expo-file-system rejects for that too, with its own code
 * (FilePickingCancelledException). Anything else is a failure, and must not look like nothing happened.
 */
export const pickerClosed = (error: unknown): boolean =>
  (error as { code?: unknown } | null)?.code === "ERR_FILE_PICKING_CANCELLED";

/**
 * The most the file itself may weigh. The old app keeps every label photo in it as text (up to about half a megabyte
 * each), so tens of megabytes are normal. It is read in pieces, so this is about time, not memory: how long the largest
 * takes on an iPhone is not measured yet.
 */
export const MAX_FILE_BYTES = 150 * 1024 * 1024;

export type BackupProblem =
  | "notJson"
  | "notWijnkelder"
  | "tooBig"
  | "fileTooBig"
  | "unreadable"
  /** iOS's file picker did not hand over a file, and the person did not close it. */
  | "pickerFailed";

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
  /** Told, and waited for, once a file is chosen and before any of it is read. */
  onReading: () => void | Promise<void>;
}): Promise<BackupChoice> {
  const { device, files, onReading } = options;
  const copies: string[] = [];
  const own = (uri: string) => {
    copies.push(uri);
    files.add(uri);
  };
  let picked: PickedFile | null = null;
  let read: ReadText;
  try {
    picked = await device.pick(own);
    if (!picked) return { status: "cancelled" };
    if (picked.size > MAX_FILE_BYTES) return { status: "refused", problem: "fileTooBig" };
    await onReading();
    read = await readWithoutPhotos(device.open(picked.uri), { maxFile: MAX_FILE_BYTES });
  } catch {
    return { status: "refused", problem: picked ? "unreadable" : "pickerFailed" };
  } finally {
    await files.forget(copies);
  }
  if (!read.ok)
    return { status: "refused", problem: read.tooBig === "file" ? "fileTooBig" : "tooBig" };
  const parsed = parseWijnkelderBackup(read.text);
  if (!parsed.ok)
    return {
      status: "refused",
      problem: parsed.error === "not-json" ? "notJson" : "notWijnkelder",
    };
  const backup = slimWijnkelderBackup(parsed.backup);
  if (slimBackupTooBig(backup)) return { status: "refused", problem: "tooBig" };
  return { status: "read", value: { name: picked.name, backup, file: fingerprint(backup) } };
}
