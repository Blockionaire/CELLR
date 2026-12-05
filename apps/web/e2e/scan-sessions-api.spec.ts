import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { api, apiClient, arrive, bearer, makeJpeg, sql, STACK, wineBody } from "./helpers";

/**
 * Scanner 2.0 on the server: batches (scan sessions), their cap, and adding bottles exactly once.
 *
 * The default test server runs with the bulk policy unset, so batch scanning is open to everyone here. What is
 * covered in this file is what that server can show: the session endpoints, the cap of 30 different photos (20 on the screen and 10 retakes), the
 * bound on readings per photo, household isolation, idempotent adds, and that a scan without a session is what it
 * always was. The `premium` policy itself (refusals, the intro allowance, failing closed when the plan cannot be
 * read) is covered where it is decided: supabase/tests/99_scan_sessions.test.sql and the unit tests of
 * packages/domain/src/scan-plan.ts, lib/scan-bulk-gate.ts and server/scan-sessions.
 */
type Request = Parameters<typeof api>[0];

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
  grapes: ["Cabernet Sauvignon"],
  abv_percent: 13.5,
  volume_ml: 750,
  text_seen: "CHATEAU MARGAUX PAVILLON ROUGE 2015",
  confidence: { producer: "high", wine_name: "high", vintage: "high" },
  ...over,
});

/** A photo size nobody else uses: that is how the fake model knows which answer to give (tests run side by side). */
let counter = 0;
const uniqueSize = () => {
  counter += 1;
  const worker = test.info().parallelIndex;
  return {
    width: 431 + worker * 41 + counter * 3 + (Date.now() % 89),
    height: 577 + counter * 5 + worker * 13,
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
const modelCalls = async (size: { width: number; height: number }) =>
  (
    (await (
      await fetch(`${STACK}/__test/openai/calls?size=${size.width}x${size.height}`)
    ).json()) as { calls: unknown[] }
  ).calls.length;

const scan = (request: Request, token: string, photo: Buffer, extra: Record<string, string> = {}) =>
  request.post("/api/v1/scans", {
    headers: bearer(token),
    multipart: {
      photo: { name: "photo.jpg", mimeType: "image/jpeg", buffer: photo },
      side: "front",
      ...extra,
    },
  });

interface Started {
  session: { id: string; limit: number; expiresAt: string } | null;
}
interface SessionRow {
  status: string;
  photo_count: number;
  readings: number;
  model_calls: number;
  cache_hits: number;
  text_hits: number;
}
const sessionRow = async (id: string) =>
  (
    await sql<SessionRow>(
      "select status, photo_count, readings, model_calls, cache_hits, text_hits from private.scan_sessions where id = $1",
      [id],
    )
  )[0]!;
const photosKept = async (householdId: string) =>
  Number(
    (
      await sql<{ n: string }>(
        "select count(*) as n from public.bottle_images where household_id = $1",
        [householdId],
      )
    )[0]!.n,
  );
const userId = async (email: string) =>
  (await sql<{ id: string }>("select id from auth.users where email = $1", [email]))[0]!.id;
/** Uses up the person's paid readings for this hour (200): scans keep the photo and no longer ask the model. */
const spendAllowance = async (email: string) =>
  sql(
    "insert into private.rate_events (user_id, bucket) select $1, 'app:scans' from generate_series(1, 200)",
    [await userId(email)],
  );
/** The hour has passed: the person may read again. */
const restoreAllowance = async (email: string) =>
  sql("delete from private.rate_events where user_id = $1", [await userId(email)]);

test.describe("scan sessions (Scanner 2.0)", () => {
  test("access says what the household may do, and a batch is started once", async ({
    page,
    request,
  }) => {
    const { email, householdId } = await arrive(page, "sessaccess");
    const { call } = await apiClient(request, email);

    // The bulk policy is not set on this server: batch scanning is open, whatever the plan.
    const access = (await call("get", "/scan-sessions/access", undefined, 200)).body;
    expect(access).toEqual({
      plan: "free",
      bulk: { allowed: true, reason: null, introLeft: null },
      smart: { allowed: false, reason: "not_available" },
      batchLimit: 20,
    });

    const first = (await call<Started>("post", "/scan-sessions", {}, 201)).body.session!;
    expect(first.limit).toBe(20);
    expect(first.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(new Date(first.expiresAt).getTime()).toBeGreaterThan(Date.now() + 6 * 24 * 3600_000);
    // Starting again before any photo was sent (a double tap, a retry) is the same batch.
    const again = (await call<Started>("post", "/scan-sessions", undefined, 201)).body.session!;
    expect(again.id).toBe(first.id);
    const rows = await sql<{ id: string; created_by: string; status: string }>(
      "select id, created_by, status from private.scan_sessions where household_id = $1",
      [householdId],
    );
    expect(rows).toEqual([{ id: first.id, created_by: await userId(email), status: "open" }]);

    // Premium is granted in the database only; under the open policy it changes the plan shown and nothing else.
    await sql("select public.scan_plan_set($1, 'premium')", [householdId]);
    expect((await call("get", "/scan-sessions/access", undefined, 200)).body).toMatchObject({
      plan: "premium",
      bulk: { allowed: true, reason: null, introLeft: null },
      smart: { allowed: false },
    });

    // Signed out there is nothing to ask.
    expect((await request.get("/api/v1/scan-sessions/access")).status()).toBe(401);
    // (a change without a session and without an origin is turned away even earlier)
    expect((await request.post("/api/v1/scan-sessions", { data: {} })).status()).toBe(403);
  });

  test("a session takes 30 different photos (20 and 10 retakes) and three readings of each, enforced by the server", async ({
    page,
    request,
  }) => {
    test.slow(); // some 35 uploads
    const { email, householdId } = await arrive(page, "sesscap");
    const { call, token } = await apiClient(request, email);
    const size = uniqueSize();
    await program(size, label());
    const photo = await makeJpeg(page, { ...size, words: "Margaux" });
    const { id } = (await call<Started>("post", "/scan-sessions", {}, 201)).body.session!;
    const inBatch = (item?: string) =>
      scan(request, token, photo, { sessionId: id, ...(item ? { sessionItem: item } : {}) });

    // Two photos read by the model, and the first one read again: a paid retry, not a third photo.
    const [a, b] = [randomUUID(), randomUUID()];
    expect((await inBatch(a)).status()).toBe(200);
    expect((await inBatch(b)).status()).toBe(200);
    expect((await inBatch(a)).status()).toBe(200);
    expect(await modelCalls(size)).toBe(3);
    expect(await sessionRow(id)).toMatchObject({ photo_count: 2, readings: 3, model_calls: 3 });

    // The allowance used up: a scan keeps the photo and asks no model, and the reading is given back. A new photo
    // takes no place in the batch, and a refused reading is not one of a photo's 3.
    await spendAllowance(email);
    for (const refusal of [await inBatch(randomUUID()), await inBatch(a), await inBatch()]) {
      expect(refusal.status()).toBe(200);
      expect(await refusal.json()).toMatchObject({
        outcome: "unread",
        reason: "limit",
        limit: { name: "scans", max: 200, windowSeconds: 3600 },
      });
    }
    expect(await sessionRow(id)).toMatchObject({ photo_count: 2, readings: 3, model_calls: 3 });
    expect(await modelCalls(size)).toBe(3);
    await restoreAllowance(email);

    // The screen holds 20 at a time; photos taken out and taken again keep counting here, so there is room for 28 more.
    for (let i = 0; i < 27; i++) expect((await inBatch(randomUUID())).status()).toBe(200);
    // A photo sent without an id of its own counts as a new photo.
    const thirtieth = await inBatch();
    expect(thirtieth.status()).toBe(200);
    expect(await sessionRow(id)).toMatchObject({ photo_count: 30, readings: 31, model_calls: 31 });

    // The 31st different photo is refused, with or without an id, and nothing of it is kept.
    const kept = await photosKept(householdId);
    for (const refused of [await inBatch(randomUUID()), await inBatch()]) {
      expect(refused.status()).toBe(409);
      expect((await refused.json()).error.code).toBe("CONFLICT");
    }
    expect(await photosKept(householdId)).toBe(kept);
    expect(await modelCalls(size)).toBe(31);

    // A photo the full batch already holds can still be read again: a third time (the refusal above did not use
    // it up), and no more.
    expect((await inBatch(a)).status()).toBe(200);
    const fourth = await inBatch(a);
    expect(fourth.status()).toBe(429);
    expect(await fourth.json()).toMatchObject({
      error: { code: "RATE_LIMITED", retryable: false },
    });
    expect(await photosKept(householdId)).toBe(kept + 1);
    expect(await sessionRow(id)).toMatchObject({ photo_count: 30, readings: 32, model_calls: 32 });

    // An id that is not one is refused before anything else.
    expect((await scan(request, token, photo, { sessionId: "not-a-uuid" })).status()).toBe(422);
    expect(
      (await scan(request, token, photo, { sessionId: id, sessionItem: "1234" })).status(),
    ).toBe(422);

    // Completing answers what the server counted, whatever the client says, and twice is the same answer.
    const summary = {
      winesAdded: 2,
      bottlesAdded: 5,
      skipped: 27,
      failed: 1,
      photosContributed: 0,
    };
    const totals = {
      status: "completed",
      photoCount: 30,
      readings: 32,
      modelCalls: 32,
      cacheHits: 0,
      textHits: 0,
    };
    expect((await call("post", `/scan-sessions/${id}/complete`, summary, 200)).body).toEqual(
      totals,
    );
    expect(
      (await call("post", `/scan-sessions/${id}/complete`, { ...summary, failed: 9 }, 200)).body,
    ).toEqual(totals);
    const [stored] = await sql<{ summary: unknown }>(
      "select summary from private.scan_sessions where id = $1",
      [id],
    );
    expect(stored!.summary).toEqual(summary);
    // Only the five counts go in: a wine's name has nowhere to go.
    await call("post", `/scan-sessions/${id}/complete`, { ...summary, wine: "Margaux" }, 422);
    await call("post", `/scan-sessions/${id}/complete`, { ...summary, winesAdded: "two" }, 422);

    // A completed batch takes no more photos: 404, so the client starts a new one. And a new one starts.
    const late = await inBatch(randomUUID());
    expect(late.status()).toBe(404);
    expect((await late.json()).error.code).toBe("NOT_FOUND");
    const next = (await call<Started>("post", "/scan-sessions", {}, 201)).body.session!;
    expect(next.id).not.toBe(id);
  });

  test("another household's batch does not exist for you", async ({ page, browser, request }) => {
    const owner = await arrive(page, "sessowner");
    const mine = await apiClient(request, owner.email);
    const { id } = (await mine.call<Started>("post", "/scan-sessions", {}, 201)).body.session!;

    const context = await browser.newContext();
    const otherPage = await context.newPage();
    const stranger = await arrive(otherPage, "sessstranger");
    const theirs = await apiClient(request, stranger.email);
    const size = uniqueSize();
    await program(size, label());
    const photo = await makeJpeg(otherPage, size);
    await context.close();

    // A scan that names someone else's batch is refused before the photo is kept or a model is asked.
    const refused = await scan(request, theirs.token, photo, {
      sessionId: id,
      sessionItem: randomUUID(),
    });
    expect(refused.status()).toBe(404);
    expect((await refused.json()).error.code).toBe("NOT_FOUND");
    expect(await photosKept(stranger.householdId)).toBe(0);
    expect(await modelCalls(size)).toBe(0);
    // Nor can they close it, and a batch that does not exist looks the same.
    const summary = { winesAdded: 0, bottlesAdded: 0, skipped: 0, failed: 0, photosContributed: 0 };
    await theirs.call("post", `/scan-sessions/${id}/complete`, summary, 404);
    await theirs.call("post", `/scan-sessions/${randomUUID()}/complete`, summary, 404);
    await theirs.call("post", "/scan-sessions/not-a-uuid/complete", summary, 404);
    expect(await sessionRow(id)).toMatchObject({ status: "open", photo_count: 0, readings: 0 });

    // The owner's batch is untouched and still takes a photo.
    expect((await scan(request, mine.token, photo, { sessionId: id })).status()).toBe(200);
    expect(await sessionRow(id)).toMatchObject({ status: "open", photo_count: 1 });
    // Their own batch is their own.
    const own = (await theirs.call<Started>("post", "/scan-sessions", {}, 201)).body.session!;
    expect(own.id).not.toBe(id);
  });

  test("an answer that never arrived is got back from the batch, for free, and only by its starter", async ({
    page,
    browser,
    request,
  }) => {
    const { email } = await arrive(page, "sessrecover");
    const { call, token } = await apiClient(request, email);
    const { id } = (await call<Started>("post", "/scan-sessions", {}, 201)).body.session!;
    interface Items {
      status: string;
      pending: number;
      items: Array<{ item: string; readings: number; result: Record<string, unknown> | null }>;
    }
    expect((await call<Items>("get", `/scan-sessions/${id}/items`, undefined, 200)).body).toEqual({
      status: "open",
      pending: 0,
      items: [],
    });

    const size = uniqueSize();
    await program(size, label());
    const photo = await makeJpeg(page, size);
    const item = randomUUID();
    const answered = await scan(request, token, photo, { sessionId: id, sessionItem: item });
    expect(answered.status()).toBe(200);
    const result = (await answered.json()) as Record<string, unknown>;
    expect(await modelCalls(size)).toBe(1);

    // The device lost that answer: it asks the batch, and gets exactly what the scan answered. No model is asked.
    const kept = (await call<Items>("get", `/scan-sessions/${id}/items`, undefined, 200)).body;
    expect(kept).toMatchObject({ status: "open", pending: 0 });
    expect(kept.items).toEqual([{ item, readings: 1, result }]);
    expect(await modelCalls(size)).toBe(1);
    expect(await sessionRow(id)).toMatchObject({ photo_count: 1, readings: 1, model_calls: 1 });
    // Nothing signed and no path is in it.
    expect(JSON.stringify(kept)).not.toMatch(/https?:|token=|\/original\.|storage\/v1/);

    // A reading the hourly limit refused is given back: the photo takes no place and nothing is kept for it
    // (asking again is free anyway).
    await spendAllowance(email);
    const unread = randomUUID();
    expect(
      (await scan(request, token, photo, { sessionId: id, sessionItem: unread })).status(),
    ).toBe(200);
    const after = (await call<Items>("get", `/scan-sessions/${id}/items`, undefined, 200)).body;
    expect(after.items.find((i) => i.item === unread)).toBeUndefined();
    expect(await sessionRow(id)).toMatchObject({ photo_count: 1, readings: 1 });

    // Someone else, or an id that is no batch: 404, the same for both.
    const context = await browser.newContext();
    const stranger = await arrive(await context.newPage(), "sessrecoverother");
    const theirs = await apiClient(request, stranger.email);
    await context.close();
    await theirs.call("get", `/scan-sessions/${id}/items`, undefined, 404);
    await call("get", `/scan-sessions/${randomUUID()}/items`, undefined, 404);
    await call("get", "/scan-sessions/not-a-uuid/items", undefined, 404);

    // Completing the batch clears the answers kept for it: nothing is left to recover.
    const summary = { winesAdded: 0, bottlesAdded: 0, skipped: 0, failed: 0, photosContributed: 0 };
    await call("post", `/scan-sessions/${id}/complete`, summary, 200);
    const done = (await call<Items>("get", `/scan-sessions/${id}/items`, undefined, 200)).body;
    expect(done.status).toBe("completed");
    expect(done.items.every((i) => i.result === null)).toBe(true);
  });

  test("a scan without a session is exactly what it was", async ({ page, request }) => {
    const { email, householdId } = await arrive(page, "sessnone");
    const { call, token } = await apiClient(request, email);
    const wine = (
      await call<{ id: string }>(
        "post",
        "/wines",
        { producer: "Château Margaux", name: "Pavillon Rouge", type: "red", countryCode: "FR" },
        201,
      )
    ).body;
    const size = uniqueSize();
    await program(size, label());
    const photo = await makeJpeg(page, { ...size, words: "Margaux" });

    const response = await scan(request, token, photo);
    expect(response.status()).toBe(200);
    const body = (await response.json()) as {
      outcome: string;
      reason: string | null;
      matches: Array<{ wine: { id: string } }>;
      image: { id: string };
    };
    expect(body).toMatchObject({ outcome: "found", reason: null });
    expect(body.matches.map((m) => m.wine.id)).toEqual([wine.id]);
    expect(await modelCalls(size)).toBe(1);
    // No batch came into being by scanning, and an id for the photo alone means nothing.
    expect((await scan(request, token, photo, { sessionItem: randomUUID() })).status()).toBe(200);
    expect(
      await sql("select 1 from private.scan_sessions where household_id = $1", [householdId]),
    ).toHaveLength(0);
    // The use is recorded against the household as before: two readings, both paid.
    expect(
      await sql("select 1 from public.ai_usage where household_id = $1 and status = 'ok'", [
        householdId,
      ]),
    ).toHaveLength(2);
  });
});

test.describe("adding bottles once per key (Scanner 2.0)", () => {
  interface Added {
    vintageId: string;
    year: number | null;
    bottleIds: string[];
    placed: number;
    unplaced: number;
    replayed?: boolean;
    replayedDifferent?: boolean;
    firstSlot?: { row: number; col: number } | null;
  }
  const bottleCount = async (householdId: string) =>
    Number(
      (
        await sql<{ n: string }>(
          "select count(*) as n from public.bottles where household_id = $1",
          [householdId],
        )
      )[0]!.n,
    );

  test("the same key twice adds one set of bottles and answers the same ids", async ({
    page,
    request,
  }) => {
    const { email, householdId } = await arrive(page, "addonce");
    const { call } = await apiClient(request, email);
    const wine = (await call<{ id: string }>("post", "/wines", wineBody, 201)).body;
    const add = { wineId: wine.id, year: 2021, quantity: 3, idempotencyKey: randomUUID() };

    const first = (await call<Added>("post", "/bottles", add, 201)).body;
    expect(first.bottleIds).toHaveLength(3);
    expect(first).not.toHaveProperty("replayed");
    const again = (await call<Added>("post", "/bottles", add, 201)).body;
    expect(again).toEqual({ ...first, replayed: true });
    expect(await bottleCount(householdId)).toBe(3);

    // Both at once: still one set.
    const key = randomUUID();
    const both = await Promise.all(
      [0, 1].map(() => call<Added>("post", "/bottles", { ...add, idempotencyKey: key }, 201)),
    );
    expect(both[0]!.body.bottleIds).toEqual(both[1]!.body.bottleIds);
    expect(both.filter((r) => r.body.replayed === true)).toHaveLength(1);
    expect(await bottleCount(householdId)).toBe(6);

    // The same key for something else (the answer was lost, the person changed the quantity and tried again) adds
    // nothing and answers the bottles that are already in, marked as such.
    const changed = (
      await call<Added>("post", "/bottles", { ...add, quantity: 5, year: 2019 }, 201)
    ).body;
    // what it describes is what was added then (three bottles of 2021), read back from the bottles themselves
    expect(changed).toMatchObject({
      wine: { id: wine.id },
      vintageId: first.vintageId,
      year: 2021,
      bottleIds: first.bottleIds,
      placed: 0,
      unplaced: 3,
      replayed: true,
      replayedDifferent: true,
    });
    await call("post", "/bottles", { ...add, idempotencyKey: "nope" }, 422);
    expect(await bottleCount(householdId)).toBe(6);

    // Without a key every request adds, as it always did.
    const plain = { wineId: add.wineId, year: add.year, quantity: add.quantity };
    const one = (await call<Added>("post", "/bottles", plain, 201)).body;
    const two = (await call<Added>("post", "/bottles", plain, 201)).body;
    expect(one.bottleIds).not.toEqual(two.bottleIds);
    expect(one).not.toHaveProperty("replayed");
    expect(await bottleCount(householdId)).toBe(12);
  });

  test("which adds already went through: only this household's known keys, with what was added", async ({
    page,
    browser,
    request,
  }) => {
    const { email, householdId } = await arrive(page, "addlookup");
    const { call } = await apiClient(request, email);
    const wine = (await call<{ id: string }>("post", "/wines", wineBody, 201)).body;
    const key = randomUUID();
    const never = randomUUID();
    const first = (
      await call<Added>(
        "post",
        "/bottles",
        { wineId: wine.id, year: 2021, quantity: 2, idempotencyKey: key },
        201,
      )
    ).body;
    interface Known {
      adds: Array<{ key: string; result: (Added & { wine: { id: string } }) | null }>;
    }
    const known = (await call<Known>("post", "/bottles/lookup", { keys: [never, key] }, 200)).body;
    expect(known.adds).toHaveLength(1);
    expect(known.adds[0]).toMatchObject({
      key,
      result: {
        wine: { id: wine.id },
        vintageId: first.vintageId,
        year: 2021,
        bottleIds: first.bottleIds,
        unplaced: 2,
        replayed: true,
      },
    });
    // Asking adds nothing, however often.
    await call("post", "/bottles/lookup", { keys: [key] }, 200);
    expect(await bottleCount(householdId)).toBe(2);
    // No keys, too many, or not UUIDs: refused.
    await call("post", "/bottles/lookup", { keys: [] }, 422);
    await call("post", "/bottles/lookup", { keys: ["nope"] }, 422);
    await call(
      "post",
      "/bottles/lookup",
      { keys: Array.from({ length: 31 }, () => randomUUID()) },
      422,
    );
    // Another household does not learn that the key exists.
    const context = await browser.newContext();
    const stranger = await arrive(await context.newPage(), "addlookupother");
    const theirs = await apiClient(request, stranger.email);
    await context.close();
    expect(
      (await theirs.call<Known>("post", "/bottles/lookup", { keys: [key] }, 200)).body.adds,
    ).toEqual([]);
  });

  test("a retry of an add on an exact spot gets its bottle back, not 'that spot was just taken'", async ({
    page,
    request,
  }) => {
    const { email, householdId } = await arrive(page, "addonceslot");
    const { call } = await apiClient(request, email);
    const wine = (await call<{ id: string }>("post", "/wines", wineBody, 201)).body;
    const place = (
      await call<{ id: string }>(
        "post",
        "/storage",
        { label: "Rack", kind: "rack", rows: 2, cols: 3 },
        201,
      )
    ).body;
    const add = {
      wineId: wine.id,
      year: 2020,
      quantity: 1,
      locationId: place.id,
      slot: { row: 2, col: 2 },
      idempotencyKey: randomUUID(),
    };
    const first = (await call<Added>("post", "/bottles", add, 201)).body;
    expect(first).toMatchObject({ placed: 1, unplaced: 0, firstSlot: { row: 2, col: 2 } });
    expect((await call<Added>("post", "/bottles", add, 201)).body).toEqual({
      ...first,
      replayed: true,
    });
    // Someone else asking for that spot (another key) is still told it is taken, and their key is not used up:
    const other = { ...add, idempotencyKey: randomUUID() };
    const taken = await call<{ error: { code: string } }>("post", "/bottles", other, 409);
    expect(taken.body.error.code).toBe("CONFLICT");
    expect(await bottleCount(householdId)).toBe(1);
    expect(
      await sql("select 1 from private.bottle_add_requests where household_id = $1", [householdId]),
    ).toHaveLength(1);
    // What is kept with a key is ids and numbers, never the wine.
    const [stored] = await sql<{ result: Record<string, unknown> }>(
      "select result from private.bottle_add_requests where household_id = $1",
      [householdId],
    );
    expect(Object.keys(stored!.result).sort()).toEqual([
      "bottleIds",
      "firstCol",
      "firstRow",
      "placed",
      "unplaced",
    ]);
  });
});
