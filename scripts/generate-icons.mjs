// Derives every brand asset from the one source logo (brand/cellr-logo.png), so nothing drifts.
// Output is committed: `pnpm icons` to regenerate.
//   apps/web/public/brand/logo-lockup.png  glass + lettering, burgundy on transparent (used as a CSS mask, so it can take any theme colour)
//   apps/web/public/brand/logo-mark.png    the glass alone
//   apps/web/public/icons/*                home-screen / favicon icons: the glass in burgundy on ivory
//   apps/web/public/icons/admin/*          the CELLR Admin home-screen app: the same glass, ivory on burgundy, framed
//   apps/mobile-expo/assets/*              the iPhone app: its icon (light, dark, tinted), the splash screen's glass and
//                                          the wine that fills it while something loads
// The artwork stays inside the central 80% — the "safe zone" Android's maskable icons may crop to.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const source = path.join(root, "brand/cellr-logo.png");
const brandOut = path.join(root, "apps/web/public/brand");
const iconOut = path.join(root, "apps/web/public/icons");
fs.mkdirSync(brandOut, { recursive: true });
fs.mkdirSync(iconOut, { recursive: true });

const IVORY = { r: 246, g: 242, b: 234 }; // --canvas, light

// ---- 1. Ink coverage: how much of the burgundy is on each pixel (0..1) --------------------------------
const { data, info } = await sharp(source)
  .removeAlpha()
  .raw()
  .toBuffer({ resolveWithObject: true });
const { width: W, height: H, channels: C } = info;
const px = (x, y, k) => data[(y * W + x) * C + k];
// Paper and ink colours, measured from the file itself (paper = the corner, ink = the solid core of the strokes).
const paper = [0, 1, 2].map((k) => px(4, 4, k));
let inkSum = [0, 0, 0];
let inkN = 0;
for (let i = 0; i < data.length; i += C) {
  if (data[i] < 150) {
    inkSum = inkSum.map((s, k) => s + data[i + k]);
    inkN++;
  }
}
const ink = inkSum.map((s) => Math.round(s / inkN));
const coverage = new Float32Array(W * H);
for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    // Green carries the most contrast between cream paper and burgundy ink.
    const c = (paper[1] - px(x, y, 1)) / (paper[1] - ink[1]);
    coverage[y * W + x] = Math.min(1, Math.max(0, c));
  }
}

// ---- 2. Crop helpers ---------------------------------------------------------------------------------
function bounds(y0, y1) {
  let minx = W,
    maxx = -1,
    miny = H,
    maxy = -1;
  for (let y = y0; y < y1; y++)
    for (let x = 0; x < W; x++)
      if (coverage[y * W + x] > 0.12) {
        minx = Math.min(minx, x);
        maxx = Math.max(maxx, x);
        miny = Math.min(miny, y);
        maxy = Math.max(maxy, y);
      }
  return { left: minx, top: miny, width: maxx - minx + 1, height: maxy - miny + 1 };
}
// The empty band between the glass and the lettering splits the file in two.
const rowInk = Array.from({ length: H }, (_, y) => {
  let n = 0;
  for (let x = 0; x < W; x++) if (coverage[y * W + x] > 0.12) n++;
  return n;
});
const all = bounds(0, H);
let split = -1;
for (let y = Math.floor(all.top + all.height * 0.6); y < all.top + all.height; y++) {
  if (rowInk[y] === 0) {
    split = y;
    break;
  }
}
if (split < 0) throw new Error("Could not find the gap between the glass and the lettering");
const mark = bounds(0, split);

/**
 * Burgundy (or another colour) RGBA, transparent paper, for a region, as a PNG buffer.
 *
 * `levels` is for the two files the app loads on every page as a CSS mask (ui/logo.tsx): only their coverage is
 * used, and a quarter of their pixels are a soft edge, so 248 different coverages cost 97 KB for the lockup. With
 * 16 steps of coverage it is a 16-colour indexed PNG of about 12 KB; drawn at the largest size the app uses (120 CSS
 * px high on a 3x screen) no pixel differs by more than 8 in 255 (Redesign 2.0 phase 2b, performance register P5).
 * The icons below are made from the full-precision mark, as before.
 */
function ink_png(box, colour = ink, levels = 0) {
  const out = Buffer.alloc(box.width * box.height * 4);
  const step = levels ? 255 / (levels - 1) : 1;
  for (let y = 0; y < box.height; y++) {
    for (let x = 0; x < box.width; x++) {
      const o = (y * box.width + x) * 4;
      out[o] = colour[0];
      out[o + 1] = colour[1];
      out[o + 2] = colour[2];
      const alpha = Math.round(coverage[(box.top + y) * W + box.left + x] * 255);
      out[o + 3] = levels ? Math.round(Math.round(alpha / step) * step) : alpha;
    }
  }
  return sharp(out, { raw: { width: box.width, height: box.height, channels: 4 } }).png(
    levels
      ? { palette: true, colours: levels, dither: 0, effort: 10, compressionLevel: 9 }
      : { compressionLevel: 9 },
  );
}

const MASK_LEVELS = 16;
await ink_png(all, ink, MASK_LEVELS).toFile(path.join(brandOut, "logo-lockup.png"));
await ink_png(mark, ink, MASK_LEVELS).toFile(path.join(brandOut, "logo-mark.png"));
console.log(
  `ink rgb(${ink}) · lockup ${all.width}×${all.height} · mark ${mark.width}×${mark.height}`,
);

// ---- 3. Icons: the glass, burgundy on ivory ------------------------------------------------------------------
const markPng = await ink_png(mark).toBuffer();
async function icon(size, fill, name) {
  const h = Math.round(size * fill);
  const resized = await sharp(markPng).resize({ height: h }).toBuffer();
  const meta = await sharp(resized).metadata();
  return sharp({ create: { width: size, height: size, channels: 3, background: IVORY } })
    .composite([
      {
        input: resized,
        left: Math.round((size - meta.width) / 2),
        top: Math.round((size - h) / 2),
      },
    ])
    .png({ compressionLevel: 9 })
    .toFile(path.join(iconOut, name));
}
await Promise.all([
  icon(192, 0.66, "icon-192.png"),
  icon(512, 0.66, "icon-512.png"),
  icon(512, 0.62, "icon-maskable-512.png"), // inside the maskable safe zone
  icon(180, 0.66, "apple-touch-icon.png"),
  icon(32, 0.88, "icon-32.png"),
]);
// The SVG favicon wraps the same artwork (browsers that prefer SVG get an identical picture).
const png512 = fs.readFileSync(path.join(iconOut, "icon-512.png")).toString("base64");
fs.writeFileSync(
  path.join(iconOut, "icon.svg"),
  `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512"><image width="512" height="512" href="data:image/png;base64,${png512}"/></svg>\n`,
);

// ---- 4. CELLR Admin: the same glass, ivory on burgundy, inside a thin ivory frame ---------------------------
// Recognisably CELLR, and told apart from the app at a glance on a home screen. The frame stays inside the central
// 80% so a maskable crop keeps it.
const adminOut = path.join(iconOut, "admin");
fs.mkdirSync(adminOut, { recursive: true });
const ivoryMark = await ink_png(mark, [IVORY.r, IVORY.g, IVORY.b]).toBuffer();
async function adminIcon(size, fill, inset, name) {
  const h = Math.round(size * fill);
  const resized = await sharp(ivoryMark).resize({ height: h }).toBuffer();
  const meta = await sharp(resized).metadata();
  const at = Math.round(size * inset);
  const side = size - 2 * at;
  const stroke = Math.max(1, Math.round(size * 0.014));
  const frame = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"><rect x="${at + stroke / 2}" y="${at + stroke / 2}" width="${side - stroke}" height="${side - stroke}" rx="${Math.round(side * 0.2)}" fill="none" stroke="rgb(${IVORY.r},${IVORY.g},${IVORY.b})" stroke-opacity="0.85" stroke-width="${stroke}"/></svg>`,
  );
  return sharp({
    create: {
      width: size,
      height: size,
      channels: 3,
      background: { r: ink[0], g: ink[1], b: ink[2] },
    },
  })
    .composite([
      ...(inset > 0 ? [{ input: frame, left: 0, top: 0 }] : []),
      {
        input: resized,
        left: Math.round((size - meta.width) / 2),
        top: Math.round((size - h) / 2),
      },
    ])
    .png({ compressionLevel: 9 })
    .toFile(path.join(adminOut, name));
}
await Promise.all([
  adminIcon(192, 0.56, 0.1, "icon-192.png"),
  adminIcon(512, 0.56, 0.1, "icon-512.png"),
  adminIcon(512, 0.5, 0.13, "icon-maskable-512.png"), // frame and glass inside the maskable safe zone
  adminIcon(180, 0.56, 0.1, "apple-touch-icon.png"),
  adminIcon(32, 0.82, 0, "icon-32.png"), // too small for a frame: the inverted colours carry it
]);

// ---- 5. The iPhone app (apps/mobile-expo/app.config.ts) ---------------------------------------------------------
// One 1024 × 1024 PNG per appearance, square, opaque, no rounded corners (iOS rounds them): Expo's app icon guide
// (https://docs.expo.dev/develop/user-interface/app-icons/). Light is the web's home-screen icon at full size; dark
// is the glass in Noir's logo colour on Noir's canvas, as the web draws the logo in dark mode (ui/logo.tsx, --logo);
// tinted is the glass in white on black, which iOS colours with the person's tint. The splash screen shows the glass
// alone on the canvas of each appearance (the plugin's backgroundColor), so its two files are transparent.
const appOut = path.join(root, "apps/mobile-expo/assets");
fs.mkdirSync(appOut, { recursive: true });
const NOIR_CANVAS = { r: 14, g: 9, b: 11 }; // --canvas, dark
const NOIR_LOGO = [243, 238, 230]; // --logo, dark
async function appIcon(colour, background, name) {
  const size = 1024;
  const h = Math.round(size * 0.66);
  const art = await sharp(await ink_png(mark, colour).toBuffer())
    .resize({ height: h })
    .toBuffer();
  const meta = await sharp(art).metadata();
  const drawn = await sharp({ create: { width: size, height: size, channels: 3, background } })
    .composite([
      { input: art, left: Math.round((size - meta.width) / 2), top: Math.round((size - h) / 2) },
    ])
    .png()
    .toBuffer();
  // App Store Connect refuses an icon with an alpha channel: flattened onto its background, then dropped.
  return sharp(drawn)
    .flatten({ background })
    .removeAlpha()
    .png({ compressionLevel: 9 })
    .toFile(path.join(appOut, name));
}
async function splash(colour, name) {
  return sharp(await ink_png(mark, colour).toBuffer())
    .resize({ height: 600 })
    .png({ compressionLevel: 9 })
    .toFile(path.join(appOut, name));
}
/**
 * The inside of the glass's bowl, white on transparent and in the splash glass's own frame, so that the one laid over
 * the other is a full glass (apps/mobile-expo/src/ui/filling-glass.tsx colours it and shows as much as is poured).
 * The outline is a drawing, not a closed line: each row of the bowl is filled from the middle of its outermost stroke
 * on the left to the middle of the one on the right, down to the middle of the stroke that is the bowl's bottom.
 */
async function wine(name) {
  const height = 600;
  const { data: glass, info: size } = await sharp(await ink_png(mark).toBuffer())
    .resize({ height })
    .raw()
    .toBuffer({ resolveWithObject: true });
  /** The strokes a row crosses, each from its first pixel to its last. */
  const strokes = (y) => {
    const found = [];
    for (let x = 0, from = -1; x <= size.width; x++) {
      const on = x < size.width && glass[(y * size.width + x) * 4 + 3] > 100;
      if (on && from < 0) from = x;
      if (!on && from >= 0) {
        found.push({ from, to: x - 1, middle: Math.round((from + x - 1) / 2) });
        from = -1;
      }
    }
    return found;
  };
  // from below the rim, where no wine comes, to the lowest row that still has the bowl's left half
  const rows = [];
  for (let y = Math.round(height * 0.22); ; y++) {
    const across = strokes(y);
    if (across.length < 2 || across[0].middle > size.width / 2) break;
    rows.push([y, across]);
  }
  const halfStroke = Math.round(height * 0.01);
  // Low in the bowl the wine runs into the corner between the leaf and the stem, where no line closes it. It fills that
  // corner to its mouth and ends there hollow, along a circle that touches both from below: no gap, and no drop.
  const opening = ([y, across]) => {
    const [leaf, stem] = across.slice(-2);
    return { y, middle: (leaf.to + stem.from) / 2, wide: stem.from - leaf.to };
  };
  const mouth = rows.slice(-6 * halfStroke).map(opening);
  const narrow = mouth.reduce((least, one) => (one.wide < least.wide ? one : least));
  const slant = Math.hypot(mouth.at(-1).middle - mouth[0].middle, mouth.at(-1).y - mouth[0].y);
  /** Up the corner, into the bowl. */
  const up = {
    x: (mouth[0].middle - mouth.at(-1).middle) / slant,
    y: (mouth[0].y - mouth.at(-1).y) / slant,
  };
  const radius = height * 0.0135;
  const inked = (x, y) => glass[(y * size.width + x) * 4 + 3] > 100;
  /** The first place under the mouth where the circle fits between the lines. */
  const touching = () => {
    const reach = Math.ceil(radius);
    const fits = (cx, cy) => {
      for (let y = cy - reach; y <= cy + reach; y++)
        for (let x = cx - reach; x <= cx + reach; x++)
          if (inked(x, y) && Math.hypot(x - cx, y - cy) < radius) return false;
      return true;
    };
    for (let y = narrow.y; ; y++) {
      const stem = strokes(y).at(-1).from;
      for (let x = stem - 1; x > stem - 6 * radius; x--) if (fits(x, y)) return { x, y };
    }
  };
  const circle = touching();
  /** Which side of the way up the corner something lies: the leaf's (below 0) or the stem's. */
  const side = (d, of) => of.x * d.y - of.y * d.x;
  /** Where the circle touches a line, from its middle. */
  const touch = (sign) => {
    let nearest = null;
    const reach = Math.ceil(radius) + 2;
    for (let y = -reach; y <= reach; y++)
      for (let x = -reach; x <= reach; x++) {
        const far = Math.hypot(x, y);
        if (inked(circle.x + x, circle.y + y) && Math.sign(side({ x, y }, up)) === sign)
          if (!nearest || far < nearest.far) nearest = { x, y, far };
      }
    return nearest;
  };
  const [leafward, stemward] = [touch(-1), touch(1)];
  /** How much of this pixel is wine in the corner, 0 to 1: outside the circle, between where it touches the lines. */
  const ending = (x, y) => {
    const d = { x: x - circle.x, y: y - circle.y };
    if (side(d, leafward) < 0 || side(d, stemward) > 0) return 0;
    return Math.min(1, Math.max(0, Math.hypot(d.x, d.y) - radius + 0.5));
  };
  const out = Buffer.alloc(size.width * height * 4);
  const pour = (x, y, much) =>
    out
      .fill(255, (y * size.width + x) * 4, (y * size.width + x) * 4 + 3)
      .writeUInt8(Math.round(255 * much), (y * size.width + x) * 4 + 3);
  // the bowl itself ends in the middle of its bottom stroke; the corner beside it ends by itself
  const bottom = rows.at(-1 - halfStroke)[0];
  for (const [y, across] of rows) {
    const [first] = across;
    const leaf = across.at(-2);
    // where the bowl closes its two sides are one long stroke: from just inside its left end
    const start = first.to - first.from > 5 * halfStroke ? first.from + halfStroke : first.middle;
    const corner = y >= mouth[0].y;
    for (let x = start; x <= across.at(-1).middle; x++) {
      if (corner && x >= leaf.to - 1) pour(x, y, ending(x, y));
      else if (y <= bottom) pour(x, y, 1);
    }
  }
  for (let y = rows.at(-1)[0] + 1; y <= circle.y + radius; y++)
    for (let x = circle.x; x <= strokes(y).at(-1).middle; x++) pour(x, y, ending(x, y));
  return sharp(out, { raw: { width: size.width, height, channels: 4 } })
    .png({ palette: true, compressionLevel: 9 })
    .toFile(path.join(appOut, name));
}
await Promise.all([
  wine("splash-wine.png"),
  appIcon(ink, IVORY, "icon.png"),
  appIcon(NOIR_LOGO, NOIR_CANVAS, "icon-dark.png"),
  appIcon([255, 255, 255], { r: 0, g: 0, b: 0 }, "icon-tinted.png"),
  splash(ink, "splash-icon.png"),
  splash(NOIR_LOGO, "splash-icon-dark.png"),
]);

console.log("brand assets and icons written");
