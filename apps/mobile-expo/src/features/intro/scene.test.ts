import { drinkQuality } from "@cellr/domain";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { catalog } from "../../i18n/catalog";
import {
  best,
  BEST,
  BOTTLE,
  bottle,
  curve,
  dot,
  FLAT,
  FRAME,
  LAST,
  mark,
  onCurve,
  pageAt,
  PAGES,
  PICKED,
  RACK,
  READ,
  SCENE,
  sceneScale,
  settleOf,
  SPOT,
  spotAt,
  TRACKS,
  type Track,
} from "./scene";

/** The value of a track at a place along the swipe, as the native side works it out. */
function at({ stops, values }: Track, place: number): number {
  if (place <= stops[0]!) return values[0]!;
  for (let i = 1; i < stops.length; i++)
    if (place <= stops[i]!) {
      const part = (place - stops[i - 1]!) / (stops[i]! - stops[i - 1]!);
      return values[i - 1]! + part * (values[i]! - values[i - 1]!);
    }
  return values[values.length - 1]!;
}

describe("the tracks", () => {
  it.each(Object.entries(TRACKS))("%s rises along the swipe, within the pages", (_, track) => {
    expect(track.values).toHaveLength(track.stops.length);
    expect(track.stops.length).toBeGreaterThan(1);
    for (let i = 1; i < track.stops.length; i++)
      expect(track.stops[i]!).toBeGreaterThan(track.stops[i - 1]!);
    expect(track.stops[0]!).toBeGreaterThanOrEqual(0);
    expect(track.stops[track.stops.length - 1]!).toBeLessThanOrEqual(LAST);
  });
});

describe("each page at rest", () => {
  const seen = (place: number) =>
    ["rack", "frame", "read", "chart", "mark", "best"].filter(
      (part) => at(TRACKS[`${part}.opacity`]!, place) > 0,
    );

  it("shows its own part of the drawing and nothing of the others", () => {
    expect(seen(0)).toEqual(["rack"]);
    expect(seen(1)).toEqual(["frame", "read"]);
    expect(seen(2)).toEqual(["chart", "mark", "best"]);
    // what was read is written out, and the light has passed
    expect(at(TRACKS["read.line3"]!, 1)).toBe(1);
    expect(at(TRACKS["frame.lightOpacity"]!, 1)).toBe(0);
  });

  it("has the bottle straight, and inside the scene once it is out of the rack", () => {
    for (const page of [0, 1, 2]) expect(at(bottle.degrees, page)).toBe(0);
    for (const page of [1, 2]) {
      const half = (at(bottle.scale, page) * BOTTLE) / 2;
      const middle = SCENE / 2 + at(bottle.y, page);
      expect(middle - half).toBeGreaterThanOrEqual(0);
      expect(middle + half).toBeLessThanOrEqual(SCENE);
    }
  });
});

describe("the bottle", () => {
  it("starts in its own spot, as large as the flat bottle it takes the place of", () => {
    expect(RACK[PICKED.row]![PICKED.col]).toBe("red");
    const spot = spotAt(PICKED.row, PICKED.col);
    expect(SCENE / 2 + at(bottle.x, 0)).toBeCloseTo(spot.x + SPOT / 2);
    expect(SCENE / 2 + at(bottle.y, 0)).toBeCloseTo(spot.y + SPOT / 2);
    expect(at(bottle.scale, 0) * BOTTLE).toBeCloseTo(FLAT);
  });

  it("ends under the mark, which stands where the domain says a wine is at its best", () => {
    expect(SCENE / 2 + at(bottle.x, LAST)).toBeCloseTo(best.x);
    expect(at(mark.x, LAST)).toBeCloseTo(onCurve(BEST).x);
    expect(at(mark.y, LAST)).toBeCloseTo(onCurve(BEST).y);
    expect(drinkQuality(BEST, 0, 10)).toBe(1);
    // it climbs all the way: never down again under the finger
    for (let i = 1; i < mark.y.values.length; i++)
      expect(mark.y.values[i]!).toBeLessThan(mark.y.values[i - 1]!);
  });
});

describe("the drawing", () => {
  it("keeps the rack, the read card and the curve inside the scene", () => {
    RACK.forEach((shelf, row) =>
      shelf.forEach((_, col) => {
        const { x, y } = spotAt(row, col);
        expect(Math.min(x, y)).toBeGreaterThanOrEqual(0);
        expect(Math.max(x, y) + SPOT).toBeLessThanOrEqual(SCENE);
      }),
    );
    expect(READ.x + READ.width).toBeLessThanOrEqual(SCENE);
    // the card lies beside the frame, not over it
    expect(READ.x).toBeGreaterThan((SCENE + FRAME) / 2);
    expect(curve().line).toMatch(/^M14\.0 /);
    expect(curve().line).not.toContain("NaN");
  });

  it("has every bottle settled when the arrival is over", () => {
    RACK.forEach((shelf, row) =>
      shelf.forEach((_, col) => {
        const { opacity, y } = settleOf(row, col);
        expect(at(opacity, 1)).toBe(1);
        expect(at(y, 1)).toBeCloseTo(0);
        expect(Math.max(...y.stops)).toBeLessThanOrEqual(1.0001);
      }),
    );
  });

  it("fits what the words leave free, and gives way when that is too little", () => {
    // an iPhone 16: about 393 × 580 between the buttons, the words 120
    expect(sceneScale({ width: 393, height: 580 }, 120)).toBeCloseTo(393 / SCENE);
    expect(sceneScale({ width: 375, height: 430 }, 130)).toBeCloseTo(300 / SCENE);
    expect(sceneScale({ width: 375, height: 430 }, 400)).toBe(0);
    expect(sceneScale({ width: 375, height: 430 }, 900)).toBe(0);
  });
});

describe("the pages", () => {
  it("turn halfway, and stop at both ends", () => {
    expect(pageAt(0, 390)).toBe(0);
    expect(pageAt(194, 390)).toBe(0);
    expect(pageAt(196, 390)).toBe(1);
    expect(pageAt(780, 390)).toBe(2);
    expect(pageAt(-60, 390)).toBe(0);
    expect(pageAt(900, 390)).toBe(2);
    expect(pageAt(100, 0)).toBe(0);
  });

  it("take the gold dot along", () => {
    expect(at(dot.x, 1)).toBeCloseTo(18);
    for (const page of [0, 1, 2]) expect(at(dot.stretch, page)).toBe(1);
  });

  it.each(["en", "nl"] as const)("have their words, and claim nothing that is off (%s)", (l) => {
    const intro = catalog[l].mobile.intro;
    for (const page of PAGES) {
      expect(intro[page].title.length).toBeGreaterThan(0);
      expect(intro[page].body.length).toBeGreaterThan(0);
    }
    const said = JSON.stringify(intro).toLowerCase();
    expect(said).not.toMatch(/friend|vriend|sommelier|€|price|prijs|value|waarde|free|gratis/);
    // nothing that urges anyone to drink
    expect(said).not.toMatch(/drink|enjoy|geniet|proost|cheers/);
  });
});

/** Read from the source, as ui/motion-wiring.test.ts does: what cannot run under Node but must stay so. */
describe("the wiring", () => {
  const read = (...path: string[]) =>
    readFileSync(join(__dirname, "..", "..", ...path), "utf8").replace(/\r\n/g, "\n");
  const screen = read("features", "intro", "intro-screen.tsx");
  const view = read("features", "intro", "scene-view.tsx");
  const layout = read("app", "_layout.tsx");

  it("follows the finger on the native side, and stands still per page under Reduce Motion", () => {
    expect(screen).toContain("useNativeDriver: true");
    expect(screen + view).not.toContain("useNativeDriver: false");
    expect(screen).toContain("const at = reduced ? still : swiped;");
    expect(screen).toContain("animated: !reduced");
    expect(view).toMatch(/if \(still\) \{\s*arrival\.setValue\(1\);\s*return;/);
    // the native side takes no easing inside an interpolation: it throws
    expect(view.match(/easing:/g)).toHaveLength(1);
  });

  it("always offers Skip, and lets VoiceOver at the shown page only", () => {
    expect(screen).toMatch(/label=\{t\("skip"\)\}\s*onPress=\{onDone\}/);
    expect(screen).toContain("accessibilityElementsHidden={i !== page}");
    expect(screen).toContain('accessibilityRole="adjustable"');
    expect(view).toContain("accessibilityElementsHidden");
  });

  it("stands before sign-in in the root layout, never beside it", () => {
    expect(layout).toContain("<Stack.Protected guard={intro}>");
    expect(layout).toContain("<Stack.Protected guard={!signedIn && !intro}>");
    expect(layout).toContain("useIntro(runtime ? status : null)");
  });
});
