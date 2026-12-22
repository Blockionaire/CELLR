import { File, Paths } from "expo-file-system";
import type { InstallMarker } from "../auth/install-marker";

/**
 * The install marker: an empty file in the app's own documents directory. iOS deletes it with the app, which the
 * Keychain does not do with its items (docs/mobile/NATIVE-AUTH-CONTRACT.md §3.2). It holds no data.
 *
 * Every call is synchronous underneath (the session manager relies on `remove` having deleted the file before its
 * promise is even returned: auth/session.ts, rule 3).
 */
const marker = () => new File(Paths.document, "cellr-installed");

export const installMarkerFile: InstallMarker = {
  async exists() {
    return marker().exists;
  },
  async write() {
    marker().create({ overwrite: true });
    // `create` can return without a file: expo-file-system ignores the answer of iOS's `createFile`. A marker that is
    // not there would have the next launch delete the session this one keeps, so a write only counts once it is seen.
    if (!marker().exists) throw new Error("The install marker could not be written.");
  },
  async remove() {
    const file = marker();
    if (file.exists) file.delete();
  },
};
