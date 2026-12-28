import { readFileSync } from "node:fs";
import { join } from "node:path";
import { STORAGE_COLORS, type SmartStorageUnitView } from "@cellr/domain";
import { describe, expect, it } from "vitest";
import {
  byPlace,
  coolerOf,
  holdForTemplates,
  tempText,
  tempWords,
  TONES,
  zoneOfShelf,
  zoneWords,
} from "./templates";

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

describe("a set temperature in words", () => {
  it("has one decimal, as the website writes it (zone-legend.tsx), in the language's own notation", () => {
    expect(tempWords(12, "en")).toBe("12.0");
    expect(tempWords(12.5, "en")).toBe("12.5");
    expect(tempWords(8, "nl")).toBe("8,0");
    expect(tempWords(12.5, "nl")).toBe("12,5");
    expect(tempWords(null, "en")).toBeNull();
  });

  it("says each zone, its shelves and its setting, under the plan and to VoiceOver", () => {
    const t = (key: string, values?: Record<string, string | number>) =>
      values ? `${key}(${Object.values(values).join(",")})` : key;
    const cooler = coolerOf(place, byPlace([view()]));
    expect(zoneWords(t, cooler, "nl")).toEqual([
      "placement.zoneLine(1,placement.zone.serving,3,1,3), placement.setTo(8,0)",
      "placement.zoneLine(2,placement.zone.storage,5,4,8), placement.setTo(12,5)",
    ]);
    expect(zoneWords(t, null, "en")).toEqual([]);
  });
});

describe("the colours of a cooler's body", () => {
  it("are the website's palette, colour for colour (storage3d/palette.ts, TONES)", () => {
    const file = readFileSync(
      join(__dirname, "../../../../web/src/features/cellar/storage3d/palette.ts"),
      "utf8",
    );
    const block = /export const TONES[^=]*=\s*\{([^}]*)\}/.exec(file)?.[1] ?? "";
    const web = Object.fromEntries(
      [...block.matchAll(/(\w+):\s*"(#[0-9a-f]{6})"/gi)].map(([, name, tone]) => [name, tone]),
    );
    expect(Object.keys(web).sort()).toEqual([...STORAGE_COLORS].sort());
    expect(TONES).toEqual(web);
  });
});

describe("the short wait for what each place is built as", () => {
  const asking = {
    patient: true,
    readOnly: false,
    isPending: true,
    fetchStatus: "fetching" as const,
  };
  it("holds the places only while the first answer is on its way, within the wait, with a connection", () => {
    expect(holdForTemplates(asking)).toBe(true);
    expect(holdForTemplates({ ...asking, patient: false })).toBe(false);
    expect(holdForTemplates({ ...asking, isPending: false })).toBe(false);
    expect(holdForTemplates({ ...asking, fetchStatus: "paused" })).toBe(false);
    expect(holdForTemplates({ ...asking, fetchStatus: "idle" })).toBe(false);
  });
  it("never without a connection or over the saved copy: a cooler is then drawn as a plain fridge at once", () => {
    expect(holdForTemplates({ ...asking, readOnly: true })).toBe(false);
  });
});
