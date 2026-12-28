import type { Batch, BatchStore } from "./batch";

/** Photos are being read, or their turn comes by itself. */
export const isReading = (batch: Batch | null): boolean =>
  batch !== null &&
  batch.stop === null &&
  batch.items.some((i) => !i.dropped && (i.read === "reading" || i.read === "waiting"));

/**
 * The screen stays on while a batch is read: iOS stops an app when the phone locks by itself, and with it the reading.
 * Not a moment longer: a batch that stopped, or was read, lets the phone lock as always.
 */
export function awakeWhileReading(
  store: Pick<BatchStore, "get" | "subscribe">,
  keepAwake: (on: boolean) => void,
): void {
  let on = false;
  const follow = () => {
    const now = isReading(store.get());
    if (now !== on) keepAwake((on = now));
  };
  store.subscribe(follow);
  follow();
}
