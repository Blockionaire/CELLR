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
    expect(portrait).toContain(
      "<Sheen glass={pictureGlass(box, height * aspect, height)} turn={turn} />",
    );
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

describe("the heart", () => {
  it("springs when it turns on, with a light tap, and not under Reduce Motion or when the page opens", () => {
    expect(wine).toContain("on={shownFavorite}");
    expect(floating).toContain("if (reduced || on !== true || before !== false) return;");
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
    expect(wine).toContain("animated: !reduced");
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
      'explore={{ selected, onSelect: setSelected, label: t("chooseYear") }}',
    );
    expect(chart).toContain("const next = scrub.to(model.pick, px);");
    expect(chart).toContain("if (next === null) return;\n    void Haptics.selectionAsync()");
    expect(chart).toContain("activateAfterLongPress: LONG_PRESS");
    expect(chart).toContain("failOffsetY: [-SCRUB_SLANT, SCRUB_SLANT]");
    expect(chart.match(/hold\(true\)/g)).toHaveLength(2);
    expect(chart.match(/hold\(false\)/g)).toHaveLength(2);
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
