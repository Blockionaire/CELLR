import type { ItemState } from "../../scan/batch";

/** The mark on a photo in the viewfinder's tray, the web's five (apps/web/src/features/scan/capture.tsx, `dotOf`). */
export type TrayDot = "reading" | "ready" | "attention" | "failed" | "added";

const DOTS: Record<Exclude<ItemState, "dropped" | "setAside">, TrayDot> = {
  waiting: "reading",
  reading: "reading",
  found: "ready",
  counted: "ready",
  saving: "reading",
  saved: "added",
  // the person has something to do or to look at, and nothing is lost
  check: "attention",
  consent: "attention",
  paused: "attention",
  unsure: "attention",
  unclear: "attention",
  // no reading, or not added
  failed: "failed",
  lost: "failed",
  notSaved: "failed",
};

/** Null: not in the tray (left out, or put aside). */
export const dotOf = (state: ItemState): TrayDot | null =>
  state === "dropped" || state === "setAside" ? null : DOTS[state];
