/**
 * Scan benchmark: how long the steps before the vision model take, and how often a photo can do without it.
 *
 *   pnpm scan:bench --synthetic                     fictitious labels drawn by this script: PIPELINE TIMING ONLY
 *   pnpm scan:bench --catalog <snapshot.json>       your own photos in eval/scan/photos (+ expected.json)
 *
 * Both pipelines read the same label text: `baseline` (main: CELLR wines only, then the model) and `new` (plus a
 * record of a source shown to people, `scan_record_text`). The text is read here with the phone's reader
 * (tesseract.js, the same model files), on the same copy the phone reads (upright, 1600 px JPEG, then 1280 px).
 *
 * THE VISION MODEL IS NEVER CALLED. A photo routed to it counts as a fallback and, in the cost line, as one paid call
 * at an ESTIMATED price (the budget's upper bound from apps/web/src/server/ai/pricing.ts, or --per-call-usd, for
 * instance the measured average from /admin/ai). Upload, network, the model, enrichment and rendering cannot be
 * measured on this machine: they come from the device run and /admin/ai.
 *
 * Synthetic labels are plain text on a plain background. They time the pipeline and show the routes the rules take;
 * they say NOTHING about recognition accuracy on real bottles.
 */
import { existsSync } from "node:fs";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";
import sharp from "sharp";
import { IMAGE_LIMITS, labelPhrases } from "@cellr/domain";
import { estimateCost } from "@/server/ai/pricing";
import {
  LABEL_EXTRACTION_SYSTEM,
  LABEL_EXTRACTION_USER,
} from "@/server/ai/prompts/label-extraction";
import {
  decide,
  judgeIdentity,
  judgeVintage,
  lookupRecords,
  lookupWines,
  stats,
  summarize,
  type BenchCatalog,
  type Decision,
  type Pipeline,
  type PhotoRun,
  type Truth,
} from "./bench-core";
import { SYNTHETIC_CATALOG, SYNTHETIC_LABELS, type SyntheticLabel } from "./bench-fixture";
import { lookupExpected, parseExpectedJson, type Expected } from "./score";

const PHOTO_FILE = /\.(jpe?g|png|webp)$/i;
/** The phone reads its text from a copy this long (features/scan/ocr.ts `OCR.edge`). */
const OCR_EDGE = 1280;
/** The vision model's default and its output allowance for a label (server/env.ts, server/scans/service.ts). */
const VISION = { model: "gpt-6-luna", maxOutputTokens: 800 } as const;

const { values: args } = parseArgs({
  options: {
    synthetic: { type: "boolean", default: false },
    catalog: { type: "string" },
    repeat: { type: "string", default: "3" },
    "cold-starts": { type: "string", default: "3" },
    bulk: { type: "string", default: "5,10,20" },
    "per-call-usd": { type: "string" },
    out: { type: "string" },
  },
  allowPositionals: true,
});

const repoRoot = path.resolve(import.meta.dirname, "../..");
const dataDir = process.env.SCAN_EVAL_DIR
  ? path.resolve(process.env.INIT_CWD ?? process.cwd(), process.env.SCAN_EVAL_DIR)
  : path.join(repoRoot, "eval", "scan");
const NOW = new Date();

function fail(message: string): never {
  console.error(`scan:bench: ${message}`);
  process.exit(1);
}

function int(name: string, text: string | undefined, min: number, max: number): number {
  const n = Number(text);
  if (!Number.isInteger(n) || n < min || n > max)
    fail(`--${name} must be a whole number from ${min} to ${max}.`);
  return n;
}

// The phone's reader: the web app's tesseract.js version and English model files (best_int, as ocr-assets.mjs copies).
const tesseract = await import("tesseract.js");
const engDir = path.join(
  path.dirname(createRequire(import.meta.url).resolve("@tesseract.js-data/eng/package.json")),
  "4.0.0_best_int",
);

type Worker = Awaited<ReturnType<typeof tesseract.createWorker>>;

async function startReader(cachePath: string): Promise<{ worker: Worker; ms: number }> {
  const t = performance.now();
  const worker = await tesseract.createWorker("eng", tesseract.OEM.LSTM_ONLY, {
    langPath: engDir,
    gzip: true,
    cachePath,
  });
  await worker.setParameters({ tessedit_pageseg_mode: tesseract.PSM.SPARSE_TEXT });
  return { worker, ms: performance.now() - t };
}

/** What the phone does before sending (upright, longest side 1600 px, on white, JPEG 85%), then the reader's copy. */
async function prepare(input: Buffer): Promise<{ photo: Buffer; forOcr: Buffer; ms: number }> {
  const t = performance.now();
  const photo = await sharp(input)
    .rotate()
    .resize({
      width: IMAGE_LIMITS.photoEdge,
      height: IMAGE_LIMITS.photoEdge,
      fit: "inside",
      withoutEnlargement: true,
    })
    .flatten({ background: "#ffffff" })
    .jpeg({ quality: 85 })
    .toBuffer();
  const forOcr = await sharp(photo)
    .resize({ width: OCR_EDGE, height: OCR_EDGE, fit: "inside", withoutEnlargement: true })
    .png()
    .toBuffer();
  return { photo, forOcr, ms: performance.now() - t };
}

async function read(worker: Worker, image: Buffer): Promise<{ text: string | null; ms: number }> {
  const t = performance.now();
  const result = await worker.recognize(image);
  return { text: result.data.text.trim() || null, ms: performance.now() - t };
}

const escapeXml = (s: string) => s.replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** A fictitious label, drawn as a camera photo would arrive (3024 × 4032 JPEG), in one of a few conditions. */
async function drawLabel(label: SyntheticLabel): Promise<Buffer> {
  const W = 900;
  const H = 1200;
  const sizes = [64, 54, 70, 36, 36];
  const text = label.lines
    .map((line, i) => {
      const size = Math.min(sizes[i] ?? 36, Math.floor((W * 1.7) / Math.max(line.length, 1)));
      const family = i === 0 ? "serif" : i < 2 ? "serif" : "sans-serif";
      return `<text x="${W / 2}" y="${300 + i * 130}" font-family="${family}" font-size="${size}" text-anchor="middle" fill="#1d1a16">${escapeXml(line)}</text>`;
    })
    .join("");
  const glare =
    label.condition === "glare"
      ? `<defs><radialGradient id="g"><stop offset="0" stop-color="#fff" stop-opacity="0.85"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient></defs><ellipse cx="620" cy="560" rx="260" ry="190" fill="url(#g)"/>`
      : "";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><rect width="100%" height="100%" fill="#f4efe4"/>${text}${glare}</svg>`;
  let image = sharp(Buffer.from(svg));
  if (label.condition === "tilted") image = image.rotate(7, { background: "#8a7f70" });
  if (label.condition === "blurred") image = image.blur(2.2);
  let png = await image.png().toBuffer();
  if (label.condition === "small") {
    // the label fills a third of the frame: the bottle photographed from too far
    const small = await sharp(png).resize({ width: 400 }).toBuffer();
    png = await sharp({
      create: { width: W, height: H, channels: 3, background: "#8a7f70" },
    })
      .composite([{ input: small, top: 380, left: 250 }])
      .png()
      .toBuffer();
  }
  return sharp(png)
    .resize({ width: 3024, height: 4032, fit: "fill" })
    .jpeg({ quality: 92 })
    .toBuffer();
}

interface Photo {
  file: string;
  bytes: Buffer;
  truth: Truth | undefined;
  expect?: SyntheticLabel["expect"];
}

/** Everything the bench measures of one photo, for both pipelines (the text is read once: the same phone). */
interface Measured {
  photo: Photo;
  text: string | null;
  ms: { prepare: number; ocr: number };
  cold: boolean;
  runs: Record<Pipeline, PhotoRun>;
}

function route(
  photo: Photo,
  text: string | null,
  catalog: BenchCatalog,
  pipeline: Pipeline,
  ms: { prepare: number; ocr: number },
  cold: boolean,
): PhotoRun {
  // the two database lookups, timed in memory (the real ones are timed in the database: see the checklist)
  let t = performance.now();
  const phrases = text ? labelPhrases(text) : [];
  lookupWines(catalog, phrases);
  if (pipeline === "new") lookupRecords(catalog, phrases);
  const lookup = performance.now() - t;
  t = performance.now();
  const decision: Decision = decide(text, catalog, pipeline, NOW);
  const decideMs = performance.now() - t;
  const p = decision.proposal;
  return {
    file: photo.file,
    pipeline,
    decision,
    identity: p ? judgeIdentity(p, photo.truth) : null,
    vintage: p ? judgeVintage(p, photo.truth) : null,
    ms: { prepare: ms.prepare, ocr: ms.ocr, lookup, decide: decideMs },
    coldOcr: cold,
  };
}

async function measure(
  photos: Photo[],
  catalog: BenchCatalog,
  worker: Worker,
  firstIsCold: boolean,
): Promise<Measured[]> {
  const out: Measured[] = [];
  for (const [i, photo] of photos.entries()) {
    const prepared = await prepare(photo.bytes);
    const reading = await read(worker, prepared.forOcr);
    const ms = { prepare: prepared.ms, ocr: reading.ms };
    const cold = firstIsCold && i === 0;
    out.push({
      photo,
      text: reading.text,
      ms,
      cold,
      runs: {
        baseline: route(photo, reading.text, catalog, "baseline", ms, cold),
        new: route(photo, reading.text, catalog, "new", ms, cold),
      },
    });
  }
  return out;
}

/** A batch of n bottles (Scanner 2.0): prepared two at a time, read one at a time on one reader, as on the phone. */
async function bulk(photos: Photo[], n: number, catalog: BenchCatalog, worker: Worker) {
  const batch = Array.from({ length: n }, (_, i) => photos[i % photos.length]!);
  const t = performance.now();
  const prepared: Awaited<ReturnType<typeof prepare>>[] = [];
  for (let i = 0; i < batch.length; i += 2)
    prepared.push(...(await Promise.all(batch.slice(i, i + 2).map((p) => prepare(p.bytes)))));
  const routes: Record<Pipeline, string[]> = { baseline: [], new: [] };
  for (const p of prepared) {
    const reading = await read(worker, p.forOcr);
    for (const pipeline of ["baseline", "new"] as const)
      routes[pipeline].push(decide(reading.text, catalog, pipeline, NOW).route);
  }
  const ms = performance.now() - t;
  const vision = (r: string[]) => r.filter((x) => x === "vision").length;
  return {
    bottles: n,
    localMs: Math.round(ms),
    perBottleMs: Math.round(ms / n),
    visionCalls: { baseline: vision(routes.baseline), new: vision(routes.new) },
  };
}

async function loadPhotos(): Promise<Photo[]> {
  const dir = path.join(dataDir, "photos");
  if (!existsSync(dir)) return [];
  const files = (await readdir(dir)).filter((f) => !f.startsWith(".") && PHOTO_FILE.test(f)).sort();
  const json = path.join(dataDir, "expected.json");
  const expected: Map<string, Expected> = existsSync(json)
    ? parseExpectedJson(JSON.parse(await readFile(json, "utf8")))
    : new Map();
  return Promise.all(
    files.map(async (file) => ({
      file,
      bytes: await readFile(path.join(dir, file)),
      truth: lookupExpected(expected, file),
    })),
  );
}

async function loadCatalog(file: string): Promise<BenchCatalog> {
  const raw = JSON.parse(
    await readFile(path.resolve(process.env.INIT_CWD ?? process.cwd(), file), "utf8"),
  );
  if (!Array.isArray(raw?.wines) || !Array.isArray(raw?.records))
    fail(`${file} must be JSON {"wines": WineSummary[], "records": CatalogSearchHit[]}.`);
  return raw as BenchCatalog;
}

const fmt = (n: number | null) => (n === null ? "–" : n < 10 ? n.toFixed(2) : `${Math.round(n)}`);
const pct = (n: number | null) => (n === null ? "–" : `${Math.round(n * 1000) / 10}%`);

async function main() {
  const repeat = int("repeat", args.repeat, 1, 50);
  const coldStarts = int("cold-starts", args["cold-starts"], 1, 10);
  const sizes = (args.bulk ?? "")
    .split(",")
    .filter(Boolean)
    .map((s) => int("bulk", s, 1, 100));

  let kind: "synthetic" | "photos";
  let photos: Photo[];
  let catalog: BenchCatalog;
  if (args.synthetic) {
    kind = "synthetic";
    catalog = SYNTHETIC_CATALOG;
    photos = await Promise.all(
      SYNTHETIC_LABELS.map(async (label) => ({
        file: label.file,
        bytes: await drawLabel(label),
        truth: label.truth,
        expect: label.expect,
      })),
    );
  } else {
    kind = "photos";
    if (!args.catalog)
      fail(
        "give --synthetic, or --catalog <snapshot.json> for your own photos (docs/sprints/ratings/C5-OWNER-CHECKLIST.md).",
      );
    catalog = await loadCatalog(args.catalog);
    photos = await loadPhotos();
    if (photos.length === 0)
      fail(`no photos in ${path.relative(repoRoot, path.join(dataDir, "photos"))}.`);
  }

  // The price of one vision call: an ESTIMATE. The budget's upper bound (prompt, one image at ~2 500 tokens, the full
  // output allowance, two attempts), unless the measured average from /admin/ai is given.
  const perCallUsdMicro = args["per-call-usd"]
    ? Math.round(Number(args["per-call-usd"]) * 1_000_000)
    : estimateCost({
        model: VISION.model,
        promptChars: LABEL_EXTRACTION_SYSTEM.length + LABEL_EXTRACTION_USER.length,
        images: 1,
        maxOutputTokens: VISION.maxOutputTokens,
        webSearch: false,
      });
  if (!Number.isFinite(perCallUsdMicro) || perCallUsdMicro < 0)
    fail("--per-call-usd must be a number.");

  const cache = await mkdtemp(path.join(os.tmpdir(), "cellr-bench-ocr-"));
  try {
    // Cold: a reader started from nothing (model files from disk, here; from the network or the browser cache on a
    // phone), then its first read. Each start is a fresh reader.
    const cold: { load: number; firstRead: number }[] = [];
    for (let i = 0; i < coldStarts; i++) {
      const { worker, ms } = await startReader(cache);
      const p = await prepare(photos[i % photos.length]!.bytes);
      const r = await read(worker, p.forOcr);
      cold.push({ load: ms, firstRead: r.ms });
      await worker.terminate();
    }

    const { worker } = await startReader(cache);
    const measured: Measured[] = [];
    for (let i = 0; i < repeat; i++)
      measured.push(...(await measure(photos, catalog, worker, i === 0)));
    const batches = [];
    for (const n of sizes) batches.push(await bulk(photos, n, catalog, worker));
    await worker.terminate();

    const summary = {
      baseline: summarize(
        measured.map((m) => m.runs.baseline),
        perCallUsdMicro,
      ),
      new: summarize(
        measured.map((m) => m.runs.new),
        perCallUsdMicro,
      ),
    };
    const firstRound = measured.slice(0, photos.length);
    const perPhoto = firstRound.map((m) => ({
      file: m.photo.file,
      // synthetic only: the text is ours; a real photo's text is the owner's and stays on screen
      ...(kind === "synthetic" ? { text: m.text } : {}),
      baseline: m.runs.baseline.decision.route,
      new: m.runs.new.decision.route,
      reason: m.runs.new.decision.reason,
      expected: m.photo.expect ?? null,
      identity: m.runs.new.identity,
      vintage: m.runs.new.vintage,
      year: m.runs.new.decision.proposal?.year ?? null,
    }));
    const report = {
      kind,
      note:
        kind === "synthetic"
          ? "SYNTHETIC: fictitious labels drawn by the benchmark. Pipeline timing only, never recognition-accuracy evidence."
          : "Your own photos. The vision model was not called: routes to it are fallbacks, costed at an estimate.",
      at: NOW.toISOString(),
      machine: `${os.platform()} ${os.arch()}, ${os.cpus()[0]?.model ?? "cpu"} × ${os.cpus().length}, node ${process.version}`,
      photos: photos.length,
      repeat,
      ocr: {
        cold: {
          load: stats(cold.map((c) => c.load)),
          firstRead: stats(cold.map((c) => c.firstRead)),
        },
      },
      cost: {
        perCallUsdMicro,
        basis: args["per-call-usd"]
          ? "given (--per-call-usd)"
          : `ESTIMATE: budget upper bound for ${VISION.model} (pricing.ts estimateCost), not an invoice`,
      },
      notMeasuredHere: [
        "upload/network",
        "vision model latency",
        "enrichment",
        "render",
        "database lookups (in-memory here; see the checklist for the database timing)",
      ],
      summary,
      bulk: batches,
      perPhoto,
    };

    const out = args.out
      ? path.resolve(process.env.INIT_CWD ?? process.cwd(), args.out)
      : path.join(dataDir, kind === "synthetic" ? "bench-synthetic.json" : "bench-report.json");
    await writeFile(out, `${JSON.stringify(report, null, 2)}\n`);

    console.log(`\n${report.note}`);
    console.log(`${report.machine}; ${photos.length} photos × ${repeat}\n`);
    console.log(
      `OCR cold start: load p50 ${fmt(report.ocr.cold.load.p50)} ms, first read p50 ${fmt(report.ocr.cold.firstRead.p50)} ms (${coldStarts} starts)`,
    );
    for (const p of ["baseline", "new"] as const) {
      const s = summary[p];
      console.log(`\n[${p}]`);
      console.log(
        `  routes: text ${s.routes.text}, record ${s.routes.record}, vision ${s.routes.vision}  (no model ${pct(s.ocrHitRatio)}, record ${pct(s.recordMatchRatio)}, model fallback ${pct(s.aiFallbackRatio)})`,
      );
      console.log(
        `  without the model: identity right ${s.identity.right}, WRONG ${s.identity.wrong}, unknown ${s.identity.unknown}; vintage right ${s.vintage.right}, unread ${s.vintage.unread}, WRONG ${s.vintage.wrong}`,
      );
      const label = {
        prepare: "processing",
        ocrWarm: "OCR (warm)",
        lookup: "lookup (in memory)",
        decide: "matching",
        localNoModel: "photo→proposal, no model (local steps)",
      } as const;
      for (const k of ["prepare", "ocrWarm", "lookup", "decide", "localNoModel"] as const)
        console.log(
          `  ${label[k].padEnd(18)} p50 ${fmt(s.ms[k].p50)}  p90 ${fmt(s.ms[k].p90)}  p95 ${fmt(s.ms[k].p95)}  mean ${fmt(s.ms[k].mean)} ms (n ${s.ms[k].n})`,
        );
      console.log(
        `  model calls ${s.cost.visionCalls}: ${s.cost.perScanUsdMicro} µUSD per scan, USD ${s.cost.per1000ScansUsd} per 1 000 scans (${report.cost.basis})`,
      );
    }
    console.log("\nBulk (local steps only; the model calls run on the server):");
    for (const b of batches)
      console.log(
        `  ${String(b.bottles).padStart(2)} bottles: ${b.localMs} ms (${b.perBottleMs} ms a bottle); model calls baseline ${b.visionCalls.baseline}, new ${b.visionCalls.new}`,
      );
    if (kind === "synthetic") {
      const off = perPhoto.filter(
        (p) => p.expected && (p.expected.baseline !== p.baseline || p.expected.new !== p.new),
      );
      console.log(
        off.length
          ? `\nRoutes that differ from the fixture's expectation (OCR misreads?): ${off.map((p) => p.file).join(", ")}`
          : "\nEvery route is the one the fixture expects.",
      );
    }
    console.log(`\nReport: ${path.relative(repoRoot, out)}`);
  } finally {
    await rm(cache, { recursive: true, force: true });
  }
}

await main();
