import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ACTION_MS, BannerRun, saved, type Said } from "../../ui/said";
import { Enjoyed } from "./enjoyed";
import { createReviewPrompt, PAUSE_MS, type ReviewDevice } from "./prompt";
import { afterGood, EMPTY_LOG, FIRST_DAYS, GOOD_MOMENTS, readLog, writeLog } from "./rules";

const DAY = 24 * 60 * 60 * 1000;

/**
 * A wine's page with the app's own banner (ui/said.ts), its own count and its own rules: bottles are opened, put back
 * with the banner's Undo, or left open until the banner goes by itself.
 */
function page({ fades = "later" }: { fades?: "later" | "at once" } = {}) {
  const kept = { text: null as string | null };
  const asked: number[] = [];
  const device: ReviewDevice = {
    possible: () => true,
    clear: () => true,
    available: async () => true,
    ask: async () => void asked.push(Date.now()),
    read: () => kept.text,
    write: (text) => void (kept.text = text),
    remove: () => void (kept.text = null),
  };
  const enjoyed = new Enjoyed<Said>(createReviewPrompt({ on: true, device }));
  let here = true;
  let shown: Said | null = null;
  const run = new BannerRun({
    fadeIn: () => undefined,
    fadeOut: (done) => void (fades === "at once" ? done(true) : setTimeout(() => done(true), 200)),
    stop: () => undefined,
    now: () => Date.now(),
    setTimer: (go, ms) => setTimeout(go, ms),
    clearTimer: (timer) => clearTimeout(timer as ReturnType<typeof setTimeout>),
    gone: () => shown && enjoyed.gone(shown, () => here),
  });
  return {
    asked,
    kept,
    good: () => readLog(kept.text).good,
    open(...ids: string[]) {
      const action = { label: "Undo", onPress: () => enjoyed.undone(ids) };
      shown = saved("Opened.", { action });
      enjoyed.opened(shown, ids);
      run.show(shown);
    },
    undo: () => run.act(),
    leave() {
      here = false;
      run.cancel();
    },
    /** The undo time, the fade and the pause before the prompt. */
    wait: () => vi.advanceTimersByTimeAsync(ACTION_MS + 200 + PAUSE_MS),
  };
}

beforeEach(() => void vi.useFakeTimers({ now: Date.UTC(2027, 5, 1) }));
afterEach(() => void vi.useRealTimers());

describe("a bottle that was opened", () => {
  it("counts only once the time to undo has passed", async () => {
    const { open, good, wait } = page();
    open("a");
    await vi.advanceTimersByTimeAsync(ACTION_MS - 1);
    expect(good()).toBe(0);
    await wait();
    expect(good()).toBe(1);
  });

  it.each(["later", "at once"] as const)(
    "does not count when it was put back, also when the message fades %s",
    async (fades) => {
      const { open, undo, good, kept, wait } = page({ fades });
      open("a");
      await vi.advanceTimersByTimeAsync(3000);
      undo();
      await wait();
      expect(good()).toBe(0);
      expect(kept.text).toBeNull(); // nor does it start the days
    },
  );

  it("two that were put back and one that stayed open never lead to the prompt, three that stayed do", async () => {
    const { open, undo, good, asked, kept, wait } = page();
    // long enough ago, with nothing counted since: only the number of good moments is in the way
    kept.text = writeLog({ ...afterGood(EMPTY_LOG, Date.now() - FIRST_DAYS * DAY), good: 0 });
    for (const id of ["a", "b"]) {
      open(id);
      undo();
      await wait();
    }
    open("c");
    await wait();
    expect(good()).toBe(1);
    expect(asked).toEqual([]);
    for (let n = 1; n < GOOD_MOMENTS; n += 1) {
      expect(asked).toEqual([]);
      open(`d${n}`);
      await wait();
    }
    expect(asked).toHaveLength(1);
  });

  it("several at once are one moment, and none when they were put back", async () => {
    const { open, undo, good, wait } = page();
    open("a", "b");
    await wait();
    expect(good()).toBe(1);
    open("c", "d");
    undo();
    await wait();
    expect(good()).toBe(1);
  });

  it("does not count when the page was left before that", async () => {
    const { open, leave, good, asked, wait } = page();
    open("a");
    leave();
    await wait();
    expect(good()).toBe(0);
    expect(asked).toEqual([]);
  });
});
