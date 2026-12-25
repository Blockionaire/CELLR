import type { DrinkPhase, PlacedBottle, RackUnit, WineType } from "@cellr/domain";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  CELL_GAP,
  cellSize,
  FLAT,
  highlightsOf,
  LEAN,
  litCount,
  litOf,
  MAX_CELL,
  MAX_TILT,
  MIN_CELL,
  OPEN_SPOTS,
  openAtFirst,
  PERSPECTIVE,
  pushed,
  retentionOf,
  sameHighlight,
  stillThere,
  TAP_CELL,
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

describe("the floor plan's lean", () => {
  it("is the old app's: perspective 1100, 14° and −13°, and flat straight from the front", () => {
    expect(PERSPECTIVE).toBe(1100);
    expect(LEAN).toEqual({ x: 14, y: -13 });
    expect(FLAT).toEqual({ x: 0, y: 0 });
  });

  it("is pushed by a finger, never past 18° either way, and stays put without one", () => {
    expect(pushed(LEAN, 0, 0, 300)).toEqual(LEAN);
    // sideways turns it round the vertical axis, up leans the top away
    expect(pushed(FLAT, 100, 0, 300).y).toBeGreaterThan(0);
    expect(pushed(FLAT, 0, -100, 300).x).toBeGreaterThan(0);
    for (const [dx, dy] of [
      [5000, 0],
      [-5000, 0],
      [0, 5000],
      [0, -5000],
    ] as const) {
      const t = pushed(LEAN, dx, dy, 300);
      expect(Math.abs(t.x)).toBeLessThanOrEqual(MAX_TILT);
      expect(Math.abs(t.y)).toBeLessThanOrEqual(MAX_TILT);
    }
    expect(MAX_TILT).toBe(18);
    // a plan of no width does not divide by nothing
    expect(Number.isFinite(pushed(LEAN, 10, 10, 0).x)).toBe(true);
  });
});

describe("the size of a spot", () => {
  it("fills the width without a sideways scroll, within its bounds", () => {
    const width = 311;
    for (const cols of [1, 4, 8, 12, 30]) {
      const size = cellSize(cols, width);
      expect(size).toBeGreaterThanOrEqual(MIN_CELL);
      expect(size).toBeLessThanOrEqual(MAX_CELL);
      if (size > MIN_CELL) expect(cols * size + (cols - 1) * CELL_GAP).toBeLessThanOrEqual(width);
    }
    expect(cellSize(4, 311)).toBe(MAX_CELL);
    // a rack of 30 positions is an overview: too small to tap, so the plan opens the place
    expect(cellSize(30, 311)).toBeLessThan(TAP_CELL);
    expect(cellSize(0, 311)).toBe(MAX_CELL);
  });
});

describe("a spot held on a leaning plan", () => {
  it("keeps its press while the finger is where the perspective draws it, on the outer rows of a tall rack too", () => {
    // the review's case: 20 shelves of spots of the largest size, some 37 points between press area and picture
    expect(retentionOf(20, 6, MAX_CELL)).toBeGreaterThanOrEqual(37 + 8);
    // a small place keeps a little room for the finger, a huge one a bounded amount
    expect(retentionOf(1, 1, MAX_CELL)).toBeGreaterThanOrEqual(16);
    expect(retentionOf(200, 200, MAX_CELL)).toBeLessThanOrEqual(72);
    expect(retentionOf(6, 4, 30)).toBeLessThan(retentionOf(20, 4, 30));
  });
});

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

describe("how the floor plan is wired", () => {
  const read = (path: string) => readFileSync(join(__dirname, path), "utf8").replace(/\r\n/g, "\n");
  const plan = read("floor-plan.tsx");
  const page = read("../cellar/cellar-racks.tsx");
  const screen = read("../cellar/cellar-screen.tsx");

  it("draws with plain views: no GL, so never a second 3D context beside the 3D view", () => {
    expect(plan).not.toMatch(/from "(expo-gl|three)"/);
    expect(page).not.toMatch(/from "(expo-gl|three|[./]*places\/rack3d[^"]*)"/);
    // the lean, the push and the pulse run on the native driver
    expect(plan.match(/useNativeDriver: true/g)?.length).toBeGreaterThanOrEqual(6);
    expect(plan).not.toContain("useNativeDriver: false");
  });

  it("stands still under Reduce Motion and is one button with VoiceOver", () => {
    expect(plan).toContain("enabled: !reduced && !screenReader,");
    expect(plan).toContain("const whole = screenReader || size < TAP_CELL;");
    expect(plan).toContain('accessibilityHint={t("mobile.places.openHint")}');
    // flat at first under Reduce Motion, the button still there
    expect(page).toContain("const leaning = lean ?? !reduced;");
  });

  it("leaves the page's scroll to up and down, and holds the page while a finger pushes", () => {
    expect(plan).toContain("activeOffsetX: [-10, 10],");
    expect(plan).toContain("failOffsetY: [-12, 12],");
    expect(page).toContain("scrollEnabled={!touching}");
    expect(page).toContain("<GestureHandlerRootView");
  });

  it("keeps every spot as it was while a finger pushes: the handlers it is given stay the same", () => {
    expect(plan).toContain(
      "const tapBottle = useCallback((b: PlacedBottle) => latest.current.onBottle(b), []);",
    );
    expect(plan).toContain(
      "const holdBottle = useCallback((b: PlacedBottle) => latest.current.onHold(b), []);",
    );
    expect(plan).toContain("onBottle={whole ? undefined : tapBottle}");
    expect(plan).toContain("onHold={whole ? undefined : holdBottle}");
    // what a tap opens is part of what a spot is drawn again for
    expect(plan).toContain("a.cell.bottle?.vintageId === b.cell.bottle?.vintageId &&");
    expect(plan).toContain("pressRetentionOffset={retain}");
  });

  it("lets the page scroll again when it goes under a finger, and pushes on from where it is", () => {
    expect(plan).toMatch(
      /useEffect\(\s*\(\) => \(\) => \{\s*if \(!holding\.current\) return;\s*holding\.current = false;\s*latest\.current\.onTouching\(false\);/,
    );
    expect(plan).toContain("x.stopAnimation((at) => {");
    expect(plan).toContain(
      "pushed(pushFrom.current, event.translationX, event.translationY, width)",
    );
  });

  it("says under each plan what a tap there does: a spot's wine, or the place", () => {
    expect(plan).toContain(
      'whole ? t("mobile.places.floor.openPlanHint") : t("mobile.places.floor.tapHint")',
    );
    expect(page).not.toContain("floor.tapHint");
    expect(page).toContain('t("mobile.places.floor.pushHint")');
  });

  it("is the Cellar's racks view, between the list and 3D", () => {
    expect(screen).toMatch(
      /\{ value: "list", label: t\("viewList"\) \},\s+\{ value: "racks", label: t\("viewRacks"\) \},\s+\{ value: "3d"/,
    );
    expect(screen).toContain('if (chosenView === "racks")');
    expect(screen).toContain("<CellarRacksPage");
  });
});
