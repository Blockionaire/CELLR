import { PUBLIC_PAGES } from "@/lib/public-site";
import { isLocale, type Locale } from "./config";

/**
 * How the proxy tells the root layout in which language a public page was asked for (`?lang=`): a layout never sees the
 * address, and `<html lang>` is written there. Set and removed by the proxy only; what a visitor sends is dropped.
 */
export const PAGE_LANGUAGE_HEADER = "x-cellr-page-language";

/** The language a public page is asked for in, or null: the page is then in the visitor's own language. */
export function askedLanguage(url: { pathname: string; searchParams: URLSearchParams }) {
  const asked = url.searchParams.getAll("lang");
  const [lang] = asked;
  return asked.length === 1 &&
    isLocale(lang) &&
    (PUBLIC_PAGES as readonly string[]).includes(url.pathname)
    ? (lang satisfies Locale)
    : null;
}
