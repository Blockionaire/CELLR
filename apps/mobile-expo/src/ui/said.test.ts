import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  ACTION_MS,
  BANNER_MS,
  BANNER_SHADOW,
  BannerRun,
  bannerAway,
  bannerOf,
  noted,
  noteOf,
  saved,
  spoken,
  type BannerHost,
} from "./said";

/** A banner host with a clock and fades that finish only when told, as Animated's do. */
function fakeHost() {
  const timers = new Map<number, { run: () => void; at: number }>();
  let now = 0;
  let next = 1;
  let fadeDone: ((finished: boolean) => void) | null = null;
  const log: string[] = [];
  const host: BannerHost = {
    fadeIn: () => log.push("in"),
    fadeOut: (done) => {
      log.push("out");
      fadeDone = done;
    },
    stop: () => {
      log.push("stop");
      // stopping a running fade ends it unfinished, as Animated does
      const done = fadeDone;
      fadeDone = null;
      done?.(false);
    },
    setTimer: (run, ms) => {
      const id = next++;
      timers.set(id, { run, at: now + ms });
      return id;
    },
    clearTimer: (id) => timers.delete(id as number),
    gone: () => log.push("gone"),
  };
  return {
    host,
    log,
    advance(ms: number) {
      now += ms;
      for (const [id, timer] of [...timers]) {
        if (timer.at <= now) {
          timers.delete(id);
          timer.run();
        }
      }
    },
    finishFade() {
      const done = fadeDone;
      fadeDone = null;
      done?.(true);
    },
    pending: () => timers.size,
  };
}

describe("where the saved banner waits", () => {
  it("is out of sight below the edge by its own measured height and its shadow, however many lines it has", () => {
    // one line, then three lines at the largest text size: always past the edge, shadow included
    expect(bannerAway(50, 44, 800)).toBe(50 + 44 + BANNER_SHADOW);
    expect(bannerAway(50, 180, 800)).toBe(50 + 180 + BANNER_SHADOW);
    expect(bannerAway(50, 180, 800)).toBeGreaterThan(50 + 180 + 24);
  });

  it("before it is measured, waits a whole screen down", () => {
    expect(bannerAway(50, null, 800)).toBeGreaterThan(800);
  });
});

describe("the saved banner's life", () => {
  it("comes in, waits, goes out and only then says it has gone", () => {
    const f = fakeHost();
    const run = new BannerRun(f.host);
    run.show(saved("Saved"), false);
    f.advance(BANNER_MS - 1);
    expect(f.log).not.toContain("out");
    f.advance(1);
    expect(f.log).toContain("out");
    expect(f.log).not.toContain("gone");
    f.finishFade();
    expect(f.log.at(-1)).toBe("gone");
  });

  it("is not wiped by the fade-out of the one before when a new outcome comes during it", () => {
    const f = fakeHost();
    const run = new BannerRun(f.host);
    run.show(saved("Saved"), false);
    f.advance(BANNER_MS); // the first is fading out
    run.show(saved("Added to favourites"), false);
    f.finishFade(); // nothing is left running of the first
    expect(f.log).not.toContain("gone");
    // the second has its own full wait
    f.advance(BANNER_MS - 1);
    expect(f.log.filter((x) => x === "out")).toHaveLength(1);
    f.advance(1);
    f.finishFade();
    expect(f.log.filter((x) => x === "gone")).toHaveLength(1);
  });

  it("starts afresh for the same words twice: each outcome is its own", () => {
    const f = fakeHost();
    const run = new BannerRun(f.host);
    const first = saved("Saved");
    run.show(first, false);
    f.advance(BANNER_MS - 500);
    const second = saved("Saved");
    expect(second).not.toBe(first);
    run.show(second, false);
    f.advance(600); // the first one's wait would have ended here
    expect(f.log).not.toContain("out");
    expect(f.pending()).toBe(1);
    f.advance(BANNER_MS);
    expect(f.log).toContain("out");
  });

  it("stays longer with something to do on it, and does that once however often it is tapped", () => {
    const f = fakeHost();
    const run = new BannerRun(f.host);
    let undone = 0;
    run.show(saved("Opened", { action: { label: "Undo", onPress: () => undone++ } }), false);
    f.advance(ACTION_MS - 1);
    expect(f.log).not.toContain("out");
    run.act();
    run.act();
    expect(undone).toBe(1);
    f.finishFade();
    expect(f.log.at(-1)).toBe("gone");
    run.act();
    expect(undone).toBe(1);
  });

  it("does nothing any more once it is on its way out by itself", () => {
    const f = fakeHost();
    const run = new BannerRun(f.host);
    let undone = 0;
    run.show(saved("Opened", { action: { label: "Undo", onPress: () => undone++ } }), false);
    f.advance(ACTION_MS);
    run.act();
    expect(undone).toBe(0);
  });

  it("stays with VoiceOver on until it is tapped or replaced", () => {
    const f = fakeHost();
    const run = new BannerRun(f.host);
    run.show(saved("Saved"), true);
    f.advance(BANNER_MS * 10);
    expect(f.log).not.toContain("out");
    run.hide(); // a tap
    f.finishFade();
    expect(f.log.at(-1)).toBe("gone");
  });

  it("stays once VoiceOver comes on while it is up", () => {
    const f = fakeHost();
    const run = new BannerRun(f.host);
    run.show(saved("Saved"), false);
    run.keep();
    f.advance(BANNER_MS * 2);
    expect(f.log).not.toContain("out");
  });

  it("says nothing when it is taken away before its fade ends", () => {
    const f = fakeHost();
    const run = new BannerRun(f.host);
    run.show(saved("Saved"), false);
    run.hide();
    run.cancel();
    f.finishFade();
    expect(f.log).not.toContain("gone");
  });
});

describe("what is a banner and what stays in the page", () => {
  it("tells VoiceOver that there is something to do about it", () => {
    expect(spoken(saved("Removed."))).toBe("Removed.");
    expect(spoken(saved("Removed.", { action: { label: "Undo", onPress: () => undefined } }))).toBe(
      "Removed. Undo.",
    );
  });

  it("shows a real save as the banner and anything else as a notice", () => {
    expect(bannerOf(saved("Saved"))).toEqual({ text: "Saved", kind: "saved" });
    expect(noteOf(saved("Saved"))).toBeNull();
    expect(bannerOf(noted("Nothing has changed."))).toBeNull();
    expect(noteOf(noted("Nothing has changed."))).toBe("Nothing has changed.");
    expect(bannerOf(null)).toBeNull();
    expect(noteOf(null)).toBeNull();
  });

  it("is told by the sheets when nothing changed, and the wine page keeps that out of the banner", () => {
    const read = (...path: string[]) =>
      readFileSync(join(__dirname, "..", "features", ...path), "utf8");
    for (const sheet of ["edit-sheet.tsx", "purchase-sheet.tsx", "vintage-sheet.tsx"]) {
      const source = read("cellar", sheet);
      const nothing = source.match(/tCellar\("edit\.nothing"\)[^;]*;/g) ?? [];
      expect(nothing.length, sheet).toBeGreaterThan(0);
      for (const call of nothing) expect(call, sheet).toContain('"note"');
    }
    const page = read("cellar", "wine-screen.tsx");
    expect(page).toContain("said={bannerOf(said)}");
    expect(page).toContain('<Notice message={noteOf(said)} tone="info" />');
    expect(page).toContain('done.taken.status === "elsewhere" ? noted(text) : success(text)');
  });
});
