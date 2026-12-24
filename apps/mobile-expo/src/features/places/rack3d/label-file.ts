import { Directory, File, Paths } from "expo-file-system";
import { LABEL_FOLDER } from "../../../device/photo-file-system";
import { jpegSize, type LabelPhoto, type LabelSource } from "./label-photo";

/**
 * The label photo as a file for expo-gl, which reads a texture's picture only from a file. It lies in a folder of its
 * own in the app's cache only from its download until it is on the GPU (`forgetLabel`, at once after), and every wipe
 * and every start sweeps that folder too (device/photo-file-system.ts): no household's picture stays on the phone.
 * Null when it cannot be had (offline, gone, not a JPEG expo-gl reads): the drawn label stays.
 */
export async function fetchLabel(source: LabelSource): Promise<LabelPhoto | null> {
  let target: File | null = null;
  try {
    const folder = new Directory(Paths.cache, LABEL_FOLDER);
    if (!folder.exists) folder.create({ intermediates: true });
    target = new File(folder, source.name);
    const file = await File.downloadFileAsync(source.uri, target, {
      headers: source.headers,
      idempotent: true,
    });
    const size = jpegSize(await file.bytes());
    if (!size) {
      forgetLabel(file.uri);
      return null;
    }
    return { uri: file.uri, ...size, textured: source.textured };
  } catch {
    if (target) forgetLabel(target.uri);
    return null;
  }
}

/** Deletes the file; never throws (what stays is swept on the next start). */
export function forgetLabel(uri: string): void {
  try {
    const file = new File(uri);
    if (file.exists) file.delete();
  } catch {
    // swept later
  }
}
