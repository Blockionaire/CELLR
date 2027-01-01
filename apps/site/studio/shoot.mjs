// Films the page's bottles. Run after a change in studio/, src/scripts/tracks.js or a set's wines.js, and commit what it writes:
//   pnpm --filter @cellr/site film
// It draws every picture in a browser that it starts itself, and writes them to labels/<set>/film/.
import { mkdir, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import { createServer } from "vite";

const sharp = createRequire(createRequire(import.meta.url).resolve("astro"))("sharp");
const set = process.env.CELLR_LABELS || "own",
  root = fileURLToPath(new URL("..", import.meta.url)),
  out = `${root}labels/${set}/film/`,
  OVER = 2; // drawn this much larger, then made smaller: fine edges

const server = await createServer({
  root,
  configFile: false,
  logLevel: "error",
  resolve: { alias: { "@labels": `${root}labels/${set}` } },
});
await server.listen();
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined, // a browser that is there already, instead of Playwright's own
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"],
});
const page = await browser.newPage();
page.on("pageerror", (e) => console.error(e));
await page.goto(`${server.resolvedUrls.local[0]}studio/index.html`);
await page.waitForFunction(() => document.title == "ready", null, { timeout: 120_000 });
const ask = (f, ...a) => page.evaluate(([f, a]) => window.studio[f](...a), [f, a]);
const { year, half, label } = await page.evaluate(() => ({
  year: window.studio.year,
  half: window.studio.half,
  label: window.studio.label,
}));

const short = (n) => +n.toFixed(4);
async function webp(png, quality) {
  const image = sharp(Buffer.from(png.split(",")[1], "base64")),
    { width } = await image.metadata();
  return image
    .resize(Math.max(1, Math.round(width / OVER)))
    .webp({ quality, alphaQuality: 90, effort: 6 })
    .toBuffer();
}

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
const still = { wide: {}, phone: {} };
for (const wide of [true, false]) {
  const kind = wide ? "wide" : "phone",
    rests = [
      [0, 0.3],
      [0.74, 1.32],
      [1.79, 2.31],
      [3.94, 4],
    ], // where the film stands still for a while, so every dot counts
    stops = [0.3, 0.78, 1.04, 1.3, 1.8, 1.9, 2, 2.1, 2.2, 2.3, 2.9, 3, 3.1, 3.38], // filmed in any case
    frames = [],
    data = [];
  let size = 0;
  for (const [name, span] of [
    ["red", [0, 3.64]],
    ["white", [2.16, 4]],
  ])
    for (const p of await ask("steps", name, wide, span, 0.15, stops)) {
      const rest = rests.some(([a, b]) => p >= a && p <= b),
        fine = rest ? (wide ? 1500 : 1700) : wide ? 850 : 1000,
        shot = await ask("bottle", name, wide, p, fine * OVER);
      if (!shot) continue;
      const file = await webp(shot.png, rest ? 80 : 66);
      // who, when, where it is in the picture, where its middle is, how long it looks, and how many bytes it takes
      frames.push([
        name[0],
        p,
        ...shot.part.map(short),
        ...shot.middle.map(short),
        short(shot.size),
        file.length,
      ]);
      data.push(file);
      size += file.length;
      if (name == "red" && p == 0) await writeFile(`${out}${kind}-first.webp`, file);
    }
  await writeFile(`${out}${kind}.film`, Buffer.concat(data));
  console.log(kind, frames.length, "pictures", Math.round(size / 1024), "kB");
  still[kind].frames = frames;
  const keep = async (name, shot, quality) => {
    const { png, ...rest } = shot,
      file = await webp(png, quality);
    await writeFile(`${out}${kind}-${name}.webp`, file);
    console.log(kind, name, Math.round(file.length / 1024), "kB");
    still[kind][name] = { ...rest, part: rest.part.map(short) };
  };
  // the rack: on its way, with the red in it, and with the white lit
  const near = wide ? [-1.3, -0.56, 2.6, 1.12] : [-0.47, -0.37, 0.94, 0.74],
    fine = wide ? 900 : 1300;
  await keep(
    "rackFar",
    await ask(
      "rack",
      wide,
      2.7,
      wide ? [-1.3, -0.36, 2.9, 0.76] : near,
      fine * OVER,
      wide ? -8 : undefined,
    ),
    62,
  );
  await keep("rackRed", await ask("rack", wide, 2.95, near, fine * OVER), 62);
  await keep("rackWhite", await ask("rack", wide, 3.2, near, fine * OVER), 62);
  if (wide) await keep("mirror", await ask("mirrored", wide, 1000 * OVER), 70);
}
for (const what of ["open", "cork"]) {
  const { png, ...rest } = await ask("champagne", what, 2700 * OVER);
  await writeFile(`${out}champagne-${what}.webp`, await webp(png, 80));
  still[what] = { ...rest, part: rest.part.map(short) };
}
await writeFile(
  `${out}film.js`,
  `// Written by studio/shoot.mjs. Do not edit.\nexport const FILM = ${JSON.stringify({ year, half, label, ...still })};\n`,
);
await browser.close();
await server.close();
