import type { SmartStorageUnitView } from "@cellr/domain";
import { describe, expect, it } from "vitest";
import { byPlace, coolerOf, tempText, TONES, zoneOfShelf } from "./templates";

const view = (over: Partial<SmartStorageUnitView> = {}): SmartStorageUnitView =>
  ({
    id: "p1",
    label: "Wine fridge",
    kind: "fridge",
    templateId: "cooler_dual",
    layoutTemplateId: "cooler_dual",
    family: "grid",
    rows: 8,
    cols: 6,
    cellCapacity: 1,
    slotSemantics: "single",
    indexMeaning: "single",
    appearance: { v: 1, material: "metal", color: "stainless", lighting: "cool", door: "glass" },
    zones: [
      { fromRow: 1, toRow: 3, purpose: "serving", targetTempC: 8 },
      { fromRow: 4, toRow: 8, purpose: "storage", targetTempC: 12.5 },
    ],
    capacity: 48,
    occupied: 0,
    free: 48,
    legacy: false,
    arrangementKnown: true,
    fallbacks: [],
    revision: "r1",
    ...over,
  }) as SmartStorageUnitView;

const place = { id: "p1", rows: 8, cols: 6 };

describe("a place built on the website as a wine cooler", () => {
  it("is drawn as one: its template, colour, door, light and zones top to bottom", () => {
    const cooler = coolerOf(place, byPlace([view()]));
    expect(cooler).toMatchObject({
      template: "cooler_dual",
      builtIn: false,
      tone: TONES.stainless,
      door: "glass",
      light: "cool",
    });
    expect(cooler?.zones.map((z) => [z.number, z.fromRow, z.toRow, z.purpose])).toEqual([
      [1, 1, 3, "serving"],
      [2, 4, 8, "storage"],
    ]);
    expect(zoneOfShelf(cooler, 5)?.number).toBe(2);
    expect(
      coolerOf(
        place,
        byPlace([
          view({ templateId: "cooler_undercounter", layoutTemplateId: "cooler_undercounter" }),
        ]),
      )?.builtIn,
    ).toBe(true);
  });

  it("is drawn as its kind when it is not known to be a cooler, or its shelves differ from the app's", () => {
    expect(coolerOf(place, null)).toBeNull();
    expect(coolerOf(place, byPlace([]))).toBeNull();
    expect(
      coolerOf(
        place,
        byPlace([view({ templateId: "rack_classic", layoutTemplateId: "rack_classic" })]),
      ),
    ).toBeNull();
    expect(coolerOf(place, byPlace([view({ arrangementKnown: false })]))).toBeNull();
    // a template this app does not know, stood in for by the kind's default
    expect(
      coolerOf(
        place,
        byPlace([view({ templateId: "cooler_triple", layoutTemplateId: "cooler_single" })]),
      ),
    ).toBeNull();
    // the two answers were read apart: for a moment the place may have another size
    expect(coolerOf({ ...place, rows: 9 }, byPlace([view()]))).toBeNull();
    expect(coolerOf({ ...place, id: "other" }, byPlace([view()]))).toBeNull();
  });

  it("leaves out zones that do not split the shelves, and a look it cannot read is the cooler's default", () => {
    const gap = view({
      zones: [
        { fromRow: 1, toRow: 3, purpose: "serving", targetTempC: 8 },
        { fromRow: 5, toRow: 8, purpose: "storage", targetTempC: 12 },
      ],
    });
    expect(coolerOf(place, byPlace([gap]))?.zones).toEqual([]);
    const short = view({
      zones: [{ fromRow: 1, toRow: 7, purpose: "storage", targetTempC: null }],
    });
    expect(coolerOf(place, byPlace([short]))?.zones).toEqual([]);
    const odd = view({ appearance: { v: 9, color: "chartreuse" } as never });
    expect(coolerOf(place, byPlace([odd]))).toMatchObject({
      tone: TONES.graphite,
      door: "glass",
      light: "warm",
    });
  });
});

describe("a set temperature on a display", () => {
  it("is the number as set, with the language's decimal sign, and a dash when not said", () => {
    expect(tempText(12, "en")).toBe("12");
    expect(tempText(12.5, "en")).toBe("12.5");
    expect(tempText(12.5, "nl")).toBe("12,5");
    expect(tempText(null, "nl")).toBe("–");
  });
});
