import { expect, test, type BrowserContextOptions, type Page } from "@playwright/test";
import {
  apiClient,
  arrive,
  arrived,
  bearer,
  chooseFile,
  makeJpeg,
  settled,
  sql,
  uniqueEmail,
} from "./helpers";
import { programModel, wineLabel } from "./scan-helpers";
import { uniqueSize, type ApiRequest } from "./scanner2-kit";

/**
 * Bottle photos after the hardening sprint A.1, as the server keeps them: each photo's place (front, back, extra),
 * the refusal of the same photo twice and of photos that were rejected before, withdrawing, and what is left of a
 * contribution when its sender deletes the account. Read from the database.
 *
 * The screen's side (the three places, the same file refused on the device, "Withdraw my photos" on the wine's page,
 * no invitation for a wine with a picture) is in e2e/scan-photo-invite.spec.ts; here only where the invitation sits.
 */

const ADMIN_ID = "00000000-0000-4000-8000-00000000ad01";

type Photo = { name: string; mimeType: string; buffer: Buffer };
const photo = async (page: Page, words: string, width = 900): Promise<Photo> => ({
  name: `${words}.jpg`,
  mimeType: "image/jpeg",
  buffer: await makeJpeg(page, { width, height: 1600, words }),
});

/** POST /bottle-photos as an app would: the photos in order, a role for each (unless none are given), the yes. */
async function send(
  request: ApiRequest,
  token: string,
  vintageId: string,
  photos: readonly Photo[],
  roles?: readonly string[],
) {
  const form = new FormData();
  form.set("vintageId", vintageId);
  form.set("consent", "true");
  for (const p of photos)
    form.append("photo", new File([new Uint8Array(p.buffer)], p.name, { type: p.mimeType }));
  for (const r of roles ?? []) form.append("role", r);
  const res = await request.post("/api/v1/bottle-photos", {
    headers: bearer(token),
    multipart: form,
  });
  const body = (await res.json().catch(() => null)) as { error?: { code?: string } } | null;
  return { status: res.status(), code: body?.error?.code ?? null };
}

/** A person with one bottle of a wine of their own: who they are and the vintage photos can be sent for. */
async function contributor(page: Page, request: ApiRequest, who: string) {
  const { email, householdId } = await arrive(page, who);
  const { call, token } = await apiClient(request, email);
  const wine = await call<{ id: string }>(
    "post",
    "/wines",
    {
      producer: `Domaine Foto ${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
      name: "Les Flacons",
      type: "red",
      countryCode: "FR",
      region: "Bordeaux",
    },
    201,
  );
  await call("post", "/bottles", { wineId: wine.body.id, year: 2019, quantity: 1 }, 201);
  const [vintage] = await sql<{ id: string }>(
    "select id from public.wine_vintages where wine_id = $1",
    [wine.body.id],
  );
  const [user] = await sql<{ id: string }>("select id from auth.users where email = $1", [email]);
  return { email, householdId, call, token, vintageId: vintage!.id, userId: user!.id };
}

interface Stored {
  submission: string;
  status: string;
  position: number;
  role: string | null;
  path: string;
  hashed: boolean;
}
/** Every photo the person sent, as stored, in order. */
const stored = (userId: string) =>
  sql<Stored>(
    `select s.id as submission, s.status, i.position::int as position, i.role, i.photo_path as path,
            coalesce(i.content_sha256 ~ '^[0-9a-f]{64}$', false) as hashed
       from public.bottle_photo_submissions s
       join public.bottle_photo_images i on i.submission_id = s.id
      where s.user_id = $1 order by s.created_at, i.position`,
    [userId],
  );
const submissions = (userId: string) =>
  sql<{ id: string; status: string }>(
    "select id, status from public.bottle_photo_submissions where user_id = $1 order by created_at",
    [userId],
  );
const filesAt = async (paths: readonly string[]) =>
  (
    await sql<{ n: number }>(
      "select count(*)::int as n from storage.objects where name = any($1::text[])",
      [paths],
    )
  )[0]!.n;
const points = async (userId: string) =>
  (
    await sql<{ n: number }>(
      "select coalesce(sum(points), 0)::int as n from public.account_points where user_id = $1",
      [userId],
    )
  )[0]!.n;

test.describe("bottle photos, as the server keeps them", () => {
  test("each photo is stored with its place and its file; withdrawing removes the record, the files and the points", async ({
    page,
    request,
  }) => {
    const me = await contributor(page, request, "phroles");
    // Roles that do not add up are refused, and nothing of them is kept.
    const two = [await photo(page, "a", 912), await photo(page, "b", 916)];
    const cases: [Photo[], string[]][] = [
      [[two[0]!], ["back"]], // no front
      [two, ["front", "front"]], // a place twice
      [two, ["front"]], // a role for one photo only
      [two, ["front", "label"]], // not a place
    ];
    for (const [photos, roles] of cases) {
      const bad = await send(request, me.token, me.vintageId, photos, roles);
      expect(bad.status, roles.join("+")).toBe(422);
    }
    expect(await submissions(me.userId)).toEqual([]);

    const sent = await send(
      request,
      me.token,
      me.vintageId,
      [
        await photo(page, "front", 900),
        await photo(page, "extra", 904),
        await photo(page, "back", 908),
      ],
      ["front", "extra", "back"],
    );
    expect(sent.status, String(sent.code)).toBeLessThan(300);
    const rows = await stored(me.userId);
    // Each photo keeps the place it was sent with. (The order is the order sent: the app sends front, back, extra;
    // the place, not the position, says which is which.)
    expect(rows.map((r) => [r.position, r.role, r.hashed])).toEqual([
      [1, "front", true],
      [2, "extra", true],
      [3, "back", true],
    ]);
    const paths = rows.map((r) => r.path);
    expect(new Set(paths).size).toBe(3);
    expect(await filesAt(paths)).toBe(3);
    const earned = await points(me.userId);
    expect(earned).toBeGreaterThan(0);

    // Withdrawn by its sender: gone, files and points too.
    await me.call("delete", `/bottle-photos/${rows[0]!.submission}`, undefined);
    expect(await submissions(me.userId)).toEqual([]);
    expect(await stored(me.userId)).toEqual([]);
    await expect.poll(() => filesAt(paths)).toBe(0);
    expect(await points(me.userId)).toBe(0);
    // and a second withdrawal finds nothing
    await me.call("delete", `/bottle-photos/${rows[0]!.submission}`, undefined, 404);
  });

  test("the same photo twice in one contribution is refused by the server, and nothing of it is kept", async ({
    page,
    request,
  }) => {
    const me = await contributor(page, request, "phtwice");
    const one = await photo(page, "same", 920);
    const filesOf = async () =>
      (
        await sql<{ n: number }>(
          "select count(*)::int as n from storage.objects where name like $1 or name like $2",
          [`%${me.userId}%`, `%${me.householdId}%`],
        )
      )[0]!.n;
    const filesBefore = await filesOf();
    const twice = await send(
      request,
      me.token,
      me.vintageId,
      [one, { ...one, name: "copy.jpg" }],
      ["front", "back"],
    );
    expect(twice.code).toBe("UPLOAD_REJECTED");
    expect(twice.status).toBeGreaterThanOrEqual(400);
    expect(await submissions(me.userId)).toEqual([]);
    expect(await points(me.userId)).toBe(0);
    // no file of the refused contribution is left behind
    await expect.poll(filesOf).toBe(filesBefore);
    // the same photo once is fine
    const once = await send(request, me.token, me.vintageId, [one], ["front"]);
    expect(once.status, String(once.code)).toBeLessThan(300);
    expect((await stored(me.userId)).map((r) => r.role)).toEqual(["front"]);
  });

  test("photos that were rejected are refused when sent again for the same wine; other photos are welcome, and another person's same photo is not refused", async ({
    page,
    request,
    browser,
  }) => {
    const me = await contributor(page, request, "phrej");
    const blurry = await photo(page, "blurry", 924);
    const first = await send(request, me.token, me.vintageId, [blurry], ["front"]);
    expect(first.status, String(first.code)).toBeLessThan(300);
    const [sub] = await submissions(me.userId);
    await sql("insert into auth.users (id, email) values ($1, $2) on conflict do nothing", [
      ADMIN_ID,
      "feedback-admin@cellr.invalid",
    ]);
    await sql("select public.admin_review_bottle_photo($1, 'rejected', null, 'blurry', $2)", [
      sub!.id,
      ADMIN_ID,
    ]);
    expect((await submissions(me.userId)).map((s) => s.status)).toEqual(["rejected"]);

    // the very same bytes again: they would be rejected again
    const again = await send(request, me.token, me.vintageId, [blurry], ["front"]);
    expect(again.code).toBe("UPLOAD_REJECTED");
    // also as one of several
    const mixed = await send(
      request,
      me.token,
      me.vintageId,
      [await photo(page, "sharp", 928), blurry],
      ["front", "back"],
    );
    expect(mixed.code).toBe("UPLOAD_REJECTED");
    expect((await submissions(me.userId)).map((s) => s.status)).toEqual(["rejected"]);
    // a rejected contribution is not waiting: there is nothing to withdraw
    await me.call("delete", `/bottle-photos/${sub!.id}`, undefined, 409);
    expect(await submissions(me.userId)).toHaveLength(1);

    // new photos of the same bottle are welcome
    const better = await send(
      request,
      me.token,
      me.vintageId,
      [await photo(page, "sharp", 928)],
      ["front"],
    );
    expect(better.status, String(better.code)).toBeLessThan(300);
    expect((await submissions(me.userId)).map((s) => s.status).sort()).toEqual([
      "pending",
      "rejected",
    ]);

    // somebody else's same bytes, for their own bottle, are theirs to send
    const context = await browser.newContext(test.info().project.use as BrowserContextOptions);
    const other = await contributor(await context.newPage(), request, "phrej2");
    const theirs = await send(request, other.token, other.vintageId, [blurry], ["front"]);
    expect(theirs.status, String(theirs.code)).toBeLessThan(300);
    expect(await submissions(other.userId)).toHaveLength(1);
    await context.close();
  });

  test("another person cannot withdraw a contribution, whatever they send", async ({
    page,
    request,
  }) => {
    const me = await contributor(page, request, "phmine");
    const sent = await send(
      request,
      me.token,
      me.vintageId,
      [await photo(page, "mine", 932)],
      ["front"],
    );
    expect(sent.status).toBeLessThan(300);
    const [sub] = await submissions(me.userId);
    const stranger = await apiClient(request, uniqueEmail("phstranger"));
    await stranger.call("delete", `/bottle-photos/${sub!.id}`, undefined, 404);
    await stranger.call("delete", "/bottle-photos/not-an-id", undefined);
    // without a session at all
    expect([401, 403]).toContain(
      (await request.delete(`/api/v1/bottle-photos/${sub!.id}`)).status(),
    );
    expect(await submissions(me.userId)).toEqual([{ id: sub!.id, status: "pending" }]);
    expect(await points(me.userId)).toBeGreaterThan(0);
  });

  test("deleting the account with a contribution waiting: nothing of the person is left in the photo library", async ({
    page,
    request,
  }) => {
    const me = await contributor(page, request, "phgone");
    const sent = await send(
      request,
      me.token,
      me.vintageId,
      [await photo(page, "front", 936), await photo(page, "back", 940)],
      ["front", "back"],
    );
    expect(sent.status).toBeLessThan(300);
    const rows = await stored(me.userId);
    expect(rows).toHaveLength(2);
    const paths = rows.map((r) => r.path);
    expect(await filesAt(paths)).toBe(2);

    const res = await request.delete("/api/v1/me", {
      headers: bearer(me.token),
      data: { email: me.email },
    });
    expect(res.status()).toBe(204);
    expect(await sql("select 1 from auth.users where id = $1", [me.userId])).toHaveLength(0);
    expect(
      await sql("select 1 from public.bottle_photo_submissions where user_id = $1", [me.userId]),
    ).toHaveLength(0);
    expect(
      await sql("select 1 from public.bottle_photo_submissions where id = $1", [
        rows[0]!.submission,
      ]),
    ).toHaveLength(0);
    expect(
      await sql("select 1 from public.bottle_photo_images where submission_id = $1", [
        rows[0]!.submission,
      ]),
    ).toHaveLength(0);
    expect(
      await sql("select 1 from public.account_points where user_id = $1", [me.userId]),
    ).toHaveLength(0);
    await expect.poll(() => filesAt(paths)).toBe(0);
  });
});

test.describe("the invitation on the review", () => {
  test("for a new wine it sits above the wine's fields, on the first screen, and its picker offers the camera and the library", async ({
    page,
    request,
  }) => {
    await arrive(page, "phwhere");
    void request;
    const size = await uniqueSize();
    await programModel(size, {
      content: wineLabel({
        producer: `Domaine Onder ${Date.now().toString(36)}`,
        wine_name: "La Carte",
        vintage: 2021,
      }),
    });
    await page.goto("/scan");
    await expect(page.getByTestId("shutter")).toBeVisible();
    await chooseFile(page.locator('input[type="file"]').first(), {
      name: "IMG_0001.jpg",
      mimeType: "image/jpeg",
      buffer: await makeJpeg(page, size),
    });
    await expect(page.getByTestId("scan-review")).toBeVisible({ timeout: 20_000 });
    const invite = page.getByTestId("scan-photo-invite");
    await expect(invite).toBeVisible();
    // Where things are, once they are there. The review's parts rise into place (`.reveal`: 10 px over 460 ms, one
    // after the other) and the invitation arrives by itself (photo-invite.tsx: 8 px upward on a spring, from the
    // first frame drawn). Measured on the way it is still a few pixels under where it comes to rest.
    await settled(page.getByTestId("scan-review"));
    await arrived(invite);
    const wine = (await page.getByTestId("scan-review-wine").boundingBox())!;
    const box = (await invite.boundingBox())!;
    const add = (await page.getByRole("button", { name: "Add 1 bottle" }).boundingBox())!;
    // a new wine: right above the wine's fields (under the heading that says what was read), compact, and on the
    // first screen above "Add", never below the form
    expect(box.y + box.height).toBeLessThanOrEqual(wine.y + 1);
    expect(wine.y - (box.y + box.height)).toBeLessThanOrEqual(32);
    expect(box.height).toBeLessThanOrEqual(128);
    expect(box.y + box.height).toBeLessThanOrEqual(add.y);
    await page.screenshot({
      path: `test-results/shots/scanner2-invite-place-${test.info().project.name}.png`,
      fullPage: true,
    });
    await invite.getByRole("button", { name: "Add photos" }).click();
    const sheet = page.getByTestId("scan-photo-sheet");
    await expect(sheet.getByRole("button", { name: "Choose from library" })).toBeVisible();
    // the camera is offered where the pointer is a finger (the phone project), not to a mouse
    const camera = sheet.getByTestId("bottle-photo-camera");
    if (test.info().project.name === "phone") {
      await expect(camera).toBeVisible();
      await expect(camera).toHaveText("Take a photo");
    } else await expect(camera).toBeHidden();
  });
});
