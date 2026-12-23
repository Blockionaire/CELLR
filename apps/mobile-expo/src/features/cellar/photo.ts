import type { ImageSide } from "@cellr/domain";
import type { ApiClient } from "../../api/client";
import { attachPhoto, uploadPhoto } from "../../api/photos";
import type { LocalPhoto } from "../../api/scan";
import { createWrite } from "../../api/write-runner";
import { SignedOutError } from "../../auth/tokens";
import type { Camera, PhotoFiles, PhotoSource } from "../../scan/flow";

/**
 * A NEW LABEL PHOTO FOR A WINE, front or back: taken with the scanner's own camera (device/camera.ts, so its files are
 * registered and wiped as a scan's are), kept for the household, then put on the wine (api/photos.ts). No label is read
 * and nothing goes to an AI.
 *
 * - The photo waits on the phone until it is on the wine: a failure keeps it, and the person tries again or drops it.
 *   Its files are deleted when the household has the photo, when it is dropped, when the page is left, and by every
 *   wipe.
 * - Once kept (`POST /images` answered) a retry only puts it on the wine: it is not uploaded a second time. After an
 *   upload whose answer was lost, trying again uploads it again; the wine still gets one photo.
 * - It belongs to the session and household it was taken in: both requests carry that session's generation, and
 *   `stillHere` is asked right before each is sent. Anything else drops the photo, and nothing is shown.
 * - Leaving the page while it is being saved lets the save finish; a photo that failed goes with the page.
 */
export type LabelPhotoState =
  | { step: "idle" }
  /** The camera or the library is open, or the copies are being made. */
  | { step: "taking" }
  | { step: "saving" }
  /** No photo was made; nothing is kept. */
  | { step: "notTaken"; error: unknown }
  /** The photo is still here: try again, or drop it. */
  | { step: "failed"; error: unknown; uncertain: boolean }
  | { step: "saved" };

export interface LabelPhoto {
  state(): LabelPhotoState;
  /** The page shows it (again). */
  enter(): void;
  /** Opens the camera or the library and saves what comes back. Nothing while one is being taken or saved. */
  take(source: PhotoSource): Promise<LabelPhotoState>;
  /** Saves the photo that failed again. */
  retry(): Promise<LabelPhotoState>;
  /** Drops the photo that failed. */
  discard(): Promise<void>;
  /** The page goes away: nothing is shown any more, and a photo that is not being saved is deleted. */
  leave(): Promise<void>;
}

interface Taken {
  photo: LocalPhoto;
  generation: number;
  /** The household has it: only putting it on the wine is left. */
  imageId: string | null;
}

export function createLabelPhoto(options: {
  api: ApiClient;
  camera: Camera;
  files: PhotoFiles;
  vintageId: string;
  side: ImageSide;
  /** Whether the person and household it was opened for are still the active ones. */
  stillHere: () => boolean;
  /** Every answer the photo makes out of date (refreshAfterChange). */
  refresh: () => Promise<void>;
  onChange?: (state: LabelPhotoState) => void;
  /**
   * The wine wears the photo. Told also after `leave`: once it has its photo, the page shows it in another place, and
   * what asked for it is gone before the answer is.
   */
  onSaved?: () => void;
}): LabelPhoto {
  const { api, camera, files, vintageId, side, stillHere, refresh } = options;
  let state: LabelPhotoState = { step: "idle" };
  let taken: Taken | null = null;
  let left = false;
  const set = (next: LabelPhotoState): LabelPhotoState => {
    state = next;
    if (!left) options.onChange?.(next);
    return next;
  };
  const drop = async () => {
    const old = taken;
    taken = null;
    if (old) await files.forget(old.photo);
  };

  let write = createWrite<void>({ refresh, current: stillHere });

  async function save(): Promise<LabelPhotoState> {
    const mine = taken;
    if (!mine) return set({ step: "idle" });
    set({ step: "saving" });
    const { generation } = mine;
    // Never put on a wine for another person or household than the one it was taken for.
    const beforeSend = () => {
      if (!stillHere()) throw new SignedOutError();
    };
    const outcome = await write.run(async () => {
      if (mine.imageId === null) {
        const image = await uploadPhoto(api, mine.photo, side, (uri) => files.read(uri), {
          generation,
          beforeSend,
        });
        mine.imageId = image.id;
        await files.forget(mine.photo);
      }
      await attachPhoto(api, vintageId, mine.imageId, side, { generation, beforeSend });
    });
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
      taken = { photo, generation, imageId: null };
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
      await drop();
      set({ step: "idle" });
    },
    async leave() {
      left = true;
      if (state.step !== "saving") await drop();
    },
  };
}
