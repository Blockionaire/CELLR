/**
 * THE LANGUAGES CELLR SPEAKS, ONE LIST FOR THE APP, THE WEBSITE AND THE SERVER (docs/LANGUAGE.md). Everything a person
 * reads is in the language of their account, also what a model writes for them. Another language starts here; what else
 * it needs (the texts, the store's list, the database's own check on shared profiles) is listed in docs/LANGUAGE.md.
 */
export const LOCALES = ["en", "nl"] as const;
export type Locale = (typeof LOCALES)[number];

/** What a model is told to write in. */
export const LANGUAGE_IN_ENGLISH = {
  en: "English",
  nl: "Dutch",
} as const satisfies Record<Locale, string>;
export type LanguageInEnglish = (typeof LANGUAGE_IN_ENGLISH)[Locale];

/** For whoever speaks none of them. */
export const DEFAULT_LOCALE: Locale = "en";

export const isLocale = (value: unknown): value is Locale =>
  (LOCALES as readonly unknown[]).includes(value);

/**
 * The first language of a list, in its order, that CELLR speaks: "nl-BE", "nl_NL" and "nl" all give Dutch. An unknown or
 * missing one is skipped; when none is left it is English.
 */
export function pickLocale(tags: readonly (string | null | undefined)[]): Locale {
  for (const tag of tags) {
    const language = tag?.trim().split(/[-_]/)[0]?.toLowerCase();
    if (isLocale(language)) return language;
  }
  return DEFAULT_LOCALE;
}
