import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The stars' touch and VoiceOver wiring, read from the source as report.test.ts does: a native gesture and an
 * accessibility event cannot run in a unit test, but what decides them is written here and must stay so.
 */
const read = (...path: string[]) => readFileSync(join(__dirname, "..", "..", ...path), "utf8");
const parts = read("features", "cellar", "parts.tsx");
const sheet = read("ui", "sheet.tsx");

describe("sliding the stars inside a sheet", () => {
  it("is one finger, mostly sideways, and a tap otherwise", () => {
    expect(parts).toContain("maxPointers: 1,");
    expect(parts).toContain("activeOffsetX: [-SLIDE_START, SLIDE_START],");
    expect(parts).toContain("failOffsetY: [-SLIDE_SLANT, SLIDE_SLANT],");
    expect(parts).toContain("maxDistance: SLIDE_START,");
    expect(parts).toContain("useExclusiveGestures(slide, tap)");
  });

  it("holds the sheet from the moment a slide starts until the touch ends", () => {
    expect(parts).toContain("onActivate: (event) => slider.slideStart(event.x),");
    expect(parts).toContain("onFinalize: () => slider.release(),");
    expect(parts).toMatch(/slideStart\(x: number\) \{[^}]*this\.hold\(true\);/);
    expect(parts).toMatch(/release\(\) \{\s*this\.hold\(false\);/);
    expect(parts).toContain("useEffect(() => () => hold(false), [hold]);");
    // the sheet: no scroll while held, and a pull-down asks swipe(), which says no while held or locked
    expect(sheet).toContain("<HoldContext.Provider value={holdAs}>");
    expect(sheet).toContain("scrollEnabled={!held}");
    expect(sheet).toContain("onRequestClose={swipe}");
    expect(sheet).toMatch(
      /const swipe = \(\) => \{\s+if \(held\) return;\s+if \(!locked\) onClose\(\);/,
    );
    // each holder under its own name, let go when it unmounts; the close button is never held
    expect(sheet).toContain("useEffect(() => () => holdAs(who, false), [holdAs, who]);");
    expect(sheet).toMatch(/const close = \(\) => \{\s+if \(!locked\) onClose\(\);\s+\};/);
    expect(sheet).toContain("onPress={close}");
    // the header holds only the title and the close button; what the sheet is about scrolls with the body, so a long
    // wine name at the largest text never leaves the body without room (a pinned picture, new-place-sheet.tsx, goes
    // between the two)
    const header = sheet.slice(
      sheet.indexOf("<View style={styles.header}>"),
      sheet.indexOf("<ScrollView"),
    );
    expect(header).not.toContain("subtitle");
    const body = sheet.slice(sheet.indexOf("<ScrollView"), sheet.indexOf("</ScrollView>"));
    expect(body).toMatch(
      /\{subtitle \? \([\s\S]*\{subtitle\}[\s\S]*\) : null\}\s+\{pinned \? <View style=\{styles\.pinned\}>\{pinned\}<\/View> : null\}\s+<LoadingAs shape="lines">\{children\}<\/LoadingAs>/,
    );
    expect(sheet).not.toContain("allowSwipeDismissal");
    expect(sheet).toContain("<GestureHandlerRootView");
  });
});

describe("the stars for VoiceOver", () => {
  it("take a double tap without changing, and name only their own actions", () => {
    expect(parts).toContain("onAccessibilityTap={() => undefined}");
    expect(parts).toContain('accessibilityRole="adjustable"');
    expect(parts).not.toMatch(/name: "(increment|decrement|activate)"/);
    expect(parts).toContain('{ name: "tenthMore", label: tCellar("tenthMore") }');
    expect(parts).toContain('{ name: "tenthLess", label: tCellar("tenthLess") }');
  });

  it("move half a star by a swipe and a tenth by an action, without haptics", () => {
    expect(parts).toContain('if (name === "increment") slider.nudge(1, "half", true);');
    expect(parts).toContain('if (name === "decrement") slider.nudge(-1, "half", true);');
    expect(parts).toContain('if (name === "tenthMore") slider.nudge(1, "tenth", true);');
    expect(parts).toContain('if (name === "tenthLess") slider.nudge(-1, "tenth", true);');
  });
});
