import { expect, test, type Page } from "@playwright/test";
import {
  apiClient,
  arrive,
  audit,
  makeJpeg,
  messagesGone,
  settled,
  sql,
  STACK,
  chooseFile,
} from "./helpers";
import { uniqueSize } from "./photo-size";
import { addFromReview } from "./scan-helpers";

const shot = (name: string) => `test-results/shots/${name}.png`;
const project = () => test.info().project.name;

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
  text_seen: "CHATEAU MARGAUX PAVILLON ROUGE 2015",
  confidence: { producer: "high", wine_name: "high", vintage: "high" },
  ...over,
});

async function program(
  size: { width: number; height: number },
  plan: { content?: unknown; sequence?: unknown[]; status?: number },
) {
  const res = await fetch(`${STACK}/__test/openai`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...size, ...plan }),
  });
  expect(res.ok).toBe(true);
}

async function furnish(page: Page, request: Parameters<typeof apiClient>[0], who: string) {
  const { email, householdId } = await arrive(page, who);
  const { call } = await apiClient(request, email);
  await call("post", "/storage", { label: "Wine fridge", kind: "fridge", rows: 3, cols: 4 }, 201);
  return { email, householdId, call };
}

/** Takes a photo: the first file chooser on the page is the camera one. */
const takePhoto = async (page: Page, photo: Buffer, name = "IMG_0001.jpg") =>
  chooseFile(page.locator('input[type="file"]').first(), {
    name,
    mimeType: "image/jpeg",
    buffer: photo,
  });

test.describe("scanning a label", () => {
  test("a wine you already have: we find it, you say how many and where, and the photo goes with the bottles", async ({
    page,
    request,
  }) => {
    const { householdId, call } = await furnish(page, request, "scanfound");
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
    const size = await uniqueSize();
    await program(size, { content: label({ producer: "CHATEAU MARGAUX" }) });

    await page.goto("/scan");
    await expect(page.getByRole("heading", { level: 1, name: "Scan a label" })).toBeVisible();
    await expect(page.getByText(/sent to our AI partner/)).toBeVisible();
    await page.screenshot({ path: shot(`scan-capture-${project()}`), fullPage: true });

    await takePhoto(page, await makeJpeg(page, { ...size, exif: true, words: "Margaux" }));
    await expect(page.getByRole("heading", { name: "We found it" })).toBeVisible();
    await expect(page.getByText("Pavillon Rouge", { exact: true })).toBeVisible();
    await expect(page.getByRole("img", { name: "Your photo of the label" })).toBeVisible();
    await page.screenshot({ path: shot(`scan-found-${project()}`), fullPage: true });

    // One screen: the wine, its vintage (read off the label, filled in already) and the bottles, with one button.
    await expect(page.getByLabel("Vintage")).toHaveValue("2015");
    await expect(page.getByTestId("scan-candidate")).toContainText("2015");
    await expect(page.getByRole("button", { name: "Yes, add bottles" })).toHaveCount(0);
    await page.getByRole("button", { name: "One more" }).click();
    await page.getByRole("button", { name: "Add 2 bottles" }).click();
    await expect(page.getByText(/2 bottles of Château Margaux Pavillon Rouge 2015/)).toBeVisible();
    await expect(page.getByText("In Wine fridge.")).toBeVisible();
    // The last step is the AI analysis: it ran by itself, so the card is there (written or, as here, offered again).
    await expect(page.getByTestId("added-profile")).toBeVisible();

    // The bottles carry the photo that was taken.
    const rows = await sql<{ n: string; images: string }>(
      `select count(*) as n, count(distinct front_image_id) as images from public.bottles
        where household_id = $1 and front_image_id is not null`,
      [householdId],
    );
    expect(rows[0]).toEqual({ n: "2", images: "1" });

    // …and it shows in the cellar.
    await page.goto("/cellar");
    await expect(page.locator("article img")).toHaveAttribute(
      "src",
      /\/api\/v1\/images\/[0-9a-f-]+\?size=thumb/,
    );
  });

  test("a new wine: what was read is filled in for you to check, and the kind of wine is never guessed", async ({
    page,
    request,
  }) => {
    const { householdId } = await furnish(page, request, "scannew");
    const size = await uniqueSize();
    await program(size, {
      content: label({
        producer: "Bollinger",
        wine_name: "Special Cuvée",
        vintage: null,
        non_vintage: true,
        wine_type: null,
        country_code: "FR",
        region: "Champagne",
        confidence: { producer: "high", wine_name: "medium", vintage: "low" },
      }),
    });
    await page.goto("/scan");
    await takePhoto(page, await makeJpeg(page, size));
    await expect(page.getByRole("heading", { name: "A new wine" })).toBeVisible();
    await expect(
      page.getByText("Parts of this label were hard to read. Please check the details."),
    ).toBeVisible();
    await expect(
      page.getByText("We couldn’t tell the kind of wine from the label. Choose it below."),
    ).toBeVisible();
    await expect(page.getByLabel("Producer")).toHaveValue("Bollinger");
    await expect(page.getByLabel("Wine name")).toHaveValue("Special Cuvée");
    await expect(page.getByLabel("Country")).toHaveValue("FR");
    await expect(page.getByLabel("Region")).toHaveValue("Champagne");
    await page.screenshot({ path: shot(`scan-new-${project()}`), fullPage: true });

    // Non-vintage was read off the label: the vintage, on the same screen, starts as "NV".
    await expect(page.getByRole("button", { name: "NV", exact: true })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    // The colour or style was not clear from the label, so nothing is added until it is chosen.
    let posted = 0;
    page.on("request", (r) => {
      if (r.method() === "POST" && /\/api\/v1\/(wines|bottles)$/.test(r.url())) posted += 1;
    });
    await page.getByRole("button", { name: "Add 1 bottle" }).click();
    await expect(page.getByTestId("scan-review-error")).toHaveText(
      "Which kind of wine is it? Choose one above.",
    );
    expect(posted).toBe(0);
    await page.getByRole("button", { name: "Sparkling" }).click();
    await addFromReview(page.getByRole("button", { name: "Add 1 bottle" }));
    await expect(page.getByText(/1 bottle of Bollinger Special Cuvée NV/)).toBeVisible();

    const [wine] = await sql<{
      name: string;
      wine_type: string;
      country_code: string;
      region: string;
    }>(
      `select w.name, w.wine_type, w.country_code, w.region from public.wines w
         join public.wine_vintages v on v.wine_id = w.id
         join public.bottles b on b.vintage_id = v.id where b.household_id = $1`,
      [householdId],
    );
    expect(wine).toEqual({
      name: "Special Cuvée",
      wine_type: "sparkling",
      country_code: "FR",
      region: "Champagne",
    });
  });

  test("when it is unsure it shows the wines it could be, and 'none of these' leads to a new wine", async ({
    page,
    request,
  }) => {
    const { call, householdId } = await furnish(page, request, "scanchoose");
    // One name in two colours, and another producer's wine of that very name: never offered for this label.
    for (const [producer, type] of [
      ["Château Margaux", "red"],
      ["Château Margaux", "white"],
      ["Domaine Lointain", "red"],
    ] as const)
      await call("post", "/wines", { producer, name: "Pavillon", type, countryCode: "FR" }, 201);
    const size = await uniqueSize();
    await program(size, {
      content: label({ wine_name: "Pavillon", appellation: null, region: null, wine_type: null }),
    });
    await page.goto("/scan");
    await takePhoto(page, await makeJpeg(page, size));
    await expect(page.getByRole("heading", { name: "Is it one of these?" })).toBeVisible();
    const candidates = page.getByTestId("scan-candidate");
    await expect(candidates).toHaveCount(2);
    const red = candidates.filter({ hasText: "Red" }).getByRole("button");
    const white = candidates.filter({ hasText: "White" }).getByRole("button");
    await expect(red).toBeVisible();
    await expect(white).toBeVisible();
    await page.screenshot({ path: shot(`scan-choose-${project()}`), fullPage: true });

    // The colour was not read: none is chosen for the person, and nothing is added until one is.
    await expect(page.locator('[data-testid="scan-candidate"][data-selected="true"]')).toHaveCount(
      0,
    );
    await page.getByLabel("Vintage").fill("2014");
    await page.getByRole("button", { name: "Add 1 bottle" }).click();
    await expect(page.getByTestId("scan-review-error")).toHaveText(
      "Choose which wine it is first, or add it as a new wine.",
    );

    // Choosing, changing the mind, trying a new wine: all on this screen, and the vintage stays as typed.
    await white.click();
    await expect(page.getByTestId("scan-review-error")).toHaveCount(0);
    await red.click();
    await expect(
      page.locator('[data-testid="scan-candidate"][data-selected="true"]'),
    ).toContainText("Red");
    await page.getByRole("button", { name: "None of these: it is a new wine" }).click();
    await expect(page.getByTestId("scan-review-new")).toBeVisible();
    await expect(page.getByLabel("Producer")).toHaveValue("Château Margaux");
    await white.click();
    await expect(page.getByTestId("scan-review-new")).toHaveCount(0);
    await expect(page.getByLabel("Vintage")).toHaveValue("2014");
    await page.getByRole("button", { name: "Add 1 bottle" }).click();
    await expect(page.getByText(/1 bottle of Château Margaux Pavillon 2014/)).toBeVisible();
    // No wine was made on the way.
    const [made] = await sql<{ n: number }>(
      "select count(*)::int as n from public.wines where owner_household_id = $1",
      [householdId],
    );
    expect(made!.n).toBe(3);
  });

  test("a grape without a kind on the label: the kind is suggested, says so, and can be changed", async ({
    page,
    request,
  }) => {
    await furnish(page, request, "scangrape");
    const size = await uniqueSize();
    await program(size, {
      content: label({
        producer: "Domaine des Essais",
        wine_name: "Chardonnay",
        wine_type: null,
        region: null,
        appellation: null,
        grapes: ["Chardonnay"],
      }),
    });
    await page.goto("/scan");
    await takePhoto(page, await makeJpeg(page, size));
    await expect(page.getByTestId("scan-review-new")).toBeVisible();
    await expect(page.getByTestId("scan-type-note")).toContainText("we suggest: White");
    const source = page.locator('[data-testid="field-source"][data-field="type"]');
    await expect(source).toHaveAttribute("data-source", "suggested");
    const kinds = page.getByRole("group", { name: "Colour or style" });
    await expect(kinds.getByRole("button", { name: "White" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await kinds.getByRole("button", { name: "Red" }).click();
    await expect(source).toHaveCount(0);
  });

  test("when the AI is down the photo is still kept and the form is waiting beside it", async ({
    page,
    request,
  }) => {
    const { householdId } = await furnish(page, request, "scandown");
    const size = await uniqueSize();
    await program(size, { status: 500 });
    await page.goto("/scan");
    await takePhoto(page, await makeJpeg(page, size));
    await expect(page.getByRole("heading", { name: "Fill it in yourself" })).toBeVisible();
    await expect(
      page.getByText(/We couldn’t read this label just now\. Your photo is saved/),
    ).toBeVisible();
    await expect(page.getByRole("img", { name: "Your photo of the label" })).toBeVisible();
    await expect(page.getByLabel("Producer")).toHaveValue("");
    await page.screenshot({ path: shot(`scan-down-${project()}`), fullPage: true });

    await page.getByLabel("Producer").fill("Domaine Test");
    await page.getByLabel("Wine name").fill("Cuvée Maison");
    await page
      .getByRole("group", { name: "Colour or style" })
      .getByRole("button", { name: "Red" })
      .click();
    await page.getByLabel("Vintage").fill("2020");
    await page.getByRole("button", { name: "Add 1 bottle" }).click();
    await expect(page.getByText(/1 bottle of Domaine Test Cuvée Maison 2020/)).toBeVisible();
    // Typed by hand, and still wearing the photo that was taken.
    const [row] = await sql<{ photo: boolean }>(
      "select front_image_id is not null as photo from public.bottles where household_id = $1",
      [householdId],
    );
    expect(row!.photo).toBe(true);
  });

  test("a picture that is not a label is said so; 'try another photo' starts again", async ({
    page,
    request,
  }) => {
    await furnish(page, request, "scannot");
    const size = await uniqueSize();
    await program(size, {
      content: label({ is_wine_label: false, producer: null, wine_name: null }),
    });
    await page.goto("/scan");
    await takePhoto(page, await makeJpeg(page, size));
    await expect(page.getByText(/That doesn’t look like a wine label/)).toBeVisible();
    await page.getByRole("button", { name: "Try another photo" }).click();
    await expect(page.getByRole("button", { name: /Take a photo/ })).toBeVisible();
    await expect(page.getByText(/That doesn’t look like a wine label/)).toBeHidden();
  });

  test("a dropped connection keeps the photo: 'try again' sends the same one", async ({
    page,
    request,
  }) => {
    await furnish(page, request, "scannet");
    const size = await uniqueSize();
    await program(size, { content: label() });
    await page.goto("/scan");
    let dropped = false;
    await page.route("**/api/v1/scans", async (route) => {
      if (!dropped) {
        dropped = true;
        return route.abort("connectionreset");
      }
      return route.continue();
    });
    await takePhoto(page, await makeJpeg(page, size));
    await expect(page.getByText(/No connection\. Your photo is still here/)).toBeVisible();
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByRole("heading", { name: "A new wine" })).toBeVisible();
    expect(dropped).toBe(true);
  });

  test("something that is not a picture is explained before anything is sent", async ({
    page,
    request,
  }) => {
    await furnish(page, request, "scannope");
    let sent = 0;
    await page.route("**/api/v1/scans", (route) => {
      sent += 1;
      return route.continue();
    });
    await page.goto("/scan");
    await chooseFile(page.locator('input[type="file"]').first(), {
      name: "notes.jpg",
      mimeType: "image/jpeg",
      buffer: Buffer.from("just some words"),
    });
    await expect(page.getByText("We couldn’t open that photo. Try another one.")).toBeVisible();
    expect(sent).toBe(0);
  });

  test("a big phone photo is shrunk on the phone, and what the camera wrote into it never leaves", async ({
    page,
    request,
  }) => {
    const { householdId } = await furnish(page, request, "scanbig");
    // 4000 × 3000 becomes 1600 × 1200 before it is sent: that is the size the fake model is asked about.
    await program({ width: 1600, height: 1200 }, { content: label() });
    await page.goto("/scan");
    await takePhoto(page, await makeJpeg(page, { width: 4000, height: 3000, exif: true }));
    await expect(page.getByRole("heading", { name: "A new wine" })).toBeVisible();
    const [image] = await sql<{ width: number; height: number }>(
      "select width, height from public.bottle_images where household_id = $1",
      [householdId],
    );
    expect(image).toEqual({ width: 1600, height: 1200 });
  });

  test("the scan screens are accessible in both themes", async ({ page, request }) => {
    const { call } = await furnish(page, request, "scana11y");
    await call(
      "post",
      "/wines",
      { producer: "Château Margaux", name: "Pavillon Rouge", type: "red", countryCode: "FR" },
      201,
    );
    await page.goto("/scan");
    for (const scheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await expect.poll(() => audit(page)).toEqual([]);
    }
    const size = await uniqueSize();
    await program(size, { content: label() });
    await takePhoto(page, await makeJpeg(page, size));
    await expect(page.getByRole("heading", { name: "We found it" })).toBeVisible();
    for (const scheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await expect.poll(() => audit(page)).toEqual([]);
    }
    await page.getByRole("button", { name: "Not this one" }).click();
    await expect(page.getByTestId("scan-review-new")).toBeVisible();
    for (const scheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await expect.poll(() => audit(page)).toEqual([]);
    }
  });
});

test.describe("several bottles in a row", () => {
  test("photos are read in the background while you go on; each is added in turn, and the next one opens by itself", async ({
    page,
    request,
  }) => {
    const { householdId, call } = await furnish(page, request, "series");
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
    const first = await uniqueSize();
    const second = await uniqueSize();
    await program(first, { content: label() });
    await program(second, { content: label({ vintage: 2016 }) });

    await page.goto("/scan");
    await page.waitForLoadState("networkidle");
    await page.getByRole("radio", { name: "Bulk" }).click();
    // Two photos picked from the library at once: they ride along in the tray while the camera stays open.
    await chooseFile(page.locator('input[type="file"]:not([capture])'), [
      { name: "a.jpg", mimeType: "image/jpeg", buffer: await makeJpeg(page, first) },
      { name: "b.jpg", mimeType: "image/jpeg", buffer: await makeJpeg(page, second) },
    ]);
    const captureTray = page.getByTestId("capture-tray");
    await expect(captureTray.locator('li[data-status="ready"]')).toHaveCount(2, {
      timeout: 15_000,
    });
    await expect(page.getByTestId("capture-count")).toContainText("2/20");
    await page.screenshot({ path: shot(`series-tray-${project()}`), fullPage: true });
    await page.getByTestId("capture-review").click();
    const tray = page.getByTestId("series");
    await expect(tray.locator('li[data-status="ready"]')).toHaveCount(2);
    await expect(page.getByTestId("series-counts")).toHaveText(/To review\s*2/);
    await page.screenshot({ path: shot(`series-workspace-${project()}`), fullPage: true });

    // A sure match: it opens on the same one-screen review, with the wine chosen and the bottles to add.
    await tray.getByTestId("row-open").first().click();
    await expect(page.getByTestId("batch-position")).toContainText("Photo 1 · 2 left to review");
    await page.getByRole("button", { name: "Confirm & next" }).click();
    await expect(
      page.getByText(/Added 1 bottle of Château Margaux Pavillon Rouge/).first(),
    ).toBeVisible();

    // Straight on to the next photo, without going back first.
    await expect(page.getByTestId("batch-position")).toContainText("Photo 2 · 1 left to review");
    await expect(page.getByTestId("workspace")).toHaveCount(0);
    await page.getByRole("button", { name: "Confirm & finish" }).click();
    // Nothing is left: what the batch came to (one wine, two vintages of it, two bottles).
    const summary = page.getByTestId("series-summary");
    await expect(summary).toContainText("In your cellar");
    await expect(summary).toContainText("1 wine, 2 bottles, from one batch.");
    await expect(summary.getByTestId("done-skipped")).toContainText("0");
    await expect(summary.getByTestId("done-failed")).toContainText("0");

    const rows = await sql<{ year: number }>(
      `select v.year from public.bottles b join public.wine_vintages v on v.id = b.vintage_id
        where b.household_id = $1 order by v.year`,
      [householdId],
    );
    expect(rows.map((r) => r.year)).toEqual([2015, 2016]);
    expect(await audit(page)).toEqual([]);
  });
});

test.describe("the same wine, several bottles", () => {
  test("one label is read once; the quantity covers every bottle, each with the photo", async ({
    page,
    request,
  }) => {
    const { householdId, call } = await furnish(page, request, "scansame");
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
    const size = await uniqueSize();
    await program(size, { content: label() });
    let sent = 0;
    await page.route("**/api/v1/scans", (route) => {
      sent += 1;
      return route.continue();
    });
    await page.goto("/scan");
    // "Same wine" is no longer a mode of its own (Scanner 2.0): an ordinary single scan, and the quantity on its
    // review, which starts at one.
    await expect(page.getByRole("radio", { name: "Same wine" })).toHaveCount(0);
    await expect(page.getByRole("radio", { name: "Single" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    await takePhoto(page, await makeJpeg(page, size));
    await expect(page.getByRole("heading", { name: "We found it" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Add 1 bottle" })).toBeVisible();
    await page.getByRole("button", { name: "One more" }).click();
    await page.getByRole("button", { name: "Add 2 bottles" }).click();
    await expect(page.getByText(/2 bottles of Château Margaux Pavillon Rouge/)).toBeVisible();

    expect(sent).toBe(1);
    const rows = await sql<{ bottles: number; vintages: number; photos: number }>(
      `select count(*)::int as bottles, count(distinct vintage_id)::int as vintages,
              count(distinct front_image_id)::int as photos
         from public.bottles where household_id = $1`,
      [householdId],
    );
    expect(rows[0]).toEqual({ bottles: 2, vintages: 1, photos: 1 });
  });
});

test.describe("a batch of different wines", () => {
  test("each photo is read once and checked; a wine added from one photo is found for the next; copies and failures are left to the person", async ({
    page,
    request,
  }) => {
    // Five photos, each also read by the on-device label reader (Sprint S) before it is sent: more work on the
    // phone, which on a busy CI machine can take this long test past the default timeout.
    test.slow();
    const { householdId, call } = await furnish(page, request, "batch");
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
    const tempier = label({
      producer: "Domaine Tempier",
      wine_name: "Bandol",
      vintage: 2019,
      region: "Provence",
      appellation: "Bandol",
      text_seen: "DOMAINE TEMPIER BANDOL 2019",
    });
    const sizes = [await uniqueSize(), await uniqueSize(), await uniqueSize(), await uniqueSize()];
    await program(sizes[0]!, { content: label() });
    await program(sizes[1]!, { content: tempier });
    await program(sizes[2]!, { content: tempier });
    await program(sizes[3]!, { status: 500 });
    let sent = 0;
    await page.route("**/api/v1/scans", (route) => {
      sent += 1;
      return route.continue();
    });

    await page.goto("/scan");
    await page.waitForLoadState("networkidle");
    await page.getByRole("radio", { name: "Bulk" }).click();
    const margaux = await makeJpeg(page, sizes[0]!);
    await chooseFile(page.locator('input[type="file"]:not([capture])'), [
      { name: "a.jpg", mimeType: "image/jpeg", buffer: margaux },
      { name: "b.jpg", mimeType: "image/jpeg", buffer: await makeJpeg(page, sizes[1]!) },
      { name: "c.jpg", mimeType: "image/jpeg", buffer: await makeJpeg(page, sizes[2]!) },
      // The first photo again, by mistake.
      { name: "a-again.jpg", mimeType: "image/jpeg", buffer: margaux },
      { name: "e.jpg", mimeType: "image/jpeg", buffer: await makeJpeg(page, sizes[3]!) },
    ]);
    await expect(page.getByTestId("capture-count")).toContainText("5/20");
    await expect(page.getByTestId("capture-tray").locator('li[data-status="ready"]')).toHaveCount(
      4,
      { timeout: 20_000 },
    );
    await page.getByTestId("capture-review").click();
    const tray = page.getByTestId("series");
    // The workspace groups the photos by where they stand; a photo is found by its number.
    const row = (n: number) => tray.locator(`li[aria-label^="Photo ${n}:"]`);
    await expect(tray.locator('li[data-status="ready"]')).toHaveCount(4);
    await expect(row(4)).toHaveAttribute("data-status", "held");
    await expect(row(4)).toContainText("This is the same photo as photo 1");
    await expect(row(3)).toContainText("Reads as the same wine as photo 2.");
    // The unread one waits for the person: no approval is offered for it, only "Check" and reading it again.
    await expect(row(5)).toHaveAttribute("data-group", "review");
    await expect(row(5).getByTestId("state")).toHaveText("Fill it in yourself");
    await expect(row(5).getByTestId("row-approve")).toHaveCount(0);
    await expect(row(5).getByRole("button", { name: "Check" })).toBeVisible();
    await row(5).getByRole("button", { name: "More for photo 5" }).click();
    await expect(
      page.getByTestId("workspace-menu").getByRole("button", { name: "Read again (1 scan)" }),
    ).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("workspace-menu")).toHaveCount(0);
    // The copy was not sent: four photos, four readings.
    expect(sent).toBe(4);
    await page.screenshot({ path: shot(`batch-${project()}`), fullPage: true });

    // A wine you have: straight to its bottles. A double tap still adds one bottle.
    await row(1).getByTestId("row-open").click();
    await page.getByRole("button", { name: "Confirm & next" }).dblclick();
    await expect(
      page.getByText(/Added 1 bottle of Château Margaux Pavillon Rouge/).first(),
    ).toBeVisible();

    // On by itself to the next one: a new wine, checked and created once.
    await expect(page.getByRole("heading", { name: "A new wine" })).toBeVisible();
    await expect(page.getByLabel("Producer")).toHaveValue("Domaine Tempier");
    await expect(page.getByLabel("Vintage")).toHaveValue("2019");
    await page.getByRole("button", { name: "Confirm & next" }).click();
    await expect(page.getByText(/Added 1 bottle of Domaine Tempier Bandol/).first()).toBeVisible();

    // The second photo of it now finds that wine instead of offering it as new a second time.
    await expect(page.getByRole("heading", { name: "We found it" })).toBeVisible();
    await expect(page.getByTestId("scan-candidate")).toContainText("Bandol");
    await page.getByRole("button", { name: "Confirm & next" }).click();

    // The unread one is left to the person: skipped, nothing added.
    await expect(page.getByRole("heading", { name: "Fill it in yourself" })).toBeVisible();
    await page.getByRole("button", { name: "Skip this photo" }).click();
    // Back in the batch: the held copy is the one photo left, and it is left out too.
    await expect(page.getByTestId("workspace")).toBeVisible();
    await row(4).getByRole("button", { name: "More for photo 4" }).click();
    await page
      .getByTestId("workspace-menu")
      .getByRole("button", { name: "Skip this photo" })
      .click();
    await page.getByTestId("workspace-summary").click();
    const summary = page.getByTestId("series-summary");
    await expect(summary).toContainText("2 wines, 3 bottles, from one batch.");
    await expect(summary.getByTestId("done-skipped")).toContainText("2");
    await expect(summary.getByTestId("done-failed")).toContainText("0");

    const wines = await sql<{ producer: string; bottles: number }>(
      `select p.name as producer, count(b.id)::int as bottles
         from public.bottles b join public.wine_vintages v on v.id = b.vintage_id
         join public.wines w on w.id = v.wine_id join public.producers p on p.id = w.producer_id
        where b.household_id = $1 group by p.name order by p.name`,
      [householdId],
    );
    expect(wines).toEqual([
      { producer: "Château Margaux", bottles: 1 },
      { producer: "Domaine Tempier", bottles: 2 },
    ]);
    const [tempiers] = await sql<{ n: number }>(
      `select count(*)::int as n from public.wines w join public.producers p on p.id = w.producer_id
        where w.owner_household_id = $1 and p.name = 'Domaine Tempier'`,
      [householdId],
    );
    expect(tempiers!.n).toBe(1);
    expect(sent).toBe(4);
    // The audit is of the summary as it stands: drawn, and the last "Added 1 bottle…" message gone. That message
    // leaves about now, and one caught half faded reads as low-contrast text (it is not, at rest). The same goes for
    // the line of a wine whose profile is still being made: it pulses until it is done, so wait for that too.
    await expect(summary.locator(".motion-safe\\:animate-pulse")).toHaveCount(0, {
      timeout: 20_000,
    });
    await settled(summary);
    await messagesGone(page);
    expect(await audit(page)).toEqual([]);
  });

  test("a failed photo is tried again only when asked, and alone; a photo removed while it is read never comes back", async ({
    page,
    request,
  }) => {
    await furnish(page, request, "batchsafe");
    const [first, second] = [await uniqueSize(), await uniqueSize()];
    await program(first, { content: label() });
    await program(second, { content: label({ vintage: 2016 }) });
    let calls = 0;
    await page.route("**/api/v1/scans", async (route) => {
      calls += 1;
      if (calls === 1) return route.abort("connectionreset");
      if (calls === 2) await new Promise((r) => setTimeout(r, 2500));
      return route.continue();
    });
    await page.goto("/scan");
    await page.waitForLoadState("networkidle");
    await page.getByRole("radio", { name: "Bulk" }).click();
    const library = page.locator('input[type="file"]:not([capture])');
    // While capturing, the photos are in the tray over the viewfinder; the list with its buttons is the workspace.
    const captureTray = page.getByTestId("capture-tray");
    const tray = page.getByTestId("series");

    await chooseFile(library, {
      name: "a.jpg",
      mimeType: "image/jpeg",
      buffer: await makeJpeg(page, first),
    });
    await expect(captureTray.locator('li[data-status="failed"]')).toHaveCount(1);
    await expect(captureTray.getByRole("button", { name: "Photo 1: not read" })).toBeVisible();

    await chooseFile(library, {
      name: "b.jpg",
      mimeType: "image/jpeg",
      buffer: await makeJpeg(page, second),
    });
    await expect(captureTray.locator('li[data-status="reading"]')).toHaveCount(1);
    // Taken out while it is being read: from the tray, where a photo is opened to remove it.
    await captureTray.getByRole("button", { name: /^Photo 2:/ }).click();
    await page.getByTestId("tray-photo").getByRole("button", { name: "Remove photo" }).click();
    await expect(captureTray.locator("li")).toHaveCount(1);
    // Its answer arrives after all: ignored.
    await page.waitForTimeout(3000);
    await expect(captureTray.locator("li")).toHaveCount(1);
    expect(calls).toBe(2);

    await page.getByTestId("capture-review").click();
    await expect(tray.locator("li")).toHaveCount(1);
    await expect(tray).toContainText(/No connection/);
    await tray.getByRole("button", { name: "Try again", exact: true }).click();
    await expect(tray.locator('li[data-status="ready"]')).toHaveCount(1);
    expect(calls).toBe(3);
    await page.waitForTimeout(500);
    expect(calls).toBe(3);
  });
});
