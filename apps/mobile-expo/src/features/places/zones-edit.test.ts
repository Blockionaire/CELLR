import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  STALE_LAYOUT_MESSAGE,
  STORAGE_TEMPLATES,
  StorageConfigSchema,
  checkZones,
  type SmartStorageUnitView,
  type StorageZone,
} from "@cellr/domain";
import { describe, expect, it } from "vitest";
import { ApiError } from "../../api/client";
import { readSmartPlaces } from "../../api/smart-places";
import { setZoneCount, setZoneSplit, setZoneTemp } from "./place-design";
import {
  asksFirst,
  bottlesIn,
  changesBetween,
  chooseType,
  editOf,
  follow,
  isChanged,
  layoutOf,
  problemOf,
  rebase,
  refusedAsStale,
  savedAsSent,
  setShelves,
  shelvesHeldBy,
  type FridgeDraft,
  type FridgeEdit,
} from "./zones-edit";

const V1 = "2026-12-28T10:00:00.123456+00:00";
const V2 = "2026-12-28T10:05:00.123456+00:00";
const ZONES: StorageZone[] = [
  { fromRow: 1, toRow: 3, purpose: "serving", targetTempC: 8 },
  { fromRow: 4, toRow: 8, purpose: "storage", targetTempC: 12.5 },
];

const view = (over: Partial<SmartStorageUnitView> = {}) =>
  ({
    id: "f1",
    label: "Wine fridge",
    kind: "fridge",
    templateId: "cooler_dual",
    layoutTemplateId: "cooler_dual",
    rows: 8,
    cols: 6,
    cellCapacity: 1,
    appearance: { v: 1, material: "metal", color: "stainless", lighting: "cool", door: "solid" },
    zones: ZONES,
    legacy: false,
    arrangementKnown: true,
    revision: V1,
    ...over,
  }) as SmartStorageUnitView;

const open = (over: Partial<SmartStorageUnitView> = {}): FridgeEdit => editOf(view(over))!;
/** The edit with another design, as the controls make one. */
const change = (edit: FridgeEdit, to: (design: FridgeDraft["design"]) => object): FridgeEdit => ({
  ...edit,
  draft: { ...edit.draft, design: { ...edit.draft.design, ...to(edit.draft.design) } },
});
const splits = (draft: FridgeDraft) =>
  checkZones(STORAGE_TEMPLATES[draft.design.type], draft.design.rows, draft.design.zones);

describe("a wine fridge as it is opened", () => {
  it("is exactly what is stored, with nothing to save", () => {
    const edit = open();
    expect(edit.draft).toEqual({
      design: { type: "cooler_dual", rows: 8, cols: 6, zones: ZONES },
      typeChosen: true,
    });
    expect(isChanged(edit)).toBe(false);
    expect(problemOf(edit)).toBeNull();
  });

  it("from before templates its type is only a suggestion, and nothing is saved until one is chosen", () => {
    const edit = open({
      templateId: null,
      layoutTemplateId: "cooler_single",
      legacy: true,
      zones: [],
    });
    expect(edit.draft.typeChosen).toBe(false);
    expect(problemOf(edit)).toBe("no_template");
    // the same type as suggested, now said by the person: a change, with the type's own zones
    const { draft } = chooseType(edit.draft, "cooler_single");
    const chosen = { ...edit, draft };
    expect(changesBetween(edit.base, draft)).toEqual(["template", "zones"]);
    expect(problemOf(chosen)).toBeNull();
  });

  it("is not opened for another place, or without what a save sends back", () => {
    expect(editOf(null)).toBeNull();
    expect(editOf(view({ kind: "rack" }))).toBeNull();
    expect(editOf(view({ revision: "" }))).toBeNull();
    // a look this version cannot read would be replaced by an older one
    expect(editOf(view({ appearance: null as never }))).toBeNull();
    expect(editOf(view({ cellCapacity: undefined as never }))).toBeNull();
    // zones a newer website wrote would be taken for none, and removed by the next save
    const [unread] = readSmartPlaces([{ ...view(), zones: [{ shelves: [1, 2] }] }])!;
    expect(editOf(unread)).toBeNull();
    const [read] = readSmartPlaces([view()])!;
    expect(editOf(read)).not.toBeNull();
  });
  it("holds the number of shelves while there are zones, also ones it cannot read", () => {
    const [unread, read, none] = readSmartPlaces([
      { ...view(), zones: [{ shelves: [1, 2] }] },
      view(),
      { ...view(), zones: [] },
    ])!;
    expect([unread, read, none, undefined].map(shelvesHeldBy)).toEqual([
      "unread",
      "zones",
      null,
      null,
    ]);
  });
});

describe("changing it", () => {
  it("sends the whole layout, with the look and the size as they were", () => {
    const edit = change(open(), (d) => setZoneTemp(d as never, 1, 13));
    const layout = layoutOf(edit);
    expect(layout.structure).toEqual({
      template: "cooler_dual",
      rows: 8,
      cols: 6,
      cellCapacity: 1,
      zones: [ZONES[0], { ...ZONES[1], targetTempC: 13 }],
    });
    expect(layout.appearance).toEqual(view().appearance);
    expect(StorageConfigSchema.safeParse(layout).success).toBe(true);
    expect(changesBetween(edit.base, edit.draft)).toEqual(["zones"]);
    expect(asksFirst(changesBetween(edit.base, edit.draft))).toBe(false);
  });

  it("a zone that gets smaller or goes leaves its bottles on their shelves, in the other zone", () => {
    const bottles = [{ row: 1 }, { row: 3 }, { row: 3 }, { row: 7 }, { row: null }];
    expect(ZONES.map((z) => bottlesIn(z, bottles))).toEqual([3, 1]);
    const smaller = change(open(), (d) => setZoneSplit(d as never, 2));
    expect(smaller.draft.design.zones.map((z) => bottlesIn(z, bottles))).toEqual([1, 3]);
    const one = change(open(), (d) => setZoneCount(d as never, 1));
    expect(one.draft.design.zones.map((z) => bottlesIn(z, bottles))).toEqual([4]);
    // the shelves themselves are the same: no bottle can be in the way
    for (const edit of [smaller, one]) {
      expect(edit.draft.design.rows).toBe(8);
      expect(problemOf(edit)).toBeNull();
    }
  });

  it("no zones at all can be saved: they are removed", () => {
    const none = change(open(), (d) => setZoneCount(d as never, 0));
    expect(layoutOf(none).structure.zones).toEqual([]);
    expect(problemOf(none)).toBeNull();
  });

  it("the zones always split the shelves, whatever their number, and it is said when they moved", () => {
    for (let rows = 2; rows <= 20; rows += 1) {
      const next = setShelves(open().draft, rows);
      expect(next.draft.design.rows).toBe(rows);
      expect(splits(next.draft)).toBeNull();
      expect(next.followed).toEqual(rows === 8 ? [] : ["zones"]);
    }
    // the template's limits: a dual-zone cooler has at least two shelves
    expect(setShelves(open().draft, 1).draft.design.rows).toBe(2);
    expect(asksFirst(["size", "zones"])).toBe(true);
  });

  it("fewer shelves and as many again: the zones are as they were, with what they are for and set to", () => {
    const zones: StorageZone[] = [
      { fromRow: 1, toRow: 2, purpose: "serving", targetTempC: 6.5 },
      { fromRow: 3, toRow: 7, purpose: "storage", targetTempC: null },
    ];
    const start = open({
      templateId: "cooler_undercounter",
      layoutTemplateId: "cooler_undercounter",
      rows: 7,
      zones,
    }).draft;
    let now = start;
    for (const rows of [6, 5, 4, 3, 2, 1]) now = setShelves(now, rows).draft;
    expect(now.design.zones).toEqual([{ ...zones[0]!, toRow: 1 }]); // one shelf holds one zone
    for (const rows of [2, 3, 4, 5, 6, 7]) now = setShelves(now, rows).draft;
    expect(now.design).toEqual(start.design);
    expect(changesBetween(start, now)).toEqual([]);
    // a tap at the end of the range changes nothing, and moves no zone
    const top = setShelves(now, 8);
    expect(setShelves(top.draft, 9)).toEqual({ draft: top.draft, followed: [] });
  });

  it("another fridge brings its own zones, and the size inside its limits, said", () => {
    const small = chooseType(open({ rows: 12, cols: 10 }).draft, "cooler_undercounter");
    expect(small.draft.design).toMatchObject({ rows: 8, cols: 8 });
    expect(small.followed).toEqual(["size"]);
    expect(splits(small.draft)).toBeNull();
    const single = chooseType(open().draft, "cooler_single");
    expect(single.draft.design).toMatchObject({ rows: 8, cols: 6 });
    expect(single.draft.design.zones).toHaveLength(1);
    expect(single.followed).toEqual([]);
    // the type it already is: nothing happens to its zones
    expect(chooseType(open().draft, "cooler_dual").draft.design.zones).toEqual(ZONES);
  });

  it("more than one bottle per spot is not saved from here, and never quietly made one", () => {
    const deep = open({ cellCapacity: 2 });
    expect(problemOf(deep)).toBe("preview_only");
    expect(layoutOf(deep).structure.cellCapacity).toBe(2);
  });
});

describe("somebody else changed the fridge", () => {
  const theirs = view({ revision: V2, zones: [ZONES[0]!, { ...ZONES[1]!, targetTempC: 14 }] });
  const mine = change(open(), (d) => setZoneSplit(d as never, 5));

  it("the server's refusal is recognised, and only that one", () => {
    expect(refusedAsStale(new ApiError("CONFLICT", STALE_LAYOUT_MESSAGE, false))).toBe(true);
    expect(refusedAsStale(new ApiError("CONFLICT", "That spot was just taken.", false))).toBe(
      false,
    );
    expect(refusedAsStale(new Error(STALE_LAYOUT_MESSAGE))).toBe(false);
  });

  it("with nothing changed here, theirs is shown", () => {
    const { edit, news } = follow(open(), theirs);
    expect(news).toBe(false);
    expect(edit.revision).toBe(V2);
    expect(edit.draft.design.zones[1]!.targetTempC).toBe(14);
  });

  it("with changes here, those stay on screen and the person decides", () => {
    expect(follow(mine, theirs)).toEqual({ edit: mine, news: true });
    // the same moment written another way is the same version
    expect(follow(mine, view({ revision: V1.replace("+00:00", "Z") })).news).toBe(false);
  });

  it("a save whose answer was lost is found again as it was sent", () => {
    const saved = view({ revision: V2, zones: mine.draft.design.zones });
    const { edit, news } = follow(mine, saved);
    expect(news).toBe(false);
    expect(edit.revision).toBe(V2);
    expect(isChanged(edit)).toBe(false);
  });

  it("a change that lands right after a save is noticed in the save's own answer", () => {
    expect(savedAsSent(mine, view({ revision: V2, zones: mine.draft.design.zones }))).toBe(true);
    expect(savedAsSent(mine, theirs)).toBe(false);
    expect(savedAsSent(mine, null as never)).toBe(true);
  });

  it("each part follows whoever changed it; where both did, the person's stays", () => {
    const wider = editOf(view({ revision: V2, cols: 7 }))!;
    const kept = rebase(mine, wider);
    expect(kept.edit.revision).toBe(V2);
    expect(kept.edit.draft.design).toMatchObject({ cols: 7, zones: mine.draft.design.zones });
    expect(kept.theirs).toEqual(["size"]);
    expect(kept.both).toEqual([]);
    expect(rebase(mine, editOf(theirs)!).both).toEqual(["zones"]);
  });

  it("my zones on their number of shelves still split them", () => {
    const shorter = editOf(
      view({
        revision: V2,
        rows: 4,
        zones: [
          { ...ZONES[0]!, toRow: 2 },
          { ...ZONES[1]!, fromRow: 3, toRow: 4 },
        ],
      }),
    )!;
    const { edit } = rebase(mine, shorter);
    expect(edit.draft.design.rows).toBe(4);
    expect(splits(edit.draft)).toBeNull();
    expect(problemOf(edit)).toBeNull();
  });
});

// Read from the source, as the other wiring tests do: a screen cannot run under Node.
describe("the screen", () => {
  const read = (file: string) => readFileSync(join(__dirname, file), "utf8");
  const screen = read("zones-screen.tsx");
  it("saves against the version it was read in, and only when no bottle would lose its spot", () => {
    expect(screen).toContain("{ ifMatch: edit.revision }");
    expect(screen).toMatch(/disabled=\{!writes \|\| elsewhere \|\| stranded\.length > 0/);
  });
  it("is reached from managing a wine fridge, where the shelves are left to it", () => {
    const manage = read("edit-screen.tsx");
    expect(manage).toContain('pathname: "/places/zones"');
    expect(manage).toContain("disabled={busy || heldBy !== null}");
    expect(manage).toContain("heldBy ? withoutShelves(latest, unsure) : latest");
    // each with its own line of why
    expect(manage).toMatch(/heldBy === "unread"\s+\? t\("mobile\.places\.zones\.shelvesUnread"\)/);
  });
  it("starts the next number of shelves from a zone that was changed", () => {
    expect(read("zones-fields.tsx")).toContain("onChange({ draft: { typeChosen, design:");
  });
});
