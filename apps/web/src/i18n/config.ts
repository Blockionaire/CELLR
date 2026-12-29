import { pickLocale as pickFrom, type Locale } from "@cellr/domain";

/** The list itself is one for the app, the website and the server: packages/domain/src/languages.ts. */
export { DEFAULT_LOCALE, isLocale, LOCALES, type Locale } from "@cellr/domain";
export const LOCALE_COOKIE = "locale";

/** The first language in an Accept-Language header that we have: "nl-NL,nl;q=0.9,en;q=0.8" → "nl". */
export const pickLocale = (acceptLanguage: string | null | undefined): Locale =>
  pickFrom((acceptLanguage ?? "").split(",").map((part) => part.split(";")[0]));
