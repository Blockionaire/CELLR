import type { PlacedBottle, RackUnit } from "@cellr/domain";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { chosenFrom, onChosen, orderIn, spotGone } from "./chosen";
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
      of: 1,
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

  it("are only as many as there is room for, and are still counted out of all the bottles", () => {
    const many = chosenFrom([fridge], at(2, 2), 40, "red");
    expect(many?.slots).toHaveLength(5);
    expect(many?.of).toBe(40);
  });

  it("are gone once something else lies there or the place is gone, and not before", () => {
    expect(spotGone([fridge], at(2, 2))).toBe(false);
    expect(spotGone([fridge], at(1, 2))).toBe(true);
    expect(spotGone([rack], at(2, 2))).toBe(true);
    // nothing was chosen, or "not placed yet"
    expect(spotGone([fridge], undefined)).toBe(false);
    expect(spotGone([fridge], null)).toBe(false);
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
      of: 1,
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
    // four were asked for: two of them have no room
    expect(chosenOf(plan!.steps, "white", 4)).toEqual({
      locationId: "fridge",
      type: "white",
      slots: [
        { row: 2, col: 3 },
        { row: 1, col: 1 },
      ],
      of: 4,
    });
  });

  it("are none when the bottles only come off their spots", () => {
    const none = { locationId: null, row: null, col: null };
    expect(chosenOf([{ bottleId: "b1", from: at(1, 2), to: none }], "white", 1)).toBeNull();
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

  it("by VoiceOver too, which hears which spot is selected and which is not, once one is", () => {
    expect(map).toContain("choosing={Boolean(chosen)}");
    expect(map).toContain("choosing ? { disabled, selected: chosen } : { disabled }");
    expect(map).toContain('choosing && !chosen ? { text: t("mobile.places.picker.notSelected") }');
    expect(list).toContain("chosen ? { disabled, selected: isChosen } : { disabled }");
    expect(list).toContain('chosen && !isChosen ? { text: t("mobile.places.picker.notSelected") }');
  });

  it("with its number out of all the bottles, also when there is no room for some", () => {
    expect(map).toContain("chosenOf={nth > 0 ? (chosen?.of ?? 0) : 0}");
    expect(list).toContain("chosenLabel(t, cell, nth, chosen?.of ?? 1)");
    expect(list).toContain("of={chosen?.of ?? 1}");
  });

  it("and let go once it is taken meanwhile, but not after a save that may have gone through", () => {
    const add = read("add", "add-screen.tsx");
    expect(add).toContain(
      "const settled = add.busy || add.uncertain || add.saved !== null; const gone = view !== undefined && !settled && spotGone(units, spot);",
    );
    expect(add).toContain("if (gone) onChoice(LET_GO);");
    const scan = read("add", "scanner-screen.tsx");
    expect(scan).toContain(
      "placeOpen(draft) && draft.saved === null && spotGone(units, place?.spot);",
    );
    expect(scan).toContain("if (gone) onPlace(undefined);");
    for (const source of [add, scan]) expect(source).toContain("{place !== undefined && !gone ? (");
  });

  it("softly, and at once under Reduce Motion", () => {
    expect(map).toContain("new Animated.Value(still ? 1 : 0)");
    expect(map).toContain("if (still) return shown.setValue(1);");
    expect(map.split("<Appear still={reduced}")).toHaveLength(3);
  });

  it("while the sheet of an empty spot is open: in the place, in the racks view and in 3D", () => {
    // only ringed: no bottle, no check mark, and still read as free
    expect(read("places", "place-screen.tsx")).toMatch(
      /<SpotMap (?:(?!chosen=|\/>).)*asking=\{asking\?\.unitId === unit\.id \? asking : null\}(?:(?!chosen=|\/>).)*\/>/,
    );
    expect(map).toContain("const lit = chosen || asked;");
    expect(map).toContain("{chosen ? <ChosenBadge");
    for (const file of ["cellar-racks.tsx", "cellar-3d.tsx"])
      expect(read("cellar", file)).toContain("asking={asking?.unitId === unit.id ? asking : null}");
    expect(read("places", "floor-plan.tsx")).toContain("asked ? styles.asked : null");
  });
});
