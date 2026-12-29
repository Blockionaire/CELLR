import { Directory, Paths } from "expo-file-system";
import { Image } from "expo-image";
import type { ImageCache } from "../wipe";

/** Where a picture lies between its download and the picture cache (device/label-pictures.ts). In no back-up. */
export const pictureFolder = () => new Directory(Paths.cache, "LabelPictures");
const emptyFolder = () => {
  const folder = pictureFolder();
  if (folder.exists) folder.delete();
};

/** How much all pictures may take, and to how much they are brought back above it (label-pictures.ts, `makeRoom`). */
export const PICTURES_AT_MOST = 150 * 1024 * 1024;
export const PICTURES_AFTER = 120 * 1024 * 1024;
/**
 * iOS's picture cache has a bound of its own. When the app goes to the background and it is above that, it drops the
 * oldest first, whatever they are, down to about half: the label pictures of the saved cellar, which came first, too.
 * So it must never get there. The app looks while it is in front, after about ten pictures that are new, also those a
 * screen fetched (offline/filler.ts): at 4 MB each at most that is 40 MB above `PICTURES_AT_MOST`, well below this.
 */
const LAST_RESORT = 250 * 1024 * 1024;

/**
 * A bound on the disk cache, which has none by itself: the pictures already seen are what the saved cellar shows without
 * internet (docs/mobile/SAVED-CELLAR.md), with the pictures fetched for it. iOS's picture cache drops one a week
 * after it came, and the oldest first above `LAST_RESORT`. In `Library/Caches`, so in no back-up.
 */
export const limitPictures = (): void => {
  Image.configureCache({ maxDiskSize: LAST_RESORT });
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
