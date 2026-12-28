import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  ACTION_MS,
  BANNER_MS,
  BANNER_SHADOW,
  BannerRun,
  bannerAway,
  left,
  noted,
  NOTHING_SAID,
  saved,
  say,
  spoken,
  toTell,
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
    now: () => now,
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
    run.show(saved("Saved"));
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
    run.show(saved("Saved"));
    f.advance(BANNER_MS); // the first is fading out
    run.show(saved("Added to favourites"));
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
    run.show(first);
    f.advance(BANNER_MS - 500);
    const second = saved("Saved");
    expect(second).not.toBe(first);
    run.show(second);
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
    run.show(saved("Opened", { action: { label: "Undo", onPress: () => undone++ } }));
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
    run.show(saved("Opened", { action: { label: "Undo", onPress: () => undone++ } }));
    f.advance(ACTION_MS);
    run.act();
    expect(undone).toBe(0);
  });

  it("stands still while a sheet or another page lies over it, and goes on with the time left", () => {
    const f = fakeHost();
    const run = new BannerRun(f.host);
    run.show(saved("Opened", { action: { label: "Undo", onPress: () => undefined } }));
    f.advance(3000);
    run.cover(true);
    f.advance(60_000);
    expect(f.log).not.toContain("out");
    run.cover(false);
    f.advance(1000);
    run.cover(true); // and once more
    run.cover(true);
    f.advance(60_000);
    run.cover(false);
    f.advance(ACTION_MS - 4000 - 1);
    expect(f.log).not.toContain("out");
    f.advance(1);
    expect(f.log).toContain("out");
  });

  it("has its full time from when it can be seen, when it came while the page was covered", () => {
    const f = fakeHost();
    const run = new BannerRun(f.host);
    run.cover(true);
    run.show(saved("Saved"));
    f.advance(60_000);
    expect(f.log).not.toContain("out");
    run.cover(false);
    f.advance(BANNER_MS - 1);
    expect(f.log).not.toContain("out");
    f.advance(1);
    expect(f.log).toContain("out");
  });

  it("still stays with VoiceOver on after the page was covered", () => {
    const f = fakeHost();
    const run = new BannerRun(f.host);
    run.show(saved("Saved"));
    run.stay(true);
    run.cover(true);
    run.cover(false);
    f.advance(BANNER_MS * 10);
    expect(f.log).not.toContain("out");
  });

  it("stays with VoiceOver on until it is tapped or replaced", () => {
    const f = fakeHost();
    const run = new BannerRun(f.host);
    run.stay(true);
    run.show(saved("Saved"));
    f.advance(BANNER_MS * 10);
    expect(f.log).not.toContain("out");
    run.hide(); // a tap
    f.finishFade();
    expect(f.log.at(-1)).toBe("gone");
  });

  it("stays once VoiceOver comes on while it is up", () => {
    const f = fakeHost();
    const run = new BannerRun(f.host);
    run.show(saved("Saved"));
    run.stay(true);
    f.advance(BANNER_MS * 2);
    expect(f.log).not.toContain("out");
  });

  it("goes on with the time left when VoiceOver goes off again", () => {
    const f = fakeHost();
    const run = new BannerRun(f.host);
    run.show(saved("Opened", { action: { label: "Undo", onPress: () => undefined } }));
    f.advance(3000);
    run.stay(true);
    f.advance(60_000);
    run.stay(false);
    run.stay(false); // said twice: still one timer
    expect(f.pending()).toBe(1);
    f.advance(ACTION_MS - 3000 - 1);
    expect(f.log).not.toContain("out");
    f.advance(1);
    expect(f.log).toContain("out");
  });

  it("has its full time after VoiceOver goes off, when it came while VoiceOver was on", () => {
    const f = fakeHost();
    const run = new BannerRun(f.host);
    run.stay(true);
    run.show(saved("Saved"));
    f.advance(60_000);
    run.stay(false);
    f.advance(BANNER_MS - 1);
    expect(f.log).not.toContain("out");
    f.advance(1);
    expect(f.log).toContain("out");
  });

  it("waits for both: VoiceOver off under a sheet does not start its time", () => {
    const f = fakeHost();
    const run = new BannerRun(f.host);
    run.show(saved("Saved"));
    run.stay(true);
    run.cover(true);
    run.stay(false);
    f.advance(60_000);
    expect(f.log).not.toContain("out");
    run.cover(false);
    f.advance(BANNER_MS);
    expect(f.log).toContain("out");
  });

  it("says nothing when it is taken away before its fade ends", () => {
    const f = fakeHost();
    const run = new BannerRun(f.host);
    run.show(saved("Saved"));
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
    const done = saved("Saved");
    const nothing = noted("Nothing has changed.");
    expect(say(NOTHING_SAID, done)).toEqual({ note: null, pills: [done] });
    expect(say(NOTHING_SAID, nothing)).toEqual({ note: nothing, pills: [] });
    // whichever is newer is what the page says
    expect(say(say(NOTHING_SAID, done), nothing)).toEqual({ note: nothing, pills: [] });
    expect(say(say(NOTHING_SAID, nothing), done)).toEqual({ note: null, pills: [done] });
  });

  const undo = (text: string) =>
    saved(text, { action: { label: "Undo", onPress: () => undefined } });

  it("keeps Undo until it has left, and lets what comes meanwhile wait behind it", () => {
    const opened = undo("Opened");
    const loved = saved("Added to favourites");
    const unloved = saved("No longer a favourite");
    let now = say(say(say(NOTHING_SAID, opened), loved), unloved);
    expect(now.pills).toEqual([opened, loved, unloved]);
    expect(say(now, noted("Nothing has changed.")).pills).toEqual([opened]);
    now = left(now, opened);
    expect(now.pills).toEqual([unloved]); // of two without a button only the last still matters
    expect(left(now, unloved).pills).toEqual([]);
  });

  it("gives each of two bottles its own Undo, one after the other", () => {
    const a = undo("A");
    const b = undo("B");
    const both = say(say(say(NOTHING_SAID, a), saved("Saved")), b);
    expect(both.pills[0]).toBe(a);
    expect(left(both, a).pills).toEqual([b]);
  });

  it("tells VoiceOver of an Undo only when that Undo is the one on the screen", () => {
    const [a, b, plain] = [undo("A"), undo("B"), saved("Saved")];
    const told = new WeakSet([a]);
    const now = say(say(say(NOTHING_SAID, a), b), plain);
    expect(toTell(now.pills, told)).toEqual([plain]); // B's button is not there yet
    told.add(plain);
    expect(toTell(left(now, a).pills, told)).toEqual([b]);
    told.add(b);
    expect(toTell(left(now, a).pills, told)).toEqual([]);
  });

  it("lets one without a button give way at once", () => {
    const next = saved("Saved again");
    expect(say(say(NOTHING_SAID, saved("Saved")), next).pills).toEqual([next]);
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
    expect(page).toContain("const pill = saying.pills[0] ?? null;");
    expect(page).toMatch(/<SavedBanner\s+queue=\{saying\.pills\}[\s\S]*?said=\{pill\}/);
    expect(page).toContain('<Notice message={saying.note?.text ?? null} tone="info" />');
    expect(page).toContain('done.taken.status === "elsewhere" ? noted(text) : success(text)');
  });
});
