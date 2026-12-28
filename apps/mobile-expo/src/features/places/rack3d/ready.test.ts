import type { DrinkPhase, PlacedBottle, RackUnit } from "@cellr/domain";
import { describe, expect, it } from "vitest";
import {
  becameReady,
  BREATH_SECONDS,
  breathLevel,
  GLOW_SHARE,
  glowingBottles,
  greetingOf,
  notYetReady,
} from "./ready";
import { createRipening, createVisit, MOST_KEPT } from "./ripening";

const bottle = (bottleId: string, vintageId: string): PlacedBottle => ({
  bottleId,
  vintageId,
  producer: "Domaine Fictif",
  wineName: `Cuvée ${vintageId}`,
  type: "red",
  year: 2018,
  region: null,
  countryCode: null,
  row: 1,
  col: Number(bottleId.replace(/\D/g, "")) || 1,
  image: null,
});

const unit = (bottles: PlacedBottle[]) =>
  ({ id: "rack", label: "Rack", rows: 4, cols: 10, bottles }) as unknown as RackUnit;

const phases = (map: Record<string, DrinkPhase>) => (vintageId: string) => map[vintageId];

describe("the ready glow", () => {
  it("glows every bottle at its best while they are a few of the place", () => {
    const place = unit([bottle("b1", "best"), bottle("b2", "young"), bottle("b3", "young")]);
    const phaseOf = phases({ best: "peak", young: "young" });
    expect([...glowingBottles(place, phaseOf, new Set())]).toEqual(["b1"]);
  });

  it("only at its best: opening up, drink soon and past do not glow", () => {
    const place = unit([
      bottle("b1", "opening"),
      bottle("b2", "soon"),
      bottle("b3", "past"),
      bottle("b4", "none"),
    ]);
    const phaseOf = phases({ opening: "developing", soon: "ready", past: "past", none: "unknown" });
    expect(glowingBottles(place, phaseOf, new Set()).size).toBe(0);
  });

  it(`stays calm where most are at their best: above ${Math.round(GLOW_SHARE * 100)}%, only the newly ready glow`, () => {
    const place = unit([
      bottle("b1", "a"),
      bottle("b2", "b"),
      bottle("b3", "c"),
      bottle("b4", "y"),
    ]);
    const phaseOf = phases({ a: "peak", b: "peak", c: "peak", y: "young" });
    expect(glowingBottles(place, phaseOf, new Set()).size).toBe(0);
    expect([...glowingBottles(place, phaseOf, new Set(["b"]))]).toEqual(["b2"]);
  });

  it("greets a wine that became ready since the last visit, once, and not a wine bought ready", () => {
    const place = [unit([bottle("b1", "now"), bottle("b2", "bought"), bottle("b3", "later")])];
    const then = phases({ now: "developing", later: "young" });
    const today = phases({ now: "peak", bought: "peak", later: "young" });
    // the first visit ever: nothing is news
    expect(becameReady(place, then, null)).toEqual([]);
    const before = new Set(notYetReady(place, then));
    expect([...before].sort()).toEqual(["later", "now"]);
    expect(becameReady(place, today, before)).toEqual(["now"]);
    expect(greetingOf(place, ["now"])).toEqual({
      vintageId: "now",
      wine: "Domaine Fictif · Cuvée now 2018",
      more: 0,
    });
    expect(greetingOf(place, ["now", "later"])?.more).toBe(1);
    expect(greetingOf(place, [])).toBeNull();
  });
});

function memoryFile(fail = false) {
  let text: string | null = null;
  return {
    read: () => text,
    write: (next: string) => {
      if (fail) throw new Error("disk full");
      text = next;
    },
    remove: () => {
      text = null;
    },
    get text() {
      return text;
    },
  };
}

describe("what is kept for it", () => {
  it("only the ids of the wines not ready yet, per person and household", () => {
    const file = memoryFile();
    const ripening = createRipening(file);
    expect(ripening.visit("a:h", ["v1", "v2"])).toBeNull();
    expect(ripening.visit("b:h", ["v9"])).toBeNull();
    expect([...(ripening.visit("a:h", ["v2"]) ?? [])]).toEqual(["v1", "v2"]);
    expect(JSON.parse(file.text ?? "{}")).toEqual({ "a:h": ["v2"], "b:h": ["v9"] });
    // read again after a restart
    expect([...(createRipening(file).visit("b:h", []) ?? [])]).toEqual(["v9"]);
  });

  it("is deleted by a wipe, and a file that cannot be written greets nothing, never an error", () => {
    const file = memoryFile();
    const ripening = createRipening(file);
    ripening.visit("a:h", ["v1"]);
    ripening.clear();
    expect(file.text).toBeNull();
    expect(ripening.visit("a:h", ["v1"])).toBeNull();
    const broken = createRipening(memoryFile(true));
    expect(() => broken.visit("a:h", ["v1"])).not.toThrow();
    expect(createRipening({ ...memoryFile(), read: () => "not json" }).visit("a:h", [])).toBeNull();
  });

  it("keeps at most MOST_KEPT wines", () => {
    const file = memoryFile();
    createRipening(file).visit(
      "a:h",
      Array.from({ length: MOST_KEPT + 5 }, (_, i) => `v${i}`),
    );
    expect((JSON.parse(file.text ?? "{}") as Record<string, string[]>)["a:h"]).toHaveLength(
      MOST_KEPT,
    );
  });

  it("a page's visit is begun once, however often it is asked", () => {
    const visit = createVisit();
    let told = 0;
    visit.subscribe(() => (told += 1));
    expect(visit.current()).toBeNull();
    visit.begin(() => ["v1"]);
    visit.begin(() => ["v2"]);
    expect(visit.current()).toEqual(["v1"]);
    expect(told).toBe(1);
  });
});

describe("the glow's breath", () => {
  it("starts and ends at its steady light, and never goes dark", () => {
    expect(breathLevel(0, BREATH_SECONDS, false)).toBe(1);
    expect(breathLevel(1.3, 0, false)).toBe(1);
    for (let t = 0; t < 10; t += 0.1) {
      const level = breathLevel(t, 1, true);
      expect(level).toBeGreaterThan(0.5);
      expect(level).toBeLessThanOrEqual(1);
    }
  });
});
