import { File, Paths } from "expo-file-system";
import type { CleanedMarker } from "../auth/cleanup-record";
import type { InstallMarker } from "../auth/install-marker";

/**
 * The app's markers: empty files in its own documents directory. iOS deletes them with the app, which the Keychain
 * does not do with its items (docs/mobile/NATIVE-AUTH-CONTRACT.md §3.2). They hold no data: a file's existence is
 * the fact.
 * - "cellr-installed", the install marker (auth/install-marker.ts);
 * - "cellr-cleaned": every cleaner of the last wipe has run (auth/cleanup-record.ts);
 * - "cellr-pin-offered": the offer to set a PIN was made on this phone (features/security/pin-offer.ts). It says
 *   nothing of whom, so no wipe takes it away;
 * - "cellr-swipe-shown": whoever is signed in was shown that a row of the cellar's list can be swiped
 *   (features/cellar/swipe-hint.ts). It says nothing of whom either; a wipe takes it away, for the next person.
 *
 * Every call is synchronous underneath (the session manager relies on `remove` having deleted the file before its
 * promise is even returned: auth/session.ts, rules 3 and 8).
 */
function markerFile(name: string, what: string): InstallMarker {
  const marker = () => new File(Paths.document, name);
  return {
    async exists() {
      return marker().exists;
    },
    async write() {
      marker().create({ overwrite: true });
      // `create` can return without a file: expo-file-system ignores the answer of iOS's `createFile`. A marker that
      // is not there would have the next launch delete the session this one keeps (or run the cleaners again), so a
      // write only counts once it is seen.
      if (!marker().exists) throw new Error(`The ${what} could not be written.`);
    },
    async remove() {
      const file = marker();
      if (file.exists) file.delete();
    },
  };
}

export const installMarkerFile: InstallMarker = markerFile("cellr-installed", "install marker");

export const cleanedMarkerFile: CleanedMarker = markerFile("cellr-cleaned", "cleaned marker");

export const pinOfferMarkerFile: InstallMarker = markerFile(
  "cellr-pin-offered",
  "PIN offer marker",
);

export const swipeHintMarkerFile: InstallMarker = markerFile(
  "cellr-swipe-shown",
  "swipe hint marker",
);

export const turnHintMarkerFile: InstallMarker = markerFile("cellr-turn-shown", "turn hint marker");
