import { rack3d, type PlacedBottle, type RackUnit } from "@cellr/domain";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { limitsFor, project, startOrbit, tapAt, turn, type Orbit } from "./camera";
import { ghostOpacity, rackScene, spotKey } from "./scene-model";

const bottle = (id: string, row: number, col: number): PlacedBottle => ({
  bottleId: id,
  vintageId: `v-${id}`,
  producer: "Producer",
  wineName: "Wine",
  type: "red",
  year: 2015,
  region: null,
  countryCode: null,
  row,
  col,
  image: null,
});

const unit = (rows: number, cols: number, bottles: PlacedBottle[]): RackUnit => ({
  id: "rack-1",
  label: "Rack",
  kind: "rack",
  rows,
  cols,
  capacity: rows * cols,
  used: bottles.length,
  free: rows * cols - bottles.length,
  bottles,
});

const W = 300;
const H = 400;
/** Where a spot's neck shows on the screen: where a finger taps a bottle, or a ghost. */
const neckOf = (o: Orbit, at: readonly [number, number, number]) =>
  project(o, [at[0], at[1], rack3d.BOTTLE_LENGTH / 2], W, H)!;

describe("the empty spots as ghost bottles", () => {
  it("are every spot without a bottle, where a bottle would lie", () => {
    const scene = rackScene(unit(3, 4, [bottle("a", 1, 1), bottle("b", 2, 3)]));
    expect(scene.ghosts).toHaveLength(10);
    const keys = new Set(scene.ghosts.map((g) => spotKey(g.row, g.col)));
    expect(keys.has("1:1")).toBe(false);
    expect(keys.has("2:3")).toBe(false);
    for (const g of scene.ghosts) {
      const [x, y] = rack3d.slotPosition(g.row, g.col, 3, 4);
      expect(g.at).toEqual([x, y, 0]);
    }
    // a full place has none, an empty one a ghost in every spot
    expect(rackScene(unit(1, 2, [bottle("a", 1, 1), bottle("b", 1, 2)])).ghosts).toEqual([]);
    expect(rackScene(unit(20, 10, [])).ghosts).toHaveLength(200);
  });

  it("are quiet, and the fainter the more of them there are", () => {
    let was = Infinity;
    for (const n of [1, 12, 40, 100, 200, 900]) {
      const o = ghostOpacity(n);
      expect(o).toBeLessThanOrEqual(was);
      expect(o).toBeGreaterThanOrEqual(0.11);
      expect(o).toBeLessThanOrEqual(0.22);
      was = o;
    }
  });
});

describe("tapping a ghost", () => {
  const scene = rackScene(unit(3, 4, [bottle("a", 2, 2)]));
  const limits = limitsFor(scene, W / H);
  const start = startOrbit(limits.fit);

  it("fills its spot, only where a bottle can be added", () => {
    const g = scene.ghosts.find((x) => x.row === 1 && x.col === 3)!;
    const p = neckOf(start, g.at);
    expect(tapAt(scene, start, p.x, p.y, W, H, limits, true)).toEqual({ fill: g });
    // without a connection there are no ghosts to tap: the tap does nothing, as before
    expect(tapAt(scene, start, p.x, p.y, W, H, limits, false)).toBeNull();
  });

  it("never makes a real bottle harder to take out: wherever a tap took one, it still does", () => {
    const full = rackScene(
      unit(4, 5, [bottle("a", 1, 1), bottle("b", 2, 3), bottle("c", 3, 5), bottle("d", 4, 2)]),
    );
    const l = limitsFor(full, W / H);
    const orbits = [
      startOrbit(l.fit),
      turn(startOrbit(l.fit), 120, 0, W, H, l),
      turn(startOrbit(l.fit), -140, 90, W, H, l),
      turn(startOrbit(l.fit), 60, -80, W, H, l),
    ];
    let taken = 0;
    for (const o of orbits)
      for (let x = 0; x <= W; x += 6)
        for (let y = 0; y <= H; y += 6) {
          const without = tapAt(full, o, x, y, W, H, l, false);
          const withGhosts = tapAt(full, o, x, y, W, H, l, true);
          if (without) {
            expect(withGhosts).toEqual(without);
            taken += 1;
          } else if (withGhosts) expect("fill" in withGhosts).toBe(true);
        }
    expect(taken).toBeGreaterThan(100);
  });

  it("brings a big place closer first when its spots are too small to tap surely", () => {
    const big = rackScene(unit(30, 30, []));
    const l = limitsFor(big, W / H);
    const whole = startOrbit(l.fit);
    const g = big.ghosts.find((x) => x.row === 12 && x.col === 20)!;
    const first = tapAt(big, whole, neckOf(whole, g.at).x, neckOf(whole, g.at).y, W, H, l, true);
    expect(first && "closer" in first).toBe(true);
    if (!first || !("closer" in first)) return;
    const again = neckOf(first.closer, g.at);
    expect(tapAt(big, first.closer, again.x, again.y, W, H, l, true)).toEqual({ fill: g });
  });
});

// Read from the source: three.js and the GL view cannot run under Node.
describe("drawing the ghosts", () => {
  const three = readFileSync(join(__dirname, "three-scene.ts"), "utf8");
  const view = readFileSync(join(__dirname, "rack-3d-view.tsx"), "utf8");
  const page = readFileSync(join(__dirname, "..", "..", "cellar", "cellar-3d.tsx"), "utf8");

  it("is one instanced mesh with one material for all of them, and one small mesh for the lit one", () => {
    expect(three).toContain("new THREE.InstancedMesh(geometry, material, scene.ghosts.length)");
    expect(three.match(/opacity: ghostOpacity\(scene\.ghosts\.length\)/g)).toHaveLength(1);
    // the tone of each ghost is an instance colour, never a material of its own
    expect(three).toContain("mesh.setColorAt(i, colour.set(GHOST_REST));");
    expect(three).toContain("const lit = new THREE.Mesh(nothing, litMaterial);");
    expect(three).toContain("depthWrite: false");
  });

  it("draws them only where a bottle can be added, and opens the same sheet as the Racks view", () => {
    expect(view).toContain("const ghosts = onFill !== undefined;");
    expect(view).toContain("live.current.onFill !== undefined,\n      );");
    expect(view).toContain("live.current.onFill?.({ row, col });");
    expect(page).toContain("const { fill, sheet, asking } = useFillSpot(scope);");
    expect(page).toContain(
      "onFill={fill ? (spot) => fill(unit.id, { ...spot, bottle: null }) : undefined}",
    );
    expect(page).toContain("{sheet}");
  });

  it("fills a bottle in from its ghost once its sheet is closed, at once under Reduce Motion", () => {
    expect(view).toContain("if (m.arrival && !m.held) {");
    expect(view).toContain(
      "m.arrival = live.current.reduced ? null : { bottleId: came.bottleId, progress: 0 };",
    );
    expect(view).toContain("if (m.arrival) m.arrival = { ...m.arrival, progress: 1 };");
  });
});
