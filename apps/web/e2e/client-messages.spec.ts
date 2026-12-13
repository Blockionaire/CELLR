import { expect, test, type Page } from "@playwright/test";
import { failOnMissingTranslation, sql } from "./helpers";
import { seedRedesignCellar } from "./redesign-fixtures";

/**
 * Every page of the app, in both languages, reached the two ways a visitor reaches it: opened afresh, and moved to
 * from the page before it. A page takes only the translations its own client components use, on top of those of
 * the frame and of the signed-in app (src/i18n/client-messages.ts), so the question on every page is whether
 * everything it shows found its sentence. `failOnMissingTranslation` (helpers.ts) fails the test the moment one did
 * not. The unit test `client-messages.test.ts` reads the same from the code; this is the same check in a browser.
 */
const pagesOf = (wines: { photo: string; plain: string }) => [
  "/",
  "/cellar",
  `/cellar/${wines.photo}`,
  `/cellar/${wines.plain}`,
  "/cellar/add",
  "/cellar/builder",
  "/cellar/history",
  "/friends",
  "/insights",
  "/profile",
  "/profile/import",
  "/ratings",
  "/scan",
  "/sommelier",
  "/sommelier/purchase-check",
  "/taste-profile",
  "/tonight",
  "/wishlist",
  "/wishlist/add",
  "/about/ratings",
];

async function settled(page: Page, to: string) {
  await page.waitForURL((url) => url.pathname === to);
  await expect(page.locator("main")).toBeVisible();
  await page.waitForLoadState("networkidle");
}

async function walk(page: Page, pages: string[], lang: string) {
  for (const to of pages) {
    const response = await page.goto(to);
    expect(response?.status(), to).toBe(200);
    await settled(page, to);
    await expect(page.locator("html")).toHaveAttribute("lang", lang);
  }
  // …and again without leaving the app: what a page hands over has to arrive with a move as well
  for (const to of [...pages].reverse()) {
    await page.evaluate(
      (href) =>
        (window as unknown as { next: { router: { push(h: string): void } } }).next.router.push(
          href,
        ),
      to,
    );
    await settled(page, to);
  }
}

test.describe("the translations a page takes to the browser", () => {
  test.beforeEach(({}, info) => {
    test.skip(
      info.project.name !== "desktop",
      "the same sentences on every screen: once is enough",
    );
  });

  test("every page finds all of its sentences, in English and in Dutch, opened and moved to", async ({
    page,
    request,
  }) => {
    test.setTimeout(300_000);
    failOnMissingTranslation(page);
    const seeded = await seedRedesignCellar(page, request);
    const pages = pagesOf(seeded);
    await walk(page, pages, "en");

    await sql(
      "update public.profiles set locale = 'nl' where id = (select id from auth.users where email = $1)",
      [seeded.email],
    );
    await page.goto("/profile");
    await expect(page.locator("html")).toHaveAttribute("lang", "nl");
    await walk(page, pages, "nl");
  });

  test("the pages before the app find theirs: signing in and the first steps, in both languages", async ({
    browser,
  }) => {
    for (const [locale, lang, title] of [
      ["en-US", "en", "Welcome to CELLR"],
      ["nl-NL", "nl", "Welkom bij CELLR"],
    ] as const) {
      const context = await browser.newContext({ locale });
      const page = await context.newPage();
      failOnMissingTranslation(page);
      await page.goto("/sign-in");
      await expect(page.locator("html")).toHaveAttribute("lang", lang);
      await expect(page.getByRole("heading", { name: title, level: 1 })).toBeVisible();
      await page.waitForLoadState("networkidle");
      await context.close();
    }
  });
});
