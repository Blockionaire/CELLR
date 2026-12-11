import { expect, test, type Page } from "@playwright/test";
import { aiWindow, apiClient, arrive, audit } from "./helpers";

const shot = (name: string) => `test-results/shots/${name}.png`;
const project = () => test.info().project.name;
type Call = Awaited<ReturnType<typeof apiClient>>["call"];

const THIS_YEAR = new Date().getFullYear();

/**
 * Home with bottles to open (Redesign 2.0 phase 2c). Three wines have a window of their own (the AI's, for this very
 * wine), so the existing rule puts them forward, the most pressing first: past its window, then near its end, then
 * in the middle of it. Two more have only the rough rule or no year: those are never put forward. The windows are
 * chosen so the phase is the same on every day of the year.
 */
const WINES = [
  {
    name: "Old Claret",
    year: THIS_YEAR - 18,
    quantity: 1,
    window: [THIS_YEAR - 15, THIS_YEAR - 6],
  }, // past
  {
    name: "Late Claret",
    year: THIS_YEAR - 10,
    quantity: 3,
    window: [THIS_YEAR - 8, THIS_YEAR + 1],
  }, // drink soon
  {
    name: "Prime Claret",
    year: THIS_YEAR - 6,
    quantity: 2,
    window: [THIS_YEAR - 4, THIS_YEAR + 6],
  }, // at its best
  { name: "Rough Old", year: THIS_YEAR - 18, quantity: 1, window: null }, // only the rough rule: unsure
  { name: "Plain Blend", year: null, quantity: 1, window: null }, // non-vintage: no window
] as const;

async function furnish(call: Call, householdId: string) {
  const fridge = (
    await call("post", "/storage", { label: "Fridge", kind: "fridge", rows: 4, cols: 5 }, 201)
  ).body as { id: string };
  for (const { name, year, quantity, window } of WINES) {
    const w = (
      await call(
        "post",
        "/wines",
        { producer: "Château Test", name, type: "red", countryCode: "FR", region: "Bordeaux" },
        201,
      )
    ).body as { id: string };
    await call("post", "/bottles", { wineId: w.id, year, quantity, locationId: fridge.id }, 201);
    if (window) await aiWindow(householdId, name, window[0], window[1]);
  }
}

const hero = (page: Page) => page.getByTestId("tonight-hero");
const other = (page: Page) => page.getByRole("button", { name: "Show another bottle for tonight" });

test.describe("Home with a bottle for tonight", () => {
  test("the most pressing bottle is put forward with its reason, and leads to its page", async ({
    page,
    request,
  }) => {
    const { email, householdId } = await arrive(page, "pick");
    const { call } = await apiClient(request, email);
    await furnish(call, householdId);
    await page.goto("/");

    await expect(hero(page).getByRole("heading", { name: "Old Claret" })).toBeVisible();
    const why = page.getByTestId("tonight-why");
    // The reason is the cellar's own: where the wine is in its own window, that window, and how many are left.
    await expect(why).toContainText("Past its best");
    await expect(why).toContainText(`${THIS_YEAR - 15}–${THIS_YEAR - 6}`);
    await expect(why).toContainText("Your last bottle.");
    // Nothing on the page is wider than the page (the bottle stands above the card, not beside the screen).
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    await page.screenshot({ path: shot(`home-pick-${project()}`), fullPage: true });

    await hero(page).getByRole("link", { name: "View bottle" }).click();
    await expect(page).toHaveURL(/\/cellar\/[0-9a-f-]{36}$/);
    await expect(page.getByRole("heading", { name: "Old Claret" }).first()).toBeVisible();
  });

  test("Something else walks through the bottles the list names, in the same order, and comes back round", async ({
    page,
    request,
  }) => {
    const { email, householdId } = await arrive(page, "pickother");
    const { call } = await apiClient(request, email);
    await furnish(call, householdId);
    await page.goto("/");

    // The list beside (or under) tonight: the same wines, most pressing first; never one with only a rough guess.
    const best = page.getByRole("region", { name: "At their best now" });
    await expect(best.getByRole("link")).toHaveText(["Old Claret", "Late Claret", "Prime Claret"]);
    await expect(page.getByRole("link", { name: "Rough Old" })).toHaveCount(1); // only under "Recently added"
    await expect(best.getByText("Past its best")).toBeVisible();
    await expect(best.getByText("Drink soon")).toBeVisible();
    await expect(best.getByText("At its best")).toBeVisible();

    const first = await hero(page).getAttribute("data-pick");
    await other(page).click();
    await expect(hero(page).getByRole("heading", { name: "Late Claret" })).toBeVisible();
    await expect(page.getByTestId("tonight-why")).toContainText("Drink soon");
    await expect(page.getByTestId("tonight-why")).toContainText("You have 3.");
    expect(await hero(page).getAttribute("data-pick")).not.toBe(first);
    // The words that change are announced; the button stays where the finger is.
    await expect(hero(page).locator("[aria-live=polite]")).toContainText("Late Claret");
    await expect(other(page)).toBeFocused();

    await other(page).press("Enter");
    await expect(hero(page).getByRole("heading", { name: "Prime Claret" })).toBeVisible();
    await expect(page.getByTestId("tonight-why")).toContainText("At its best");
    await other(page).press("Enter");
    await expect(hero(page).getByRole("heading", { name: "Old Claret" })).toBeVisible();
    expect(await hero(page).getAttribute("data-pick")).toBe(first);

    // The bottle in the list leads to its wine.
    await best.getByRole("link", { name: "Prime Claret" }).click();
    await expect(page).toHaveURL(/\/cellar\/[0-9a-f-]{36}$/);
    await expect(page.getByRole("heading", { name: "Prime Claret" }).first()).toBeVisible();
  });

  test("choosing by what is on the table, and the numbers, are one tap away", async ({
    page,
    request,
  }) => {
    const { email, householdId } = await arrive(page, "pickways");
    const { call } = await apiClient(request, email);
    await furnish(call, householdId);
    await page.goto("/");

    // 8 bottles of 5 wines; nothing was priced, so no amount is shown (never a made-up one).
    await expect(page.getByTestId("home-summary")).toHaveText(/^8 bottles · 5 wines$/);
    await page.getByRole("link", { name: /View insights/ }).click();
    await expect(page).toHaveURL(/\/insights$/);

    await page.goto("/");
    // The way into food pairing says what it does in full, and what for.
    const pairing = hero(page).getByRole("link", { name: "Help me choose, with your meal" });
    await expect(pairing.getByText("Help me choose", { exact: true })).toBeVisible();
    expect(
      await page.getByTestId("tonight-hint").evaluate((el) => el.scrollWidth <= el.clientWidth),
      "the hint is not cut off",
    ).toBe(true);
    await pairing.click();
    await expect(page).toHaveURL(/\/tonight$/);
    await expect(page.getByRole("button", { name: "Steak tonight" })).toBeVisible();
  });

  test("dark glass is lit in Noir only, and the page is accessible in both themes", async ({
    page,
    request,
  }) => {
    const { email, householdId } = await arrive(page, "picklit");
    const { call } = await apiClient(request, email);
    await furnish(call, householdId);
    await page.goto("/");
    await expect(hero(page).getByRole("heading", { name: "Old Claret" })).toBeVisible();

    const halo = page
      .getByRole("region", { name: "At their best now" })
      .getByTestId("bottle-halo")
      .first();
    const light = () =>
      halo.evaluate((el) => {
        // the halo's own colour, as the browser resolves the token in this theme
        const probe = document.createElement("span");
        probe.style.color = "var(--bottle-halo)";
        el.append(probe);
        const colour = getComputedStyle(probe).color;
        probe.remove();
        return colour;
      });
    for (const scheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      if (scheme === "light") expect(await light()).toMatch(/rgba\(0, 0, 0, 0\)|transparent/);
      else expect(await light()).toMatch(/rgba\(255, 226, 178, 0\.2\)/);
      await page.waitForTimeout(900);
      await expect.poll(() => audit(page)).toEqual([]);
      // also with another bottle put forward
      await other(page).click();
      await page.waitForTimeout(500);
      await expect.poll(() => audit(page)).toEqual([]);
      await page.screenshot({ path: shot(`home-pick-${scheme}-${project()}`), fullPage: true });
    }
  });

  test("a row of four bottles to open never makes the page wider than the screen", async ({
    page,
    request,
  }) => {
    const { email, householdId } = await arrive(page, "pickwide");
    const { call } = await apiClient(request, email);
    await furnish(call, householdId);
    // a fourth wine to open, early in the best of its window: the list wraps to a second row on a wide screen
    const w = (
      await call(
        "post",
        "/wines",
        {
          producer: "Château Test",
          name: "Steady Claret",
          type: "red",
          countryCode: "FR",
          region: "Bordeaux",
        },
        201,
      )
    ).body as { id: string };
    await call("post", "/bottles", { wineId: w.id, year: THIS_YEAR - 5, quantity: 1 }, 201);
    await aiWindow(householdId, "Steady Claret", THIS_YEAR - 3, THIS_YEAR + 9);

    const sizes =
      project() === "phone"
        ? [
            { width: 390, height: 844 },
            { width: 844, height: 390 },
          ]
        : [
            { width: 768, height: 1024 },
            { width: 1024, height: 768 },
            { width: 1280, height: 800 },
            { width: 1440, height: 900 },
          ];
    for (const size of sizes) {
      await page.setViewportSize(size);
      await page.goto("/");
      const best = page.getByRole("region", { name: "At their best now" });
      await expect(best.getByRole("link")).toHaveText([
        "Old Claret",
        "Late Claret",
        "Prime Claret",
        "Steady Claret",
      ]);
      const widths = await page.evaluate(() => ({
        page: document.documentElement.scrollWidth,
        screen: document.documentElement.clientWidth,
      }));
      expect(widths.page, `at ${size.width}px`).toBeLessThanOrEqual(widths.screen);
      // every bottle of the list can be reached: in view, or by scrolling the row
      await best.getByRole("link", { name: "Steady Claret" }).scrollIntoViewIfNeeded();
      await expect(best.getByRole("link", { name: "Steady Claret" })).toBeInViewport();
    }
  });

  test("with reduced motion the bottle changes at once", async ({ page, request }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    const { email, householdId } = await arrive(page, "pickstill");
    const { call } = await apiClient(request, email);
    await furnish(call, householdId);
    await page.goto("/");
    await other(page).click();
    await expect(hero(page).getByRole("heading", { name: "Late Claret" })).toBeVisible();
    const running = await hero(page).evaluate((el) =>
      el
        .getAnimations({ subtree: true })
        .filter(
          (a) => a.playState === "running" && Number(a.effect?.getTiming().duration ?? 0) > 50,
        )
        .map((a) => (a as CSSAnimation).animationName ?? "transition"),
    );
    expect(running).toEqual([]);
  });
});
