import { Directory, File, Paths } from "expo-file-system";
import { Share } from "react-native";
import type { ExportDevice } from "../features/account/export";
import { EXPORT_FOLDER } from "./photo-file-system";

/**
 * The file of "Download my data" and iOS's share sheet for it, for features/account/export.ts. The file lies in a
 * folder of its own in the app's cache, which every wipe deletes too (photo-file-system.ts): after the app was killed
 * with the share sheet open, that is the only thing that still knows of it. React Native's own `Share` hands the file
 * over by its address, so no other module is needed.
 */
export const exportDevice: ExportDevice = {
  fileFor: (name) => new File(Paths.cache, EXPORT_FOLDER, name).uri,
  write(uri, text) {
    const folder = new Directory(Paths.cache, EXPORT_FOLDER);
    if (!folder.exists) folder.create({ intermediates: true });
    const file = new File(uri);
    file.create({ overwrite: true });
    file.writeSync(text);
    // `create` can return without a file (install-marker-file.ts): an empty share sheet would say nothing of it.
    if (!file.exists) throw new Error("The export could not be written.");
  },
  async share(uri) {
    await Share.share({ url: uri });
  },
};
