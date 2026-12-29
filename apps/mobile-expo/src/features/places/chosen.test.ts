import type { PlacedBottle, RackUnit } from "@cellr/domain";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { chosenFrom, onChosen, orderIn } from "./chosen";
import { chosenOf, planInto } from "./move-many";

const bottle = (bottleId: string, row: number, col: number): PlacedBottle => ({
  bottleId,
  vintageId: "v1",
  producer: "Domaine Fictif",
  wineName: "Cuvée Alpha",
  type: "white",
  year: 2019,
  region: null,
  countryCode: "FR",
  row,
  col,
  image: null,
});
const unit = (id: string, bottles: PlacedBottle[]): RackUnit => ({
  id,
  label: id,
  kind: "fridge",
  rows: 2,
  cols: 3,
  capacity: 6,
  used: bottles.length,
  free: 6 - bottles.length,
  bottles,
});
const fridge = unit("fridge", [bottle("b1", 1, 2)]);
const rack = unit("rack", []);
const at = (row: number, col: number) => ({ locationId: "fridge", row, col });

describe("the spots chosen for an add", () => {
  it("are the one that was tapped, with the wine's own colour", () => {
    expect(chosenFrom([rack, fridge], at(2, 2), 1, "rose")).toEqual({
      locationId: "fridge",
      type: "rose",
      slots: [{ row: 2, col: 2 }],
    });
  });

  it("move when another spot is tapped, also to another place", () => {
    const next = chosenFrom([rack, fridge], { locationId: "rack", row: 1, col: 1 }, 1, "red");
    expect(orderIn(next, "fridge").size).toBe(0);
    expect([...orderIn(next, "rack")]).toEqual([["1:1", 1]]);
  });

  it("are numbered for several: the tapped one first, then the place's next free ones from the top", () => {
    const three = chosenFrom([fridge], at(2, 2), 3, "red");
    expect([...orderIn(three, "fridge")]).toEqual([
      ["2:2", 1],
      ["1:1", 2],
      ["1:3", 3],
    ]);
  });

  it("are only as many as there is room for", () => {
    expect(chosenFrom([fridge], at(2, 2), 40, "red")?.slots).toHaveLength(5);
  });

  it("are none before a tap, for a spot that was taken meanwhile, and for a place that is gone", () => {
    expect(chosenFrom([fridge], undefined, 1, "red")).toBeNull();
    expect(chosenFrom([fridge], null, 1, "red")).toBeNull();
    expect(chosenFrom([fridge], at(1, 2), 1, "red")).toBeNull();
    expect(chosenFrom([rack], at(2, 2), 1, "red")).toBeNull();
  });

  it("still show the tapped one while how many is not filled in, and when the wine is not known", () => {
    expect(chosenFrom([fridge], at(2, 2), 0, null)).toEqual({
      locationId: "fridge",
      type: null,
      slots: [{ row: 2, col: 2 }],
    });
  });
});

describe("the spots several bottles are moved to", () => {
  it("are shown as they are sent, in the same order", () => {
    const loose = ["x", "y"].map((id) => ({ ...bottle(id, 0, 0), row: null, col: null }));
    const plan = planInto({ units: [fridge], unplaced: loose }, ["x", "y"], fridge, {
      row: 2,
      col: 3,
    });
    expect(chosenOf(plan!.steps, "white")).toEqual({
      locationId: "fridge",
      type: "white",
      slots: [
        { row: 2, col: 3 },
        { row: 1, col: 1 },
      ],
    });
  });

  it("are none when the bottles only come off their spots", () => {
    const none = { locationId: null, row: null, col: null };
    expect(chosenOf([{ bottleId: "b1", from: at(1, 2), to: none }], "white")).toBeNull();
  });
});

it("a bottle that comes to lie on a chosen spot was seen there already", () => {
  const order = orderIn(chosenFrom([fridge], at(2, 2), 1, "white"), "fridge");
  const after = unit("fridge", [bottle("b1", 1, 2), bottle("b2", 2, 2), bottle("b3", 2, 3)]);
  expect(onChosen(after, "b2", order)).toBe(true);
  expect(onChosen(after, "b3", order)).toBe(false);
  expect(onChosen(after, "b2", new Map())).toBe(false);
});

/** The screens as they are wired (they are not drawn in these tests). */
const read = (...path: string[]) =>
  readFileSync(join(__dirname, "..", ...path), "utf8").replace(/\s+/g, " ");

describe("a tapped spot is seen", () => {
  const map = read("places", "spot-map.tsx");
  const list = read("places", "spot-list.tsx");
  const picker = read("places", "place-picker.tsx");

  it("on every screen that picks a place", () => {
    const screens = [
      ["add", "scanner-screen.tsx", 1],
      ["add", "add-screen.tsx", 1],
      ["add", "batch-screen.tsx", 2],
      ["places", "move-screen.tsx", 1],
      ["places", "move-many-screen.tsx", 1],
    ] as const;
    for (const [folder, file, count] of screens) {
      const pickers = read(folder, file).split("<PlacePicker ").slice(1);
      expect(pickers, file).toHaveLength(count);
      for (const one of pickers)
        expect(one.slice(0, one.indexOf("onPick=")), file).toContain("chosen={");
    }
  });

  it("on the map and in the list, with a light tick on the tap", () => {
    expect(picker.split("chosen={spots}")).toHaveLength(3);
    expect(picker).toMatch(/const pick = \(cell: Cell\) => \{ feel\("land"\);/);
  });

  it("as the bottle in a ring with a check or a number, so never by colour alone", () => {
    for (const source of [map, list]) {
      expect(source).toContain("<ChosenBadge nth={nth}");
      expect(source).toMatch(/<FlatBottle height=\{\w+\} type=\{chosen/);
    }
    expect(map).toMatch(/of > 1 \? \( <Text .*?\{nth\} <\/Text> \) : \( <Icon .*?name="checkmark"/);
  });

  it("by VoiceOver too, which hears which spot is selected and which is not", () => {
    expect(map).toContain("{ disabled, selected: chosen }");
    expect(list).toContain("{ disabled, selected: isChosen }");
    for (const source of [map, list])
      expect(source).toContain('t("mobile.places.picker.notSelected")');
  });

  it("softly, and at once under Reduce Motion", () => {
    expect(map).toContain("new Animated.Value(still ? 1 : 0)");
    expect(map).toContain("if (still) return shown.setValue(1);");
    expect(map.split("<Appear still={reduced}")).toHaveLength(3);
  });

  it("while the sheet of an empty spot is open: in the place, in the racks view and in 3D", () => {
    expect(read("places", "place-screen.tsx")).toContain("slots: [asking], asked: true }");
    for (const file of ["cellar-racks.tsx", "cellar-3d.tsx"])
      expect(read("cellar", file)).toContain("asking={asking?.unitId === unit.id ? asking : null}");
    expect(read("places", "floor-plan.tsx")).toContain("asked ? styles.asked : null");
  });
});
