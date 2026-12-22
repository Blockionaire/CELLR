import { expect, test, type Page } from "@playwright/test";
import { programModel, workspaceRow } from "./scan-helpers";
import {
  addReviewed,
  approve,
  bottleCount,
  cellar,
  completionNumbers,
  furnish,
  LABELS,
  merge,
  openMenu,
  quantityOf,
  setQuantity,
  startBatch,
  stepper,
  storedBatch,
  toWorkspace,
  uniqueSize,
} from "./scanner2-kit";

/**
 * Bottles are conserved (Scanner 2.0, hardening sprint A.1): a photo's number is its own; a row shows and adds its
 * own plus those of the photos merged into it. Merging and un-merging change no number, a row cannot be stepped
 * below the bottles of its merged photos, and merged photos come back as rows of their own when their row is
 * skipped or removed. What was added is read from the database.
 */

const MARGAUX = "Château Margaux";

/** Photos 1 and 2 read as the same wine (Margaux), photo 3 as another (Leflaive): in the workspace. */
async function threePhotos(page: Page) {
  const sizes = [await uniqueSize(), await uniqueSize(), await uniqueSize()];
  await programModel(sizes[0]!, { content: LABELS.margaux() });
  await programModel(sizes[1]!, { content: LABELS.margaux() });
  await programModel(sizes[2]!, { content: LABELS.leflaive() });
  await startBatch(page, sizes);
  await toWorkspace(page);
  return sizes;
}
const fewer = (page: Page, n: number) =>
  stepper(page, n).getByRole("button", { name: "One fewer" });
const more = (page: Page, n: number) => stepper(page, n).getByRole("button", { name: "One more" });
/** What the device keeps as each photo's OWN number. */
const ownNumbers = async (page: Page) =>
  Object.fromEntries((await storedBatch(page))!.items.map((i) => [i.n, i.quantity]));

test.describe("Bulk Scan: bottles are conserved", () => {
  test("merge, step the row down to its lowest, un-merge: each photo has its own number again, and adding both puts exactly their sum in the cellar", async ({
    page,
    request,
  }) => {
    test.slow();
    const { householdId } = await furnish(page, request, "qtmin", ["margaux", "leflaive"]);
    await threePhotos(page);
    const adds: { quantity: number }[] = [];
    page.on("request", (r) => {
      if (r.method() === "POST" && r.url().endsWith("/api/v1/bottles")) adds.push(r.postDataJSON());
    });
    await setQuantity(page, 1, 4);
    await setQuantity(page, 2, 2);
    await merge(page, 2);
    // the row shows its own four and the two of photo 2
    await expect(quantityOf(page, 1)).toHaveText("6");
    await expect(workspaceRow(page, 2).getByTestId("state")).toHaveText("Counted with photo 1");
    // merging changed nobody's own number
    await expect.poll(() => ownNumbers(page)).toMatchObject({ 1: 4, 2: 2 });

    // Down as far as it goes: one of its own, and the two that are photo 2's. Not lower.
    for (let i = 0; i < 3; i++) await fewer(page, 1).click();
    await expect(quantityOf(page, 1)).toHaveText("3");
    await expect(fewer(page, 1)).toBeDisabled();
    await fewer(page, 1).click({ force: true });
    await expect(quantityOf(page, 1)).toHaveText("3");
    await expect.poll(() => ownNumbers(page)).toMatchObject({ 1: 1, 2: 2 });

    // Un-merged: photo 1 has the one that was its own, photo 2 the two it came with.
    const menu = await openMenu(page, 2);
    await menu.getByRole("button", { name: "Count it on its own again" }).click();
    await expect(workspaceRow(page, 2)).toHaveAttribute("data-status", "ready");
    await expect(quantityOf(page, 1)).toHaveText("1");
    await expect(quantityOf(page, 2)).toHaveText("2");
    await expect(fewer(page, 1)).toBeDisabled();
    await expect.poll(() => ownNumbers(page)).toMatchObject({ 1: 1, 2: 2 });
    expect(await bottleCount(householdId)).toBe(0);

    // Both added, each for itself: 1 + 2, no more and no fewer.
    await approve(page, 1);
    await approve(page, 2);
    await expect(page.getByTestId("workspace-add-reviewed")).toHaveText("Add 3 reviewed bottles");
    await addReviewed(page, /Wine fridge/);
    await expect(workspaceRow(page, 1)).toHaveAttribute("data-status", "done", { timeout: 20_000 });
    await expect(workspaceRow(page, 2)).toHaveAttribute("data-status", "done", { timeout: 20_000 });
    expect(adds.map((a) => a.quantity).sort()).toEqual([1, 2]);
    expect(await cellar(householdId)).toEqual([
      { producer: MARGAUX, year: 2015, bottles: 3, place: "Wine fridge" },
    ]);
  });

  test("a merged row is added as its own bottles plus the merged ones, in one add", async ({
    page,
    request,
  }) => {
    test.slow();
    const { householdId } = await furnish(page, request, "qtadd", ["margaux", "leflaive"]);
    await threePhotos(page);
    const adds: { quantity: number }[] = [];
    page.on("request", (r) => {
      if (r.method() === "POST" && r.url().endsWith("/api/v1/bottles")) adds.push(r.postDataJSON());
    });
    await setQuantity(page, 1, 2);
    await setQuantity(page, 2, 4);
    await merge(page, 2);
    await expect(quantityOf(page, 1)).toHaveText("6");
    // one more on the row is one more of photo 1's own
    await more(page, 1).click();
    await expect(quantityOf(page, 1)).toHaveText("7");
    await expect.poll(() => ownNumbers(page)).toMatchObject({ 1: 3, 2: 4 });
    await approve(page, 1);
    await expect(page.getByTestId("workspace-add-reviewed")).toHaveText("Add 7 reviewed bottles");
    await addReviewed(page, /Wine fridge/);
    await expect(workspaceRow(page, 1)).toHaveAttribute("data-status", "done", { timeout: 20_000 });
    await expect(workspaceRow(page, 1).getByTestId("state")).toHaveText(
      "2015 · 7 bottles · Wine fridge",
    );
    expect(adds.map((a) => a.quantity)).toEqual([7]);
    expect(await cellar(householdId)).toEqual([
      { producer: MARGAUX, year: 2015, bottles: 7, place: "Wine fridge" },
    ]);
    // the merged photo stays counted with photo 1, and added nothing of its own
    await expect(workspaceRow(page, 2)).toHaveAttribute("data-status", "merged");
    await openMenu(page, 3).then((menu) =>
      menu.getByRole("button", { name: "Skip this photo" }).click(),
    );
    await page.getByTestId("workspace-summary").click();
    expect(await completionNumbers(page)).toEqual({ wines: 1, bottles: 7 });
    expect(await bottleCount(householdId)).toBe(7);
  });

  test("skipping a row that has a merged photo: the merged photo comes back as a row of its own, with its own number", async ({
    page,
    request,
  }) => {
    test.slow();
    const { householdId } = await furnish(page, request, "qtskip", ["margaux", "leflaive"]);
    await threePhotos(page);
    await setQuantity(page, 1, 2);
    await setQuantity(page, 2, 3);
    await merge(page, 2);
    await expect(quantityOf(page, 1)).toHaveText("5");
    await (await openMenu(page, 1)).getByRole("button", { name: "Skip this photo" }).click();
    await expect(workspaceRow(page, 1)).toHaveAttribute("data-status", "skipped");
    // photo 2 is a photo to review again: its three bottles did not go with photo 1
    await expect(workspaceRow(page, 2)).toHaveAttribute("data-status", "ready");
    await expect(workspaceRow(page, 2)).toHaveAttribute("data-group", "review");
    await expect(quantityOf(page, 2)).toHaveText("3");
    await expect.poll(() => ownNumbers(page)).toMatchObject({ 1: 2, 2: 3 });
    await approve(page, 2);
    await expect(page.getByTestId("workspace-add-reviewed")).toHaveText("Add 3 reviewed bottles");
    await addReviewed(page, /Wine fridge/);
    await expect(workspaceRow(page, 2)).toHaveAttribute("data-status", "done", { timeout: 20_000 });
    expect(await cellar(householdId)).toEqual([
      { producer: MARGAUX, year: 2015, bottles: 3, place: "Wine fridge" },
    ]);
  });

  test("removing a row that has a merged photo: the merged photo comes back too, and nothing of the removed one is added", async ({
    page,
    request,
  }) => {
    test.slow();
    const { householdId } = await furnish(page, request, "qtremove", ["margaux", "leflaive"]);
    await threePhotos(page);
    await setQuantity(page, 1, 5);
    await setQuantity(page, 2, 2);
    await merge(page, 2);
    await expect(quantityOf(page, 1)).toHaveText("7");
    await (await openMenu(page, 1)).getByRole("button", { name: "Remove photo" }).click();
    await expect(workspaceRow(page, 1)).toHaveCount(0);
    await expect(workspaceRow(page, 2)).toHaveAttribute("data-status", "ready");
    await expect(quantityOf(page, 2)).toHaveText("2");
    await approve(page, 2);
    await addReviewed(page, /Wine fridge/);
    await expect(workspaceRow(page, 2)).toHaveAttribute("data-status", "done", { timeout: 20_000 });
    expect(await cellar(householdId)).toEqual([
      { producer: MARGAUX, year: 2015, bottles: 2, place: "Wine fridge" },
    ]);
  });

  test("a merge that would make one row more than 36 bottles is refused and said; both photos keep their numbers", async ({
    page,
    request,
  }) => {
    test.slow();
    const { householdId } = await furnish(page, request, "qtmax", ["margaux", "leflaive"]);
    await threePhotos(page);
    await setQuantity(page, 1, 20);
    await setQuantity(page, 2, 17);
    await workspaceRow(page, 2).getByTestId("row-merge").click();
    const sheet = page.getByTestId("workspace-merge");
    const yes = sheet.getByRole("button", { name: /^Yes, \d+ bottles of this wine$/ });
    // either the yes is not offered, or it is refused: in both cases it is said why and nothing is merged
    if (await yes.isEnabled().catch(() => false)) await yes.click();
    await expect(
      page.getByText(
        "Together that is more than 36 bottles, the most one add takes. Keep them apart.",
      ),
    ).toBeVisible();
    await page.screenshot({
      path: `test-results/shots/scanner2-merge-too-many-${test.info().project.name}.png`,
      fullPage: true,
    });
    if (await sheet.isVisible()) await page.keyboard.press("Escape");
    await expect(workspaceRow(page, 2)).toHaveAttribute("data-status", "ready");
    await expect(quantityOf(page, 1)).toHaveText("20");
    await expect(quantityOf(page, 2)).toHaveText("17");
    // 36 is still fine: one fewer, and it merges
    await fewer(page, 2).click();
    await merge(page, 2);
    await expect(quantityOf(page, 1)).toHaveText("36");
    await expect(more(page, 1)).toBeDisabled();
    expect(await bottleCount(householdId)).toBe(0);
  });
});

test.describe("Bulk Scan: an add that went through unheard, and a merge after it", () => {
  test("the first add's answer is lost, another photo is merged into the row, and it is added again: the first add's bottles are in once, it is said, and the merged photo is a row of its own again", async ({
    page,
    request,
  }) => {
    test.slow();
    const { householdId } = await furnish(page, request, "qtreplay", ["margaux", "leflaive"]);
    await threePhotos(page);
    const sent: { quantity: number; idempotencyKey?: string }[] = [];
    await page.route("**/api/v1/bottles", async (route) => {
      if (route.request().method() !== "POST") return route.continue();
      sent.push(route.request().postDataJSON());
      const response = await route.fetch();
      // the first add reaches the server and is made; its answer never arrives
      if (sent.length === 1) return route.abort("connectionreset");
      return route.fulfill({ response });
    });
    await approve(page, 1, 2);
    await addReviewed(page, /Wine fridge/);
    await expect(workspaceRow(page, 1).getByTestId("row-add-error")).toBeVisible({
      timeout: 20_000,
    });
    expect(await bottleCount(householdId)).toBe(2);
    await expect(workspaceRow(page, 1)).toHaveAttribute("data-status", "ready");

    // Not knowing that, the person merges photo 2 (one bottle) into photo 1 and adds again.
    await merge(page, 2);
    await expect(quantityOf(page, 1)).toHaveText("3");
    await expect(page.getByTestId("workspace-add-reviewed")).toHaveText("Add 3 reviewed bottles");
    await addReviewed(page, /Wine fridge/);
    await expect(workspaceRow(page, 1)).toHaveAttribute("data-status", "done", { timeout: 20_000 });
    await expect(
      page.getByText(
        "These bottles were already added earlier. They are shown as they were saved then; nothing was added twice.",
      ),
    ).toBeVisible();
    await page.screenshot({
      path: `test-results/shots/scanner2-replayed-different-${test.info().project.name}.png`,
      fullPage: true,
    });
    // the same key both times; the second asked for three and got the first add's two back
    expect(sent.map((a) => a.quantity)).toEqual([2, 3]);
    expect(sent[1]!.idempotencyKey).toBe(sent[0]!.idempotencyKey);
    expect(await cellar(householdId)).toEqual([
      { producer: MARGAUX, year: 2015, bottles: 2, place: "Wine fridge" },
    ]);
    // the row says what is really in the cellar for it
    await expect(workspaceRow(page, 1).getByTestId("state")).toContainText("2 bottles");
    // photo 2's bottle was in no add: it is a photo to review again, with its own number
    await expect(workspaceRow(page, 2)).toHaveAttribute("data-status", "ready");
    await expect(workspaceRow(page, 2)).toHaveAttribute("data-group", "review");
    await expect(quantityOf(page, 2)).toHaveText("1");

    // and adding it puts exactly one more in
    await approve(page, 2);
    await addReviewed(page, /Wine fridge/);
    await expect(workspaceRow(page, 2)).toHaveAttribute("data-status", "done", { timeout: 20_000 });
    expect(sent).toHaveLength(3);
    expect(sent[2]!.idempotencyKey).not.toBe(sent[0]!.idempotencyKey);
    expect(await cellar(householdId)).toEqual([
      { producer: MARGAUX, year: 2015, bottles: 3, place: "Wine fridge" },
    ]);
  });
});
