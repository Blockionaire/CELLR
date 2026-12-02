import { expect, test, type Page } from "@playwright/test";
import fs from "node:fs";
import { apiClient, arrive, chooseFile, makeJpeg, MILESTONE1_URL, STACK } from "./helpers";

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
const program = (s: { width: number; height: number }, content: unknown, delayMs = 0) =>
  fetch(`${STACK}/__test/openai`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...s, content, delayMs }),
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

/**
 * The states between the main screens, each with its picture (iPhone 13, both themes): the camera asked for, refused
 * and absent; a label being read; a reading that is unsure, that failed, and of a wine nobody added yet; the
 * invitation to photograph the bottle (the card of a single scan, the row of a batch) and its sheet; being offline;
 * a batch open in another tab; a workspace with nothing in it; the Premium sheet; the profiles on the last screen.
 * And one short film of a batch, from the first photo to the last screen (light only).
 */
test("the states in between, in both themes", async ({ browser, request }) => {
  test.setTimeout(900_000);
  for (const theme of ["light", "dark"] as const) {
    const tag = `iphone-13-${theme}`;
    const phone = {
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
      colorScheme: theme,
    } as const;
    const single = async (page: Page, content: unknown, delayMs = 0) => {
      const s = size();
      await program(s, content, delayMs);
      await page.goto("/scan");
      await expect(page.getByTestId("shutter")).toBeVisible();
      await chooseFile(page.locator('input[type="file"]').first(), {
        name: "a.jpg",
        mimeType: "image/jpeg",
        buffer: await makeJpeg(page, s),
      });
    };

    // ---- the camera: refused, and not there at all -----------------------------------------------------------
    {
      const context = await browser.newContext(phone);
      const page = await context.newPage();
      await page.addInitScript(() => {
        navigator.mediaDevices.getUserMedia = () =>
          Promise.reject(new DOMException("no", "NotAllowedError"));
      });
      await arrive(page, "s2cam");
      await page.goto("/scan");
      await page.getByRole("button", { name: "Use the camera" }).first().click();
      await expect(page.getByText(/CELLR may not use the camera/)).toBeVisible();
      await snap(page, `camera-denied-${tag}`);
      await context.close();
    }
    {
      const context = await browser.newContext(phone);
      const page = await context.newPage();
      await page.addInitScript(() => {
        Object.defineProperty(navigator, "mediaDevices", { value: undefined });
      });
      await arrive(page, "s2nocam");
      await page.goto("/scan");
      await expect(page.getByText(/No live camera here/)).toBeVisible();
      await snap(page, `camera-unavailable-${tag}`);
      await context.close();
    }

    // ---- a single scan: being read, unsure, failed, a new wine with the invitation and its sheet -----------------
    {
      const context = await browser.newContext(phone);
      const page = await context.newPage();
      const { email } = await arrive(page, "s2states");
      const { call } = await apiClient(request, email);
      for (const [name, type] of [
        ["Pavillon Rouge", "red"],
        ["Pavillon Blanc", "white"],
      ] as const)
        await call(
          "post",
          "/wines",
          { producer: "Château Margaux", name, type, countryCode: "FR" },
          201,
        );

      await single(page, label({ producer: "Ridge", wine_name: "Monte Bello" }), 4000);
      await expect(page.getByText("Reading the label…")).toBeVisible();
      await page.waitForTimeout(900);
      await snap(page, `reading-${tag}`);
      await expect(page.getByTestId("scan-review")).toBeVisible({ timeout: 20_000 });
      await page.waitForTimeout(900);
      await snap(page, `review-new-top-${tag}`);
      await snap(page, `review-new-${tag}`, true);
      // the invitation (a new wine always gets it), and its sheet with the framing guide
      const invite = page.getByTestId("scan-photo-invite");
      await invite.scrollIntoViewIfNeeded();
      await page.evaluate(() => window.scrollBy(0, -120));
      await snap(page, `photo-invite-card-${tag}`);
      await invite.getByRole("button", { name: "Take bottle photos" }).click();
      await expect(page.getByTestId("scan-photo-sheet")).toBeVisible();
      await page.waitForTimeout(500);
      await snap(page, `photo-sheet-${tag}`);
      await page.keyboard.press("Escape");

      await single(
        page,
        label({ wine_name: null, appellation: null, region: null, wine_type: null }),
      );
      await expect(page.getByRole("heading", { name: "Is it one of these?" })).toBeVisible();
      await page.waitForTimeout(900);
      await snap(page, `review-choose-top-${tag}`);
      await snap(page, `review-choose-${tag}`, true);

      await single(page, { is_wine_label: false });
      await expect(page.getByTestId("scan-review")).toBeVisible();
      await page.waitForTimeout(900);
      await snap(page, `review-unread-top-${tag}`);

      // ---- a batch: offline, the row invitation, another tab, nothing left in it -------------------------------
      await page.goto("/scan");
      await page.getByRole("radio", { name: "Bulk" }).click();
      const sizes = [size(), size()];
      await program(sizes[0]!, label({ producer: "Ridge", wine_name: "Monte Bello" }));
      await program(sizes[1]!, label());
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
      await expect(page.getByTestId("capture-tray").locator('li[data-status="ready"]')).toHaveCount(
        2,
        { timeout: 30_000 },
      );
      await context.setOffline(true);
      await expect(page.getByTestId("scan-offline")).toBeVisible();
      await page.waitForTimeout(300);
      await snap(page, `capture-offline-${tag}`);
      await context.setOffline(false);
      await expect(page.getByTestId("scan-offline")).toBeHidden();

      await page.getByTestId("capture-review").click();
      await expect(page.getByTestId("workspace")).toBeVisible();
      // the same batch in a second tab: that one may look, not change
      const other = await context.newPage();
      await other.goto("/scan");
      await other.getByTestId("batch-resume").getByRole("button").click();
      await expect(other.getByTestId("batch-reader")).toBeVisible();
      await other.waitForTimeout(400);
      await snap(other, `workspace-reader-${tag}`);
      await other.close();

      await page.getByTestId("workspace-review-next").click();
      await expect(page.getByTestId("scan-review")).toBeVisible();
      await expect(page.getByTestId("scan-photo-invite")).toBeVisible();
      await page.waitForTimeout(900);
      await snap(page, `bulk-review-invite-${tag}`);
      await page.getByTestId("batch-position").getByRole("button").click();

      for (const n of [1, 2]) {
        await page.getByRole("button", { name: `More for photo ${n}` }).click();
        if (n === 1) {
          await page.waitForTimeout(400);
          await snap(page, `workspace-menu-${tag}`);
        }
        await page
          .getByTestId("workspace-menu")
          .getByRole("button", { name: "Remove photo" })
          .click();
      }
      await expect(page.getByTestId("workspace-empty")).toBeVisible();
      await page.waitForTimeout(400);
      await snap(page, `workspace-empty-${tag}`);
      await context.close();
    }

    // ---- Premium: Bulk is locked on the server that restricts it -------------------------------------------------
    {
      const context = await browser.newContext({ ...phone, baseURL: MILESTONE1_URL });
      const page = await context.newPage();
      await arrive(page, "s2gateshot");
      await page.goto("/scan");
      await page.getByRole("radio", { name: /Bulk/ }).click();
      await expect(page.getByTestId("bulk-gate")).toBeVisible();
      await page.waitForTimeout(500);
      await snap(page, `gate-${tag}`);
      await context.close();
    }

    // ---- a whole batch, filmed (light), ending on the last screen with its profiles ---------------------------------
    {
      const film = theme === "light";
      const dir = `${OUT}/.video`;
      const context = await browser.newContext({
        ...phone,
        ...(film ? { recordVideo: { dir, size: { width: 390, height: 844 } } } : {}),
      });
      const page = await context.newPage();
      const { email } = await arrive(page, "s2film");
      const { call } = await apiClient(request, email);
      await call(
        "post",
        "/storage",
        { label: "Wine fridge", kind: "fridge", rows: 3, cols: 4 },
        201,
      );
      for (const w of [
        { producer: "Château Margaux", name: "Pavillon Rouge", type: "red", region: "Bordeaux" },
        {
          producer: "Domaine Leflaive",
          name: "Puligny-Montrachet",
          type: "white",
          region: "Burgundy",
        },
        { producer: "Domaine Tempier", name: "Bandol", type: "rose", region: "Provence" },
      ])
        await call("post", "/wines", { ...w, countryCode: "FR" }, 201);
      await page.goto("/scan");
      await page.getByRole("radio", { name: "Bulk" }).click();
      const labels = [
        label(),
        label({
          producer: "Domaine Leflaive",
          wine_name: "Puligny-Montrachet",
          wine_type: "white",
          vintage: 2019,
          region: "Burgundy",
        }),
        label({
          producer: "Domaine Tempier",
          wine_name: "Bandol",
          wine_type: "rose",
          vintage: 2022,
          region: "Provence",
        }),
      ];
      // one photo after another, as from the shutter: each lands in the tray on its own
      for (const content of labels) {
        const s = size();
        await program(s, content, 700);
        await chooseFile(page.locator('input[type="file"]:not([capture])'), {
          name: "p.jpg",
          mimeType: "image/jpeg",
          buffer: await makeJpeg(page, s),
        });
        await page.waitForTimeout(650);
      }
      await expect(page.getByTestId("capture-tray").locator('li[data-status="ready"]')).toHaveCount(
        3,
        { timeout: 30_000 },
      );
      await page.waitForTimeout(500);
      await page.getByTestId("capture-review").click();
      await expect(page.getByTestId("workspace")).toBeVisible();
      await page.waitForTimeout(900);
      await page.getByTestId("row-approve").nth(0).click();
      await page.waitForTimeout(500);
      await page.getByRole("button", { name: "One more" }).first().click();
      await page.waitForTimeout(400);
      await page.getByTestId("row-approve").nth(0).click();
      await page.waitForTimeout(700);
      await page.getByTestId("workspace-add-reviewed").click();
      await expect(page.getByTestId("workspace-confirm")).toBeVisible();
      await page.waitForTimeout(600);
      await page.getByRole("radio", { name: /Wine fridge/ }).click();
      await page.waitForTimeout(400);
      await page.getByTestId("workspace-confirm-add").click();
      await expect(page.locator('[data-testid="series"] li[data-status="done"]')).toHaveCount(2);
      await page.waitForTimeout(700);
      await snap(page, `workspace-added-${tag}`);
      await page.getByTestId("workspace-review-next").click();
      await expect(page.getByTestId("scan-review")).toBeVisible();
      await page.waitForTimeout(1000);
      await page.getByRole("button", { name: /^Confirm & / }).click();
      await expect(page.getByTestId("series-summary")).toBeVisible({ timeout: 15_000 });
      await page.waitForTimeout(1500);
      await snap(page, `complete-profiles-${tag}`, true);
      const profiles = page.getByTestId("bulk-profiles");
      if (await profiles.isVisible().catch(() => false)) {
        await profiles.scrollIntoViewIfNeeded();
        await page.waitForTimeout(600);
        // three wines are under the threshold: their profiles are written without asking (ENRICHMENT.md)
        await snap(page, `profiles-${tag}`);
        const write = page.getByTestId("bulk-profiles-write");
        if (await write.isVisible().catch(() => false)) {
          await write.click();
          await page.waitForTimeout(250);
          await snap(page, `profiles-writing-${tag}`);
          await expect(profiles).toHaveAttribute("data-phase", "idle", { timeout: 60_000 });
          await page.waitForTimeout(400);
          await snap(page, `profiles-after-${tag}`);
        }
      }
      const video = page.video();
      await context.close();
      if (film && video) {
        await video.saveAs(`${OUT}/bulk-flow-iphone-13-light.webm`);
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
  }
});
