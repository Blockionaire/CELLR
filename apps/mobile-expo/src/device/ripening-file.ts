import { File, Paths } from "expo-file-system";
import type { TextFile } from "../features/places/rack3d/ripening";

/**
 * Which wines were not yet ready at the last visit of the 3D cellar (features/places/rack3d/ripening.ts): one small file
 * in the app's caches directory, as the price look-ups' (price-rounds-file.ts), deleted by every wipe (wipe.ts) and with
 * the app, and in no back-up of the phone. iOS may clear it when the phone is short of space: the next visit then
 * greets nothing, and the one after again does.
 */
const file = () => new File(Paths.cache, "cellr-ripening.json");

export const ripeningFile: TextFile = {
  read() {
    const kept = file();
    return kept.exists ? kept.textSync() : null;
  },
  write(text) {
    file().writeSync(text);
  },
  remove() {
    const kept = file();
    if (kept.exists) kept.delete();
  },
};
