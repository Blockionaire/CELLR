import type { LabelPhoto, LabelSource } from "./label-photo";

/**
 * WHICH LABEL PHOTO IS FETCHED, AND WHEN IT GOES ON THE GPU, for the 3D view (rack-3d-view.tsx). Pure: the download,
 * the files, the GPU and the clock are handed in, so the tests drive every path.
 *
 * - A label is known by its key (label-photo.ts, `labelKey`): the bottle, its picture and which picture. Only the
 *   label of the bottle on display is fetched; a new key for it (a new photo, a new token, another bottle, put back,
 *   the view gone) aborts the request before, and a request that ends after that is thrown away.
 * - Every file a request makes is the photo-file registry's the moment it exists, and deleted when the request is
 *   over, whatever happened (on the GPU, failed, aborted, timed out).
 * - In the background nothing is put on the GPU: a picture that arrives then waits, with its files, until the view
 *   is active again, and is thrown away if it is no longer wanted by then.
 */

/** A request that takes longer than this is aborted: the drawn label stays. */
export const LABEL_TIMEOUT_MS = 20_000;

/** The label of the bottle on display, as it is now: null when no bottle is out, or it has no photo or no token. */
export interface WantedLabel {
  key: string;
  bottleId: string;
  source: LabelSource;
}

export interface LabelLoaderDeps {
  /** Downloads and prepares the picture (label-file.ts); every file it makes goes to `keep` at once. Throws on failure. */
  fetch: (
    source: LabelSource,
    signal: AbortSignal,
    keep: (uri: string) => void,
  ) => Promise<LabelPhoto>;
  /** The photo-file registry. `forget` never throws. */
  files: { add: (uri: string) => void; forget: (uris: readonly string[]) => Promise<void> };
  /** Whether the GPU already holds this label. */
  has: (key: string) => boolean;
  /** Puts the label on the GPU; false when it was not usable (the drawn label stays). May throw. */
  upload: (key: string, bottleId: string, photo: LabelPhoto) => boolean;
  /** A label is on the GPU: draw again. */
  uploaded: () => void;
  setTimer: (run: () => void, ms: number) => unknown;
  clearTimer: (timer: unknown) => void;
}

export interface LabelLoader {
  /** The label wanted now; the same key again changes nothing. */
  want: (next: WantedLabel | null) => void;
  /** In view and in the foreground, or not. */
  setActive: (on: boolean) => void;
  /** The view is gone: everything stops and its files go. */
  dispose: () => void;
}

interface Job {
  key: string;
  bottleId: string;
  controller: AbortController;
  files: string[];
  timer: unknown;
  /** The picture, when it came while the view was in the background. */
  waiting: LabelPhoto | null;
}

export function createLabelLoader(deps: LabelLoaderDeps): LabelLoader {
  let job: Job | null = null;
  let active = true;
  let disposed = false;

  /** A request is over: its timer stops and its files go, whatever happened. */
  const finish = (done: Job) => {
    deps.clearTimer(done.timer);
    if (job === done) job = null;
    void deps.files.forget(done.files);
  };

  const cancel = (old: Job) => {
    old.controller.abort(new Error("label: not wanted any more"));
    finish(old);
  };

  const upload = (ready: Job, photo: LabelPhoto) => {
    try {
      if (deps.upload(ready.key, ready.bottleId, photo)) deps.uploaded();
    } catch {
      // the drawn label stays
    } finally {
      finish(ready);
    }
  };

  const start = (next: WantedLabel) => {
    const controller = new AbortController();
    const started: Job = {
      key: next.key,
      bottleId: next.bottleId,
      controller,
      files: [],
      timer: null,
      waiting: null,
    };
    job = started;
    started.timer = deps.setTimer(() => {
      if (job === started) cancel(started);
    }, LABEL_TIMEOUT_MS);
    const keep = (uri: string) => {
      deps.files.add(uri);
      started.files.push(uri);
      // a file that appears after the request was given up is deleted at once
      if (job !== started) void deps.files.forget([uri]);
    };
    deps.fetch(next.source, controller.signal, keep).then(
      (photo) => {
        if (job !== started || controller.signal.aborted)
          return void deps.files.forget(started.files);
        if (!active) {
          // the request is done: it waits for the view, not for the clock
          deps.clearTimer(started.timer);
          started.waiting = photo;
          return;
        }
        upload(started, photo);
      },
      () => {
        if (job === started) finish(started);
        else void deps.files.forget(started.files);
      },
    );
  };

  return {
    want(next) {
      if (disposed) return;
      if (job && job.key === next?.key) return;
      if (job) cancel(job);
      if (!next || deps.has(next.key)) return;
      start(next);
    },
    setActive(on) {
      active = on;
      if (on && job?.waiting) upload(job, job.waiting);
    },
    dispose() {
      disposed = true;
      if (job) cancel(job);
    },
  };
}

/** What a label texture of this size takes on the GPU: four bytes a pixel, and a third more for its mipmaps. */
export const textureBytes = (width: number, height: number): number =>
  Math.ceil((width * height * 4 * 4) / 3);

/** How much the label textures kept on the GPU may take together: a few labels of the largest size. */
export const LABEL_BUDGET = 24 * 1024 * 1024;

/**
 * Which kept textures go, oldest first, so that one of `incoming` bytes fits within `budget`, before it is made. The
 * label of the bottle on display (`keep`) stays.
 */
export function evictFor(
  kept: readonly { key: string; bytes: number }[],
  incoming: number,
  budget: number,
  keep: string | null,
): string[] {
  let total = kept.reduce((sum, k) => sum + k.bytes, 0) + incoming;
  const out: string[] = [];
  for (const k of kept) {
    if (total <= budget) break;
    if (k.key === keep) continue;
    out.push(k.key);
    total -= k.bytes;
  }
  return out;
}
