import type { VintageDetail, WineSummary, WishlistItem } from "@cellr/domain";
import { describe, expect, it, vi } from "vitest";
import { createApiClient, type Fetch } from "../../api/client";
import { withWriteFaults } from "../../api/faults";
import { fakeCellr } from "../../test/fake-cellr";
import { checkDetails, EMPTY_DETAILS } from "./details";
import { createManualAdd } from "./manual";
import {
  EMPTY_START,
  nameOfAdd,
  originOfAdd,
  spotOfAdd,
  startFromVintage,
  startFromWish,
  startOf,
} from "./start";

const WINE: WineSummary = {
  id: "wine-fictif",
  producer: "Domaine Fictif",
  name: "Cuvée Exemple",
  type: "red",
  countryCode: "FR",
  region: "Bourgogne",
};

/** The parts of a wine's page an add begins with; what was paid for the others must not come along. */
const page = (year: number | null) =>
  ({
    vintageId: "vintage-1",
    wine: { ...WINE, appellation: "Exemple", favorite: true },
    year,
    averagePriceCents: 1850,
  }) as VintageDetail;

describe("where an add by hand begins", () => {
  it("from a wine's page: that wine and exactly that vintage; the count, price and date are its own", () => {
    expect(startFromVintage(page(2019))).toEqual({
      wine: WINE,
      details: { ...EMPTY_DETAILS, year: "2019" },
    });
  });

  it("from a non-vintage wine's page: non-vintage, so nothing has to be typed", () => {
    const { details } = startFromVintage(page(null));
    expect(details).toEqual({ ...EMPTY_DETAILS, nv: true });
    expect(checkDetails(details)).toMatchObject({ ok: true, details: { year: null, quantity: 1 } });
  });

  it("from a wish: its wine, and its vintage only when it names one", () => {
    const wish = {
      ...WINE,
      wineId: WINE.id,
      wineName: WINE.name,
      year: null,
    } as never as WishlistItem;
    expect(startFromWish(wish)).toEqual({ wine: WINE, details: EMPTY_DETAILS });
    expect(startFromWish({ ...wish, year: 2015 }).details.year).toBe("2015");
  });

  it("otherwise with nothing chosen", () => {
    expect(EMPTY_START).toEqual({ wine: null, details: EMPTY_DETAILS });
  });
});

describe("what an add was opened from", () => {
  const detail = page(2019);
  const wish = { id: "wish-1", wineId: WINE.id, year: null } as WishlistItem;
  const held = {
    wish: (id: string) => (id === "wish-1" ? wish : undefined),
    vintage: (id: string) => (id === "vintage-1" ? detail : undefined),
  };

  it("finds the wine's page or the wish, and begins there", () => {
    expect(originOfAdd({ vintage: "vintage-1" }, held)).toEqual({ kind: "wine", detail });
    expect(originOfAdd({ wish: "wish-1" }, held)).toEqual({ kind: "wish", wish });
    expect(startOf({ kind: "wine", detail })).toEqual(startFromVintage(detail));
  });

  it("says a wine it no longer holds is gone, never an empty add; without one it is a plain add", () => {
    const nothing = { wish: () => undefined, vintage: () => undefined }; // another household, say
    expect(originOfAdd({ vintage: "vintage-1" }, nothing)).toEqual({ kind: "gone" });
    expect(originOfAdd({ wish: "wish-1" }, nothing)).toEqual({ kind: "gone" });
    expect(originOfAdd({}, nothing)).toEqual({ kind: "plain" });
    expect(startOf({ kind: "plain" })).toEqual(EMPTY_START);
  });
});

describe("the empty spot an add is opened for", () => {
  it("is a place, a shelf and a position; anything else is none", () => {
    expect(spotOfAdd({ place: "rack-1", row: "2", col: "13" })).toEqual({
      unitId: "rack-1",
      row: 2,
      col: 13,
    });
    expect(spotOfAdd({})).toBeNull();
    expect(spotOfAdd({ row: "2", col: "3" })).toBeNull();
    for (const row of [undefined, "", "0", "-1", "1.5", "2x", "100", " 2"])
      expect(spotOfAdd({ place: "rack-1", row, col: "3" })).toBeNull();
  });
});

describe("adding more of a wine", () => {
  it("puts the bottles with that wine and vintage, and after a lost answer adds them once", async () => {
    const server = fakeCellr();
    const home = server.household("Household A", [WINE]);
    home.units.push({ id: "rack-1", label: "Small rack", kind: "rack", rows: 2, cols: 3 });
    server.member("user-a", home, "access-1");
    const { fetch, faults } = withWriteFaults(vi.fn<Fetch>((i, init) => server.fetch(i, init)));
    const api = createApiClient({
      baseUrl: "http://192.168.1.20:3000",
      session: { accessToken: async () => "access-1", renew: vi.fn(), epoch: () => 0 },
      fetch,
    });
    let keys = 0;
    const add = createManualAdd({
      api,
      newKey: () => `00000000-0000-4000-8000-00000000000${++keys}`,
      current: () => true,
    });
    const start = startFromVintage(page(2019));
    add.chooseWine({ kind: "existing", wine: start.wine! });
    const checked = checkDetails({ ...start.details, quantity: 2, price: "20" });
    if (!checked.ok) throw new Error(checked.problem);
    const place = { locationId: "rack-1", slot: { row: 1, col: 1 }, label: "Small rack" };

    faults.dropNextWriteResponse();
    expect(await add.save(checked.details, place)).toBe("failed");
    expect(add.get().uncertain).toBe(true);
    expect(await add.save(checked.details, place)).toBe("saved");

    expect(server.requests.filter((r) => r.path === "/wines")).toEqual([]); // no second wine is made
    const [first, second] = server.requests.filter((r) => r.path === "/bottles");
    expect(first!.body).toMatchObject({
      wineId: WINE.id,
      year: 2019,
      quantity: 2,
      priceCents: 2000,
    });
    expect(second!.body).toEqual(first!.body);
    expect(home.bottles).toHaveLength(2);
    expect(home.bottles.every((b) => b.wineId === WINE.id && b.year === 2019)).toBe(true);
  });
});

describe("what was searched for where nothing was found", () => {
  it("is taken along, tidied and no longer than a wine's name may be", () => {
    expect(nameOfAdd({ name: "  Cuvée Exemple " })).toBe("Cuvée Exemple");
    expect(nameOfAdd({ name: "x".repeat(400) })).toHaveLength(160);
    expect(nameOfAdd({})).toBe("");
  });
});
