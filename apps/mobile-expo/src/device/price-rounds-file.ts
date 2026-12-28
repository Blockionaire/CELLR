import { File, Paths } from "expo-file-system";
import type { TextFile } from "../features/insights/price-rounds";

/**
 * Where the look-ups of missing prices are kept between launches (features/insights/price-rounds.ts): one small file in
 * the app's own documents directory, deleted by every wipe (wipe.ts) and with the app. Not the Keychain: it changes after
 * every wine, and it holds nothing secret (vintage ids, counts and moments).
 */
const file = () => new File(Paths.document, "cellr-prices.json");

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
