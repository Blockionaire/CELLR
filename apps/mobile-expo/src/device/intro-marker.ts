import { File, Paths } from "expo-file-system";
import type { IntroMarker } from "../features/intro/store";

/**
 * That this phone has shown the introduction: an empty file in the app's own documents directory, which iOS deletes
 * with the app. It holds no data and never leaves the app; its existence is the fact. Signing out does not take it
 * away (it says nothing about a person), so the introduction comes once per installation.
 */
export const introMarker: IntroMarker = {
  exists: () => new File(Paths.document, "cellr-intro-seen").exists,
  write: () => new File(Paths.document, "cellr-intro-seen").create({ overwrite: true }),
};
