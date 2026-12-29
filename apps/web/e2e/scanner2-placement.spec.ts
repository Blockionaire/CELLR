import { expect, test, type Page } from "@playwright/test";
import { chooseFile, makeJpeg, sql } from "./helpers";
import {
  addFromReview,
  choosePhotos,
  programModel,
  workspaceRow,
  type PhotoSize,
} from "./scan-helpers";
import {
  addReviewed,
  approve,
  bottleCount,
  cellar,
  doubledSpots,
  furnish,
  LABELS,
  setQuantity,
  spots,
  startBatch,
  toWorkspace,
  uniqueSize,
  type Call,
} from "./scanner2-kit";

/**
 * Where scanned bottles physically go (Scanner 2.0, hardening sprint A.1): the exact rack spot a scan was started
 * from, the place chosen for a batch, and what happens when a spot or a place has no room. Every statement about
 * where a bottle lies is read from the database.
 *
 * What the scanner offers (and the tests below state):
 * - an exact spot from "add a bottle here" in a rack (`/scan?place=…&row=…&col=…`): used by the first bottle added in
 *   that visit, and it can be changed there ("Another spot": the rack with its free spots);
 * - on every review, single or a photo of a batch, "Choose an exact spot" under the chosen place: the same rack
 *   picker. The first bottle goes exactly there; a spot taken meanwhile is refused, never swapped;
 * - "Add reviewed" asks for one place for all approved photos. Bottles take the place's first free spots; in a batch
 *   started from a rack spot, the first reviewed photo's first bottle goes on that spot when its rack is chosen.
 *
 * No 3D scene is drawn here: the address the 3D cellar gives the scanner is used directly.
 */

const MARGAUX = "Château Margaux";
const LEFLAIVE = "Domaine Leflaive";
const TEMPIER = "Domaine Tempier";

const place = (page: Page, name: string) =>
  page.getByRole("radio", { name: new RegExp(`^${name}`) });

/** A second place, "Rack", beside the furnished "Wine fridge". */
const addRack = async (call: Call, rows: number, cols: number) =>
  (
    await call<{ id: string }>(
      "post",
      "/storage",
      { label: "Rack", kind: "shelving", rows, cols },
      201,
    )
  ).body.id;

/** One label photo chosen in a single scan, until the review is there (a photo chosen before hydration is not seen). */
async function scanSingle(page: Page, size: PhotoSize) {
  const photo = await makeJpeg(page, size);
  await expect(async () => {
    await chooseFile(page.locator('input[type="file"]').first(), {
      name: "IMG_0001.jpg",
      mimeType: "image/jpeg",
      buffer: photo,
    });
    await expect(page.getByRole("heading", { name: "We found it" })).toBeVisible({
      timeout: 5_000,
    });
  }).toPass({ timeout: 30_000 });
}

/** Bulk, opened from a rack spot, with these photos read. */
async function startBatchAt(page: Page, href: string, sizes: readonly PhotoSize[]) {
  await page.goto(href);
  await expect(page.getByTestId("shutter")).toBeVisible();
  await page.waitForLoadState("networkidle");
  await page.getByRole("radio", { name: "Bulk" }).click();
  await expect(page.getByTestId("capture")).toHaveAttribute("data-mode", "batch");
  await choosePhotos(page, sizes);
  await expect(page.getByTestId("capture-tray").locator('li[data-status="ready"]')).toHaveCount(
    sizes.length,
    { timeout: 45_000 },
  );
}

test.describe("a single scan started from a rack spot", () => {
  test("one bottle lands exactly on the spot, and the way back to the 3D cellar names the place and the bottle", async ({
    page,
    request,
  }) => {
    const { householdId, fridgeId } = await furnish(page, request, "plsingle", ["margaux"]);
    const size = await uniqueSize();
    await programModel(size, { content: LABELS.margaux() });
    await page.goto(`/scan?place=${fridgeId}&row=2&col=3&from=3d`);
    await scanSingle(page, size);
    await expect(place(page, "Wine fridge")).toHaveAttribute("aria-checked", "true");
    await expect(page.getByTestId("add-spot")).toContainText("Wine fridge · Shelf 2 · Position 3");
    await addFromReview(
      page.getByTestId("add-actions").getByRole("button", { name: "Add 1 bottle" }),
    );
    await expect(page.getByText("In Wine fridge · Shelf 2 · Position 3.")).toBeVisible();
    expect(await spots(householdId)).toEqual([`${MARGAUX} @ Wine fridge 2:3`]);
    const [bottle] = await sql<{ id: string }>(
      "select id from public.bottles where household_id = $1",
      [householdId],
    );
    // back to the 3D cellar, on that place, with the new bottle named
    await expect(
      page.locator(`a[href="/cellar?unit=${fridgeId}&added=${bottle!.id}"]`),
    ).toBeVisible();
  });

  test("three bottles: the first on the spot, the others on the first free spots, and the last screen says so", async ({
    page,
    request,
  }) => {
    const { householdId, fridgeId, call, wineIds } = await furnish(page, request, "plthree", [
      "margaux",
      "leflaive",
    ]);
    // 1:1 is taken already: the others must pass it by
    await call(
      "post",
      "/bottles",
      { wineId: wineIds.leflaive, year: 2019, quantity: 1, locationId: fridgeId },
      201,
    );
    expect(await spots(householdId)).toEqual([`${LEFLAIVE} @ Wine fridge 1:1`]);
    const size = await uniqueSize();
    await programModel(size, { content: LABELS.margaux() });
    const adds: { quantity: number; slot?: { row: number; col: number } }[] = [];
    page.on("request", (r) => {
      if (r.method() === "POST" && r.url().endsWith("/api/v1/bottles")) adds.push(r.postDataJSON());
    });
    await page.goto(`/scan?place=${fridgeId}&row=2&col=3`);
    await scanSingle(page, size);
    await page.getByRole("button", { name: "One more" }).click();
    await page.getByRole("button", { name: "One more" }).click();
    await expect(page.getByTestId("add-spot")).toContainText("Shelf 2 · Position 3");
    await expect(page.getByTestId("add-spot")).toContainText(
      "The first bottle goes here; the other 2 take the next free spots.",
    );
    await addFromReview(
      page.getByTestId("add-actions").getByRole("button", { name: "Add 3 bottles" }),
    );
    await expect(
      page.getByText("In Wine fridge. The first is on Shelf 2 · Position 3."),
    ).toBeVisible();
    expect(adds).toEqual([expect.objectContaining({ quantity: 3, slot: { row: 2, col: 3 } })]);
    expect(await spots(householdId)).toEqual([
      `${MARGAUX} @ Wine fridge 1:2`,
      `${MARGAUX} @ Wine fridge 1:3`,
      `${MARGAUX} @ Wine fridge 2:3`,
      `${LEFLAIVE} @ Wine fridge 1:1`,
    ]);
    expect(await doubledSpots(householdId)).toEqual([]);
  });

  test("the number of bottles changed after the spot was chosen: the spot stays, and more bottles than free spots are said and left without a place", async ({
    page,
    request,
  }) => {
    // a fridge of 1×3 with one bottle in it: two spots free
    const { householdId, fridgeId, call, wineIds } = await furnish(
      page,
      request,
      "pledit",
      ["margaux", "leflaive"],
      { rows: 1, cols: 3 },
    );
    await call(
      "post",
      "/bottles",
      { wineId: wineIds.leflaive, year: 2019, quantity: 1, locationId: fridgeId },
      201,
    );
    const size = await uniqueSize();
    await programModel(size, { content: LABELS.margaux() });
    await page.goto(`/scan?place=${fridgeId}&row=1&col=3`);
    await scanSingle(page, size);
    const spot = page.getByTestId("add-spot");
    await expect(spot).toContainText("Wine fridge · Shelf 1 · Position 3");
    await expect(spot).not.toContainText("The first bottle goes here");
    const more = page.getByRole("button", { name: "One more" });
    await more.click();
    await expect(spot).toContainText("Wine fridge · Shelf 1 · Position 3");
    await expect(spot).toContainText(
      "The first bottle goes here; the other takes the next free spots.",
    );
    await more.click();
    await more.click();
    // four bottles, two free spots
    await expect(spot).toContainText("Wine fridge · Shelf 1 · Position 3");
    await expect(
      page.getByText("Only 2 spots are free there. The other 2 will be added without a place."),
    ).toBeVisible();
    // one fewer again: the spot is still the one chosen
    await page.getByRole("button", { name: "One fewer" }).click();
    await expect(spot).toContainText("Wine fridge · Shelf 1 · Position 3");
    await expect(
      page.getByText("Only 2 spots are free there. The other 1 will be added without a place."),
    ).toBeVisible();
    await addFromReview(
      page.getByTestId("add-actions").getByRole("button", { name: "Add 3 bottles" }),
    );
    await expect(page.getByText("2 in Wine fridge, 1 without a place yet.")).toBeVisible();
    await expect(page.getByText("The first is on Shelf 1 · Position 3.")).toBeVisible();
    expect(await spots(householdId)).toEqual([
      `${MARGAUX} @ Wine fridge 1:2`,
      `${MARGAUX} @ Wine fridge 1:3`,
      `${MARGAUX} @ unplaced`,
      `${LEFLAIVE} @ Wine fridge 1:1`,
    ]);
    expect(await doubledSpots(householdId)).toEqual([]);
  });
});

test.describe("Bulk Scan: where a batch's bottles go", () => {
  test("'Add reviewed' with one destination: every bottle takes a free spot of that place, none shares one, none takes a spot that was taken", async ({
    page,
    request,
  }) => {
    test.slow();
    const { householdId, fridgeId, call, wineIds } = await furnish(page, request, "plbulk");
    // two bottles are there already, one of them in the middle of the first shelf
    await call(
      "post",
      "/bottles",
      {
        wineId: wineIds.tempier,
        year: 2018,
        quantity: 1,
        locationId: fridgeId,
        slot: { row: 1, col: 3 },
      },
      201,
    );
    await call(
      "post",
      "/bottles",
      { wineId: wineIds.tempier, year: 2018, quantity: 1, locationId: fridgeId },
      201,
    );
    const before = await spots(householdId);
    expect(before).toEqual([`${TEMPIER} @ Wine fridge 1:1`, `${TEMPIER} @ Wine fridge 1:3`]);
    const sizes = [await uniqueSize(), await uniqueSize(), await uniqueSize()];
    await programModel(sizes[0]!, { content: LABELS.margaux() });
    await programModel(sizes[1]!, { content: LABELS.leflaive() });
    await programModel(sizes[2]!, { content: LABELS.tempier() });
    await startBatch(page, sizes);
    await toWorkspace(page);
    await approve(page, 1, 2);
    await approve(page, 2, 1);
    await approve(page, 3, 3);
    await addReviewed(page, /Wine fridge/);
    const summary = page.getByTestId("series-summary");
    await expect(summary).toBeVisible({ timeout: 20_000 });
    await expect(summary.locator("dl").nth(1)).toContainText(/Wine fridge\s*6 bottles/);
    await expect(summary.locator("dl").nth(1)).not.toContainText("Not placed yet");

    const after = await spots(householdId);
    expect(after).toHaveLength(8);
    expect(after.filter((s) => s.endsWith("unplaced"))).toEqual([]);
    expect(await doubledSpots(householdId)).toEqual([]);
    // the bottles that were there did not move
    for (const s of before) expect(after).toContain(s);
    // the six new ones are on the six first free spots of the fridge, whichever photo was added first
    expect(after.map((s) => s.split(" @ ")[1]).sort()).toEqual(
      ["1:1", "1:2", "1:3", "1:4", "2:1", "2:2", "2:3", "2:4"].map((s) => `Wine fridge ${s}`),
    );
    // and each wine's bottles are together in number
    expect(after.filter((s) => s.startsWith(MARGAUX))).toHaveLength(2);
    expect(after.filter((s) => s.startsWith(LEFLAIVE))).toHaveLength(1);
    expect(after.filter((s) => s.startsWith(TEMPIER))).toHaveLength(5);
  });

  test("more reviewed bottles than the place has room for: said before the yes, the rest is added without a place and said on the last screen", async ({
    page,
    request,
  }) => {
    test.slow();
    const { householdId } = await furnish(page, request, "plroom", ["margaux", "leflaive"], {
      rows: 1,
      cols: 3,
    });
    const sizes = [await uniqueSize(), await uniqueSize()];
    await programModel(sizes[0]!, { content: LABELS.margaux() });
    await programModel(sizes[1]!, { content: LABELS.leflaive() });
    await startBatch(page, sizes);
    await toWorkspace(page);
    await approve(page, 1, 2);
    await approve(page, 2, 3);
    await page.getByTestId("workspace-add-reviewed").click();
    const confirm = page.getByTestId("workspace-confirm");
    await confirm.getByRole("radio", { name: /Wine fridge/ }).click();
    await expect(confirm.getByRole("status")).toHaveText(
      "Only 3 spots are free there. The other 2 will be added without a place.",
    );
    await page.getByTestId("workspace-confirm-add").click();
    const summary = page.getByTestId("series-summary");
    await expect(summary).toBeVisible({ timeout: 20_000 });
    await expect(summary).toContainText("2 wines, 5 bottles, from one batch.");
    const where = summary.locator("dl").nth(1);
    await expect(where).toContainText(/Wine fridge\s*3 bottles/);
    await expect(where).toContainText(/Not placed yet\s*2 bottles/);

    const after = await spots(householdId);
    expect(after).toHaveLength(5);
    expect(after.filter((s) => s.endsWith("unplaced"))).toHaveLength(2);
    expect(
      after
        .filter((s) => !s.endsWith("unplaced"))
        .map((s) => s.split(" @ ")[1])
        .sort(),
    ).toEqual(["Wine fridge 1:1", "Wine fridge 1:2", "Wine fridge 1:3"]);
    expect(await doubledSpots(householdId)).toEqual([]);
    // nothing went to a place nobody chose
    expect((await cellar(householdId)).map((r) => r.place)).not.toContain("Rack");
  });

  test("the number of bottles changed after the destination was chosen: the destination is kept and the sheet counts again", async ({
    page,
    request,
  }) => {
    test.slow();
    const { householdId, call } = await furnish(page, request, "plrecount", ["margaux"], {
      rows: 1,
      cols: 2,
    });
    await addRack(call, 2, 2);
    const sizes = [await uniqueSize()];
    await programModel(sizes[0]!, { content: LABELS.margaux() });
    await startBatch(page, sizes);
    await toWorkspace(page);
    await approve(page, 1, 1);
    await page.getByTestId("workspace-add-reviewed").click();
    const confirm = page.getByTestId("workspace-confirm");
    await expect(page.getByRole("dialog", { name: "Add 1 bottle" })).toBeVisible();
    await confirm.getByRole("radio", { name: /Wine fridge/ }).click();
    await expect(confirm.getByRole("radio", { name: /Wine fridge/ })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    await expect(confirm.getByRole("status")).toHaveCount(0);
    // not yet: back to the list, and three bottles after all
    await page.keyboard.press("Escape");
    await expect(confirm).toHaveCount(0);
    expect(await bottleCount(householdId)).toBe(0);
    await setQuantity(page, 1, 3);
    await expect(page.getByTestId("workspace-add-reviewed")).toHaveText("Add 3 reviewed bottles");
    await page.getByTestId("workspace-add-reviewed").click();
    await expect(page.getByRole("dialog", { name: "Add 3 bottles" })).toBeVisible();
    // the place chosen before is still the one chosen, and what it cannot hold is said now
    await expect(confirm.getByRole("radio", { name: /Wine fridge/ })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    await expect(confirm.getByRole("status")).toHaveText(
      "Only 2 spots are free there. The other 1 will be added without a place.",
    );
    await page.getByTestId("workspace-confirm-add").click();
    await expect(page.getByTestId("series-summary")).toBeVisible({ timeout: 20_000 });
    expect(await spots(householdId)).toEqual([
      `${MARGAUX} @ Wine fridge 1:1`,
      `${MARGAUX} @ Wine fridge 1:2`,
      `${MARGAUX} @ unplaced`,
    ]);
  });

  test("two wines of one batch into two different places, each on an exact spot chosen on its own review", async ({
    page,
    request,
  }) => {
    test.slow();
    const { householdId, call } = await furnish(page, request, "pltwo", ["margaux", "leflaive"]);
    await addRack(call, 2, 3);
    const sizes = [await uniqueSize(), await uniqueSize()];
    await programModel(sizes[0]!, { content: LABELS.margaux() });
    await programModel(sizes[1]!, { content: LABELS.leflaive() });
    const adds: { quantity: number; slot?: { row: number; col: number } }[] = [];
    page.on("request", (r) => {
      if (r.method() === "POST" && r.url().endsWith("/api/v1/bottles")) adds.push(r.postDataJSON());
    });
    await startBatch(page, sizes);
    await toWorkspace(page);
    await page.getByTestId("workspace-review-next").click();
    const position = page.getByTestId("batch-position");
    await expect(position).toContainText("Photo 1 · 2 left to review");
    // No spot is chosen for anyone: the place, and the offer to choose a spot in it.
    const spot = page.getByTestId("add-spot");
    const choose = page.getByTestId("add-spot-choose");
    await expect(spot).toHaveCount(0);
    await place(page, "Rack").click();
    await expect(place(page, "Rack")).toHaveAttribute("aria-checked", "true");
    await expect(choose).toHaveText(/Choose an exact spot/);
    await choose.click();
    const picker = page.getByRole("dialog");
    await expect(picker.getByRole("heading", { name: "Choose a spot" })).toBeVisible();
    await picker.getByRole("button", { name: "Shelf 2, position 3, empty" }).click();
    await expect(spot).toContainText("Rack · Shelf 2 · Position 3");
    await expect(choose).toHaveCount(0);
    // two bottles: the first on the spot, the other on the next free one
    await page.getByRole("button", { name: "One more" }).click();
    await expect(spot).toContainText(
      "The first bottle goes here; the other takes the next free spots.",
    );
    await page.getByRole("button", { name: "Confirm & next" }).click();

    await expect(position).toContainText("Photo 2 · 1 left to review");
    // the place used last is offered for the next photo; the spot was the first photo's own
    await expect(place(page, "Rack")).toHaveAttribute("aria-checked", "true");
    await expect(spot).toHaveCount(0);
    await place(page, "Wine fridge").click();
    await expect(place(page, "Wine fridge")).toHaveAttribute("aria-checked", "true");
    await choose.click();
    await picker.getByRole("button", { name: "Shelf 3, position 2, empty" }).click();
    await expect(spot).toContainText("Wine fridge · Shelf 3 · Position 2");
    await page.getByRole("button", { name: "Confirm & finish" }).click();

    const summary = page.getByTestId("series-summary");
    await expect(summary).toBeVisible({ timeout: 20_000 });
    const where = summary.locator("dl").nth(1);
    await expect(where).toContainText(/Rack\s*2 bottles/);
    await expect(where).toContainText(/Wine fridge\s*1 bottle/);
    expect(adds.map((a) => [a.quantity, a.slot])).toEqual([
      [2, { row: 2, col: 3 }],
      [1, { row: 3, col: 2 }],
    ]);
    expect(await spots(householdId)).toEqual([
      `${MARGAUX} @ Rack 1:1`,
      `${MARGAUX} @ Rack 2:3`,
      `${LEFLAIVE} @ Wine fridge 3:2`,
    ]);
    expect(await doubledSpots(householdId)).toEqual([]);
  });

  test("a place without a spot chosen: the bottle takes the first free spot, and no exact spot is sent", async ({
    page,
    request,
  }) => {
    test.slow();
    const { householdId } = await furnish(page, request, "plnospot", ["margaux"]);
    const sizes = [await uniqueSize()];
    await programModel(sizes[0]!, { content: LABELS.margaux() });
    const adds: { slot?: unknown }[] = [];
    page.on("request", (r) => {
      if (r.method() === "POST" && r.url().endsWith("/api/v1/bottles")) adds.push(r.postDataJSON());
    });
    await startBatch(page, sizes);
    await toWorkspace(page);
    await page.getByTestId("workspace-review-next").click();
    await expect(place(page, "Wine fridge")).toHaveAttribute("aria-checked", "true");
    await expect(page.getByTestId("add-spot-choose")).toBeVisible();
    // "Not placed yet" has no spots to choose from
    await page.getByRole("radio", { name: /Not placed yet/ }).click();
    await expect(page.getByTestId("add-spot-choose")).toHaveCount(0);
    await place(page, "Wine fridge").click();
    // a spot picked and given back ("Let CELLR choose") is no spot
    await page.getByTestId("add-spot-choose").click();
    const picker = page.getByRole("dialog");
    await picker.getByRole("button", { name: "Shelf 2, position 2, empty" }).click();
    await expect(page.getByTestId("add-spot")).toContainText("Shelf 2 · Position 2");
    await page.getByTestId("add-spot").getByRole("button", { name: "Another spot" }).click();
    await picker.getByRole("button", { name: "Let CELLR choose" }).click();
    await expect(page.getByTestId("add-spot")).toHaveCount(0);
    await expect(page.getByTestId("add-spot-choose")).toBeVisible();
    await page.getByRole("button", { name: "Confirm & finish" }).click();
    await expect(page.getByTestId("series-summary")).toBeVisible({ timeout: 20_000 });
    expect(adds).toHaveLength(1);
    expect(adds[0]!.slot).toBeUndefined();
    expect(await spots(householdId)).toEqual([`${MARGAUX} @ Wine fridge 1:1`]);
  });

  test("a spot chosen on a batch photo's review and taken before confirming: refused and said, the bottles are not added, nothing is placed elsewhere", async ({
    page,
    request,
  }) => {
    test.slow();
    const { householdId, fridgeId, call, wineIds } = await furnish(page, request, "plchosen", [
      "margaux",
      "leflaive",
    ]);
    const sizes = [await uniqueSize()];
    await programModel(sizes[0]!, { content: LABELS.margaux() });
    await startBatch(page, sizes);
    await toWorkspace(page);
    await page.getByTestId("workspace-review-next").click();
    await page.getByTestId("add-spot-choose").click();
    const picker = page.getByRole("dialog");
    await picker.getByRole("button", { name: "Shelf 1, position 4, empty" }).click();
    const spot = page.getByTestId("add-spot");
    await expect(spot).toContainText("Wine fridge · Shelf 1 · Position 4");
    await page.getByRole("button", { name: "One more" }).click();
    await call(
      "post",
      "/bottles",
      {
        wineId: wineIds.leflaive,
        year: 2019,
        quantity: 1,
        locationId: fridgeId,
        slot: { row: 1, col: 4 },
      },
      201,
    );
    const before = await spots(householdId);
    await page.getByRole("button", { name: "Confirm & finish" }).click();
    await expect(page.getByText("That spot was just taken. Pick another.")).toHaveAttribute(
      "role",
      "alert",
    );
    await page.screenshot({
      path: `test-results/shots/scanner2-spot-taken-${test.info().project.name}.png`,
      fullPage: true,
    });
    expect(await spots(householdId)).toEqual(before);
    expect(await bottleCount(householdId)).toBe(1);
    await expect(spot).toContainText("Wine fridge · Shelf 1 · Position 4");
    await expect(page.getByTestId("series-summary")).toHaveCount(0);
    // back in the batch the photo is still to review, not added
    await page
      .getByTestId("batch-position")
      .getByRole("button", { name: "Back to the batch" })
      .click();
    await expect(workspaceRow(page, 1)).toHaveAttribute("data-status", "ready");
    expect(await bottleCount(householdId)).toBe(1);
  });

  test("a spot chosen on one photo's review and then left without adding stays with that review: 'Add reviewed' promises no spot and uses none, and the next photo opens without it", async ({
    page,
    request,
  }) => {
    test.slow();
    const { householdId } = await furnish(page, request, "plleft", ["margaux", "leflaive"]);
    const sizes = [await uniqueSize(), await uniqueSize()];
    await programModel(sizes[0]!, { content: LABELS.margaux() });
    await programModel(sizes[1]!, { content: LABELS.leflaive() });
    await startBatch(page, sizes);
    await toWorkspace(page);
    await page.getByTestId("workspace-review-next").click();
    await expect(page.getByTestId("batch-position")).toContainText("Photo 1");
    await page.getByTestId("add-spot-choose").click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Shelf 2, position 3, empty" })
      .click();
    await expect(page.getByTestId("add-spot")).toContainText("Wine fridge · Shelf 2 · Position 3");
    // left without adding
    await page
      .getByTestId("batch-position")
      .getByRole("button", { name: "Back to the batch" })
      .click();
    await expect(page.getByTestId("workspace")).toBeVisible();
    // the other photo's review does not inherit the spot
    await workspaceRow(page, 2).getByTestId("row-open").click();
    await expect(page.getByTestId("batch-position")).toContainText("Photo 2");
    await expect(page.getByTestId("add-spot")).toHaveCount(0);
    await page
      .getByTestId("batch-position")
      .getByRole("button", { name: "Back to the batch" })
      .click();
    // nor does "Add reviewed": no spot is promised, and none but the next free ones is used
    await approve(page, 1);
    await approve(page, 2);
    await page.getByTestId("workspace-add-reviewed").click();
    const confirm = page.getByTestId("workspace-confirm");
    await confirm.getByRole("radio", { name: /Wine fridge/ }).click();
    await expect(page.getByTestId("workspace-confirm-spot")).toHaveCount(0);
    await page.getByTestId("workspace-confirm-add").click();
    await expect(page.getByTestId("series-summary")).toBeVisible({ timeout: 30_000 });
    const placed = await spots(householdId);
    expect(placed).toHaveLength(2);
    expect(placed.join(" | ")).not.toContain("2:3");
  });

  test("a batch started from a rack spot: the first photo reviewed goes on that spot or on another one picked in the rack, and the next photo starts with a place, not a spot", async ({
    page,
    request,
  }) => {
    test.slow();
    const { householdId, fridgeId } = await furnish(page, request, "plbatchspot", [
      "margaux",
      "leflaive",
    ]);
    const sizes = [await uniqueSize(), await uniqueSize()];
    await programModel(sizes[0]!, { content: LABELS.margaux() });
    await programModel(sizes[1]!, { content: LABELS.leflaive() });
    await startBatchAt(page, `/scan?place=${fridgeId}&row=3&col=4`, sizes);
    await toWorkspace(page);
    await page.getByTestId("workspace-review-next").click();
    await expect(page.getByTestId("batch-position")).toContainText("Photo 1 · 2 left to review");
    const spot = page.getByTestId("add-spot");
    await expect(spot).toContainText("Wine fridge · Shelf 3 · Position 4");
    // another spot, picked in the rack itself
    await spot.getByRole("button", { name: "Another spot" }).click();
    const picker = page.getByRole("dialog");
    await expect(picker.getByRole("heading", { name: "Choose a spot" })).toBeVisible();
    await picker.getByRole("button", { name: "Shelf 2, position 2, empty" }).click();
    await expect(spot).toContainText("Wine fridge · Shelf 2 · Position 2");
    await page.getByRole("button", { name: "Confirm & next" }).click();

    await expect(page.getByTestId("batch-position")).toContainText("Photo 2 · 1 left to review");
    // the spot was the first bottle's: the second photo has the place, and no spot unless one is chosen for it
    await expect(place(page, "Wine fridge")).toHaveAttribute("aria-checked", "true");
    await expect(page.getByTestId("add-spot")).toHaveCount(0);
    await page.getByRole("button", { name: "Confirm & finish" }).click();
    await expect(page.getByTestId("series-summary")).toBeVisible({ timeout: 20_000 });
    expect(await spots(householdId)).toEqual([
      `${MARGAUX} @ Wine fridge 2:2`,
      `${LEFLAIVE} @ Wine fridge 1:1`,
    ]);
  });

  test("a spot taken between choosing and adding: refused and said, nothing is placed anywhere else, and another spot then takes the same add once", async ({
    page,
    request,
  }) => {
    test.slow();
    const { householdId, fridgeId, call, wineIds } = await furnish(page, request, "pltaken", [
      "margaux",
      "leflaive",
    ]);
    const sizes = [await uniqueSize()];
    await programModel(sizes[0]!, { content: LABELS.margaux() });
    const adds: { idempotencyKey?: string; slot?: { row: number; col: number } }[] = [];
    page.on("request", (r) => {
      if (r.method() === "POST" && r.url().endsWith("/api/v1/bottles")) adds.push(r.postDataJSON());
    });
    await startBatchAt(page, `/scan?place=${fridgeId}&row=2&col=2`, sizes);
    await toWorkspace(page);
    await page.getByTestId("workspace-review-next").click();
    const spot = page.getByTestId("add-spot");
    await expect(spot).toContainText("Wine fridge · Shelf 2 · Position 2");
    await page.getByRole("button", { name: "One more" }).click();
    // someone else puts a bottle there meanwhile
    await call(
      "post",
      "/bottles",
      {
        wineId: wineIds.leflaive,
        year: 2019,
        quantity: 1,
        locationId: fridgeId,
        slot: { row: 2, col: 2 },
      },
      201,
    );
    const before = await spots(householdId);
    expect(before).toEqual([`${LEFLAIVE} @ Wine fridge 2:2`]);
    const add = page.getByRole("button", { name: "Confirm & finish" });
    await add.click();
    await expect(page.getByText("That spot was just taken. Pick another.")).toHaveAttribute(
      "role",
      "alert",
    );
    // refused whole: no bottle of the two went anywhere, placed or not
    expect(await spots(householdId)).toEqual(before);
    expect(await bottleCount(householdId)).toBe(1);
    // the photo is still to be reviewed, and the spot is still the one chosen (never swapped for another)
    await expect(spot).toContainText("Wine fridge · Shelf 2 · Position 2");
    await expect(page.getByTestId("series-summary")).toHaveCount(0);

    await spot.getByRole("button", { name: "Another spot" }).click();
    const picker = page.getByRole("dialog");
    await expect(picker.getByRole("button", { name: "Shelf 2, position 2, empty" })).toHaveCount(0);
    await picker.getByRole("button", { name: "Shelf 3, position 1, empty" }).click();
    await expect(spot).toContainText("Wine fridge · Shelf 3 · Position 1");
    await expect(page.getByText("That spot was just taken. Pick another.")).toBeHidden();
    await add.click();
    await expect(page.getByTestId("series-summary")).toBeVisible({ timeout: 20_000 });
    expect(await spots(householdId)).toEqual([
      `${MARGAUX} @ Wine fridge 1:1`,
      `${MARGAUX} @ Wine fridge 3:1`,
      `${LEFLAIVE} @ Wine fridge 2:2`,
    ]);
    // the same photo, the same key, both times: the refusal did not use the key up
    expect(adds).toHaveLength(2);
    expect(adds[0]!.slot).toEqual({ row: 2, col: 2 });
    expect(adds[1]!.slot).toEqual({ row: 3, col: 1 });
    expect(adds[0]!.idempotencyKey).toMatch(/^[0-9a-f-]{36}$/);
    expect(adds[1]!.idempotencyKey).toBe(adds[0]!.idempotencyKey);
    await expect(workspaceRow(page, 1)).toHaveCount(0);
  });
});

test.describe("Bulk Scan started from a rack spot: 'Add reviewed'", () => {
  const LINE =
    "The first bottle goes on Shelf 3 · Position 4; the others take the next free spots.";

  test("the spot's rack as destination: said before the yes, and the first reviewed photo's first bottle lies exactly there", async ({
    page,
    request,
  }) => {
    test.slow();
    const { householdId, fridgeId, call } = await furnish(page, request, "plrspot");
    await addRack(call, 2, 3);
    const sizes = [await uniqueSize(), await uniqueSize(), await uniqueSize()];
    await programModel(sizes[0]!, { content: LABELS.margaux() });
    await programModel(sizes[1]!, { content: LABELS.leflaive() });
    await programModel(sizes[2]!, { content: LABELS.tempier() });
    await startBatchAt(page, `/scan?place=${fridgeId}&row=3&col=4`, sizes);
    await toWorkspace(page);
    await approve(page, 1, 2);
    await approve(page, 2, 1);
    await approve(page, 3, 2);
    await page.getByTestId("workspace-add-reviewed").click();
    const confirm = page.getByTestId("workspace-confirm");
    const line = page.getByTestId("workspace-confirm-spot");
    // another destination: no spot, and no such line
    await confirm.getByRole("radio", { name: /^Rack/ }).click();
    await expect(line).toHaveCount(0);
    await confirm.getByRole("radio", { name: /Not placed yet/ }).click();
    await expect(line).toHaveCount(0);
    await confirm.getByRole("radio", { name: /Wine fridge/ }).click();
    await expect(line).toHaveText(LINE);
    await page.screenshot({
      path: `test-results/shots/scanner2-confirm-spot-${test.info().project.name}.png`,
    });
    await page.getByTestId("workspace-confirm-add").click();
    await expect(page.getByTestId("series-summary")).toBeVisible({ timeout: 20_000 });
    expect(await spots(householdId)).toEqual([
      `${MARGAUX} @ Wine fridge 1:1`,
      `${MARGAUX} @ Wine fridge 3:4`,
      `${LEFLAIVE} @ Wine fridge 1:2`,
      `${TEMPIER} @ Wine fridge 1:3`,
      `${TEMPIER} @ Wine fridge 1:4`,
    ]);
    expect(await doubledSpots(householdId)).toEqual([]);
  });

  test("another destination than the spot's rack: no spot is used, and nothing lands on it", async ({
    page,
    request,
  }) => {
    test.slow();
    const { householdId, fridgeId, call } = await furnish(page, request, "plrother", [
      "margaux",
      "leflaive",
    ]);
    await addRack(call, 2, 3);
    const sizes = [await uniqueSize(), await uniqueSize()];
    await programModel(sizes[0]!, { content: LABELS.margaux() });
    await programModel(sizes[1]!, { content: LABELS.leflaive() });
    const adds: { slot?: unknown }[] = [];
    page.on("request", (r) => {
      if (r.method() === "POST" && r.url().endsWith("/api/v1/bottles")) adds.push(r.postDataJSON());
    });
    await startBatchAt(page, `/scan?place=${fridgeId}&row=3&col=4`, sizes);
    await toWorkspace(page);
    await approve(page, 1);
    await approve(page, 2);
    await page.getByTestId("workspace-add-reviewed").click();
    const confirm = page.getByTestId("workspace-confirm");
    await confirm.getByRole("radio", { name: /^Rack/ }).click();
    await expect(page.getByTestId("workspace-confirm-spot")).toHaveCount(0);
    await page.getByTestId("workspace-confirm-add").click();
    await expect(page.getByTestId("series-summary")).toBeVisible({ timeout: 20_000 });
    expect(adds).toHaveLength(2);
    for (const add of adds) expect(add.slot).toBeUndefined();
    expect(await spots(householdId)).toEqual([`${MARGAUX} @ Rack 1:1`, `${LEFLAIVE} @ Rack 1:2`]);
  });

  test("the spot taken meanwhile: the first reviewed photo is not added and says why, the others go to free spots, and nothing takes its place silently", async ({
    page,
    request,
  }) => {
    test.slow();
    const { householdId, fridgeId, call, wineIds } = await furnish(page, request, "plrtaken");
    const sizes = [await uniqueSize(), await uniqueSize()];
    await programModel(sizes[0]!, { content: LABELS.margaux() });
    await programModel(sizes[1]!, { content: LABELS.leflaive() });
    await startBatchAt(page, `/scan?place=${fridgeId}&row=3&col=4`, sizes);
    await toWorkspace(page);
    await approve(page, 1, 2);
    await approve(page, 2, 1);
    await page.getByTestId("workspace-add-reviewed").click();
    const confirm = page.getByTestId("workspace-confirm");
    await confirm.getByRole("radio", { name: /Wine fridge/ }).click();
    await expect(page.getByTestId("workspace-confirm-spot")).toHaveText(LINE);
    // someone else's bottle goes on the spot before the yes
    await call(
      "post",
      "/bottles",
      {
        wineId: wineIds.tempier,
        year: 2020,
        quantity: 1,
        locationId: fridgeId,
        slot: { row: 3, col: 4 },
      },
      201,
    );
    await page.getByTestId("workspace-confirm-add").click();
    await expect(workspaceRow(page, 2)).toHaveAttribute("data-status", "done", { timeout: 20_000 });
    await expect(workspaceRow(page, 1)).toHaveAttribute("data-status", "ready");
    await expect(workspaceRow(page, 1).getByTestId("row-add-error")).toHaveText(
      "Not added: That spot was just taken. Pick another.",
    );
    await page.screenshot({
      path: `test-results/shots/scanner2-confirm-spot-taken-${test.info().project.name}.png`,
      fullPage: true,
    });
    expect(await spots(householdId)).toEqual([
      `${LEFLAIVE} @ Wine fridge 1:1`,
      `${TEMPIER} @ Wine fridge 3:4`,
    ]);
    expect(await bottleCount(householdId)).toBe(2);
  });
});

test.describe("the same exact spot asked for twice at once", () => {
  test("two adds to one spot at the same moment: exactly one is taken, the other is refused whole", async ({
    page,
    request,
  }) => {
    const { householdId, fridgeId, call, wineIds } = await furnish(page, request, "plrace", [
      "margaux",
      "leflaive",
    ]);
    for (let round = 1; round <= 4; round++) {
      // the last shelf, so the second bottle of an add (first free spot, from the top) never meets it
      const slot = { row: 3, col: round };
      const [a, b] = await Promise.all([
        call("post", "/bottles", {
          wineId: wineIds.margaux,
          year: 2015,
          quantity: 2,
          locationId: fridgeId,
          slot,
        }),
        call("post", "/bottles", {
          wineId: wineIds.leflaive,
          year: 2019,
          quantity: 2,
          locationId: fridgeId,
          slot,
        }),
      ]);
      expect([a.status, b.status].sort(), `round ${round}`).toEqual([201, 409]);
      const loser = a.status === 409 ? a : b;
      expect((loser.body as { error?: { code?: string } }).error?.code).toBe("CONFLICT");
      // two bottles more, not four: the refused add left nothing behind
      expect(await bottleCount(householdId)).toBe(round * 2);
      expect(await doubledSpots(householdId)).toEqual([]);
      const onSpot = (await spots(householdId)).filter((s) =>
        s.endsWith(`Wine fridge ${slot.row}:${slot.col}`),
      );
      expect(onSpot).toHaveLength(1);
      expect(onSpot[0]!.startsWith(a.status === 201 ? MARGAUX : LEFLAIVE)).toBe(true);
    }
    expect((await spots(householdId)).filter((s) => s.endsWith("unplaced"))).toEqual([]);
  });
});
