import type { ImageSide } from "@cellr/domain";
import { attachPhoto, uploadPhoto } from "../../api/photos";
import { createPhotoSave, type PhotoSave, type PhotoSaveOptions } from "../photo/photo-save";

/**
 * A NEW LABEL PHOTO FOR A WINE, front or back: kept for the household, then put on the wine (api/photos.ts), by the
 * rules of features/photo/photo-save.ts. Once kept (`POST /images` answered) its files are deleted and a retry only puts
 * it on the wine: it is not uploaded a second time. After an upload whose answer was lost, trying again uploads it
 * again; the wine still gets one photo.
 */
export function createLabelPhoto({
  vintageId,
  side,
  ...options
}: Omit<PhotoSaveOptions, "sender"> & { vintageId: string; side: ImageSide }): PhotoSave {
  const { api, files } = options;
  return createPhotoSave({
    ...options,
    sender: () => {
      /** The household has it: only putting it on the wine is left. */
      let imageId: string | null = null;
      return async (photo, request) => {
        if (imageId === null) {
          const image = await uploadPhoto(api, photo, side, (uri) => files.read(uri), request);
          imageId = image.id;
          await files.forget(photo);
        }
        await attachPhoto(api, vintageId, imageId, side, request);
      };
    },
  });
}
