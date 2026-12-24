import { readFileSync } from "node:fs";
import { join } from "node:path";
import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";
import { fakeWipeParts } from "../../test/fakes";
import { wipeCleaners } from "../../wipe";
import {
  BOTTLE_FROM,
  drawnPicks,
  Entrances,
  entrances,
  LEAN,
  SET_DOWN,
  shelfStops,
  WORDS_FROM,
  wordsHeight,
} from "./tonight-motion";

const read = (...path: string[]) =>
  readFileSync(join(__dirname, "..", "..", "..", ...path), "utf8").replace(/\r\n/g, "\n");
const css = read("..", "web", "src", "app", "globals.css");
const css2 = read("..", "web", "src", "app", "design-system-2.css");

describe("how a bottle comes onto the Tonight card", () => {
  const moving = { turned: false, reduced: false };

  it("fades in once, and never again on coming back", () => {
    const entrances = new Entrances();
    expect(entrances.seen("a")).toBe(false);
    expect(entrances.arrive("a", moving)).toBe("fade");
    expect(entrances.seen("a")).toBe(true);
    expect(entrances.arrive("a", moving)).toBe("still");
    // another day's bottle is new again
    expect(entrances.arrive("b", moving)).toBe("fade");
  });

  it("is set down at every Something else, also one that comes round again", () => {
    const entrances = new Entrances();
    entrances.arrive("a", moving);
    const turned = { turned: true, reduced: false };
    expect(entrances.arrive("b", turned)).toBe("setDown");
    expect(entrances.arrive("a", turned)).toBe("setDown");
    // brought by Something else, it has been shown: coming back to Home it stands there
    expect(entrances.arrive("b", moving)).toBe("still");
  });

  it("is simply there under Reduce Motion", () => {
    const entrances = new Entrances();
    expect(entrances.arrive("a", { turned: false, reduced: true })).toBe("still");
    expect(entrances.arrive("b", { turned: true, reduced: true })).toBe("still");
  });
});

describe("the one memory of the bottles shown", () => {
  it("is wiped at sign-out: the next person's bottles are new", async () => {
    const queryClient = new QueryClient();
    entrances.arrive("a", { turned: false, reduced: false });
    // the instance the card uses, as runtime.ts hands it to the wipe
    const cleaners = wipeCleaners({ ...fakeWipeParts(queryClient).parts, entrances });
    for (const clean of cleaners) await clean();
    expect(entrances.seen("a")).toBe(false);
    expect(read("src", "runtime.ts")).toMatch(/wipeCleaners\(\{[^}]*\bentrances,/);
    expect(read("src", "features", "home", "tonight.tsx")).not.toContain("new Entrances");
  });
});

describe("the web's own movement", () => {
  it("starts the words and the bottle where the web's keyframes do", () => {
    expect(css2).toMatch(
      new RegExp(`@keyframes ds-panel-in \\{\\s*from \\{[^}]*translateY\\(${WORDS_FROM}px\\)`),
    );
    expect(css).toMatch(
      new RegExp(
        `@keyframes pick-bottle-in \\{\\s*from \\{[^}]*translateY\\(${BOTTLE_FROM.y}px\\) rotate\\(${BOTTLE_FROM.degrees}deg\\)`,
      ),
    );
  });

  it("sets the bottle down with a spring that goes a little past and no further", () => {
    const ratio = SET_DOWN.damping / (2 * Math.sqrt(SET_DOWN.stiffness * SET_DOWN.mass));
    expect(ratio).toBeGreaterThan(0.6);
    expect(ratio).toBeLessThan(1);
  });
});

describe("the lean", () => {
  it("is none at the top of the page, and slight and rising anywhere else", () => {
    expect(LEAN.degrees[LEAN.scrolled.indexOf(0)]).toBe(0);
    for (const degrees of LEAN.degrees) expect(Math.abs(degrees)).toBeLessThanOrEqual(3);
    // interpolate needs the scroll to rise
    expect([...LEAN.scrolled].sort((a, b) => a - b)).toEqual([...LEAN.scrolled]);
  });
});

describe("Something else", () => {
  it("has the next bottle drawn before it is asked for, and keeps those shown", () => {
    expect(drawnPicks(0, 3)).toEqual([0, 1]);
    expect(drawnPicks(1, 3)).toEqual([0, 1, 2]);
    expect(drawnPicks(7, 3)).toEqual([0, 1, 2]);
    expect(drawnPicks(0, 1)).toEqual([0]);
  });

  it("moves nothing under the finger: the words' place is as tall as the longest", () => {
    expect(wordsHeight({}, ["a", "b"], 168)).toBe(168);
    expect(wordsHeight({ a: 150, b: 210 }, ["a", "b"], 168)).toBe(210);
    // one that is no longer suggested does not count
    expect(wordsHeight({ a: 150, b: 210 }, ["a"], 168)).toBe(168);
  });
});

describe("a shelf", () => {
  it("stops with each bottle in line with the page", () => {
    expect(shelfStops(3, 112, 8)).toEqual([0, 120, 240]);
    expect(shelfStops(0, 112, 8)).toEqual([]);
  });
});

/** Read from the source, as ui/motion-wiring.test.ts does: what cannot run under Node but must stay so. */
describe("the wiring", () => {
  const tonight = read("src", "features", "home", "tonight.tsx");
  const home = read("src", "features", "home", "home-screen.tsx");
  const lift = read("src", "features", "home", "lift.tsx");

  it("runs on the native driver only", () => {
    for (const source of [tonight, home, lift])
      expect(source).not.toMatch(/useNativeDriver: false/);
    expect(home).toContain("Animated.attachNativeEvent(");
    expect(home).not.toContain("onScroll=");
  });

  it("follows the scroll and lifts a bottle only when motion is not reduced", () => {
    expect(home).toMatch(/if \(reduced\) \{\s*scrolled\.setValue\(0\);\s*return;/);
    expect(tonight).toMatch(/const clear = \(\) => \{\s*if \(reduced\) return;/);
    expect(lift).toContain("if (!reduced)");
    expect(lift).toContain("reduced && pressed ? PRESSED_STILL : null");
  });

  it("keeps the bottle and the unseen suggestions from VoiceOver, and says the new wine", () => {
    expect(tonight.match(/accessibilityElementsHidden/g)).toHaveLength(2);
    expect(tonight).toContain('accessibilityLiveRegion={spacer ? "none" : "polite"}');
    expect(tonight).toContain("accessible={!spacer}");
  });

  it("snaps both shelves to their bottles, with the end as a stop", () => {
    expect(home.match(/snapToOffsets=\{shelfStops\(/g)).toHaveLength(2);
    expect(home).not.toContain("snapToEnd");
  });
});
