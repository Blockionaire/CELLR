import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { springs } from "./tokens";

/** The frame round every page, read from the source as motion-wiring.test.ts does: what decides it must stay so. */
const read = (...path: string[]) =>
  readFileSync(join(__dirname, "..", ...path), "utf8").replace(/\r\n/g, "\n");
const bar = read("ui", "tab-bar.tsx");
const tabs = read("app", "(tabs)", "_layout.tsx");
const glide = read("ui", "glide.ts");
const fold = read("ui", "fold.tsx");
const choice = read("ui", "choice.tsx");
const screen = read("ui", "screen.tsx");

describe("the springs", () => {
  it("are the web's", () => {
    const web = readFileSync(
      join(__dirname, "..", "..", "..", "web", "src", "ui", "motion.ts"),
      "utf8",
    );
    for (const [name, spring] of Object.entries(springs))
      expect(web).toContain(
        `${name}: { type: "spring", stiffness: ${spring.stiffness}, damping: ${spring.damping} }`,
      );
  });
});

describe("the tab bar", () => {
  it("stays the router's own for VoiceOver: its events, name, role and state on the whole tab", () => {
    expect(bar).toContain("<BottomTabBar {...props} insets={NO_INSETS} />");
    for (const wire of [
      'aria-label={button["aria-label"]}',
      "aria-selected={selected}",
      "onLongPress={button.onLongPress}",
      "onPress={button.onPress}",
      "role={button.role}",
      "accessibilityShowsLargeContentViewer={button.accessibilityShowsLargeContentViewer}",
    ])
      expect(bar).toContain(wire);
    expect(tabs).toContain(
      'tabBarAccessibilityLabel: shell("tab", { name: title, index, count: 5 })',
    );
    expect(tabs.match(/<Tabs\.Screen/g)).toHaveLength(5);
  });

  it("opens the scanner over the tabs instead of selecting Scan", () => {
    expect(tabs).toMatch(/event\.preventDefault\(\);\s+router\.push\("\/scan"\);/);
  });

  it("keeps a press on the raised Scan button as far up as its disc stands out of the bar", () => {
    expect(bar).toContain("pressRetentionOffset={raised ? RAISED_KEEPS : undefined}");
    expect(bar).toContain(
      "const RAISED_KEEPS = { top: DISC_LIFT + RING - PILL_TOP + 20 } as const;",
    );
  });

  it("tells the pages how much of them it covers, and each page leaves the room", () => {
    expect(bar).toContain("onLayout={(e) => onHeight(e.nativeEvent.layout.height)}");
    expect(tabs).toContain("onHeight={setMeasured}");
    expect(screen).toContain("clearOf(StyleSheet.flatten(inside), space)");
    // these two do not make the room themselves
    expect(read("app", "(tabs)", "cellar", "_layout.tsx")).toContain("<AboveTabBar>");
    expect(read("app", "(tabs)", "places", "[id].tsx")).toContain("<AboveTabBar>");
  });

  it("is solid under Reduce Transparency: its glass is the app's one glass", () => {
    expect(bar).toContain('<GlassFill radius={0} tone="canvas" veil={VEIL[scheme]} />');
  });
});

describe("the light on a dark page", () => {
  it("is the page's background, so the scroll view stays its first view and a large title still folds", () => {
    expect(screen).toContain(
      "style={[styles.screen, light]}>\n      {scroll ? (\n        <ScrollView",
    );
    expect(read("ui", "header.ts").match(/backgroundColor: barColour\(colors\)/g)).toHaveLength(2);
  });
});

describe("the gliding pill", () => {
  it("glides only to another choice, on the native driver, and never under Reduce Motion", () => {
    expect(glide).toContain("const glides = was.current !== chosen && !reduced;");
    expect(glide).toContain("useNativeDriver: true, ...springs.snap");
    expect(glide).toContain("else at.setValue({ x, y });");
    expect(bar).toContain("useGlide(");
    expect(choice).toContain("useGlide(");
  });

  it("is hidden from VoiceOver and takes no touches; the options stay radios with their state", () => {
    for (const source of [bar, choice])
      expect(source).toMatch(
        /<Animated\.View\s+accessibilityElementsHidden\s+importantForAccessibility="no-hide-descendants"\s+pointerEvents="none"/,
      );
    expect(choice).toContain("accessibilityState={{ selected, disabled }}");
  });
});

describe("a folded part", () => {
  it("moves only when motion is wanted, and is out of VoiceOver's reach while folded", () => {
    expect(fold).toContain("if (!reduced) LayoutAnimation.configureNext(MAKE_ROOM);");
    expect(fold).toContain("if (reduced) shown.setValue(toValue);");
    expect(fold).toContain("accessibilityElementsHidden={!open}");
    expect(fold).toContain('folded: { overflow: "hidden", height: 0 },');
  });
});
