import { expect, test, type Page } from "@playwright/test";
import { seedRedesignCellar } from "./redesign-fixtures";

/**
 * The frame around every signed-in page (Redesign 2.0 phase 2b, docs/sprints/redesign-2/PHASE-2B.md): the tab bar
 * and the rail, what a page shows while the server prepares it, and what the frame says when the connection is
 * gone or a page is not there.
 */
const onPhone = () => test.info().project.name === "phone";
const nav = (page: Page) =>
  page.locator(onPhone() ? "nav.bottom-0" : "nav.left-0").filter({ visible: true });

/**
 * Holds back the server's answer for a page (not what is fetched ahead of a tap), so what is on screen in the
 * meantime can be looked at. Call the function it returns to let the answer through.
 */
async function hold(page: Page, pathname: string) {
  let release = () => {};
  const gate = new Promise<void>((resolve) => (release = resolve));
  await page.route(
    (url) => url.pathname === pathname,
    async (route) => {
      const headers = route.request().headers();
      if (headers["rsc"] && !headers["next-router-prefetch"]) await gate;
      await route.continue().catch(() => {});
    },
  );
  return release;
}

test("the five tab labels stand on one line", async ({ page, request }) => {
  test.skip(!onPhone(), "the tab bar is the phone's navigation");
  await seedRedesignCellar(page, request);
  await page.goto("/cellar");
  // The frame is streamed in and shown a moment after the page has loaded: measure it once it is on screen.
  await expect(nav(page)).toBeVisible();
  const bottoms = await nav(page)
    .locator("a > span:last-child")
    .evaluateAll((labels) =>
      labels.map((label) => Math.round(label.getBoundingClientRect().bottom)),
    );
  expect(bottoms).toHaveLength(5);
  // "Scan" stood 4px above its neighbours until phase 2b
  expect(new Set(bottoms).size, `label bottoms ${bottoms.join(", ")}`).toBe(1);
});

test("without a connection the navigation says so, covers nothing, and is quiet again when it is back", async ({
  page,
  request,
  context,
}) => {
  const seeded = await seedRedesignCellar(page, request);
  await page.goto(`/cellar/${seeded.photo}`);
  const notice = nav(page).getByTestId("connection-notice");
  await expect(notice).toBeAttached();
  await expect(notice).toBeEmpty();
  const navHeight = () =>
    page.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue("--nav-height"),
    );
  expect((await navHeight()).trim()).toBe("64px");

  await context.setOffline(true);
  await expect(notice).toHaveText("You're offline. What you see may be out of date.");
  await expect(notice).toHaveAttribute("role", "status");
  if (onPhone()) {
    // the bar is taller by the line, and what stands on the bar stands on the taller bar
    expect((await navHeight()).trim()).toBe("92px");
    const bar = (await nav(page).boundingBox())!;
    const open = (await page.getByRole("button", { name: "Open a bottle" }).boundingBox())!;
    expect(open.y + open.height).toBeLessThanOrEqual(bar.y);
  } else {
    expect((await navHeight()).trim()).toBe("64px");
  }

  await context.setOffline(false);
  await expect(notice).toBeEmpty();
  expect((await navHeight()).trim()).toBe("64px");
});

test("the scanner keeps its own notice: the shell's stays away there", async ({
  page,
  request,
  context,
}) => {
  await seedRedesignCellar(page, request);
  await page.goto("/scan");
  await context.setOffline(true);
  // long enough for the shell's notice to have appeared, had it been going to
  await page.waitForTimeout(500);
  await expect(nav(page).getByTestId("connection-notice")).toBeEmpty();
  await context.setOffline(false);
});

test("a wine that is not there: the page says so and the navigation stays", async ({
  page,
  request,
}) => {
  await seedRedesignCellar(page, request);
  await page.goto("/cellar/00000000-0000-4000-8000-000000000001");
  await expect(page.getByRole("heading", { name: "We couldn't find that page." })).toBeVisible();
  await expect(nav(page).getByRole("link", { name: "Cellar" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Back to home" })).toBeVisible();
  // it fits the frame it is shown in: until phase 2b it was a whole screen high inside the frame, and scrolled
  const size = await page.evaluate(() => ({
    page: document.documentElement.scrollHeight,
    screen: window.innerHeight,
  }));
  expect(size.page).toBeLessThanOrEqual(size.screen);
});

test("on the way to Insights the page's own title and shape are there at once", async ({
  page,
  request,
}) => {
  await seedRedesignCellar(page, request);
  await page.goto("/");
  await page.waitForLoadState("networkidle");
  const release = await hold(page, "/insights");
  await page.getByTestId("insights-entry").click();
  // the title is the page's real title, not a grey bar; what is still coming is announced by name
  await expect(page.getByRole("heading", { level: 1, name: "Insights" })).toBeVisible();
  await expect(page.getByRole("status", { name: "Loading: Insights" })).toBeVisible();
  await expect(page.getByTestId("stat-tiles")).toHaveCount(0);
  const before = (await page.getByRole("heading", { level: 1 }).boundingBox())!;
  release();
  await expect(page.getByTestId("stat-tiles")).toBeVisible();
  // and the title does not move when the page arrives
  const after = (await page.getByRole("heading", { level: 1 }).boundingBox())!;
  expect(after.y).toBe(before.y);
  expect(after.x).toBe(before.x);
});

test("on the way to a wine from Home, the wine's shape is shown, not the cellar's", async ({
  page,
  request,
}) => {
  const seeded = await seedRedesignCellar(page, request);
  await page.goto("/");
  await page.waitForLoadState("networkidle");
  const release = await hold(page, `/cellar/${seeded.photo}`);
  // as a link on Home would: fetch ahead what Next fetches ahead for a link in view, then go
  await page.evaluate(async (to) => {
    const router = (
      window as unknown as {
        next: { router: { prefetch(u: string): void; push(u: string): void } };
      }
    ).next.router;
    router.prefetch(to);
    await new Promise((done) => setTimeout(done, 1200));
    router.push(to);
  }, `/cellar/${seeded.photo}`);
  await expect(page.getByRole("status", { name: "Loading" })).toBeVisible();
  // Coming from Home, the first segment that is new is the cellar's, so its loading file is the one shown: it has
  // to look at the address, or a wine would load under the cellar's title and grid.
  await expect(page.getByRole("heading", { level: 1, name: "Cellar" })).toHaveCount(0);
  release();
  await expect(page.getByRole("heading", { level: 1, name: /Château Musar Rouge/ })).toBeVisible();
});
