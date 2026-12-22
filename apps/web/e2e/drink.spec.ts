import { expect, test } from "@playwright/test";
import { aiWindow, apiClient, arrive, audit, choose } from "./helpers";

const shot = (name: string) => `test-results/shots/${name}.png`;
const project = () => test.info().project.name;
type Call = Awaited<ReturnType<typeof apiClient>>["call"];

const THIS_YEAR = new Date().getFullYear();

/**
 * A Bordeaux red's rough window is 3–10 years after the harvest (no price, no quality words in the name).
 * "Old Claret" also has the AI's window for this very wine, which says it is past it: only such a window may
 * say so. "Rough Old" has only the rough rule, which would say the same: that must come out as "not enough
 * information", never as "past its best" (regression: Château Musar 2016 on Home, audit of 18 Oct 2026).
 */
const WINES = [
  { name: "Old Claret", year: THIS_YEAR - 18 }, // past, according to its own (AI) window
  { name: "Rough Old", year: THIS_YEAR - 18 }, // only the rough rule: unsure
  { name: "Prime Claret", year: THIS_YEAR - 6 }, // in the middle of its window
  { name: "Young Claret", year: THIS_YEAR - 1 }, // opens in a couple of years
  { name: "Plain Blend", year: null }, // non-vintage: no window
];

async function furnish(call: Call, householdId: string) {
  const fridge = (
    await call("post", "/storage", { label: "Fridge", kind: "fridge", rows: 4, cols: 5 }, 201)
  ).body as { id: string };
  for (const { name, year } of WINES) {
    const w = (
      await call(
        "post",
        "/wines",
        { producer: "Château Test", name, type: "red", countryCode: "FR", region: "Bordeaux" },
        201,
      )
    ).body as { id: string };
    await call("post", "/bottles", { wineId: w.id, year, quantity: 1, locationId: fridge.id }, 201);
  }
  await aiWindow(householdId, "Old Claret", THIS_YEAR - 15, THIS_YEAR - 6);
}

const card = (page: import("@playwright/test").Page, name: string) =>
  page.locator("article", { hasText: name });

test.describe("when to drink it", () => {
  test("every card says where its wine stands; non-vintage says nothing", async ({
    page,
    request,
  }) => {
    const { email, householdId } = await arrive(page, "drink");
    const { call } = await apiClient(request, email);
    await furnish(call, householdId);
    await page.goto("/cellar");
    await expect(card(page, "Old Claret").getByText("Past its best")).toBeVisible();
    // The rough rule alone never says "past its best" (nor anything else late).
    await expect(card(page, "Rough Old").getByText(/Past its best|Drink soon/)).toHaveCount(0);
    await expect(card(page, "Prime Claret").getByText("At its best")).toBeVisible();
    await expect(card(page, "Young Claret").getByText("Not yet")).toBeVisible();
    // No year to count from: no label at all, rather than a made-up one.
    await expect(
      card(page, "Plain Blend").getByText(/best|Not yet|Drink soon|Opening up/),
    ).toHaveCount(0);
    await page.screenshot({ path: shot(`drink-cards-${project()}`), fullPage: true });
  });

  test("the wine's page shows its window, today, and says it is a guess", async ({
    page,
    request,
  }) => {
    const { email, householdId } = await arrive(page, "drinkpage");
    const { call } = await apiClient(request, email);
    await furnish(call, householdId);
    await page.goto("/cellar");
    await page.getByRole("link", { name: "Prime Claret" }).click();
    const section = page.locator("section", {
      has: page.getByRole("heading", { name: "When to drink it" }),
    });
    await expect(section.getByText("At its best").first()).toBeVisible();
    await expect(section.getByTestId("drink-explain")).toContainText("the stretch it was made for");
    // The window: 3–10 years after the harvest.
    await expect(section.getByText(String(THIS_YEAR - 3), { exact: true })).toBeVisible();
    await expect(section.getByText(String(THIS_YEAR + 4), { exact: true })).toBeVisible();
    await expect(section.getByText("Today")).toBeVisible();
    await expect(section.getByText(/A guess, not a verdict/)).toBeVisible();
    await expect(section.getByTestId("drink-basis")).toHaveText("Rough estimate");
    await page.screenshot({ path: shot(`drink-page-${project()}`), fullPage: true });

    // Late in a rough window: "not enough information", no chart, and a pointer to the AI.
    await page.goto("/cellar");
    await page.getByRole("link", { name: "Rough Old" }).click();
    const rough = page.locator("section", {
      has: page.getByRole("heading", { name: "When to drink it" }),
    });
    await expect(rough.getByTestId("drink-uncertain")).toHaveText("Not enough information");
    await expect(rough.getByTestId("drink-explain")).toContainText("too uncertain");
    await expect(rough.getByText("Past its best")).toHaveCount(0);
    await expect(rough.getByText("Today")).toHaveCount(0);

    // Its own (AI) window may say it plainly, and says where it comes from.
    await page.goto("/cellar");
    await page.getByRole("link", { name: "Old Claret" }).click();
    const own = page.locator("section", {
      has: page.getByRole("heading", { name: "When to drink it" }),
    });
    await expect(own.getByText("Past its best").first()).toBeVisible();
    await expect(own.getByTestId("drink-basis")).toHaveText("AI estimate");

    await page.goto("/cellar");
    await page.getByRole("link", { name: "Young Claret" }).click();
    await expect(page.getByTestId("drink-explain")).toContainText("Give it time");
    await page.goto("/cellar");
    await page.getByRole("link", { name: "Plain Blend" }).click();
    await expect(page.getByTestId("drink-explain")).toContainText("no year to count from");
  });

  test("filter by what can be opened, and sort by what to open first", async ({
    page,
    request,
  }) => {
    const { email, householdId } = await arrive(page, "drinkfilter");
    const { call } = await apiClient(request, email);
    await furnish(call, householdId);
    await page.goto("/cellar");
    const titles = () => page.locator("article h3").allTextContents();

    // Each choice is pressed once the one before it shows (helpers.ts `choose`): a press made while the list is
    // still being redrawn for the previous one is dropped, and "Show 1 wine" would then still be the old count.
    await page.getByRole("button", { name: /^Filter/ }).click();
    const sheet = page.getByRole("dialog", { name: "Filter and sort" });
    await choose(sheet.getByRole("button", { name: "Ready now" }));
    await sheet.getByRole("button", { name: /^Show 1 wine/ }).click();
    await expect.poll(titles).toEqual(["Prime Claret"]);

    const again = page.getByRole("dialog", { name: "Filter and sort" });
    await page.getByRole("button", { name: /^Filter/ }).click();
    await choose(again.getByRole("button", { name: "Ready now" }), false);
    await choose(again.getByRole("button", { name: "Drink soon" }));
    await again.getByRole("button", { name: /^Show 1 wine/ }).click();
    await expect.poll(titles).toEqual(["Old Claret"]);

    await page.getByRole("button", { name: /^Filter/ }).click();
    await choose(again.getByRole("button", { name: "Drink soon" }), false);
    await choose(again.getByRole("button", { name: "Still waiting" }));
    await again.getByRole("button", { name: /^Show 1 wine/ }).click();
    await expect.poll(titles).toEqual(["Young Claret"]);

    await page.getByRole("button", { name: /^Filter/ }).click();
    await choose(again.getByRole("button", { name: "Still waiting" }), false);
    await choose(again.getByRole("button", { name: "Drink first" }));
    await again.getByRole("button", { name: /^Show 5 wines/ }).click();
    // Past its best first, then in its window, then not yet, and the wines nothing can be said about last.
    await expect
      .poll(async () => (await titles()).slice(0, 3))
      .toEqual(["Old Claret", "Prime Claret", "Young Claret"]);
    expect((await titles()).slice(3).sort()).toEqual(["Plain Blend", "Rough Old"]);
  });

  test("Home puts what should be opened soon on top of the list", async ({ page, request }) => {
    const { email, householdId } = await arrive(page, "drinkhome");
    const { call } = await apiClient(request, email);
    await furnish(call, householdId);
    await page.goto("/");
    // The one wine with a window of its own is past it: the most pressing to open, so it stands under "Time to
    // open" with its phase said in words, and an honest line about what that means.
    const soon = page.getByRole("region", { name: "Time to open" });
    await expect(soon.getByRole("link", { name: "Old Claret" })).toBeVisible();
    await expect(soon.getByText("Past its best", { exact: true })).toBeVisible();
    await expect(soon.getByTestId("past-note")).toHaveText(
      "Past its best is an estimate. Such a bottle can still surprise: open it soon.",
    );
    // The rough rule alone never puts a wine here, however old (the Musar case).
    await expect(soon.getByRole("link", { name: "Rough Old" })).toHaveCount(0);
    // A wine in the middle of its window (by the rough rule only) is not put forward either.
    await expect(soon.getByRole("link", { name: "Prime Claret" })).toHaveCount(0);
    // Pressing is not the same as recommended: a wine past its window is never tonight's suggestion, so Home asks
    // its question, as it does for a cellar with nothing to suggest.
    const hero = page.getByTestId("tonight-hero");
    await expect(
      hero.getByRole("heading", { name: "What should we drink tonight?" }),
    ).toBeVisible();
    await expect(hero.getByText("Old Claret")).toHaveCount(0);
    await expect(hero.getByRole("link", { name: "View bottle" })).toHaveCount(0);
    await expect(hero.getByRole("link", { name: "Help me choose" })).toBeVisible();
  });

  test("it is accessible in both themes", async ({ page, request }) => {
    const { email, householdId } = await arrive(page, "drinka11y");
    const { call } = await apiClient(request, email);
    await furnish(call, householdId);
    for (const path of ["/", "/cellar"]) {
      await page.goto(path);
      for (const scheme of ["light", "dark"] as const) {
        await page.emulateMedia({ colorScheme: scheme });
        await expect.poll(() => audit(page)).toEqual([]);
      }
    }
    await page.goto("/cellar");
    await page.getByRole("link", { name: "Prime Claret" }).click();
    for (const scheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await expect.poll(() => audit(page)).toEqual([]);
      await page.screenshot({ path: shot(`drink-page-${scheme}-${project()}`), fullPage: true });
    }
  });
});
