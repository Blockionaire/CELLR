import { describe, expect, it } from "vitest";
import { classifyPath } from "./routes";
import { PUBLIC_PAGES, publicSiteIn, robotsHeaderRules, type PublicSiteEnv } from "./public-site";
import { PRODUCTION_DATABASE_HOSTS } from "./smart-cellar-write-target";
import { APPROVED_STAGING_DATABASE_HOSTS } from "./staging-databases";

const OPEN: PublicSiteEnv = {
  CELLR_PUBLIC_INDEXING: "on",
  CELLR_SITE_URL: "https://cellr.example",
  VERCEL: "1",
  VERCEL_ENV: "production",
  VERCEL_TARGET_ENV: "production",
  NEXT_PUBLIC_SUPABASE_URL: `https://${PRODUCTION_DATABASE_HOSTS[0]}`,
};
const NOINDEX = { key: "X-Robots-Tag", value: "noindex, nofollow" };

describe("search engines may index the public pages", () => {
  it("only when everything holds: the switch, the address, a production deployment, production's database", () => {
    expect(publicSiteIn(OPEN)).toEqual({
      origin: "https://cellr.example",
      indexing: true,
      appStoreUrl: null,
    });
  });

  it.each<[string, PublicSiteEnv]>([
    ["nothing set", {}],
    ["the switch unset", { ...OPEN, CELLR_PUBLIC_INDEXING: undefined }],
    ["the switch empty", { ...OPEN, CELLR_PUBLIC_INDEXING: "" }],
    ["the switch set to another word", { ...OPEN, CELLR_PUBLIC_INDEXING: "true" }],
    ["the switch off", { ...OPEN, CELLR_PUBLIC_INDEXING: "off" }],
    ["no address", { ...OPEN, CELLR_SITE_URL: undefined }],
    ["an address that is not https", { ...OPEN, CELLR_SITE_URL: "http://cellr.example" }],
    ["a preview", { ...OPEN, VERCEL_ENV: "preview", VERCEL_TARGET_ENV: "preview" }],
    ["a custom environment", { ...OPEN, VERCEL_TARGET_ENV: "review" }],
    ["a build outside Vercel", { ...OPEN, VERCEL: undefined }],
    [
      "staging: a production deployment on the staging database",
      {
        ...OPEN,
        NEXT_PUBLIC_SUPABASE_URL: `https://${APPROVED_STAGING_DATABASE_HOSTS[0]}`,
      },
    ],
    ["the local stack", { ...OPEN, NEXT_PUBLIC_SUPABASE_URL: "http://localhost:54321" }],
    ["a database nobody named", { ...OPEN, NEXT_PUBLIC_SUPABASE_URL: "https://db.example.com" }],
    ["no database", { ...OPEN, NEXT_PUBLIC_SUPABASE_URL: undefined }],
  ])("not with %s", (_, env) => {
    expect(publicSiteIn(env).indexing).toBe(false);
    expect(robotsHeaderRules(env)).toEqual([{ source: "/:path*", headers: [NOINDEX] }]);
  });
});

describe("the X-Robots-Tag rules", () => {
  it("start with noindex for every path, and lift it for the public pages on the site's own host only", () => {
    const [everything, ...lifted] = robotsHeaderRules(OPEN);
    expect(everything).toEqual({ source: "/:path*", headers: [NOINDEX] });
    expect(lifted.map((rule) => rule.source)).toEqual([...PUBLIC_PAGES]);
    for (const rule of lifted)
      expect(rule).toMatchObject({
        has: [{ type: "host", value: "cellr\\.example" }],
        headers: [{ key: "X-Robots-Tag", value: "all" }],
      });
  });

  it("never lift it for a page behind the sign-in, nor for the sign-in page or the galleries", () => {
    // "/" is the welcome page for a visitor without a session, which a search engine always is (proxy.ts)
    for (const page of PUBLIC_PAGES) if (page !== "/") expect(classifyPath(page)).toBe("public");
    expect(PUBLIC_PAGES).toHaveLength(4);
  });
});

describe("the site's address", () => {
  it.each([
    ["https://cellr.example", "https://cellr.example"],
    [" https://cellr.example/ ", "https://cellr.example"],
    ["https://www.cellr.example", "https://www.cellr.example"],
  ])("%j is %s", (value, origin) => {
    expect(publicSiteIn({ CELLR_SITE_URL: value }).origin).toBe(origin);
  });
  it.each([
    "",
    "cellr.example",
    "http://cellr.example",
    "https://cellr.example/app",
    "https://cellr.example/?a=1",
    "https://user:secret@cellr.example",
    "https://cellr.example:8443",
    "https://localhost",
  ])("%j is not one", (value) => {
    expect(publicSiteIn({ CELLR_SITE_URL: value }).origin).toBeNull();
  });
});

describe("the App Store link", () => {
  it("is a page of the App Store", () => {
    const url = "https://apps.apple.com/nl/app/id0000000000";
    expect(publicSiteIn({ CELLR_APP_STORE_URL: url }).appStoreUrl).toBe(url);
  });
  it.each([
    undefined,
    "",
    "soon",
    "https://apps.apple.com",
    "http://apps.apple.com/nl/app/id0000000000",
    "https://apps.apple.com.example.com/app",
    "https://example.com/app",
  ])("%j shows no button", (value) => {
    expect(publicSiteIn({ CELLR_APP_STORE_URL: value }).appStoreUrl).toBeNull();
  });
});
