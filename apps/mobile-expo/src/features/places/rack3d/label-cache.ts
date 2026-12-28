import type { LabelPhoto, LabelSource } from "./label-photo";

/**
 * WHICH LABEL PHOTO IS FETCHED, AND WHEN IT GOES ON THE GPU, for the 3D view (rack-3d-view.tsx). Pure: the download,
 * the files, the GPU and the clock are handed in, so the tests drive every path.
 *
 * - A label is known by its key (label-photo.ts, `labelKey`): the bottle, its picture and which picture. Only the
 *   label of the bottle on display is fetched; a new key for it (a new photo, another bottle, put back, the token gone,
 *   the view gone) aborts the request before, and a request that ends after that is thrown away. A refreshed token
 *   is the same key: the request goes on (its header was sent already), and any later request for it sends the new one;
 *   if it fails or runs out of time, it is sent again at once with the new token (the old one may be why), and that
 *   does not count as its retry.
 * - A request that failed or ran out of time is tried once more when the view comes back from the background. The
 *   same label asked for again while no request runs (the place read again, a new token) is fetched afresh at once;
 *   otherwise the drawn label stays.
 * - Every file a request makes is the photo-file registry's the moment it exists, and deleted when the request is
 *   over, whatever happened (on the GPU, failed, aborted, timed out).
 * - In the background nothing is put on the GPU: a picture that arrives then waits, with its files, until the view
 *   is active again, and is thrown away if it is no longer wanted by then. Its file is looked for right before the
 *   upload (the system may purge the cache meanwhile, and expo-gl would hand the driver nothing): gone, it is fetched
 *   again, once; gone a second time, the drawn label stays.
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
  /** Whether a file is still on the phone. */
  exists: (uri: string) => boolean;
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
  /**
   * The label wanted now. The same key while its request runs changes nothing but the token later requests send; the
   * same key while none runs fetches it afresh, unless the GPU holds it.
   */
  want: (next: WantedLabel | null) => void;
  /** In view and in the foreground, or not. */
  setActive: (on: boolean) => void;
  /** The view is gone: everything stops and its files go. */
  dispose: () => void;
}

interface Job {
  key: string;
  bottleId: string;
  /** The headers it was sent with: the token, apart from the key (a refreshed token is the same label). */
  headers: Record<string, string>;
  /** 1 for the first request, 2 for its one retry. */
  attempt: number;
  /** Fetched again because its first picture was purged while it waited: not a second time. */
  refetched: boolean;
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
  /** The label asked for last, with the newest token: what a retry or a fetch again sends. */
  let latest: WantedLabel | null = null;
  /** The key of a label whose first request failed, fetched once more when the view comes back. */
  let retry: string | null = null;

  /** The label as it is asked for now, if it is still this one. */
  const current = (key: string) => (latest?.key === key ? latest : null);
  /**
   * A request ended without its picture (failed, or out of time). Asked for meanwhile with a newer token, it is sent
   * again at once with that one, as the same attempt; otherwise its first failure is tried once more on return.
   */
  const failed = (done: Job) => {
    const now = current(done.key);
    if (now && !sameHeaders(now.source.headers, done.headers))
      return start(now, done.attempt, done.refetched);
    if (done.attempt === 1) retry = done.key;
  };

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
    if (!deps.exists(photo.uri)) {
      // purged while it waited: fetched again, once, as the same attempt; the drawn label stays otherwise
      cancel(ready);
      const again = current(ready.key);
      if (again && !ready.refetched) start(again, ready.attempt, true);
      return;
    }
    try {
      if (deps.upload(ready.key, ready.bottleId, photo)) deps.uploaded();
    } catch {
      // the drawn label stays
    } finally {
      finish(ready);
    }
  };

  const start = (next: WantedLabel, attempt = 1, refetched = false) => {
    const controller = new AbortController();
    const started: Job = {
      key: next.key,
      bottleId: next.bottleId,
      headers: next.source.headers,
      attempt,
      refetched,
      controller,
      files: [],
      timer: null,
      waiting: null,
    };
    job = started;
    started.timer = deps.setTimer(() => {
      if (job !== started) return;
      cancel(started);
      failed(started);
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
        if (job === started) {
          finish(started);
          failed(started);
        } else void deps.files.forget(started.files);
      },
    );
  };

  return {
    want(next) {
      if (disposed) return;
      latest = next;
      if (job && job.key === next?.key) return;
      if (retry !== next?.key) retry = null;
      if (job) cancel(job);
      if (!next || deps.has(next.key)) return;
      start(next);
    },
    setActive(on) {
      const back = on && !active;
      active = on;
      if (disposed || !on) return;
      if (job?.waiting) upload(job, job.waiting);
      else if (back && !job && retry && !deps.has(retry)) {
        const again = current(retry);
        retry = null;
        if (again) start(again, 2);
      }
    },
    dispose() {
      disposed = true;
      if (job) cancel(job);
    },
  };
}

/** The same credentials: every header the same. */
function sameHeaders(a: Record<string, string>, b: Record<string, string>): boolean {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((k) => a[k] === b[k]);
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

/**
 * The evictions for a new texture, in two steps: at most one older label goes before it is made (room for it to be
 * made at all), the rest only once it turned out usable. A picture the GPU refuses costs at most that one label; the
 * budget may be passed by the difference for the moment between the two steps.
 */
export function evictionPlan(
  kept: readonly { key: string; bytes: number }[],
  incoming: number,
  budget: number,
  keep: string | null,
): { before: string[]; after: string[] } {
  const all = evictFor(kept, incoming, budget, keep);
  return { before: all.slice(0, 1), after: all.slice(1) };
}
