import { BOTTLE_PHOTO_LIMITS, IMAGE_LIMITS } from "@cellr/domain";

/**
 * A quick look at a bottle photo on the device, before it is kept: is it sharp, lit, upright and whole? What it finds
 * is ADVICE beside the photo ("looks a bit blurry — retake?"): the person can always keep the photo, and the CELLR
 * team still looks at every contribution.
 *
 * One finding is not advice but a fact: "small". A photo that, once made ready for sending, is under the server's
 * smallest size will be refused there together with the whole contribution, so the picker does not take it
 * (`tooSmallToSend`). That is arithmetic on the photo's size, not a statistic, and cannot be wrong.
 *
 * Cheap by construction: the photo is drawn once onto two canvases of at most 256 px (the whole frame, and its
 * middle half for sharpness), read back once, and a few passes are made over at most 65,536 grey values. It runs once
 * per chosen photo, when it is chosen, never in a loop. Where a canvas or a decoder is missing, there is
 * simply no advice.
 *
 * What it cannot do: it does not know what a bottle is. Every check is a statistic over pixels, with thresholds set
 * on synthetic pictures (photo-quality.test.ts), not tuned on a set of real bottle photos. Each check below says what
 * it misses and when it can be wrong. All of them err towards saying nothing.
 */

/** A picture as a canvas gives it: RGBA, row by row. */
export interface Pixels {
  data: ArrayLike<number>;
  width: number;
  height: number;
}

/** In the order they matter to the person: the first one is the advice shown. */
export const QUALITY_ISSUES = [
  "small",
  "landscape",
  "dark",
  "bright",
  "cutTop",
  "cutBottom",
  "blurry",
] as const;
export type QualityIssue = (typeof QUALITY_ISSUES)[number];

export interface PhotoQuality {
  issues: QualityIssue[];
  /** The numbers behind them (tests, and tuning later). */
  metrics: {
    mean: number;
    p90: number;
    centreClipped: number;
    contrast: number;
    laplacianVariance: number;
  };
}

export const QUALITY = {
  /** The longest side of the canvases looked at. */
  edge: 256,
  /** Wider than tall by more than this factor: the phone was held sideways. Squares are fine. */
  landscapeRatio: 1.1,
  /** Dark: the average is low AND almost nothing in the frame is bright (a dark bottle on a light wall is fine). */
  darkMean: 50,
  darkP90: 110,
  /** Bright: at least this share of the middle of the frame (where the bottle is) is pure white, or all of it is pale. */
  clipLevel: 250,
  centreClipped: 0.5,
  brightMean: 238,
  /** Sharpness is judged only when the picture has some contrast at all (variance of the grey values). */
  minContrast: 150,
  /** Blurry: the Laplacian's variance is low in itself AND low for the contrast the picture has. */
  blurVariance: 40,
  blurRatio: 0.012,
  /** The share of the height looked at along the top and the bottom edge. */
  band: 0.04,
  /** Cut off: the middle of an edge differs this much from its two ends, which are plain and alike. */
  cutContrast: 45,
  cutSidesAlike: 18,
  cutSidesPlain: 20,
} as const;

/** The size a picture is reduced to: its longest side at most `edge`, never enlarged, at least 1 px. */
export function reducedSize(width: number, height: number, edge: number = QUALITY.edge) {
  const scale = Math.min(1, edge / Math.max(width, height, 1));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/**
 * The size a photo has when it is sent: `preparePhoto` (lib/photo.ts) reduces it so its longest side is at most
 * IMAGE_LIMITS.photoEdge, with this same rounding, and never enlarges it. This is the size the server judges.
 */
export const preparedSize = (width: number, height: number) =>
  reducedSize(width, height, IMAGE_LIMITS.photoEdge);

/**
 * Whether the server would refuse this photo for its size: the shorter side of what is sent is under
 * BOTTLE_PHOTO_LIMITS.minEdge. Two ways to get there: a picture that is simply small (a thumbnail saved from a
 * message), or one so elongated that reducing its long side to the limit leaves the short side too narrow (a
 * panorama: beyond 4 to 1 with today's limits). A photo from a phone's camera is neither: at 4:3, 16:9 or 21:9 its
 * short side is 1200, 900 or 686 px when sent.
 */
export function tooSmallToSend(source: { width: number; height: number }): boolean {
  const sent = preparedSize(source.width, source.height);
  return Math.min(sent.width, sent.height) < BOTTLE_PHOTO_LIMITS.minEdge;
}

/** Grey values (0–255, Rec. 601 luma) of an RGBA picture. */
export function luminance({ data, width, height }: Pixels): Float32Array {
  const grey = new Float32Array(width * height);
  for (let i = 0, p = 0; i < grey.length; i++, p += 4)
    grey[i] = 0.299 * data[p]! + 0.587 * data[p + 1]! + 0.114 * data[p + 2]!;
  return grey;
}

const meanOf = (values: ArrayLike<number>, from = 0, to = values.length) => {
  let sum = 0;
  for (let i = from; i < to; i++) sum += values[i]!;
  return to > from ? sum / (to - from) : 0;
};

/** Mean and standard deviation of a rectangle of a grey picture (x1 and y1 exclusive). */
function region(grey: Float32Array, width: number, x0: number, x1: number, y0: number, y1: number) {
  let n = 0;
  let sum = 0;
  let squares = 0;
  for (let y = y0; y < y1; y++)
    for (let x = x0; x < x1; x++) {
      const v = grey[y * width + x]!;
      n += 1;
      sum += v;
      squares += v * v;
    }
  if (n === 0) return { mean: 0, deviation: 0 };
  const mean = sum / n;
  return { mean, deviation: Math.sqrt(Math.max(0, squares / n - mean * mean)) };
}

/**
 * Exposure: the average grey value, the level 90% of the pixels stay under, and the share of the MIDDLE of the frame
 * (the middle 30% of the width, 60% of the height: where a centred bottle and its label are) that is pure white.
 *
 * Misses: a bottle that is too dark in front of a bright window (the frame as a whole is bright enough); a blown-out
 * label on a bottle held off-centre. Can be wrong: a night-time photo that is meant to be dark; a white label that
 * fills the middle of the frame and is correctly near-white.
 */
export function exposure(grey: Float32Array, width: number, height: number) {
  const histogram = new Uint32Array(256);
  let sum = 0;
  for (let i = 0; i < grey.length; i++) {
    const v = grey[i]!;
    sum += v;
    histogram[Math.max(0, Math.min(255, Math.round(v)))]! += 1;
  }
  let p90 = 255;
  for (let level = 0, seen = 0; level < 256; level++) {
    seen += histogram[level]!;
    if (seen >= grey.length * 0.9) {
      p90 = level;
      break;
    }
  }
  const x0 = Math.floor(width * 0.35);
  const x1 = Math.max(x0 + 1, Math.ceil(width * 0.65));
  const y0 = Math.floor(height * 0.2);
  const y1 = Math.max(y0 + 1, Math.ceil(height * 0.8));
  let clipped = 0;
  let n = 0;
  for (let y = y0; y < y1 && y < height; y++)
    for (let x = x0; x < x1 && x < width; x++) {
      n += 1;
      if (grey[y * width + x]! >= QUALITY.clipLevel) clipped += 1;
    }
  return {
    mean: grey.length ? sum / grey.length : 0,
    p90,
    centreClipped: n ? clipped / n : 0,
  };
}

/**
 * Sharpness: the variance of a 4-neighbour Laplacian (how much each pixel differs from its neighbours), with the
 * picture's contrast (variance of the grey values) to compare it to. A sharp picture has crisp edges and a high
 * Laplacian variance; blur flattens it while the contrast stays.
 *
 * Misses: mild blur. The picture looked at is a strong reduction of the photo (a 12-megapixel photo's middle half
 * becomes 256 px: about eight photo pixels per pixel), so only blur wider than that survives: a clear shake or a
 * missed focus, not a slightly soft label. Can be wrong: a smooth, unlabelled bottle against a smooth wall has few
 * edges even when sharp (which is why a low value alone is not enough: it must also be low for the contrast).
 */
export function sharpness(grey: Float32Array, width: number, height: number) {
  const contrast = (() => {
    const mean = meanOf(grey);
    let squares = 0;
    for (let i = 0; i < grey.length; i++) squares += (grey[i]! - mean) ** 2;
    return grey.length ? squares / grey.length : 0;
  })();
  if (width < 3 || height < 3) return { laplacianVariance: 0, contrast };
  let n = 0;
  let sum = 0;
  let squares = 0;
  for (let y = 1; y < height - 1; y++)
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      const v = grey[i - 1]! + grey[i + 1]! + grey[i - width]! + grey[i + width]! - 4 * grey[i]!;
      n += 1;
      sum += v;
      squares += v * v;
    }
  const mean = sum / n;
  return { laplacianVariance: Math.max(0, squares / n - mean * mean), contrast };
}

/**
 * Is something in the middle of the frame touching the top or the bottom edge? Looks at a thin band along the edge:
 * when its two ends are plain and alike (background) and its middle is clearly different, something centred runs out
 * of the picture there: most likely the neck or the base of the bottle.
 *
 * Deliberately conservative. Misses: any photo with a busy or uneven background (the ends are not plain: no verdict);
 * a bottle about as light as the wall behind it; a bottle so close that it fills the width of the frame; a bottle off
 * to one side. Can be wrong: a lamp, a reflection or a shadow in the middle of an edge; a table edge that only
 * crosses the middle. It cannot tell "cut off" from "exactly touching the edge", which deserves the same advice.
 */
export function edgeContact(grey: Float32Array, width: number, height: number) {
  const rows = Math.max(2, Math.round(height * QUALITY.band));
  if (width < 10 || height < rows * 4) return { top: false, bottom: false };
  const side = Math.max(1, Math.floor(width * 0.2));
  const mid0 = Math.floor(width * 0.4);
  const mid1 = Math.max(mid0 + 1, Math.ceil(width * 0.6));
  const touches = (y0: number, y1: number) => {
    const left = region(grey, width, 0, side, y0, y1);
    const right = region(grey, width, width - side, width, y0, y1);
    const middle = region(grey, width, mid0, mid1, y0, y1);
    return (
      Math.abs(left.mean - right.mean) <= QUALITY.cutSidesAlike &&
      left.deviation <= QUALITY.cutSidesPlain &&
      right.deviation <= QUALITY.cutSidesPlain &&
      Math.abs(middle.mean - (left.mean + right.mean) / 2) >= QUALITY.cutContrast
    );
  };
  return { top: touches(0, rows), bottom: touches(height - rows, height) };
}

/**
 * Everything together. `frame`: the whole photo, reduced. `detail`: its middle, reduced less (sharpness is judged
 * there; the frame is used when it is missing). `source`: the photo's real size, upright.
 *
 * "small" is the one issue the server also judges (`tooSmallToSend`); the picker refuses such a photo.
 */
export function assessPhoto(input: {
  frame: Pixels;
  detail?: Pixels | undefined;
  source: { width: number; height: number };
}): PhotoQuality {
  const { frame, source } = input;
  const detail = input.detail ?? frame;
  const grey = luminance(frame);
  const light = exposure(grey, frame.width, frame.height);
  const sharp = sharpness(luminance(detail), detail.width, detail.height);
  const edges = edgeContact(grey, frame.width, frame.height);

  const found = new Set<QualityIssue>();
  if (tooSmallToSend(source)) found.add("small");
  if (source.width > source.height * QUALITY.landscapeRatio) found.add("landscape");
  const dark = light.mean < QUALITY.darkMean && light.p90 < QUALITY.darkP90;
  if (dark) found.add("dark");
  else if (light.centreClipped >= QUALITY.centreClipped || light.mean >= QUALITY.brightMean)
    found.add("bright");
  if (edges.top) found.add("cutTop");
  if (edges.bottom) found.add("cutBottom");
  // a dark picture is mostly noise and a flat one has nothing to measure: no word on sharpness for either
  if (
    !dark &&
    sharp.contrast >= QUALITY.minContrast &&
    sharp.laplacianVariance < QUALITY.blurVariance &&
    sharp.laplacianVariance < sharp.contrast * QUALITY.blurRatio
  )
    found.add("blurry");

  return {
    issues: QUALITY_ISSUES.filter((issue) => found.has(issue)),
    metrics: { ...light, ...sharp },
  };
}

/** The one piece of advice to show for a photo, or none. */
export const mainIssue = (quality: PhotoQuality | null | undefined): QualityIssue | null =>
  quality?.issues[0] ?? null;

// ---- In the browser ---------------------------------------------------------------------------------------------

type Opened = { image: CanvasImageSource; width: number; height: number; close: () => void };

/** The file as a picture, upright (the same two ways as lib/photo.ts). Null when it cannot be opened here. */
async function open(file: Blob): Promise<Opened | null> {
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    return {
      image: bitmap,
      width: bitmap.width,
      height: bitmap.height,
      close: () => bitmap.close(),
    };
  } catch {
    // older browsers: an <img> turns the picture itself
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    await img.decode();
    return { image: img, width: img.naturalWidth, height: img.naturalHeight, close: () => {} };
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** A rectangle of the picture, reduced onto a small canvas and read back. */
function read(
  source: Opened,
  from: { x: number; y: number; width: number; height: number },
): Pixels | null {
  const size = reducedSize(from.width, from.height);
  const canvas = document.createElement("canvas");
  canvas.width = size.width;
  canvas.height = size.height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, size.width, size.height);
  ctx.drawImage(
    source.image,
    from.x,
    from.y,
    from.width,
    from.height,
    0,
    0,
    size.width,
    size.height,
  );
  const { data } = ctx.getImageData(0, 0, size.width, size.height);
  // let the canvas go at once: old phones keep few of them
  canvas.width = 0;
  canvas.height = 0;
  return { data, width: size.width, height: size.height };
}

/**
 * Some browsers (a strict anti-fingerprinting setting) hand back blank or scrambled pixels when a canvas is read.
 * Advice from those would be nonsense ("washed out" for every photo), so a known black square is read back first.
 */
let readable: boolean | null = null;
function canvasReadable(): boolean {
  if (readable !== null) return readable;
  try {
    const canvas = document.createElement("canvas");
    canvas.width = 2;
    canvas.height = 2;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return (readable = false);
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, 2, 2);
    const [r = 255, g = 255, b = 255, a = 0] = ctx.getImageData(0, 0, 1, 1).data;
    readable = r < 8 && g < 8 && b < 8 && a === 255;
  } catch {
    readable = false;
  }
  return readable;
}

/**
 * Looks at a chosen photo. Null whenever that is not possible (no canvas, a format the browser cannot open, a
 * privacy setting that blocks reading a canvas back, the server): then there is no advice, and nothing else changes.
 * Never throws.
 */
export async function inspectPhoto(file: Blob): Promise<PhotoQuality | null> {
  if (typeof document === "undefined" || !canvasReadable()) return null;
  let source: Opened | null = null;
  try {
    source = await open(file);
    if (!source || source.width < 1 || source.height < 1) return null;
    const frame = read(source, { x: 0, y: 0, width: source.width, height: source.height });
    if (!frame) return null;
    const detail = read(source, {
      x: source.width / 4,
      y: source.height / 4,
      width: source.width / 2,
      height: source.height / 2,
    });
    return assessPhoto({
      frame,
      detail: detail ?? undefined,
      source: { width: source.width, height: source.height },
    });
  } catch {
    return null;
  } finally {
    source?.close();
  }
}
