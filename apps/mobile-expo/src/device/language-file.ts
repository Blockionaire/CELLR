import { File, Paths } from "expo-file-system";
import { getLocales } from "expo-localization";
import type { TextFile } from "../features/insights/price-rounds";
import { createLanguage } from "../i18n/language";
import { pickLocale } from "../i18n/locale";

/** A small file in the app's own documents directory. Not the caches: iOS may clear those. */
function textFile(name: string): TextFile {
  const file = () => new File(Paths.document, name);
  return {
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
}

/**
 * The app's one language: the provider shows it (i18n/provider.tsx), the runtime connects it to the account.
 *
 * `cellr-language.json`: which language the app speaks for the person who is signed in (i18n/language.ts), deleted by every
 * wipe (wipe.ts) and with the app. It can be in a back-up of the phone: a user id and a language, nothing secret, and a
 * sign-in on the restored phone starts it afresh.
 * `cellr-language-began`: empty, and only goes with the app. That it is there says that one was kept before.
 */
export const language = createLanguage(
  textFile("cellr-language.json"),
  () => pickLocale(getLocales().map((l) => l.languageTag)),
  textFile("cellr-language-began"),
);
