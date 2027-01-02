import { site } from "../site";

/** Without an address of its own the site is not live, and stays out of search engines. */
export const GET = () =>
  new Response(
    site.url
      ? `User-agent: *\nDisallow: /api/\n\nSitemap: ${site.url}/sitemap.xml\n`
      : "User-agent: *\nDisallow: /\n",
  );
