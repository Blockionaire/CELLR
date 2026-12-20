import { File, Paths } from "expo-file-system";
import type { InstallMarker } from "../auth/install-marker";

/**
 * The install marker: an empty file in the app's own documents directory. iOS deletes it with the app, which the
 * Keychain does not do with its items (docs/mobile/NATIVE-AUTH-CONTRACT.md §3.2). It holds no data.
 */
const marker = () => new File(Paths.document, "cellr-installed");

export const installMarkerFile: InstallMarker = {
  async exists() {
    return marker().exists;
  },
  async write() {
    marker().create({ overwrite: true });
  },
  async remove() {
    const file = marker();
    if (file.exists) file.delete();
  },
};
