import Constants, { ExecutionEnvironment } from "expo-constants";
import { File, Paths } from "expo-file-system";
import { AppState, Keyboard } from "react-native";
import type { ReviewDevice } from "../features/review/prompt";
import { aSheetIsOpen } from "../ui/open-sheets";

/**
 * iOS's own prompt for a rating, and the one small file that says when it was last asked for (features/review).
 *
 * The file, "cellr-review.json", is in the app's documents directory, which iOS deletes with the app. It holds three
 * moments and a count. A wipe (signing out, another person, a deleted account) leaves only when it was last asked, since
 * Apple counts its prompts for the phone: that one date says nothing of whom. Without it, the file goes.
 *
 * expo-store-review is loaded only when there is really something to ask. A build from before it was added does not have
 * its native part, and loading it fails there: then nothing is asked. `requestReview` is called only after
 * `isAvailableAsync` said yes, so its own way out, opening the store's page, is never taken.
 */
const file = () => new File(Paths.document, "cellr-review.json");

export const reviewDevice: ReviewDevice = {
  possible: () => Constants.executionEnvironment !== ExecutionEnvironment.StoreClient,
  clear: () => AppState.currentState === "active" && !aSheetIsOpen() && !Keyboard.isVisible(),
  available: async () => (await import("expo-store-review")).isAvailableAsync(),
  ask: async () => (await import("expo-store-review")).requestReview(),
  read() {
    const kept = file();
    return kept.exists ? kept.textSync() : null;
  },
  write: (text) => file().writeSync(text),
  remove() {
    const kept = file();
    if (kept.exists) kept.delete();
  },
};
