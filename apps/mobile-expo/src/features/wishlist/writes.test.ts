import type { CreateWine, WineSummary, WishlistItem } from "@cellr/domain";
import { describe, expect, it, vi } from "vitest";
import { createApiClient, type ApiClient, type Fetch } from "../../api/client";
import { withWriteFaults } from "../../api/faults";
import { fetchWishlist, updateWish } from "../../api/wishlist";
import { createWrite } from "../../api/write-runner";
import { fakeCellr } from "../../test/fake-cellr";
import {
  boughtTheWish,
  checkWish,
  createWishAdd,
  EMPTY_WISH,
  putBack,
  putBackSettled,
  takeOff,
  wineOfWish,
  wishTextOf,
} from "./writes";

/**
 * The wishlist's writes against the stand-in server, through the real API client and the app's write runner. The
 * debug switch drops a write's answer after the server did it (api/faults.ts).
 */

const WINE: WineSummary = {
  id: "11111111-1111-4111-8111-111111111111",
  producer: "Domaine Fictif",
  name: "Cuvée Alpha",
  type: "red",
  countryCode: "FR",
  region: "Bourgogne",
};
const PLAIN = { year: null, maxPriceCents: null, note: null };

function setup() {
  const server = fakeCellr();
  const h = server.household("Household A", [WINE]);
  server.member("user-a", h, "access-a");
  const { fetch, faults } = withWriteFaults(vi.fn<Fetch>((i, init) => server.fetch(i, init)));
  const api: ApiClient = createApiClient({
    baseUrl: "http://192.168.1.20:3000",
    session: { accessToken: async () => "access-a", renew: async () => "access-a", epoch: () => 1 },
    fetch,
  });
  const sent = (method: string, path: string) =>
    server.requests.filter((r) => r.method === method && r.path === path).length;
  return { h, api, faults, sent };
}
const existing = { kind: "existing", wine: WINE } as const;

describe("what is typed about a wish", () => {
  it("reads any vintage, a price and a note, and says which field is wrong", () => {
    expect(checkWish(EMPTY_WISH)).toEqual({ ok: true, values: PLAIN });
    expect(checkWish({ year: "2016", price: "24,50", note: " for Easter " })).toEqual({
      ok: true,
      values: { year: 2016, maxPriceCents: 2450, note: "for Easter" },
    });
    expect(checkWish({ year: "16", price: "cheap", note: "" })).toEqual({
      ok: false,
      year: true,
      price: true,
    });
  });

  it("starts editing from the wish's own values", () => {
    const values = { year: 2016, maxPriceCents: 2450, note: "for Easter" };
    expect(checkWish(wishTextOf(values))).toEqual({ ok: true, values });
    expect(wishTextOf(PLAIN)).toEqual(EMPTY_WISH);
  });
});

describe("adding a wish", () => {
  it("puts it on the list, and refuses the same wine and vintage a second time", async () => {
    const { h, api } = setup();
    const first = createWishAdd(api);
    const one = createWrite<"added">();
    expect(await one.run(first.send(existing, PLAIN), first.settled)).toMatchObject({
      status: "done",
      repeated: false,
    });
    const second = createWishAdd(api);
    const two = createWrite<"added">();
    expect(await two.run(second.send(existing, PLAIN), second.settled)).toMatchObject({
      status: "failed",
      uncertain: false,
    });
    expect(h.wishes).toHaveLength(1);
  });

  it("after a lost answer the same wish tried again is done, once on the list", async () => {
    const { h, api, faults } = setup();
    const add = createWishAdd(api);
    const write = createWrite<"added">();
    faults.dropNextWriteResponse();
    expect(await write.run(add.send(existing, PLAIN), add.settled)).toMatchObject({
      status: "failed",
      uncertain: true,
    });
    expect(await write.run(add.send(existing, PLAIN), add.settled)).toMatchObject({
      status: "done",
      repeated: true,
    });
    expect(h.wishes).toHaveLength(1);
  });

  it("after a lost answer, other values are not said to be saved", async () => {
    const { h, api, faults } = setup();
    const add = createWishAdd(api);
    const write = createWrite<"added">();
    faults.dropNextWriteResponse();
    await write.run(add.send(existing, PLAIN), add.settled);
    const changed = { ...PLAIN, note: "only at the shop" };
    expect(await write.run(add.send(existing, changed), add.settled)).toMatchObject({
      status: "failed",
    });
    expect(h.wishes).toMatchObject([{ note: null }]);
  });

  it("makes a new wine once over all attempts", async () => {
    const { h, api, faults, sent } = setup();
    // The stand-in's own ids are no UUIDs, which a wish asks for: the wine exists already under this producer.
    const typed = { producer: WINE.producer, name: WINE.name, type: "red" } as CreateWine;
    const add = createWishAdd(api);
    const write = createWrite<"added">();
    const choice = { kind: "new", wine: typed } as const;
    faults.dropNextWriteResponse(); // the wine's answer is lost
    expect(await write.run(add.send(choice, PLAIN), add.settled)).toMatchObject({
      status: "failed",
    });
    expect(h.wishes).toHaveLength(0);
    faults.dropNextWriteResponse(); // the wine's again
    await write.run(add.send(choice, PLAIN), add.settled);
    expect(await write.run(add.send(choice, PLAIN), add.settled)).toMatchObject({ status: "done" });
    expect(await write.run(add.send(choice, { ...PLAIN, year: 2016 }), add.settled)).toMatchObject({
      status: "done",
    });
    expect(sent("POST", "/wines")).toBe(3);
    expect(h.wines).toHaveLength(1);
    expect(h.wishes).toHaveLength(2);
  });
});

describe("removing, undoing and editing", () => {
  async function withWish() {
    const s = setup();
    const add = createWishAdd(s.api);
    await add.send(existing, { year: 2016, maxPriceCents: 2450, note: "for Easter" })();
    const item = (await fetchWishlist(s.api)).items[0]!;
    return { ...s, item };
  }

  it("a wish that is gone already is off the list too", async () => {
    const { h, api, item, faults } = await withWish();
    const write = createWrite<"removed">();
    faults.dropNextWriteResponse();
    expect(await write.run(() => takeOff(api, item.id))).toMatchObject({ uncertain: true });
    expect(await write.run(() => takeOff(api, item.id))).toMatchObject({ status: "done" });
    expect(h.wishes).toEqual([]);
  });

  it("Undo brings back the same values, once, also after a lost answer", async () => {
    const { h, api, item, faults } = await withWish();
    await takeOff(api, item.id);
    const write = createWrite<"back">();
    faults.dropNextWriteResponse();
    await write.run(putBack(api, item), putBackSettled);
    expect(await write.run(putBack(api, item), putBackSettled)).toMatchObject({ status: "done" });
    expect(h.wishes).toMatchObject([
      { wineId: WINE.id, year: 2016, maxPriceCents: 2450, note: "for Easter" },
    ]);
  });

  it("an edit replaces the three values, and clears what was emptied", async () => {
    const { h, api, item } = await withWish();
    await updateWish(api, item.id, PLAIN);
    expect(h.wishes[0]).toMatchObject(PLAIN);
  });
});

describe("Bought it", () => {
  const item: WishlistItem = {
    id: "wish-1",
    wineId: WINE.id,
    producer: WINE.producer,
    wineName: WINE.name,
    type: "red",
    region: "Bourgogne",
    countryCode: "FR",
    year: 2016,
    note: null,
    maxPriceCents: null,
    inCellar: 0,
    addedAt: "2026-12-22T18:00:00.000Z",
  };
  it("starts the add with the wish's wine, and counts only bottles of that wine as bought", () => {
    expect(wineOfWish(item)).toEqual(WINE);
    const saved = (wine: WineSummary) => ({ wine }) as Parameters<typeof boughtTheWish>[1];
    expect(boughtTheWish(item, saved(WINE))).toBe(true);
    expect(boughtTheWish(item, saved({ ...WINE, id: "another" }))).toBe(false);
  });
});
