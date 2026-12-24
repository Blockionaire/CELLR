import type { MetadataRoute } from "next";
import { getPublicSite } from "@/server/env";

// read from the environment when it is asked for, never fixed into the build
export const dynamic = "force-dynamic";

/**
 * /robots.txt. It does not close the site to crawlers, also while nothing may be indexed: what keeps a page out of a
 * search engine is `X-Robots-Tag: noindex` on its answer (next.config.ts), and a crawler that may not fetch the page
 * never reads that. Only the API, which holds no pages, is left out.
 */
export default function robots(): MetadataRoute.Robots {
  const { origin, indexing } = getPublicSite();
  return {
    rules: { userAgent: "*", allow: "/", disallow: "/api/" },
    ...(indexing && origin && { sitemap: `${origin}/sitemap.xml` }),
  };
}
