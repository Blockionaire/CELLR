import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { createReviewPrompt, type ReviewDevice } from "./prompt";
import { afterGood, EMPTY_LOG, readLog, writeLog } from "./rules";

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2027, 5, 1);
/** Someone who may be asked: three bottles, the first of them two months ago. */
const DUE = writeLog([60, 30, 1].reduce((log, ago) => afterGood(log, NOW - ago * DAY), EMPTY_LOG));

function phone(over: Partial<ReviewDevice> = {}, on = true) {
  const kept = { text: DUE as string | null };
  const done: string[] = [];
  const device: ReviewDevice = {
    possible: () => true,
    clear: () => true,
    available: async () => true,
    ask: async () => void done.push("asked"),
    read: () => kept.text,
    write: (text) => {
      done.push("written");
      kept.text = text;
    },
    remove: () => {
      done.push("removed");
      kept.text = null;
    },
    ...over,
  };
  const review = createReviewPrompt({ on, device, now: () => NOW, pause: async () => undefined });
  return { review, kept, done };
}
const here = () => true;

describe("asking for a rating", () => {
  it("asks once, and has written that down before it does", async () => {
    const { review, kept, done } = phone();
    await review.rest(here);
    expect(done).toEqual(["written", "asked"]);
    expect(readLog(kept.text)).toMatchObject({ asked: NOW, good: 0 });
    await review.rest(here);
    expect(done).toEqual(["written", "asked"]);
  });

  it.each([
    ["while it is switched off", {}, false],
    ["in Expo Go", { possible: () => false }, true],
  ] as const)("does nothing at all %s: nothing read, kept or asked", async (_, over, on) => {
    const read = vi.fn(() => DUE);
    const { review, done } = phone({ ...over, read }, on);
    review.good();
    review.trouble();
    await review.rest(here);
    expect(read).not.toHaveBeenCalled();
    expect(done).toEqual([]);
  });

  it("not when the person has gone on, or something is in the way, before or after the pause", async () => {
    const left = phone();
    await left.review.rest(() => false);
    expect(left.done).toEqual([]);
    const busy = phone({ clear: () => false });
    await busy.review.rest(here);
    expect(busy.done).toEqual([]);
    let looked = 0;
    const late = phone({ clear: () => (looked += 1) === 1 });
    await late.review.rest(here);
    expect(looked).toBe(2);
    expect(late.done).toEqual([]);
  });

  it("not after something went wrong today", async () => {
    const { review, done } = phone();
    review.trouble();
    review.good();
    await review.rest(here);
    expect(done).not.toContain("asked");
  });

  it("not where iOS has no prompt, and then it does not count as asked", async () => {
    const { review, kept, done } = phone({ available: async () => false });
    await review.rest(here);
    expect(done).toEqual([]);
    expect(kept.text).toBe(DUE);
  });

  it("not when it cannot be written down, and no failure ever comes out", async () => {
    const full = phone({
      write: () => {
        throw new Error("disk full");
      },
    });
    full.review.good();
    full.review.trouble();
    await expect(full.review.rest(here)).resolves.toBeUndefined();
    expect(full.done).toEqual([]);
    // a build from before the module was added: loading it fails
    const older = phone({
      available: () => Promise.reject(new Error("Cannot find native module")),
    });
    await expect(older.review.rest(here)).resolves.toBeUndefined();
    expect(older.done).toEqual([]);
    const unread = phone({
      read: () => {
        throw new Error("no access");
      },
    });
    await expect(unread.review.rest(here)).resolves.toBeUndefined();
    expect(unread.done).toEqual([]);
  });

  it("forgets what the person did at a wipe, also while it is switched off, and keeps the date it was asked", async () => {
    const never = phone();
    never.review.forget();
    expect(never.done).toEqual(["removed"]);
    never.review.forget(); // nothing there: nothing to do
    expect(never.done).toEqual(["removed"]);

    const { review, kept } = phone();
    await review.rest(here);
    review.good();
    review.trouble();
    const off = phone({}, false);
    off.kept.text = kept.text;
    off.review.forget();
    expect(readLog(off.kept.text)).toEqual({ ...EMPTY_LOG, asked: NOW });
  });

  it("tells the wipe when that failed, so that it is done again", () => {
    const { review } = phone({
      remove: () => {
        throw new Error("no access");
      },
    });
    expect(() => review.forget()).toThrow("no access");
  });

  it("asks once when two moments come together", async () => {
    const { review, done } = phone();
    await Promise.all([review.rest(here), review.rest(here)]);
    expect(done.filter((what) => what === "asked")).toHaveLength(1);
  });
});

describe("how it is wired", () => {
  const src = join(__dirname, "..", "..");
  const source = (...path: string[]) => readFileSync(join(src, ...path), "utf8");

  it("Apple's module is loaded in one file only, when there is something to ask", () => {
    const users = (readdirSync(src, { recursive: true }) as string[]).filter(
      (file) =>
        /\.tsx?$/.test(file) &&
        !file.includes(".test.") &&
        /(from|import\() ?"expo-store-review"/.test(source(file)),
    );
    expect(users.map((file) => file.replaceAll("\\", "/"))).toEqual(["device/review-device.ts"]);
    expect(source("device", "review-device.ts")).not.toMatch(/from "expo-store-review"/);
  });

  it("a bottle that was opened counts, whatever was thought of the wine; an Undo, a crash and a failed change do not", () => {
    const screen = source("features", "cellar", "wine-screen.tsx");
    const opened = screen.slice(
      screen.indexOf("const onOpened ="),
      screen.indexOf("const leaveEmpty ="),
    );
    const guard =
      "if (said.ratingLost || said.ratingUnsure || said.refused > 0) return;\n    enjoyed.opened(";
    expect(opened.replaceAll("\r\n", "\n")).toContain(guard);
    expect(opened).not.toMatch(/stars|\.score/i);
    expect(screen).toMatch(/const putBack = async \([^)]*\) => \{\s+enjoyed\.undone\(/);
    expect(screen).not.toMatch(/review\.(good|rest)\(/); // only enjoyed.ts counts and asks
    expect(source("ui", "error-boundary.tsx")).toContain("result.runtime.review.trouble()");
    expect(source("runtime.ts")).toContain("onWriteFailed: review.trouble");
    expect(source("runtime.ts")).toContain("on: REVIEW_PROMPT_ON");
  });
});
