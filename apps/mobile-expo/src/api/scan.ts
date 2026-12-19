import type { ScanResult } from "@cellr/domain";
import type { ApiClient } from "./client";

/**
 * SCAN: `POST /api/v1/scans`, the route the web scanner uses, as multipart { photo, thumb?, side }. The server keeps
 * the photo for the household, reads the label (the model, or the local stack's stub) and ranks the household's own
 * wines and the catalogue against it (ScanResult, @cellr/domain). The photo is always kept, also when the reading
 * fails.
 *
 * No scan session (`sessionId`) is started: one photo, one answer, as the web's single scan does. Only the photo
 * crosses: the server cleans its metadata, checks that it is a JPEG and sizes it (IMAGE_LIMITS).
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

/**
 * React Native's FormData takes a file as `{ uri, name, type }` and reads it from disk while it sends the request.
 * The DOM's typings know only Blob, hence the cast; this is the documented React Native form, not a Blob.
 */
type NativeFilePart = { uri: string; name: string; type: string };
const filePart = (uri: string, name: string): Blob =>
  ({ uri, name, type: "image/jpeg" }) satisfies NativeFilePart as unknown as Blob;

export function scanForm(photo: LocalPhoto, makeForm: () => FormData = () => new FormData()) {
  const form = makeForm();
  form.append("photo", filePart(photo.uri, "label.jpg"));
  if (photo.thumbUri) form.append("thumb", filePart(photo.thumbUri, "thumb.jpg"));
  form.append("side", "front");
  return form;
}

export const scanLabel = (
  api: ApiClient,
  photo: LocalPhoto,
  options: { signal?: AbortSignal; makeForm?: () => FormData } = {},
): Promise<ScanResult> =>
  api.postForm<ScanResult>(
    "/scans",
    scanForm(photo, options.makeForm),
    options.signal ? { signal: options.signal } : undefined,
  );
