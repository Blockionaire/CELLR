import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/**
 * The design system gallery, section by section, in Maison (light) and Noir (dark). Every section of /design is one
 * picture, so a change shows up where it was made and the diff stays small enough to review. A section that is added
 * needs its picture taken and committed with it; a section whose picture changed needs a person to look at it
 * (docs/sprints/redesign-2/VISUAL-REGRESSION.md).
 */
const THEMES = [
  ["maison", "light"],
  ["noir", "dark"],
] as const;

const slug = (title: string) =>
  title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

async function open(page: Page, path: string) {
  await page.goto(path);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForLoadState("networkidle");
}

for (const [theme, scheme] of THEMES) {
  test.describe(theme, () => {
    test.use({ colorScheme: scheme });

    test("every section of the gallery looks as it did", async ({ page }) => {
      await open(page, "/design");
      const sections = page.locator("section:has(> h2)");
      const titles = await sections.locator("> h2").allTextContents();
      expect(titles.length, "the gallery has sections").toBeGreaterThan(5);
      expect(new Set(titles).size, "section titles are unique: each names a picture").toBe(
        titles.length,
      );
      for (const [i, title] of titles.entries())
        await expect.soft(sections.nth(i), title).toHaveScreenshot(`${slug(title)}-${theme}.png`);
    });

    // The same rules as the end-to-end suite's audit of this page (e2e/smoke.spec.ts, e2e/helpers.ts). That suite
    // does not run on pull requests, and this one does: a primitive that fails them is caught before a merge.
    test("the gallery passes the automated accessibility rules", async ({ page }) => {
      await open(page, "/design");
      const results = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
        .analyze();
      expect(
        results.violations.map(
          (v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`,
        ),
      ).toEqual([]);
    });

    test("the sheet looks as it did", async ({ page }) => {
      await open(page, "/design");
      await page.getByRole("button", { name: "Open a sheet" }).click();
      const sheet = page.getByRole("dialog");
      await expect(sheet).toBeVisible();
      await expect(sheet).toHaveScreenshot(`sheet-open-${theme}.png`);
    });
  });
}
