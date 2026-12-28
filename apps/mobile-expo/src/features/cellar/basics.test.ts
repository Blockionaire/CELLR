import type { CellarView, RackView } from "@cellr/domain";
import { describe, expect, it } from "vitest";
import { basicsOf, emptyPage } from "./basics";

const cellar = { items: [{ vintageId: "v1", count: 3 }, { vintageId: "v2" }] } as CellarView;
const racks = {
  units: [
    {
      label: "Fridge",
      bottles: [
        { vintageId: "v1", row: 2, col: 4 },
        { vintageId: "v2", row: 1, col: 1 },
      ],
    },
    { label: "Rack", bottles: [{ vintageId: "v1", row: 1, col: 3 }] },
  ],
  unplaced: [{ vintageId: "v1" }, { vintageId: "v2" }],
} as unknown as RackView;

describe("a wine's page that has nothing of its own", () => {
  const online = { failed: false, phoneOffline: false, readOnly: true, late: true, known: true };
  const offline = { ...online, phoneOffline: true };

  it("is loading, not missing, while its request is under way with the saved copy on screen", () => {
    expect(emptyPage(online)).toEqual({ shows: "basics", missing: false });
    expect(emptyPage({ ...online, known: false })).toEqual({ shows: "loading", missing: false });
    expect(emptyPage({ ...online, late: false })).toEqual({ shows: "loading", missing: false });
    // however late: with a connection and no copy on screen it is an ordinary page that loads
    expect(emptyPage({ ...online, readOnly: false })).toEqual({ shows: "loading", missing: false });
  });

  it("is missing once that request failed", () => {
    expect(emptyPage({ ...online, failed: true })).toEqual({ shows: "basics", missing: true });
    expect(emptyPage({ ...online, failed: true, late: false, known: false })).toEqual({
      shows: "failure",
      missing: true,
    });
    expect(emptyPage({ ...online, failed: true, readOnly: false })).toEqual({
      shows: "failure",
      missing: true,
    });
  });

  it("is missing a moment later when the iPhone says there is no connection, whatever its request does", () => {
    expect(emptyPage({ ...offline, late: false })).toEqual({ shows: "loading", missing: false });
    expect(emptyPage(offline)).toEqual({ shows: "basics", missing: true });
    expect(emptyPage({ ...offline, known: false })).toEqual({ shows: "failure", missing: true });
  });
});

describe("a wine whose page is not on the phone", () => {
  it("is what the list and the places know of it: its line, and where each bottle lies", () => {
    expect(basicsOf(cellar, racks, "v1")).toEqual({
      item: cellar.items[0],
      spots: [{ unit: "Fridge", row: 2, col: 4 }, { unit: "Rack", row: 1, col: 3 }, null],
    });
  });

  it("is nothing when the list does not have it, or there is no list", () => {
    expect(basicsOf(cellar, racks, "gone").item).toBeNull();
    expect(basicsOf(undefined, undefined, "v1")).toEqual({ item: null, spots: [] });
  });
});
