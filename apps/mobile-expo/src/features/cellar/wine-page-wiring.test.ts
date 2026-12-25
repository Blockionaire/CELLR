import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The wine page's live parts, read from the source as ui/motion-wiring.test.ts does: a turning bottle, frosted glass
 * and a springing heart cannot run under Node, but what decides them is written here and must stay so.
 */
const read = (...path: string[]) => readFileSync(join(__dirname, "..", "..", ...path), "utf8");
const stage = read("features", "cellar", "tilt-stage.tsx");
const portrait = read("features", "cellar", "portrait.tsx");
const wine = read("features", "cellar", "wine-screen.tsx");
const glass = read("ui", "glass.tsx");
const transparency = read("ui", "transparency.ts");
const floating = read("ui", "floating.tsx");
const banner = read("ui", "banner.tsx");
const pkg = JSON.parse(read("..", "package.json")) as { dependencies: Record<string, string> };

describe("the bottle a finger turns", () => {
  it("is the wine page's, with the light on its glass", () => {
    expect(wine).toContain("<TiltStage>");
    expect(wine).toContain("turn={turn}");
    expect(portrait).toContain("<Sheen glass={drawnGlass(wine.type, height)} turn={turn} />");
    // a library picture may have a background of its own: only the shade, kept to the picture as it is fitted
    expect(portrait).toContain(
      "<Sheen glass={pictureBody(box, height, aspect)} light={false} turn={turn} />",
    );
    // a bottle caught mid-swing stays where it is until the native side has said where that is
    expect(stage).toContain("turn.stopAnimation((angle) => grip.caught(angle));");
    expect(stage).toContain("if (angle !== null) turn.setValue(angle);");
  });

  it("takes only a sideways drag, stands still under Reduce Motion and swings back on the native driver", () => {
    expect(stage).toContain("enabled: !reduced");
    expect(stage).toContain("activeOffsetX: [-TILT_START, TILT_START]");
    expect(stage).toContain("failOffsetY: [-TILT_SLANT, TILT_SLANT]");
    expect(stage).toMatch(
      /if \(!reduced\) return;\s+turn\.stopAnimation\(\);\s+turn\.setValue\(0\);/,
    );
    expect(stage).toContain("useNativeDriver: true");
    expect(stage).not.toMatch(/useNativeDriver: false|Animated\.loop/);
  });
});

describe("frosted glass", () => {
  it("is expo-blur at exactly the version Expo Go 58 carries", () => {
    expect(pkg.dependencies["expo-blur"]).toBe("58.0.7");
  });

  it("turns solid under Reduce Transparency, and lies behind the round buttons and the saved banner", () => {
    expect(transparency).toContain("isReduceTransparencyEnabled");
    expect(transparency).toContain('"reduceTransparencyChanged"');
    expect(glass).toMatch(
      /\{solid \? \(\s+<View style=\{\[StyleSheet\.absoluteFill, \{ backgroundColor: colors\[tone\] \}\]\} \/>/,
    );
    expect(glass).toContain('pointerEvents="none"');
    expect(floating).toContain("<GlassFill radius={MIN_TOUCH / 2} />");
    expect(banner).toContain('<GlassFill radius={radii.pill} tone="raised" />');
  });
});

describe("glass is never under a fading parent", () => {
  it("the banner rises from the screen's edge, and only fades (at once) under Reduce Motion", () => {
    expect(banner).toMatch(/const move = reduced\s+\? \{ opacity: shown \}\s+: \{\s+transform:/);
    expect(banner).toContain(
      "<Animated.View onLayout={(e) => setTall(e.nativeEvent.layout.height)} style={move}>",
    );
    // it waits below the edge by its own measured height, so a long message at the largest text goes out of sight
    expect(banner).toContain("outputRange: [bannerAway(bottom, tall, screen), 0],");
  });

  it("a round button dims only its symbol under Reduce Motion, never its glass", () => {
    expect(floating).toContain("dims={false}");
    expect(floating).toContain("reduced && pressed && !disabled ? PRESSED_STILL : null");
    expect(read("ui", "press.tsx")).toContain(
      "dims && reduced && pressed && !inactive ? PRESSED_STILL : null",
    );
  });
});

describe("the heart", () => {
  it("springs when it turns on, with a light tap, and not under Reduce Motion or when the page opens", () => {
    expect(wine).toContain("on={shownFavorite}");
    // cut off mid-spring (a failed write, a quick second tap), it is back at its own size at once
    expect(floating).toMatch(
      /if \(!springsOn\(before, on, reduced\)\) \{\s+size\.stopAnimation\(\);\s+size\.setValue\(1\);\s+return;/,
    );
    expect(floating).toContain("if (on === false)");
    expect(floating).toContain("Haptics.ImpactFeedbackStyle.Light");
  });
});

describe("at a glance", () => {
  it("rolls the number of bottles, and the tiles with a part further down go there", () => {
    expect(wine).toContain('<RollingNumber text={cell.value} variant="title" weight="medium" />');
    expect(wine).toContain('to: "bottles"');
    expect(wine).toContain('to: "drink"');
    expect(wine).toContain('to: "worth"');
    expect(wine).toContain("animated: !reduced && !screenReader");
    // VoiceOver goes along, to the part's title
    expect(wine).toContain(
      'if (screenReader && title) AccessibilityInfo.sendAccessibilityEvent(title, "focus");',
    );
    // no empty wrapper (and its gap) when the worth has nothing to show
    expect(wine).toMatch(
      /\{insight\.data\?\.ready \? \(\s+<View onLayout=\{\(e\) => mark\("worth"/,
    );
    expect(wine).toContain('accessibilityRole="button"');
  });
});

describe("the glance sheets, as the web's", () => {
  const chart = read("features", "cellar", "drink-chart.tsx");
  const sheet = read("features", "cellar", "drink-sheet.tsx");
  const worth = read("features", "cellar", "worth-section.tsx");

  it("open from the drinking window and worth tiles; the bottles tile goes to its part", () => {
    expect(wine).toContain('to === "bottles" ? goTo("bottles") : setGlance(to)');
    expect(wine).toContain('{glance === "drink" ? (');
    expect(wine).toContain("<DrinkSheet");
    expect(wine).toContain('{glance === "worth" ? (');
    expect(wine).toContain("<ValueSheet");
    expect(wine).toContain('setTimeout(() => goTo("worth"), MANAGE_AFTER_MS)');
  });

  it("move through the years on a chart that ticks once per year and holds the sheet while a finger is on it", () => {
    expect(sheet).toContain(
      'explore={{ selected: chosen, onSelect: setSelected, label: t("chooseYear") }}',
    );
    // after a refresh the chart, the buttons and the words use one year, kept to the window as it is now
    const keep = "const chosen = keepYear(selected, range);";
    const kept = sheet.indexOf(keep);
    expect(kept).toBeGreaterThan(0);
    // below it, `selected` appears once more, only as `selected: chosen`
    expect(sheet.slice(kept + keep.length).match(/\bselected\b/g)).toEqual(["selected"]);
    expect(sheet).toContain("phaseForYear(drink, chosen)");
    expect(chart).toContain("const next = scrub.to(model.pick, px);");
    expect(chart).toContain(
      "if (next === null) return;\n    if (tick) void Haptics.selectionAsync()",
    );
    // picking the point up on another year: the firm tick alone, not a year's tick with it
    expect(chart).toMatch(
      /ImpactFeedbackStyle\.Light\)\.catch\(\(\) => undefined\);\s+move\(event\.x, false\);/,
    );
    expect(chart).toContain("activateAfterLongPress: LONG_PRESS");
    expect(chart).toContain("failOffsetY: [-SCRUB_SLANT, SCRUB_SLANT]");
    // the drag and the lift each hold under their own name and let go only of their own
    expect(chart).toContain("const holdDrag = useSheetHold();");
    expect(chart).toContain("const holdLift = useSheetHold();");
    for (const who of ["Drag", "Lift"]) {
      expect(chart.match(new RegExp(`hold${who}\\(true\\)`, "g"))).toHaveLength(1);
      expect(chart.match(new RegExp(`hold${who}\\(false\\)`, "g"))).toHaveLength(1);
    }
    expect(chart).toMatch(
      /onFinalize: \(\) => \{\s+setHolding\(\(was\) => \(\{ \.\.\.was, drag: false \}\)\);\s+holdDrag\(false\);/,
    );
    expect(chart).toMatch(
      /onFinalize: \(\) => \{\s+setHolding\(\(was\) => \(\{ \.\.\.was, lift: false \}\)\);\s+holdLift\(false\);/,
    );
    expect(chart).not.toMatch(/\bhold\((true|false)\)/);
    // VoiceOver: an adjustable control with the year and its phase
    expect(chart).toContain('accessibilityRole="adjustable"');
    expect(chart).toContain(
      'accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}',
    );
  });

  it("the value sheet shows its pages and the way to change or look it up", () => {
    expect(worth).toContain("<WorthFacts view={view} />");
    expect(worth).toContain('label={worth === null ? tInsights("valueSet") : t("manage")}');
  });
});

describe("the wine page as it scrolls, with its actions pinned (the web's page)", () => {
  const motion = read("features", "cellar", "use-wine-scroll.ts");
  const title = read("features", "cellar", "wine-title.tsx");
  const bar = read("features", "cellar", "wine-bar.tsx");

  it("scrolls on the native driver, and the stage shrinks from its floor only when motion is welcome", () => {
    expect(wine).toContain("<Animated.ScrollView");
    expect(wine).toContain("onScroll={scroll.onScroll}");
    expect(wine).toContain("scrollEventThrottle={16}");
    expect(motion).toContain("{ useNativeDriver: true }");
    expect(motion).toMatch(/if \(reduced\) return null;/);
    expect(motion).toContain('transformOrigin: "bottom"');
    expect(wine).toContain("<Animated.View style={[styles.stage, scroll.stage]}>");
  });

  it("brings the name into the bar once its own line has gone under it, moving and never fading its glass", () => {
    expect(wine).toContain(
      "<FloatingBar title={<WineTitle rise={scroll.rise} text={wine.name} />}>",
    );
    expect(wine).toContain("onLayout={scroll.hero}");
    expect(wine).toContain("onLayout={scroll.name}");
    expect(motion).toContain("titleRise(nameBottom, top + FLOATING_BAR, TITLE_SLOT, reduced)");
    expect(title).toContain("transform: [{ translateY: rise }]");
    expect(title).not.toMatch(/opacity/);
    expect(title).toContain('overflow: "hidden"');
    // VoiceOver has the name as the page's own title already
    expect(title).toContain('importantForAccessibility="no-hide-descendants"');
    expect(floating).toContain("{title}");
  });

  it("shares the wine with the phone's own share sheet, beside the heart", () => {
    expect(wine).toContain('icon="square.and.arrow.up"');
    expect(wine).toContain("Share.share({ message:");
    expect(wine.indexOf('icon="square.and.arrow.up"')).toBeLessThan(
      wine.indexOf("on={shownFavorite}"),
    );
  });

  it("pins open (or add more), move, rate and edit to the foot of the screen, on glass, as one group", () => {
    const pinned = wine.slice(wine.indexOf("<WineBar"), wine.indexOf("</WineBar>"));
    expect(pinned).toContain('label={t("open")} onPress={showOpen}');
    expect(pinned).toContain('label={t("addMore")} onPress={addMore}');
    expect(pinned).toContain('label={t("move")}');
    expect(pinned).toContain('pathname: "/places/move", params: { bottle: toMove.id }');
    expect(pinned).toContain('label={tTasting("howWasIt")}');
    expect(pinned).toContain('label={t("edit")}');
    // they are no longer in the page as well
    const page = wine.slice(0, wine.indexOf("</Animated.ScrollView>"));
    expect(page).not.toContain("onPress={() => setRating(facts.rateTarget)}");
    expect(page).not.toContain('label={t("open")}');
    expect(bar).toContain('accessibilityRole="toolbar"');
    expect(bar).toContain("<GlassFill radius={0} />");
    expect(bar).toContain("paddingBottom: insets.bottom + space.sm");
    // the page leaves room for it, and the saved banner floats above it
    expect(wine).toContain("paddingBottom: space.xxl + barHeight");
    expect(wine).toContain("<SavedBanner clear={barHeight}");
    expect(banner).toContain("const bottom = clear ? clear + space.sm : insets.bottom + space.lg;");
  });

  it("leaves the top of the page to the shell's page light: no new fill over it", () => {
    expect(wine).not.toMatch(/pageGlow|page-light/);
    expect(title).not.toMatch(/backgroundColor/);
  });
});
