import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/**
 * The six screen prototypes of Redesign 2.0 (/design/prototypes), in Maison and Noir: how each looks, that each
 * passes the automated accessibility rules, and that what they promise to do works (a filter narrows the cellar, an
 * opened bottle is counted everywhere, a scanned bottle lands in the cellar). Everything they show is made up and
 * lives in the page's memory: no account, no database, no AI call.
 *
 * On a phone the picture is the screen as it opens; on a desktop it is the phone-sized frame.
 */
const THEMES = [
  ["maison", "light"],
  ["noir", "dark"],
] as const;
const SCREENS = ["home", "cellar", "wine", "sommelier", "insights", "scan"] as const;

async function open(page: Page, screen: string) {
  await page.goto(`/design/prototypes/${screen}`);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForLoadState("networkidle");
}

const frame = (page: Page) => page.locator("[data-prototype]");

for (const [theme, scheme] of THEMES) {
  test.describe(theme, () => {
    test.use({ colorScheme: scheme });

    for (const screen of SCREENS) {
      test(`${screen} looks as it did and passes the accessibility rules`, async ({
        page,
        isMobile,
      }) => {
        await open(page, screen);
        await expect(frame(page)).toHaveAttribute("data-prototype", screen);
        const name = `prototype-${screen}-${theme}.png`;
        if (isMobile) await expect.soft(page).toHaveScreenshot(name);
        else await expect.soft(frame(page)).toHaveScreenshot(name);

        const results = await new AxeBuilder({ page })
          .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
          .analyze();
        expect(
          results.violations.map(
            (v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`,
          ),
        ).toEqual([]);
      });
    }
  });
}

test.describe("what the prototypes do", () => {
  test("a type filter narrows the cellar and says how many are left", async ({ page }) => {
    await open(page, "cellar");
    await page.getByRole("button", { name: /^Wit/ }).click();
    await expect(page.getByText("3 van 12 wijnen")).toBeVisible();
    await expect(frame(page).getByRole("link", { name: /Chablis/ })).toBeVisible();
    await expect(frame(page).getByRole("link", { name: /Grand Vin/ })).toHaveCount(0);
    await page.getByRole("button", { name: "Alle types" }).click();
    await expect(page.getByText("3 van 12 wijnen")).toHaveCount(0);
  });

  test("the cellar shows its racks, and a place says which wine lies there", async ({ page }) => {
    await open(page, "cellar");
    await page.getByRole("radio", { name: "Rekken" }).click();
    await expect(page.getByText("19 van 24 plekken")).toBeVisible();
    const place = page.getByRole("button", { name: /^Rij 1, plek 2:/ }).first();
    await place.click();
    await expect(place).toHaveAttribute("aria-pressed", "true");
  });

  test("a bottle opened on the wine page is one less on Home", async ({ page }) => {
    await open(page, "cellar");
    await frame(page)
      .getByRole("link", { name: /Grand Vin/ })
      .first()
      .click();
    await expect(page).toHaveURL(/\/design\/prototypes\/wine\?w=/);
    await page.getByRole("button", { name: "Open een fles" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Open 1 fles" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    // through the prototype's own tab bar: a reload would bring the first state back
    await page
      .getByRole("navigation", { name: "Hoofdmenu (prototype)" })
      .getByRole("link", { name: "Home" })
      .click();
    await expect(page).toHaveURL(/\/design\/prototypes\/home/);
    await expect(page.getByRole("list", { name: "Je kelder in cijfers" })).toContainText("40");
  });

  test("the sommelier answers with a card and says the answer was written in advance", async ({
    page,
  }) => {
    await open(page, "sommelier");
    await page.getByRole("button", { name: /Wat past bij stoofvlees/ }).click();
    await expect(page.getByText(/vooraf geschreven, geen\s+AI-aanroep/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Open deze fles" })).toBeVisible();
  });

  test("a scanned bottle is checked, added, and counted", async ({ page }) => {
    await open(page, "scan");
    await page.getByRole("button", { name: "Maak een foto van het etiket" }).click();
    await expect(page.getByText("Gelezen van het etiket").first()).toBeVisible();
    await page.getByRole("button", { name: "Toevoegen aan kelder" }).click();
    await expect(page.getByRole("heading", { name: "Toegevoegd" })).toBeVisible();
    await expect(page.getByText(/Je kelder telt nu/)).toContainText("43");
  });

  test("a chart in Insights shows the wines behind a choice", async ({ page }) => {
    await open(page, "insights");
    await page.getByRole("button", { name: /Over hoogtepunt/ }).click();
    await expect(frame(page).getByRole("link", { name: /Sauternes/ })).toBeVisible();
  });
});
