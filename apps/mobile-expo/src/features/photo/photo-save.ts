import type { ApiClient } from "../../api/client";
import type { LocalPhoto } from "../../api/scan";
import { createWrite } from "../../api/write-runner";
import { SignedOutError } from "../../auth/tokens";
import type { PhotoFiles, PhotoSource } from "../../scan/flow";

/**
 * ONE PHOTO, TAKEN AND KEPT: what a wine's own label photo (features/cellar/photo.ts) and the profile photo
 * (features/account/avatar-photo.ts) share. Taken with the scanner's own camera (device/camera.ts, so its files are
 * registered and wiped as a scan's are), then sent. No label is read and nothing goes to an AI.
 *
 * - The photo waits on the phone until it is saved: a failure keeps it, and the person tries again or drops it. Its
 *   files are deleted when it is saved, when it is dropped, when the page is left, and by every wipe.
 * - It belongs to the session it was taken in: every request carries that session's generation, and `stillHere` is
 *   asked right before each is sent. Anything else drops the photo, and nothing is shown.
 * - Leaving the page while it is being saved lets the save finish; a photo that failed goes with the page.
 */
export type PhotoSaveState =
  | { step: "idle" }
  /** The camera or the library is open, or the copies are being made. */
  | { step: "taking" }
  | { step: "saving" }
  /** No photo was made; nothing is kept. */
  | { step: "notTaken"; error: unknown }
  /** The photo is still here: try again, or drop it. */
  | { step: "failed"; error: unknown; uncertain: boolean }
  | { step: "saved" };

export interface PhotoSave {
  state(): PhotoSaveState;
  /** The page shows it (again). */
  enter(): void;
  /** Opens the camera or the library and saves what comes back. Nothing while one is being taken or saved. */
  take(source: PhotoSource): Promise<PhotoSaveState>;
  /** Saves the photo that failed again. */
  retry(): Promise<PhotoSaveState>;
  /** Drops the photo that failed. */
  discard(): Promise<void>;
  /** The page goes away: nothing is shown any more, and a photo that is not being saved is deleted. */
  leave(): Promise<void>;
}

/** Sends one photo; called again for a retry, so it can remember what was done already. */
export type SendPhoto = (
  photo: LocalPhoto,
  options: { generation: number; beforeSend: () => void },
) => Promise<void>;

export interface PhotoSaveOptions {
  api: ApiClient;
  /** iOS's own camera or the library; the scanner's viewfinder is not used here. */
  camera: { take(source: PhotoSource): Promise<LocalPhoto | null> };
  files: PhotoFiles;
  /** Whether what it was opened for (the person, and a wine's household) is still the active one. */
  stillHere: () => boolean;
  /** Every answer the photo makes out of date. */
  refresh: () => Promise<void>;
  onChange?: (state: PhotoSaveState) => void;
  /** It is saved. Told also after `leave`: what asked for it may be gone before the answer is. */
  onSaved?: () => void;
  /** Makes the sender of one photo. */
  sender: () => SendPhoto;
}

export function createPhotoSave(options: PhotoSaveOptions): PhotoSave {
  const { api, camera, files, stillHere, refresh } = options;
  let state: PhotoSaveState = { step: "idle" };
  let taken: { photo: LocalPhoto; generation: number; send: SendPhoto } | null = null;
  let left = false;
  const set = (next: PhotoSaveState): PhotoSaveState => {
    state = next;
    if (!left) options.onChange?.(next);
    return next;
  };
  const drop = async () => {
    const old = taken;
    taken = null;
    if (old) await files.forget(old.photo);
  };
  /** A photo given up whose answer was lost may be saved all the same: what is shown is asked again. */
  const askAgain = () => {
    if (state.step === "failed" && state.uncertain && stillHere())
      void refresh().catch(() => undefined);
  };

  let write = createWrite<void>({ refresh, current: stillHere });

  async function save(): Promise<PhotoSaveState> {
    const mine = taken;
    if (!mine) return set({ step: "idle" });
    set({ step: "saving" });
    // Never sent for another person or household than the one it was taken for.
    const beforeSend = () => {
      if (!stillHere()) throw new SignedOutError();
    };
    const outcome = await write.run(() =>
      mine.send(mine.photo, { generation: mine.generation, beforeSend }),
    );
    if (outcome.status === "failed" && !left)
      return set({ step: "failed", error: outcome.error, uncertain: outcome.uncertain });
    await drop();
    if (outcome.status === "done") options.onSaved?.();
    return set(outcome.status === "done" ? { step: "saved" } : { step: "idle" });
  }

  return {
    state: () => state,
    enter() {
      left = false;
    },
    async take(source) {
      if (state.step === "taking" || state.step === "saving") return state;
      await drop();
      write = createWrite<void>({ refresh, current: stillHere });
      const generation = api.generation();
      set({ step: "taking" });
      let photo: LocalPhoto | null;
      try {
        photo = await camera.take(source);
      } catch (error) {
        return set({ step: "notTaken", error });
      }
      if (!photo) return set({ step: "idle" });
      taken = { photo, generation, send: options.sender() };
      if (left || !stillHere()) {
        await drop();
        return set({ step: "idle" });
      }
      return save();
    },
    async retry() {
      return state.step === "failed" ? save() : state;
    },
    async discard() {
      if (state.step !== "failed") return;
      askAgain();
      await drop();
      set({ step: "idle" });
    },
    async leave() {
      left = true;
      askAgain();
      if (state.step !== "saving") await drop();
    },
  };
}
