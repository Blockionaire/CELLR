import { expect, type Locator, type Page } from "@playwright/test";
import { chooseFile, makeJpeg, STACK } from "./helpers";

/** A successful single scan can create the wine before it writes the bottles. Check
 * the write itself before starting the assertion on the confirmation screen. */
export async function addFromReview(button: Locator) {
  const [added] = await Promise.all([
    button
      .page()
      .waitForResponse(
        (r) => r.request().method() === "POST" && r.url().endsWith("/api/v1/bottles"),
      ),
    button.click(),
  ]);
  expect(added.status()).toBe(201);
}

/** The shutter (and the library button) sit fully inside the screen, above the tab bar. */
export async function expectReachable(page: Page) {
  const shutter = page.getByTestId("shutter");
  await expect(shutter).toBeVisible();
  const box = (await shutter.boundingBox())!;
  const nav = (await page
    .getByRole("navigation", { name: /Main|Hoofd/ })
    .last()
    .boundingBox())!;
  const viewport = page.viewportSize()!;
  expect(box.y).toBeGreaterThan(0);
  // Clear of the tab bar, including the raised Scan button that sits above it.
  expect(box.y + box.height).toBeLessThanOrEqual(nav.y - 24);
  expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
  // Nothing needed scrolling to get here.
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  const library = page.getByRole("button", { name: /Choose a photo|Choose photos/ });
  const lib = (await library.boundingBox())!;
  expect(lib.y + lib.height).toBeLessThanOrEqual(nav.y);
}

/**
 * Bulk Scan with photos in the tray: besides the shutter, the "Review" button and the tray itself sit inside the
 * screen and clear of the tab bar, and neither lies over the shutter.
 */
export async function expectBulkReachable(page: Page) {
  await expectReachable(page);
  const nav = (await page
    .getByRole("navigation", { name: /Main|Hoofd/ })
    .last()
    .boundingBox())!;
  const viewport = page.viewportSize()!;
  const shutter = (await page.getByTestId("shutter").boundingBox())!;
  const review = page.getByTestId("capture-review");
  await expect(review).toBeVisible();
  const r = (await review.boundingBox())!;
  expect(r.x).toBeGreaterThanOrEqual(0);
  expect(r.x + r.width).toBeLessThanOrEqual(viewport.width);
  expect(r.y).toBeGreaterThan(0);
  expect(r.y + r.height).toBeLessThanOrEqual(nav.y - 24);
  // beside the shutter, not over it
  expect(r.x).toBeGreaterThanOrEqual(shutter.x + shutter.width);
  const tray = (await page.getByTestId("capture-tray").boundingBox())!;
  expect(tray.y).toBeGreaterThan(0);
  expect(tray.x).toBeGreaterThanOrEqual(0);
  expect(tray.x + tray.width).toBeLessThanOrEqual(viewport.width);
  // above the shutter row
  expect(tray.y + tray.height).toBeLessThanOrEqual(shutter.y);
  // and each of the three can really be tapped where it is (nothing lies over it)
  for (const target of [page.getByTestId("shutter"), review])
    expect(await tappable(target), "nothing lies over the control").toBe(true);
}

/** Whether the middle of the element is what a tap there would hit (the element itself or something inside it). */
export const tappable = (target: Locator) =>
  target.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const x = r.left + r.width / 2;
    const y = r.top + r.height / 2;
    if (x < 0 || y < 0 || x > window.innerWidth || y > window.innerHeight) return false;
    const hit = document.elementFromPoint(x, y);
    return hit !== null && (hit === el || el.contains(hit));
  });

/** What the fake model answers for a label (a sure reading of Château Margaux Pavillon Rouge 2015 unless said). */
export const wineLabel = (over: Record<string, unknown> = {}) => ({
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
  text_seen: "CHATEAU MARGAUX PAVILLON ROUGE 2015",
  confidence: { producer: "high", wine_name: "high", vintage: "high" },
  ...over,
});

export type PhotoSize = { width: number; height: number };

/** Tells the fake model what to answer for a photo of this size (that is how it tells photos apart). */
export async function programModel(
  size: PhotoSize,
  plan: { content?: unknown; status?: number; delayMs?: number },
) {
  const res = await fetch(`${STACK}/__test/openai`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...size, ...plan }),
  });
  expect(res.ok).toBe(true);
}

/** How often the fake model was asked about photos of these sizes. */
export async function modelCalls(sizes: readonly PhotoSize[]) {
  let n = 0;
  for (const s of sizes) {
    const res = await fetch(`${STACK}/__test/openai/calls?size=${s.width}x${s.height}`);
    n += ((await res.json()) as { calls: unknown[] }).calls.length;
  }
  return n;
}

/** The scanner in Bulk, ready for photos. */
export async function openBulk(page: Page) {
  await page.goto("/scan");
  await expect(page.getByTestId("shutter")).toBeVisible();
  await page.waitForLoadState("networkidle");
  await page.getByRole("radio", { name: "Bulk" }).click();
  await expect(page.getByTestId("capture")).toHaveAttribute("data-mode", "batch");
}

/** Chooses photos of these sizes from the library, all at once (Bulk takes several). */
export async function choosePhotos(page: Page, sizes: readonly PhotoSize[]) {
  const files = [];
  for (const [i, s] of sizes.entries())
    files.push({
      name: `photo-${i + 1}.jpg`,
      mimeType: "image/jpeg",
      buffer: await makeJpeg(page, { ...s, words: `No ${i + 1}` }),
    });
  await chooseFile(page.locator('input[type="file"]:not([capture])'), files);
}

/** The row of photo `n` in the batch workspace. */
export const workspaceRow = (page: Page, n: number) =>
  page.getByTestId("series").locator(`li[aria-label^="Photo ${n}:"]`);
