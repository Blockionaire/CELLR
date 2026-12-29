import type { WineSummary, WishlistItem } from "@cellr/domain";
import { describe, expect, it, vi } from "vitest";
import { ApiError, createApiClient, type ApiClient } from "../../api/client";
import { withWriteFaults } from "../../api/faults";
import { addWish, fetchWish, fetchWishlist } from "../../api/wishlist";
import { createWrite, type WriteState } from "../../api/write-runner";
import { fakeCellr } from "../../test/fake-cellr";
import { realRouter } from "../../test/real-router";
import { leaveWish, otherWishes, wishPage, type WishPage } from "./wish-page";
import { createPutBack, takeOff } from "./writes";

/**
 * A wish's card while it is taken off, put back and left, against the stand-in server and with the app's own write
 * runner: what the screen shows at every moment, in the order the screen hears of it.
 */
const WINE: WineSummary = {
  id: "11111111-1111-4111-8111-111111111111",
  producer: "Domaine Fictif",
  name: "Cuvée Alpha",
  type: "red",
  countryCode: "FR",
  region: "Bourgogne",
};
const here = () => true;

async function opened() {
  const server = fakeCellr();
  const h = server.household("Household A", [WINE]);
  server.member("user-a", h, "access-a");
  const { fetch, faults } = withWriteFaults((i, init) => server.fetch(i, init));
  const api: ApiClient = createApiClient({
    baseUrl: "http://192.168.1.20:3000",
    session: { accessToken: async () => "access-a", renew: async () => "access-a", epoch: () => 1 },
    fetch,
  });
  await addWish(api, { wineId: WINE.id, year: 2016, maxPriceCents: 2450, note: "for Easter" });
  const wish = (await fetchWishlist(api)).items[0]!;

  // what the screen holds (wish-screen.tsx): the card's answer, why it failed last, the removal and its Undo
  let error: unknown = null;
  let removal: WriteState<"removed"> = { status: "idle" };
  let undo: ReturnType<typeof createPutBack> | null = null;
  const seen: WishPage[] = [];
  const look = () => {
    const page = wishPage({ removed: undo !== null, removal, error, hasCard: true });
    if (seen.at(-1) !== page) seen.push(page);
    return page;
  };
  const readAgain = async () => {
    error = await fetchWish(api, wish.id).then(
      () => null,
      (e: unknown) => e,
    );
    look();
  };
  const write = createWrite<"removed">({
    onChange: (next) => {
      removal = next;
      look();
    },
    refresh: readAgain,
  });
  const remove = async () => {
    const done = await write.run(() => takeOff(api, wish.id, here));
    if (done.status === "done") undo = createPutBack(api, wish, here);
    look();
    return done.status;
  };
  look();
  return { h, api, wish, faults, seen, look, readAgain, remove, undo: () => undo! };
}

describe("a wish's card", () => {
  it("goes from the card to removed, though the card hears first that it is gone", async () => {
    const s = await opened();
    expect(await s.remove()).toBe("done");
    expect(s.seen).toEqual(["card", "removed"]);
    await s.readAgain(); // and a refresh later on changes nothing
    expect(s.look()).toBe("removed");
    expect(s.h.wishes).toEqual([]);
  });

  it("whose removal got no answer stays, also when a refresh finds it gone, and trying again removes it", async () => {
    const s = await opened();
    s.faults.dropNextWriteResponse();
    expect(await s.remove()).toBe("failed");
    await s.readAgain();
    expect(s.look()).toBe("card");
    expect(await s.remove()).toBe("done");
    expect(s.seen).toEqual(["card", "removed"]);
  });

  it("brings the same wish back with Undo, as a new one", async () => {
    const s = await opened();
    await s.remove();
    await s.undo().send();
    expect(s.h.wishes).toMatchObject([{ wineId: WINE.id, year: 2016, note: "for Easter" }]);
    expect(s.h.wishes[0]!.id).not.toBe(s.wish.id);
  });

  it("says that it is no longer on the list when someone else took it off", async () => {
    const s = await opened();
    await takeOff(s.api, s.wish.id, here);
    await s.readAgain();
    expect(s.seen).toEqual(["card", "gone"]);
  });

  it("without anything to show is loading, or says what failed, but never fails over its own removal", () => {
    const idle = { removed: false, removal: { status: "idle" }, hasCard: false } as const;
    const offline = new ApiError("NETWORK", "No connection", true);
    expect(wishPage({ ...idle, error: null })).toBe("loading");
    expect(wishPage({ ...idle, error: offline })).toBe("failed");
    expect(wishPage({ ...idle, hasCard: true, error: offline })).toBe("card");
    const removal = { status: "pending", attempts: 1, uncertain: false } as const;
    const gone = new ApiError("NOT_FOUND", "Not found", false);
    expect(wishPage({ ...idle, removal, error: gone })).toBe("loading");
  });

  it("is left for the list it was opened from, in the same place, or for the list when it was the first page", () => {
    const r = realRouter();
    r.navigate("/profile");
    r.push("/wishlist");
    const list = r.stack();
    r.push({ pathname: "/wishlist/[id]", params: { id: "wish-1" } });
    leaveWish({ canGoBack: () => r.stack().length > 1, back: r.back, replace: r.replace });
    expect(r.at()).toBe("wishlist/index");
    expect(r.stack()).toEqual(list);

    const alone = { canGoBack: () => false, back: vi.fn(), replace: vi.fn() };
    leaveWish(alone);
    expect(alone.replace).toHaveBeenCalledWith("/wishlist");
    expect(alone.back).not.toHaveBeenCalled();
  });
});

describe("another wish for the same wine", () => {
  const wish = (id: string, wineId: string, year: number | null) =>
    ({ id, wineId, year }) as WishlistItem;
  it("is found on the list, and neither this one nor another wine is", () => {
    const any = wish("any", "w1", null);
    const items = [wish("y", "w1", 2016), any, wish("z", "w2", 2016)];
    expect(otherWishes(items, any).map((w) => w.id)).toEqual(["y"]);
    expect(otherWishes(undefined, any)).toEqual([]);
  });
});
