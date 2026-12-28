import type { RackView, WineSummary } from "@cellr/domain";
import { describe, expect, it, vi } from "vitest";
import { createApiClient, type Fetch } from "../../api/client";
import { withWriteFaults } from "../../api/faults";
import { fetchRacks, moveBottleTo, placeUnplaced } from "../../api/places";
import { fakeCellr } from "../../test/fake-cellr";
import { bottleToSend, rowsToPlace, spotNow } from "./fill-spot";
import { placeBottle, sheetShows } from "./fill-spot-flow";
import { createWriteRunner, type WriteResult } from "./writes";

/**
 * A tap on a bottle in the sheet of an empty spot, with the app's own client, write runner and places against the
 * stand-in server: what is sent, what lies where afterwards, and what the sheet shows.
 */
const WINE: WineSummary = {
  id: "wine-fictif",
  producer: "Domaine Fictif",
  name: "Cuvée Exemple",
  type: "red",
  countryCode: "FR",
  region: "Bourgogne",
};
const RACK = { id: "rack-1", label: "Rack", kind: "rack" as const, rows: 2, cols: 3 };
const TARGET = { unitId: RACK.id, row: 2, col: 3 };

async function sheet() {
  const server = fakeCellr();
  const house = server.household("Home", [WINE]);
  house.units.push(RACK);
  for (const id of ["a", "b"])
    house.bottles.push({
      id,
      wineId: WINE.id,
      // two vintages, so two rows
      year: id === "a" ? 2019 : 2020,
      imageId: null,
      locationId: null,
      row: null,
      col: null,
      formatMl: 750,
    });
  server.member("user-1", house, "access-1");

  const phone = { offline: false, reachable: true, onScreen: true };
  const { fetch, faults } = withWriteFaults(server.fetch);
  const sending: Fetch = (input, init) =>
    phone.reachable ? fetch(input, init) : Promise.reject(new TypeError("Network request failed"));
  const api = createApiClient({
    baseUrl: "https://api.example.test",
    fetch: sending,
    session: { accessToken: async () => "access-1", renew: vi.fn(), epoch: () => 0 },
    mayWrite: () => !phone.offline,
  });

  let view: RackView = await fetchRacks(api);
  let tried: string | null = null;
  const failed: unknown[] = [];
  const reread = vi.fn(async () => {
    // as a query does: an answer that does not come leaves the last one
    view = await fetchRacks(api).catch(() => view);
    return view;
  });
  const runner = createWriteRunner({
    refresh: async () => void (await reread()),
    current: () => phone.onScreen,
  });
  const run = async (write: () => Promise<unknown>): Promise<WriteResult<unknown>> => {
    const result = await runner.run(write);
    if (result.status === "failed") failed.push(result.error);
    return result;
  };
  const rows = () => rowsToPlace(view.unplaced, (b) => b.formatMl ?? null);
  return {
    server,
    house,
    api,
    phone,
    faults,
    failed,
    reread,
    tried: () => tried,
    rows,
    /** A tap on the row that holds this bottle, as it is on screen now. */
    tap(bottleId: string) {
      const row = rows().find((r) => r.bottles.some((b) => b.bottleId === bottleId))!;
      return placeBottle(bottleToSend(row, tried).bottleId, TARGET, {
        run,
        send: (id, to) => placeUnplaced(api, id, to),
        onSend: (id) => {
          tried = id;
        },
        reread,
        current: () => phone.onScreen,
      });
    },
    shows: () => sheetShows(spotNow(view, TARGET), { offline: phone.offline, tried }).kind,
    moves: () =>
      server.requests
        .filter((r) => r.method === "PATCH")
        .map((r) => [r.path, (r.body as { from?: string }).from]),
    where: (bottleId: string) => {
      const { locationId, row, col } = house.bottles.find((b) => b.id === bottleId)!;
      return locationId === null ? null : { unitId: locationId, row, col };
    },
  };
}

describe("a tap on a bottle", () => {
  it("puts it in the spot, and says that it was seen without a place", async () => {
    const s = await sheet();
    expect(s.shows()).toBe("choose");
    expect(await s.tap("a")).toBe(true);
    expect(s.moves()).toEqual([["/bottles/a", "unplaced"]]);
    expect(s.where("a")).toEqual(TARGET);
    expect(s.shows()).toBe("placed");
  });

  it("twice in a row sends it once; on two bottles at once only the first goes, and is the one remembered", async () => {
    const same = await sheet();
    expect(await Promise.all([same.tap("a"), same.tap("a")])).toEqual([true, false]);
    expect(same.moves()).toHaveLength(1);

    const two = await sheet();
    expect(await Promise.all([two.tap("a"), two.tap("b")])).toEqual([true, false]);
    expect(two.moves()).toEqual([["/bottles/a", "unplaced"]]);
    expect(two.where("b")).toBeNull();
    // were "b" remembered, the sheet would say that someone else put "a" here
    expect(two.tried()).toBe("a");
    expect(two.shows()).toBe("placed");
  });
});

describe("an answer that was lost", () => {
  it("is found out by reading the places again: the bottle lies there", async () => {
    const s = await sheet();
    s.faults.dropNextWriteResponse();
    expect(await s.tap("a")).toBe(true);
    expect(s.failed).toHaveLength(1);
    expect(s.reread).toHaveBeenCalledTimes(1);
    expect(s.moves()).toHaveLength(1); // never sent again by the app
    expect(s.shows()).toBe("placed");
  });

  it("with the places out of reach too leaves the same bottle to tap again, which is harmless", async () => {
    const s = await sheet();
    s.faults.dropNextWriteResponse();
    s.reread.mockImplementationOnce(async () => undefined as never);
    expect(await s.tap("a")).toBe(false);
    expect(s.where("a")).toEqual(TARGET); // it did go through
    expect(s.shows()).toBe("choose");
    expect(await s.tap("a")).toBe(true);
    expect(s.moves()).toHaveLength(2);
    expect(s.where("a")).toEqual(TARGET);
  });

  it("shows nothing when the page is gone by the time the places are read", async () => {
    const s = await sheet();
    s.faults.dropNextWriteResponse();
    s.reread.mockImplementationOnce(async () => {
      s.phone.onScreen = false;
      return fetchRacks(s.api);
    });
    expect(await s.tap("a")).toBe(false);
  });
});

describe("going offline with the sheet open", () => {
  it("takes the bottles away, and a tap that was just in time sends nothing", async () => {
    const s = await sheet();
    s.phone.offline = true;
    expect(s.shows()).toBe("offline");
    expect(await s.tap("a")).toBe(false);
    expect(s.moves()).toEqual([]);
    expect(s.reread).not.toHaveBeenCalled(); // certain: nothing to find out
    s.phone.offline = false;
    expect(s.shows()).toBe("choose");
    expect(await s.tap("a")).toBe(true);
  });

  it("while a bottle is on its way: nothing is claimed, and back online it can be tapped again", async () => {
    const s = await sheet();
    s.phone.reachable = false;
    const tap = s.tap("a");
    s.phone.offline = true;
    expect(await tap).toBe(false);
    expect(s.where("a")).toBeNull();
    expect(s.shows()).toBe("offline");
    s.phone.offline = false;
    s.phone.reachable = true;
    expect(s.shows()).toBe("choose");
    expect(await s.tap("a")).toBe(true);
    expect(s.where("a")).toEqual(TARGET);
  });
});

describe("someone else in the household meanwhile", () => {
  it("gave the bottle a place: it stays there, and the row goes", async () => {
    const s = await sheet();
    const elsewhere = { locationId: RACK.id, row: 1, col: 1 };
    await moveBottleTo(s.api, "a", elsewhere);
    expect(await s.tap("a")).toBe(false);
    expect(s.where("a")).toEqual({ unitId: RACK.id, row: 1, col: 1 });
    expect(s.failed[0]).toMatchObject({
      code: "CONFLICT",
      serverMessage: "That bottle was moved by someone else. Nothing was changed.",
    });
    expect(s.rows().map((r) => r.bottles[0].bottleId)).toEqual(["b"]);
    expect(s.shows()).toBe("choose"); // the spot is still free for another one
  });

  it("filled the spot: it says which bottle is there, and offers nothing", async () => {
    const s = await sheet();
    await moveBottleTo(s.api, "b", { locationId: RACK.id, row: 2, col: 3 });
    expect(await s.tap("a")).toBe(false);
    expect(s.where("a")).toBeNull();
    expect(s.shows()).toBe("taken");
  });
});

describe("the sheet before and after", () => {
  it("waits for the places, and says when the spot is gone, also without a connection", () => {
    expect(sheetShows(null, { offline: false, tried: null })).toEqual({ kind: "reading" });
    const gone = spotNow({ units: [] }, TARGET);
    expect(sheetShows(gone, { offline: true, tried: "a" })).toEqual({ kind: "gone" });
  });
});
