import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { dotOf } from "./tray";

/**
 * What the viewfinder's screen must keep, read from its source as ui/motion-wiring.test.ts does: a live camera cannot run
 * under Node, but when it runs, what it may use and what moves is decided here.
 */
const read = (...path: string[]) => readFileSync(join(__dirname, ...path), "utf8");
const finder = read("viewfinder.tsx");
const reading = read("reading.tsx");
const screen = read("scanner-screen.tsx");
const live = read("..", "..", "device", "live-camera.tsx");

describe("the live camera", () => {
  it("runs only in front of the person: on this screen, the app in the foreground, nothing over it", () => {
    expect(finder).toContain("const running = focused && active && !paused;");
    expect(finder).toContain("running={running}");
    expect(live).toContain("active={running}");
    expect(finder).toContain("return finder.close;");
    expect(finder).toContain("torch={state.light && running}");
    expect(screen).toContain("paused={away || about || looked !== null}");
  });

  it("gives its photo to the scan as the other two sources do: one way to the AI", () => {
    expect(screen).toContain("runtime.scan.start(userId, source)");
    expect(screen).toContain("runtime.batch.add(source)");
    expect(finder).not.toMatch(/scanLabel|\/api\//);
  });

  it("has a way out when refused, and iOS's own camera when it cannot start", () => {
    expect(finder).toContain("if (!live) return onSystemCamera();");
    expect(screen).toContain('onSystemCamera={() => void take("camera")}');
    expect(screen).toContain("Linking.openSettings()");
    expect(screen).toContain('router.replace("/add")');
  });
});

describe("the viewfinder's motion", () => {
  it("is on the native driver, and none under Reduce Motion, the flash included", () => {
    for (const source of [finder, reading]) expect(source).not.toMatch(/useNativeDriver: false/);
    expect(finder).toMatch(/if \(!reduced\) \{\s*flash\.setValue\(0\.9\);/);
    for (const part of ["Shown", "Frame", "Drop", "Pop"])
      expect(finder.split(`function ${part}(`)[1]?.split("\nfunction ")[0], part).toContain(
        "const reduced = useReducedMotion();",
      );
    expect(reading).toContain("{reduced ? (");
  });

  it("answers the press in the hand before the photo is there", () => {
    expect(finder.indexOf("Haptics.impactAsync")).toBeLessThan(finder.indexOf("onShoot({"));
  });
});

describe("a photo's mark in the tray", () => {
  it.each([
    ["waiting", "reading"],
    ["found", "ready"],
    ["check", "attention"],
    ["paused", "attention"],
    ["failed", "failed"],
    ["lost", "failed"],
    ["saved", "added"],
    ["dropped", null],
  ] as const)("%s is %s", (state, dot) => {
    expect(dotOf(state)).toBe(dot);
  });
});
