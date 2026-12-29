/**
 * A SCREEN FETCHED A PICTURE, which expo-image has put in the phone's picture cache: for the bound on that cache
 * (filler.ts, `pictureCame`). What came from the phone itself takes no more room and is not told.
 */
const listeners = new Set<() => void>();

/** For an image view's `onLoad`. */
export const pictureLoaded = ({ cacheType }: { cacheType: "none" | "disk" | "memory" }): void => {
  if (cacheType === "none") for (const listener of [...listeners]) listener();
};

export const onPictureCame = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
