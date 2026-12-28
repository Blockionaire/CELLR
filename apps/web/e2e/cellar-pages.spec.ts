import { expect, test } from "@playwright/test";
import type { CellarPages, CellarView } from "@cellr/domain";
import { aiWindow, apiClient, arrive, sql, uniqueEmail, wineBody } from "./helpers";

/**
 * GET /cellar/pages against the real database and data API: many wines' pages in one answer are what each wine's own
 * three routes say, and a wine of another household is no more than an id that is not there.
 */
type Call = Awaited<ReturnType<typeof apiClient>>["call"];

const one = async (call: Call, id: string) => ({
  page: (await call("get", `/cellar/${id}`, undefined, 200)).body,
  insight: (await call("get", `/cellar/${id}/insight`, undefined, 200)).body,
  extras: (await call("get", `/cellar/${id}/extras`, undefined, 200)).body,
});

/** Adds bottles of a new wine and gives its vintage and the bottles. */
async function add(call: Call, name: string, quantity: number, year = 2019) {
  const wine = (await call<{ id: string }>("post", "/wines", { ...wineBody, name }, 201)).body;
  return (
    await call<{ vintageId: string; bottleIds: string[] }>(
      "post",
      "/bottles",
      { wineId: wine.id, year, quantity, priceCents: 2500 },
      201,
    )
  ).body;
}

test("the pages of many wines at once are each wine's own answers; another household's is only an id", async ({
  page,
  request,
}) => {
  const { email, householdId } = await arrive(page, "pages");
  const { call } = await apiClient(request, email);
  const full = await add(call, "Cuvée Pleine", 3);
  const plain = await add(call, "Cuvée Simple", 1);
  const [opened, gift] = full.bottleIds;
  await call("patch", `/bottles/${opened}`, { action: "open" }, 200);
  await call("put", `/bottles/${opened}/tasting`, { score: 8, note: "Très bon" }, 200);
  await call(
    "put",
    `/bottles/${gift}/extras`,
    { acquiredHow: "gift", giftFrom: "A friend", occasionTitle: null, occasionOn: null },
    200,
  );
  await aiWindow(householdId, "Cuvée Pleine", 2027, 2033);
  await call("put", `/cellar/${full.vintageId}/insight`, { myValueCents: 4200 }, 200);
  await sql(
    `insert into public.vintage_valuations
       (household_id, vintage_id, low_cents, high_cents, currency, basis, model)
     values ($1, $2, 3000, 5000, 'EUR', 'Shops', 'test')`,
    [householdId, full.vintageId],
  );

  // someone else, with a wine of their own
  const other = await apiClient(request, uniqueEmail("pages-other"));
  await other.call("post", "/households", { name: "Elsewhere" }, 201);
  const theirs = await add(other.call, "Cuvée Privée", 1);

  const nobodys = "00000000-0000-4000-8000-000000000000";
  const ids = [plain.vintageId, theirs.vintageId, full.vintageId, nobodys, "no-id"];
  const answer = (
    await call<CellarPages>("get", `/cellar/pages?ids=${ids.join(",")}`, undefined, 200)
  ).body;
  expect(answer.items).toEqual([await one(call, plain.vintageId), await one(call, full.vintageId)]);
  expect(answer.missing).toEqual([theirs.vintageId, nobodys, "no-id"]);
  expect(answer.more).toEqual([]);
  expect(answer.householdId).toBe(householdId);
  expect(JSON.stringify(answer)).not.toContain("Privée");
  expect(answer.items[1]).toMatchObject({
    page: {
      drink: { from: 2027, until: 2033 },
      opened: [{ id: opened }],
      tastings: [{ note: "Très bon", mine: true }],
    },
    insight: { myValueCents: 4200, valuation: { lowCents: 3000 } },
    extras: { ready: true, items: [{ bottleId: gift, giftFrom: "A friend" }] },
  });

  // the list says whose value it is, so that a copy can be held against it
  const list = (await call<CellarView>("get", "/cellar", undefined, 200)).body;
  const worth = (id: string) => list.items.find((i) => i.vintageId === id)?.worth;
  expect(worth(full.vintageId)).toMatchObject({ cents: 8400, counted: 2, own: true });
  expect(worth(plain.vintageId)).not.toHaveProperty("own");

  await call("get", "/cellar/pages", undefined, 422);
});
