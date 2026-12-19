import { expect, test, type Page } from "@playwright/test";
import { apiClient, arrive, sql, STACK } from "./helpers";
import { programModel, wineLabel, type PhotoSize } from "./scan-helpers";
import {
  addReviewed,
  approve,
  startBatch,
  toWorkspace,
  uniqueSize,
  type ApiRequest,
  type Call,
} from "./scanner2-kit";

/**
 * AI profiles for the wines of a batch (Scanner 2.0, hardening sprint A.1): the section on the batch's last screen
 * (features/scan/bulk-profiles.tsx). What exists is taken over for free; what is missing is written one at a time;
 * up to five by itself, more only after one tap; the hourly limit stops it and says so; nothing is paid for twice.
 *
 * The model is the local stack's programmed one: a wine's profile request is told apart by a word only that wine's
 * name has, and every call is counted there. No real model is asked, so nothing here says what a profile costs.
 */

const PROFILE = {
  summary: "A ripe, structured wine with plenty of life ahead.",
  style: "Full-bodied red",
  grapes: ["Merlot", "Cabernet Franc"],
  tasting: "Plum, cedar and a little graphite.",
  serving_temp_min_c: 16,
  serving_temp_max_c: 18,
  decant_minutes: 45,
  abv_percent: 13.5,
  pairings: ["Roast lamb", "Hard cheese"],
  aging: "Should keep improving for another ten years.",
  body: 4,
  tannin: 4,
  sweetness: 1,
  acidity: 3,
  flavors: [
    { group: "black_fruit", notes: ["Plum", "Blackcurrant"] },
    { group: "oak", notes: ["Cedar"] },
  ],
  pairing_kinds: ["lamb", "cheese"],
  drink_from_year: 2022,
  drink_until_year: 2040,
  country_code: "FR",
  region: "Bordeaux",
  appellation: "Pauillac",
  confidence: "medium",
  evidence: "producer",
  sources: [],
};

interface Wine {
  /** a word only this wine's name has: how the programmed model knows its profile request, and counts it */
  word: string;
  producer: string;
  name: string;
  id: string;
  size: PhotoSize;
}

/** What the model reads on this wine's label. */
const labelOf = (wine: Wine) =>
  wineLabel({
    producer: wine.producer,
    wine_name: wine.name,
    vintage: 2018,
    region: "Bordeaux",
    appellation: "Bordeaux",
    text_seen: `${wine.producer} ${wine.name} 2018`.toUpperCase(),
  });

const letters = () =>
  Array.from({ length: 9 }, () => String.fromCharCode(97 + Math.floor(Math.random() * 26))).join(
    "",
  );

/** A wine of the household's own with a label photo that reads as it, and a profile programmed for it. */
async function makeWine(call: Call, plan: { delayMs?: number; status?: number } = {}) {
  // names nothing like each other's: wines that look alike are offered as a choice, and these are approved in a row
  const word = `Q${letters()}`;
  const wine: Wine = {
    word,
    id: "",
    producer: `${letters()} ${letters()}`.replace(/^./, (l) => l.toUpperCase()),
    name: word,
    size: await uniqueSize(),
  };
  const made = await call<{ id: string }>(
    "post",
    "/wines",
    {
      producer: wine.producer,
      name: wine.name,
      type: "red",
      countryCode: "FR",
      region: "Bordeaux",
    },
    201,
  );
  wine.id = made.body.id;
  await programModel(wine.size, { content: labelOf(wine) });
  const res = await fetch(`${STACK}/__test/openai`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ match: word, content: PROFILE, ...plan }),
  });
  expect(res.ok).toBe(true);
  return wine;
}

/** How often the model was asked for this wine's profile. */
const profileCalls = async (wine: Wine) =>
  (
    (await (
      await fetch(`${STACK}/__test/openai/calls?match=${encodeURIComponent(wine.word)}`)
    ).json()) as { calls: { images: number }[] }
  ).calls.filter((c) => c.images === 0).length;

/** The household's stored profiles (a row with an answer), by wine name. */
const storedProfiles = async (householdId: string) =>
  (
    await sql<{ name: string }>(
      `select w.name from public.vintage_insights i
         join public.wine_vintages v on v.id = i.vintage_id
         join public.wines w on w.id = v.wine_id
        where i.household_id = $1 and i.output is not null
        order by w.name`,
      [householdId],
    )
  ).map((r) => r.name);

async function person(page: Page, request: ApiRequest, who: string) {
  const { email, householdId } = await arrive(page, who);
  const { call } = await apiClient(request, email);
  await call("post", "/storage", { label: "Wine fridge", kind: "fridge", rows: 4, cols: 5 }, 201);
  return { email, householdId, call };
}

/** What the page asks about profiles: the free look (PATCH) and the paid writing (POST), in the order sent. */
function watchProfiles(page: Page) {
  const sent: ("reuse" | "write")[] = [];
  let open = 0;
  let most = 0;
  const isInsight = (url: string) => /\/api\/v1\/cellar\/[0-9a-f-]{36}\/insight$/.test(url);
  page.on("request", (r) => {
    if (!isInsight(r.url())) return;
    if (r.method() === "PATCH") sent.push("reuse");
    if (r.method() === "POST") {
      sent.push("write");
      open += 1;
      most = Math.max(most, open);
    }
  });
  const end = (r: { url(): string; method(): string }) => {
    if (isInsight(r.url()) && r.method() === "POST") open -= 1;
  };
  page.on("requestfinished", end);
  page.on("requestfailed", end);
  return {
    sent,
    writes: () => sent.filter((s) => s === "write").length,
    /** the most paid requests that were on their way at the same moment */
    atOnce: () => most,
  };
}

/** A batch of these photos, every one approved and added to the fridge: the batch's last screen. */
async function addBatch(page: Page, wines: readonly Wine[]) {
  await startBatch(
    page,
    wines.map((w) => w.size),
  );
  await toWorkspace(page);
  for (let n = 1; n <= wines.length; n++) await approve(page, n);
  await addReviewed(page, /Wine fridge/);
  await expect(page.getByTestId("series-summary")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("bulk-profiles")).toBeVisible();
}

const section = (page: Page) => page.getByTestId("bulk-profiles");
const status = (page: Page) => page.getByTestId("bulk-profiles-status");
const rows = (page: Page, state?: string) =>
  section(page).locator(
    `[data-testid="bulk-profile-row"]${state ? `[data-state="${state}"]` : ""}`,
  );

test.describe("Bulk Scan: profiles of the wines just added", () => {
  test("three wines: the profile that exists is taken over for free, the missing ones are written one at a time, and a wine photographed twice is written once", async ({
    page,
    request,
  }) => {
    test.slow();
    const { householdId, call } = await person(page, request, "prthree");
    const a = await makeWine(call);
    const b = await makeWine(call);
    const c = await makeWine(call);
    // The third wine has its profile already (a bottle was in the cellar, and its profile was asked for there).
    await call("post", "/bottles", { wineId: c.id, year: 2018, quantity: 1 }, 201);
    const [vintageC] = await sql<{ id: string }>(
      "select id from public.wine_vintages where wine_id = $1",
      [c.id],
    );
    await call("post", `/cellar/${vintageC!.id}/insight`, undefined, 200);
    expect(await profileCalls(c)).toBe(1);
    expect(await storedProfiles(householdId)).toEqual([c.name]);

    const asked = watchProfiles(page);
    // photo 4 is the first wine again, with a size of its own (another photo of the same label)
    const again: Wine = { ...a, size: await uniqueSize() };
    await programModel(again.size, { content: labelOf(a) });
    await addBatch(page, [a, b, c, again]);

    // one line per wine, not per photo
    await expect(rows(page)).toHaveCount(3);
    await expect(status(page)).toHaveText("All 3 wines have their profile.", { timeout: 60_000 });
    await expect(rows(page, "available")).toHaveCount(3);
    await page.screenshot({
      path: `test-results/shots/scanner2-profiles-ready-${test.info().project.name}.png`,
      fullPage: true,
    });
    // nothing left to ask for
    await expect(page.getByTestId("bulk-profiles-write")).toHaveCount(0);
    await expect(page.getByTestId("bulk-profiles-retry")).toHaveCount(0);

    // One model call per wine that had none; none for the wine that had one; one for the wine on two photos.
    expect(await profileCalls(a)).toBe(1);
    expect(await profileCalls(b)).toBe(1);
    expect(await profileCalls(c)).toBe(1);
    expect(asked.writes()).toBe(2);
    expect(asked.atOnce()).toBe(1);
    // the free look came first for every wine, before anything was paid for
    expect(asked.sent.slice(0, 3)).toEqual(["reuse", "reuse", "reuse"]);
    expect(asked.sent.indexOf("write")).toBeGreaterThanOrEqual(3);
    expect(await storedProfiles(householdId)).toEqual([a.name, b.name, c.name].sort());
  });

  test("six wines without a profile: nothing is asked of the model until 'Write 6 profiles' is tapped, then each is written once", async ({
    page,
    request,
  }) => {
    test.setTimeout(240_000);
    const { householdId, call } = await person(page, request, "prsix");
    const wines: Wine[] = [];
    for (let i = 0; i < 6; i++) wines.push(await makeWine(call));
    const asked = watchProfiles(page);
    await addBatch(page, wines);

    await expect(rows(page)).toHaveCount(6);
    await expect(status(page)).toHaveText("0 of 6 wines have a profile.", { timeout: 30_000 });
    await expect(page.getByTestId("bulk-profiles-ask")).toHaveText(
      "6 wines have no profile yet. Having one written is an AI request that counts toward your hourly limit.",
    );
    const write = page.getByTestId("bulk-profiles-write");
    await expect(write).toHaveText("Write 6 profiles");
    await page.screenshot({
      path: `test-results/shots/scanner2-profiles-ask-${test.info().project.name}.png`,
      fullPage: true,
    });
    // Left alone, nothing paid is sent: the free look only.
    await page.waitForTimeout(3000);
    expect(asked.writes()).toBe(0);
    expect(asked.sent.filter((s) => s === "reuse")).toHaveLength(6);
    for (const w of wines) expect(await profileCalls(w)).toBe(0);
    expect(await storedProfiles(householdId)).toEqual([]);

    await write.click();
    await expect(status(page)).toHaveText("All 6 wines have their profile.", { timeout: 120_000 });
    for (const w of wines) expect(await profileCalls(w), w.name).toBe(1);
    expect(asked.writes()).toBe(6);
    expect(asked.atOnce()).toBe(1);
    expect(await storedProfiles(householdId)).toEqual(wines.map((w) => w.name).sort());
  });

  test("the hourly limit: it stops, says so, pays for nothing, and the wines are still in the cellar", async ({
    page,
    request,
  }) => {
    test.slow();
    const { email, householdId, call } = await person(page, request, "prlimit");
    const a = await makeWine(call);
    const b = await makeWine(call);
    // this hour's profiles are used up
    const [user] = await sql<{ id: string }>("select id from auth.users where email = $1", [email]);
    await sql(
      "insert into private.rate_events (user_id, bucket) select $1, 'app:insights' from generate_series(1, 40)",
      [user!.id],
    );
    const asked = watchProfiles(page);
    await addBatch(page, [a, b]);
    await expect(status(page)).toHaveText(
      "Your hourly limit for profiles is reached. The rest can be written later.",
      { timeout: 30_000 },
    );
    await page.screenshot({
      path: `test-results/shots/scanner2-profiles-limit-${test.info().project.name}.png`,
      fullPage: true,
    });
    await expect(section(page)).toContainText(
      "You can always have a profile written later, on the wine's page.",
    );
    // it stopped at the first refusal: the second wine was not even tried
    expect(asked.writes()).toBe(1);
    await page.waitForTimeout(2000);
    expect(asked.writes()).toBe(1);
    expect(await profileCalls(a)).toBe(0);
    expect(await profileCalls(b)).toBe(0);
    expect(await storedProfiles(householdId)).toEqual([]);
    await expect(page.getByTestId("bulk-profiles-retry")).toBeVisible();
    expect(
      (
        await sql<{ n: number }>(
          "select count(*)::int as n from public.bottles where household_id = $1",
          [householdId],
        )
      )[0]!.n,
    ).toBe(2);
  });

  test("leaving while a profile is being written and coming back: it is found, not written a second time", async ({
    page,
    request,
  }) => {
    test.slow();
    const { householdId, call } = await person(page, request, "prleave");
    const a = await makeWine(call);
    // the second wine's profile takes a while: the person is gone before it is answered
    const b = await makeWine(call, { delayMs: 4000 });
    const asked = watchProfiles(page);
    await addBatch(page, [a, b]);
    await expect(rows(page, "available")).toHaveCount(1, { timeout: 30_000 });
    await expect.poll(() => profileCalls(b), { timeout: 30_000 }).toBe(1);
    expect(asked.writes()).toBe(2);

    // Away, to another screen of the app, until the server has the profile.
    await page.goto("/profile");
    await expect.poll(() => storedProfiles(householdId), { timeout: 30_000 }).toHaveLength(2);

    // Back on the batch's last screen: both are ready, by the free look alone.
    await page.goto("/scan");
    await expect(page.getByTestId("shutter")).toBeVisible();
    await page.waitForLoadState("networkidle");
    await page.getByRole("radio", { name: "Bulk" }).click();
    await page.getByTestId("capture-review").click();
    await page.getByTestId("workspace-summary").click();
    await expect(page.getByTestId("series-summary")).toBeVisible();
    await expect(status(page)).toHaveText("All 2 wines have their profile.", { timeout: 30_000 });
    await page.waitForTimeout(1500);
    expect(asked.writes()).toBe(2);
    expect(await profileCalls(a)).toBe(1);
    expect(await profileCalls(b)).toBe(1);

    // And once more after a reload: still nothing paid.
    await page.reload();
    await page.getByRole("radio", { name: "Bulk" }).click();
    await page.getByTestId("capture-review").click();
    await page.getByTestId("workspace-summary").click();
    await expect(status(page)).toHaveText("All 2 wines have their profile.", { timeout: 30_000 });
    expect(asked.writes()).toBe(2);
    expect(await profileCalls(a)).toBe(1);
    expect(await profileCalls(b)).toBe(1);
  });
});
