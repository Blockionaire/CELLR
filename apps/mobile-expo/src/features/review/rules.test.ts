import { describe, expect, it } from "vitest";
import {
  afterAsk,
  afterGood,
  afterTrouble,
  afterWipe,
  EMPTY_LOG,
  FIRST_DAYS,
  GAP_DAYS,
  GOOD_MOMENTS,
  mayAsk,
  QUIET_DAYS,
  readLog,
  REVIEW_PROMPT_ON,
  writeLog,
  type ReviewLog,
} from "./rules";

const DAY = 24 * 60 * 60 * 1000;
const START = Date.UTC(2027, 0, 1);
const day = (n: number) => START + n * DAY;
/** Good moments on these days. */
const good = (days: number[], log: ReviewLog = EMPTY_LOG) =>
  days.reduce((l, n) => afterGood(l, day(n)), log);

describe("when a rating may be asked for", () => {
  it("is off until launch", () => {
    expect(REVIEW_PROMPT_ON).toBe(false);
  });

  it("never without a good moment, and never in the first days, however many there are", () => {
    expect(mayAsk(EMPTY_LOG, day(400))).toBe(false);
    const busy = good([0, 0, 1, 1, 2, 3, 5, 8]);
    expect(mayAsk(busy, day(8))).toBe(false);
    expect(mayAsk(busy, day(FIRST_DAYS) - 1)).toBe(false);
    expect(mayAsk(busy, day(FIRST_DAYS))).toBe(true);
  });

  it("only after enough good moments", () => {
    const some = Array.from({ length: GOOD_MOMENTS - 1 }, (_, i) => i);
    expect(mayAsk(good(some), day(60))).toBe(false);
    expect(mayAsk(good([...some, 60]), day(60))).toBe(true);
  });

  it("a second time only after the long gap, and after new good moments", () => {
    const asked = afterAsk(good([0, 5, 20]), day(20));
    expect(mayAsk(asked, day(20))).toBe(false);
    expect(mayAsk(asked, day(20 + GAP_DAYS))).toBe(false); // nothing good since
    const again = good([30, 40, 50], asked);
    expect(mayAsk(again, day(20 + GAP_DAYS) - 1)).toBe(false);
    expect(mayAsk(again, day(20 + GAP_DAYS))).toBe(true);
    expect(365 / GAP_DAYS).toBeLessThan(3); // stays under Apple's three a year
  });

  it("not on a day something went wrong, also when something goes well right after", () => {
    const wrong = afterGood(afterTrouble(good([0, 5, 20]), day(20)), day(20) + 60_000);
    expect(mayAsk(wrong, day(20) + 60_000)).toBe(false);
    expect(mayAsk(wrong, day(20 + QUIET_DAYS))).toBe(true);
  });

  it("a clock that is put back never leads to asking sooner", () => {
    const ahead = afterAsk(good([500, 510, 520]), day(520));
    expect(mayAsk(good([10, 11, 12], ahead), day(12))).toBe(false);
    // from the first moment on the corrected clock, every wait starts again
    const corrected = good([10, 11, 12], ahead);
    expect(corrected).toMatchObject({ since: day(10), asked: day(10) });
    expect(mayAsk(corrected, day(10 + GAP_DAYS) - 1)).toBe(false);
    expect(mayAsk(corrected, day(10 + GAP_DAYS))).toBe(true);
    expect(mayAsk({ ...good([20, 20, 20]) }, day(0))).toBe(false);
  });

  it("a wipe leaves the date of the last ask and nothing else: the next person begins at nothing", () => {
    expect(afterWipe(EMPTY_LOG)).toBeNull();
    expect(afterWipe(afterTrouble(good([0, 5, 20]), day(20)))).toBeNull();
    const left = afterWipe(
      afterTrouble(good([30, 31], afterAsk(good([0, 5, 20]), day(20))), day(32)),
    );
    expect(left).toEqual({ since: null, good: 0, asked: day(20), trouble: null });
    // one bottle of theirs is one, their first days start then, and the phone's long gap goes on
    const theirs = good([40], left!);
    expect(theirs).toMatchObject({ since: day(40), good: 1 });
    expect(mayAsk(good([41, 42], theirs), day(20 + GAP_DAYS) - 1)).toBe(false);
    expect(mayAsk(good([41, 42], theirs), day(20 + GAP_DAYS))).toBe(true);
  });

  it("keeps three moments and a count, and starts again from text it cannot read", () => {
    const log = afterTrouble(afterAsk(good([0, 5, 20]), day(20)), day(21));
    expect(readLog(writeLog(log))).toEqual(log);
    expect(Object.keys(log).sort()).toEqual(["asked", "good", "since", "trouble"]);
    for (const text of [
      null,
      "",
      "null",
      "[]",
      "{}",
      '{"since":"x","good":9,"asked":null,"trouble":null}',
      '{"since":0,"good":-1,"asked":null,"trouble":null}',
    ])
      expect(readLog(text)).toEqual(EMPTY_LOG);
  });
});
