import { getCollection } from "astro:content";
import { guideAddress } from "../guides";
import { isDraft, site } from "../site";

/** The pages search engines may know. Empty without an address of our own: then the site is not live. */
export const GET = async () => {
  const guides = (await getCollection("guides")).sort((a, b) => a.id.localeCompare(b.id));
  const newest = guides
    .map((guide) => guide.data.checked)
    .sort()
    .at(-1);
  const pages: [path: string, changed?: string | undefined][] = [
    ["/"],
    ["/guides", newest],
    ...guides.map((guide): [string, string] => [guideAddress(guide.id), guide.data.checked]),
    ...(isDraft ? [] : ([["/privacy"], ["/terms"], ["/support"]] as [string][])),
  ];
  const lines = site.url
    ? pages.map(
        ([path, changed]) =>
          `<url><loc>${site.url}${path}</loc>${changed ? `<lastmod>${changed}</lastmod>` : ""}</url>`,
      )
    : [];
  return new Response(
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${lines.join("\n")}\n</urlset>\n`,
    { headers: { "content-type": "application/xml" } },
  );
};
