import type { ScanResult } from "@cellr/domain";
import type { ApiClient } from "./client";
import { encodeMultipart, type MultipartBody, type MultipartPart } from "./multipart";

/**
 * SCAN: `POST /api/v1/scans`, the route the web scanner uses, as multipart { photo, thumb?, side }. The server keeps
 * the photo for the household, reads the label (the model, or the local stack's stub) and ranks the household's own
 * wines and the catalogue against it (ScanResult, @cellr/domain). The photo is always kept, also when the reading
 * fails.
 *
 * No scan session (`sessionId`) is started: one photo, one answer, as the web's single scan does. Only the photo
 * crosses: the server cleans its metadata, checks that it is a JPEG and sizes it (IMAGE_LIMITS).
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

export async function scanBody(
  photo: LocalPhoto,
  read: ReadFile,
  random?: () => number,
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
  parts.push({ name: "side", value: "front" });
  return encodeMultipart(parts, random);
}

export const scanLabel = async (
  api: ApiClient,
  photo: LocalPhoto,
  read: ReadFile,
  options: { signal?: AbortSignal } = {},
): Promise<ScanResult> =>
  api.postMultipart<ScanResult>(
    "/scans",
    await scanBody(photo, read),
    options.signal ? { signal: options.signal } : undefined,
  );
