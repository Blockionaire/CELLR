import { expect, test, type Page } from "@playwright/test";
import { apiClient, arrive, chooseFile, makeJpeg, STACK } from "./helpers";

/**
 * Scanner 2.0, looked at: every major screen of the new scanner on five screen sizes and in both themes, saved as
 * pictures for the sprint's before/after comparison (docs/sprints/scanner-2/shots/after), with rough timings of the
 * main steps. Run by hand (`SCANNER2_SHOTS=1 pnpm e2e scanner2-visual --project=desktop`): it writes into docs, so it
 * is skipped in an ordinary run. What it shows is a desktop Chromium drawing phone-sized pages against the local
 * stack and a programmed model: it says nothing about a real phone's camera, and its timings are not production's.
 */

const OUT = "../../docs/sprints/scanner-2/shots/after";
const DEVICES = [
  { id: "iphone-se", width: 375, height: 667 },
  { id: "iphone-13", width: 390, height: 844 },
  { id: "iphone-max", width: 430, height: 932 },
  { id: "android", width: 412, height: 915 },
  { id: "desktop", width: 1280, height: 800 },
] as const;

const label = (over: Record<string, unknown> = {}) => ({
  is_wine_label: true,
  producer: "Château Margaux",
  wine_name: "Pavillon Rouge",
  vintage: 2015,
  non_vintage: false,
  wine_type: "red",
  country_code: "FR",
  region: "Bordeaux",
  appellation: "Margaux",
  grapes: [],
  abv_percent: 13.5,
  volume_ml: 750,
  text_seen: "x",
  confidence: { producer: "high", wine_name: "high", vintage: "high" },
  ...over,
});
let n = 0;
const size = () => ({ width: 700 + (n += 1) * 3 + (Date.now() % 97), height: 900 + n * 7 });
const program = (s: { width: number; height: number }, content: unknown) =>
  fetch(`${STACK}/__test/openai`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...s, content }),
  });
const snap = (page: Page, name: string, fullPage = false) =>
  page.screenshot({ path: `${OUT}/${name}.png`, fullPage });

test.describe.configure({ mode: "serial" });
test.skip(!process.env.SCANNER2_SHOTS, "writes screenshots into docs: run by hand");

test("the new scanner, on five screens and in both themes", async ({ browser, request }) => {
  test.setTimeout(600_000);
  const timings: Record<string, number> = {};
  for (const d of DEVICES) {
    for (const theme of d.id === "iphone-13"
      ? (["light", "dark"] as const)
      : (["light"] as const)) {
      const context = await browser.newContext({
        viewport: { width: d.width, height: d.height },
        deviceScaleFactor: 2,
        isMobile: d.id !== "desktop",
        hasTouch: d.id !== "desktop",
        colorScheme: theme,
      });
      const page = await context.newPage();
      const { email } = await arrive(page, "s2shots");
      const { call } = await apiClient(request, email);
      await call(
        "post",
        "/storage",
        { label: "Wine fridge", kind: "fridge", rows: 3, cols: 4 },
        201,
      );
      await call(
        "post",
        "/wines",
        {
          producer: "Château Margaux",
          name: "Pavillon Rouge",
          type: "red",
          countryCode: "FR",
          region: "Bordeaux",
        },
        201,
      );
      await call(
        "post",
        "/wines",
        {
          producer: "Domaine Leflaive",
          name: "Puligny-Montrachet",
          type: "white",
          countryCode: "FR",
          region: "Burgundy",
        },
        201,
      );
      const tag = `${d.id}-${theme}`;
      const full = d.id === "iphone-13";

      const t0 = Date.now();
      await page.goto("/scan");
      await expect(page.getByTestId("shutter")).toBeVisible();
      timings[`${tag}:shutter_ms`] = Date.now() - t0;
      await page.waitForLoadState("networkidle");
      await snap(page, `capture-single-${tag}`);

      if (full) {
        const s = size();
        await program(s, label());
        const t1 = Date.now();
        await chooseFile(page.locator('input[type="file"]').first(), {
          name: "a.jpg",
          mimeType: "image/jpeg",
          buffer: await makeJpeg(page, s),
        });
        await expect(page.getByRole("heading", { name: "We found it" })).toBeVisible();
        timings[`${tag}:photo_to_review_ms`] = Date.now() - t1;
        await page.waitForTimeout(400);
        await snap(page, `review-found-top-${tag}`);
        await snap(page, `review-found-${tag}`, true);
        await page.getByRole("button", { name: "One more" }).click();
        await page.getByRole("button", { name: "One more" }).click();
        await snap(page, `review-quantity-${tag}`);
        const t2 = Date.now();
        await page.getByRole("button", { name: /^Add 3 bottles/ }).click();
        await expect(page.getByText(/3 bottles of Château Margaux/)).toBeVisible();
        timings[`${tag}:add_to_done_ms`] = Date.now() - t2;
        await page.waitForTimeout(600);
        await snap(page, `done-${tag}`, true);
        await page.goto("/scan");
        await page.waitForLoadState("networkidle");
      }

      if (d.id === "iphone-13" || d.id === "desktop" || d.id === "iphone-se") {
        await page.getByRole("radio", { name: "Bulk" }).click();
        await snap(page, `capture-bulk-empty-${tag}`);
        const sizes = [size(), size(), size(), size(), size()];
        await program(sizes[0]!, label());
        await program(
          sizes[1]!,
          label({
            producer: "Domaine Leflaive",
            wine_name: "Puligny-Montrachet",
            wine_type: "white",
            vintage: 2019,
            region: "Burgundy",
          }),
        );
        await program(
          sizes[2]!,
          label({
            producer: "Ridge",
            wine_name: "Monte Bello",
            vintage: null,
            confidence: { producer: "low", wine_name: "high", vintage: "low" },
          }),
        );
        await program(sizes[3]!, label());
        await program(sizes[4]!, { is_wine_label: false });
        const t3 = Date.now();
        await chooseFile(
          page.locator('input[type="file"]:not([capture])'),
          await Promise.all(
            sizes.map(async (s, i) => ({
              name: `${i}.jpg`,
              mimeType: "image/jpeg",
              buffer: await makeJpeg(page, s),
            })),
          ),
        );
        await expect(page.getByTestId("capture-count")).toContainText("5/20");
        await expect(
          page.getByTestId("capture-tray").locator('li[data-status="ready"]'),
        ).toHaveCount(5, { timeout: 30_000 });
        timings[`${tag}:batch5_ready_ms`] = Date.now() - t3;
        await page.waitForTimeout(400);
        await snap(page, `capture-bulk-tray-${tag}`);

        await page.getByTestId("capture-review").click();
        await expect(page.getByTestId("workspace")).toBeVisible();
        await page.waitForTimeout(500);
        await snap(page, `workspace-${tag}`, true);
        await snap(page, `workspace-top-${tag}`);

        if (full) {
          // one approved on its row, one merged into it
          await page.getByTestId("row-approve").first().click();
          await page.getByTestId("row-merge").first().click();
          await expect(page.getByTestId("workspace-merge")).toBeVisible();
          await page.waitForTimeout(400);
          await snap(page, `workspace-merge-${tag}`);
          await page.getByRole("button", { name: /^Yes, 2 bottles/ }).click();
          await page.waitForTimeout(500);
          await snap(page, `workspace-reviewed-${tag}`, true);

          // the next one that needs the person, on the review
          await page.getByTestId("workspace-review-next").click();
          await expect(page.getByTestId("scan-review")).toBeVisible();
          await page.waitForTimeout(500);
          await snap(page, `bulk-review-top-${tag}`);
          await snap(page, `bulk-review-${tag}`, true);
          await page.getByTestId("batch-position").getByRole("button").click();

          // a refresh in the middle: the batch is still there
          await page.reload();
          await expect(page.getByTestId("batch-resume")).toBeVisible();
          await snap(page, `resume-notice-${tag}`);
          await page.getByTestId("batch-resume").getByRole("button").click();
          await expect(page.getByTestId("workspace")).toBeVisible();
          await page.waitForTimeout(400);
          await snap(page, `workspace-restored-${tag}`);

          await page.getByTestId("workspace-add-reviewed").click();
          await expect(page.getByTestId("workspace-confirm")).toBeVisible();
          await page.getByRole("radio", { name: /Wine fridge/ }).click();
          await page.waitForTimeout(400);
          await snap(page, `workspace-confirm-${tag}`);
          const t4 = Date.now();
          await page.getByTestId("workspace-confirm-add").click();
          await expect(page.locator('[data-testid="series"] li[data-status="done"]')).toHaveCount(
            1,
          );
          timings[`${tag}:bulk_add_ms`] = Date.now() - t4;

          // the rest: one confirmed on the review, the others left out
          await page.getByTestId("workspace-review-next").click();
          await page.getByRole("button", { name: /^Confirm & / }).click();
          for (let i = 0; i < 3; i++) {
            const skip = page.getByRole("button", { name: "Skip this photo" });
            if (!(await skip.isVisible().catch(() => false))) break;
            await skip.click();
            await page.waitForTimeout(250);
          }
          await expect(page.getByTestId("series-summary")).toBeVisible({ timeout: 15_000 });
          await page.waitForTimeout(800);
          await snap(page, `complete-${tag}`, true);
        }
      }
      await context.close();
    }
  }
  console.log("SCANNER2_TIMINGS " + JSON.stringify(timings));
});
