import { File, Paths } from "expo-file-system";
import { getLocales } from "expo-localization";
import type { TextFile } from "../features/insights/price-rounds";
import { createLanguage } from "../i18n/language";
import { pickLocale } from "../i18n/locale";

/**
 * Where the app keeps which language it speaks for the person who is signed in (i18n/language.ts): one small file in its
 * own documents directory, deleted by every wipe (wipe.ts) and with the app. Not the caches: iOS may clear those, and a
 * language chosen on the website would then be taken for one nobody chose. So it can be in a back-up of the phone: a user id
 * and a language, nothing secret, and a sign-in on the restored phone starts it afresh.
 */
const file = () => new File(Paths.document, "cellr-language.json");

const languageFile: TextFile = {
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

/** The app's one language: the provider shows it (i18n/provider.tsx), the runtime connects it to the account. */
export const language = createLanguage(languageFile, () =>
  pickLocale(getLocales().map((l) => l.languageTag)),
);
