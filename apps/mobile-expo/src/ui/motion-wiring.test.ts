import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The app's small motions, read from the source as stars-wiring.test.ts does: a press, a rolling number and a rack's
 * spots cannot run under Node, but what decides them is written here and must stay so.
 */
const read = (...path: string[]) => readFileSync(join(__dirname, "..", ...path), "utf8");
const press = read("ui", "press.tsx");
const rolling = read("ui", "rolling-number.tsx");
const spots = read("features", "places", "spot-map.tsx");
const drag = read("features", "places", "drag.tsx");

describe("a press", () => {
  it("springs on the native driver, and only dims under Reduce Motion", () => {
    expect(press).toContain(
      "Animated.spring(give, { toValue: scale, useNativeDriver: true, ...PRESS_IN })",
    );
    expect(press).toContain("reduced && pressed && !inactive ? PRESSED_STILL : null");
    expect(press).toContain("if (!reduced && !inactive)");
    for (const source of [press, rolling, spots])
      expect(source).not.toMatch(/useNativeDriver: false/);
  });

  it("is the one the buttons, chips and cards use", () => {
    expect(read("ui", "button.tsx")).toContain("<Press");
    expect(read("ui", "button.tsx")).toContain("scale={0.98}");
    expect(read("ui", "chip.tsx")).toContain("<Press");
    expect(read("features", "cellar", "wine-card.tsx")).toContain("<Press");
    expect(read("features", "home", "home-screen.tsx")).toContain("<Press");
  });
});

describe("a rolling number", () => {
  it("is read once by VoiceOver and moves only under motion", () => {
    expect(rolling).toContain("accessibilityLabel={text}");
    expect(rolling).toContain("if (reduced || placedFor.current !== line)");
    // placed before the first paint, and laid over plain text only while that fits on one line
    expect(rolling).toContain("useLayoutEffect(() => {");
    expect(rolling).not.toMatch(/\buseEffect\(/);
    expect(rolling).toContain("const one = e.nativeEvent.lines.length <= 1;");
    expect(rolling).toContain("{oneLine ? (");
    expect(read("features", "insights", "insights-screen.tsx")).toContain("<RollingNumber");
  });
});

describe("the rack's spots", () => {
  it("leave a dragged bottle's landing to the drag, and move nothing under Reduce Motion", () => {
    expect(spots).toContain("dropped: (bottleId) => drag?.landed(bottleId) ?? false,");
    expect(drag).toMatch(
      /this\.dropped\.add\(plan\.bottle\.bottleId\);\s*this\.show\(\{ \.\.\.lifted, held: false \}\);\s*now\.onDrop\(plan\);/,
    );
    expect(drag).toContain(
      "readonly landed = (bottleId: string): boolean => this.dropped.delete(bottleId);",
    );
    expect(spots).toContain("arrived > 0 && !reduced ?");
    expect(spots).toContain("left && leftTurn > 0 && !reduced ?");
    // what does not move clicks at once; a bottle that slides in clicks as it settles (slide-model.ts)
    expect(spots).toContain(
      'if (next.tick && (reduced || next.what === NO_CHANGE || next.what.arrived.size === 0))\n      feel("land");',
    );
    expect(spots).toContain("clicks(i, order.size)");
    expect(spots).toContain("landed: (bottleIds) => landings.take(bottleIds),");
  });

  it("only on screen, and forgets every mark at the next reading or once the motion is over", () => {
    expect(spots).toContain("shown: focused,");
    expect(spots).toContain("const focused = useIsFocused();");
    expect(spots).toContain(
      "const moment = useSyncExternalStore(motion.subscribe, motion.current);",
    );
    expect(spots).toContain("const over = setTimeout(motion.forget, MOVING_FOR);");
  });
});
