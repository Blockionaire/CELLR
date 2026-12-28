import { rack3d } from "@cellr/domain";
import { describe, expect, it } from "vitest";
import {
  ALL_WITHIN,
  arriving,
  clicks,
  MOST_SLIDING,
  SLIDE_SECONDS,
  slideOrder,
  slidePose,
  slideProgress,
  slideStarts,
  startSlides,
  stepSlides,
  stillWanted,
  withoutSlide,
  type Slide,
} from "./slide-model";

const bottle = (bottleId: string, row: number, col: number) => ({ bottleId, row, col });

/** Every slide run to its end in frames of `dt`: when each one settled, and the clicks felt. */
function run(slides: Slide[], dt = 1 / 60) {
  let now = 0;
  let left = slides;
  let felt = 0;
  while (left.length > 0 && now < 10) {
    const next = stepSlides(left, dt);
    now += dt;
    felt += next.clicks;
    left = next.slides;
  }
  return { done: now, felt };
}

describe("a bottle sliding into its spot", () => {
  it("glides in from in front of its spot, turned a little, and is itself once settled", () => {
    const start = slidePose(0);
    expect(start.out).toBeGreaterThan(0.8);
    expect(start.roll).toBeGreaterThan(0.3);
    expect(start.scale).toBeLessThan(1);
    expect(start.colour).toBe(0);
    expect(slidePose(1)).toEqual({ out: 0, roll: 0, scale: 1, colour: 1 });
    // it settles: the way in only shortens, apart from the small push home at the end
    const outs = Array.from({ length: 101 }, (_, i) => slidePose(i / 100).out);
    expect(Math.min(...outs)).toBeLessThan(0);
  });

  it("is pushed home no further than the room a spot has behind its bottle", () => {
    const behind = (rack3d.RACK_DEPTH - rack3d.BOTTLE_LENGTH) / 2;
    for (let i = 0; i <= 200; i += 1)
      expect(slidePose(i / 200).out * rack3d.BOTTLE_LENGTH).toBeGreaterThan(-behind);
  });

  it("several go one after another, all settled within ALL_WITHIN, however many", () => {
    for (const count of [1, 2, 3, 6, 12, MOST_SLIDING]) {
      const starts = slideStarts(count);
      expect(starts).toHaveLength(count);
      expect(starts[0]).toBe(0);
      expect(starts.every((s, i) => i === 0 || s > starts[i - 1]!)).toBe(true);
      expect(starts.at(-1)! + SLIDE_SECONDS).toBeLessThanOrEqual(ALL_WITHIN + 1e-9);
      const { done } = run(startSlides(starts.map((_, i) => ({ bottleId: `b${i}`, gold: false }))));
      expect(done).toBeLessThanOrEqual(ALL_WITHIN + 0.05);
    }
  });

  it("a whole import does not move", () => {
    expect(slideStarts(MOST_SLIDING + 1)).toEqual([]);
  });

  it("clicks as each settles, or only the last when they come too quickly to tell apart", () => {
    const few = startSlides([1, 2, 3].map((i) => ({ bottleId: `b${i}`, gold: false })));
    expect(run(few).felt).toBe(3);
    const many = startSlides(
      Array.from({ length: 20 }, (_, i) => ({ bottleId: `b${i}`, gold: false })),
    );
    expect(run(many).felt).toBe(1);
    expect(clicks(19, 20)).toBe(true);
    expect(clicks(0, 20)).toBe(false);
  });

  it("waits unseen for its turn, then comes on", () => {
    const [first, second] = startSlides([
      { bottleId: "a", gold: false },
      { bottleId: "b", gold: false },
    ]);
    expect(slideProgress(first!)).toBe(0);
    expect(slideProgress(second!)).toBeLessThan(0);
  });

  it("goes shelf by shelf from the top, left to right", () => {
    expect(
      slideOrder([bottle("c", 2, 1), bottle("b", 1, 3), bottle("a", 1, 1)]).map((b) => b.bottleId),
    ).toEqual(["a", "b", "c"]);
  });
});

describe("in the 3D view", () => {
  const bottles = [bottle("mine", 1, 2), bottle("old", 1, 1), bottle("also", 2, 1)];

  it("slides only the bottles this phone just put there; the one in the tapped ghost's spot starts in its gold", () => {
    const came = arriving(bottles, new Set(["mine", "also"]), {
      wanted: "1:2",
      onDisplay: null,
      reduced: false,
    });
    expect(came.slides.map((s) => [s.bottleId, s.gold])).toEqual([
      ["mine", true],
      ["also", false],
    ]);
    expect(came.wantedMet).toBe(true);
    expect(came.clickNow).toBe(false);
  });

  it("under Reduce Motion they are simply there, with one click", () => {
    const came = arriving(bottles, new Set(["mine"]), {
      wanted: null,
      onDisplay: null,
      reduced: true,
    });
    expect(came).toEqual({ slides: [], wantedMet: false, clickNow: true });
  });

  it("a bottle taken out on its way in stands on display from there: its slide ends (review of #433, 1)", () => {
    const slides = startSlides([
      { bottleId: "mine", gold: true },
      { bottleId: "also", gold: false },
    ]);
    expect(withoutSlide(slides, "mine").map((s) => s.bottleId)).toEqual(["also"]);
    // and a bottle already on display is not slid in at all
    expect(
      arriving(bottles, new Set(["mine"]), { wanted: null, onDisplay: "mine", reduced: false })
        .slides,
    ).toEqual([]);
  });

  it("forgets the tapped spot when its sheet closes without this phone putting a bottle there (2)", () => {
    const keep = { bottles: [], slides: [], cameTo: () => false };
    expect(stillWanted("1:2", { ...keep, sheetOpen: true })).toBe("1:2");
    expect(stillWanted("1:2", { ...keep, sheetOpen: false })).toBeNull();
    // closed with this phone's bottle on its way: still waited for
    expect(stillWanted("1:2", { ...keep, sheetOpen: false, cameTo: (s) => s === "1:2" })).toBe(
      "1:2",
    );
    // so a bottle that comes there later some other way plays nothing in gold
    expect(
      arriving([bottle("later", 1, 2)], new Set(["later"]), {
        wanted: null,
        onDisplay: null,
        reduced: false,
      }).slides[0]?.gold,
    ).toBe(false);
  });

  it("a spot taken by somebody else while its sheet is open: that bottle is drawn as it is, not in gold (3)", () => {
    const theirs = [bottle("theirs", 1, 2)];
    expect(
      stillWanted("1:2", { bottles: theirs, slides: [], sheetOpen: true, cameTo: () => false }),
    ).toBeNull();
    // and nothing of this phone's moves for it: it was never noted as this phone's
    expect(
      arriving(theirs, new Set(), { wanted: "1:2", onDisplay: null, reduced: false }).slides,
    ).toEqual([]);
  });
});
