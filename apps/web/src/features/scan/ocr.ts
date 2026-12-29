"use client";

import { labelLines, vintageFromLabel } from "@cellr/domain";
import type { Bbox, Block, PSM, Rectangle, Worker as OcrWorker } from "tesseract.js";
import tesseractPackage from "tesseract.js/package.json";

/**
 * READING THE LABEL ON THE PHONE (Sprint S). Before a photo is sent, the phone tries to read the label's printed
 * text itself (tesseract.js: WebAssembly, in a Web Worker, no paid API, nothing leaves the phone but the text). The
 * server looks that text up in the catalogue; only an exact identity skips the vision model.
 *
 * Bounded on purpose:
 * - nothing is loaded until the scan screen asks (and not at all on "save data" connections or without WebAssembly);
 * - the files (≈1.1 MB WebAssembly core + 2.9 MB model, compressed) come from CELLR itself and are cached by the browser (the model
 *   in IndexedDB) after the first time;
 * - a photo waits at most `readBudgetMs` for the text (`loadWaitMs` for a reader still loading). Not ready, too slow,
 *   failed or empty: the photo is sent without text at once and read by the model exactly as before;
 * - a reader that failed to load, or a read that ran out of time, is not tried again during the visit.
 *
 * A year printed alone on its line is read twice (see `readOnce`): read sparse, a lone "2019" is sometimes misread as
 * another year ("2018"), and a wrong year is worse than none.
 */
export const OCR = {
  /** Where scripts/ocr-assets.mjs puts the files (versioned, so they can be cached for good). */
  base: `/ocr/${tesseractPackage.version}`,
  /** The longest a photo waits for its text (loading included), in milliseconds. */
  readBudgetMs: 2500,
  /** Of that, the longest it waits for a reader that is still loading (the next photo will have it). */
  loadWaitMs: 300,
  /** A load that takes longer than this is given up for the rest of the visit (a stuck network or worker). */
  loadGiveUpMs: 30_000,
  /** Text is read from a copy this size (long edge): enough for label lettering, quick to read. */
  edge: 1280,
  /** At most this many lone year lines of one photo are read a second time (each costs about half a read). */
  secondLooks: 2,
} as const;

/** What the phone read: the text (null = nothing usable) and how long it took. Null overall = not tried. */
export interface LabelTextReading {
  text: string | null;
  ms: number;
}

type Status = "idle" | "loading" | "ready" | "failed";
let status: Status = "idle";
/** Also shown as `<html data-ocr="…">`, for support and for the end-to-end tests to wait on. */
function setStatus(next: Status) {
  status = next;
  if (typeof document !== "undefined") document.documentElement.dataset.ocr = next;
}
let loading: Promise<OcrWorker | null> | null = null;
/** The page-segmentation modes used (tesseract.js's own values, known once it has loaded). */
let modes: { sparse: PSM; block: PSM } | null = null;

const now = () => (typeof performance === "undefined" ? Date.now() : performance.now());

/** WebAssembly SIMD (Safari 16.4+, recent Chrome/Firefox): the faster core. Same check as wasm-feature-detect. */
function simd(): boolean {
  try {
    return WebAssembly.validate(
      new Uint8Array([
        0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0,
        253, 15, 253, 98, 11,
      ]),
    );
  } catch {
    return false;
  }
}

/** Whether this browser can run it at all, and the person has not asked to save data. */
export function ocrSupported(): boolean {
  if (typeof window === "undefined") return false;
  if (typeof WebAssembly !== "object" || typeof Worker !== "function") return false;
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  return !connection?.saveData;
}

/** Starts loading the reader in the background (the scan screen calls this when it opens). Never throws. */
export function warmOcr(): Promise<OcrWorker | null> {
  // A reader that failed to load is not tried again during this visit: no scan pays for it twice.
  if (!ocrSupported() || status === "failed") return Promise.resolve(null);
  if (loading) return loading;
  setStatus("loading");
  const giveUp = setTimeout(() => {
    if (status === "loading") setStatus("failed");
  }, OCR.loadGiveUpMs);
  loading = (async () => {
    try {
      const { createWorker, OEM, PSM } = await import("tesseract.js");
      const worker = await createWorker("eng", OEM.LSTM_ONLY, {
        workerPath: `${OCR.base}/worker.min.js`,
        // the core's glue loads its .wasm from the same folder
        corePath: `${OCR.base}/tesseract-core-${simd() ? "simd-lstm" : "lstm"}.js`,
        langPath: OCR.base,
        gzip: true,
        // a same-origin worker file, not a blob: (stricter browsers and CSPs refuse those)
        workerBlobURL: false,
      });
      // Labels are sparse text in odd places: find whatever text there is, line by line (set before every read, as a
      // second look switches to reading a block).
      modes = { sparse: PSM.SPARSE_TEXT, block: PSM.SINGLE_BLOCK };
      if (ocrStatus() === "failed") {
        // given up meanwhile: do not keep a reader nobody will use
        await worker.terminate().catch(() => {});
        return null;
      }
      setStatus("ready");
      return worker;
    } catch {
      setStatus("failed");
      return null;
    } finally {
      clearTimeout(giveUp);
    }
  })();
  return loading;
}

/** For tests and the scan screen: whether the reader is loaded. */
export const ocrStatus = () => status;

/**
 * The reader's queue (one read at a time on the one reader; a batch reads two photos at once) with an end: when a read
 * runs out of time on it, the lane ends, its worker is stopped, and the photos waiting on it stop waiting (they go on
 * without text, and their pictures are let go). The next photo starts a fresh reader on a new lane.
 */
interface Lane {
  queue: Promise<unknown>;
  ended: boolean;
  /** The photos waiting for their turn, each until it has it (so nothing is kept per scan once it has run). */
  waiting: Set<() => void>;
  end: () => void;
}
function newLane(): Lane {
  const lane: Lane = {
    queue: Promise.resolve(),
    ended: false,
    waiting: new Set(),
    end: () => {
      lane.ended = true;
      for (const go of [...lane.waiting]) go();
    },
  };
  return lane;
}
let lane = newLane();

/** For tests: how many photos wait on the current lane (none once every read is done). */
export const waitingPhotos = () => lane.waiting.size;

/** A photo's turn on the lane: when the read before it is done, or at once when the lane ends. */
function turn(on: Lane): Promise<void> {
  return new Promise<void>((resolve) => {
    if (on.ended) return resolve();
    const go = () => {
      on.waiting.delete(go);
      resolve();
    };
    on.waiting.add(go);
    void on.queue.then(go, go);
  });
}

/**
 * Gives the reader up for the rest of the visit: a read that ran out of time means this device (or this moment) is
 * too slow, and every later photo would only wait for nothing. The worker is terminated so it stops using the phone.
 */
function giveUp(worker: OcrWorker | null) {
  setStatus("failed");
  loading = null;
  lane.end();
  lane = newLane();
  // not waited for: stopping the worker must not hold the photo up
  void worker?.terminate().catch(() => {});
}

/**
 * `work`, or "timeout" once `ms` have passed, whichever comes first. The timer is cleared either way, and a failure of
 * `work` that comes after the deadline is dropped (nobody is waiting for it any more).
 */
function within<T>(work: Promise<T>, ms: number): Promise<T | "timeout"> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<"timeout">((resolve) => {
    timer = setTimeout(() => resolve("timeout"), Math.max(0, ms));
  });
  work.catch(() => {});
  return Promise.race([work, deadline]).finally(() => clearTimeout(timer));
}

/** Decodes a picture: createImageBitmap where there is one, otherwise an <img> (older Safari). */
async function decode(photo: Blob): Promise<{ source: CanvasImageSource; w: number; h: number }> {
  if (typeof createImageBitmap === "function") {
    const bitmap = await createImageBitmap(photo);
    return { source: bitmap, w: bitmap.width, h: bitmap.height };
  }
  const url = URL.createObjectURL(photo);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return { source: img, w: img.naturalWidth, h: img.naturalHeight };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * A copy of the (prepared: already upright, re-encoded, no camera metadata) photo at most `OCR.edge` long; null when
 * the browser cannot decode it, and the photo then simply goes on without text.
 */
async function shrink(photo: Blob): Promise<HTMLCanvasElement | null> {
  try {
    const { source, w, h } = await decode(photo);
    const scale = Math.min(1, OCR.edge / Math.max(w, h));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    canvas.getContext("2d")?.drawImage(source, 0, 0, canvas.width, canvas.height);
    if ("close" in source && typeof source.close === "function") source.close();
    return canvas;
  } catch {
    return null;
  }
}

/** One line of a read, as tesseract.js returns it with `blocks: true`: its text and where it is. */
export interface ReadLine {
  text: string;
  bbox: Bbox;
}

/** Every line of a read, in reading order, trimmed. */
export function linesOf(blocks: readonly Block[] | null): ReadLine[] {
  return (blocks ?? []).flatMap((b) =>
    b.paragraphs.flatMap((p) => p.lines.map((l) => ({ text: l.text.trim(), bbox: l.bbox }))),
  );
}

/** The year of a line that is a year and nothing else ("2019"), read as the server reads a year; otherwise null. */
export function loneYear(text: string, now: Date): number | null {
  const lines = labelLines(text);
  if (lines.length !== 1 || lines[0]!.length !== 1) return null;
  return vintageFromLabel(lines, null, now);
}

/**
 * Where to read such a line again: the line with its neighbours (three line heights above and below, eight to either
 * side), within the picture. The neighbours are the point: read as a block with the lines around it, the lettering's
 * size is judged from all of them. The line on its own (or the whole photo read sparse again) repeats the same mistake.
 */
export function aroundLine(bbox: Bbox, width: number, height: number): Rectangle {
  const h = Math.max(1, bbox.y1 - bbox.y0);
  const left = Math.max(0, Math.round(bbox.x0 - 8 * h));
  const top = Math.max(0, Math.round(bbox.y0 - 3 * h));
  return {
    left,
    top,
    width: Math.max(1, Math.min(width, Math.round(bbox.x1 + 8 * h)) - left),
    height: Math.max(1, Math.min(height, Math.round(bbox.y1 + 3 * h)) - top),
  };
}

/** How much of a line's own extent another covers, in one direction (0 to 1). */
const covered = (a0: number, a1: number, b0: number, b1: number) =>
  Math.max(0, Math.min(a1, b1) - Math.max(a0, b0)) / Math.max(1, a1 - a0);

/** Lines this much on top of each other, in both directions, are one line. */
export const SAME_LINE = 0.6;

/**
 * The line of the second read that is the first read's line: covering most of its height and most of its width, and
 * most of its own height lying on it. Tesseract gives a read restricted to a rectangle in the whole picture's
 * coordinates, like the first read. None, or two that qualify: no evidence, and the line stays as it was.
 */
export function sameLine(lines: readonly ReadLine[], target: Bbox): ReadLine | null {
  const found = lines.filter(
    (l) =>
      covered(target.y0, target.y1, l.bbox.y0, l.bbox.y1) >= SAME_LINE &&
      covered(l.bbox.y0, l.bbox.y1, target.y0, target.y1) >= SAME_LINE &&
      covered(target.x0, target.x1, l.bbox.x0, l.bbox.x1) >= SAME_LINE,
  );
  return found.length === 1 ? found[0]! : null;
}

/**
 * Whether the second reading doubts the first read's year: it reads another year, or the year as a founding year
 * ("Depuis 1985") or as two years. The same year (also "2019 France"), nothing year-like, or no second reading: no
 * doubt, and the year stays as the first read gave it.
 */
export function doubts(year: number, again: string | null, now: Date): boolean {
  if (again === null) return false;
  const read = vintageFromLabel(labelLines(again), null, now);
  if (read !== null) return read !== year;
  return labelLines(again)
    .flat()
    .some((t) => vintageFromLabel([[t]], null, now) !== null);
}

/**
 * What a doubted year is replaced with: four characters, as many as the year's digits, so the text keeps its length
 * and its lines and every limit of the server falls exactly where it falls without the second look. "0000" is a word
 * to the server, but not a year (a year starts with 19 or 20), not a filler beside a wine's name, and no wine's name:
 * the line no longer gives a year, and no other year can come from it.
 */
export const BLANK_YEAR = "0000";

/**
 * Where a line of the read is in the text: the row of the `nth` line whose content is that line (lines that read the
 * same are told apart by their order), or -1. Found in the first read's text, before anything is blanked.
 */
export function rowOf(text: string, line: string, nth: number): number {
  const rows = text.split("\n");
  let seen = 0;
  for (let i = 0; i < rows.length; i++) if (rows[i]!.trim() === line && seen++ === nth) return i;
  return -1;
}

/** The text with the year on row `row` blanked; otherwise unchanged, character for character. */
export function blankYear(text: string, row: number): string {
  const rows = text.split("\n");
  if (row < 0 || row >= rows.length) return text;
  rows[row] = rows[row]!.replace(/(19|20)\d\d/, BLANK_YEAR);
  return rows.join("\n");
}

/**
 * Stops a reader whose second look ran out of time and leaves room for a new one: unlike `giveUp`, the reading itself
 * works on this device, so the next photo loads a fresh reader (warm, from the browser's cache) and reads as usual.
 */
function replace(worker: OcrWorker) {
  lane.end();
  lane = newLane();
  loading = null;
  setStatus("idle");
  void worker.terminate().catch(() => {});
}

/** What a read has so far, kept outside it: the budget can end while a second look still runs. */
interface Progress {
  /** The text to send as it stands (null until the first read is done). */
  text: string | null;
  /** The first read is done; what runs now is a second look. */
  looking: boolean;
  /** The budget ended: start nothing more. */
  stopped: boolean;
  /** A second look failed: the reader is replaced once this photo has its text. */
  broken: boolean;
}

/**
 * One read of a shrunk photo: sparse, then a second look at each line that is a year and nothing else (at most two),
 * each only while the budget still leaves at least as long as the first read took (a look reads a part of the photo,
 * so it is quicker). A look that doubts its line's year blanks that year in the first read's text; nothing is ever
 * added. `progress.text` always holds the text to send: when the budget ends during a look, the photo goes on with it
 * (that line not settled: no doubt raised, as before the second look existed). Every step runs on the one reader.
 */
async function readOnce(
  worker: OcrWorker,
  image: HTMLCanvasElement,
  left: () => number,
  progress: Progress,
): Promise<string | null> {
  if (!modes) return null;
  const started = now();
  const today = new Date();
  await worker.setParameters({ tessedit_pageseg_mode: modes.sparse });
  const first = await worker.recognize(image, {}, { text: true, blocks: true });
  const text = first.data.text.trim();
  if (!text) return null;
  progress.text = text;
  progress.looking = true;
  const firstMs = now() - started;
  const read = linesOf(first.data.blocks);
  const years = read
    .map((line, i) => ({
      line,
      year: loneYear(line.text, today),
      row: rowOf(text, line.text, read.slice(0, i).filter((l) => l.text === line.text).length),
    }))
    .filter((c): c is typeof c & { year: number } => c.year !== null)
    .slice(0, OCR.secondLooks);
  if (years.length === 0) return text;
  try {
    await worker.setParameters({ tessedit_pageseg_mode: modes.block });
    for (const { line, year, row } of years) {
      if (progress.stopped || left() < firstMs) break;
      const rectangle = aroundLine(line.bbox, image.width, image.height);
      const second = await worker.recognize(image, { rectangle }, { text: true, blocks: true });
      if (progress.stopped) break;
      const again = sameLine(linesOf(second.data.blocks), line.bbox)?.text ?? null;
      if (doubts(year, again, today)) progress.text = blankYear(progress.text!, row);
    }
  } catch {
    // a second look that fails is treated like one that ran out of time: the text as it stands goes (that line
    // unsettled), and the reader, which may be broken, is replaced
    progress.broken = true;
  }
  return progress.text;
}

/**
 * Reads the label text of a (prepared) photo within the budget. Null when the reader cannot run here at all;
 * otherwise the text (or null when not ready in time, failed or empty) and how long it took.
 */
export async function readLabelText(
  photo: Blob,
  budgetMs: number = OCR.readBudgetMs,
): Promise<LabelTextReading | null> {
  if (!ocrSupported()) return null;
  if (status === "failed") return null;
  const started = now();
  const left = () => budgetMs - (now() - started);
  const elapsed = () => Math.round(now() - started);
  // A reader still loading is waited for only briefly: this photo goes on without it, the next one will have it.
  const wait = status === "ready" ? left() : Math.min(left(), OCR.loadWaitMs);
  const worker = await within(warmOcr(), wait);
  if (worker === "timeout" || worker === null) return { text: null, ms: elapsed() };

  // Everything from here (decoding the photo, waiting behind another photo, reading) runs inside the one budget. When
  // the budget ends first, the photo goes on without text and whatever is still running finishes unseen: a decode
  // that completes late queues nothing, a read that never started never starts. A budget that ends during a second
  // look keeps the first read's text: the reading itself worked, only the extra check did not finish.
  const read = { dropped: false, begun: false };
  const progress: Progress = { text: null, looking: false, stopped: false, broken: false };
  const on = lane;
  let picture: HTMLCanvasElement | null = null;
  const work = (async (): Promise<string | null> => {
    const image = await shrink(photo);
    if (!image || read.dropped) return null;
    picture = image;
    const job = turn(on).then(() => {
      if (read.dropped || on.ended) return null;
      read.begun = true;
      return readOnce(worker, image, left, progress);
    });
    on.queue = job.catch(() => {});
    return await job;
  })();
  const done = (text: string | null) => {
    read.dropped = true;
    progress.stopped = true;
    // the picture is not needed any more, however long a read still holds on to it
    if (picture) picture.width = picture.height = 0;
    return { text, ms: elapsed() };
  };
  try {
    const text = await within(work, left());
    if (text !== "timeout") {
      if (progress.broken && on === lane) replace(worker);
      return done(text);
    }
    if (progress.looking) {
      // only the second look was too slow: stop that reader (a look that never ends would hold every later photo
      // up), and send the first read's text
      if (on === lane) replace(worker);
      return done(progress.text);
    }
    // Reading itself was too slow: stop trying for this visit. Still decoding or queued: just go on without text.
    if (read.begun) giveUp(worker);
    return done(null);
  } catch {
    // the first read failed (a second look that fails is caught where it runs, and keeps the first read's text)
    if (progress.looking) {
      if (on === lane) replace(worker);
      return done(progress.text);
    }
    giveUp(worker);
    return done(null);
  }
}
