import { describe, expect, it } from "vitest";
import { LONG_WAIT_MS, LongWaits } from "./long-wait";

function clock() {
  const said: string[] = [];
  let now = 0;
  let timers: { at: number; run: () => void }[] = [];
  const waits = new LongWaits((label) => said.push(label), {
    setTimer(run, ms) {
      const timer = { at: now + ms, run };
      timers.push(timer);
      return timer;
    },
    clearTimer(timer) {
      timers = timers.filter((t) => t !== timer);
    },
  });
  const pass = (ms: number) => {
    now += ms;
    const due = timers.filter((t) => t.at <= now);
    timers = timers.filter((t) => t.at > now);
    for (const t of due) t.run();
  };
  return { said, waits, pass };
}

describe("a wait, for VoiceOver", () => {
  it("is not said when it is over within a second", () => {
    const { said, waits, pass } = clock();
    const over = waits.begin("Loading your cellar");
    pass(LONG_WAIT_MS - 1);
    over();
    pass(5000);
    expect(said).toEqual([]);
  });

  it("is said once when it lasts, also when several parts of a page wait together", () => {
    const { said, waits, pass } = clock();
    const first = waits.begin("Loading your cellar");
    const second = waits.begin("Loading");
    pass(LONG_WAIT_MS);
    pass(20_000);
    expect(said).toEqual(["Loading your cellar"]);
    first();
    const third = waits.begin("Loading more");
    pass(LONG_WAIT_MS);
    expect(said).toHaveLength(1);
    second();
    third();
  });

  it("is said again for the next wait that lasts, and an ending counts once", () => {
    const { said, waits, pass } = clock();
    const first = waits.begin("One");
    pass(LONG_WAIT_MS);
    first();
    first();
    const second = waits.begin("Two");
    pass(LONG_WAIT_MS);
    expect(said).toEqual(["One", "Two"]);
    second();
  });
});
