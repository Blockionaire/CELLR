import { File, Paths } from "expo-file-system";
import type { TextFile } from "../features/insights/price-rounds";

/**
 * Where the look-ups of missing prices are kept between launches (features/insights/price-rounds.ts): one small file in
 * the app's caches directory, deleted by every wipe (wipe.ts) and with the app. The caches and not the documents, so that it
 * is in no back-up of the phone. iOS may clear them when the phone is short of space while the app is closed: a round that
 * was cut off then starts afresh. Not the Keychain: it changes after every wine, and it holds nothing secret (vintage ids,
 * counts and moments).
 */
const file = () => new File(Paths.cache, "cellr-prices.json");

export const priceRoundsFile: TextFile = {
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
