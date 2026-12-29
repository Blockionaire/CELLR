import type { CreateWine, WineSummary, WishlistItem } from "@cellr/domain";
import { describe, expect, it, vi } from "vitest";
import { createApiClient, type ApiClient, type Fetch } from "../../api/client";
import { withWriteFaults } from "../../api/faults";
import { addWish, fetchWishlist, updateWish } from "../../api/wishlist";
import { createWrite } from "../../api/write-runner";
import { jsonResponse } from "../../test/fakes";
import { fakeCellr } from "../../test/fake-cellr";
import {
  boughtTheWish,
  checkWish,
  createPutBack,
  createWishAdd,
  createWishEdit,
  EMPTY_WISH,
  takeOff,
  wineOfWish,
  wishTextOf,
  type WishAdded,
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
  const network = vi.fn<Fetch>((i, init) => server.fetch(i, init));
  const renewed = vi.fn(async () => "access-a");
  const { fetch, faults } = withWriteFaults(network);
  const api: ApiClient = createApiClient({
    baseUrl: "http://192.168.1.20:3000",
    session: { accessToken: async () => "access-a", renew: renewed, epoch: () => 1 },
    fetch,
  });
  const sent = (method: string, path: string) =>
    server.requests.filter((r) => r.method === method && r.path === path).length;
  return { h, api, faults, sent, server, network, renewed };
}
const existing = { kind: "existing", wine: WINE } as const;
// The stand-in's own ids are no UUIDs, which a wish asks for: this new wine exists already under its producer.
const typed = {
  kind: "new",
  wine: { producer: WINE.producer, name: WINE.name, type: "red" } as CreateWine,
} as const;
/** The screen the write began on is still there. */
const here = () => true;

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
    const one = createWrite<WishAdded>();
    expect(await one.run(createWishAdd(api, here).send(existing, PLAIN))).toMatchObject({
      status: "done",
      result: { kind: "added", mine: true, wish: { wineId: WINE.id, year: null } },
    });
    const two = createWrite<WishAdded>();
    expect(await two.run(createWishAdd(api, here).send(existing, PLAIN))).toMatchObject({
      status: "failed",
      uncertain: false,
    });
    expect(h.wishes).toHaveLength(1);
  });

  it("after a lost answer the same wish tried again is done, once on the list", async () => {
    const { h, api, faults } = setup();
    const add = createWishAdd(api, here);
    const write = createWrite<WishAdded>();
    faults.dropNextWriteResponse();
    expect(await write.run(add.send(existing, PLAIN))).toMatchObject({
      status: "failed",
      uncertain: true,
    });
    expect(add.open()).toBe(true);
    expect(await write.run(add.send(existing, PLAIN))).toMatchObject({
      status: "done",
      // it may be another member's very same wish: it is not offered to be undone
      result: { kind: "added", mine: false },
    });
    expect(add.open()).toBe(false);
    expect(h.wishes).toHaveLength(1);
  });

  it("after an attempt that never arrived, another member's wish for that wine and vintage is not taken for ours", async () => {
    for (const theirs of [{ note: "for Bea" }, { maxPriceCents: 9900 }]) {
      const { h, api, network } = setup();
      const add = createWishAdd(api, here);
      const write = createWrite<WishAdded>();
      network.mockRejectedValueOnce(new TypeError("Network request failed"));
      expect(await write.run(add.send(existing, PLAIN))).toMatchObject({ uncertain: true });
      await addWish(api, { wineId: WINE.id, ...PLAIN, ...theirs });
      expect(await write.run(add.send(existing, PLAIN))).toMatchObject({
        status: "failed",
        error: { code: "CONFLICT" },
      });
      expect(add.open()).toBe(false); // known now: ours is not there
      expect(h.wishes).toMatchObject([theirs]);
    }
  });

  it("when the list cannot be read after such a refusal, nothing is claimed and the next try finds out", async () => {
    const { h, api, faults, network, server } = setup();
    const add = createWishAdd(api, here);
    const write = createWrite<WishAdded>();
    faults.dropNextWriteResponse();
    await write.run(add.send(existing, PLAIN));
    network
      .mockImplementationOnce((i, init) => server.fetch(i, init)) // the refusal
      .mockRejectedValueOnce(new TypeError("Network request failed")); // the list
    expect(await write.run(add.send(existing, PLAIN))).toMatchObject({
      status: "failed",
      uncertain: true,
    });
    expect(add.open()).toBe(true);
    expect(await write.run(add.send(existing, PLAIN))).toMatchObject({ status: "done" });
    expect(h.wishes).toHaveLength(1);
  });

  it("a lost answer, then another vintage: the first is settled before anything more is sent", async () => {
    const { h, api, faults, sent } = setup();
    const add = createWishAdd(api, here);
    const write = createWrite<WishAdded>();
    const first = { ...PLAIN, year: 2015 };
    const second = { ...PLAIN, year: 2016 };
    faults.dropNextWriteResponse();
    await write.run(add.send(existing, first));
    expect(await write.run(add.send(existing, second))).toMatchObject({
      status: "done",
      result: { kind: "earlier", exact: true, wish: { wineId: WINE.id, year: 2015 } },
    });
    expect(sent("POST", "/wishlist")).toBe(1);
    expect(h.wishes).toMatchObject([{ year: 2015 }]);
    // Told so, the person may still want the other one as well.
    expect(await write.run(add.send(existing, second))).toMatchObject({
      result: { kind: "added" },
    });
    expect(h.wishes).toHaveLength(2);
  });

  it("a lost answer, another member changes that wish, then another vintage: still told, and nothing is sent", async () => {
    for (const theirs of [{ note: "changed by Bea" }, { maxPriceCents: 9900 }]) {
      const { h, api, faults, sent } = setup();
      const add = createWishAdd(api, here);
      const write = createWrite<WishAdded>();
      faults.dropNextWriteResponse();
      await write.run(add.send(existing, { ...PLAIN, year: 2015 }));
      await updateWish(api, h.wishes[0]!.id, theirs);
      expect(await write.run(add.send(existing, { ...PLAIN, year: 2016 }))).toMatchObject({
        status: "done",
        result: { kind: "earlier", exact: false, wish: { year: 2015, ...theirs } },
      });
      expect(sent("POST", "/wishlist")).toBe(1);
      expect(h.wishes).toMatchObject([{ year: 2015, ...theirs }]);
    }
  });

  it("an attempt that never arrived, then another vintage: only the other vintage is added", async () => {
    const { h, api, network } = setup();
    const add = createWishAdd(api, here);
    const write = createWrite<WishAdded>();
    network.mockRejectedValueOnce(new TypeError("Network request failed"));
    await write.run(add.send(existing, { ...PLAIN, year: 2015 }));
    expect(await write.run(add.send(existing, { ...PLAIN, year: 2016 }))).toMatchObject({
      result: { kind: "added" },
    });
    expect(h.wishes).toMatchObject([{ year: 2016 }]);
  });

  it("while the list cannot be read, changed details are not sent", async () => {
    const { h, api, faults, network, sent } = setup();
    const add = createWishAdd(api, here);
    const write = createWrite<WishAdded>();
    faults.dropNextWriteResponse();
    await write.run(add.send(existing, { ...PLAIN, year: 2015 }));
    network.mockRejectedValueOnce(new TypeError("Network request failed"));
    expect(await write.run(add.send(existing, { ...PLAIN, year: 2016 }))).toMatchObject({
      status: "failed",
    });
    expect(add.open()).toBe(true);
    expect(sent("POST", "/wishlist")).toBe(1);
    expect(h.wishes).toHaveLength(1);
  });

  it("makes a new wine once over all attempts", async () => {
    const { h, api, faults, sent } = setup();
    const add = createWishAdd(api, here);
    const write = createWrite<WishAdded>();
    faults.dropNextWriteResponse(); // the wine's answer is lost
    expect(await write.run(add.send(typed, PLAIN))).toMatchObject({ status: "failed" });
    expect(h.wishes).toHaveLength(0);
    expect(await write.run(add.send(typed, PLAIN))).toMatchObject({ status: "done" });
    expect(await write.run(add.send(typed, { ...PLAIN, year: 2016 }))).toMatchObject({
      status: "done",
    });
    expect(sent("POST", "/wines")).toBe(2);
    expect(h.wines).toHaveLength(1);
    expect(h.wishes).toHaveLength(2);
  });
});

describe("a wish belongs to the household it was begun in", () => {
  /** Household B is made active, and the screen of A goes with it (it is keyed by person and household). */
  function twoHouseholds() {
    const s = setup();
    const b = s.server.household("Household B", [WINE]);
    let onScreen = true;
    return {
      ...s,
      b,
      current: () => onScreen,
      switchToB: () => {
        s.server.member("user-a", b, "access-a", "access-new");
        onScreen = false;
      },
    };
  }

  it("a switch while the new wine is being made: A's wish and note are sent nowhere", async () => {
    const { h, b, api, network, server, current, switchToB, sent } = twoHouseholds();
    network.mockImplementationOnce(async (i, init) => {
      const response = await server.fetch(i, init); // POST /wines, in A
      switchToB();
      return response;
    });
    const write = createWrite<WishAdded>({ current });
    const add = createWishAdd(api, current);
    expect(await write.run(add.send(typed, { ...PLAIN, note: "secret of A" }))).toEqual({
      status: "dropped",
    });
    expect(sent("POST", "/wines")).toBe(1);
    expect(sent("POST", "/wishlist")).toBe(0);
    expect([...h.wishes, ...b.wishes]).toEqual([]);
  });

  it("a switch while the token is renewed: the second request does not leave", async () => {
    const { h, b, api, network, current, switchToB, renewed, sent } = twoHouseholds();
    network.mockResolvedValueOnce(jsonResponse(401, { error: { code: "UNAUTHENTICATED" } }));
    renewed.mockImplementationOnce(async () => {
      switchToB();
      return "access-new";
    });
    const write = createWrite<WishAdded>({ current });
    const add = createWishAdd(api, current);
    expect(await write.run(add.send(existing, { ...PLAIN, note: "secret of A" }))).toEqual({
      status: "dropped",
    });
    expect(renewed).toHaveBeenCalledTimes(1);
    expect(sent("POST", "/wishlist")).toBe(0);
    expect([...h.wishes, ...b.wishes]).toEqual([]);
  });

  it("an edit or a removal after a switch, or whose token is renewed during one, does not leave", async () => {
    const NOTE = "note of A";
    for (const during of [false, true])
      for (const method of ["PATCH", "DELETE"]) {
        const { h, api, network, current, switchToB, renewed, sent } = twoHouseholds();
        await addWish(api, { wineId: WINE.id, ...PLAIN, note: NOTE });
        const item = (await fetchWishlist(api)).items[0]!;
        if (during) {
          network.mockResolvedValueOnce(jsonResponse(401, { error: { code: "UNAUTHENTICATED" } }));
          renewed.mockImplementationOnce(async () => {
            switchToB();
            return "access-new";
          });
        } else switchToB();
        const outcome =
          method === "PATCH"
            ? await createWrite<WishlistItem>({ current }).run(
                createWishEdit(api, item, current).send({ note: "changed" }),
              )
            : await createWrite<"removed">({ current }).run(() => takeOff(api, item.id, current));
        expect(outcome).toEqual({ status: "dropped" });
        expect(renewed).toHaveBeenCalledTimes(during ? 1 : 0);
        expect(sent(method, `/wishlist/${item.id}`)).toBe(0);
        expect(h.wishes).toMatchObject([{ note: NOTE }]);
      }
  });

  it("Undo after a switch puts nothing in the other household", async () => {
    const { b, api, current, switchToB } = twoHouseholds();
    await addWish(api, { wineId: WINE.id, ...PLAIN, note: "secret of A" });
    const item = (await fetchWishlist(api)).items[0]!;
    await takeOff(api, item.id, here);
    const back = createPutBack(api, item, current);
    switchToB();
    expect(await createWrite<"back">({ current }).run(back.send)).toEqual({ status: "dropped" });
    expect(b.wishes).toEqual([]);
  });
});

describe("removing, undoing and editing", () => {
  async function withWish() {
    const s = setup();
    await addWish(s.api, {
      wineId: WINE.id,
      year: 2016,
      maxPriceCents: 2450,
      note: "for Easter",
    });
    const item = (await fetchWishlist(s.api)).items[0]!;
    return { ...s, item };
  }

  it("a wish that is gone already is off the list too", async () => {
    const { h, api, item, faults } = await withWish();
    const write = createWrite<"removed">();
    faults.dropNextWriteResponse();
    expect(await write.run(() => takeOff(api, item.id, here))).toMatchObject({ uncertain: true });
    expect(await write.run(() => takeOff(api, item.id, here))).toMatchObject({ status: "done" });
    expect(h.wishes).toEqual([]);
  });

  it("Undo brings back the same values, once, also after a lost answer", async () => {
    const { h, api, item, faults } = await withWish();
    await takeOff(api, item.id, here);
    const back = createPutBack(api, item, here);
    const write = createWrite<"back">();
    faults.dropNextWriteResponse();
    await write.run(back.send);
    expect(await write.run(back.send)).toMatchObject({ status: "done" });
    expect(h.wishes).toMatchObject([
      { wineId: WINE.id, year: 2016, maxPriceCents: 2450, note: "for Easter" },
    ]);
  });

  it("Undo does not take another member's wish for the one that was removed", async () => {
    const { h, api, item, network } = await withWish();
    await takeOff(api, item.id, here);
    const back = createPutBack(api, item, here);
    const write = createWrite<"back">();
    network.mockRejectedValueOnce(new TypeError("Network request failed"));
    expect(await write.run(back.send)).toMatchObject({ uncertain: true });
    await addWish(api, { wineId: WINE.id, year: 2016, maxPriceCents: 2450, note: "for Bea" });
    expect(await write.run(back.send)).toMatchObject({
      status: "failed",
      error: { code: "CONFLICT" },
    });
    expect(h.wishes).toMatchObject([{ note: "for Bea" }]);
  });

  it("an edit sends only what was changed: another member's change stays", async () => {
    const { h, api, item } = await withWish();
    const edit = createWishEdit(api, item, here);
    await updateWish(api, item.id, { note: "changed by Bea" });
    const patch = edit.patch({ year: 2016, maxPriceCents: 3000, note: "for Easter" });
    expect(patch).toEqual({ maxPriceCents: 3000 });
    await edit.send(patch!)();
    expect(h.wishes[0]).toMatchObject({ year: 2016, maxPriceCents: 3000, note: "changed by Bea" });
  });

  it("an edit clears what was emptied, and has nothing to send when nothing changed", async () => {
    const { h, api, item } = await withWish();
    const edit = createWishEdit(api, item, here);
    expect(edit.patch({ year: 2016, maxPriceCents: 2450, note: "for Easter" })).toBeNull();
    await edit.send(edit.patch(PLAIN)!)();
    expect(h.wishes[0]).toMatchObject(PLAIN);
  });

  it("a field sent without an answer and typed back is sent again: the server may have the other value", async () => {
    const { h, api, item, faults } = await withWish();
    const edit = createWishEdit(api, item, here);
    faults.dropNextWriteResponse();
    await expect(edit.send({ note: "a mistake" })()).rejects.toMatchObject({ code: "NETWORK" });
    expect(h.wishes[0]).toMatchObject({ note: "a mistake" });
    const patch = edit.patch({ year: 2016, maxPriceCents: 2450, note: "for Easter" });
    expect(patch).toEqual({ note: "for Easter" });
    await edit.send(patch!)();
    expect(h.wishes[0]).toMatchObject({ note: "for Easter" });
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
