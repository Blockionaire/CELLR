import { databaseKindIn } from "./database-isolation";
import { vercelProductionIn } from "./smart-cellar-release";

/**
 * THE PUBLIC WEBSITE AND WHO MAY FIND IT (docs/PUBLIC-WEBSITE.md).
 *
 * Four pages can be read without an account: the welcome page ("/" for someone who is signed out), the privacy
 * policy, the terms and the support page. Every answer of this app tells search engines not to index it
 * (`X-Robots-Tag: noindex`, set for all paths in next.config.ts). The owner opens those four pages, and only those, on
 * the day they choose, with one variable:
 *
 *   CELLR_PUBLIC_INDEXING   exactly "on" opens them; unset or anything else keeps the whole site out of search engines
 *   CELLR_SITE_URL          the site's own address (https, nothing after the host): canonical links, Open Graph and
 *                           the sitemap are made from it, never from the address a request happened to use
 *   CELLR_APP_STORE_URL     the app's page in Apple's App Store; until it is set no button is shown
 *
 * FAIL CLOSED. "on" alone opens nothing. All of these must hold: a valid CELLR_SITE_URL; a Vercel production deployment
 * (never a preview); and production's own database, recognised by name. So staging, which is a Vercel production
 * deployment on the staging database, stays out of search engines whatever is set there, and so does every local build.
 * And the header is lifted on the site's own host only: another address of the same deployment keeps saying noindex.
 *
 * Pure functions of the environment they are given: next.config.ts (plain Node, relative imports only) and
 * server/env.ts read the variables, nobody else.
 */
export type PublicSiteEnv = Readonly<Record<string, string | undefined>>;

/** The pages a search engine may be allowed to index. Everything else never is. */
export const PUBLIC_PAGES = ["/", "/privacy", "/terms", "/support", "/sources"] as const;
export type PublicPage = (typeof PUBLIC_PAGES)[number];

export interface PublicSite {
  /** The site's own address without a slash at the end, or null while it is not set (or not valid). */
  origin: string | null;
  /** Whether search engines may index the public pages here. */
  indexing: boolean;
  /** The app in the App Store, or null: then nothing on the site points there. */
  appStoreUrl: string | null;
}

/** An https address without credentials, or null. */
function httpsUrl(value: string | undefined): URL | null {
  const text = value?.trim();
  if (!text) return null;
  try {
    const url = new URL(text);
    return url.protocol === "https:" && !url.username && !url.password ? url : null;
  } catch {
    return null;
  }
}

function originIn(env: PublicSiteEnv): string | null {
  const url = httpsUrl(env.CELLR_SITE_URL);
  // an address with a path, a query or a port is a mistake, and so is a name without a dot (localhost)
  if (!url || url.pathname !== "/" || url.search || url.hash || url.port) return null;
  return url.hostname.includes(".") ? url.origin : null;
}

function appStoreUrlIn(env: PublicSiteEnv): string | null {
  const url = httpsUrl(env.CELLR_APP_STORE_URL);
  return url && url.hostname === "apps.apple.com" && url.pathname !== "/" ? url.toString() : null;
}

export function publicSiteIn(env: PublicSiteEnv): PublicSite {
  const origin = originIn(env);
  return {
    origin,
    indexing:
      env.CELLR_PUBLIC_INDEXING?.trim() === "on" &&
      origin !== null &&
      vercelProductionIn(env) &&
      databaseKindIn(env, []) === "production",
    appStoreUrl: appStoreUrlIn(env),
  };
}

export interface RobotsHeaderRule {
  source: string;
  has?: { type: "host"; value: string }[];
  headers: { key: string; value: string }[];
}

/**
 * The `X-Robots-Tag` rules for next.config.ts: noindex on every path, and after it (Next: the last rule that matches
 * wins) the public pages on the site's own host, only where indexing is open.
 */
export function robotsHeaderRules(env: PublicSiteEnv): RobotsHeaderRule[] {
  const rules: RobotsHeaderRule[] = [
    { source: "/:path*", headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }] },
  ];
  const { origin, indexing } = publicSiteIn(env);
  if (!indexing || !origin) return rules;
  const host = new URL(origin).hostname.replaceAll(".", "\\.");
  for (const source of PUBLIC_PAGES)
    rules.push({
      source,
      has: [{ type: "host", value: host }],
      headers: [{ key: "X-Robots-Tag", value: "all" }],
    });
  return rules;
}
