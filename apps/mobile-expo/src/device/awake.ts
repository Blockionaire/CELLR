import { activateKeepAwakeAsync, deactivateKeepAwake } from "expo-keep-awake";

const TAG = "cellr.batch";
let last: Promise<unknown> = Promise.resolve();

/** Keeps the screen on, or no longer; one after another. When iOS will not, the phone locks as always. */
export function keepAwake(on: boolean): void {
  last = last
    .then(() => (on ? activateKeepAwakeAsync(TAG) : deactivateKeepAwake(TAG)))
    .catch(() => undefined);
}
