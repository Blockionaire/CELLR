import { expect, test, type Page } from "@playwright/test";
import { makeJpeg, sql, chooseFile } from "./helpers";
import { choosePhotos, modelCalls, openBulk, programModel, workspaceRow } from "./scan-helpers";
import {
  addReviewed,
  approve,
  bottleCount,
  cellar,
  doubledSpots,
  furnish,
  LABELS,
  storedBatch,
  toWorkspace,
  uniqueSize,
  usageRows,
} from "./scanner2-kit";

/**
 * The hourly limits while digitising a cellar (Scanner 2.0 rate limit improvement): 200 label readings and 500
 * photos an hour per person. When one is reached the scanner says which, and when the person can go on; a batch
 * pauses and keeps every photo, nothing is charged, a reload keeps the batch, and resuming reads the rest and adds
 * each bottle once.
 *
 * The limits are reached by writing the person's counted calls straight into the database (as the other limit specs
 * do), so no test sends 200 photos. The fake model counts every call it is asked.
 */

const userId = async (email: string) =>
  (await sql<{ id: string }>("select id from auth.users where email = $1", [email]))[0]!.id;
/** This person has used `bucket` up for the hour (the calls counted a minute ago). */
const useUp = async (email: string, bucket: "scans" | "uploads", n: number) =>
  sql(
    `insert into private.rate_events (user_id, bucket, at)
       select $1, 'app:' || $2, now() - interval '1 minute' from generate_series(1, $3::int)`,
    [await userId(email), bucket, n],
  );
/** The hour has passed. */
const hourPassed = async (email: string) =>
  sql("delete from private.rate_events where user_id = $1", [await userId(email)]);

const tray = (page: Page) => page.getByTestId("capture-tray");
const CLOCK = /You can go on at \d{1,2}[:.]\d{2}/;

for (const limit of [
  { bucket: "uploads", max: 500, who: "lmupload" },
  { bucket: "scans", max: 200, who: "lmscan" },
] as const)
  test(`the ${limit.bucket} limit pauses a batch, keeps it through a reload, and resuming adds each bottle once`, async ({
    page,
    request,
  }) => {
    test.slow();
    const { email, householdId } = await furnish(page, request, limit.who);
    const sizes = [await uniqueSize(), await uniqueSize(), await uniqueSize()];
    const labels = [LABELS.margaux(), LABELS.leflaive(), LABELS.tempier()];
    for (const [i, size] of sizes.entries()) await programModel(size, { content: labels[i] });
    await useUp(email, limit.bucket, limit.max);

    await openBulk(page);
    await choosePhotos(page, sizes);
    // Every photo waits, none failed: nothing was read, nothing was charged.
    await expect(tray(page).locator('li[data-status="paused"]')).toHaveCount(3, {
      timeout: 30_000,
    });
    await expect(tray(page).locator('li[data-status="failed"]')).toHaveCount(0);
    expect(await modelCalls(sizes)).toBe(0);
    expect(await usageRows(householdId)).toBe(0);

    // The workspace says the hourly limit is reached, that the photos are kept, and at what time to go on.
    await toWorkspace(page);
    const banner = page.getByText(/Reading paused: your hourly limit is reached\./);
    await expect(banner).toContainText("3 photos are waiting, kept and not charged.");
    await expect(banner).toContainText(CLOCK);
    await page.screenshot({
      path: `test-results/shots/scanner2-limit-${limit.bucket}-${test.info().project.name}.png`,
      fullPage: true,
    });

    // The batch is on the device, and a reload keeps it: the photos still wait.
    await expect
      .poll(async () => (await storedBatch(page))?.items.map((i) => i.status))
      .toEqual(["paused", "paused", "paused"]);
    await page.reload();
    await page.getByTestId("batch-resume").getByRole("button", { name: "Continue" }).click();
    await expect(page.getByTestId("workspace")).toBeVisible();
    for (const n of [1, 2, 3])
      await expect(workspaceRow(page, n)).toHaveAttribute("data-status", "paused");
    expect(await modelCalls(sizes)).toBe(0);

    // An hour later the person goes on: the three are read, once each.
    await hourPassed(email);
    await page.getByRole("button", { name: "Read them now" }).click();
    for (const n of [1, 2, 3])
      await expect(workspaceRow(page, n)).toHaveAttribute("data-status", "ready", {
        timeout: 30_000,
      });
    expect(await modelCalls(sizes)).toBe(3);

    await approve(page, 1);
    await approve(page, 2);
    await approve(page, 3);
    await addReviewed(page, /Wine fridge/);
    await expect(page.getByTestId("series-summary")).toBeVisible({ timeout: 20_000 });
    expect(await bottleCount(householdId)).toBe(3);

    // A reload after the add adds nothing again.
    await page.reload();
    await expect(page.getByTestId("batch-resume")).toHaveCount(0);
    expect(await bottleCount(householdId)).toBe(3);
    expect(await doubledSpots(householdId)).toEqual([]);
    expect((await cellar(householdId)).map((r) => [r.producer, r.bottles])).toEqual([
      ["Château Margaux", 1],
      ["Domaine Leflaive", 1],
      ["Domaine Tempier", 1],
    ]);
    expect(await modelCalls(sizes)).toBe(3);
  });

test("a single scan at the photo limit says which limit, and when the person can go on", async ({
  page,
  request,
}) => {
  const { email } = await furnish(page, request, "lmsingle", ["margaux"]);
  const size = await uniqueSize();
  await programModel(size, { content: LABELS.margaux() });
  await useUp(email, "uploads", 500);
  await page.goto("/scan");
  await expect(page.getByTestId("shutter")).toBeVisible();
  await chooseFile(page.locator('input[type="file"]').first(), {
    name: "IMG_0001.jpg",
    mimeType: "image/jpeg",
    buffer: await makeJpeg(page, size),
  });
  const message = page.getByText(/You've reached the limit of 500 photos an hour\./);
  await expect(message).toBeVisible();
  await expect(message).toContainText(CLOCK);
  await expect(message).toContainText("Everything you did so far is kept.");
  expect(await modelCalls([size])).toBe(0);
});
