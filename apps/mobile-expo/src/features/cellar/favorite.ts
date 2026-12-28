import type { WriteState } from "./write";

/** The heart the person tapped on one wine, while its write may be on its way. */
export interface HeartWish {
  wineId: string;
  on: boolean;
}

/**
 * What one wine's heart shows in the cellar, as on the wine's page: the person's wish at once while its write is on
 * its way (`busy`), otherwise the cellar's own value. The write puts what the server answered in the cellar and reads it
 * again before it answers (actions.ts), so after a success that value is the new one, also when that reading failed; after a failure, or a write dropped by a sign-out, the heart is back as it
 * was. Only the wine that was tapped changes; every other heart keeps its props, so its card is not drawn again.
 */
export function heartOf(
  wine: { wineId: string; favorite: boolean },
  wish: HeartWish | null,
  status: WriteState<unknown>["status"],
): { on: boolean; busy: boolean } {
  const mine = wish !== null && wish.wineId === wine.wineId && status === "pending";
  return { on: mine ? wish.on : wine.favorite, busy: mine };
}

/**
 * Whether a tap on a heart sends anything: never offline (the heart is only a mark then, with nothing to tap), and
 * not while another heart's write is on its way (one write at a time, write.ts).
 */
export function heartTaps(offline: boolean, status: WriteState<unknown>["status"]): boolean {
  return !offline && status !== "pending";
}
