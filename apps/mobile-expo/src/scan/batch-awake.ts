import type { Batch, BatchStore } from "./batch";

/** Bottles are being added, or photos read (or their turn comes by itself). */
export const isBusy = (batch: Batch | null): boolean =>
  batch !== null &&
  (batch.saving ||
    (batch.stop === null &&
      batch.items.some((i) => !i.dropped && (i.read === "reading" || i.read === "waiting"))));

/**
 * The screen stays on while a batch is read or added: iOS stops an app when the phone locks by itself, and with it what
 * the app was doing. Not a moment longer: a batch that stopped, or is done, lets the phone lock as always.
 */
export function awakeWhileBusy(
  store: Pick<BatchStore, "get" | "subscribe">,
  keepAwake: (on: boolean) => void,
): void {
  let on = false;
  const follow = () => {
    const now = isBusy(store.get());
    if (now !== on) keepAwake((on = now));
  };
  store.subscribe(follow);
  follow();
}
