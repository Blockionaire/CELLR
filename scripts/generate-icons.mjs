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
  // Low in the bowl the wine runs into the opening between the leaf and the stem, where no line closes it. There it
  // ends round, touching both: past the middle of this circle, down the opening, it fills nothing outside it.
  const opening = ([, across]) => {
    const [leaf, stem] = across.slice(-2);
    return { middle: (leaf.to + stem.from) / 2, wide: stem.from - leaf.to };
  };
  const [y0] = rows.at(-1 - 5 * halfStroke);
  const at = opening(rows.at(-1 - 5 * halfStroke));
  const slant = opening(rows.at(-1 - 4 * halfStroke)).middle - at.middle;
  const length = Math.hypot(slant, halfStroke);
  const down = { x: slant / length, y: halfStroke / length };
  const across = at.wide * down.y;
  const radius = across * 1.5;
  /** How much of this pixel is wine there, 0 to 1. */
  const ending = (x, y) => {
    const [dx, dy] = [x - at.middle + down.x * across, y - y0 + down.y * across];
    if (dx * down.x + dy * down.y <= 0) return 1;
    return Math.min(1, Math.max(0, radius + 0.5 - Math.hypot(dx, dy)));
  };
  const out = Buffer.alloc(size.width * height * 4);
  // the bowl itself ends in the middle of its bottom stroke; the opening beside it ends by itself
  const bottom = rows.at(-1 - halfStroke)[0];
  for (const [y, across] of rows) {
    const low = y > y0 - 2 * radius;
    const [first] = across;
    // where the bowl closes its two sides are one long stroke: from just inside its left end
    const inside = first.to - first.from > 5 * halfStroke ? first.from + halfStroke : first.middle;
    const start = y > bottom ? across.at(-2).to + 1 : inside;
    for (let x = start; x <= across.at(-1).middle; x++) {
      const to = (y * size.width + x) * 4;
      out.fill(255, to, to + 3);
      out[to + 3] = Math.round(255 * (low && x > across.at(-2).to ? ending(x, y) : 1));
    }
  }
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
