import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Read from the source: three.js and the GL view cannot run under Node. The rules themselves are tested in
// slide-model.test.ts, ready.test.ts and api/landings.test.ts.
const read = (...path: string[]) => readFileSync(join(__dirname, ...path), "utf8");
const three = read("three-scene.ts");
const view = read("rack-3d-view.tsx");
const page = read("..", "..", "cellar", "cellar-3d.tsx");
const spots = read("..", "spot-map.tsx");

describe("a bottle sliding into its spot, in 3D", () => {
  it("is its own instance moved and turned: nothing more is drawn for it", () => {
    expect(three).toContain("gm.compose(slidePosition, roll, slideScale.setScalar(pose.scale));");
    expect(three).not.toMatch(/new THREE\.Mesh\([^)]*slide/i);
    // a bottle no longer sliding is put home as itself
    expect(three).toContain(
      "for (const id of sliding.keys()) if (!next.has(id)) drawSlide(id, null);",
    );
  });

  it("only the bottles this phone just put there, on screen or when the place is next shown", () => {
    expect(view).toContain("if (!live.current.focused) return;");
    expect(view).toContain("const taken = landings.take(m.scene.bottles.map((b) => b.bottleId));");
    expect(view).toContain("if (focused) arrive();");
  });

  it("waits, unseen under the gold ghost, while the sheet is open, and clicks as it settles", () => {
    expect(view).toContain("if (m.slides.length > 0 && !m.held) {");
    expect(view).toContain('if (next.clicks > 0) feel("land");');
    expect(three).toContain(
      "const at = entry?.at ?? (ghostsOn && litSpot ? waitingAt(litSpot) : undefined);",
    );
  });

  it("ends the movement of a bottle taken out on its way in, before it goes on display (review of #433, 1)", () => {
    const end = view.indexOf("m.slides = withoutSlide(m.slides, hit.bottleId);");
    expect(end).toBeGreaterThan(0);
    expect(end).toBeLessThan(
      view.indexOf("m.showcase = takeOut(hit.bottleId, live.current.reduced);"),
    );
    expect(three).toContain("const out = hero?.bottleId === bottleId;");
  });

  it("asks again whether the tapped spot is still waited for, when the sheet closes and at every reading (2, 3)", () => {
    expect(view).toContain("recheckWanted(askingKey !== null);");
    expect(view).toContain("recheckWanted(live.current.asking !== null);");
  });

  it("under Reduce Motion nothing slides or breathes", () => {
    expect(view).toMatch(/if \(!reduced\) return;[\s\S]*?m\.slides = \[\];\s*m\.breath = 0;/);
  });

  it("the sheet does not click as well: the bottle does, as it settles", () => {
    expect(page).toContain("useFillSpot(scope, { quiet: true })");
  });
});

describe("a bottle sliding in, in the racks", () => {
  it("each after its turn's wait, turned a little, clicking as it settles", () => {
    expect(spots).toContain("<Settle delay={delay} key={arrived}>");
    expect(spots).toContain("duration: SLIDE_SECONDS * 1000,");
    expect(spots).toContain('outputRange: [SLIDE_TURN, "0deg"]');
  });
});

describe("the ready glow", () => {
  it("is one instanced mesh with one material, whatever the number of bottles, and hides nothing", () => {
    expect(three).toContain("new THREE.InstancedMesh(glowGeometry, glowMaterial, ids.length)");
    expect(three.match(/new THREE\.MeshBasicMaterial\(\{\s*color: GLOW,/g)).toHaveLength(1);
    expect(three).toMatch(/color: GLOW,[\s\S]*?depthWrite: false/);
  });

  it("breathes only for a while after opening or a touch, never under Reduce Motion: otherwise nothing is drawn", () => {
    expect(view).toContain(
      "if (live.current.glow.size > 0 && !live.current.reduced && (m.touched || m.breath > 0)) {",
    );
    expect(view).toContain("if (!change) m.breath = Math.max(m.breath, BREATH_AFTER_TOUCH);");
  });

  it("greets in the app's own words, once, with a tap to the wine's page", () => {
    expect(page).toContain('t("cellarFilters.drinkOptions.ready")');
    expect(page).toContain("onPress={() => openGreeted(greeting.vintageId)}");
    expect(page).toContain('pathname: "/wine/[vintageId]"');
    expect(page).toContain("glow={glow}");
  });
});
