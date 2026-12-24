import type { ImageSide, ScanResult } from "@cellr/domain";
import type { ApiClient } from "./client";
import { encodeMultipart, type MultipartBody, type MultipartPart } from "./multipart";

/**
 * SCAN: `POST /api/v1/scans`, the route the web scanner uses, as multipart { photo, thumb?, side }. The server keeps
 * the photo for the household, reads the label (the model, or the local stack's stub) and ranks the household's own
 * wines and the catalogue against it (ScanResult, @cellr/domain). The photo is always kept, also when the reading
 * fails.
 *
 * A single scan starts no scan session: one photo, one answer, as the web's single scan does. A photo of a batch
 * (scan/batch.ts) carries its batch (`sessionId`, POST /scan-sessions) and its own id in it (`sessionItem`, the uuid
 * the client made for the photo), as the web's batch does. Only the photo crosses: the server cleans its metadata, checks that it is a JPEG and sizes it (IMAGE_LIMITS).
 *
 * The body is built as bytes from the files' contents (api/multipart.ts), not as a FormData of `{ uri }` parts: the
 * `fetch` Expo SDK 58 installs refuses those.
 */

/** A photo on this device, as the camera module hands it over (device/camera.ts). Files in the app's cache. */
export interface LocalPhoto {
  /** The label photo, a JPEG of at most IMAGE_LIMITS.photoEdge pixels on its long side. */
  uri: string;
  width: number;
  height: number;
  /** The small copy, a JPEG of at most IMAGE_LIMITS.thumbEdge pixels. */
  thumbUri: string | null;
}

/** Reads a file's bytes (scan/photo-files.ts, through the device's file system). */
export type ReadFile = (uri: string) => Promise<Uint8Array>;

/** Which batch a photo belongs to, and its own id in it (both uuids). */
export interface ScanSessionRef {
  sessionId: string;
  sessionItem: string;
}

/** The multipart body of one label photo: for `POST /scans`, and for `POST /images` (api/photos.ts). */
export async function photoBody(
  photo: LocalPhoto,
  read: ReadFile,
  side: ImageSide,
  random?: () => number,
  session?: ScanSessionRef | null,
): Promise<MultipartBody> {
  const parts: MultipartPart[] = [
    { name: "photo", filename: "label.jpg", type: "image/jpeg", bytes: await read(photo.uri) },
  ];
  if (photo.thumbUri)
    parts.push({
      name: "thumb",
      filename: "thumb.jpg",
      type: "image/jpeg",
      bytes: await read(photo.thumbUri),
    });
  parts.push({ name: "side", value: side });
  if (session) {
    parts.push({ name: "sessionId", value: session.sessionId });
    parts.push({ name: "sessionItem", value: session.sessionItem });
  }

  return encodeMultipart(parts, random);
}

/** A scan is always of the front label. */
export const scanBody = (
  photo: LocalPhoto,
  read: ReadFile,
  random?: () => number,
  session?: ScanSessionRef | null,
): Promise<MultipartBody> => photoBody(photo, read, "front", random, session);

/**
 * Reads the files and uploads them. The session generation is taken BEFORE the first file is read, and the request
 * belongs to it: a photo read for A is never sent with B's token, however long the reads take. `beforeSend` runs
 * after the reads and again right before every send (after any wait for a token, and before the retry after a 401):
 * throwing stops the upload (the scan it was for has ended).
 */
export async function scanLabel(
  api: ApiClient,
  photo: LocalPhoto,
  read: ReadFile,
  options: {
    signal?: AbortSignal;
    beforeSend?: () => void;
    household?: string | null;
    session?: ScanSessionRef | null;
  } = {},
): Promise<ScanResult> {
  const generation = api.generation();
  const body = await scanBody(photo, read, undefined, options.session);
  options.beforeSend?.();
  return api.postMultipart<ScanResult>("/scans", body, {
    generation,
    ...(options.signal ? { signal: options.signal } : {}),
    ...(options.beforeSend ? { beforeSend: options.beforeSend } : {}),
    ...(options.household !== undefined ? { household: options.household } : {}),
  });
}
