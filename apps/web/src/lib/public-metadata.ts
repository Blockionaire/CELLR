import type { Metadata } from "next";
import { DEFAULT_LOCALE, LOCALES, type Locale } from "@/i18n/config";
import type { PublicPage, PublicSite } from "./public-site";

/**
 * A public page's address in a language. The language is not in the path (i18n/request.ts), so the plain address is
 * the default language's (what a search engine without a language of its own is shown) and the others are `?lang=…`.
 */
export const publicPageUrl = (origin: string, page: PublicPage, locale: Locale): string =>
  origin + page + (locale === DEFAULT_LOCALE ? "" : `?lang=${locale}`);

/** The same page in every language, for search engines: hreflang links and the sitemap. */
export const publicPageLanguages = (origin: string, page: PublicPage): Record<string, string> =>
  Object.fromEntries(LOCALES.map((locale) => [locale, publicPageUrl(origin, page, locale)]));

/**
 * Title, description, canonical address, languages and Open Graph of a public page. Everything with an address in it
 * comes from the configured one; while that is not set it is left out rather than guessed. `indexable` false adds a
 * robots tag to the page itself, beside the header every answer carries (public-site.ts).
 */
export function publicPageMetadata({
  page,
  locale,
  title,
  description,
  site,
  indexable,
}: {
  page: PublicPage;
  locale: Locale;
  /** A string takes the site's name after it (the root layout's template); `absolute` is the whole title. */
  title: string | { absolute: string };
  description: string;
  site: PublicSite;
  indexable: boolean;
}): Metadata {
  const { origin } = site;
  const url = origin && publicPageUrl(origin, page, locale);
  const name = typeof title === "string" ? title : title.absolute;
  return {
    title,
    description,
    openGraph: {
      type: "website",
      siteName: "CELLR",
      title: name,
      description,
      locale: locale === "nl" ? "nl_NL" : "en_GB",
      ...(url && {
        url,
        images: [{ url: `${origin}/icons/icon-512.png`, width: 512, height: 512, alt: "CELLR" }],
      }),
    },
    twitter: { card: "summary", title: name, description },
    ...(origin &&
      url && {
        alternates: {
          canonical: url,
          languages: {
            ...publicPageLanguages(origin, page),
            "x-default": publicPageUrl(origin, page, DEFAULT_LOCALE),
          },
        },
      }),
    ...(!indexable && { robots: { index: false, follow: false, nocache: true } }),
  };
}
