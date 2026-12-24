import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * How dragging a bottle is wired, read from the source as stars-wiring.test.ts does: a native gesture cannot run in a
 * unit test, but what keeps it apart from scrolling, tapping and VoiceOver is written here and must stay so. What a
 * drop does is tested for real in drag-model.test.ts.
 */
const read = (name: string) => readFileSync(join(__dirname, name), "utf8").replace(/\r\n/g, "\n");
const drag = read("drag.tsx");
const page = read("drag-page.tsx");
const strip = read("unplaced-strip.tsx");
const screen = read("place-screen.tsx");
const map = read("spot-map.tsx");

describe("holding a bottle", () => {
  it("lifts it only after a rest, with one finger, in the rack and in the strip", () => {
    expect(drag).toContain("export const HOLD = 300;");
    for (const source of [drag, strip]) {
      expect(source).toContain("activateAfterLongPress: HOLD,");
      expect(source).toContain("maxPointers: 1,");
      expect(source).toContain("onDeactivate: (event) => drag.release(event.canceled),");
      expect(source).toContain("onFinalize: () => drag.release(true),");
    }
  });

  it("gives an empty spot back to the scrolling at once", () => {
    expect(drag).toContain("onBegin: (event) => drag.touched(event, event.handlerTag),");
    expect(drag).toMatch(
      /if \(this\.bottleUnder\(touch\)\) return;\s+try \{\s+GestureStateManager\.fail/,
    );
  });

  it("keeps the page, the rack and the strip still while a bottle is held", () => {
    expect(page).toContain("scrollEnabled: !held,");
    expect(drag).toContain("scrollEnabled={!held}");
    expect(strip).toContain("scrollEnabled={!lifted?.held}");
    expect(page).toContain("<GestureHandlerRootView");
  });

  it("says no before anything lifts, when offline or while a move is being saved", () => {
    expect(drag).toMatch(
      /if \(this\.now\.blocked\) \{\s+feel\("no"\);\s+this\.now\.onBack\(this\.now\.blocked\);\s+return;/,
    );
    expect(screen).toContain("const blocked = heldBack({ offline, saving: write.busy });");
  });

  it("lets the page go when the rack or the strip's bottle goes away under the finger", () => {
    // the gesture handler has no last callback for a view that is gone
    expect(drag).toContain("useEffect(() => () => drag.gone(), [drag]);");
    expect(strip).toContain("useEffect(() => () => drag.gone(bottleId), [drag, bottleId]);");
  });

  it("is not also a tap", () => {
    expect(screen).toContain(
      "if (cell.bottle && !drag.dragging()) bottleActions(cell.bottle, cell);",
    );
    expect(screen).toContain("if (!drag.dragging()) chooseSpot(bottle);");
  });
});

describe("while the finger moves", () => {
  it("draws no spot again: the spots do not know of the drag", () => {
    const spot = map.slice(map.indexOf("interface SpotProps"), map.indexOf("const useStyles"));
    expect(spot).not.toMatch(/drag|useLifted/i);
    expect(drag).toContain("new Animated.Value(value, { useNativeDriver: true })");
    // following the finger tells no listener
    const follow = drag.slice(drag.indexOf("private follow()"), drag.indexOf("private plan("));
    expect(follow).not.toContain("this.show(");
  });

  it("neither grows nor glides under Reduce Motion", () => {
    expect(drag).toContain("if (this.now.reduced) this.raise.setValue(RAISED);");
    expect(drag).toContain("if (!this.now || this.now.reduced) return landed();");
  });
});

describe("the tap way stays", () => {
  it("for everyone: a bottle in the rack, one without a place, and VoiceOver", () => {
    expect(screen).toContain('text: t("racks.peekMove"),');
    expect(screen).toContain('router.push({ pathname: "/places/move"');
    expect(strip).toContain("onPress={() => onTap(bottle)}");
    expect(page).toContain("accessibilityElementsHidden");
    expect(drag).toContain("accessibilityElementsHidden");
  });
});
