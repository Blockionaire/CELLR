import { File } from "expo-file-system";
import { Image } from "expo-image";
import { artPicture, labelThumb, pictureHeaders } from "../features/cellar/image-source";
import { nextTurn } from "../offline/copy-format";
import type { LabelPictures, PictureRef } from "../offline/filler";
import type { SessionManager } from "../auth/session";
import { pictureFolder, PICTURES_AFTER, PICTURES_AT_MOST } from "./image-cache";

/** So many files are measured or deleted at a stretch: each is a call to the phone that a finger on the screen waits for. */
const FILES_AT_ONCE = 10;
/** iOS names the same folder with and without `/private` before it, so only a file's own name says which one it is. */
const nameOf = ({ uri }: File) => uri.slice(uri.lastIndexOf("/") + 1);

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
        kept.set(nameOf(file), picture.kind);
      }
      // none of this cellar is there: then iOS's own bound is enough
      if (!cache) return;
      let calls = 0;
      const rest = async () => {
        calls += 1;
        if (calls % FILES_AT_ONCE === 0) await nextTurn();
      };
      const files: { file: File; name: string; size: number; at: number }[] = [];
      for (const file of cache.list()) {
        if (!(file instanceof File)) continue;
        files.push({ file, name: nameOf(file), size: file.size, at: file.lastModified ?? 0 });
        await rest();
      }
      let bytes = files.reduce((sum, { size }) => sum + size, 0);
      if (bytes <= PICTURES_AT_MOST) return;
      const byName = new Map(files.map((one) => [one.name, one]));
      // Found one by one, and not in their own folder: then nothing here can tell this cellar's labels from the rest.
      if (![...kept.keys()].some((name) => byName.has(name))) return;
      const others = files.filter(({ name }) => !kept.has(name)).sort((x, y) => x.at - y.at);
      const bottles = [...kept].flatMap(([name, kind]) => {
        const one = kind === "bottle" ? byName.get(name) : undefined;
        return one ? [one] : [];
      });
      for (const { file, size } of [...others, ...bottles.reverse()]) {
        if (bytes <= PICTURES_AFTER) return;
        if (file.exists) file.delete();
        bytes -= size;
        await rest();
      }
    },
  };
}
