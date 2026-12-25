import { Directory, File, Paths } from "expo-file-system";
import { textureCopy } from "../../../device/camera";
import { LABEL_FOLDER } from "../../../device/photo-file-system";
import { jpegSize, LABEL_EDGE, type LabelPhoto, type LabelSource } from "./label-photo";

/** How the label photo's texture is written: fine enough for print on a label. */
const LABEL_QUALITY = 0.9;

let made = 0;
/** A name no other download of this launch has: two bottles with the same photo never share a file. */
const uniqueName = (start: string) => `${start}-${Date.now().toString(36)}-${(made += 1)}.jpg`;

/** Deletes a file now; one that cannot be deleted goes when its request ends, or with the next sweep. */
const deleteQuietly = (uri: string) => {
  try {
    const file = new File(uri);
    if (file.exists) file.delete();
  } catch {
    // deleted later
  }
};

/** Whether the file is still there: the system may purge the cache while a picture waits (label-cache.ts). */
export const labelFileExists = (uri: string): boolean => {
  try {
    return new File(uri).exists;
  } catch {
    return false;
  }
};

const aborted = (signal: AbortSignal) => {
  if (signal.aborted) throw signal.reason ?? new Error("aborted");
};

/**
 * The label photo as a file for expo-gl, which reads a texture's picture only from a file (label-photo.ts).
 *
 * Downloaded under a name of its own, then decoded, turned upright and made at most LABEL_EDGE on its longest side
 * (device/camera.ts, `textureCopy`), which throws when it cannot read the picture: what reaches the GPU is a JPEG
 * the phone itself just wrote, of a size expo-gl reads. Every file is handed to `keep` the moment it exists, for the photo-file
 * registry (scan/photo-files.ts), so a wipe deletes it too; the caller deletes them all when the label is on the GPU
 * or not wanted any more (label-cache.ts). The download stops when `signal` aborts.
 *
 * Throws when the label cannot be had (offline, gone, aborted, not a picture): the drawn label stays.
 */
export async function fetchLabel(
  source: LabelSource,
  signal: AbortSignal,
  keep: (uri: string) => void,
): Promise<LabelPhoto> {
  const folder = new Directory(Paths.cache, LABEL_FOLDER);
  if (!folder.exists) folder.create({ intermediates: true });
  const target = new File(folder, uniqueName(source.name));
  keep(target.uri);
  const downloaded = await File.downloadFileAsync(source.uri, target, {
    headers: source.headers,
    signal,
  });
  aborted(signal);

  // made small and upright, and written anew, by the camera's own manipulator (device/camera.ts)
  const copy = await textureCopy(downloaded.uri, LABEL_EDGE, LABEL_QUALITY, keep);
  // the full-size download is not needed once the copy exists (it stays registered: deleting it twice is harmless)
  deleteQuietly(downloaded.uri);
  aborted(signal);
  // what expo-gl will read, checked from the file itself
  const size = jpegSize(await new File(copy.uri).bytes());
  if (!size || size.width !== copy.width || size.height !== copy.height)
    throw new Error("label: not a picture expo-gl reads");
  return { uri: copy.uri, ...size, textured: source.textured };
}
