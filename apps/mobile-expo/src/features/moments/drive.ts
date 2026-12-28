import type { LabelPhoto } from "../places/rack3d/label-photo";

/**
 * What the opening moment tells its 3D bottle (open-bottle-3d.tsx), which reads it each frame. Its own file, so the
 * moment holds one without reading three.js before the 3D view is wanted.
 */
export interface DriveView {
  /** Something changed: draw a frame. */
  wake: () => void;
  /** A label photo has come (`photo`): put it on. */
  dress: () => void;
}

export class Drive {
  /** How far the finger has brought the cork, 0 to POP_AT (open-moment-model.ts). */
  share = 0;
  /** The cork comes out by itself: from where, when (performance.now, ms) and how long it takes. */
  auto: { from: number; at: number; ms: number } | null = null;
  /** When it popped (performance.now, ms), or null. */
  poppedAt: number | null = null;
  /** The bottle has gone from view: no more frames. */
  done = false;
  /** The label photo that came, until the view wears it. */
  photo: LabelPhoto | null = null;
  /** The photo is on the GPU (or could not be): its files may go. */
  labelOn: () => void = () => undefined;
  private view: DriveView | null = null;

  /** The 3D view, once it draws; null when it has gone. */
  attach(view: DriveView | null): void {
    this.view = view;
  }

  wake(): void {
    this.view?.wake();
  }

  /** A label photo for the bottle: worn at once if the view is there, or as soon as it is. */
  wear(photo: LabelPhoto): void {
    this.photo = photo;
    this.view?.dress();
  }
}
