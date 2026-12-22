import { useCalendars, useLocales } from "expo-localization";
import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import { IntlProvider } from "use-intl";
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
  /**
   * Speak this language instead of the iPhone's, until the person signs out (null: follow the iPhone again).
   * Profile › Language (WP8) saves it with `PATCH /me` too; nothing is kept on the device.
   */
  setLocale: (locale: Locale | null) => void;
}

const LocaleContext = createContext<LocaleChoice | null>(null);

/**
 * The app's words in the person's language: the iPhone's preferred languages decide, unless the person chose one.
 * A choice belongs to the person who made it: it ends when another user id (or nobody) is signed in.
 */
export function I18nProvider({ userId, children }: { userId: string | null; children: ReactNode }) {
  const device = useLocales();
  const calendars = useCalendars();
  const [choice, setChoice] = useState<{ userId: string | null; locale: Locale } | null>(null);
  const deviceLocale = pickLocale(device.map((l) => l.languageTag));
  const locale = choice && choice.userId === userId ? choice.locale : deviceLocale;
  const timeZone = calendars[0]?.timeZone ?? undefined;

  const value = useMemo<LocaleChoice>(
    () => ({ locale, setLocale: (next) => setChoice(next ? { userId, locale: next } : null) }),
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
