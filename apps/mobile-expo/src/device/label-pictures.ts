import { File } from "expo-file-system";
import { Image } from "expo-image";
import { artPicture, labelThumb, pictureHeaders } from "../features/cellar/image-source";
import type { LabelPictures, PictureRef } from "../offline/filler";
import type { SessionManager } from "../auth/session";
import { pictureFolder } from "./image-cache";

/**
 * The pictures of the saved cellar: small label pictures, and bottle pictures of the shared library
 * (offline/filler.ts decides which and when), in the image view's own disk cache under the key the screens ask for (features/cellar/image-source.ts): so they show without internet like one that
 * was seen before, are bounded with those, and go with them on a wipe (image-cache.ts).
 *
 * Downloaded to a file first: a picture goes in the cache only while the session it was fetched in still lasts.
 */
export function createLabelPictures(deps: {
  baseUrl: string;
  session: Pick<SessionManager, "accessToken" | "person">;
}): LabelPictures {
  const { baseUrl, session } = deps;
  const at = ({ kind, id }: PictureRef) =>
    kind === "bottle" ? artPicture(baseUrl, id) : labelThumb(baseUrl, id);
  const half = () => new File(pictureFolder(), "next");
  const cached = async (picture: PictureRef) => {
    const path = await Image.getCachePathAsync(at(picture).cacheKey);
    return path === null ? null : new File(path.startsWith("file:") ? path : `file://${path}`);
  };
  return {
    async find(picture) {
      const file = await cached(picture);
      return file?.exists ? { bytes: file.size, at: file.lastModified ?? 0 } : null;
    },
    async download(picture, signal) {
      const value = await session.accessToken();
      const person = session.person(value);
      if (person === null) throw new Error("the session ended");
      const folder = pictureFolder();
      if (!folder.exists) folder.create({ intermediates: true, idempotent: true });
      const file = half();
      if (file.exists) file.delete();
      await File.downloadFileAsync(at(picture).uri, file, {
        headers: pictureHeaders({ value, person }),
        signal,
      });
    },
    async store(picture) {
      const file = half();
      const { size } = file;
      try {
        await Image.writeToCacheAsync(file.uri, at(picture).cacheKey);
      } finally {
        if (file.exists) file.delete();
      }
      return size;
    },
    async renew(picture) {
      const file = await cached(picture);
      if (file?.exists) await Image.writeToCacheAsync(file.uri, at(picture).cacheKey);
    },
  };
}
