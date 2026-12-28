import type { ImageRef, ImageSide } from "@cellr/domain";
import type { ApiClient, RequestOptions } from "./client";
import { photoBody, type LocalPhoto, type ReadFile } from "./scan";

/**
 * A WINE'S OWN LABEL PHOTOS (front and back), in the web's two steps: the photo is kept for the household
 * (`POST /images`, multipart), then put on the wine (`PUT /cellar/:vintageId/photo`). No label is read here and nothing
 * goes to an AI: that is `POST /scans` (api/scan.ts).
 */

const at = (id: string) => encodeURIComponent(id);

/** What `GET /images/storage` answers: `notice` from 80%, `unknown` when the server could not read it. */
export interface PhotoStorage {
  state: "ok" | "notice" | "full" | "unknown";
  usedBytes: number | null;
  limitBytes: number;
}

/** `GET /images/storage`: the household's label-photo storage, for a notice only (the server checks every photo). */
export const fetchPhotoStorage = (api: ApiClient, signal?: AbortSignal): Promise<PhotoStorage> =>
  api.get<PhotoStorage>("/images/storage", signal ? { signal } : undefined);

/** The share used, in whole percent rounded down, or null when unknown. */
export const usedPercent = (s: PhotoStorage): number | null =>
  s.usedBytes === null || s.limitBytes <= 0
    ? null
    : Math.min(100, Math.floor((s.usedBytes / s.limitBytes) * 100));

/**
 * `POST /images { photo, thumb?, side }`: keeps the photo. Not idempotent: after a lost answer another try keeps the
 * photo a second time, unused. As the scan does, the caller takes the session generation before the files are read.
 */
export async function uploadPhoto(
  api: ApiClient,
  photo: LocalPhoto,
  side: ImageSide,
  read: ReadFile,
  options: RequestOptions & { generation: number },
): Promise<ImageRef> {
  const body = await photoBody(photo, read, side);
  options.beforeSend?.();
  return api.postMultipart<ImageRef>("/images", body, options);
}

/** `PUT /cellar/:vintageId/photo { imageId, side }`: that photo is the wine's front or back label now. Repeatable. */
export const attachPhoto = (
  api: ApiClient,
  vintageId: string,
  imageId: string,
  side: ImageSide,
  options?: RequestOptions,
): Promise<{ vintageId: string; imageId: string; attached: boolean }> =>
  api.put(`/cellar/${at(vintageId)}/photo`, { imageId, side }, options);

/** `DELETE /cellar/:vintageId/photo?side=`: takes it off the wine. Repeatable: taking off nothing is fine. */
export const removePhoto = (api: ApiClient, vintageId: string, side: ImageSide): Promise<void> =>
  api.delete<void>(`/cellar/${at(vintageId)}/photo?side=${side}`);
