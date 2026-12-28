import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * How the 3D cellar is wired, read from the source as drag-wiring.test.ts does: its gestures cannot run in a unit
 * test, but what they need around them must stay.
 */
const read = (path: string) => readFileSync(join(__dirname, path), "utf8").replace(/\r\n/g, "\n");
const page = read("cellar-3d.tsx");
const view = read("../places/rack3d/rack-3d-view.tsx");

describe("the 3D cellar's page", () => {
  it("is a root for the gesture handler around everything the 3D view's gestures are in", () => {
    // without one, a GestureDetector throws in Expo Go and the screen falls back to the list
    expect(view).toContain("<GestureDetector gesture={gesture}>");
    const root = page.indexOf("<GestureHandlerRootView");
    const end = page.indexOf("</GestureHandlerRootView>");
    expect(root).toBeGreaterThan(-1);
    const inside = page.slice(root, end);
    expect(inside).toContain("<Animated.ScrollView");
    // the 3D view is in the page's body, which the root holds
    expect(inside).toContain("{body}");
    expect(page.indexOf("<Rack3D")).toBeGreaterThan(-1);
  });

  it("reads the places again when the page is pulled down", () => {
    expect(page).toContain("void racks.refetch()");
    expect(page).toContain("refreshControl={refresh}");
  });

  it("lets the page scroll again only when every gesture on the view is over", () => {
    for (const gesture of ["turn", "pinch", "move"]) {
      expect(view).toContain(`onBegin: () => say(touches.begin("${gesture}")),`);
      expect(view).toContain(`onFinalize: () => say(touches.end("${gesture}")),`);
    }
    expect(view).not.toContain("onTouching(true)");
  });

  it("falls back when a frame throws, and leaves a surface that is only ready after the view went", () => {
    expect(view).toContain("onError: fail,");
    // freeing the GPU cannot keep the screen from falling back (draw-loop.ts, giveUp)
    expect(view).toMatch(/const fail = \(\) => \{[\s\S]*?giveUp\(\{/);
    expect(view).toMatch(
      /const onContextCreate = \(gl: ExpoWebGLRenderingContext\) => \{\s+if \(gone\.current\) return;/,
    );
  });
});

describe("the real label on the 3D view (label-cache.ts)", () => {
  const screen = read("cellar-screen.tsx");

  it("asks again whenever the bottle on display, the place or the token changes", () => {
    expect(view).toContain("}, [pickedId, unit, pictures.base, pictures.token]);");
    // and frees the textures of labels the place no longer wears, there and when the surface is made
    expect(view).toContain("renderer.current?.setLabels(wornLabels(unit.bottles));");
    expect(view).toContain("renderer.current.setLabels(wornLabels(live.current.unit.bottles));");
  });

  it("puts nothing on the GPU in the background, and stops every request when the view goes", () => {
    expect(view).toContain("labels.current?.setActive(on);");
    expect(view).toContain("loader.dispose();");
  });

  it("registers every file it makes with the photo-file registry, so a wipe deletes it", () => {
    expect(screen).toContain("files: runtime.files");
  });
});

describe("an empty place in 3D", () => {
  it("says it at the foot of the picture, as the website's 3D view, and never the gesture hint as well", () => {
    expect(view).toContain("const empty = unit.bottles.length === 0;");
    expect(view).toContain('{t("smart3d.empty")}');
    // the gesture hint ("tap a bottle") is there once, and only for a place with bottles in it
    expect(view.match(/cellar3d\.hint/g)).toHaveLength(1);
    expect(view).toMatch(
      /\{empty \? null : \(\s*<Text tone="ink3" variant="caption">\s*\{t\("cellar3d\.hint"\)\}\s*<\/Text>\s*\)\}/,
    );
    // what the see-through bottles are is said exactly where they are drawn, in an empty place too
    expect(view).toContain("const ghosts = onFill !== undefined;");
    expect(view).toContain("renderer.current?.setGhosts(ghosts);");
    expect(view).toMatch(
      /\{ghosts && scene\.ghosts\.length > 0 \? \(\s*<Text tone="ink3" variant="caption">\s*\{t\("mobile\.places\.rack3d\.ghostHint"\)\}/,
    );
    // the sentence and its button lie over the picture without taking its gestures away
    expect(view).toContain('<View pointerEvents="box-none" style={styles.empty}>');
    // the sentence itself neither: only the button takes a tap
    expect(view).toContain('<View pointerEvents="none" style={styles.emptyPill}>');
    expect(view).toContain("maxFontSizeMultiplier={EMPTY_MAX_SCALE}");
  });

  it("puts a bottle on display back when a new reading of the place no longer has it, so an Undo leaves no card", () => {
    expect(view).toContain("if (sceneSeen !== scene) {");
    expect(view).toContain(
      "if (pickedId && !scene.bottles.some((b) => b.bottleId === pickedId)) setPickedId(null);",
    );
  });

  it("offers Place a bottle there, and only there, when the place has a free spot", () => {
    expect(view).toMatch(/label=\{t\("placement\.placeHere"\)\}\s+onPress=\{onPlace\}/);
    expect(page).toContain("onPlace={unit.free > 0 ? placeHere : undefined}");
    // the button under the view is for a place with bottles in it: never twice
    expect(page).toContain("{unit.free > 0 && unit.bottles.length > 0 ? (");
    expect(page).toContain('router.push({ pathname: "/places/[id]", params: { id: unit.id } })');
  });
});
