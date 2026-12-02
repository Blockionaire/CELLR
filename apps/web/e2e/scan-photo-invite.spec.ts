import { expect, test, type Page } from "@playwright/test";
import { makeBottlePng, publishArt } from "./hero-art";
import {
  apiClient,
  arrive,
  audit,
  chooseFile,
  makeJpeg,
  sql,
  stamp,
  STACK,
  uniqueEmail,
} from "./helpers";

/**
 * Unified Scan, PR 3: on the scan's review, an optional invitation to send 1 to 3 whole-bottle photos for the 2D
 * bottle library. The photos stay on the device until the bottles are saved, and are sent only then, with the
 * explicit yes, to the vintage just added. Adding never waits for them or depends on them.
 *
 * Scanner 2.0: the photos have three named places (front, back, extra view; front first, one is enough) and are sent
 * in that order; the same file chosen twice is refused on the device; advice about a photo never stops it being kept;
 * skipping is one tap. See docs/sprints/scanner-2/PHOTOGRAPHY-LIFECYCLE.md.
 *
 * Sprint A.1: each photo's place is stored, the server knows a photo's content, a try again after a lost answer
 * says "sent", and a waiting contribution can be withdrawn on the wine's page (the last four cases; written with
 * the code and not yet run).
 */

const marker = () => `${test.info().parallelIndex}${stamp()}`;

const label = (over: Record<string, unknown> = {}) => ({
  is_wine_label: true,
  producer: "x",
  wine_name: "y",
  vintage: 2021,
  non_vintage: false,
  wine_type: "red",
  country_code: "FR",
  region: null,
  appellation: null,
  grapes: [],
  abv_percent: null,
  volume_ml: 750,
  text_seen: "",
  confidence: { producer: "high", wine_name: "high", vintage: "high" },
  ...over,
});

/**
 * Adding a new wine's bottle and then sending its photos is several requests in a row (the wine, the bottles, the
 * status, the upload with the photos made ready on the device): on a busy CI machine that takes longer than the
 * default five seconds, though nothing waits on anything else.
 */
const SLOW = { timeout: 20_000 };

let counter = 0;
const uniqueSize = () => {
  counter += 1;
  const worker = test.info().parallelIndex;
  return {
    width: 461 + worker * 53 + counter * 3 + (Date.now() % 73),
    height: 603 + counter * 7 + worker * 23,
  };
};
async function program(size: { width: number; height: number }, content: unknown) {
  const res = await fetch(`${STACK}/__test/openai`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...size, content }),
  });
  expect(res.ok).toBe(true);
}
async function scanLabel(page: Page, content: unknown) {
  const size = uniqueSize();
  await program(size, content);
  await page.goto("/scan");
  await expect(page.getByTestId("shutter")).toBeVisible();
  await chooseFile(page.locator('input[type="file"]').first(), {
    name: "IMG_0001.jpg",
    mimeType: "image/jpeg",
    buffer: await makeJpeg(page, size),
  });
  await expect(page.getByTestId("scan-review")).toBeVisible(SLOW);
}

const userOf = async (email: string) =>
  (await sql<{ id: string }>("select id from auth.users where email = $1", [email]))[0]!.id;
const contributions = (userId: string) =>
  sql<{ vintage: string; photos: number; status: string }>(
    `select s.source_vintage_id as vintage, s.status,
            (select count(*)::int from public.bottle_photo_images i where i.submission_id = s.id) as photos
       from public.bottle_photo_submissions s where s.user_id = $1`,
    [userId],
  );
const vintageOf = async (householdId: string) =>
  (
    await sql<{ id: string }>(
      "select distinct vintage_id as id from public.bottles where household_id = $1",
      [householdId],
    )
  ).map((r) => r.id);

/** A second signed-in person, through the API only (for "not yours" checks). */
const otherPerson = (request: Parameters<typeof apiClient>[0]) =>
  apiClient(request, uniqueEmail("inviteother"));

const invite = (page: Page) => page.getByTestId("scan-photo-invite");
const sheetOf = (page: Page) => page.getByTestId("scan-photo-sheet");
/** The three places of the picker, and the photos in them. */
const slot = (page: Page, role: "front" | "back" | "extra") =>
  sheetOf(page).getByTestId("bottle-photo-previews").locator(`li[data-slot="${role}"]`);
const previews = (page: Page) => sheetOf(page).getByTestId("bottle-photo-previews").locator("img");

/** Opens the invitation's sheet. */
async function openSheet(page: Page) {
  await invite(page).getByRole("button", { name: "Take bottle photos" }).click();
  await expect(sheetOf(page)).toBeVisible();
  return sheetOf(page);
}

/**
 * One photo into the place that is next (the picker has one file input: on a phone it offers the camera and the
 * library). Each photo here has its own width, so its bytes differ and its place can be read back from the database.
 */
async function choosePhoto(page: Page, width: number, height = 1600) {
  await chooseFile(sheetOf(page).locator('input[type="file"]'), {
    name: `bottle-${width}.jpg`,
    mimeType: "image/jpeg",
    buffer: await makeJpeg(page, { width, height }),
  });
}

/** In the invitation's sheet: `n` photos, the yes (unless refused), and "keep". */
async function keepPhotos(page: Page, n: number) {
  const sheet = await openSheet(page);
  for (let i = 0; i < n; i++) {
    await choosePhoto(page, 900 + i);
    // a photo is fingerprinted before it is placed: wait for it before choosing the next
    await expect(previews(page)).toHaveCount(i + 1);
  }
  const keep = sheet.getByRole("button", { name: /^Keep/ });
  // nothing is kept without the explicit yes
  await expect(keep).toBeDisabled();
  await sheet.getByRole("checkbox").check();
  await keep.click();
  await expect(invite(page)).toHaveAttribute("data-state", "kept");
  await expect(invite(page).getByTestId("scan-photo-kept").locator("img")).toHaveCount(n);
}

test.describe("the invitation on the scan's review", () => {
  for (const n of [1, 2, 3])
    test(`a new wine with ${n} photo${n > 1 ? "s" : ""}: kept on the device, sent once the bottle is added`, async ({
      page,
    }) => {
      const { email, householdId } = await arrive(page, `invite${n}`);
      const user = await userOf(email);
      const m = marker();
      await scanLabel(page, label({ producer: `Domaine Foto ${m}`, wine_name: `Cuvée ${n}` }));
      await expect(invite(page)).toBeVisible();
      await expect(
        invite(page).getByRole("heading", { name: "Make your bottle visible in CELLR" }),
      ).toBeVisible();
      await expect(invite(page)).toContainText(
        "One photo of the whole bottle is enough. CELLR uses it to make a 2D picture of this wine",
      );
      let uploads = 0;
      page.on("request", (r) => {
        if (r.method() === "POST" && r.url().endsWith("/api/v1/bottle-photos")) uploads += 1;
      });
      await keepPhotos(page, n);
      if (n === 1) {
        expect(await audit(page)).toEqual([]);
        await page.screenshot({
          path: `test-results/shots/scan-photo-invite-${test.info().project.name}.png`,
          fullPage: true,
        });
      }
      // kept, not sent: nothing has left the phone, and nothing is made in the database
      expect(uploads).toBe(0);
      expect(await contributions(user)).toEqual([]);

      await page.getByRole("button", { name: "Add 1 bottle" }).click();
      await expect(page.getByTestId("scan-photo-result")).toHaveAttribute(
        "data-state",
        "sent",
        SLOW,
      );
      expect(uploads).toBe(1);
      const [added] = await vintageOf(householdId);
      expect(await contributions(user)).toEqual([{ vintage: added, photos: n, status: "pending" }]);
      // asked on the review: not a second time on the "added" screen
      await expect(page.getByTestId("bottle-photo-offer")).toHaveCount(0);
    });

  test("'maybe later' and a refused yes: nothing is sent, the bottle is added, the flow does not ask again", async ({
    page,
  }) => {
    const { email } = await arrive(page, "invitelater");
    const user = await userOf(email);
    const m = marker();
    await scanLabel(page, label({ producer: `Domaine Later ${m}`, wine_name: "Un" }));
    // photos chosen but the yes not given: the sheet is closed, nothing is kept
    const sheet = await openSheet(page);
    await choosePhoto(page, 910);
    await expect(previews(page)).toHaveCount(1);
    await expect(sheet.getByRole("button", { name: /^Keep/ })).toBeDisabled();
    await page.keyboard.press("Escape");
    await expect(invite(page)).toHaveAttribute("data-state", "ask");
    await invite(page).getByRole("button", { name: "Maybe later" }).click();
    await expect(invite(page)).toHaveCount(0);
    await page.getByRole("button", { name: "Add 1 bottle" }).click();
    await expect(page.getByText(/1 bottle of Domaine Later/)).toBeVisible(SLOW);
    await expect(page.getByTestId("scan-photo-result")).toHaveCount(0);
    expect(await contributions(user)).toEqual([]);

    // the next bottle in this flow: not asked again
    await page.getByRole("button", { name: "Scan another" }).click();
    const size = uniqueSize();
    await program(size, label({ producer: `Domaine Later ${m}`, wine_name: "Deux" }));
    await chooseFile(page.locator('input[type="file"]').first(), {
      name: "IMG_0002.jpg",
      mimeType: "image/jpeg",
      buffer: await makeJpeg(page, size),
    });
    await expect(page.getByTestId("scan-review")).toBeVisible(SLOW);
    await expect(invite(page)).toHaveCount(0);
  });

  test("three named places, front first: sent in the order front, back, extra, however they were chosen", async ({
    page,
  }) => {
    const { email } = await arrive(page, "inviteslots");
    const user = await userOf(email);
    const m = marker();
    await scanLabel(page, label({ producer: `Domaine Plek ${m}`, wine_name: "Drie" }));
    const sheet = await openSheet(page);
    // how to frame it is drawn, with three short tips; then the three places, only the front open
    await expect(sheet.getByTestId("bottle-guide")).toBeVisible();
    await expect(sheet.getByTestId("bottle-guide").locator("li")).toHaveCount(3);
    await expect(slot(page, "front")).toHaveAttribute("data-state", "next");
    await expect(slot(page, "back")).toHaveAttribute("data-state", "locked");
    await expect(slot(page, "extra")).toHaveAttribute("data-state", "locked");
    await expect(sheet.getByRole("button", { name: "Back: add the front first" })).toBeDisabled();
    await expect(sheet.getByText("Take or choose the front photo")).toBeVisible();
    await expect(sheet.locator('input[type="file"]')).toHaveCount(1);

    await choosePhoto(page, 900);
    await expect(
      slot(page, "front").getByRole("img", { name: "Your bottle photo: Front" }),
    ).toBeVisible();
    await expect(slot(page, "back")).toHaveAttribute("data-state", "next");
    await expect(slot(page, "extra")).toHaveAttribute("data-state", "open");
    // the open sheet, with a photo and two empty places: accessible as it stands
    expect(await audit(page)).toEqual([]);

    // the extra view before the back: tap its place, then choose
    await sheet.getByRole("button", { name: "Extra view: no photo yet" }).click();
    await expect(slot(page, "extra")).toHaveAttribute("data-state", "next");
    await expect(sheet.getByText("Take or choose an extra view")).toBeVisible();
    await choosePhoto(page, 902);
    await expect(
      slot(page, "extra").getByRole("img", { name: "Your bottle photo: Extra view" }),
    ).toBeVisible();
    await expect(slot(page, "back")).toHaveAttribute("data-state", "next");
    await choosePhoto(page, 901);
    await expect(
      slot(page, "back").getByRole("img", { name: "Your bottle photo: Back" }),
    ).toBeVisible();
    // three is the most: nothing more to choose
    await expect(sheet.locator('input[type="file"]')).toHaveCount(0);

    // a photo can be taken out again, and its place filled anew
    await sheet.getByRole("button", { name: "Remove this photo (Back)" }).click();
    await expect(previews(page)).toHaveCount(2);
    await expect(slot(page, "back")).toHaveAttribute("data-state", "next");
    await choosePhoto(page, 901);
    await expect(previews(page)).toHaveCount(3);

    await sheet.getByRole("checkbox").check();
    await sheet.getByRole("button", { name: "Keep 3 photos for adding" }).click();
    const kept = invite(page).getByTestId("scan-photo-kept").locator("li");
    await expect(kept).toHaveCount(3);
    expect(
      await kept.evaluateAll((items) => items.map((li) => li.getAttribute("data-slot"))),
    ).toEqual(["front", "back", "extra"]);
    expect(await audit(page)).toEqual([]);

    await page.getByRole("button", { name: "Add 1 bottle" }).click();
    await expect(page.getByTestId("scan-photo-result")).toHaveAttribute("data-state", "sent", SLOW);
    // the server keeps the order they arrive in: position 1 is the front, 2 the back, 3 the extra view
    const stored = await sql<{ position: number; width: number }>(
      `select i.position::int as position, i.width from public.bottle_photo_images i
         join public.bottle_photo_submissions s on s.id = i.submission_id
        where s.user_id = $1 order by i.position`,
      [user],
    );
    expect(stored).toEqual([
      { position: 1, width: 900 },
      { position: 2, width: 901 },
      { position: 3, width: 902 },
    ]);
  });

  test("the same file chosen twice is refused on the device, with the place that holds it", async ({
    page,
  }) => {
    const { email } = await arrive(page, "invitetwice");
    const user = await userOf(email);
    const m = marker();
    await scanLabel(page, label({ producer: `Domaine Dubbel ${m}`, wine_name: "Twee" }));
    const sheet = await openSheet(page);
    const same = {
      name: "IMG_0100.jpg",
      mimeType: "image/jpeg",
      buffer: await makeJpeg(page, { width: 920, height: 1600 }),
    };
    const input = sheet.locator('input[type="file"]');
    await chooseFile(input, same);
    await expect(previews(page)).toHaveCount(1);
    // the same bytes again, under another name: refused, and said
    await chooseFile(input, { ...same, name: "copy.jpg" });
    const refusal = sheet.getByTestId("bottle-photo-duplicate");
    await expect(refusal).toHaveText(
      "That is the same photo as your front photo. Choose a different one.",
    );
    await expect(sheet.getByRole("status")).toContainText("That is the same photo");
    await expect(previews(page)).toHaveCount(1);
    await expect(slot(page, "back")).toHaveAttribute("data-state", "next");
    // a different photo is taken, and the refusal is gone
    await choosePhoto(page, 921);
    await expect(previews(page)).toHaveCount(2);
    await expect(refusal).toHaveCount(0);

    await sheet.getByRole("checkbox").check();
    await sheet.getByRole("button", { name: "Keep 2 photos for adding" }).click();
    await page.getByRole("button", { name: "Add 1 bottle" }).click();
    await expect(page.getByTestId("scan-photo-result")).toHaveAttribute("data-state", "sent", SLOW);
    expect(await contributions(user)).toHaveLength(1);
    expect((await contributions(user))[0]!.photos).toBe(2);
  });

  test("a photo too small to accept is refused when chosen; other advice is only advice: a sideways photo can still be kept and sent", async ({
    page,
  }) => {
    const { email } = await arrive(page, "inviteadvice");
    const user = await userOf(email);
    const m = marker();
    await scanLabel(page, label({ producer: `Domaine Advies ${m}`, wine_name: "Liggend" }));
    const sheet = await openSheet(page);
    // the one hard rule: a picture the server would refuse for its size is not taken, and it says why
    await choosePhoto(page, 300, 500);
    await expect(sheet.getByTestId("bottle-photo-too-small")).toContainText(
      "That photo is too small for CELLR to work from",
      SLOW,
    );
    await expect(previews(page)).toHaveCount(0);
    await expect(slot(page, "front")).toHaveAttribute("data-state", "next");
    // wider than tall: the phone was held sideways
    await choosePhoto(page, 1600, 900);
    await expect(previews(page)).toHaveCount(1);
    const advice = sheet.getByTestId("bottle-photo-advice");
    await expect(advice).toHaveAttribute("data-issue", "landscape", SLOW);
    await expect(sheet.getByTestId("bottle-photo-too-small")).toHaveCount(0);
    await expect(advice).toContainText("A bottle fits best with your phone held upright.");
    await expect(sheet.getByRole("status")).toContainText("you can keep the photo as it is");
    await sheet.getByRole("checkbox").check();
    const keep = sheet.getByRole("button", { name: "Keep photo for adding" });
    await expect(keep).toBeEnabled();
    await keep.click();
    await page.getByRole("button", { name: "Add 1 bottle" }).click();
    await expect(page.getByTestId("scan-photo-result")).toHaveAttribute("data-state", "sent", SLOW);
    expect(await contributions(user)).toHaveLength(1);
  });

  test("skipping is one tap, before or after choosing photos: nothing is asked of the server for it, nothing is sent", async ({
    page,
  }) => {
    const { email } = await arrive(page, "inviteskip");
    const user = await userOf(email);
    const m = marker();
    await scanLabel(page, label({ producer: `Domaine Skip ${m}`, wine_name: "Een" }));
    let uploads = 0;
    page.on("request", (r) => {
      if (r.method() === "POST" && r.url().endsWith("/api/v1/bottle-photos")) uploads += 1;
    });
    // photos kept, then thought better of: one tap, and they are not sent
    await keepPhotos(page, 2);
    await invite(page).getByRole("button", { name: "Don’t send" }).click();
    await expect(invite(page)).toHaveCount(0);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.getByRole("button", { name: "Add 1 bottle" }).click();
    await expect(page.getByText(/1 bottle of Domaine Skip/)).toBeVisible(SLOW);
    await expect(page.getByTestId("scan-photo-result")).toHaveCount(0);
    expect(uploads).toBe(0);
    expect(await contributions(user)).toEqual([]);
  });

  test("an upload that fails leaves the bottle added; trying again sends it once", async ({
    page,
  }) => {
    const { email, householdId } = await arrive(page, "inviteretry");
    const user = await userOf(email);
    const m = marker();
    await scanLabel(page, label({ producer: `Domaine Retry ${m}`, wine_name: "Encore" }));
    await keepPhotos(page, 2);
    let failed = 0;
    await page.route("**/api/v1/bottle-photos", (route) => {
      if (route.request().method() === "POST" && failed === 0) {
        failed += 1;
        return route.abort("internetdisconnected");
      }
      return route.continue();
    });
    await page.getByRole("button", { name: "Add 1 bottle" }).click();
    const result = page.getByTestId("scan-photo-result");
    await expect(result).toHaveAttribute("data-state", "failed", SLOW);
    await expect(result).toContainText("The bottle is added.");
    expect(await vintageOf(householdId)).toHaveLength(1);
    expect(await contributions(user)).toEqual([]);
    await result.getByRole("button", { name: "Try again" }).click();
    await expect(result).toHaveAttribute("data-state", "sent", SLOW);
    expect(await contributions(user)).toHaveLength(1);
    expect((await contributions(user))[0]!.photos).toBe(2);
  });

  test("leaving the 'added' screen while the photos are on their way: a failure is still offered again", async ({
    page,
  }) => {
    const { email } = await arrive(page, "inviteleave");
    const user = await userOf(email);
    const m = marker();
    await scanLabel(page, label({ producer: `Domaine Weg ${m}`, wine_name: "Vertrek" }));
    await keepPhotos(page, 1);
    let failed = 0;
    await page.route("**/api/v1/bottle-photos", async (route) => {
      if (route.request().method() === "POST" && failed === 0) {
        failed += 1;
        await new Promise((r) => setTimeout(r, 1500));
        return route.abort("internetdisconnected");
      }
      return route.continue();
    });
    await page.getByRole("button", { name: "Add 1 bottle" }).click();
    await expect(page.getByTestId("scan-photo-result")).toHaveAttribute(
      "data-state",
      "sending",
      SLOW,
    );
    // on to the next bottle before the photos are through
    await page.getByRole("button", { name: "Scan another" }).click();
    const retries = page.getByTestId("scan-photo-retries");
    await expect(retries).toContainText(
      `Bottle photos for Domaine Weg ${m} Vertrek weren’t sent.`,
      SLOW,
    );
    expect(failed).toBe(1);
    await retries.getByRole("button", { name: "Try again" }).click();
    await expect(retries).toHaveCount(0, SLOW);
    await expect.poll(async () => (await contributions(user)).length, SLOW).toBe(1);
  });

  test("not asked for a wine with a published picture, or one the person already sent photos of", async ({
    page,
    request,
  }) => {
    const { email, householdId } = await arrive(page, "invitenone");
    const { call } = await apiClient(request, email);
    const m = marker();
    // a wine of theirs with a published 2D picture
    const pictured = await call<{ id: string }>(
      "post",
      "/wines",
      { producer: `Clos Beeld ${m}`, name: "Afgebeeld", type: "red", countryCode: "FR" },
      201,
    );
    await publishArt(pictured.body.id, await makeBottlePng(page, "#3a1020", "#f4ead8"));
    await scanLabel(page, label({ producer: `Clos Beeld ${m}`, wine_name: "Afgebeeld" }));
    await expect(page.getByRole("heading", { name: "We found it" })).toBeVisible(SLOW);
    await expect(invite(page)).toHaveCount(0);

    // a wine they sent photos of from an earlier scan: a new flow does not ask again
    await scanLabel(page, label({ producer: `Domaine Eerder ${m}`, wine_name: "Verstuurd" }));
    await keepPhotos(page, 1);
    await page.getByRole("button", { name: "Add 1 bottle" }).click();
    await expect(page.getByTestId("scan-photo-result")).toHaveAttribute("data-state", "sent", SLOW);
    await scanLabel(page, label({ producer: `Domaine Eerder ${m}`, wine_name: "Verstuurd" }));
    await expect(page.getByRole("heading", { name: "We found it" })).toBeVisible(SLOW);
    await expect(page.getByLabel("Vintage")).toHaveValue("2021");
    await expect(invite(page)).toHaveCount(0);
    await page.getByRole("button", { name: "Add 1 bottle" }).click();
    await expect(page.getByText(/1 bottle of Domaine Eerder/)).toBeVisible(SLOW);
    const [bottles] = await sql<{ n: number }>(
      "select count(*)::int as n from public.bottles where household_id = $1",
      [householdId],
    );
    expect(bottles!.n).toBe(2);
  });

  test("a batch: one quiet line on each wine, never in the way; the photos of one bottle go to that bottle's wine", async ({
    page,
  }) => {
    const { email, householdId } = await arrive(page, "invitebatch");
    const user = await userOf(email);
    const m = marker();
    const sizes = [uniqueSize(), uniqueSize(), uniqueSize()];
    await program(sizes[0]!, label({ producer: `Domaine Rij ${m}`, wine_name: "Eerste" }));
    await program(
      sizes[1]!,
      label({ producer: "Clos Anders", wine_name: "Tweede", country_code: "IT" }),
    );
    await program(
      sizes[2]!,
      label({ producer: "Mas Laatste", wine_name: "Derde", country_code: "ES" }),
    );
    await page.goto("/scan");
    await page.waitForLoadState("networkidle");
    await page.getByRole("radio", { name: "Bulk" }).click();
    await chooseFile(page.locator('input[type="file"]:not([capture])'), [
      { name: "a.jpg", mimeType: "image/jpeg", buffer: await makeJpeg(page, sizes[0]!) },
      { name: "b.jpg", mimeType: "image/jpeg", buffer: await makeJpeg(page, sizes[1]!) },
      { name: "c.jpg", mimeType: "image/jpeg", buffer: await makeJpeg(page, sizes[2]!) },
    ]);
    await expect(page.getByTestId("capture-tray").locator('li[data-status="ready"]')).toHaveCount(
      3,
      { timeout: 15_000 },
    );
    await page.getByTestId("capture-review").click();
    await page
      .getByTestId("series")
      .locator('li[aria-label^="Photo 1:"]')
      .getByTestId("row-open")
      .click();
    // In a batch the invitation is one line (Scanner 2.0), not the card: it comes round for every wine.
    await expect(invite(page)).toBeVisible();
    await expect(invite(page)).toHaveAttribute("data-variant", "compact");
    await expect(invite(page)).toContainText("Make this bottle visible in CELLR");
    await expect(page.getByLabel("Wine name")).toHaveValue("Eerste");
    // the same sheet as a single scan's, opened from the line
    await invite(page).getByRole("button", { name: "Add photos" }).click();
    const sheet = sheetOf(page);
    await expect(sheet).toBeVisible();
    await choosePhoto(page, 900);
    await expect(previews(page)).toHaveCount(1);
    await sheet.getByRole("checkbox").check();
    await sheet.getByRole("button", { name: /^Keep/ }).click();
    await expect(invite(page)).toHaveAttribute("data-state", "kept");
    await expect(invite(page)).toContainText("1 bottle photo is sent after adding");
    await page.getByRole("button", { name: "Confirm & next" }).click();
    // on to the next photo at once. Someone who sends photos is asked again for the next wine, as quietly...
    await expect(page.getByLabel("Wine name")).toHaveValue("Tweede", SLOW);
    await expect(invite(page)).toHaveAttribute("data-variant", "compact");
    await expect(invite(page)).toHaveAttribute("data-state", "ask");
    // ...until they say "not now": one tap, and it stays away for the rest of the batch
    await invite(page).getByRole("button", { name: "Skip bottle photos" }).click();
    await expect(invite(page)).toHaveCount(0);
    await page.getByRole("button", { name: "Confirm & next" }).click();
    await expect(page.getByLabel("Wine name")).toHaveValue("Derde", SLOW);
    await expect(invite(page)).toHaveCount(0);
    await page.getByRole("button", { name: "Confirm & finish" }).click();
    const summary = page.getByTestId("series-summary");
    await expect(summary).toContainText("3 wines, 3 bottles", SLOW);
    await expect.poll(async () => (await contributions(user)).length, SLOW).toBe(1);
    // the batch's last screen counts the wines photos were sent for
    await expect(summary.getByTestId("done-photos")).toContainText("1", SLOW);
    const [first] = await sql<{ id: string }>(
      `select v.id from public.wine_vintages v join public.wines w on w.id = v.wine_id
        where w.owner_household_id = $1 and w.name = $2`,
      [householdId, "Eerste"],
    );
    expect((await contributions(user))[0]!.vintage).toBe(first!.id);
  });

  // ---- Sprint A.1 (hardening): roles stored, content known, a lost answer, withdrawal. Written, NOT yet run. -------
  // These need migration 20261211000061 in the test database (the local stack applies every migration).

  test("each photo's place is stored with it, also when the back is skipped; its content is known to the server only", async ({
    page,
  }) => {
    const { email } = await arrive(page, "inviteroles");
    const user = await userOf(email);
    const m = marker();
    await scanLabel(page, label({ producer: `Domaine Rol ${m}`, wine_name: "Voor en extra" }));
    const sheet = await openSheet(page);
    // the two ways in: one input, opened plainly by "Choose from library"
    await expect(sheet.locator('input[type="file"]')).toHaveCount(1);
    await expect(sheet.locator('input[type="file"][capture]')).toHaveCount(0);
    const chooser = page.waitForEvent("filechooser");
    await sheet.getByTestId("bottle-photo-library").click();
    await (
      await chooser
    ).setFiles({
      name: "front.jpg",
      mimeType: "image/jpeg",
      buffer: await makeJpeg(page, { width: 910, height: 1600 }),
    });
    await expect(previews(page)).toHaveCount(1);
    await expect(sheet.locator('input[type="file"][capture]')).toHaveCount(0);
    // the extra view, not the back
    await sheet.getByRole("button", { name: "Extra view: no photo yet" }).click();
    await choosePhoto(page, 912);
    await expect(previews(page)).toHaveCount(2);
    await sheet.getByRole("checkbox").check();
    await sheet.getByRole("button", { name: "Keep 2 photos for adding" }).click();
    await page.getByRole("button", { name: "Add 1 bottle" }).click();
    await expect(page.getByTestId("scan-photo-result")).toHaveAttribute("data-state", "sent", SLOW);
    const stored = await sql<{ position: number; role: string | null; hashed: boolean }>(
      `select i.position::int as position, i.role, i.content_sha256 ~ '^[0-9a-f]{64}$' as hashed
         from public.bottle_photo_images i join public.bottle_photo_submissions s on s.id = i.submission_id
        where s.user_id = $1 order by i.position`,
      [user],
    );
    // position 2 is the extra view, and says so: no longer taken for a back
    expect(stored).toEqual([
      { position: 1, role: "front", hashed: true },
      { position: 2, role: "extra", hashed: true },
    ]);
  });

  test("an upload whose answer is lost: trying again says the photos were sent, with the points, and sends nothing twice", async ({
    page,
  }) => {
    const { email } = await arrive(page, "invitelost");
    const user = await userOf(email);
    const m = marker();
    await scanLabel(page, label({ producer: `Domaine Kwijt ${m}`, wine_name: "Antwoord" }));
    await keepPhotos(page, 1);
    let lost = 0;
    await page.route("**/api/v1/bottle-photos", async (route) => {
      if (route.request().method() === "POST" && lost === 0) {
        lost += 1;
        // the server receives and records the photos; only its answer never reaches the app
        await route.fetch();
        return route.abort("internetdisconnected");
      }
      return route.continue();
    });
    await page.getByRole("button", { name: "Add 1 bottle" }).click();
    const result = page.getByTestId("scan-photo-result");
    await expect(result).toHaveAttribute("data-state", "failed", SLOW);
    expect(await contributions(user)).toHaveLength(1);
    await result.getByRole("button", { name: "Try again" }).click();
    await expect(result).toHaveAttribute("data-state", "sent", SLOW);
    await expect(result.getByTestId("scan-photo-sent")).toContainText("You earned 10 points");
    expect(lost).toBe(1);
    expect(await contributions(user)).toHaveLength(1);
  });

  test("withdrawing on the wine's page: after a confirmation the photos, their files and their points are gone, and the wine can be pictured again", async ({
    page,
  }) => {
    const { email, householdId } = await arrive(page, "invitewithdraw");
    const user = await userOf(email);
    const m = marker();
    await scanLabel(page, label({ producer: `Domaine Terug ${m}`, wine_name: "Intrekken" }));
    await keepPhotos(page, 2);
    await page.getByRole("button", { name: "Add 1 bottle" }).click();
    await expect(page.getByTestId("scan-photo-result")).toHaveAttribute("data-state", "sent", SLOW);
    const files = () =>
      sql<{ n: number }>(
        "select count(*)::int as n from storage.objects where bucket_id = 'bottle-submissions' and name like $1",
        [`${user}/%`],
      ).then((r) => r[0]!.n);
    const ledger = () =>
      sql<{ n: number }>(
        "select coalesce(sum(points), 0)::int as n from public.account_points where user_id = $1",
        [user],
      ).then((r) => r[0]!.n);
    expect(await files()).toBe(2);
    expect(await ledger()).toBe(10);

    const [vintageId] = await vintageOf(householdId);
    await page.goto(`/cellar/${vintageId}`);
    const more = page.getByTestId("complete-wine");
    if ((await more.getAttribute("open")) === null) await more.locator("summary").click();
    const received = more.getByTestId("bottle-photo-received");
    await expect(received).toContainText("Photos received", SLOW);
    await received.getByTestId("bottle-photo-withdraw").click();
    const confirm = page.getByRole("dialog", { name: "Withdraw your photos?" });
    await expect(confirm).toContainText("The 10 points you earned for them go back too.");
    await expect(confirm).toContainText("already published is a separate thing and stays");
    // nothing has happened yet: closing the question leaves everything as it was
    expect(await contributions(user)).toHaveLength(1);
    expect(await audit(page)).toEqual([]);
    await confirm.getByRole("button", { name: "Withdraw and delete" }).click();
    await expect(page.getByTestId("bottle-photo-withdrawn")).toContainText(
      "Your photos are withdrawn and deleted.",
      SLOW,
    );
    await expect(page.getByTestId("bottle-photo-withdrawn")).toContainText(
      "10 points were taken off your total.",
    );
    expect(await contributions(user)).toEqual([]);
    expect(await ledger()).toBe(0);
    await expect.poll(files, SLOW).toBe(0);
    await page.getByTestId("bottle-photo-withdrawn").getByRole("button", { name: "Done" }).click();
    // the wine asks again, with the reward to be earned once more
    await expect(more.getByTestId("bottle-photo-ask")).toContainText("+10 points", SLOW);
  });

  test("another person cannot withdraw my photos, and learns nothing about them", async ({
    page,
    request,
  }) => {
    const { email } = await arrive(page, "invitemine");
    const user = await userOf(email);
    const m = marker();
    await scanLabel(page, label({ producer: `Domaine Mijn ${m}`, wine_name: "Eigen" }));
    await keepPhotos(page, 1);
    await page.getByRole("button", { name: "Add 1 bottle" }).click();
    await expect(page.getByTestId("scan-photo-result")).toHaveAttribute("data-state", "sent", SLOW);
    const [mine] = await sql<{ id: string }>(
      "select id from public.bottle_photo_submissions where user_id = $1",
      [user],
    );
    const other = await otherPerson(request);
    // the same answer as for a contribution that does not exist
    await other.call("delete", `/bottle-photos/${mine!.id}`, undefined, 404);
    await other.call(
      "delete",
      "/bottle-photos/00000000-0000-4000-8000-000000000000",
      undefined,
      404,
    );
    expect(await contributions(user)).toHaveLength(1);
  });
});
