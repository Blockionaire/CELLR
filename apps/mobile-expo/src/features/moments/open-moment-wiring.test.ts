import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * How the opening moment is wired, read from the source as cellar-3d-wiring.test.ts does: its gestures, GL view and
 * sensor cannot run in a unit test, but what keeps it honest must stay (docs/mobile/OPEN-MOMENT.md).
 */
const read = (path: string) => readFileSync(join(__dirname, path), "utf8").replace(/\r\n/g, "\n");
const moment = read("open-moment.tsx");
const timeline = read("open-moment-run.ts");
const view = read("open-bottle-3d.tsx");
const bottle = read("three/bottle.ts");
const stage = read("three/stage.ts");
const glass = read("wine-glass.tsx");
const layer = read("moment-layer.tsx");
const page = read("../cellar/wine-screen.tsx");
const root = read("../../app/_layout.tsx");

describe("the moment of opening a bottle", () => {
  it("plays only once the bottles are saved as opened, from the page's own answer, after the pill", () => {
    const opened = page.indexOf("const onOpened = ");
    const pill = page.indexOf('setSaid(success(text, { flourish: "uncork"', opened);
    const play = page.indexOf("celebrate(fresh, said);", opened);
    expect(opened).toBeGreaterThan(-1);
    expect(pill).toBeGreaterThan(opened);
    expect(play).toBeGreaterThan(pill);
    // nothing else asks for it: not the sheet, not a retry
    expect(page.match(/playOpenMoment\(/g)).toHaveLength(1);
    expect(page.match(/celebrate\(/g)).toHaveLength(1);
  });

  it("flows into the rating only where none was given or may have been, and only on the page that asked", () => {
    expect(page).toContain("!said.rated &&");
    expect(page).toContain("!said.ratedBefore &&");
    expect(page).toContain("!said.ratingUnsure &&");
    expect(page).toContain("mineFor(detail, first.id) === null");
    expect(page).toContain(
      "if (into && first && mounted.current && navigation.isFocused()) setRating(first);",
    );
  });

  it("lies over every page, and the pill waits behind it as behind a sheet", () => {
    expect(root.indexOf("<MomentLayer />")).toBeGreaterThan(root.indexOf("<FlightLayer />"));
    expect(layer).toContain("const release = cover();");
    expect(layer).toContain("setTimeout(release, 120);");
  });

  it("moves on the native driver alone, with no other animation library", () => {
    for (const source of [moment, timeline, glass]) {
      expect(source).not.toMatch(/useNativeDriver: false/);
      expect(source).not.toMatch(/react-native-reanimated/);
    }
    const timings = timeline.match(/Animated\.timing\(/g)?.length ?? 0;
    const native = (timeline.match(/\.\.\.native/g) ?? []).length;
    expect(timings).toBeGreaterThan(5);
    expect(native).toBe(timings);
    expect(timeline).toContain("const native = { useNativeDriver: true } as const;");
  });

  it("is always skippable, and goes when the app goes to the background", () => {
    expect(moment).toContain('label={t("skip")}');
    expect(moment).toContain("const leave = () => run.leave(true);");
    expect(moment.match(/onPress=\{leave\}/g)).toHaveLength(2);
    expect(timeline).toContain('if (state !== "active") this.leave(true, false);');
  });

  it("needs no gesture under VoiceOver, says what happened, and keeps the pictures from it", () => {
    expect(timeline).toContain("this.after(reader ? 0 : timing.waitFor, () => this.autoPull());");
    expect(
      timeline.match(/if \(this\.props\.screenReader\) say\(this\.props\.opened\);/g),
    ).toHaveLength(2);
    expect(moment).toContain("accessibilityViewIsModal");
    expect(moment.match(/accessibilityElementsHidden/g)?.length).toBeGreaterThanOrEqual(2);
  });

  it("is still under Reduce Motion: no bottle, no cork, no tilt, no bubbles", () => {
    expect(moment).toContain('const still = kind === "still";');
    expect(moment).toContain("{still ? null : (");
    expect(moment).toContain("still={still}");
    // no sensor and no frames for the tilt
    const still = timeline.slice(
      timeline.indexOf("if (this.still) {"),
      timeline.indexOf("} else {"),
    );
    expect(still).toContain("this.leave(false)");
    expect(still).not.toContain("this.listen();");
    expect(timeline.match(/this\.listen\(\);/g)).toHaveLength(1);
    expect(timeline).toContain("if (this.still || this.frame !== null) return;");
  });

  it("falls back to the 2D bottle where 3D cannot start or a frame fails, never an error", () => {
    expect(moment).toContain('const OpenBottle3D = lazy(() => import("./open-bottle-3d"));');
    expect(moment).toContain("<Failsafe fallback={flat} onFailed={() => setThreeD(false)}>");
    expect(moment).toContain("<Suspense fallback={flat}>");
    expect(view).toContain("onError: () => this.fail(),");
    expect(view).toMatch(/catch \{\n\s+this\.fail\(\);/);
  });

  it("keeps nothing afterwards: the GPU's things, the tilt listener, the label's files and every timer go", () => {
    expect(view).toContain("useEffect(() => () => scene.stop(), [scene]);");
    expect(view).toMatch(
      /stop\(\) \{\n\s+this\.gone = true;\n\s+this\.drive\.attach\(null\);\n\s+this\.loop\?\.stop\(\);\n\s+this\.free\(\);/,
    );
    expect(bottle).toContain("for (const g of geometries) g.dispose();");
    expect(bottle).toContain("texture?.texture.dispose();");
    expect(stage).toContain("renderer.dispose();");
    expect(moment).toMatch(/run\.start\(\);\n\s+return \(\) => run\.stop\(\);/);
    const stop = timeline.slice(
      timeline.indexOf("  stop(): void {"),
      timeline.indexOf("  leave(quickly"),
    );
    for (const part of [
      "this.clearTimers();",
      "this.app?.remove();",
      "this.sensor?.remove();",
      "cancelAnimationFrame(this.frame);",
      'label.controller.abort(new Error("moment: gone"));',
      "void this.spec.files.forget(label.files);",
    ])
      expect(stop).toContain(part);
  });

  it("draws no frame once the bottle has stepped back, and downloads nothing but the page's own label photo", () => {
    expect(timeline).toContain("this.drive.done = true;");
    expect(view).toContain("return !drive.done;");
    expect(`${moment}${timeline}${view}${bottle}${stage}`).not.toMatch(/https?:\/\//);
    expect(timeline).toContain("fetchLabel(source, controller.signal, (uri) => {");
    expect(page).toContain("label: labelSource(detail.image, base, accessToken),");
  });
});
