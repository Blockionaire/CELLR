import type { Locator, Page } from "@playwright/test";
// `test` with `deviceFiles`: the tests that look at a photo kept on the device ask for a browser that can keep one.
import { expect, test } from "./device-files";
import {
  apiClient,
  arrive,
  audit,
  bearer,
  chooseFile,
  makeJpeg,
  MILESTONE1_URL,
  settled,
  sql,
} from "./helpers";
import {
  addFromReview,
  choosePhotos,
  expectBulkReachable,
  modelCalls,
  openBulk,
  programModel,
  tappable,
  wineLabel,
  workspaceRow,
  type PhotoSize,
} from "./scan-helpers";
import { photoSize } from "./photo-size";

/**
 * Scanner 2.0, end to end: Bulk Scan (capture tray, workspace, review, completion), the batch kept on the device,
 * adding exactly once, the Premium gate, and the single scan with its quantity. What a test says about the cellar it
 * reads from the database, not from the screen.
 *
 * What this is and is not: a desktop Chromium drawing phone-sized pages against the local stack and a programmed
 * model. It proves the app's own rules. It says nothing about a real phone's camera, its permission prompts, its
 * keyboard or its speed; those stay manual checks (docs/SCANNING.md, "Camera permission").
 */

const shot = (name: string) => `test-results/shots/scanner2-${name}.png`;
const project = () => test.info().project.name;

const WINES = {
  margaux: {
    producer: "Château Margaux",
    name: "Pavillon Rouge",
    type: "red",
    countryCode: "FR",
    region: "Bordeaux",
  },
  leflaive: {
    producer: "Domaine Leflaive",
    name: "Puligny-Montrachet",
    type: "white",
    countryCode: "FR",
    region: "Burgundy",
  },
  tempier: {
    producer: "Domaine Tempier",
    name: "Bandol",
    type: "red",
    countryCode: "FR",
    region: "Provence",
  },
} as const;
type WineKey = keyof typeof WINES;

/** A sure reading of each of the three wines (a year on each, nothing hard to read). */
const LABELS: Record<WineKey, (over?: Record<string, unknown>) => Record<string, unknown>> = {
  margaux: (over = {}) => wineLabel(over),
  leflaive: (over = {}) =>
    wineLabel({
      producer: "Domaine Leflaive",
      wine_name: "Puligny-Montrachet",
      wine_type: "white",
      vintage: 2019,
      region: "Burgundy",
      appellation: "Puligny-Montrachet",
      text_seen: "DOMAINE LEFLAIVE PULIGNY-MONTRACHET 2019",
      ...over,
    }),
  tempier: (over = {}) =>
    wineLabel({
      producer: "Domaine Tempier",
      wine_name: "Bandol",
      vintage: 2020,
      region: "Provence",
      appellation: "Bandol",
      text_seen: "DOMAINE TEMPIER BANDOL 2020",
      ...over,
    }),
};

/** A photo size no other test has: the stack hands them out, a block of its own for this file (photo-size.ts). */
const uniqueSize = () => photoSize("batch");
/** The same, small: for tests that take many photos and only need them to be different. */
const smallSize = () => photoSize("small");
/** So many sizes, one after the other. */
const severalSizes = async (
  count: number,
  next: () => Promise<PhotoSize>,
): Promise<PhotoSize[]> => {
  const all: PhotoSize[] = [];
  for (let i = 0; i < count; i += 1) all.push(await next());
  return all;
};

type ApiRequest = Parameters<typeof apiClient>[0];

/** A person with a household, a place for bottles ("Wine fridge", 12 spots) and the wines asked for. */
async function furnish(
  page: Page,
  request: ApiRequest,
  who: string,
  wines: readonly WineKey[] = ["margaux", "leflaive", "tempier"],
) {
  const { email, householdId } = await arrive(page, who);
  const { call, token } = await apiClient(request, email);
  const fridge = await call<{ id: string }>(
    "post",
    "/storage",
    { label: "Wine fridge", kind: "fridge", rows: 3, cols: 4 },
    201,
  );
  for (const key of wines) await call("post", "/wines", WINES[key], 201);
  return { email, householdId, call, token, fridgeId: fridge.body.id };
}

interface CellarRow {
  producer: string;
  year: number | null;
  bottles: number;
  place: string | null;
  photos: number;
}
/** What is in the cellar, per wine, vintage and place (`photos`: how many different label photos the bottles wear). */
const cellar = (householdId: string) =>
  sql<CellarRow>(
    `select p.name as producer, v.year, count(*)::int as bottles, l.label as place,
            count(distinct b.front_image_id)::int as photos
       from public.bottles b
       join public.wine_vintages v on v.id = b.vintage_id
       join public.wines w on w.id = v.wine_id
       join public.producers p on p.id = w.producer_id
       left join public.cellar_locations l on l.id = b.location_id
      where b.household_id = $1
      group by p.name, v.year, l.label
      order by p.name, v.year`,
    [householdId],
  );
const bottleCount = async (householdId: string) =>
  (
    await sql<{ n: number }>(
      "select count(*)::int as n from public.bottles where household_id = $1",
      [householdId],
    )
  )[0]!.n;
/** Paid work recorded for the household (one row per model call). */
const usageRows = async (householdId: string) =>
  (
    await sql<{ n: number }>(
      "select count(*)::int as n from public.ai_usage where household_id = $1",
      [householdId],
    )
  )[0]!.n;

/** Bulk: these photos chosen from the library, all read (each has its mark in the tray), the counter right. */
async function startBatch(page: Page, sizes: readonly PhotoSize[], ready = sizes.length) {
  await openBulk(page);
  await choosePhotos(page, sizes);
  await expect(page.getByTestId("capture-count")).toContainText(`${sizes.length}/20`);
  await expect(page.getByTestId("capture-tray").locator('li[data-status="ready"]')).toHaveCount(
    ready,
    { timeout: 45_000 },
  );
}
async function toWorkspace(page: Page) {
  await page.getByTestId("capture-review").click();
  await expect(page.getByTestId("workspace")).toBeVisible();
}
const quantityOf = (page: Page, n: number) =>
  workspaceRow(page, n)
    .getByRole("group", { name: `Bottles for photo ${n}` })
    .locator("output");
const approveSwitch = (page: Page, n: number) =>
  workspaceRow(page, n).getByRole("switch", { name: `Photo ${n} is right` });
/** Approves photo `n` on its row; with `quantity`, says first how many bottles it stands for. */
async function approve(page: Page, n: number, quantity?: number) {
  if (quantity !== undefined) {
    const stepper = workspaceRow(page, n).getByRole("group", { name: `Bottles for photo ${n}` });
    const now = Number(await quantityOf(page, n).textContent());
    for (let i = now; i < quantity; i++)
      await stepper.getByRole("button", { name: "One more" }).click();
    await expect(quantityOf(page, n)).toHaveText(String(quantity));
  }
  await approveSwitch(page, n).click();
  await expect(approveSwitch(page, n)).toHaveAttribute("aria-checked", "true");
}
/** "Add N reviewed bottles", the place they go to, and the yes. */
async function addReviewed(page: Page, place: string | RegExp) {
  await page.getByTestId("workspace-add-reviewed").click();
  const confirm = page.getByTestId("workspace-confirm");
  await expect(confirm).toBeVisible();
  await confirm.getByRole("radio", { name: place }).click();
  await expect(confirm.getByRole("radio", { name: place })).toHaveAttribute("aria-checked", "true");
  await page.getByTestId("workspace-confirm-add").click();
}
/** The two big numbers of the completion screen: wines and bottles. */
async function completionNumbers(page: Page) {
  const numbers = page.getByTestId("series-summary").locator("dl").first().locator("dd");
  await expect(numbers).toHaveCount(2);
  const [wines, bottles] = await numbers.allTextContents();
  return { wines: Number(wines), bottles: Number(bottles) };
}

interface StoredItem {
  n: number;
  status: string;
  reviewed: boolean;
  quantity: number;
}
/**
 * The batch as this device keeps it (IndexedDB `cellr-scan`), for waiting until a change has really been written
 * before the page is thrown away. Only asked once the scanner has opened its store.
 */
const storedBatch = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<{ items: StoredItem[]; photos: number } | null>((resolve) => {
        const req = indexedDB.open("cellr-scan");
        req.onerror = () => resolve(null);
        req.onsuccess = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains("sessions")) {
            // not the scanner's database (it had not opened one): leave nothing behind that could be mistaken for it
            db.close();
            indexedDB.deleteDatabase("cellr-scan");
            return resolve(null);
          }
          const tx = db.transaction(["sessions", "photos"], "readonly");
          const sessions = tx.objectStore("sessions").getAll();
          const photos = tx.objectStore("photos").count();
          tx.oncomplete = () => {
            db.close();
            const record = sessions.result[0] as { queue: { items: StoredItem[] } } | undefined;
            resolve({
              items: (record?.queue.items ?? []).map((i) => ({
                n: i.n,
                status: i.status,
                reviewed: i.reviewed,
                quantity: i.quantity,
              })),
              photos: photos.result,
            });
          };
          tx.onerror = () => {
            db.close();
            resolve(null);
          };
        };
      }),
  );

test.describe("Bulk Scan: from the photos to the cellar", () => {
  test("three wines: the tray counts them, each is approved on its row with its number of bottles, and one tap adds them where they go", async ({
    page,
    request,
  }) => {
    test.slow();
    const { householdId } = await furnish(page, request, "s2happy");
    const sizes = [await uniqueSize(), await uniqueSize(), await uniqueSize()];
    await programModel(sizes[0]!, { content: LABELS.margaux() });
    await programModel(sizes[1]!, { content: LABELS.leflaive() });
    await programModel(sizes[2]!, { content: LABELS.tempier() });
    let scans = 0;
    let adds = 0;
    page.on("request", (r) => {
      if (r.method() !== "POST") return;
      if (r.url().endsWith("/api/v1/scans")) scans += 1;
      if (r.url().endsWith("/api/v1/bottles")) adds += 1;
    });

    await startBatch(page, sizes);
    // Each photo is in the tray, said in words on its button.
    const tray = page.getByTestId("capture-tray");
    await expect(tray.locator("li")).toHaveCount(3);
    for (const n of [1, 2, 3])
      await expect(tray.getByRole("button", { name: `Photo ${n}: ready` })).toBeVisible();
    await page.screenshot({ path: shot(`tray-${project()}`) });

    await toWorkspace(page);
    await expect(page.getByTestId("series-counts")).toHaveText(
      /To review\s*3\s*Reviewed\s*0\s*Added\s*0\s*Left out\s*0/,
    );
    await expect(workspaceRow(page, 1)).toContainText("Château Margaux Pavillon Rouge");
    await expect(workspaceRow(page, 1).getByTestId("state")).toHaveText(
      "2015 · Already in your cellar",
    );
    await expect(workspaceRow(page, 2)).toContainText("Domaine Leflaive Puligny-Montrachet");
    await expect(workspaceRow(page, 3)).toContainText("Domaine Tempier Bandol");
    // Nothing is approved for the person, and nothing can be added yet.
    for (const n of [1, 2, 3]) {
      await expect(approveSwitch(page, n)).toHaveAttribute("aria-checked", "false");
      await expect(quantityOf(page, n)).toHaveText("1");
    }
    await expect(page.getByTestId("workspace-add-reviewed")).toHaveCount(0);

    await approve(page, 1, 2);
    await approve(page, 2, 1);
    await approve(page, 3, 3);
    await expect(page.getByTestId("series-counts")).toHaveText(/To review\s*0\s*Reviewed\s*3/);
    await expect(page.getByTestId("workspace-add-reviewed")).toHaveText("Add 6 reviewed bottles");
    await page.screenshot({ path: shot(`workspace-reviewed-${project()}`), fullPage: true });
    // Approving is not adding: the cellar is still empty.
    expect(await bottleCount(householdId)).toBe(0);
    expect(adds).toBe(0);

    await page.getByTestId("workspace-add-reviewed").click();
    const confirm = page.getByTestId("workspace-confirm");
    await expect(page.getByRole("dialog", { name: "Add 6 bottles" })).toBeVisible();
    await expect(page.getByRole("dialog")).toContainText("3 wines you reviewed.");
    // Where they go is asked, never assumed: no yes before a choice.
    await expect(page.getByTestId("workspace-confirm-add")).toBeDisabled();
    await expect(confirm.getByRole("radio", { name: "Not placed yet" })).toBeVisible();
    await confirm.getByRole("radio", { name: /Wine fridge/ }).click();
    await expect(page.getByTestId("workspace-confirm-add")).toBeEnabled();
    await page.getByTestId("workspace-confirm-add").click();

    // All approved photos were added and nothing is left: what the batch came to.
    const summary = page.getByTestId("series-summary");
    await expect(summary).toBeVisible({ timeout: 20_000 });
    await expect(summary).toContainText("In your cellar");
    await expect(summary).toContainText("3 wines, 6 bottles, from one batch.");
    await expect(summary.getByTestId("done-skipped")).toContainText("0");
    await expect(summary.getByTestId("done-failed")).toContainText("0");
    await expect(summary.getByTestId("done-photos")).toContainText("0");
    await page.screenshot({ path: shot(`complete-${project()}`), fullPage: true });

    // The numbers on the screen are the database's.
    const rows = await cellar(householdId);
    expect(rows).toEqual([
      { producer: "Château Margaux", year: 2015, bottles: 2, place: "Wine fridge", photos: 1 },
      { producer: "Domaine Leflaive", year: 2019, bottles: 1, place: "Wine fridge", photos: 1 },
      { producer: "Domaine Tempier", year: 2020, bottles: 3, place: "Wine fridge", photos: 1 },
    ]);
    expect(await completionNumbers(page)).toEqual({
      wines: rows.length,
      bottles: rows.reduce((sum, r) => sum + r.bottles, 0),
    });
    // "Wine fridge: 6 bottles", and none without a place.
    await expect(summary.locator("dl").nth(1)).toContainText(/Wine fridge\s*6 bottles/);
    await expect(summary.locator("dl").nth(1)).not.toContainText("Not placed yet");
    // One reading per photo, one add per photo, whatever the number of bottles.
    expect(scans).toBe(3);
    expect(adds).toBe(3);
    expect(await modelCalls(sizes)).toBe(3);
    expect(await usageRows(householdId)).toBe(3);

    // A new batch starts empty, in Bulk, with the camera.
    await page.getByTestId("bulk-new-batch").click();
    await expect(page.getByTestId("capture")).toHaveAttribute("data-mode", "batch");
    await expect(page.getByTestId("capture-tray")).toHaveCount(0);
  });

  test("the server's session of the batch counts its photos and is closed when the batch is finished", async ({
    page,
    request,
  }) => {
    const { householdId } = await furnish(page, request, "s2session", ["margaux", "leflaive"]);
    const sizes = [await uniqueSize(), await uniqueSize()];
    await programModel(sizes[0]!, { content: LABELS.margaux() });
    await programModel(sizes[1]!, { content: LABELS.leflaive() });
    const completed: number[] = [];
    page.on("response", (r) => {
      if (/\/api\/v1\/scan-sessions\/[0-9a-f-]+\/complete$/.test(r.url()))
        completed.push(r.status());
    });
    await startBatch(page, sizes);
    await toWorkspace(page);
    await approve(page, 1);
    await approve(page, 2);
    await addReviewed(page, /Wine fridge/);
    await expect(page.getByTestId("series-summary")).toBeVisible({ timeout: 20_000 });
    expect(await bottleCount(householdId)).toBe(2);

    // One session, which counted both photos (the cap of 20 is the server's because of this) and was completed
    // with what the batch came to.
    await expect.poll(() => completed, { timeout: 10_000 }).toEqual([200]);
    const sessions = await sql<{
      status: string;
      photo_count: number;
      model_calls: number;
      summary: Record<string, number> | null;
    }>(
      "select status, photo_count, model_calls, summary from private.scan_sessions where household_id = $1",
      [householdId],
    );
    expect(sessions).toEqual([
      {
        status: "completed",
        photo_count: 2,
        model_calls: 2,
        summary: { winesAdded: 2, bottlesAdded: 2, skipped: 0, failed: 0, photosContributed: 0 },
      },
    ]);
  });

  test("confirm & next: the review goes from photo to photo without the list in between, and ends on what the batch came to", async ({
    page,
    request,
  }) => {
    test.slow();
    const { householdId } = await furnish(page, request, "s2next");
    const sizes = [await uniqueSize(), await uniqueSize(), await uniqueSize()];
    await programModel(sizes[0]!, { content: LABELS.margaux() });
    await programModel(sizes[1]!, { content: LABELS.leflaive() });
    await programModel(sizes[2]!, { content: LABELS.tempier() });
    await startBatch(page, sizes);
    await toWorkspace(page);

    await page.getByTestId("workspace-review-next").click();
    const position = page.getByTestId("batch-position");
    await expect(position).toContainText("Photo 1 · 3 left to review");
    await expect(page.getByRole("heading", { name: "We found it" })).toBeVisible();
    await expect(page.getByTestId("scan-candidate")).toContainText("Pavillon Rouge");
    // The way back is there, and takes nothing with it.
    await position.getByRole("button", { name: "Back to the batch" }).click();
    await expect(page.getByTestId("workspace")).toBeVisible();
    expect(await bottleCount(householdId)).toBe(0);
    await page.getByTestId("workspace-review-next").click();
    await expect(position).toContainText("Photo 1 · 3 left to review");

    // Two bottles of the first; "Confirm & next" adds them and the second photo opens by itself.
    await page.getByRole("button", { name: "One more" }).click();
    await page.getByRole("button", { name: "Confirm & next" }).click();
    await expect(position).toContainText("Photo 2 · 2 left to review");
    await expect(page.getByTestId("workspace")).toHaveCount(0);
    await expect(page.getByTestId("scan-candidate")).toContainText("Puligny-Montrachet");
    // The quantity is each photo's own: the second starts at one again.
    await expect(page.getByRole("button", { name: "Confirm & next" })).toBeVisible();
    expect(await bottleCount(householdId)).toBe(2);
    await page.getByRole("button", { name: "Confirm & next" }).click();

    // The last one says so on its button.
    await expect(position).toContainText("Photo 3 · 1 left to review");
    await expect(page.getByTestId("workspace")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Confirm & next" })).toHaveCount(0);
    await page.getByRole("button", { name: "Confirm & finish" }).click();

    const summary = page.getByTestId("series-summary");
    await expect(summary).toBeVisible({ timeout: 20_000 });
    await expect(summary).toContainText("3 wines, 4 bottles, from one batch.");
    const rows = await cellar(householdId);
    expect(rows.map((r) => [r.producer, r.year, r.bottles])).toEqual([
      ["Château Margaux", 2015, 2],
      ["Domaine Leflaive", 2019, 1],
      ["Domaine Tempier", 2020, 1],
    ]);
    expect(await completionNumbers(page)).toEqual({ wines: 3, bottles: 4 });
    // Where the review put them is where the last screen says they went.
    for (const place of new Set(rows.map((r) => r.place ?? "Not placed yet")))
      await expect(summary.locator("dl").nth(1)).toContainText(place);
    expect(await modelCalls(sizes)).toBe(3);
  });

  test("nothing unreviewed is ever added: a photo that needs a decision has no approval to give, and 'Add reviewed' adds the approved ones only", async ({
    page,
    request,
  }) => {
    test.slow();
    const { householdId, call } = await furnish(page, request, "s2strict");
    for (const type of ["red", "white"])
      await call(
        "post",
        "/wines",
        { producer: "Clos Tweeling", name: "Les Jumeaux", type, countryCode: "FR" },
        201,
      );
    const sizes = await severalSizes(7, uniqueSize);
    // 1: sure. 2: no year on the label. 3: hard to read. 4: two wines it could be. 5: a wine not in the cellar.
    // 6: not read at all. 7: a producer they have wines of, and no name read: not simply a new wine.
    await programModel(sizes[0]!, { content: LABELS.margaux() });
    await programModel(sizes[1]!, { content: LABELS.leflaive({ vintage: null }) });
    await programModel(sizes[2]!, {
      content: LABELS.tempier({
        confidence: { producer: "low", wine_name: "high", vintage: "high" },
      }),
    });
    await programModel(sizes[3]!, {
      content: wineLabel({
        producer: "Clos Tweeling",
        wine_name: "Les Jumeaux",
        appellation: null,
        region: null,
        wine_type: null,
        text_seen: "CLOS TWEELING LES JUMEAUX",
      }),
    });
    await programModel(sizes[6]!, {
      content: wineLabel({
        producer: "Clos Tweeling",
        wine_name: null,
        appellation: null,
        region: null,
        text_seen: "CLOS TWEELING",
      }),
    });
    await programModel(sizes[4]!, {
      content: wineLabel({
        producer: "Bodega Nueva",
        wine_name: "Reserva",
        vintage: 2018,
        country_code: "ES",
        region: "Rioja",
        appellation: null,
        text_seen: "BODEGA NUEVA RESERVA 2018",
      }),
    });
    await programModel(sizes[5]!, { status: 500 });
    const adds: string[] = [];
    page.on("request", (r) => {
      if (r.method() === "POST" && r.url().endsWith("/api/v1/bottles"))
        adds.push(r.postData() ?? "");
    });
    const wineCount = async () =>
      (
        await sql<{ n: number }>(
          "select count(*)::int as n from public.wines where owner_household_id = $1",
          [householdId],
        )
      )[0]!.n;
    const winesBefore = await wineCount();

    await startBatch(page, sizes);
    await toWorkspace(page);
    await page.screenshot({ path: shot(`workspace-mixed-${project()}`), fullPage: true });

    // The sure one can be approved here...
    await expect(approveSwitch(page, 1)).toBeVisible();
    // ...the others cannot: no switch, no number of bottles, only the way to the review.
    const expected: Record<number, RegExp> = {
      2: /No vintage read/,
      3: /Check the details/,
      4: /Pick which one/,
      5: /New wine/,
      6: /Fill it in yourself/,
      7: /Check the details/,
    };
    for (const n of [2, 3, 4, 5, 6, 7]) {
      const row = workspaceRow(page, n);
      await expect(row).toHaveAttribute("data-status", "ready");
      await expect(row).toHaveAttribute("data-group", "review");
      await expect(row.getByTestId("state")).toHaveText(expected[n]!);
      await expect(row.getByRole("switch")).toHaveCount(0);
      await expect(row.getByTestId("row-approve")).toHaveCount(0);
      await expect(row.getByRole("group", { name: `Bottles for photo ${n}` })).toHaveCount(0);
      await expect(row.getByRole("button", { name: "Check", exact: true })).toBeVisible();
    }
    await expect(page.getByTestId("workspace-add-reviewed")).toHaveCount(0);

    await approve(page, 1);
    await expect(page.getByTestId("workspace-add-reviewed")).toHaveText("Add 1 reviewed bottle");
    await addReviewed(page, "Not placed yet");
    await expect(workspaceRow(page, 1)).toHaveAttribute("data-status", "done");
    await expect(workspaceRow(page, 1).getByTestId("state")).toHaveText(
      "2015 · 1 bottle · Not placed yet",
    );
    await expect(page.getByText("Added 1 bottle.", { exact: true })).toBeVisible();

    // One add was sent, for the approved photo; the six others are where they were, and the batch is not finished.
    expect(adds).toHaveLength(1);
    expect(await cellar(householdId)).toEqual([
      { producer: "Château Margaux", year: 2015, bottles: 1, place: null, photos: 1 },
    ]);
    for (const n of [2, 3, 4, 5, 6, 7]) {
      await expect(workspaceRow(page, n)).toHaveAttribute("data-status", "ready");
      await expect(workspaceRow(page, n)).toHaveAttribute("data-group", "review");
    }
    await expect(page.getByTestId("series-counts")).toHaveText(
      /To review\s*6\s*Reviewed\s*0\s*Added\s*1\s*Left out\s*0/,
    );
    await expect(page.getByTestId("workspace-add-reviewed")).toHaveCount(0);
    await expect(page.getByTestId("workspace-summary")).toHaveCount(0);
    await expect(page.getByTestId("series-summary")).toHaveCount(0);
    // No wine was made for the unknown label on the way.
    expect(await wineCount()).toBe(winesBefore);
  });

  test("the same wine twice: merging is asked first, the bottles add up, it can be undone, and a merged photo adds nothing of its own", async ({
    page,
    request,
  }) => {
    test.slow();
    const { householdId } = await furnish(page, request, "s2merge", ["margaux", "leflaive"]);
    const sizes = [await uniqueSize(), await uniqueSize(), await uniqueSize()];
    await programModel(sizes[0]!, { content: LABELS.margaux() });
    await programModel(sizes[1]!, { content: LABELS.margaux() });
    await programModel(sizes[2]!, { content: LABELS.leflaive() });
    const adds: { quantity: number }[] = [];
    page.on("request", (r) => {
      if (r.method() === "POST" && r.url().endsWith("/api/v1/bottles"))
        adds.push(r.postDataJSON() as { quantity: number });
    });
    await startBatch(page, sizes);
    await toWorkspace(page);

    // Noticed, not done: photo 2 is offered as more bottles of photo 1, and stays a photo of its own until asked.
    const offer = workspaceRow(page, 2).getByTestId("row-merge");
    await expect(offer).toHaveText("Same wine as photo 1. Merge?");
    await expect(workspaceRow(page, 1).getByTestId("row-merge")).toHaveCount(0);
    await expect(workspaceRow(page, 3).getByTestId("row-merge")).toHaveCount(0);
    await expect(workspaceRow(page, 2)).toHaveAttribute("data-status", "ready");
    await workspaceRow(page, 1)
      .getByRole("group", { name: "Bottles for photo 1" })
      .getByRole("button", { name: "One more" })
      .click();
    await expect(quantityOf(page, 1)).toHaveText("2");

    // Asked, and "no" changes nothing.
    await offer.click();
    const sheet = page.getByTestId("workspace-merge");
    await expect(page.getByRole("dialog", { name: "The same wine?" })).toBeVisible();
    await expect(sheet).toContainText(
      "Photo 2 reads as the same wine as photo 1: Château Margaux Pavillon Rouge.",
    );
    await expect(sheet).toContainText("Photo 1 then stands for 3 bottles. Nothing is added yet.");
    await sheet.getByRole("button", { name: "No, keep them apart" }).click();
    await expect(sheet).toHaveCount(0);
    await expect(workspaceRow(page, 2)).toHaveAttribute("data-status", "ready");
    await expect(quantityOf(page, 1)).toHaveText("2");
    await expect(quantityOf(page, 2)).toHaveText("1");

    // "Yes": the quantity adds up on photo 1, photo 2 is counted there.
    await offer.click();
    await sheet.getByRole("button", { name: "Yes, 3 bottles of this wine" }).click();
    await expect(workspaceRow(page, 2)).toHaveAttribute("data-status", "merged");
    await expect(workspaceRow(page, 2)).toHaveAttribute("data-group", "out");
    await expect(workspaceRow(page, 2).getByTestId("state")).toHaveText("Counted with photo 1");
    await expect(quantityOf(page, 1)).toHaveText("3");
    // (no toast for it: the row itself, under "left out", is what says so)
    await expect(page.getByText("Counted as one wine.")).toHaveCount(0);
    await page.screenshot({ path: shot(`merged-${project()}`), fullPage: true });

    // Undone: both are as they were.
    await workspaceRow(page, 2).getByRole("button", { name: "More for photo 2" }).click();
    const menu = page.getByTestId("workspace-menu");
    await menu.getByRole("button", { name: "Count it on its own again" }).click();
    await expect(workspaceRow(page, 2)).toHaveAttribute("data-status", "ready");
    await expect(workspaceRow(page, 2)).toHaveAttribute("data-group", "review");
    await expect(quantityOf(page, 1)).toHaveText("2");
    await expect(quantityOf(page, 2)).toHaveText("1");
    expect(await bottleCount(householdId)).toBe(0);

    // Merged for good, approved, added: three bottles of one wine, from one add.
    await workspaceRow(page, 2).getByTestId("row-merge").click();
    await sheet.getByRole("button", { name: "Yes, 3 bottles of this wine" }).click();
    await expect(quantityOf(page, 1)).toHaveText("3");
    await approve(page, 1, 3);
    await expect(page.getByTestId("workspace-add-reviewed")).toHaveText("Add 3 reviewed bottles");
    await addReviewed(page, /Wine fridge/);
    await expect(workspaceRow(page, 1)).toHaveAttribute("data-status", "done");
    await expect(workspaceRow(page, 1).getByTestId("state")).toHaveText(
      "2015 · 3 bottles · Wine fridge",
    );
    expect(adds.map((a) => a.quantity)).toEqual([3]);
    // The merged photo added no bottles of its own, and no bottle wears its picture.
    expect(await cellar(householdId)).toEqual([
      { producer: "Château Margaux", year: 2015, bottles: 3, place: "Wine fridge", photos: 1 },
    ]);
    await expect(workspaceRow(page, 2)).toHaveAttribute("data-status", "merged");

    // The third is left out; the batch says what it came to.
    await workspaceRow(page, 3).getByRole("button", { name: "More for photo 3" }).click();
    await menu.getByRole("button", { name: "Skip this photo" }).click();
    await expect(workspaceRow(page, 3)).toHaveAttribute("data-status", "skipped");
    await page.getByTestId("workspace-summary").click();
    const summary = page.getByTestId("series-summary");
    await expect(summary).toContainText("1 wine, 3 bottles, from one batch.");
    expect(await completionNumbers(page)).toEqual({ wines: 1, bottles: 3 });
    expect(adds).toHaveLength(1);
    expect(await bottleCount(householdId)).toBe(3);
  });

  test("a photo in the tray can be looked at, taken out or taken again", async ({
    page,
    request,
  }) => {
    await furnish(page, request, "s2tray", ["margaux", "leflaive"]);
    const sizes = [await uniqueSize(), await uniqueSize()];
    await programModel(sizes[0]!, { content: LABELS.margaux() });
    await programModel(sizes[1]!, { content: LABELS.leflaive() });
    await startBatch(page, sizes);
    const tray = page.getByTestId("capture-tray");

    await tray.getByRole("button", { name: "Photo 2: ready" }).click();
    const sheet = page.getByTestId("tray-photo");
    await expect(page.getByRole("dialog", { name: "Photo 2" })).toBeVisible();
    await expect(page.getByRole("dialog")).toContainText("Domaine Leflaive Puligny-Montrachet");
    await expect(sheet.getByRole("img", { name: "Your photo of the label" })).toBeVisible();
    await sheet.getByRole("button", { name: "Remove photo" }).click();
    await expect(sheet).toHaveCount(0);
    await expect(tray.locator("li")).toHaveCount(1);
    await expect(page.getByTestId("capture-count")).toContainText("1/20");

    await tray.getByRole("button", { name: "Photo 1: ready" }).click();
    await sheet.getByRole("button", { name: "Take it again" }).click();
    await expect(page.getByText("Photo removed. Take it again when you are ready.")).toBeVisible();
    // The last photo gone: the tray and "Review" go with it, the camera stays.
    await expect(page.getByTestId("capture-tray")).toHaveCount(0);
    await expect(page.getByTestId("capture-review")).toHaveCount(0);
    await expect(page.getByTestId("shutter")).toBeEnabled();
    await expect(page.getByTestId("capture")).toHaveAttribute("data-mode", "batch");
  });
});

test.describe("Bulk Scan: a batch survives the app", () => {
  test("a reload in the middle: the same photos, approvals and quantities come back, and restoring reads nothing again", async ({
    page,
    request,
  }) => {
    test.slow();
    const { householdId } = await furnish(page, request, "s2resume");
    const sizes = [await uniqueSize(), await uniqueSize(), await uniqueSize()];
    await programModel(sizes[0]!, { content: LABELS.margaux() });
    await programModel(sizes[1]!, { content: LABELS.leflaive() });
    await programModel(sizes[2]!, { content: LABELS.tempier() });
    await startBatch(page, sizes);
    await toWorkspace(page);
    await approve(page, 1, 2);
    await approve(page, 2, 1);
    // photo 3: three bottles said, not approved
    const third = workspaceRow(page, 3).getByRole("group", { name: "Bottles for photo 3" });
    await third.getByRole("button", { name: "One more" }).click();
    await third.getByRole("button", { name: "One more" }).click();
    await expect(quantityOf(page, 3)).toHaveText("3");
    // The device has it (the batch is written a moment after each change).
    await expect
      .poll(async () => (await storedBatch(page))?.items)
      .toEqual([
        { n: 1, status: "ready", reviewed: true, quantity: 2 },
        { n: 2, status: "ready", reviewed: true, quantity: 1 },
        { n: 3, status: "ready", reviewed: false, quantity: 3 },
      ]);

    const before = { calls: await modelCalls(sizes), usage: await usageRows(householdId) };
    expect(before).toEqual({ calls: 3, usage: 3 });
    let readings = 0;
    page.on("request", (r) => {
      if (r.method() === "POST" && r.url().endsWith("/api/v1/scans")) readings += 1;
    });

    const expectAsLeft = async () => {
      await expect(page.getByTestId("series").locator("li")).toHaveCount(3);
      await expect(approveSwitch(page, 1)).toHaveAttribute("aria-checked", "true");
      await expect(quantityOf(page, 1)).toHaveText("2");
      await expect(approveSwitch(page, 2)).toHaveAttribute("aria-checked", "true");
      await expect(quantityOf(page, 2)).toHaveText("1");
      await expect(approveSwitch(page, 3)).toHaveAttribute("aria-checked", "false");
      await expect(quantityOf(page, 3)).toHaveText("3");
      await expect(workspaceRow(page, 1)).toContainText("Château Margaux Pavillon Rouge");
      await expect(workspaceRow(page, 2)).toContainText("Domaine Leflaive Puligny-Montrachet");
      await expect(workspaceRow(page, 3)).toContainText("Domaine Tempier Bandol");
      await expect(page.getByTestId("workspace-add-reviewed")).toHaveText("Add 3 reviewed bottles");
    };

    // A reload: the scanner opens in Single, as always, and says a batch is waiting.
    await page.reload();
    await expect(page.getByRole("radio", { name: "Single" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    const resume = page.getByTestId("batch-resume");
    await expect(resume).toContainText("An unfinished batch of 3 photos is waiting.");
    await page.screenshot({ path: shot(`resume-${project()}`) });
    await resume.getByRole("button", { name: "Continue" }).click();
    await expect(page.getByTestId("workspace")).toBeVisible();
    await expect(page.getByTestId("batch-restored")).toContainText(
      "Your batch is back: 3 photos. Nothing was added twice.",
    );
    await expectAsLeft();
    await page.getByTestId("batch-restored").getByRole("button", { name: "OK" }).click();
    await expect(page.getByTestId("batch-restored")).toHaveCount(0);

    // Away to the cellar and back, inside the app: still there.
    await page.locator('a[href="/cellar"]:visible').first().click();
    await page.waitForURL("**/cellar");
    await page.locator('a[href="/scan"]:visible').first().click();
    await page.waitForURL("**/scan");
    await expect(page.getByTestId("batch-resume")).toContainText(
      "An unfinished batch of 3 photos is waiting.",
    );
    await page.getByTestId("batch-resume").getByRole("button", { name: "Continue" }).click();
    await expectAsLeft();

    // Nothing was read because of any of this: no request, no model call, no usage.
    await page.waitForTimeout(1000);
    expect(readings).toBe(0);
    expect({ calls: await modelCalls(sizes), usage: await usageRows(householdId) }).toEqual(before);

    // And it goes on from where it was: the approved ones are added, once.
    await addReviewed(page, /Wine fridge/);
    await expect(workspaceRow(page, 1)).toHaveAttribute("data-status", "done");
    await expect(workspaceRow(page, 2)).toHaveAttribute("data-status", "done");
    await expect(workspaceRow(page, 3)).toHaveAttribute("data-status", "ready");
    const added = [
      { producer: "Château Margaux", year: 2015, bottles: 2, place: "Wine fridge", photos: 1 },
      { producer: "Domaine Leflaive", year: 2019, bottles: 1, place: "Wine fridge", photos: 1 },
    ];
    expect(await cellar(householdId)).toEqual(added);
    await expect
      .poll(async () => (await storedBatch(page))?.items.map((i) => i.status))
      .toEqual(["done", "done", "ready"]);

    // One more reload, after adding: what was added is still shown as added, and is not added again.
    await page.reload();
    await page.getByTestId("batch-resume").getByRole("button", { name: "Continue" }).click();
    await expect(workspaceRow(page, 1)).toHaveAttribute("data-status", "done");
    await expect(workspaceRow(page, 2)).toHaveAttribute("data-status", "done");
    await expect(page.getByTestId("workspace-add-reviewed")).toHaveCount(0);
    await expect(page.getByTestId("series-counts")).toHaveText(
      /To review\s*1\s*Reviewed\s*0\s*Added\s*2/,
    );
    expect(await cellar(householdId)).toEqual(added);
    expect(readings).toBe(0);
    expect(await modelCalls(sizes)).toBe(3);
  });

  test.describe(() => {
    // The photo is looked for on the device: WebKit's usual (private) context keeps none (device-files.ts).
    test.use({ deviceFiles: true });
    test("a photo that was still being read when the app went away comes back paused: it is read only when asked", async ({
      page,
      request,
    }) => {
      test.slow();
      await furnish(page, request, "s2paused", ["margaux", "leflaive"]);
      const sizes = [await uniqueSize(), await uniqueSize()];
      await programModel(sizes[0]!, { content: LABELS.margaux() });
      await programModel(sizes[1]!, { content: LABELS.leflaive() });
      // The second photo's request is held back before it reaches the server: the model never hears of it.
      let hold = false;
      let release = () => {};
      const gate = new Promise<void>((resolve) => (release = resolve));
      let readings = 0;
      await page.route("**/api/v1/scans", async (route) => {
        readings += 1;
        if (hold) {
          await gate;
          // the page that asked is gone by now
          return route.abort().catch(() => undefined);
        }
        return route.continue();
      });
      await startBatch(page, [sizes[0]!]);
      hold = true;
      await choosePhotos(page, [sizes[1]!]);
      const tray = page.getByTestId("capture-tray");
      await expect(tray.locator('li[data-status="reading"]')).toHaveCount(1);
      // The photo itself is kept on the device while it has no answer.
      await expect
        .poll(async () => {
          const stored = await storedBatch(page);
          return { items: stored?.items.length, photos: stored?.photos };
        })
        .toEqual({ items: 2, photos: 1 });
      // (the request leaves once the photo is prepared on the device, which takes a moment)
      await expect.poll(() => readings).toBe(2);

      await page.reload();
      hold = false;
      release();
      await page.getByTestId("batch-resume").getByRole("button", { name: "Continue" }).click();
      const row = workspaceRow(page, 2);
      await expect(row).toHaveAttribute("data-status", "paused");
      await expect(row).toHaveAttribute("data-group", "reading");
      await expect(row).toContainText("Not read yet");
      await expect(workspaceRow(page, 1)).toHaveAttribute("data-status", "ready");
      const paused = page.getByRole("status").filter({ hasText: "Reading stopped" });
      await expect(paused).toContainText("1 photo was not sent");
      // Left alone, nothing is sent.
      await page.waitForTimeout(1500);
      expect(readings).toBe(2);
      expect(await modelCalls([sizes[1]!])).toBe(0);

      await paused.getByRole("button", { name: "Read it now" }).click();
      await expect(row).toHaveAttribute("data-status", "ready", { timeout: 20_000 });
      await expect(row).toContainText("Domaine Leflaive Puligny-Montrachet");
      expect(readings).toBe(3);
      expect(await modelCalls([sizes[1]!])).toBe(1);
      expect(await modelCalls([sizes[0]!])).toBe(1);
    });
  });

  test("discarding a batch is asked first; what was added stays, the rest is let go for good", async ({
    page,
    request,
  }) => {
    const { householdId } = await furnish(page, request, "s2discard", ["margaux", "leflaive"]);
    const sizes = [await uniqueSize(), await uniqueSize()];
    await programModel(sizes[0]!, { content: LABELS.margaux() });
    await programModel(sizes[1]!, { content: LABELS.leflaive() });
    await startBatch(page, sizes);
    await toWorkspace(page);
    await approve(page, 1);
    await addReviewed(page, /Wine fridge/);
    await expect(workspaceRow(page, 1)).toHaveAttribute("data-status", "done");

    await page.getByRole("button", { name: "Discard this batch" }).click();
    const sheet = page.getByTestId("batch-discard");
    await expect(page.getByRole("dialog", { name: "Discard this batch?" })).toBeVisible();
    await expect(page.getByRole("dialog")).toContainText(
      "The 1 wine already added stays in your cellar.",
    );
    await sheet.getByRole("button", { name: "Keep it" }).click();
    await expect(sheet).toBeHidden();
    await expect(page.getByTestId("series").locator("li")).toHaveCount(2);

    await page.getByRole("button", { name: "Discard this batch" }).click();
    await sheet.getByRole("button", { name: "Discard the batch" }).click();
    await expect(page.getByTestId("capture")).toHaveAttribute("data-mode", "batch");
    await expect(page.getByTestId("capture-tray")).toHaveCount(0);
    await expect.poll(async () => (await storedBatch(page))?.items ?? []).toEqual([]);
    // Gone from the device too: a reload finds no batch to pick up.
    await page.reload();
    await expect(page.getByTestId("shutter")).toBeVisible();
    await page.waitForLoadState("networkidle");
    await expect(page.getByTestId("batch-resume")).toHaveCount(0);
    expect(await cellar(householdId)).toEqual([
      { producer: "Château Margaux", year: 2015, bottles: 1, place: "Wine fridge", photos: 1 },
    ]);
  });
});

test.describe("Bulk Scan: a batch is the person's own", () => {
  // The photo is looked for on the device: WebKit's usual (private) context keeps none (device-files.ts).
  test.use({ deviceFiles: true });

  test("signing out lets go of the batch kept on this device: nothing of it is left for whoever uses the phone next", async ({
    page,
    request,
  }) => {
    await furnish(page, request, "s2signout", ["margaux"]);
    const sizes = [await uniqueSize(), await uniqueSize()];
    await programModel(sizes[0]!, { content: LABELS.margaux() });
    // The second photo fails to be read: its file stays on the device, to be tried again.
    let readings = 0;
    await page.route("**/api/v1/scans", (route) => {
      readings += 1;
      return readings === 2 ? route.abort("connectionreset") : route.continue();
    });
    await startBatch(page, [sizes[0]!]);
    await choosePhotos(page, [sizes[1]!]);
    await expect(page.getByTestId("capture-tray").locator('li[data-status="failed"]')).toHaveCount(
      1,
    );
    await expect
      .poll(async () => {
        const stored = await storedBatch(page);
        return { items: stored?.items.length, photos: stored?.photos };
      })
      .toEqual({ items: 2, photos: 1 });

    await page.goto("/profile");
    await page.getByRole("button", { name: "Sign out" }).click();
    // (not waitForURL: signing out replaces a navigation under way, which that call reports as aborted)
    await expect(page).toHaveURL(/\/sign-in/, { timeout: 15_000 });
    // Same origin, so the same device storage: no batch, no photo.
    await expect
      .poll(async () => {
        const stored = await storedBatch(page);
        return stored === null ? "no store" : { items: stored.items.length, photos: stored.photos };
      })
      .toEqual({ items: 0, photos: 0 });
  });
});

test.describe("Bulk Scan: when something goes wrong", () => {
  test("an add whose answer is lost is sent again with the same key, and the bottles are in the cellar once", async ({
    page,
    request,
  }) => {
    const { householdId } = await furnish(page, request, "s2once", ["margaux"]);
    const size = await uniqueSize();
    await programModel(size, { content: LABELS.margaux() });
    const bodies: { idempotencyKey?: string; quantity: number }[] = [];
    const answers: { status: number; body: { bottleIds: string[]; replayed?: boolean } }[] = [];
    await page.route("**/api/v1/bottles", async (route) => {
      if (route.request().method() !== "POST") return route.continue();
      bodies.push(route.request().postDataJSON());
      const response = await route.fetch();
      answers.push({ status: response.status(), body: await response.json() });
      // The server did its work; the first answer never arrives.
      if (bodies.length === 1) return route.abort("connectionreset");
      return route.fulfill({ response });
    });
    await startBatch(page, [size]);
    await toWorkspace(page);
    await approve(page, 1, 2);
    await addReviewed(page, /Wine fridge/);

    // The person sees a failure; the photo keeps its approval and its number.
    const row = workspaceRow(page, 1);
    await expect(row.getByTestId("row-add-error")).toContainText("Not added: No connection");
    await expect(row).toHaveAttribute("data-status", "ready");
    await expect(approveSwitch(page, 1)).toHaveAttribute("aria-checked", "true");
    await expect(quantityOf(page, 1)).toHaveText("2");
    // ...while the bottles are in fact there.
    expect(await bottleCount(householdId)).toBe(2);

    // Tried again: the same add, recognised, answered with the first result. Two bottles, not four.
    await page.getByTestId("workspace-add-reviewed").click();
    // the place chosen before is still chosen
    await expect(
      page.getByTestId("workspace-confirm").getByRole("radio", { name: /Wine fridge/ }),
    ).toHaveAttribute("aria-checked", "true");
    await page.getByTestId("workspace-confirm-add").click();
    const summary = page.getByTestId("series-summary");
    await expect(summary).toBeVisible({ timeout: 20_000 });
    await expect(summary).toContainText("1 wine, 2 bottles, from one batch.");
    expect(bodies).toHaveLength(2);
    expect(bodies[0]!.idempotencyKey).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
    );
    expect(bodies[1]).toEqual(bodies[0]);
    expect(answers.map((a) => a.status)).toEqual([201, 201]);
    expect(answers[1]!.body.replayed).toBe(true);
    expect(answers[1]!.body.bottleIds).toEqual(answers[0]!.body.bottleIds);
    expect(await cellar(householdId)).toEqual([
      { producer: "Château Margaux", year: 2015, bottles: 2, place: "Wine fridge", photos: 1 },
    ]);

    // The very same request a third time, straight from the page: still the same two bottles.
    const third = await page.evaluate(async (body) => {
      const res = await fetch("/api/v1/bottles", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      return { status: res.status, body: (await res.json()) as { bottleIds: string[] } };
    }, bodies[0]!);
    expect(third.status).toBe(201);
    expect(third.body.bottleIds).toEqual(answers[0]!.body.bottleIds);
    expect(await bottleCount(householdId)).toBe(2);

    // The same key with something changed (five bottles now): not a new add either. The first result comes back,
    // marked as such, and nothing is inserted.
    const changed = await page.evaluate(
      async (body) => {
        const res = await fetch("/api/v1/bottles", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        });
        return {
          status: res.status,
          body: (await res.json()) as {
            bottleIds: string[];
            replayed?: boolean;
            replayedDifferent?: boolean;
          },
        };
      },
      { ...bodies[0]!, quantity: 5 },
    );
    expect(changed.status).toBe(201);
    expect(changed.body.replayed).toBe(true);
    expect(changed.body.replayedDifferent).toBe(true);
    expect(changed.body.bottleIds).toEqual(answers[0]!.body.bottleIds);
    expect(await bottleCount(householdId)).toBe(2);
  });

  test("while the reviewed photos are being added nothing about any photo can be changed", async ({
    page,
    request,
  }) => {
    test.slow();
    const { householdId } = await furnish(page, request, "s2locked");
    const sizes = [await uniqueSize(), await uniqueSize(), await uniqueSize(), await uniqueSize()];
    await programModel(sizes[0]!, { content: LABELS.margaux() });
    await programModel(sizes[1]!, { content: LABELS.leflaive() });
    await programModel(sizes[2]!, { content: LABELS.tempier() });
    await programModel(sizes[3]!, { content: LABELS.tempier({ vintage: null }) });
    // The first add is held until the test has looked at the list.
    let release = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    let adds = 0;
    await page.route("**/api/v1/bottles", async (route) => {
      if (route.request().method() !== "POST") return route.continue();
      adds += 1;
      if (adds === 1) await gate;
      return route.continue();
    });
    await startBatch(page, sizes);
    await toWorkspace(page);
    await approve(page, 1, 1);
    await approve(page, 2, 2);
    await addReviewed(page, /Wine fridge/);

    // Photo 1 is on its way: its row says so, and every other row's controls are off.
    await expect(workspaceRow(page, 1).getByRole("status", { name: "Adding" })).toBeVisible();
    await expect(approveSwitch(page, 2)).toBeDisabled();
    await expect(approveSwitch(page, 3)).toBeDisabled();
    for (const n of [2, 3]) {
      const stepper = workspaceRow(page, n).getByRole("group", { name: `Bottles for photo ${n}` });
      await expect(stepper.getByRole("button", { name: "One more" })).toBeDisabled();
      await expect(workspaceRow(page, n).getByTestId("row-open")).toBeDisabled();
      await expect(
        workspaceRow(page, n).getByRole("button", { name: `More for photo ${n}` }),
      ).toHaveCount(0);
    }
    await expect(
      workspaceRow(page, 4).getByRole("button", { name: "Check", exact: true }),
    ).toBeDisabled();
    await expect(page.getByTestId("workspace-review-next")).toBeDisabled();
    await expect(page.getByRole("button", { name: "Discard this batch" })).toBeDisabled();
    // A tap on a switch that is off changes nothing: photo 3 stays unapproved, photo 2 keeps its two bottles.
    await approveSwitch(page, 3).click({ force: true });
    await expect(approveSwitch(page, 3)).toHaveAttribute("aria-checked", "false");
    await expect(quantityOf(page, 2)).toHaveText("2");
    expect(adds).toBe(1);

    release();
    await expect(workspaceRow(page, 1)).toHaveAttribute("data-status", "done");
    await expect(workspaceRow(page, 2)).toHaveAttribute("data-status", "done");
    // Open again afterwards, and only what was approved went in.
    await expect(approveSwitch(page, 3)).toBeEnabled();
    await expect(workspaceRow(page, 3)).toHaveAttribute("data-status", "ready");
    await expect(workspaceRow(page, 4)).toHaveAttribute("data-status", "ready");
    expect(adds).toBe(2);
    expect(await cellar(householdId)).toEqual([
      { producer: "Château Margaux", year: 2015, bottles: 1, place: "Wine fridge", photos: 1 },
      { producer: "Domaine Leflaive", year: 2019, bottles: 2, place: "Wine fridge", photos: 1 },
    ]);
  });

  test("one add of three fails: that photo keeps its approval and says why, the others are added, and trying again adds it once", async ({
    page,
    request,
  }) => {
    test.slow();
    const { householdId } = await furnish(page, request, "s2partial");
    const sizes = [await uniqueSize(), await uniqueSize(), await uniqueSize()];
    await programModel(sizes[0]!, { content: LABELS.margaux() });
    await programModel(sizes[1]!, { content: LABELS.leflaive() });
    await programModel(sizes[2]!, { content: LABELS.tempier() });
    let adds = 0;
    await page.route("**/api/v1/bottles", (route) => {
      if (route.request().method() !== "POST") return route.continue();
      adds += 1;
      // the second add never reaches the server
      return adds === 2 ? route.abort("connectionreset") : route.continue();
    });
    await startBatch(page, sizes);
    await toWorkspace(page);
    await approve(page, 1, 1);
    await approve(page, 2, 2);
    await approve(page, 3, 1);
    await addReviewed(page, /Wine fridge/);

    await expect(workspaceRow(page, 1)).toHaveAttribute("data-status", "done");
    await expect(workspaceRow(page, 3)).toHaveAttribute("data-status", "done");
    const failed = workspaceRow(page, 2);
    await expect(failed).toHaveAttribute("data-status", "ready");
    await expect(failed).toHaveAttribute("data-group", "reviewed");
    await expect(failed.getByTestId("row-add-error")).toContainText("Not added: No connection");
    await expect(failed.getByRole("alert")).toBeVisible();
    await expect(approveSwitch(page, 2)).toHaveAttribute("aria-checked", "true");
    await expect(quantityOf(page, 2)).toHaveText("2");
    await expect(
      page.getByText("Added 2 bottles. 1 photo could not be added: see the list."),
    ).toBeVisible();
    await page.screenshot({ path: shot(`partial-${project()}`), fullPage: true });
    // Not finished, and what went in is exactly the two that succeeded.
    await expect(page.getByTestId("series-summary")).toHaveCount(0);
    await expect(page.getByTestId("series-counts")).toHaveText(
      /To review\s*0\s*Reviewed\s*1\s*Added\s*2/,
    );
    expect(await cellar(householdId)).toEqual([
      { producer: "Château Margaux", year: 2015, bottles: 1, place: "Wine fridge", photos: 1 },
      { producer: "Domaine Tempier", year: 2020, bottles: 1, place: "Wine fridge", photos: 1 },
    ]);

    // Tried again: only the one that failed is sent, and it goes in once.
    await expect(page.getByTestId("workspace-add-reviewed")).toHaveText("Add 2 reviewed bottles");
    await page.getByTestId("workspace-add-reviewed").click();
    await page.getByTestId("workspace-confirm-add").click();
    const summary = page.getByTestId("series-summary");
    await expect(summary).toBeVisible({ timeout: 20_000 });
    await expect(summary).toContainText("3 wines, 4 bottles, from one batch.");
    expect(adds).toBe(4);
    expect(await cellar(householdId)).toEqual([
      { producer: "Château Margaux", year: 2015, bottles: 1, place: "Wine fridge", photos: 1 },
      { producer: "Domaine Leflaive", year: 2019, bottles: 2, place: "Wine fridge", photos: 1 },
      { producer: "Domaine Tempier", year: 2020, bottles: 1, place: "Wine fridge", photos: 1 },
    ]);
    expect(await completionNumbers(page)).toEqual({ wines: 3, bottles: 4 });
  });

  test("offline: it says so, photos taken meanwhile are kept, and each is read only when asked once the connection is back", async ({
    page,
    context,
    request,
  }) => {
    test.slow();
    await furnish(page, request, "s2offline", ["margaux", "leflaive"]);
    const sizes = [await uniqueSize(), await uniqueSize()];
    await programModel(sizes[0]!, { content: LABELS.margaux() });
    await programModel(sizes[1]!, { content: LABELS.leflaive() });
    await startBatch(page, [sizes[0]!]);
    await expect(page.getByTestId("scan-offline")).toHaveCount(0);

    await context.setOffline(true);
    const notice = page.getByTestId("scan-offline");
    await expect(notice).toContainText("You are offline. Your photos stay on this phone");
    // Taking photos goes on.
    await choosePhotos(page, [sizes[1]!]);
    const tray = page.getByTestId("capture-tray");
    await expect(page.getByTestId("capture-count")).toContainText("2/20");
    await expect(tray.locator('li[data-status="failed"]')).toHaveCount(1, { timeout: 20_000 });
    await expect(tray.getByRole("button", { name: "Photo 2: not read" })).toBeVisible();
    await page.screenshot({ path: shot(`offline-${project()}`) });
    await toWorkspace(page);
    await expect(notice).toBeVisible();
    const row = workspaceRow(page, 2);
    await expect(row).toHaveAttribute("data-status", "failed");
    await expect(row.getByTestId("state")).toContainText("No connection");
    // What was read before is still there.
    await expect(workspaceRow(page, 1)).toHaveAttribute("data-status", "ready");
    await expect(workspaceRow(page, 1)).toContainText("Château Margaux Pavillon Rouge");
    expect(await modelCalls([sizes[1]!])).toBe(0);

    // Back online: said (the notice goes), and nothing is sent by itself.
    await context.setOffline(false);
    await expect(notice).toHaveCount(0);
    await page.waitForTimeout(1500);
    await expect(row).toHaveAttribute("data-status", "failed");
    expect(await modelCalls([sizes[1]!])).toBe(0);

    await row.getByRole("button", { name: "Try again", exact: true }).click();
    await expect(row).toHaveAttribute("data-status", "ready", { timeout: 20_000 });
    await expect(row).toContainText("Domaine Leflaive Puligny-Montrachet");
    expect(await modelCalls([sizes[1]!])).toBe(1);
    expect(await modelCalls([sizes[0]!])).toBe(1);
  });
});

test.describe("Bulk Scan: twenty photos", () => {
  test("a batch holds twenty: the twenty-first is refused and said, the camera stops taking more, and the workspace stays quick with all of them", async ({
    page,
    request,
  }) => {
    test.setTimeout(240_000);
    const { householdId } = await furnish(page, request, "s2twenty", ["margaux"]);
    const sizes = await severalSizes(22, smallSize);
    for (const s of sizes) await programModel(s, { content: LABELS.margaux() });
    // Long tasks of the page, for the guard at the end (see there for what it is worth).
    await page.addInitScript(() => {
      const w = window as unknown as { longTasks: number[] };
      w.longTasks = [];
      try {
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) w.longTasks.push(entry.duration);
        }).observe({ type: "longtask", buffered: true });
      } catch {
        // no long-task timing here: the guard then has nothing to say
      }
    });
    let readings = 0;
    page.on("request", (r) => {
      if (r.method() === "POST" && r.url().endsWith("/api/v1/scans")) readings += 1;
    });

    // The shutter is there soon after the scanner is asked for. A generous bound on a local stack and a desktop
    // browser: it catches a scanner that hangs on something before it can shoot, not a slow phone.
    const asked = Date.now();
    await page.goto("/scan");
    await expect(page.getByTestId("shutter")).toBeVisible({ timeout: 10_000 });
    expect(Date.now() - asked).toBeLessThan(10_000);
    await page.waitForLoadState("networkidle");
    await page.getByRole("radio", { name: "Bulk" }).click();

    // Twenty-one chosen at once: twenty are taken, one is refused, and that is said.
    await choosePhotos(page, sizes.slice(0, 21));
    await expect(page.getByTestId("capture-count")).toContainText("20/20");
    await expect(
      page.getByText("A batch holds up to 20 photos. 1 photo was not added."),
    ).toBeVisible();
    const tray = page.getByTestId("capture-tray");
    await expect(tray.locator("li")).toHaveCount(20);
    await expect(page.getByTestId("shutter")).toBeDisabled();
    await expect(page.getByRole("button", { name: "Choose photos" })).toBeDisabled();
    await expect(
      page.getByText("That is 20 photos, a full batch. Review them to go on."),
    ).toBeVisible();
    await page.screenshot({ path: shot(`full-${project()}`) });
    // "Review" is still in reach with a full tray.
    await expect(page.getByTestId("capture-review")).toBeVisible();
    await expect(page.getByTestId("capture-review")).toContainText("20");

    // One more handed to the scanner all the same (the buttons are off; a file can still arrive): refused again.
    await page.locator('input[type="file"]:not([capture])').setInputFiles({
      name: "one-too-many.jpg",
      mimeType: "image/jpeg",
      buffer: await makeJpeg(page, sizes[21]!),
    });
    await expect(page.getByText("1 photo was not added.").last()).toBeVisible();
    await expect(tray.locator("li")).toHaveCount(20);
    await expect(page.getByTestId("capture-count")).toContainText("20/20");

    await expect(tray.locator('li[data-status="ready"]')).toHaveCount(20, { timeout: 120_000 });
    // Twenty readings: the refused photos were never sent.
    expect(readings).toBe(20);
    expect(await modelCalls(sizes.slice(20))).toBe(0);
    const [stored] = await sql<{ n: number }>(
      "select count(*)::int as n from public.bottle_images where household_id = $1",
      [householdId],
    );
    expect(stored!.n).toBe(20);

    // The workspace with all twenty, worked through row by row. Not a benchmark: a desktop browser on a local
    // stack, bounds chosen wide. It catches a list that locks up as it grows (each tap re-drawing everything
    // slowly), nothing finer.
    await page.getByTestId("capture-review").click();
    await expect(page.getByTestId("series").locator("li")).toHaveCount(20);
    await page.evaluate(() => ((window as unknown as { longTasks: number[] }).longTasks = []));
    const started = Date.now();
    for (let n = 1; n <= 20; n++) {
      await approveSwitch(page, n).click();
      await expect(approveSwitch(page, n)).toHaveAttribute("aria-checked", "true", {
        timeout: 2_000,
      });
    }
    const elapsed = Date.now() - started;
    const longTasks = await page.evaluate(
      () => (window as unknown as { longTasks: number[] }).longTasks,
    );
    test.info().annotations.push({
      type: "workspace-20",
      description: `20 approvals in ${elapsed} ms; long tasks: ${longTasks.length}, longest ${Math.round(Math.max(0, ...longTasks))} ms`,
    });
    expect(elapsed, "twenty approvals, one after another").toBeLessThan(30_000);
    expect(Math.max(0, ...longTasks), "the longest single freeze of the page").toBeLessThan(1_000);
    await expect(page.getByTestId("workspace-add-reviewed")).toHaveText("Add 20 reviewed bottles");
    await expect(page.getByTestId("series-counts")).toHaveText(/To review\s*0\s*Reviewed\s*20/);
  });
});

test.describe("the single scan", () => {
  test("one bottle unless said otherwise: three bottles are one reading and one add, and 'Same wine' is no longer a mode", async ({
    page,
    request,
  }) => {
    const { householdId } = await furnish(page, request, "s2single", ["margaux"]);
    const size = await uniqueSize();
    await programModel(size, { content: LABELS.margaux() });
    let readings = 0;
    const adds: { quantity: number; idempotencyKey?: string }[] = [];
    page.on("request", (r) => {
      if (r.method() !== "POST") return;
      if (r.url().endsWith("/api/v1/scans")) readings += 1;
      if (r.url().endsWith("/api/v1/bottles")) adds.push(r.postDataJSON());
    });
    await page.goto("/scan");
    const modes = page.getByRole("radiogroup", { name: "How are you scanning?" });
    await expect(modes.getByRole("radio")).toHaveCount(2);
    await expect(modes.getByRole("radio", { name: "Single" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    await expect(modes.getByRole("radio", { name: "Bulk" })).toHaveAttribute(
      "aria-checked",
      "false",
    );
    await expect(page.getByRole("radio", { name: /Same wine/ })).toHaveCount(0);
    await expect(page.getByText("Same wine")).toHaveCount(0);

    await chooseFile(page.locator('input[type="file"]').first(), {
      name: "IMG_0001.jpg",
      mimeType: "image/jpeg",
      buffer: await makeJpeg(page, size),
    });
    await expect(page.getByRole("heading", { name: "We found it" })).toBeVisible();
    // It starts at one...
    const actions = page.getByTestId("add-actions");
    await expect(actions.getByRole("button", { name: "Add 1 bottle" })).toBeVisible();
    await expect(page.getByRole("button", { name: "One fewer" })).toBeDisabled();
    // ...and the number is the person's.
    await page.getByRole("button", { name: "One more" }).click();
    await page.getByRole("button", { name: "One more" }).click();
    await actions.getByRole("button", { name: "Add 3 bottles" }).click();
    await expect(page.getByText(/3 bottles of Château Margaux Pavillon Rouge 2015/)).toBeVisible();

    expect(readings).toBe(1);
    expect(await modelCalls([size])).toBe(1);
    expect(adds).toHaveLength(1);
    expect(adds[0]!.quantity).toBe(3);
    expect(adds[0]!.idempotencyKey).toMatch(/^[0-9a-f-]{36}$/);
    expect(await cellar(householdId)).toEqual([
      { producer: "Château Margaux", year: 2015, bottles: 3, place: "Wine fridge", photos: 1 },
    ]);
  });

  test("an add whose answer is lost can be tapped again: the bottle is in the cellar once", async ({
    page,
    request,
  }) => {
    const { householdId } = await furnish(page, request, "s2singleonce", ["margaux"]);
    const size = await uniqueSize();
    await programModel(size, { content: LABELS.margaux() });
    const keys: (string | undefined)[] = [];
    await page.route("**/api/v1/bottles", async (route) => {
      if (route.request().method() !== "POST") return route.continue();
      keys.push((route.request().postDataJSON() as { idempotencyKey?: string }).idempotencyKey);
      const response = await route.fetch();
      if (keys.length === 1) return route.abort("connectionreset");
      return route.fulfill({ response });
    });
    await page.goto("/scan");
    await chooseFile(page.locator('input[type="file"]').first(), {
      name: "IMG_0001.jpg",
      mimeType: "image/jpeg",
      buffer: await makeJpeg(page, size),
    });
    await expect(page.getByRole("heading", { name: "We found it" })).toBeVisible();
    const add = page.getByTestId("add-actions").getByRole("button", { name: "Add 1 bottle" });
    await add.click();
    await expect(page.getByTestId("add-error")).toBeVisible();
    expect(await bottleCount(householdId)).toBe(1);

    await add.click();
    await expect(page.getByText(/1 bottle of Château Margaux Pavillon Rouge 2015/)).toBeVisible();
    expect(keys).toHaveLength(2);
    expect(keys[0]).toMatch(/^[0-9a-f-]{36}$/);
    expect(keys[1]).toBe(keys[0]);
    expect(await bottleCount(householdId)).toBe(1);
  });
});

/**
 * The Premium gate. One of the test servers (the milestone-1 copy on port 3103, see playwright.config.ts) runs with
 * `CELLR_BULK_SCAN=premium` and no intro batches: a household without Premium may not start a batch there. Premium
 * is a mark in the database that only someone with database access sets; here the test does, with SQL.
 */
test.describe("Bulk Scan under the Premium policy", () => {
  test.use({ baseURL: MILESTONE1_URL });

  test("without Premium: Bulk is locked and explains itself, the server refuses a batch, and single scanning is untouched; with Premium both open", async ({
    page,
    request,
  }) => {
    test.slow();
    const { email, householdId } = await arrive(page, "s2gate");
    const { call, token } = await apiClient(request, email);
    await call("post", "/wines", WINES.margaux, 201);
    const size = await uniqueSize();
    await programModel(size, { content: LABELS.margaux() });
    let sessions = 0;
    page.on("request", (r) => {
      if (r.method() === "POST" && r.url().endsWith("/api/v1/scan-sessions")) sessions += 1;
    });

    await page.goto("/scan");
    const modes = page.getByRole("radiogroup", { name: "How are you scanning?" });
    const single = modes.getByRole("radio", { name: "Single" });
    const bulk = modes.getByRole("radio", { name: /Bulk/ });
    await expect(single).toHaveAttribute("aria-checked", "true");
    // Locked, and said so in words too (the lock is a picture).
    await expect(bulk).toHaveAttribute("data-locked", "true");
    await expect(bulk).toHaveAccessibleName(/Bulk\s*Premium/);
    await expect(bulk.getByTestId("mode-locked")).toBeVisible();
    await expect(single).not.toHaveAttribute("data-locked");
    await page.screenshot({ path: shot(`gate-locked-${project()}`) });

    // Choosing it explains, and does not switch.
    await bulk.click();
    const sheet = page.getByTestId("bulk-gate");
    await expect(sheet).toHaveAttribute("data-reason", "premium_required");
    await expect(page.getByRole("dialog", { name: "Bulk Scan is part of Premium" })).toBeVisible();
    await expect(sheet).toContainText("Scanning one wine at a time stays free.");
    await expect(sheet.locator("li")).toHaveCount(3);
    // no price, nothing to buy: one button, which closes
    await expect(sheet.getByRole("button")).toHaveCount(1);
    for (const scheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await settled(page.getByRole("dialog"));
      await expect.poll(() => audit(page)).toEqual([]);
    }
    await page.emulateMedia({ colorScheme: null });
    await page.screenshot({ path: shot(`gate-sheet-${project()}`) });
    await sheet.getByRole("button", { name: "Got it" }).click();
    await expect(sheet).toBeHidden();
    await expect(single).toHaveAttribute("aria-checked", "true");
    await expect(bulk).toHaveAttribute("aria-checked", "false");
    await expect(page.getByTestId("capture")).toHaveAttribute("data-mode", "single");
    // With the keyboard: the arrow takes the focus there, never the choice; Enter asks.
    await single.focus();
    await page.keyboard.press("ArrowRight");
    await expect(bulk).toBeFocused();
    await expect(single).toHaveAttribute("aria-checked", "true");
    await expect(page.getByTestId("capture")).toHaveAttribute("data-mode", "single");
    await page.keyboard.press("Enter");
    await expect(sheet).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(sheet).toBeHidden();
    await expect(page.getByTestId("capture")).toHaveAttribute("data-mode", "single");
    // The screen asked the server for no batch.
    expect(sessions).toBe(0);

    // The server says the same, whatever a client does.
    const access = (await call<{ plan: string; bulk: unknown }>("get", "/scan-sessions/access"))
      .body;
    expect(access.plan).toBe("free");
    expect(access.bulk).toMatchObject({ allowed: false, reason: "premium_required" });
    const refused = await call<{ error: { code: string } }>("post", "/scan-sessions", {});
    expect(refused.status).toBe(403);
    expect(refused.body.error.code).toBe("FORBIDDEN");
    expect(
      await sql("select 1 from private.scan_sessions where household_id = $1", [householdId]),
    ).toEqual([]);

    // A single scan is what it always was for this household.
    await chooseFile(page.locator('input[type="file"]').first(), {
      name: "IMG_0001.jpg",
      mimeType: "image/jpeg",
      buffer: await makeJpeg(page, size),
    });
    await expect(page.getByRole("heading", { name: "We found it" })).toBeVisible();
    await addFromReview(
      page.getByTestId("add-actions").getByRole("button", { name: "Add 1 bottle" }),
    );
    await expect(page.getByText(/1 bottle of Château Margaux Pavillon Rouge 2015/)).toBeVisible();
    expect(await bottleCount(householdId)).toBe(1);
    const viaApi = await request.post("/api/v1/scans", {
      headers: bearer(token),
      multipart: {
        photo: { name: "p.jpg", mimeType: "image/jpeg", buffer: await makeJpeg(page, size) },
        side: "front",
      },
    });
    expect(viaApi.status()).toBe(200);

    // Premium, granted where it is granted: in the database.
    await sql("select public.scan_plan_set($1, 'premium')", [householdId]);
    expect(
      (await call<{ plan: string; bulk: unknown }>("get", "/scan-sessions/access")).body,
    ).toMatchObject({
      plan: "premium",
      bulk: { allowed: true, reason: null },
    });
    const started = await call<{ session: { id: string; limit: number } | null }>(
      "post",
      "/scan-sessions",
      {},
    );
    expect(started.status).toBe(201);
    expect(started.body.session?.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(started.body.session?.limit).toBe(20);
    await page.goto("/scan");
    await expect(bulk).not.toHaveAttribute("data-locked");
    await expect(bulk.getByTestId("mode-locked")).toHaveCount(0);
    await bulk.click();
    await expect(bulk).toHaveAttribute("aria-checked", "true");
    await expect(page.getByTestId("capture")).toHaveAttribute("data-mode", "batch");
    await expect(page.getByTestId("bulk-gate")).toBeHidden();
  });

  test("a batch of another household is not yours to scan into: refused, and nothing of the photo is kept", async ({
    page,
    browser,
    request,
  }) => {
    // Household A has Premium and a batch.
    const a = await arrive(page, "s2gatea");
    await sql("select public.scan_plan_set($1, 'premium')", [a.householdId]);
    const clientA = await apiClient(request, a.email);
    const session = (
      await clientA.call<{ session: { id: string } }>("post", "/scan-sessions", {}, 201)
    ).body.session.id;

    // Household B, with Premium too (so the only thing wrong is whose batch it is).
    const other = await browser.newContext({ baseURL: MILESTONE1_URL });
    const pageB = await other.newPage();
    const b = await arrive(pageB, "s2gateb");
    await sql("select public.scan_plan_set($1, 'premium')", [b.householdId]);
    const clientB = await apiClient(request, b.email);
    const size = await uniqueSize();
    await programModel(size, { content: LABELS.margaux() });
    const photo = await makeJpeg(pageB, size);
    const send = (token: string, sessionId?: string) =>
      request.post("/api/v1/scans", {
        headers: bearer(token),
        multipart: {
          photo: { name: "p.jpg", mimeType: "image/jpeg", buffer: photo },
          side: "front",
          ...(sessionId ? { sessionId } : {}),
        },
      });

    const refused = await send(clientB.token, session);
    expect(refused.status()).toBe(404);
    expect(((await refused.json()) as { error: { code: string } }).error.code).toBe("NOT_FOUND");
    // Refused before anything was done with it: no photo stored, no model asked, A's batch untouched.
    expect(
      await sql("select 1 from public.bottle_images where household_id = $1", [b.householdId]),
    ).toEqual([]);
    expect(await modelCalls([size])).toBe(0);
    expect(
      await sql<{ photo_count: number }>(
        "select photo_count from private.scan_sessions where id = $1",
        [session],
      ),
    ).toEqual([{ photo_count: 0 }]);

    // The same photo into its own household's batch, and A's own photo into A's: both fine.
    const own = (await clientB.call<{ session: { id: string } }>("post", "/scan-sessions", {}, 201))
      .body.session.id;
    expect((await send(clientB.token, own)).status()).toBe(200);
    expect((await send(clientA.token, session)).status()).toBe(200);
    await other.close();
  });
});

test.describe("the new scanner is accessible", () => {
  /** WCAG 2.1 AA on what is on screen now, in both themes; what is open (a sheet) has finished arriving first. */
  async function auditBoth(page: Page, what: string, arriving?: Locator) {
    for (const scheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      if (arriving) await settled(arriving);
      await expect.poll(() => audit(page), { message: `${what}, ${scheme}` }).toEqual([]);
    }
    await page.emulateMedia({ colorScheme: null });
  }

  test("every screen of a batch passes the audit in both themes, and the mode switch works with the keyboard", async ({
    page,
    request,
  }) => {
    test.setTimeout(180_000);
    const { call } = await furnish(page, request, "s2a11y");
    for (const type of ["red", "white"])
      await call(
        "post",
        "/wines",
        { producer: "Clos Tweeling", name: "Les Jumeaux", type, countryCode: "FR" },
        201,
      );
    const sizes = await severalSizes(5, uniqueSize);
    await programModel(sizes[0]!, { content: LABELS.margaux() });
    await programModel(sizes[1]!, { content: LABELS.margaux() });
    await programModel(sizes[2]!, { content: LABELS.leflaive({ vintage: null }) });
    await programModel(sizes[3]!, {
      content: wineLabel({
        producer: "Clos Tweeling",
        wine_name: "Les Jumeaux",
        appellation: null,
        region: null,
        wine_type: null,
        text_seen: "CLOS TWEELING LES JUMEAUX",
      }),
    });
    await programModel(sizes[4]!, { status: 500 });

    // Capture, Single.
    await page.goto("/scan");
    await expect(page.getByTestId("shutter")).toBeVisible();
    await page.waitForLoadState("networkidle");
    await auditBoth(page, "capture, single");

    // The mode switch with the keyboard: one tab stop, arrows move and choose, and each mode says what it does.
    const modes = page.getByRole("radiogroup", { name: "How are you scanning?" });
    const single = modes.getByRole("radio", { name: "Single" });
    const bulk = modes.getByRole("radio", { name: "Bulk" });
    await expect(single).toHaveAttribute("tabindex", "0");
    await expect(bulk).toHaveAttribute("tabindex", "-1");
    await single.focus();
    await expect(modes).toHaveAccessibleDescription(/One label, one wine/);
    await page.keyboard.press("ArrowRight");
    await expect(bulk).toBeFocused();
    await expect(bulk).toHaveAttribute("aria-checked", "true");
    await expect(page.getByTestId("capture")).toHaveAttribute("data-mode", "batch");
    await expect(modes).toHaveAccessibleDescription(/Up to 20 wines in a row/);
    await page.keyboard.press("ArrowLeft");
    await expect(single).toBeFocused();
    await expect(single).toHaveAttribute("aria-checked", "true");
    await expect(page.getByTestId("capture")).toHaveAttribute("data-mode", "single");
    // round the end, and with the other pair of arrows
    await page.keyboard.press("ArrowUp");
    await expect(bulk).toHaveAttribute("aria-checked", "true");
    await page.keyboard.press("ArrowDown");
    await expect(single).toHaveAttribute("aria-checked", "true");
    await page.keyboard.press("ArrowRight");
    await expect(page.getByTestId("capture")).toHaveAttribute("data-mode", "batch");
    // The shutter is a button like any other: reached and named.
    await expect(page.getByRole("button", { name: "Take a photo" })).toBeEnabled();

    // Capture, Bulk, empty and then with a tray.
    await auditBoth(page, "capture, bulk, empty");
    await choosePhotos(page, sizes);
    const tray = page.getByTestId("capture-tray");
    await expect(tray.locator('li[data-status="ready"]')).toHaveCount(5, { timeout: 45_000 });
    await settled(tray);
    await auditBoth(page, "capture, bulk, with a tray");
    // A tray photo is big enough for a thumb.
    for (const thumb of await tray.getByRole("button").all()) {
      const box = (await thumb.boundingBox())!;
      expect(box.width, "tray photo, width").toBeGreaterThanOrEqual(44);
      expect(box.height, "tray photo, height").toBeGreaterThanOrEqual(44);
    }
    await tray.getByRole("button", { name: /^Photo 1:/ }).click();
    await expect(page.getByTestId("tray-photo")).toBeVisible();
    await auditBoth(page, "a tray photo, opened", page.getByRole("dialog"));
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("tray-photo")).toHaveCount(0);

    // The workspace, with rows of every kind.
    await toWorkspace(page);
    await approve(page, 1, 2);
    await settled(page.getByTestId("workspace"));
    await auditBoth(page, "workspace");
    await workspaceRow(page, 2).getByRole("button", { name: "More for photo 2" }).click();
    await expect(page.getByTestId("workspace-menu")).toBeVisible();
    await auditBoth(page, "workspace, a photo's menu", page.getByRole("dialog"));
    await page.keyboard.press("Escape");
    await workspaceRow(page, 2).getByTestId("row-merge").click();
    await expect(page.getByTestId("workspace-merge")).toBeVisible();
    await auditBoth(page, "workspace, merge question", page.getByRole("dialog"));
    await page.keyboard.press("Escape");
    await page.getByTestId("workspace-add-reviewed").click();
    await expect(page.getByTestId("workspace-confirm")).toBeVisible();
    await page
      .getByTestId("workspace-confirm")
      .getByRole("radio", { name: /Wine fridge/ })
      .click();
    await auditBoth(page, "workspace, where the bottles go", page.getByRole("dialog"));
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("workspace-confirm")).toHaveCount(0);

    // A photo of the batch on the review, and the bottle-photo picker opened from it.
    await workspaceRow(page, 3).getByTestId("row-open").click();
    await expect(page.getByTestId("batch-position")).toBeVisible();
    await settled(page.getByTestId("scan-review"));
    await auditBoth(page, "batch review");
    const invite = page.getByTestId("scan-photo-invite");
    await expect(invite).toHaveAttribute("data-variant", "compact");
    await invite.getByRole("button", { name: "Add photos" }).click();
    await expect(page.getByTestId("scan-photo-sheet")).toBeVisible();
    await auditBoth(page, "the bottle-photo picker", page.getByRole("dialog"));
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("scan-photo-sheet")).toHaveCount(0);
    await page.getByTestId("batch-position").getByRole("button").click();

    // Finished: add the approved one, leave the others out.
    await addReviewed(page, /Wine fridge/);
    await expect(workspaceRow(page, 1)).toHaveAttribute("data-status", "done");
    for (const n of [2, 3, 4, 5]) {
      await workspaceRow(page, n)
        .getByRole("button", { name: `More for photo ${n}` })
        .click();
      await page
        .getByTestId("workspace-menu")
        .getByRole("button", { name: "Skip this photo" })
        .click();
      await expect(workspaceRow(page, n)).toHaveAttribute("data-status", "skipped");
    }
    await settled(page.getByTestId("workspace"));
    await auditBoth(page, "workspace, finished");
    await page.getByTestId("workspace-summary").click();
    const summary = page.getByTestId("series-summary");
    await expect(summary).toBeVisible();
    await settled(summary);
    await auditBoth(page, "completion");
  });

  test("the workspace's row controls are big enough for a thumb (44 px)", async ({
    page,
    request,
  }) => {
    await furnish(page, request, "s2targets", ["margaux", "leflaive"]);
    const sizes = [await uniqueSize(), await uniqueSize(), await uniqueSize(), await uniqueSize()];
    await programModel(sizes[0]!, { content: LABELS.margaux() });
    await programModel(sizes[1]!, { content: LABELS.margaux() });
    await programModel(sizes[2]!, { content: LABELS.leflaive({ vintage: null }) });
    await programModel(sizes[3]!, { status: 500 });
    await startBatch(page, sizes);
    await toWorkspace(page);
    await settled(page.getByTestId("workspace"));

    const tooSmall: string[] = [];
    const measure = async (what: string, target: Locator) => {
      await expect(target, what).toBeVisible();
      const box = (await target.boundingBox())!;
      if (box.width < 44 || box.height < 44)
        tooSmall.push(`${what}: ${Math.round(box.width)} × ${Math.round(box.height)}`);
    };
    // A row that can be approved here: the switch, the number of bottles, "more", the merge offer.
    await measure("approve switch", approveSwitch(page, 1));
    const stepper = workspaceRow(page, 2).getByRole("group", { name: "Bottles for photo 2" });
    await measure("one more", stepper.getByRole("button", { name: "One more" }));
    await stepper.getByRole("button", { name: "One more" }).click();
    await measure("one fewer", stepper.getByRole("button", { name: "One fewer" }));
    await measure("more", workspaceRow(page, 1).getByRole("button", { name: "More for photo 1" }));
    await measure("merge offer", workspaceRow(page, 2).getByTestId("row-merge"));
    await measure(
      "the wine itself (opens the review)",
      workspaceRow(page, 1).getByTestId("row-open"),
    );
    // A row that needs the review: its one button.
    await measure(
      "check",
      workspaceRow(page, 3).getByRole("button", { name: "Check", exact: true }),
    );
    await measure(
      "more, on a row to check",
      workspaceRow(page, 3).getByRole("button", { name: "More for photo 3" }),
    );
    // The actions at the foot.
    await measure("review next", page.getByTestId("workspace-review-next"));
    await measure("add photos", page.getByTestId("workspace-add-more"));
    expect(tooSmall).toEqual([]);
  });
});

test.describe("with reduced motion", () => {
  test.use({ reducedMotion: "reduce" });

  /**
   * Whatever arrives with a fade has arrived: nothing that should be seen is left at opacity 0. Looked for in the
   * part of the page a stage draws (and its ancestors); things that are meant to be invisible are left out (the
   * camera picture while there is no camera, file fields, the shutter's flash and what is only for screen readers).
   */
  const leftInvisible = (root: Locator) =>
    root.evaluate((el) => {
      const hidden: string[] = [];
      const meant = (node: Element) =>
        node.tagName === "VIDEO" ||
        node.tagName === "INPUT" ||
        node.classList.contains("sr-only") ||
        node.getAttribute("aria-hidden") === "true";
      const check = (node: Element) => {
        if (meant(node)) return;
        const box = node.getBoundingClientRect();
        if (box.width === 0 || box.height === 0) return;
        if (Number(getComputedStyle(node).opacity) < 0.05)
          hidden.push(`${node.tagName.toLowerCase()}.${String(node.className).slice(0, 60)}`);
      };
      for (let up: Element | null = el; up; up = up.parentElement) check(up);
      el.querySelectorAll("*").forEach(check);
      return hidden;
    });

  test("the whole batch still works, and nothing is left invisible after a screen has arrived", async ({
    page,
    request,
  }) => {
    test.slow();
    const { householdId } = await furnish(page, request, "s2calm");
    expect(await page.evaluate(() => matchMedia("(prefers-reduced-motion: reduce)").matches)).toBe(
      true,
    );
    const sizes = [await uniqueSize(), await uniqueSize(), await uniqueSize()];
    await programModel(sizes[0]!, { content: LABELS.margaux() });
    await programModel(sizes[1]!, { content: LABELS.leflaive() });
    await programModel(sizes[2]!, { content: LABELS.tempier() });
    const seen = async (what: string, root: Locator) => {
      await expect(root).toBeVisible();
      await expect.poll(() => leftInvisible(root), { message: what }).toEqual([]);
    };

    await startBatch(page, sizes);
    await seen("capture with a tray", page.getByTestId("capture"));
    await toWorkspace(page);
    await seen("workspace", page.getByTestId("workspace"));
    await approve(page, 1, 2);
    await seen("workspace, one approved", page.getByTestId("workspace"));
    await page.getByTestId("workspace-add-reviewed").click();
    await seen("where the bottles go", page.getByRole("dialog"));
    await page
      .getByTestId("workspace-confirm")
      .getByRole("radio", { name: /Wine fridge/ })
      .click();
    await page.getByTestId("workspace-confirm-add").click();
    await expect(workspaceRow(page, 1)).toHaveAttribute("data-status", "done");
    await seen("workspace, one added", page.getByTestId("workspace"));

    await page.getByTestId("workspace-review-next").click();
    await expect(page.getByTestId("batch-position")).toContainText("Photo 2");
    await seen("batch review", page.getByTestId("scan-review"));
    await page.getByRole("button", { name: "Confirm & next" }).click();
    await expect(page.getByTestId("batch-position")).toContainText("Photo 3");
    await seen("batch review, the next photo", page.getByTestId("scan-review"));
    await page.getByRole("button", { name: "Confirm & finish" }).click();
    const summary = page.getByTestId("series-summary");
    await expect(summary).toContainText("3 wines, 4 bottles, from one batch.");
    await seen("completion", summary);
    expect(await bottleCount(householdId)).toBe(4);
  });
});

test.describe("the new scanner fits the phone", () => {
  const PHONES = [
    { name: "iPhone SE", width: 375, height: 667 },
    { name: "iPhone 13", width: 390, height: 844 },
    { name: "iPhone Pro Max", width: 430, height: 932 },
    { name: "Android", width: 412, height: 915 },
  ] as const;

  for (const phone of PHONES) {
    test(`${phone.name} (${phone.width}×${phone.height}): with a full tray the shutter and "Review" stay in reach, and the fixed "Add" bar covers neither the field in use nor the last control`, async ({
      browser,
      request,
    }) => {
      test.skip(project() !== "phone", "the screen sizes are set here: once is enough");
      test.slow();
      const context = await browser.newContext({
        viewport: { width: phone.width, height: phone.height },
        deviceScaleFactor: 2,
        isMobile: true,
        hasTouch: true,
      });
      const page = await context.newPage();
      await furnish(page, request, "s2fit", ["margaux"]);
      // More photos than the tray shows at once on any of these screens.
      const sizes = await severalSizes(9, smallSize);
      for (const s of sizes) await programModel(s, { content: LABELS.margaux() });
      await openBulk(page);
      await choosePhotos(page, sizes);
      const tray = page.getByTestId("capture-tray");
      await expect(tray.locator("li")).toHaveCount(9);
      await expect(page.getByTestId("capture-count")).toContainText("9/20");
      await settled(tray);
      await expectBulkReachable(page);
      // The tray scrolls inside itself; the page is not made wider by it.
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      ).toBe(true);
      // The newest photo is the one in view.
      await expect(tray.getByRole("button", { name: /^Photo 9:/ })).toBeInViewport();
      await page.screenshot({
        path: shot(`fit-tray-${phone.width}x${phone.height}`),
      });
      await expect(tray.locator('li[data-status="ready"]')).toHaveCount(9, { timeout: 60_000 });

      // A photo of the batch on the review: "Confirm" is in the bar fixed above the tab bar.
      await toWorkspace(page);
      await workspaceRow(page, 1).getByTestId("row-open").click();
      await expect(page.getByTestId("batch-position")).toBeVisible();
      await settled(page.getByTestId("scan-review"));
      const bar = page.getByTestId("add-actions");
      const submit = bar.getByRole("button", { name: /^Confirm & / });
      await expect(submit).toBeVisible();
      const nav = (await page
        .getByRole("navigation", { name: /Main|Hoofd/ })
        .last()
        .boundingBox())!;
      const barBox = (await bar.boundingBox())!;
      expect(barBox.y + barBox.height).toBeLessThanOrEqual(nav.y);
      expect(await tappable(submit), '"Confirm" can be tapped as the review opens').toBe(true);

      // Every field of the form, when it takes the focus, is in sight: not under the bar, not under the tab bar.
      const covered: string[] = [];
      const fields = page
        .getByTestId("scan-review")
        .locator(
          "input:not([type=file]):not([type=hidden]):not([type=checkbox]):not([type=radio]), select, textarea",
        );
      for (const field of await fields.all()) {
        if (!(await field.isVisible())) continue;
        await field.focus();
        const name =
          (await field.getAttribute("aria-label")) ??
          (await field.getAttribute("name")) ??
          (await field.getAttribute("id")) ??
          "field";
        if (!(await tappable(field))) covered.push(name);
      }
      expect(covered, "fields that take the focus under the bar").toEqual([]);

      // Scrolled to the very end: the last controls of the review can be tapped, the bar is not over them.
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await page.waitForTimeout(150);
      await page.screenshot({
        path: shot(`fit-review-end-${phone.width}x${phone.height}`),
      });
      const last: Record<string, Locator> = {
        "Save to wishlist": page.getByRole("button", { name: "Not buying it? Save to wishlist" }),
        "Skip this photo": page.getByRole("button", { name: "Skip this photo" }),
      };
      const unreachable: string[] = [];
      for (const [name, control] of Object.entries(last)) {
        await expect(control).toBeVisible();
        await control.scrollIntoViewIfNeeded();
        if (!(await tappable(control))) {
          // one more chance, as far down as the page goes
          await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
          if (!(await tappable(control))) unreachable.push(name);
        }
      }
      expect(unreachable, "controls at the end of the review that the bar covers").toEqual([]);
      await context.close();
    });
  }

  test("a single scan's review on a phone: 'Try another photo', the last control, is not under the fixed 'Add' bar", async ({
    browser,
    request,
  }) => {
    test.skip(project() !== "phone", "the screen size is set here: once is enough");
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
    });
    const page = await context.newPage();
    await furnish(page, request, "s2fitsingle", ["margaux"]);
    const size = await uniqueSize();
    await programModel(size, { content: LABELS.margaux() });
    await page.goto("/scan");
    await chooseFile(page.locator('input[type="file"]').first(), {
      name: "IMG_0001.jpg",
      mimeType: "image/jpeg",
      buffer: await makeJpeg(page, size),
    });
    await expect(page.getByRole("heading", { name: "We found it" })).toBeVisible();
    await settled(page.getByTestId("scan-review"));
    const add = page.getByTestId("add-actions").getByRole("button", { name: "Add 1 bottle" });
    expect(await tappable(add), '"Add" can be tapped as the review opens').toBe(true);
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await page.waitForTimeout(150);
    await page.screenshot({ path: shot("fit-single-review-end-390x844") });
    const again = page.getByRole("button", { name: "Try another photo" });
    await expect(again).toBeVisible();
    // (polled: the page settles its length a moment after the scroll)
    await expect
      .poll(async () => {
        await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
        return tappable(again);
      }, '"Try another photo" can be tapped with the page scrolled to its end')
      .toBe(true);
    await context.close();
  });
});
