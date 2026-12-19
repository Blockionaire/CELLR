import { expect, test, type Page } from "@playwright/test";
import { choosePhotos, modelCalls, programModel, workspaceRow } from "./scan-helpers";
import {
  addReviewed,
  approve,
  approveSwitch,
  bottleCount,
  cellar,
  furnish,
  LABELS,
  leftOnDevice,
  openMenu,
  quantityOf,
  startBatch,
  stepper,
  storedBatch,
  toWorkspace,
  uniqueSize,
  usageRows,
} from "./scanner2-kit";

/**
 * A batch in two tabs, and a batch picked up again after the page went away (Scanner 2.0, hardening sprint A.1).
 *
 * What this is: two pages of one Chromium context (so one IndexedDB and one Web Locks manager), and requests held
 * back or dropped by the test at the network layer after the server has answered them. It shows the app's own rules
 * in this engine. It says nothing about how a real phone's browser hands locks over, freezes a tab or loses a
 * connection.
 */

const MARGAUX = "Château Margaux";

/** The stored batch's revision and who wrote it. */
const revision = async (page: Page) => {
  const stored = await storedBatch(page);
  return stored && stored.items.length > 0
    ? { rev: stored.record["rev"] as number, tabId: stored.record["tabId"] as string | null }
    : null;
};

/** The scanner with its unfinished batch picked up again, on the workspace. */
async function resume(page: Page) {
  await page.getByTestId("batch-resume").getByRole("button", { name: "Continue" }).click();
  await expect(page.getByTestId("workspace")).toBeVisible();
}

/** Rewrites when the stored batch was started (and leaves everything else as it is). */
const ageBatch = (page: Page, days: number) =>
  page.evaluate(
    (ms) =>
      new Promise<number>((resolve, reject) => {
        const req = indexedDB.open("cellr-scan");
        req.onerror = () => reject(new Error("no database"));
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction("sessions", "readwrite");
          const store = tx.objectStore("sessions");
          let changed = 0;
          const cursor = store.openCursor();
          cursor.onsuccess = () => {
            const c = cursor.result;
            if (!c) return;
            const value = c.value as { startedAt: number };
            c.update({ ...value, startedAt: Date.now() - ms });
            changed += 1;
            c.continue();
          };
          tx.oncomplete = () => {
            db.close();
            resolve(changed);
          };
          tx.onerror = () => {
            db.close();
            reject(new Error("could not write"));
          };
        };
      }),
    days * 24 * 60 * 60 * 1000,
  );

test.describe("Bulk Scan: one batch, two tabs", () => {
  test("the second tab only looks: its controls are off, a photo chosen there is refused and said, and 'Use it here' hands the batch over", async ({
    page,
    request,
    context,
  }) => {
    test.slow();
    const { householdId } = await furnish(page, request, "rctabs", ["margaux", "leflaive"]);
    const sizes = [await uniqueSize(), await uniqueSize(), await uniqueSize()];
    await programModel(sizes[0]!, { content: LABELS.margaux() });
    await programModel(sizes[1]!, { content: LABELS.leflaive() });
    await programModel(sizes[2]!, { content: LABELS.margaux() });
    await startBatch(page, [sizes[0]!, sizes[1]!]);
    await toWorkspace(page);
    await expect(page.getByTestId("batch-reader")).toHaveCount(0);
    await expect.poll(async () => (await storedBatch(page))?.items.length).toBe(2);
    // (the first tab's own last save, of where it is now, may still be on its way: wait until it has landed)
    let seen = -1;
    await expect
      .poll(
        async () => {
          const rev = (await revision(page))?.rev ?? 0;
          const settled = rev > 0 && rev === seen;
          seen = rev;
          return settled;
        },
        { intervals: [1000] },
      )
      .toBe(true);
    const first = (await revision(page))!;
    expect(first.rev).toBeGreaterThan(0);
    expect(first.tabId).toBeTruthy();

    // The same batch in a second tab of the same browser.
    const other = await context.newPage();
    let otherReadings = 0;
    other.on("request", (r) => {
      if (r.method() === "POST" && r.url().endsWith("/api/v1/scans")) otherReadings += 1;
    });
    await other.goto("/scan");
    await expect(other.getByTestId("shutter")).toBeVisible();
    // (a single scan is never in the way: the batch is said to be waiting, and Bulk shows it)
    await expect(other.getByTestId("batch-resume")).toContainText(
      "An unfinished batch of 2 photos is waiting.",
    );
    await other.getByRole("radio", { name: "Bulk" }).click();
    await expect(other.getByTestId("capture")).toHaveAttribute("data-mode", "batch");
    const reader = other.getByTestId("batch-reader");
    // The capture screen shows the batch's photos, and says at once that this tab only looks.
    await expect(reader).toContainText(
      "This batch is open in another tab. Here you can look, not change.",
    );
    await expect(other.getByTestId("capture-tray").locator("li")).toHaveCount(2);
    await expect(page.getByTestId("batch-reader")).toHaveCount(0);

    // A photo chosen in the tab that only looks: refused, said, not read, and not in the batch.
    await choosePhotos(other, [sizes[2]!]);
    await expect(
      other.getByText("This batch is open in another tab. Use it here first to change it."),
    ).toBeVisible();
    await other.waitForTimeout(1500);
    expect(otherReadings).toBe(0);
    expect(await modelCalls([sizes[2]!])).toBe(0);
    expect((await storedBatch(other))!.items).toHaveLength(2);
    await expect(page.getByTestId("series").locator("li")).toHaveCount(2);

    // It shows the batch, with every control off.
    await other.getByTestId("capture-review").click();
    await expect(other.getByTestId("workspace")).toBeVisible();
    await expect(other.getByTestId("series").locator("li")).toHaveCount(2);
    await expect(workspaceRow(other, 1)).toContainText("Château Margaux Pavillon Rouge");
    await expect(reader).toContainText(
      "This batch is open in another tab. Here you can look, not change.",
    );
    // exactly one of the two writes
    await expect(page.getByTestId("batch-reader")).toHaveCount(0);
    for (const n of [1, 2]) {
      await expect(approveSwitch(other, n)).toBeDisabled();
      await expect(stepper(other, n).getByRole("button", { name: "One more" })).toBeDisabled();
      await expect(workspaceRow(other, n).getByTestId("row-open")).toBeDisabled();
      await expect(
        workspaceRow(other, n).getByRole("button", { name: `More for photo ${n}` }),
      ).toHaveCount(0);
    }
    await expect(other.getByTestId("workspace-review-next")).toBeDisabled();
    await expect(other.getByRole("button", { name: "Discard this batch" })).toBeDisabled();
    await other.screenshot({
      path: `test-results/shots/scanner2-reader-${test.info().project.name}.png`,
      fullPage: true,
    });
    // A tab that only looks offers no "Add photos" either: the camera would refuse the photo only after it was taken.
    await expect(other.getByTestId("workspace-add-more")).toBeDisabled();
    // Looking wrote nothing: the record is the first tab's, at the revision it had.
    expect(await revision(other)).toEqual(first);

    // The first tab goes on writing meanwhile: its revisions only go up, and they are its own.
    await approve(page, 1, 2);
    await expect.poll(async () => (await revision(page))!.rev).toBeGreaterThan(first.rev);
    const second = (await revision(page))!;
    expect(second.tabId).toBe(first.tabId);

    // "Use it here": the batch is handed over. The second tab writes now, the first one only looks.
    await reader.getByRole("button", { name: "Use it here" }).click();
    await expect(reader).toHaveCount(0, { timeout: 15_000 });
    await expect(page.getByTestId("batch-reader")).toContainText(
      "This batch is open in another tab. Here you can look, not change.",
      { timeout: 15_000 },
    );
    // what the first tab had decided came along
    await expect(approveSwitch(other, 1)).toHaveAttribute("aria-checked", "true");
    await expect(quantityOf(other, 1)).toHaveText("2");
    await expect(approveSwitch(other, 2)).toBeEnabled();
    await expect(approveSwitch(page, 1)).toBeDisabled();
    await expect(approveSwitch(page, 2)).toBeDisabled();
    await expect(page.getByTestId("workspace-add-reviewed")).toBeDisabled();

    await approve(other, 2, 3);
    await expect
      .poll(async () => (await storedBatch(other))!.items.map((i) => [i.n, i.reviewed, i.quantity]))
      .toEqual([
        [1, true, 2],
        [2, true, 3],
      ]);
    const third = (await revision(other))!;
    expect(third.rev).toBeGreaterThan(second.rev);
    expect(third.tabId).toBeTruthy();
    expect(third.tabId).not.toBe(first.tabId);
    // the first tab wrote nothing after it stepped back: the record stays the second tab's
    await page.waitForTimeout(1500);
    expect(await revision(page)).toEqual(third);
    expect(await bottleCount(householdId)).toBe(0);

    // The batch is added from the tab that holds it, once.
    await addReviewed(other, /Wine fridge/);
    await expect(other.getByTestId("series-summary")).toBeVisible({ timeout: 20_000 });
    expect(await cellar(householdId)).toEqual([
      { producer: MARGAUX, year: 2015, bottles: 2, place: "Wine fridge" },
      { producer: "Domaine Leflaive", year: 2019, bottles: 3, place: "Wine fridge" },
    ]);
    await other.close();
  });
});

test.describe("Bulk Scan: picked up again after the page went away", () => {
  test("a reading the server answered but the page never received is taken over after a reload: no second model call", async ({
    page,
    request,
  }) => {
    test.slow();
    const { householdId } = await furnish(page, request, "rcread", ["margaux", "leflaive"]);
    const sizes = [await uniqueSize(), await uniqueSize()];
    await programModel(sizes[0]!, { content: LABELS.margaux() });
    await programModel(sizes[1]!, { content: LABELS.leflaive() });
    // The second photo's reading reaches the server and is answered; the answer is never given to the page.
    let hold = false;
    let readings = 0;
    let answered = 0;
    await page.route("**/api/v1/scans", async (route) => {
      readings += 1;
      if (!hold) return route.continue();
      const response = await route.fetch().catch(() => null);
      if (response?.ok()) answered += 1;
      // never fulfilled: the page that asked is thrown away by the reload
    });
    await startBatch(page, [sizes[0]!]);
    hold = true;
    await choosePhotos(page, [sizes[1]!]);
    await expect(page.getByTestId("capture-tray").locator('li[data-status="reading"]')).toHaveCount(
      1,
    );
    await expect.poll(() => answered, { timeout: 30_000 }).toBe(1);
    expect(await modelCalls([sizes[1]!])).toBe(1);
    expect(await usageRows(householdId)).toBe(2);
    await expect
      .poll(async () => {
        const stored = await storedBatch(page);
        return { items: stored?.items.length, photos: stored?.photos };
      })
      .toEqual({ items: 2, photos: 1 });

    await page.reload();
    hold = false;
    await resume(page);
    const row = workspaceRow(page, 2);
    await expect(row).toHaveAttribute("data-status", "ready", { timeout: 20_000 });
    await expect(row).toContainText("Domaine Leflaive Puligny-Montrachet");
    await expect(page.getByTestId("batch-recovered")).toContainText(
      "1 photo was already read: no second scan.",
    );
    await page.screenshot({
      path: `test-results/shots/scanner2-recovered-reading-${test.info().project.name}.png`,
      fullPage: true,
    });
    // Free: no second request to read it, no second model call, no second usage row.
    expect(readings).toBe(2);
    expect(await modelCalls([sizes[1]!])).toBe(1);
    expect(await modelCalls([sizes[0]!])).toBe(1);
    expect(await usageRows(householdId)).toBe(2);
    // The photo's file is let go now that it has its answer.
    await expect.poll(async () => (await storedBatch(page))?.photos).toBe(0);

    // And it is an ordinary photo of the batch from here on.
    await approve(page, 1);
    await approve(page, 2, 2);
    await addReviewed(page, /Wine fridge/);
    await expect(page.getByTestId("series-summary")).toBeVisible({ timeout: 20_000 });
    expect(await cellar(householdId)).toEqual([
      { producer: MARGAUX, year: 2015, bottles: 1, place: "Wine fridge" },
      { producer: "Domaine Leflaive", year: 2019, bottles: 2, place: "Wine fridge" },
    ]);
    expect(await usageRows(householdId)).toBe(2);
  });

  test("an add the server made but the page never heard of comes back as added after a reload: the bottles are in once and cannot be added again", async ({
    page,
    request,
  }) => {
    test.slow();
    const { householdId } = await furnish(page, request, "rcadd", ["margaux", "leflaive"]);
    const sizes = [await uniqueSize(), await uniqueSize()];
    await programModel(sizes[0]!, { content: LABELS.margaux() });
    await programModel(sizes[1]!, { content: LABELS.leflaive() });
    let adds = 0;
    await page.route("**/api/v1/bottles", async (route) => {
      if (route.request().method() !== "POST") return route.continue();
      adds += 1;
      await route.fetch();
      // the bottles are in; the answer is lost
      return route.abort("connectionreset");
    });
    await startBatch(page, sizes);
    await toWorkspace(page);
    await approve(page, 1, 2);
    await addReviewed(page, /Wine fridge/);
    await expect(workspaceRow(page, 1).getByTestId("row-add-error")).toBeVisible({
      timeout: 20_000,
    });
    expect(adds).toBe(1);
    expect(await bottleCount(householdId)).toBe(2);
    // as far as this device knows, photo 1 is still only approved
    await expect
      .poll(async () => (await storedBatch(page))!.items.find((i) => i.n === 1))
      .toMatchObject({ status: "ready", reviewed: true, quantity: 2 });

    await page.reload();
    await resume(page);
    const row = workspaceRow(page, 1);
    await expect(row).toHaveAttribute("data-status", "done", { timeout: 20_000 });
    await expect(row).toHaveAttribute("data-group", "added");
    await expect(row.getByTestId("state")).toContainText("2 bottles");
    await expect(page.getByTestId("batch-recovered")).toContainText(
      "1 wine was already in your cellar.",
    );
    await page.screenshot({
      path: `test-results/shots/scanner2-recovered-add-${test.info().project.name}.png`,
      fullPage: true,
    });
    // Nothing to add again: no approval on the row, no "Add reviewed", and no request was sent by picking it up.
    await expect(approveSwitch(page, 1)).toHaveCount(0);
    await expect(page.getByTestId("workspace-add-reviewed")).toHaveCount(0);
    expect(adds).toBe(1);
    expect(await bottleCount(householdId)).toBe(2);
    expect(await cellar(householdId)).toEqual([
      { producer: MARGAUX, year: 2015, bottles: 2, place: "Wine fridge" },
    ]);

    // The other photo is added as usual, and the first one's bottles are still there once.
    await approve(page, 2);
    await page.unroute("**/api/v1/bottles");
    await addReviewed(page, /Wine fridge/);
    await expect(page.getByTestId("series-summary")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId("series-summary")).toContainText(
      "2 wines, 3 bottles, from one batch.",
    );
    expect(await cellar(householdId)).toEqual([
      { producer: MARGAUX, year: 2015, bottles: 2, place: "Wine fridge" },
      { producer: "Domaine Leflaive", year: 2019, bottles: 1, place: "Wine fridge" },
    ]);
  });

  test("a batch started more than 14 days ago is gone when the scanner opens, however recently it was touched", async ({
    page,
    request,
  }) => {
    await furnish(page, request, "rcold", ["margaux"]);
    const sizes = [await uniqueSize()];
    await programModel(sizes[0]!, { content: LABELS.margaux() });
    await startBatch(page, sizes);
    await expect.poll(async () => (await storedBatch(page))?.items.length).toBe(1);

    // 13 days: still there. (Changed from another screen of the app, so the scanner is not writing meanwhile.)
    await page.goto("/profile");
    expect(await ageBatch(page, 13)).toBe(1);
    await page.goto("/scan");
    await expect(page.getByTestId("batch-resume")).toContainText(
      "An unfinished batch of 1 photo is waiting.",
    );
    expect((await storedBatch(page))!.items).toHaveLength(1);

    // 15 days: let go, with nothing said and nothing left.
    await page.goto("/profile");
    expect(await ageBatch(page, 15)).toBe(1);
    const touched = (await storedBatch(page))!.record["updatedAt"] as number;
    expect(Date.now() - touched).toBeLessThan(10 * 60 * 1000);
    await page.goto("/scan");
    await expect(page.getByTestId("shutter")).toBeVisible();
    await page.waitForLoadState("networkidle");
    await expect(page.getByTestId("batch-resume")).toHaveCount(0);
    await expect.poll(() => leftOnDevice(page)).toBe("nothing");
    await page.getByRole("radio", { name: "Bulk" }).click();
    await expect(page.getByTestId("capture-tray")).toHaveCount(0);
  });

  test("signing out lets go of the batch and of its profile queue: nothing in IndexedDB, nothing in localStorage", async ({
    page,
    request,
  }) => {
    test.slow();
    const { householdId } = await furnish(page, request, "rcout", ["margaux", "leflaive"]);
    const sizes = [await uniqueSize(), await uniqueSize()];
    await programModel(sizes[0]!, { content: LABELS.margaux() });
    await programModel(sizes[1]!, { content: LABELS.leflaive() });
    await startBatch(page, sizes);
    await toWorkspace(page);
    await approve(page, 1);
    await addReviewed(page, /Wine fridge/);
    await expect(workspaceRow(page, 1)).toHaveAttribute("data-status", "done", { timeout: 20_000 });
    // photo 2 is left out; the last screen is where the profiles of the batch's wines are queued
    await (await openMenu(page, 2)).getByRole("button", { name: "Skip this photo" }).click();
    await page.getByTestId("workspace-summary").click();
    await expect(page.getByTestId("series-summary")).toBeVisible();
    await expect(page.getByTestId("bulk-profiles")).toBeVisible();
    const queueKeys = () =>
      page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("cellr-enrich:")));
    await expect.poll(queueKeys).toHaveLength(1);
    expect((await storedBatch(page))!.items).toHaveLength(2);
    expect(await bottleCount(householdId)).toBe(1);

    await page.goto("/profile");
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/sign-in/, { timeout: 15_000 });
    await expect.poll(queueKeys).toEqual([]);
    await expect.poll(() => leftOnDevice(page)).toBe("nothing");
    // and nothing is written back a moment later
    await page.waitForTimeout(1500);
    expect(await queueKeys()).toEqual([]);
    expect(await leftOnDevice(page)).toBe("nothing");
  });
});

test.describe("Bulk Scan: a tab that loses the batch while a photo is open", () => {
  test("the review of a photo is closed when another tab takes the batch over: back to the list, which only looks, and nothing is added from here", async ({
    page,
    request,
    context,
  }) => {
    test.slow();
    const { householdId } = await furnish(page, request, "rcopen", ["margaux", "leflaive"]);
    const sizes = [await uniqueSize(), await uniqueSize()];
    await programModel(sizes[0]!, { content: LABELS.margaux() });
    await programModel(sizes[1]!, { content: LABELS.leflaive() });
    let adds = 0;
    page.on("request", (r) => {
      if (r.method() === "POST" && r.url().endsWith("/api/v1/bottles")) adds += 1;
    });
    await startBatch(page, sizes);
    await toWorkspace(page);
    // photo 1 is open on its review in the first tab
    await page.getByTestId("workspace-review-next").click();
    await expect(page.getByTestId("batch-position")).toContainText("Photo 1 · 2 left to review");
    await expect(page.getByRole("button", { name: "Confirm & next" })).toBeVisible();

    const other = await context.newPage();
    await other.goto("/scan");
    await other.getByTestId("batch-resume").getByRole("button", { name: "Continue" }).click();
    await expect(other.getByTestId("workspace")).toBeVisible();
    const reader = other.getByTestId("batch-reader");
    await expect(reader).toBeVisible();
    await reader.getByRole("button", { name: "Use it here" }).click();
    await expect(reader).toHaveCount(0, { timeout: 15_000 });

    // The first tab no longer holds the batch: its review is gone, the list is shown and only looks.
    await expect(page.getByTestId("batch-reader")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId("workspace")).toBeVisible();
    await expect(page.getByTestId("batch-position")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Confirm & next" })).toHaveCount(0);
    await expect(approveSwitch(page, 1)).toBeDisabled();
    await expect(page.getByTestId("workspace-review-next")).toBeDisabled();
    await page.screenshot({
      path: `test-results/shots/scanner2-reader-from-review-${test.info().project.name}.png`,
      fullPage: true,
    });
    expect(adds).toBe(0);
    expect(await bottleCount(householdId)).toBe(0);

    // The tab that holds it adds photo 1, once.
    await approve(other, 1);
    await addReviewed(other, /Wine fridge/);
    await expect(workspaceRow(other, 1)).toHaveAttribute("data-status", "done", {
      timeout: 20_000,
    });
    expect(adds).toBe(0);
    expect(await cellar(householdId)).toEqual([
      { producer: MARGAUX, year: 2015, bottles: 1, place: "Wine fridge" },
    ]);
    await other.close();
  });
});
