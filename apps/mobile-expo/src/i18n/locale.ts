/** The languages the app speaks: those of the web (apps/web/messages). English is the fallback. */
export const LOCALES = ["en", "nl"] as const;
export type Locale = (typeof LOCALES)[number];

const isLocale = (value: string): value is Locale => (LOCALES as readonly string[]).includes(value);

/**
 * The first of the person's languages (the iPhone's list, in its order) that the app speaks, else English.
 * "nl-BE" and "nl" both give Dutch; an unknown or missing tag is skipped.
 */
export function pickLocale(tags: readonly (string | null | undefined)[]): Locale {
  for (const tag of tags) {
    const language = tag?.split(/[-_]/)[0]?.toLowerCase();
    if (language && isLocale(language)) return language;
  }
  return "en";
}
