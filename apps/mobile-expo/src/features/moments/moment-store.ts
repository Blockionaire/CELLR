import type { WineType } from "@cellr/domain";
import type { ReactElement } from "react";
import type { LabelSource } from "../places/rack3d/label-photo";
import { momentKind, type MomentKind } from "./open-moment-model";

/**
 * WHICH MOMENT PLAYS, apart from React Native so its tests run under Node. A page asks for a moment once what it
 * celebrates is saved (docs/mobile/OPEN-MOMENT.md); the layer over every page plays it (moment-layer.tsx). As it
 * begins to go (`leaveMoment`) the page hears `onLeave`, exactly once, however it ended: watched to the end,
 * skipped, or put aside by a newer one; it is gone when its last fade is over (`endMoment`).
 */

export interface OpenMomentSpec {
  type: WineType;
  /** The wine, for VoiceOver: "Château Margaux 2015". */
  name: string;
  /** How many bottles were opened in one go: one moment says them all. */
  count: number;
  /** The label photo, where the household has one and there is a connection (label-photo.ts). */
  label: LabelSource | null;
  /** The photo-file registry: every file a label download makes is its own until it is deleted (scan/photo-files.ts). */
  files: { add: (uri: string) => void; forget: (uris: readonly string[]) => Promise<void> };
  /** The page's own 2D bottle: drawn where 3D cannot be. */
  portrait: ReactElement;
  /** It ends in the rating: the page opens its tasting sheet as the moment leaves. */
  rating: boolean;
  /** Reduce Motion is on: the still version. */
  reduced: boolean;
  /** The moment is over: `rating` when it flowed into the rating, which the page now opens. */
  onLeave: (how: { rating: boolean }) => void;
}

export interface Playing {
  id: number;
  spec: OpenMomentSpec;
  kind: MomentKind;
  /** Its page has heard `onLeave`. */
  left: boolean;
}

let playing: Playing | null = null;
let made = 0;
/** When the last moment began: a second bottle soon after is the short one (open-moment-model.ts). */
let lastAt: number | null = null;
const listeners = new Set<() => void>();
const changed = () => {
  for (const listener of listeners) listener();
};

/**
 * Plays the opening of a bottle. One already playing is put aside first (its page hears `onLeave` at once, without
 * the rating): the newest thing done is the one celebrated.
 */
export function playOpenMoment(spec: OpenMomentSpec, now = Date.now()): void {
  const before = playing;
  const kind = momentKind({ reduced: spec.reduced, lastAt, now });
  lastAt = now;
  playing = { id: (made += 1), spec, kind, left: false };
  changed();
  if (before && !before.left) before.spec.onLeave({ rating: false });
}

/** The moment `id` begins to go: its page hears it, once. One put aside or told already changes nothing. */
export function leaveMoment(id: number, rating: boolean): void {
  if (playing?.id !== id || playing.left) return;
  playing.left = true;
  playing.spec.onLeave({ rating });
}

/** The moment `id` is gone from the screen; its page is told now if it was not yet. */
export function endMoment(id: number): void {
  if (playing?.id !== id) return;
  leaveMoment(id, false);
  playing = null;
  changed();
}

export const playingNow = (): Playing | null => playing;

export function onMoment(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** For the tests: forget what played. */
export function resetMoments(): void {
  playing = null;
  lastAt = null;
  changed();
}
