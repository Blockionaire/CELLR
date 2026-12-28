import { Directory, Paths } from "expo-file-system";
import { Image } from "expo-image";
import type { ImageCache } from "../wipe";

/** Where a label picture lies between its download and the picture cache (device/label-pictures.ts). In no back-up. */
export const pictureFolder = () => new Directory(Paths.cache, "LabelPictures");
const emptyFolder = () => {
  const folder = pictureFolder();
  if (folder.exists) folder.delete();
};

const PICTURES_AT_MOST = 150 * 1024 * 1024;

/**
 * A bound on the disk cache, which has none by itself: the pictures already seen are what the saved cellar shows without
 * internet (docs/mobile/SAVED-CELLAR.md), with the label pictures fetched for it. iOS's picture cache drops one a week
 * after it came, and the oldest first above this size. In `Library/Caches`, so in no back-up.
 */
export const limitPictures = (): void => {
  Image.configureCache({ maxDiskSize: PICTURES_AT_MOST });
  try {
    emptyFolder(); // what a kill halfway left
  } catch {
    // the next wipe or start
  }
};

/**
 * The image view's caches. The scan screen shows only the photo that was just taken, from its own file, with
 * `cachePolicy="none"`; this clears expo-image's memory and disk caches anyway on every wipe, so a picture of one
 * household can never be drawn from a cache for the next account (contract §3.5: "cached API answers and images").
 */
export const imageCache: ImageCache = {
  async clear() {
    await Image.clearMemoryCache();
    await Image.clearDiskCache();
    emptyFolder();
  },
};
