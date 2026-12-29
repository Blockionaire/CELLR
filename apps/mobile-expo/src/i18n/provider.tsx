import { useCalendars, useLocales } from "expo-localization";
import { createContext, useContext, useMemo, useSyncExternalStore, type ReactNode } from "react";
import { IntlProvider } from "use-intl";
import { language } from "../device/language-file";
import { catalog, type Messages } from "./catalog";
import { pickLocale, type Locale } from "./locale";

declare module "use-intl" {
  interface AppConfig {
    Locale: Locale;
    Messages: Messages;
  }
}

interface LocaleChoice {
  locale: Locale;
  /** Speak this language from now on (Profile › Language, which saves it to the account). Does nothing signed out. */
  setLocale: (locale: Locale) => Promise<void>;
}

const LocaleContext = createContext<LocaleChoice | null>(null);

/**
 * The app's words in the person's language: their account's, kept in step with this phone (language.ts). Signed out, or
 * while the account's is not known yet, the iPhone's preferred languages decide.
 */
export function I18nProvider({ userId, children }: { userId: string | null; children: ReactNode }) {
  const device = useLocales();
  const calendars = useCalendars();
  const deviceLocale = pickLocale(device.map((l) => l.languageTag));
  const locale = useSyncExternalStore(language.subscribe, () =>
    language.shown(userId, deviceLocale),
  );
  const timeZone = calendars[0]?.timeZone ?? undefined;

  const value = useMemo<LocaleChoice>(
    () => ({
      locale,
      setLocale: async (next) => {
        if (userId !== null) await language.choose(userId, next);
      },
    }),
    [locale, userId],
  );
  return (
    <LocaleContext.Provider value={value}>
      <IntlProvider
        locale={locale}
        messages={catalog[locale]}
        onError={ignore}
        {...(timeZone ? { timeZone } : {})}
      >
        {children}
      </IntlProvider>
    </LocaleContext.Provider>
  );
}

/** Missing or broken messages are caught by catalog.test.ts and the types; on a phone the key path shows instead. */
function ignore() {}

export function useLocaleChoice(): LocaleChoice {
  const value = useContext(LocaleContext);
  if (!value) throw new Error("useLocaleChoice needs the I18nProvider (src/app/_layout.tsx)");
  return value;
}
