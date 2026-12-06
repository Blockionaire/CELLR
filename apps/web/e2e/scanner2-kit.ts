import { expect, test, type Page } from "@playwright/test";
import { apiClient, arrive, sql } from "./helpers";
import { choosePhotos, openBulk, wineLabel, workspaceRow, type PhotoSize } from "./scan-helpers";

/**
 * What the Scanner 2.0 hardening specs share (scanner2-placement, -recovery, -quantities, -profiles, -photos,
 * -security): the three wines and their labels, a furnished household, the batch's controls, and what the cellar and
 * the device hold. The same words and selectors as e2e/scanner2.spec.ts, which keeps its own copies.
 */

export const WINES = {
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
export type WineKey = keyof typeof WINES;

/** A sure reading of each of the three wines (a year on each, nothing hard to read). */
export const LABELS: Record<WineKey, (over?: Record<string, unknown>) => Record<string, unknown>> =
  {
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

/**
 * Each photo has a size nobody else uses: that is how the fake model knows which answer to give, and it remembers
 * every call for as long as the local stack lives. The sizes here are far from those of e2e/scanner2.spec.ts.
 */
let counter = 0;
export const uniqueSize = (): PhotoSize => {
  counter += 1;
  const worker = test.info().parallelIndex;
  return {
    width: 1009 + worker * 53 + counter * 3 + Math.floor(Math.random() * 409),
    height: 1151 + counter * 7 + worker * 19 + Math.floor(Math.random() * 97),
  };
};

export type ApiRequest = Parameters<typeof apiClient>[0];
export type Call = Awaited<ReturnType<typeof apiClient>>["call"];

/** A person with a household, a place for bottles ("Wine fridge", 3 shelves of 4 unless said) and the wines. */
export async function furnish(
  page: Page,
  request: ApiRequest,
  who: string,
  wines: readonly WineKey[] = ["margaux", "leflaive", "tempier"],
  fridge: { rows: number; cols: number } = { rows: 3, cols: 4 },
) {
  const { email, householdId } = await arrive(page, who);
  const { call, token } = await apiClient(request, email);
  const place = await call<{ id: string }>(
    "post",
    "/storage",
    { label: "Wine fridge", kind: "fridge", ...fridge },
    201,
  );
  const wineIds = {} as Record<WineKey, string>;
  for (const key of wines)
    wineIds[key] = (await call<{ id: string }>("post", "/wines", WINES[key], 201)).body.id;
  return { email, householdId, call, token, fridgeId: place.body.id, wineIds };
}

export interface CellarRow {
  producer: string;
  year: number | null;
  bottles: number;
  place: string | null;
}
/** What is in the cellar, per wine, vintage and place. */
export const cellar = (householdId: string) =>
  sql<CellarRow>(
    `select p.name as producer, v.year, count(*)::int as bottles, l.label as place
       from public.bottles b
       join public.wine_vintages v on v.id = b.vintage_id
       join public.wines w on w.id = v.wine_id
       join public.producers p on p.id = w.producer_id
       left join public.cellar_locations l on l.id = b.location_id
      where b.household_id = $1
      group by p.name, v.year, l.label
      order by p.name, v.year, l.label nulls last`,
    [householdId],
  );

/** Where every bottle of the household lies: "Producer @ Place row:col" (or "@ unplaced"), in a fixed order. */
export const spots = async (householdId: string) =>
  (
    await sql<{ producer: string; place: string | null; row: number | null; col: number | null }>(
      `select p.name as producer, l.label as place, b.loc_row as row, b.loc_col as col
         from public.bottles b
         join public.wine_vintages v on v.id = b.vintage_id
         join public.wines w on w.id = v.wine_id
         join public.producers p on p.id = w.producer_id
         left join public.cellar_locations l on l.id = b.location_id
        where b.household_id = $1 and b.status = 'in_cellar'
        order by p.name, l.label nulls last, b.loc_row nulls last, b.loc_col nulls last`,
      [householdId],
    )
  ).map((r) => `${r.producer} @ ${r.place ? `${r.place} ${r.row}:${r.col}` : "unplaced"}`);

/** Two bottles on one spot: must always be empty. */
export const doubledSpots = (householdId: string) =>
  sql<{ place: string; row: number; col: number; n: number }>(
    `select l.label as place, b.loc_row as row, b.loc_col as col, count(*)::int as n
       from public.bottles b join public.cellar_locations l on l.id = b.location_id
      where b.household_id = $1 and b.status = 'in_cellar' and b.loc_row is not null
      group by l.label, b.loc_row, b.loc_col having count(*) > 1`,
    [householdId],
  );

export const bottleCount = async (householdId: string) =>
  (
    await sql<{ n: number }>(
      "select count(*)::int as n from public.bottles where household_id = $1",
      [householdId],
    )
  )[0]!.n;

/** Paid work recorded for the household (one row per model call), optionally of one kind. */
export const usageRows = async (householdId: string) =>
  (
    await sql<{ n: number }>(
      "select count(*)::int as n from public.ai_usage where household_id = $1",
      [householdId],
    )
  )[0]!.n;

/** Bulk: these photos chosen from the library, all read (each has its mark in the tray), the counter right. */
export async function startBatch(page: Page, sizes: readonly PhotoSize[], ready = sizes.length) {
  await openBulk(page);
  await choosePhotos(page, sizes);
  await expect(page.getByTestId("capture-count")).toContainText(`${sizes.length}/20`);
  await expect(page.getByTestId("capture-tray").locator('li[data-status="ready"]')).toHaveCount(
    ready,
    { timeout: 45_000 },
  );
}
export async function toWorkspace(page: Page) {
  await page.getByTestId("capture-review").click();
  await expect(page.getByTestId("workspace")).toBeVisible();
}
export const stepper = (page: Page, n: number) =>
  workspaceRow(page, n).getByRole("group", { name: `Bottles for photo ${n}` });
export const quantityOf = (page: Page, n: number) => stepper(page, n).locator("output");
export const approveSwitch = (page: Page, n: number) =>
  workspaceRow(page, n).getByRole("switch", { name: `Photo ${n} is right` });
/** Sets the row's number of bottles with its stepper, one tap at a time. */
export async function setQuantity(page: Page, n: number, quantity: number) {
  const now = Number(await quantityOf(page, n).textContent());
  for (let i = now; i < quantity; i++)
    await stepper(page, n).getByRole("button", { name: "One more" }).click();
  for (let i = now; i > quantity; i--)
    await stepper(page, n).getByRole("button", { name: "One fewer" }).click();
  await expect(quantityOf(page, n)).toHaveText(String(quantity));
}
/** Approves photo `n` on its row; with `quantity`, says first how many bottles it stands for. */
export async function approve(page: Page, n: number, quantity?: number) {
  if (quantity !== undefined) await setQuantity(page, n, quantity);
  await approveSwitch(page, n).click();
  await expect(approveSwitch(page, n)).toHaveAttribute("aria-checked", "true");
}
/** "Add N reviewed bottles", the place they go to, and the yes. */
export async function addReviewed(page: Page, place: string | RegExp) {
  await page.getByTestId("workspace-add-reviewed").click();
  const confirm = page.getByTestId("workspace-confirm");
  await expect(confirm).toBeVisible();
  await confirm.getByRole("radio", { name: place }).click();
  await expect(confirm.getByRole("radio", { name: place })).toHaveAttribute("aria-checked", "true");
  await page.getByTestId("workspace-confirm-add").click();
}
/** The row's "more" menu. */
export async function openMenu(page: Page, n: number) {
  await workspaceRow(page, n)
    .getByRole("button", { name: `More for photo ${n}` })
    .click();
  const menu = page.getByTestId("workspace-menu");
  await expect(menu).toBeVisible();
  return menu;
}
/** Merges photo `n` into the earlier photo it reads the same as (asked first, then yes). */
export async function merge(page: Page, n: number) {
  await workspaceRow(page, n).getByTestId("row-merge").click();
  const sheet = page.getByTestId("workspace-merge");
  await sheet.getByRole("button", { name: /^Yes, \d+ bottles of this wine$/ }).click();
  await expect(workspaceRow(page, n)).toHaveAttribute("data-status", "merged");
}
/** The two big numbers of the completion screen: wines and bottles. */
export async function completionNumbers(page: Page) {
  const numbers = page.getByTestId("series-summary").locator("dl").first().locator("dd");
  await expect(numbers).toHaveCount(2);
  const [wines, bottles] = await numbers.allTextContents();
  return { wines: Number(wines), bottles: Number(bottles) };
}

export interface StoredItem {
  n: number;
  status: string;
  reviewed: boolean;
  quantity: number;
}
export interface StoredBatch {
  /** every field of the session record except its items, as stored (empty: the database is there, without a batch) */
  record: Record<string, unknown>;
  items: StoredItem[];
  photos: number;
}
/**
 * The batch as this device keeps it (IndexedDB `cellr-scan`): null when the scanner has no database. Never creates
 * the scanner's database by looking.
 */
export const storedBatch = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<StoredBatch | null>((resolve) => {
        const req = indexedDB.open("cellr-scan");
        req.onerror = () => resolve(null);
        req.onsuccess = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains("sessions")) {
            db.close();
            indexedDB.deleteDatabase("cellr-scan");
            return resolve(null);
          }
          const tx = db.transaction(["sessions", "photos"], "readonly");
          const sessions = tx.objectStore("sessions").getAll();
          const photos = tx.objectStore("photos").count();
          tx.oncomplete = () => {
            db.close();
            const record = sessions.result[0] as
              (Record<string, unknown> & { queue: { items: StoredItem[] } }) | undefined;
            if (!record) return resolve({ record: {}, items: [], photos: photos.result });
            const { queue, ...rest } = record;
            resolve({
              record: rest,
              items: queue.items.map((i) => ({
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

/** What of a batch is left on this device: "nothing", or how many photos' records and files. */
export const leftOnDevice = async (page: Page) => {
  const stored = await storedBatch(page);
  return stored === null || (stored.items.length === 0 && stored.photos === 0)
    ? "nothing"
    : { items: stored.items.length, photos: stored.photos };
};
