import { expect, test, type Page } from "@playwright/test";
import {
  APP_URL,
  audit,
  INTERACTIVE_URL,
  MILESTONE1_URL,
  onboardCreate,
  signIn,
  uniqueEmail,
} from "./helpers";
import { seedRedesignCellar } from "./redesign-fixtures";

/**
 * Every page a person can reach, in Maison and in Noir, against the automated accessibility rules (WCAG 2.1 A and
 * AA). The other specs audit the page they are about, mostly in one theme; until Redesign 2.0 phase 2a nothing
 * audited the Friends page in Noir, where the third ink on a raised panel was under 4.5:1
 * (docs/sprints/redesign-2/PHASE-2A.md). This is the sweep that would have found it: one believable household,
 * then one with nothing in it, every page in both themes, at the size of the project it runs in.
 *
 * A page that draws with switches production runs is opened on the server that has them, as the photographer of
 * the redesign does (e2e/redesign-baseline.spec.ts).
 */
type Stop = { name: string; url: string; base?: string };

const pagesOf = (wine: { photo: string; plain: string }): Stop[] => [
  { name: "home", url: "/" },
  { name: "cellar", url: "/cellar" },
  { name: "wine with a label photo", url: `/cellar/${wine.photo}`, base: MILESTONE1_URL },
  { name: "wine without a photo", url: `/cellar/${wine.plain}`, base: MILESTONE1_URL },
  { name: "add a wine", url: "/cellar/add", base: MILESTONE1_URL },
  { name: "history", url: "/cellar/history" },
  { name: "wishlist", url: "/wishlist" },
  { name: "add to the wishlist", url: "/wishlist/add" },
  { name: "scan", url: "/scan", base: MILESTONE1_URL },
  { name: "sommelier", url: "/sommelier", base: INTERACTIVE_URL },
  { name: "purchase check", url: "/sommelier/purchase-check", base: MILESTONE1_URL },
  { name: "tonight", url: "/tonight" },
  { name: "insights", url: "/insights" },
  { name: "ratings", url: "/ratings" },
  { name: "taste profile", url: "/taste-profile" },
  { name: "friends", url: "/friends" },
  { name: "profile", url: "/profile" },
  { name: "import", url: "/profile/import" },
  { name: "about the ratings", url: "/about/ratings", base: MILESTONE1_URL },
  { name: "a page that does not exist", url: "/this-page-does-not-exist" },
];

const EMPTY: Stop[] = [
  { name: "home, nothing yet", url: "/" },
  { name: "cellar, nothing yet", url: "/cellar" },
  { name: "insights, nothing yet", url: "/insights" },
  { name: "sommelier, nothing yet", url: "/sommelier" },
  { name: "wishlist, nothing yet", url: "/wishlist" },
  { name: "ratings, nothing yet", url: "/ratings" },
];

/** Every stop in both themes; what the rules find, as "theme · page: finding". */
async function sweep(page: Page, stops: Stop[]): Promise<string[]> {
  const found: string[] = [];
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    for (const stop of stops) {
      await page.goto((stop.base ?? APP_URL) + stop.url);
      await page.waitForLoadState("networkidle");
      // an arrival animation that is still fading in is not yet the colour it will be (the staggered `.reveal`
      // runs out well within this; `settled` cannot be used on a whole page: some animations wait for a scroll)
      await page.waitForTimeout(900);
      for (const finding of await audit(page)) found.push(`${scheme} · ${stop.name}: ${finding}`);
    }
  }
  return found;
}

test("every page of a filled household passes the accessibility rules in Maison and in Noir", async ({
  page,
  request,
}) => {
  test.setTimeout(600_000);
  const seeded = await seedRedesignCellar(page, request);
  expect(await sweep(page, pagesOf(seeded))).toEqual([]);
});

test("the signed-out pages and every empty state pass them too, in both themes", async ({
  page,
}) => {
  test.setTimeout(300_000);
  expect(
    await sweep(page, [
      { name: "welcome", url: "/" },
      { name: "sign-in", url: "/sign-in" },
    ]),
  ).toEqual([]);
  await signIn(page, uniqueEmail("a11y-empty"));
  await onboardCreate(page, "Huis aan de gracht", "Sanne");
  expect(await sweep(page, EMPTY)).toEqual([]);
});
