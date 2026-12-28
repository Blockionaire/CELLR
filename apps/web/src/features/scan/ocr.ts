"use client";

import { LABEL_TEXT_LIMITS, labelLines, vintageFromLabel } from "@cellr/domain";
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
 * Gives the reader up for the rest of the visit: a read that ran out of time means this device (or this moment) is
 * too slow, and every later photo would only wait for nothing. The worker is terminated so it stops using the phone.
 */
function giveUp(worker: OcrWorker | null) {
  setStatus("failed");
  loading = null;
  // not waited for: stopping the worker must not hold the photo up
  void worker?.terminate().catch(() => {});
}

/** One read at a time on the one reader (a batch reads two photos at once): the next waits for the previous. */
let queue: Promise<unknown> = Promise.resolve();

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

/** The year of a line that is a year and nothing else ("2019"), read as the server reads it; otherwise null. */
export function loneYear(text: string, now: Date): number | null {
  const lines = labelLines(text);
  if (lines.length !== 1 || lines[0]!.length !== 1) return null;
  return vintageFromLabel(lines, null, now);
}

/** What the server would take as the vintage from this text (the same rule and the same limits). */
const vintageOf = (text: string, now: Date) => vintageFromLabel(labelLines(text), null, now);

/**
 * Lines, joined, within what the server reads (`LABEL_TEXT_LIMITS`), cut only between lines: the server cuts the
 * text at a number of characters and then keeps a number of non-empty lines, and a line it cut in two could lose the
 * second of two years. So nothing the phone sends is cut by the server, and what the phone settled is what it reads.
 */
export function withinLimits(lines: readonly string[]): string {
  return lines.slice(0, keptLines(lines)).join("\n");
}

/** How many of the lines, from the first, `withinLimits` keeps. */
export function keptLines(lines: readonly string[]): number {
  let chars = 0;
  let counted = 0;
  let kept = 0;
  for (const line of lines) {
    const next = chars + (kept > 0 ? 1 : 0) + line.length;
    const counts = labelLines(line).length > 0;
    if (next > LABEL_TEXT_LIMITS.chars || (counts && counted === LABEL_TEXT_LIMITS.lines)) break;
    kept++;
    chars = next;
    if (counts) counted++;
  }
  return kept;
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

const overlap = (a0: number, a1: number, b0: number, b1: number) =>
  Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));

/**
 * The line of the second read that is the same line as the first read's: the one that covers most of its height (at
 * least half) and overlaps it sideways. The neighbours the second read also returns are never it. Tesseract gives a
 * read restricted to a rectangle in the whole picture's coordinates, like the first read. None: no second reading.
 */
export function sameLine(lines: readonly ReadLine[], target: Bbox): ReadLine | null {
  const height = Math.max(1, target.y1 - target.y0);
  let best: ReadLine | null = null;
  let most = 0;
  for (const line of lines) {
    const tall = overlap(line.bbox.y0, line.bbox.y1, target.y0, target.y1);
    const wide = overlap(line.bbox.x0, line.bbox.x1, target.x0, target.x1);
    if (wide > 0 && tall >= height / 2 && tall > most) {
      best = line;
      most = tall;
    }
  }
  return best;
}

/**
 * What one line of the first read becomes after its second reading, in place. The second reading can only confirm
 * or doubt that line's year, never bring one:
 * - it reads the same year (also with words around it, "2019 France"): the line stays as it was;
 * - it reads another year: both readings, on that line ("2018 2019"), so the label has no year (the server takes a
 *   year only when exactly one distinct year is printed);
 * - it reads the year as a founding year ("Depuis 1985") or as two years: that reading, which gives no year either;
 * - no second reading, or nothing year-like in it: the line stays as it was (no doubt raised, as before).
 */
export function settleLine(first: string, again: string | null, now: Date): string {
  const year = loneYear(first, now);
  if (year === null || again === null) return first;
  const read = vintageOf(again, now);
  if (read === year) return first;
  if (read !== null) return `${first} ${read}`;
  const yearLike = labelLines(again)
    .flat()
    .some((t) => vintageFromLabel([[t]], null, now) !== null);
  return yearLike ? again : first;
}

/**
 * The text to send: the first read's lines, each lone year line settled by its second reading, within the server's
 * limits. Checked as a whole: the second readings may leave the year as the first read gives it, or leave no year,
 * nothing else. Anything else (it cannot happen by `settleLine`, but a rule that changes later must not slip
 * through) sends the first read's text unchanged.
 */
export function settledText(
  lines: readonly string[],
  again: ReadonlyMap<number, string | null>,
  now: Date,
): string {
  const first = withinLimits(lines);
  const settled = withinLimits(lines.map((l, i) => settleLine(l, again.get(i) ?? null, now)));
  const before = vintageOf(first, now);
  const after = vintageOf(settled, now);
  return after === null || after === before ? settled : first;
}

/** What a read has so far, kept outside it: the budget can end while a second look still runs. */
interface Progress {
  /** The text to send as it stands (null until the first read is done). */
  text: string | null;
  /** The budget ended: start nothing more. */
  stopped: boolean;
}

/**
 * One read of a shrunk photo: sparse, then a second look at each line that is a lone year (at most two), each only
 * while the budget still leaves at least as long as the first read took (a look reads a part of the photo, so it is
 * quicker). After the first read and after every look, `progress.text` holds the text to send: when the budget runs
 * out during a look, the photo goes on with that text (that line not settled: no doubt raised, as before the second
 * look existed), and the reader stays on. Every step runs on the one queued reader.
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
  if (!first.data.text.trim()) return null;
  const read = linesOf(first.data.blocks);
  // without the lines and where they are, the text as it came (cut between lines, like every text sent)
  const lines = read.length > 0 ? read.map((l) => l.text) : first.data.text.trim().split(/\r?\n/);
  const again = new Map<number, string | null>();
  progress.text = settledText(lines, again, today);
  // only lines the server reads: a year beyond its limits is not read, so it is not looked at either
  const shown = keptLines(lines);
  const years = read
    .map((line, i) => ({ line, i }))
    .filter(({ line, i }) => i < shown && loneYear(line.text, today) !== null)
    .slice(0, OCR.secondLooks);
  const firstMs = now() - started;
  if (years.length === 0) return progress.text;
  await worker.setParameters({ tessedit_pageseg_mode: modes.block });
  for (const { line, i } of years) {
    if (progress.stopped || left() < firstMs) break;
    const rectangle = aroundLine(line.bbox, image.width, image.height);
    const second = await worker.recognize(image, { rectangle }, { text: true, blocks: true });
    if (progress.stopped) break;
    again.set(i, sameLine(linesOf(second.data.blocks), line.bbox)?.text ?? null);
    progress.text = settledText(lines, again, today);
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
  const progress: Progress = { text: null, stopped: false };
  const work = (async (): Promise<string | null> => {
    const image = await shrink(photo);
    if (!image || read.dropped) return null;
    const job = queue.then(() => {
      if (read.dropped) return null;
      read.begun = true;
      return readOnce(worker, image, left, progress);
    });
    queue = job.catch(() => {});
    return await job;
  })();
  try {
    const text = await within(work, left());
    if (text !== "timeout") return { text, ms: elapsed() };
    read.dropped = true;
    progress.stopped = true;
    if (progress.text !== null) return { text: progress.text, ms: elapsed() };
    // Reading itself was too slow: stop trying for this visit. Still decoding or queued: just go on without text.
    if (read.begun) giveUp(worker);
    return { text: null, ms: elapsed() };
  } catch {
    read.dropped = true;
    progress.stopped = true;
    giveUp(worker);
    return { text: null, ms: elapsed() };
  }
}
