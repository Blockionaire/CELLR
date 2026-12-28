import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { TILT_MAX } from "./tilt";
import { mayTurn, standsInSight, TURN_AFTER, TURN_BY, TURN_MS } from "./turn-hint";

const read = (...path: string[]) => readFileSync(join(__dirname, "..", "..", ...path), "utf8");
const stage = read("features", "cellar", "tilt-stage.tsx");
const wine = read("features", "cellar", "wine-screen.tsx");

describe("the bottle that turns once by itself", () => {
  it("waits for the picture to land and the page to be in front, and leaves Reduce Motion and VoiceOver alone", () => {
    const page = { inView: true, landed: true, reduced: false, screenReader: false };
    expect(mayTurn(page)).toBe(true);
    expect(mayTurn({ ...page, landed: false })).toBe(false);
    expect(mayTurn({ ...page, inView: false })).toBe(false);
    expect(mayTurn({ ...page, reduced: true })).toBe(false);
    expect(mayTurn({ ...page, screenReader: true })).toBe(false);
    expect(wine).toContain("const landed = useLanded(vintageId);");
    expect(wine).toContain("<TiltStage shows={turns} take={context.runtime.turnHint.take}>");
    expect(read("ui", "flight.tsx")).toContain("() => flights.get()?.key !== key");
  });

  it("turns only a bottle that is seen whole, with no sheet over it", () => {
    expect(standsInSight(60, 280, 852)).toBe(true);
    expect(standsInSight(-20, 280, 852)).toBe(false); // scrolled away under the top
    expect(standsInSight(700, 280, 852)).toBe(false);
    expect(standsInSight(0, 0, 852)).toBe(false); // not laid out yet
    expect(stage).toContain("if (aSheetIsOpen()) return;");
  });

  it("turns slightly and is soon done", () => {
    expect(TURN_BY).toBeLessThan(TILT_MAX);
    expect(TURN_BY).toBeGreaterThan(8);
    expect(TURN_AFTER + TURN_MS).toBeLessThan(2000);
  });

  it("gives way to a finger, and a finger that came first uses it up", () => {
    expect(stage).toMatch(
      /onActivate: \(event\) => \{\s+touched\.current = true;\s+void take\(\);/,
    );
    expect(stage).toContain("if (!ours || !here || touched.current) return;");
    expect(stage).toContain("if (!finished) return;");
  });
});
