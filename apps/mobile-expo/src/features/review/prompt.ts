import {
  afterAsk,
  afterGood,
  afterTrouble,
  afterWipe,
  mayAsk,
  readLog,
  writeLog,
  type ReviewLog,
} from "./rules";

/** The part of the phone this needs (device/review-device.ts). */
export interface ReviewDevice {
  /** Whether this app can ask at all: not in Expo Go. */
  possible(): boolean;
  /** Nothing is in the way on the screen: the app is in front, without a sheet or the keyboard. */
  clear(): boolean;
  /** Whether iOS has its prompt here (not in TestFlight). */
  available(): Promise<boolean>;
  /** iOS's own prompt. It does not say whether it showed, nor what was answered. */
  ask(): Promise<void>;
  read(): string | null;
  write(text: string): void;
  remove(): void;
}

/**
 * ASKING FOR A RATING (rules.ts says when). Nothing here ever throws or rejects, and nothing waits for it: a rating is
 * never worth a failure (`forget`, the wipe's, is the exception). That it is asked is written down first, and what cannot be written down is not asked.
 */
export interface ReviewPrompt {
  /** Something went well. Only counted. */
  good(): void;
  /** Something went wrong: not today any more. */
  trouble(): void;
  /**
   * The good moment is over and the person is still there, with nothing in hand: after a short pause, the ask, when the
   * rules allow one. `still` says whether they are where they were.
   */
  rest(still: () => boolean): Promise<void>;
  /**
   * The wipe (wipe.ts): what the person did goes, the date of the last ask stays (rules.ts, `afterWipe`). Also while the
   * prompt is switched off. This one does throw when it fails: the wipe then has to be done again.
   */
  forget(): void;
}

/** Apple's own example waits two seconds, so that the prompt does not come over the next thing someone does. */
export const PAUSE_MS = 2000;

export function createReviewPrompt({
  on,
  device,
  now = Date.now,
  pause = () => new Promise((resolve) => setTimeout(resolve, PAUSE_MS)),
}: {
  on: boolean;
  device: ReviewDevice;
  now?: () => number;
  pause?: () => Promise<unknown>;
}): ReviewPrompt {
  let resting = false;
  const works = () => on && device.possible();
  const keep = (change: (log: ReviewLog, now: number) => ReviewLog) => {
    try {
      if (works()) device.write(writeLog(change(readLog(device.read()), now())));
    } catch {
      // not kept: at worst the app asks later than it could
    }
  };
  return {
    good: () => keep(afterGood),
    trouble: () => keep(afterTrouble),
    forget() {
      const text = device.read();
      if (text === null) return;
      const rest = afterWipe(readLog(text));
      if (rest) device.write(writeLog(rest));
      else device.remove();
    },
    async rest(still) {
      if (!works() || resting) return;
      resting = true;
      try {
        await pause();
        const fits = () => still() && device.clear() && mayAsk(readLog(device.read()), now());
        if (!fits() || !(await device.available()) || !fits()) return;
        device.write(writeLog(afterAsk(readLog(device.read()), now())));
        await device.ask();
      } catch {
        // no prompt in this build, or no way to remember it: then not
      } finally {
        resting = false;
      }
    },
  };
}
