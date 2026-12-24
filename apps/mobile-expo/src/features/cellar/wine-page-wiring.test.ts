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
