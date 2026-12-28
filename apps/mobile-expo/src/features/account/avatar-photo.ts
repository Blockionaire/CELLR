import { setAvatar } from "../../api/me";
import { createPhotoSave, type PhotoSave, type PhotoSaveOptions } from "../photo/photo-save";

/**
 * A NEW PROFILE PHOTO: a small square (device/camera.ts `takeSquare`, placed
 * by the person: placing.ts), put in the place of the one there was
 * (`PUT /me/avatar`), by the rules of features/photo/photo-save.ts. It is the person's, not a household's: another
 * household active meanwhile changes nothing, another person signed in drops it unsent. It goes to CELLR's own server
 * and nowhere else: it is no AI feature, so no AI consent is asked for it.
 */
export function createAvatarPhoto(options: Omit<PhotoSaveOptions, "sender">): PhotoSave {
  const { api, files } = options;
  return createPhotoSave({
    ...options,
    sender: () => async (photo, request) => {
      await setAvatar(api, photo, (uri) => files.read(uri), request);
    },
  });
}
