import type { MetadataRoute } from "next";
import { publicPageLanguages, publicPageUrl } from "@/lib/public-metadata";
import { PUBLIC_PAGES } from "@/lib/public-site";
import { DEFAULT_LOCALE } from "@/i18n/config";
import { getLegalIdentity, getPublicSite } from "@/server/env";

export const dynamic = "force-dynamic";

/** /sitemap.xml: the public pages, and an empty list while they may not be indexed. A draft legal page is left out. */
export default function sitemap(): MetadataRoute.Sitemap {
  const { origin, indexing } = getPublicSite();
  if (!origin || !indexing) return [];
  const { draft } = getLegalIdentity();
  return PUBLIC_PAGES.filter((page) => page === "/" || !draft).map((page) => ({
    url: publicPageUrl(origin, page, DEFAULT_LOCALE),
    alternates: { languages: publicPageLanguages(origin, page) },
  }));
}
