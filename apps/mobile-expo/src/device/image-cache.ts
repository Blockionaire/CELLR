import { Image } from "expo-image";
import type { ImageCache } from "../wipe";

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
