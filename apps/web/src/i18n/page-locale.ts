import { getLocale } from "next-intl/server";
import { DEFAULT_LOCALE, isLocale, type Locale } from "./config";

/**
 * The language of a public page: `?lang=en|nl` shows it in that language whatever the browser asks (a link for each
 * language); without it the visitor's own choice or browser decides, as everywhere (request.ts).
 */
export async function pageLocale(lang: string | undefined): Promise<Locale> {
  if (isLocale(lang)) return lang;
  const current = await getLocale();
  return isLocale(current) ? current : DEFAULT_LOCALE;
}
