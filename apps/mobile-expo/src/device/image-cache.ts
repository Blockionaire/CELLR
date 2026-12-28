import { Image } from "expo-image";
import type { ImageCache } from "../wipe";

const PICTURES_AT_MOST = 150 * 1024 * 1024;

/**
 * A bound on the disk cache, which has none by itself: the pictures already seen are what the saved cellar shows without
 * internet (docs/mobile/SAVED-CELLAR.md). iOS's picture cache drops one a week after it came, and the oldest first above
 * this size. In `Library/Caches`, so in no back-up.
 */
export const limitPictures = (): void => Image.configureCache({ maxDiskSize: PICTURES_AT_MOST });

/**
 * The image view's caches. The scan screen shows only the photo that was just taken, from its own file, with
 * `cachePolicy="none"`; this clears expo-image's memory and disk caches anyway on every wipe, so a picture of one
 * household can never be drawn from a cache for the next account (contract §3.5: "cached API answers and images").
 */
export const imageCache: ImageCache = {
  async clear() {
    await Image.clearMemoryCache();
    await Image.clearDiskCache();
  },
};
