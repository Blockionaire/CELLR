import { File } from "expo-file-system";
import { Image } from "expo-image";
import { artPicture, labelThumb, pictureHeaders } from "../features/cellar/image-source";
import type { LabelPictures, PictureRef } from "../offline/filler";
import type { SessionManager } from "../auth/session";
import { pictureFolder, PICTURES_AFTER, PICTURES_AT_MOST } from "./image-cache";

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
    kind === "bottle" ? artPicture(baseUrl, id, "small") : labelThumb(baseUrl, id);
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
    async makeRoom(keep) {
      const kept = new Map<string, PictureRef["kind"]>();
      let cache: File["parentDirectory"] | null = null;
      for (const picture of keep) {
        const file = await cached(picture);
        if (!file?.exists) continue;
        cache ??= file.parentDirectory;
        kept.set(file.uri, picture.kind);
      }
      // none of this cellar is there: then iOS's own bound is enough
      if (!cache) return;
      const files = cache.list().filter((one) => one instanceof File);
      let bytes = files.reduce((sum, { size }) => sum + size, 0);
      if (bytes <= PICTURES_AT_MOST) return;
      const others = files
        .filter(({ uri }) => !kept.has(uri))
        .sort((a, b) => (a.lastModified ?? 0) - (b.lastModified ?? 0));
      const byUri = new Map(files.map((file) => [file.uri, file]));
      const bottles = [...kept].flatMap(([uri, kind]) => {
        const file = kind === "bottle" ? byUri.get(uri) : undefined;
        return file ? [file] : [];
      });
      for (const file of [...others, ...bottles.reverse()]) {
        if (bytes <= PICTURES_AFTER) return;
        const { size } = file;
        file.delete();
        bytes -= size;
      }
    },
  };
}
