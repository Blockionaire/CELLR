/**
 * The label reader side by side: today's prompt and model against a candidate prompt (label-v3.ts) and another model,
 * on your own photos with an answer key. How to use it, and what it may cost: docs/SCAN-EVAL.md.
 *
 *   pnpm scan:compare pilot --pilot 1,2,3 …   the readers on a few photos; the candidate prompt may still change
 *   pnpm scan:compare rest …                  the other photos; the candidate prompt is fixed from here on
 *   pnpm scan:compare effort …                the candidate once more, with a little thinking
 *   pnpm scan:compare repeat …                everything once more, to see how much is chance
 *   pnpm scan:compare report …                only counts what is there already
 *
 * PAID, except `report` and `--dry-run`: a hard stop on the money (`--limit-usd`, purse.ts) and keys only from two
 * files. The photos, the key, the answers and the reports stay in the folder you name; nothing of it is printed.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import Anthropic from "@anthropic-ai/sdk";
import { IMAGE_LIMITS, sanitizeJpeg } from "@cellr/domain";
import { parseKey, type KeyPhoto } from "./compare-score";
import { compareReport, type Answers } from "./compare-report";
import { dryLines } from "./dry-run";
import { preparePhoto } from "./photo";
import { judgedNote, withLimit, type Plan } from "./plan";
import { openPurse, PurseEmpty } from "./purse";
import { mostItCosts, PROMPTS, READERS, readPhoto, type Lines, type Reading } from "./readers";

const STEPS = ["pilot", "rest", "effort", "repeat", "report"] as const;
type Step = (typeof STEPS)[number];
/** The readers of the first round. G comes after it, and only on what is left. */
const FIRST = ["A", "B", "D", "E"];
/** This many requests in a row without an answer: something is wrong with the connection or a key. */
const GIVE_UP = 3;

function fail(message: string): never {
  console.error(`scan:compare: ${message}`);
  process.exit(1);
}

const { values: args, positionals } = parseArgs({
  options: {
    dir: { type: "string" },
    key: { type: "string", default: "answer-key.json" },
    pilot: { type: "string" },
    "openai-key-file": { type: "string" },
    "claude-key-file": { type: "string" },
    "limit-usd": { type: "string" },
    concurrency: { type: "string", default: "3" },
    again: { type: "boolean", default: false },
    "dry-run": { type: "boolean", default: false },
  },
  allowPositionals: true,
});
const from = process.env.INIT_CWD ?? process.cwd();
const step = positionals[0] as Step;
if (!STEPS.includes(step)) fail(`say which step: ${STEPS.join(", ")}.`);
if (!args.dir) fail("--dir names the folder with the photos and the answer key.");
const dir = path.resolve(from, args.dir);
const dry = args["dry-run"];
// a dry run has its own folder: made-up answers never mix with real ones
const out = path.join(dir, dry ? "compare-dry-run" : "compare");
const answersDir = path.join(out, "answers");
mkdirSync(answersDir, { recursive: true });

const sha = (text: string) => createHash("sha256").update(text).digest("hex").slice(0, 12);
const promptHash = (name: keyof typeof PROMPTS) => {
  const { system, user, schema, maxOutputTokens } = PROMPTS[name];
  return sha(JSON.stringify([system, user, schema, maxOutputTokens]));
};
const source = (file: string) =>
  readFileSync(path.join(import.meta.dirname, file), "utf8").replaceAll("\r\n", "\n");
/** Everything of the candidate, its own checks after the answer too. */
const candidate = sha(source("label-v3.ts"));
/** Everything that decides whether an answer is right: these files, and the names of places and grapes they ask. */
const scoring = () =>
  sha(
    [
      ...["compare-score.ts", "columns.ts", "score.ts"],
      ...["wine-places.ts", "grapes.ts"].map((f) => `../../packages/domain/src/${f}`),
    ]
      .map(source)
      .join("\n"),
  );

const planFile = path.join(out, "plan.json");
const savePlan = (plan: Plan) => writeFileSync(planFile, JSON.stringify(plan));
const loadPlan = (): Plan | null =>
  existsSync(planFile) ? (JSON.parse(readFileSync(planFile, "utf8")) as Plan) : null;

/** Photo number → file: the one number in the file's name. */
function photoFiles(key: ReadonlyMap<number, KeyPhoto>): Map<number, string> {
  const files = new Map<number, string>();
  for (const name of readdirSync(dir)) {
    const number = /\.(?:jpe?g|png)$/i.test(name) ? /(\d+)\.\w+$/.exec(name)?.[1] : undefined;
    if (!number || !key.has(Number(number))) continue;
    if (files.has(Number(number))) fail(`photo ${number} is there twice.`);
    files.set(Number(number), path.join(dir, name));
  }
  const missing = [...key.keys()].filter((n) => !files.has(n));
  if (missing.length > 0) fail(`no photo for number ${missing.join(", ")} of the key.`);
  return files;
}

interface Saved extends Reading {
  reader: string;
  photo: number;
  round: number;
  prompt: string;
  attempt: number;
}
const answerFile = (reader: string, photo: number, round: number) =>
  path.join(answersDir, `${reader}-${photo}-${round}-${promptHash(READERS[reader]!.prompt)}.json`);
const load = (file: string): Saved | null =>
  existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as Saved) : null;
/** No answer came: worth another try. (A refused or misshapen answer is the reader's own result.) */
const noAnswer = (r: Reading) =>
  r.failed !== null &&
  (["unavailable", "timeout", "rate_limited"].includes(r.failed) || r.failed.startsWith("http "));

const keyFrom = (option: "openai-key-file" | "claude-key-file"): string => {
  const file = args[option];
  if (!file) fail(`--${option} names the file with the key (never the key itself).`);
  const value = readFileSync(path.resolve(from, file), "utf8").trim();
  if (value === "") fail(`the file of --${option} is empty.`);
  return value;
};

async function main() {
  const keyText = readFileSync(path.resolve(dir, args.key), "utf8");
  const key = parseKey(JSON.parse(keyText));
  const judged = { key: sha(keyText), scoring: scoring() };
  const photos = [...key.keys()].sort((a, b) => a - b);
  let plan = loadPlan();

  if (step === "pilot") {
    const pilot = args.pilot?.split(",").map(Number) ?? plan?.pilot;
    if (!pilot?.length || pilot.some((n) => !key.has(n)))
      fail("--pilot names photos of the key, e.g. 1,2,3.");
    if (plan && String(plan.pilot) !== String(pilot))
      fail("the pilot photos were chosen already; they stay the same.");
    if (plan?.frozen) fail("the other photos have been read: the pilot is over.");
    savePlan((plan = { ...plan, pilot, frozen: null }));
  }
  if (!plan) fail("start with the pilot.");
  const { pilot } = plan;
  if (step !== "pilot" && step !== "report") {
    // what the pilot taught may change the candidate, what the other photos say may not
    if (plan.frozen && plan.frozen !== candidate)
      fail("the candidate prompt changed after the other photos were read. Put it back.");
    if (pilot.some((n) => FIRST.some((r) => !load(answerFile(r, n, 1)))))
      fail("the pilot is not complete with this candidate: run it again first.");
    if (!plan.frozen) savePlan((plan = { ...plan, frozen: candidate, judged }));
  }

  const work: Array<{ reader: string; photo: number; round: number }> = [];
  const add = (readers: string[], numbers: number[], round: number) => {
    for (const photo of numbers) for (const reader of readers) work.push({ reader, photo, round });
  };
  if (step === "pilot") add(FIRST, pilot, 1);
  if (step === "rest")
    add(
      FIRST,
      photos.filter((n) => !pilot.includes(n)),
      1,
    );
  if (step === "effort") add(["G"], photos, 1);
  if (step === "repeat") {
    const complete = (round: number) =>
      photos.every((n) => FIRST.every((r) => load(answerFile(r, n, round))));
    if (!complete(1)) fail("the first round is not complete yet.");
    add(FIRST, photos, complete(2) ? 3 : 2);
  }

  if (work.length > 0) await ask(work, photoFiles(key), key, plan);

  const answers: Answers = new Map();
  let tokens = 0;
  for (const reader of Object.keys(READERS))
    for (const photo of photos)
      for (const round of [1, 2, 3]) {
        const saved = load(answerFile(reader, photo, round));
        if (!saved) continue;
        tokens += saved.tokensIn + saved.tokensOut;
        answers.set(`${reader}/${photo}/${round}`, saved);
      }
  const note = judgedNote(plan, judged);
  const report = compareReport({ key, pilot, answers, candidate, note, dry });
  writeFileSync(path.join(out, "report.md"), report.full);
  console.log(report.numbers);
  console.log(
    `\n${tokens} tokens in the answers counted here. The report is in the compare folder.`,
  );
}

async function ask(
  all: ReadonlyArray<{ reader: string; photo: number; round: number }>,
  files: ReadonlyMap<number, string>,
  key: ReadonlyMap<number, KeyPhoto>,
  plan: Plan,
) {
  const work = all.filter(({ reader, photo, round }) => {
    const saved = load(answerFile(reader, photo, round));
    return !saved || (args.again && noAnswer(saved));
  });
  if (work.length === 0) return;
  const limitUsd = Number(args["limit-usd"]);
  if (!(limitUsd > 0 && Number.isFinite(limitUsd)))
    fail("--limit-usd is the most all runs together may cost.");
  const limited = withLimit(plan, limitUsd);
  if (!limited) fail(`the limit of these runs is $${plan.limitUsd}; it stays the same.`);
  const concurrency = Number(args.concurrency);
  if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 5)
    fail("--concurrency is a number from 1 to 5.");

  const real: Lines | null = dry
    ? null
    : {
        openAiKey: keyFrom("openai-key-file"),
        fetcher: fetch,
        // everything the SDK would otherwise take from the environment, said here
        claude: new Anthropic({
          apiKey: keyFrom("claude-key-file"),
          authToken: null,
          baseURL: "https://api.anthropic.com",
          maxRetries: 0,
        }),
      };

  // two runs at once would each think the whole limit is theirs
  const lock = path.join(out, "running");
  try {
    writeFileSync(lock, "", { flag: "wx" });
  } catch {
    fail(
      "another run is busy (or was cut off: then remove the file `running` in the compare folder).",
    );
  }
  try {
    savePlan(limited);
    const purse = openPurse(path.join(out, "purse.jsonl"), limitUsd * 1_000_000);
    const most = work.reduce((sum, w) => sum + mostItCosts(READERS[w.reader]!), 0);
    console.error(
      `${work.length} requests, at most $${(most / 1e6).toFixed(3)}; $${(purse.left() / 1e6).toFixed(3)} left of $${limitUsd}.${dry ? " Dry run: made-up answers, no network." : ""}`,
    );
    const ready = new Map<number, Promise<Uint8Array>>();
    const photoOf = (n: number) => {
      let photo = ready.get(n);
      if (!photo)
        ready.set(
          n,
          (photo = preparePhoto(files.get(n)!).then((bytes) => {
            // the same cleaning the server does before a photo leaves
            const clean = sanitizeJpeg(bytes, IMAGE_LIMITS.photoBytes);
            if (!clean.ok) throw new Error(`photo ${n} refused: ${clean.reason}`);
            return clean.bytes;
          })),
        );
      return photo;
    };

    let next = 0;
    let done = 0;
    const silent = new Map<string, number>();
    let stop: string | null = null;
    const worker = async () => {
      while (!stop && next < work.length) {
        const { reader: name, photo, round } = work[next++]!;
        const file = answerFile(name, photo, round);
        const attempt = (load(file)?.attempt ?? 0) + 1;
        const reader = READERS[name]!;
        const bytes = await photoOf(photo);
        // (the time makes it another request after a run that was cut off: what that one held stays held)
        const id = `${path.basename(file, ".json")}#${attempt}@${Date.now()}`;
        let reading: Reading;
        try {
          reading = await readPhoto(
            id,
            reader,
            bytes,
            real ?? dryLines(reader, key.get(photo)!),
            purse,
          );
        } catch (error) {
          stop ??= error instanceof PurseEmpty ? "the limit is reached" : (error as Error).message;
          return;
        }
        const saved: Saved = {
          reader: name,
          photo,
          round,
          prompt: PROMPTS[reader.prompt].version,
          attempt,
          ...reading,
        };
        writeFileSync(file, JSON.stringify(saved));
        const row = noAnswer(reading) ? (silent.get(name) ?? 0) + 1 : 0;
        silent.set(name, row);
        if (row >= GIVE_UP)
          stop ??= `${GIVE_UP} requests in a row of ${name} got no answer (${reading.failed})`;
        if (++done % 10 === 0) console.error(`${done} of ${work.length}`);
      }
    };
    await Promise.all(Array.from({ length: Math.min(concurrency, work.length) }, worker));
    console.error(
      `${done} of ${work.length} done; $${(purse.total() / 1e6).toFixed(4)} used or set aside.`,
    );
    if (stop) {
      console.error(`Stopped: ${stop}.`);
      process.exitCode = 1;
    }
  } finally {
    rmSync(lock, { force: true });
  }
}

main().catch((error: unknown) => fail(error instanceof Error ? error.message : "unexpected error"));
