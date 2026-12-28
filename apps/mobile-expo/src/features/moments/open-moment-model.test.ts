import { describe, expect, it } from "vitest";
import {
  CORK_TRAVEL,
  corkShare,
  corkTravel,
  foamAt,
  momentKind,
  POP_AT,
  pops,
  pouredAt,
  SHORT_WITHIN_MS,
  ticksAt,
  TIMING,
  untouchedLength,
} from "./open-moment-model";

describe("which moment plays", () => {
  const now = 1_000_000_000;

  it("is the full one the first time, and after a while", () => {
    expect(momentKind({ reduced: false, lastAt: null, now })).toBe("full");
    expect(momentKind({ reduced: false, lastAt: now - SHORT_WITHIN_MS, now })).toBe("full");
  });

  it("is the short one for another bottle soon after", () => {
    expect(momentKind({ reduced: false, lastAt: now - 60_000, now })).toBe("short");
    expect(momentKind({ reduced: false, lastAt: now - SHORT_WITHIN_MS + 1, now })).toBe("short");
  });

  it("is the full one when the clock went back (the last one seems to lie ahead)", () => {
    expect(momentKind({ reduced: false, lastAt: now + 5_000, now })).toBe("full");
  });

  it("is the still one under Reduce Motion, always", () => {
    expect(momentKind({ reduced: true, lastAt: null, now })).toBe("still");
    expect(momentKind({ reduced: true, lastAt: now - 1_000, now })).toBe("still");
  });
});

describe("how long it takes", () => {
  it("is about three seconds, under four when nobody touches it", () => {
    expect(untouchedLength("full")).toBeLessThan(4_000);
    expect(untouchedLength("full")).toBeGreaterThan(2_500);
  });

  it("is short after the first, and the still one is shorter than the full one", () => {
    expect(untouchedLength("short")).toBeLessThan(1_700);
    expect(untouchedLength("still")).toBeLessThan(1_500);
    expect(untouchedLength("still")).toBeLessThan(untouchedLength("full"));
  });

  it("does not wait for a finger in the still one, and pours nothing there", () => {
    expect(TIMING.still.waitFor).toBe(0);
    expect(TIMING.still.pour).toBe(0);
  });
});

describe("the cork under the finger", () => {
  it("comes up as the finger pulls, never down, never past its way", () => {
    let before = 0;
    for (let drag = 0; drag <= 600; drag += 10) {
      const at = corkTravel(drag);
      expect(at).toBeGreaterThanOrEqual(before);
      expect(at).toBeLessThan(CORK_TRAVEL);
      before = at;
    }
    expect(corkTravel(-30)).toBe(0);
  });

  it("resists more and more: each stretch of pull brings it less far", () => {
    const first = corkTravel(30) - corkTravel(0);
    const later = corkTravel(120) - corkTravel(90);
    expect(later).toBeLessThan(first / 2);
  });

  it("pops once it has come most of its way, after a real pull, not a nudge", () => {
    expect(pops(20)).toBe(false);
    expect(pops(400)).toBe(true);
    // the pull it takes: more than the cork's own way, as a cork is
    const at = Array.from({ length: 600 }, (_, d) => d).find(pops)!;
    expect(at).toBeGreaterThan(CORK_TRAVEL * 2);
    expect(at).toBeLessThan(220);
    expect(corkShare(at)).toBeGreaterThanOrEqual(POP_AT);
  });

  it("ticks a few times on the way, and no more once it would pop", () => {
    expect(ticksAt(0)).toBe(0);
    const most = ticksAt(10_000);
    expect(most).toBeGreaterThanOrEqual(5);
    expect(most).toBeLessThanOrEqual(8);
    let before = 0;
    for (let drag = 0; drag <= 400; drag += 5) {
      expect(ticksAt(drag)).toBeGreaterThanOrEqual(before);
      before = ticksAt(drag);
    }
  });
});

describe("the glass", () => {
  it("fills fast at first, then softly to the top", () => {
    const pour = TIMING.full.pour;
    expect(pouredAt(0, pour)).toBe(0);
    expect(pouredAt(pour, pour)).toBe(1);
    expect(pouredAt(pour * 2, pour)).toBe(1);
    expect(pouredAt(pour / 2, pour)).toBeGreaterThan(0.7);
    let before = 0;
    for (let ms = 0; ms <= pour; ms += 20) {
      expect(pouredAt(ms, pour)).toBeGreaterThanOrEqual(before);
      before = pouredAt(ms, pour);
    }
  });

  it("is full at once where nothing is poured", () => {
    expect(pouredAt(0, 0)).toBe(1);
  });

  it("foams up as it is poured, stands, and settles to a thin ring", () => {
    const pour = TIMING.full.pour;
    expect(foamAt(0, pour)).toBe(0);
    expect(foamAt(pour * 0.6, pour)).toBe(1);
    expect(foamAt(pour * 1.2, pour)).toBe(1);
    expect(foamAt(pour * 3, pour)).toBe(0.25);
    expect(foamAt(0, 0)).toBe(0.25);
  });
});
