import { randomUUID } from "node:crypto";
import { expect, test, type BrowserContextOptions } from "@playwright/test";
import {
  api,
  apiClient,
  arrive,
  bearer,
  makeJpeg,
  MILESTONE1_URL,
  sessionToken,
  sql,
  wineBody,
} from "./helpers";
import { modelCalls, programModel, wineLabel } from "./scan-helpers";
import { uniqueSize } from "./scanner2-kit";

/**
 * Whose batch, whose adds (Scanner 2.0, hardening sprint A.1): the two routes a device asks when it picks a batch
 * up again (`GET /scan-sessions/[id]/items`, `POST /bottles/lookup`) tell a person only about their own batch and
 * their own household's adds, and the Premium policy cannot be walked around through them. Over HTTP, with bearer
 * tokens, as any client could.
 *
 * The first cases of both routes are in e2e/scan-sessions-api.spec.ts; these add the ones it leaves out.
 */

type Request = Parameters<typeof api>[0];
interface Started {
  session: { id: string } | null;
}
interface Items {
  status: string;
  pending: number;
  items: Array<{ item: string; readings: number; result: Record<string, unknown> | null }>;
}
interface Added {
  vintageId: string;
  bottleIds: string[];
}
interface Known {
  adds: Array<{ key: string; result: Added | null }>;
}

const scan = (request: Request, token: string, photo: Buffer, extra: Record<string, string> = {}) =>
  request.post("/api/v1/scans", {
    headers: bearer(token),
    multipart: {
      photo: { name: "photo.jpg", mimeType: "image/jpeg", buffer: photo },
      side: "front",
      ...extra,
    },
  });
const bottleCount = async (householdId: string) =>
  (
    await sql<{ n: number }>(
      "select count(*)::int as n from public.bottles where household_id = $1",
      [householdId],
    )
  )[0]!.n;

test.describe("a batch's answers and a household's adds are nobody else's", () => {
  test("the answers kept for a batch are told to its starter only: not to a stranger, not to another member of the household, not without a session", async ({
    page,
    browser,
    request,
  }) => {
    const owner = await arrive(page, "secitems");
    const mine = await apiClient(request, owner.email);
    const { id } = (await mine.call<Started>("post", "/scan-sessions", {}, 201)).body.session!;
    const size = await uniqueSize();
    await programModel(size, { content: wineLabel() });
    const item = randomUUID();
    const answered = await scan(request, mine.token, await makeJpeg(page, size), {
      sessionId: id,
      sessionItem: item,
    });
    expect(answered.status()).toBe(200);
    const kept = (await mine.call<Items>("get", `/scan-sessions/${id}/items`, undefined, 200)).body;
    expect(kept.items.map((i) => [i.item, i.result !== null])).toEqual([[item, true]]);

    // A member of the same household who did not start it.
    const invite = (
      await mine.call<{ code: string }>("post", `/households/${owner.householdId}/invites`, {}, 201)
    ).body;
    const context = await browser.newContext(test.info().project.use as BrowserContextOptions);
    const member = await arrive(await context.newPage(), "secmember");
    const memberToken = await sessionToken(member.email);
    expect(
      (await api(request, memberToken, "post", "/households/join", { code: invite.code })).status(),
    ).toBe(200);
    expect(
      (
        await api(request, memberToken, "put", "/households/active", {
          householdId: owner.householdId,
        })
      ).status(),
    ).toBe(200);
    const me = (await (await api(request, memberToken, "get", "/me")).json()) as {
      activeHouseholdId: string;
    };
    expect(me.activeHouseholdId).toBe(owner.householdId);
    const asMember = await api(request, memberToken, "get", `/scan-sessions/${id}/items`);
    expect(asMember.status()).toBe(404);
    expect(await asMember.text()).not.toContain(item);
    // ...and they cannot scan into it either
    const memberSize = await uniqueSize();
    const intruded = await scan(request, memberToken, await makeJpeg(page, memberSize), {
      sessionId: id,
      sessionItem: randomUUID(),
    });
    expect(intruded.status()).toBe(404);
    expect(await modelCalls([memberSize])).toBe(0);

    // A stranger, with the batch's id and the photo's id in hand.
    const strangerContext = await browser.newContext(
      test.info().project.use as BrowserContextOptions,
    );
    const stranger = await arrive(await strangerContext.newPage(), "secstranger");
    const theirs = await apiClient(request, stranger.email);
    const asStranger = await api(request, theirs.token, "get", `/scan-sessions/${id}/items`);
    expect(asStranger.status()).toBe(404);
    expect(await asStranger.text()).not.toContain(item);
    // a stranger reusing the photo's id in a batch of their own learns nothing of the owner's answer
    const own = (await theirs.call<Started>("post", "/scan-sessions", {}, 201)).body.session!;
    const theirItems = (
      await theirs.call<Items>("get", `/scan-sessions/${own.id}/items`, undefined, 200)
    ).body;
    expect(theirItems.items).toEqual([]);

    // Nobody at all.
    const anonymous = await request.get(`/api/v1/scan-sessions/${id}/items`);
    expect([401, 403]).toContain(anonymous.status());
    expect(await anonymous.text()).not.toContain(item);

    // The owner's batch is as it was.
    expect(
      (await mine.call<Items>("get", `/scan-sessions/${id}/items`, undefined, 200)).body.items,
    ).toEqual(kept.items);
    await context.close();
    await strangerContext.close();
  });

  test("which adds went through: at most 30 keys a time, and a key of another household is neither told nor usable to reach its bottles", async ({
    page,
    browser,
    request,
  }) => {
    const owner = await arrive(page, "seclookup");
    const mine = await apiClient(request, owner.email);
    const wine = (await mine.call<{ id: string }>("post", "/wines", wineBody, 201)).body;
    const key = randomUUID();
    const first = (
      await mine.call<Added>(
        "post",
        "/bottles",
        { wineId: wine.id, year: 2020, quantity: 3, idempotencyKey: key },
        201,
      )
    ).body;
    expect(first.bottleIds).toHaveLength(3);

    // 30 keys is the most; one more is refused whole.
    const thirty = [key, ...Array.from({ length: 29 }, () => randomUUID())];
    const known = (await mine.call<Known>("post", "/bottles/lookup", { keys: thirty }, 200)).body;
    expect(known.adds.map((a) => a.key)).toEqual([key]);
    await mine.call("post", "/bottles/lookup", { keys: [...thirty, randomUUID()] }, 422);
    await mine.call("post", "/bottles/lookup", { keys: "all" }, 422);
    await mine.call("post", "/bottles/lookup", {}, 422);
    const anonymous = await request.post("/api/v1/bottles/lookup", { data: { keys: [key] } });
    expect([401, 403]).toContain(anonymous.status());
    expect(await anonymous.text()).not.toContain(first.bottleIds[0]!);

    // A stranger who knows the key.
    const context = await browser.newContext(test.info().project.use as BrowserContextOptions);
    const stranger = await arrive(await context.newPage(), "seclookupother");
    const theirs = await apiClient(request, stranger.email);
    const asked = await api(request, theirs.token, "post", "/bottles/lookup", { keys: [key] });
    expect(asked.status()).toBe(200);
    expect(((await asked.json()) as Known).adds).toEqual([]);
    expect(await asked.text()).not.toContain(first.vintageId);

    // The stranger adds bottles of their own with that very key: they get their own bottles, never the owner's.
    const theirWine = (await theirs.call<{ id: string }>("post", "/wines", wineBody, 201)).body;
    const collided = await theirs.call<Added>("post", "/bottles", {
      wineId: theirWine.id,
      year: 2020,
      quantity: 1,
      idempotencyKey: key,
    });
    expect(JSON.stringify(collided.body)).not.toContain(first.bottleIds[0]!);
    expect(JSON.stringify(collided.body)).not.toContain(first.vintageId);
    if (collided.status === 201) {
      expect(collided.body.bottleIds).toHaveLength(1);
      expect(await bottleCount(stranger.householdId)).toBe(1);
    } else {
      // refused is fine too, as long as nothing of the owner's was told or touched
      expect(collided.status).toBeGreaterThanOrEqual(400);
      expect(await bottleCount(stranger.householdId)).toBe(0);
    }
    // the owner's add is untouched, and still answers the owner
    expect(await bottleCount(owner.householdId)).toBe(3);
    const again = (await mine.call<Known>("post", "/bottles/lookup", { keys: [key] }, 200)).body;
    expect(again.adds).toHaveLength(1);
    expect(again.adds[0]!.result!.bottleIds).toEqual(first.bottleIds);
    await context.close();
  });
});

test.describe("under the Premium policy, the recovery routes open nothing", () => {
  test.use({ baseURL: MILESTONE1_URL });

  test("without Premium: no batch through a made-up or borrowed id, nothing read or kept for it; adds are still looked up, as they are free", async ({
    page,
    browser,
    request,
  }) => {
    const free = await arrive(page, "secfree");
    const mine = await apiClient(request, free.email);
    const refused = await mine.call<{ error: { code: string } }>("post", "/scan-sessions", {});
    expect(refused.status).toBe(403);
    expect(refused.body.error.code).toBe("FORBIDDEN");

    // A batch id that was made up.
    const size = await uniqueSize();
    await programModel(size, { content: wineLabel() });
    const photo = await makeJpeg(page, size);
    const madeUp = randomUUID();
    const first = await scan(request, mine.token, photo, {
      sessionId: madeUp,
      sessionItem: randomUUID(),
    });
    expect(first.status()).toBe(404);
    await mine.call("get", `/scan-sessions/${madeUp}/items`, undefined, 404);

    // A real batch of a household that has Premium, borrowed.
    const context = await browser.newContext({
      ...(test.info().project.use as BrowserContextOptions),
      baseURL: MILESTONE1_URL,
    });
    const paying = await arrive(await context.newPage(), "secpaying");
    await sql("select public.scan_plan_set($1, 'premium')", [paying.householdId]);
    const theirs = await apiClient(request, paying.email);
    const session = (await theirs.call<Started>("post", "/scan-sessions", {}, 201)).body.session!;
    const borrowed = await scan(request, mine.token, photo, {
      sessionId: session.id,
      sessionItem: randomUUID(),
    });
    expect(borrowed.status()).toBe(404);
    await mine.call("get", `/scan-sessions/${session.id}/items`, undefined, 404);
    await mine.call("post", `/scan-sessions/${session.id}/complete`, {
      winesAdded: 0,
      bottlesAdded: 0,
      skipped: 0,
      failed: 0,
      photosContributed: 0,
    });
    // Nothing was read or kept for any of it, and the paying household's batch is open and empty.
    expect(await modelCalls([size])).toBe(0);
    expect(
      await sql("select 1 from public.bottle_images where household_id = $1", [free.householdId]),
    ).toEqual([]);
    expect(
      await sql("select 1 from private.scan_sessions where household_id = $1", [free.householdId]),
    ).toEqual([]);
    expect(
      await sql<{ status: string; photo_count: number }>(
        "select status, photo_count from private.scan_sessions where id = $1",
        [session.id],
      ),
    ).toEqual([{ status: "open", photo_count: 0 }]);

    // Looking adds up is not part of Bulk Scan: it answers this household's own keys, and only those.
    const wine = (await mine.call<{ id: string }>("post", "/wines", wineBody, 201)).body;
    const key = randomUUID();
    await mine.call(
      "post",
      "/bottles",
      { wineId: wine.id, year: 2021, quantity: 1, idempotencyKey: key },
      201,
    );
    expect(
      (await mine.call<Known>("post", "/bottles/lookup", { keys: [key] }, 200)).body.adds,
    ).toHaveLength(1);
    expect(
      (await theirs.call<Known>("post", "/bottles/lookup", { keys: [key] }, 200)).body.adds,
    ).toEqual([]);
    await context.close();
  });
});
