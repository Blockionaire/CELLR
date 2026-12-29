import { expect, test } from "@playwright/test";
import { arrive, audit } from "./helpers";

/**
 * The public front door (docs/PUBLIC-WEBSITE.md): signed out, "/" is a welcome page; signed in it is the app, as it
 * always was; the installed app goes on to signing in. On these servers nothing may be indexed: they are no
 * production deployment.
 */
const shot = (name: string) => `test-results/shots/${name}-${test.info().project.name}.png`;

test("signed out, / is the welcome page: what CELLR is, and the way in", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  const response = await page.goto("/");
  expect(response?.status()).toBe(200);
  await expect(page).toHaveURL((url) => url.pathname === "/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Every bottle in its place.");
  await expect(page.getByRole("heading", { level: 3 })).toHaveCount(5);
  for (const path of ["/privacy", "/terms", "/support", "/sources"])
    await expect(page.locator(`a[href="${path}"]`)).toBeVisible();
  // no link to the App Store while none is configured
  await expect(page.locator('a[href*="apple"]')).toHaveCount(0);
  await expect(page.getByTestId("boot-splash")).toBeHidden();
  // it fits the screen it is on
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  await page.screenshot({ path: shot("welcome"), fullPage: true });
  expect(await page.context().cookies()).toEqual([]);
  expect(errors).toEqual([]);

  await page.getByRole("link", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
  await expect(page.getByLabel("Email")).toBeVisible();
});

for (const scheme of ["light", "dark"] as const)
  for (const lang of ["en", "nl"] as const)
    test(`it passes the accessibility rules and fits a narrow phone (${lang}, ${scheme})`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
      await page.goto(`/?lang=${lang}`);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      expect(await audit(page)).toEqual([]);
      await page.screenshot({ path: shot(`welcome-${lang}-${scheme}`), fullPage: true });
      await page.setViewportSize({ width: 320, height: 568 });
      const { overflow, cutOff } = await page.evaluate(() => ({
        overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        // words that end in dots because they do not fit
        cutOff: [...document.querySelectorAll<HTMLElement>(".truncate")]
          .filter((el) => el.scrollWidth > el.clientWidth)
          .map((el) => el.textContent),
      }));
      expect(overflow).toBeLessThanOrEqual(0);
      expect(cutOff).toEqual([]);
      await page.screenshot({ path: shot(`welcome-320-${lang}-${scheme}`), fullPage: true });
    });

test("the language is the browser's, or the one asked for", async ({ page, browser }) => {
  const dutch = await browser.newContext({ locale: "nl-NL" });
  const nl = await dutch.newPage();
  await nl.goto("/");
  await expect(nl.getByRole("heading", { level: 1 })).toHaveText("Elke fles op zijn plek.");
  await dutch.close();

  await page.goto("/");
  await page.getByRole("link", { name: "Nederlands" }).click();
  await expect(page).toHaveURL(/\/\?lang=nl$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Elke fles op zijn plek.");
  await expect(page.locator("html")).toHaveAttribute("lang", "nl");
  // the next page keeps the language, also without loading a new document; sign-in is in the visitor's own again
  await page.locator('a[href="/privacy?lang=nl"]').click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Privacybeleid");
  await expect(page.locator("html")).toHaveAttribute("lang", "nl");
  await page.locator('a[href="/privacy?lang=en"]').click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Privacy policy");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
});

test("signing in from the welcome page opens the app, and / is the app from then on", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.getByRole("link", { name: "Sign in" })).toBeVisible();
  await arrive(page, "welcome");
  await expect(page.getByRole("navigation").first()).toBeVisible();
  await expect(page.getByText("Every bottle in its place.")).toHaveCount(0);
  await page.goto("/");
  await expect(page.getByText("Every bottle in its place.")).toHaveCount(0);
  await expect(page.getByRole("main")).toBeVisible();
  await page.goto("/welcome");
  await expect(page).toHaveURL((url) => url.pathname === "/");
  await expect(page.getByText("Every bottle in its place.")).toHaveCount(0);
});

test("the installed app, signed out, goes on to signing in", async ({ page }) => {
  // a browser test cannot open the page from a home screen: the question the page asks is answered for it
  await page.addInitScript(() => {
    const ask = window.matchMedia.bind(window);
    window.matchMedia = (query) =>
      query === "(display-mode: standalone)"
        ? ({ ...ask("all"), matches: true, media: query } as MediaQueryList)
        : ask(query);
  });
  await page.goto("/");
  await expect(page).toHaveURL(/\/sign-in$/);
});

test("so does an iPhone that only has Apple's own flag for it", async ({ page }) => {
  await page.addInitScript(() =>
    Object.defineProperty(navigator, "standalone", { value: true, configurable: true }),
  );
  await page.goto("/");
  await expect(page).toHaveURL(/\/sign-in$/);
});

test("search engines: every answer says noindex here, robots.txt is public and the sitemap empty", async ({
  request,
}) => {
  for (const path of ["/", "/privacy", "/sign-in", "/api/health", "/icons/icon-192.png"]) {
    const res = await request.get(path, { maxRedirects: 0 });
    expect(res.headers()["x-robots-tag"], path).toContain("noindex");
  }
  const robots = await request.get("/robots.txt", { maxRedirects: 0 });
  expect(robots.status()).toBe(200);
  expect(await robots.text()).not.toMatch(/sitemap|localhost/i);
  const sitemap = await request.get("/sitemap.xml", { maxRedirects: 0 });
  expect(sitemap.status()).toBe(200);
  expect(await sitemap.text()).not.toContain("<url>");
});
