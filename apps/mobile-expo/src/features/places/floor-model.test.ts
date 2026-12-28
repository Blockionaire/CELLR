import type { DrinkPhase, PlacedBottle, RackUnit, WineType } from "@cellr/domain";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  highlightKey,
  highlightsOf,
  litCount,
  litOf,
  OPEN_SPOTS,
  openAtFirst,
  sameHighlight,
  stillThere,
} from "./floor-model";

const bottle = (id: string, type: WineType, vintageId = `v-${id}`): PlacedBottle => ({
  bottleId: id,
  vintageId,
  producer: "Producer",
  wineName: "Wine",
  type,
  year: 2019,
  region: null,
  countryCode: null,
  row: 1,
  col: 1,
  image: null,
});

const unit = (id: string, rows: number, cols: number, bottles: PlacedBottle[] = []): RackUnit => ({
  id,
  label: id,
  kind: "rack",
  rows,
  cols,
  capacity: rows * cols,
  used: bottles.length,
  free: rows * cols - bottles.length,
  bottles,
});

const phases: Record<string, DrinkPhase> = { "v-a": "peak", "v-b": "young", "v-c": "ready" };
const phaseOf = (vintageId: string) => phases[vintageId];

describe("a highlight", () => {
  it("lights a kind of wine, or the bottles ready now, and dims the rest", () => {
    const red = bottle("a", "red");
    const white = bottle("b", "white");
    expect(litOf(red, null, phaseOf)).toBeNull();
    expect(litOf(red, { kind: "type", type: "red" }, phaseOf)).toBe(true);
    expect(litOf(white, { kind: "type", type: "red" }, phaseOf)).toBe(false);
    // "Ready now" is the cellar filter's: opening up, at its best, drink soon
    expect(litOf(red, { kind: "ready" }, phaseOf)).toBe(true);
    expect(litOf(white, { kind: "ready" }, phaseOf)).toBe(false);
    expect(litOf(bottle("c", "red"), { kind: "ready" }, phaseOf)).toBe(true);
    // a vintage the list does not know is not ready
    expect(litOf(bottle("x", "red"), { kind: "ready" }, phaseOf)).toBe(false);
  });

  it("lights these very bottles and no other of the same kind, as the same highlight whatever their order", () => {
    const these = { kind: "bottles" as const, ids: new Set(["a", "c"]) };
    expect(litOf(bottle("a", "red"), these, phaseOf)).toBe(true);
    expect(litOf(bottle("b", "red"), these, phaseOf)).toBe(false);
    const again = { kind: "bottles" as const, ids: new Set(["c", "a"]) };
    // a refresh does not make the rings glow up again; another bottle does
    expect(highlightKey(again)).toBe(highlightKey(these));
    expect(sameHighlight(again, these)).toBe(true);
    expect(sameHighlight({ kind: "bottles", ids: new Set(["a"]) }, these)).toBe(false);
    expect(sameHighlight({ kind: "ready" }, these)).toBe(false);
    expect(sameHighlight(null, these)).toBe(false);
  });

  it("offers a chip only for what the places hold, kinds in the domain's order, with counts", () => {
    const units = [
      unit("u1", 2, 2, [bottle("b", "white"), bottle("a", "red")]),
      unit("u2", 1, 3, [bottle("c", "red")]),
    ];
    expect(highlightsOf(units, phaseOf, true)).toEqual({
      ready: 2,
      types: [
        { type: "red", count: 2 },
        { type: "white", count: 1 },
      ],
    });
    // without the cellar's list, ripeness is not known: no "Ready now"
    expect(highlightsOf(units, phaseOf, false).ready).toBeNull();
    expect(litCount(units[0]!, { kind: "type", type: "red" }, phaseOf)).toBe(1);
    expect(litCount(units[0]!, null, phaseOf)).toBe(0);
  });

  it("is let go when its last bottle left, and a second tap on its chip lets it go", () => {
    const chips = highlightsOf([unit("u1", 1, 1, [bottle("b", "white")])], phaseOf, true);
    expect(stillThere({ kind: "type", type: "red" }, chips)).toBeNull();
    expect(stillThere({ kind: "type", type: "white" }, chips)).toEqual({
      kind: "type",
      type: "white",
    });
    expect(stillThere({ kind: "ready" }, chips)).toBeNull();
    expect(sameHighlight({ kind: "ready" }, { kind: "ready" })).toBe(true);
    expect(sameHighlight({ kind: "type", type: "red" }, { kind: "type", type: "white" })).toBe(
      false,
    );
    expect(sameHighlight(null, { kind: "ready" })).toBe(false);
  });
});

describe("the places open at first", () => {
  it("are all of them, unless together they are too many spots to draw: then the first", () => {
    const few = [unit("a", 3, 4), unit("b", 6, 8)];
    expect([...openAtFirst(few)]).toEqual(["a", "b"]);
    const many = [unit("a", 20, 20), unit("b", 20, 20)];
    expect(many.reduce((s, u) => s + u.rows * u.cols, 0)).toBeGreaterThan(OPEN_SPOTS);
    expect([...openAtFirst(many)]).toEqual(["a"]);
    expect([...openAtFirst([])]).toEqual([]);
  });
});

describe("how the racks view is wired", () => {
  const read = (path: string) => readFileSync(join(__dirname, path), "utf8").replace(/\r\n/g, "\n");
  const plan = read("floor-plan.tsx");
  const page = read("../cellar/cellar-racks.tsx");
  const screen = read("../cellar/cellar-screen.tsx");

  it("draws with SVG and plain views: no GL, so never a second 3D context beside the 3D view", () => {
    expect(plan).not.toMatch(/from "(expo-gl|three)"/);
    expect(page).not.toMatch(/from "(expo-gl|three|[./]*places\/rack3d[^"]*)"/);
    expect(plan).toContain('from "react-native-svg"');
    // the glow of the rings runs on the native driver
    expect(plan.match(/useNativeDriver: true/g)?.length).toBe(3);
    expect(plan).not.toContain("useNativeDriver: false");
  });

  it("has no tilt any more: the place is seen straight from the front, and the page scrolls as it is", () => {
    expect(plan).not.toMatch(/perspective|rotateX|rotateY|usePanGesture|GestureDetector/);
    expect(page).not.toMatch(
      /GestureHandlerRootView|scrollEnabled|floor\.(tilt|straight|pushHint)/,
    );
  });

  it("rings at once under Reduce Motion and is one button with VoiceOver", () => {
    // a new glow for each highlight, unseen at first (no flash of the new rings), whole at once under Reduce Motion
    expect(plan).toContain("new Animated.Value(reduced ? 1 : 0), [key, reduced]");
    expect(plan).toContain("if (key === null || reduced) return;");
    expect(plan).toContain("const whole = screenReader || layout.size < TAP_CELL;");
    expect(plan).toContain('accessibilityHint={t("mobile.places.openHint")}');
  });

  it("keeps every press area as it was when a highlight changes: the handlers it is given stay the same", () => {
    expect(plan).toContain(
      "const tapBottle = useCallback((b: PlacedBottle) => latest.current.onBottle(b), []);",
    );
    expect(plan).toContain(
      "const holdBottle = useCallback((b: PlacedBottle) => latest.current.onHold(b), []);",
    );
    expect(plan).toContain("onBottle={tapBottle}");
    expect(plan).toContain("onHold={holdBottle}");
    // what a tap opens is part of what a press area is made again for
    expect(plan).toContain("a.bottle.vintageId === b.bottle.vintageId &&");
  });

  it("presses the CELLR mark into the capsules with the app's own logo", () => {
    expect(plan).toContain('import mark from "../../../assets/brand/logo-mark.png";');
    expect(plan).toContain("tintColor: m.face");
  });

  it("says under each plan what a tap there does, and names each kind of wine beside its colour", () => {
    expect(plan).toContain(
      'whole ? t("mobile.places.floor.openPlanHint") : t("mobile.places.floor.tapHint")',
    );
    expect(page).not.toContain("floor.tapHint");
    expect(page).toContain("dot={WINE_TINT[type]}");
  });

  it("is the Cellar's racks view, between the list and 3D", () => {
    expect(screen).toMatch(
      /\{ value: "list", label: t\("viewList"\) \},\s+\{ value: "racks", label: t\("viewRacks"\) \},\s+\{ value: "3d"/,
    );
    expect(screen).toContain('if (chosenView === "racks")');
    expect(screen).toContain("<CellarRacksPage");
  });
});
