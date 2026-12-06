/**
 * THE REVIEWER'S SHEETS FROM THE PAID RUNS (P8 runbook, step 3; free, sends nothing). The runs of step 1 keep every
 * answer's sentences next to their own sheets (`<set>-v7-<n>-sheet.json`, readable sets only), and the menu runs of
 * step 2 their per-course scores (`menu-<arm>-<n>.json`). This turns them into the three sheets the wine professional
 * fills in (`review/paid-sheets-instructions.md`), in results/p8-paid/review/:
 *
 * - `check-removed.csv`: every sentence the check removed or replaced, over all v7 runs of the readable sets;
 * - `check-kept-sample.csv`: a seeded sample of 100 kept sentences, drawn over all those runs together;
 * - `menu-courses.csv`: every course of the 18 menus of the first `menu` run, with the wine the answer gave it and
 *   the code's own score (AI-written labels, not a judgement).
 *
 *   pnpm --filter @cellr/sommelier-eval run review-sheets [--dir <results/p8-paid>]
 *
 * Every verdict column is EMPTY; nothing in them is written by code or an AI. A blind set never has a sheet (run.ts
 * refuses one), and an incomplete run (a stop rule, the budget) is left out: a person reviews it on its own.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import type { MenuArmScenario } from "./menu-run";
import { csv, keptSample, PREAMBLE, removedSheet, type SheetAnswer } from "./review-sheet";
import { MENU_SCENARIOS } from "./scenarios-menu";
import { holdsBlind } from "./sets";
import { CELLARS, wineByKey } from "./wines";

export const DEFAULT_DIR = new URL(
  "../../docs/sprints/sommelier-3-mega/results/p8-paid/",
  import.meta.url,
);
/** The sheets, by file name: what forms-check.ts expects back (PAID_FORMS). */
export const SHEETS = {
  removed: "check-removed.csv",
  kept: "check-kept-sample.csv",
  menu: "menu-courses.csv",
} as const;
/** The menu run whose courses a person scores: the first run of the `menu` arm (always required). */
export const MENU_RUN = "menu-menu-1.json";

export const MENU_HEADER = [
  "row",
  "menu",
  "language",
  "question",
  "course",
  "course as said",
  "the cellar's wines",
  "wine the answer gave this course",
  "the code's score (AI-written labels - not a judgement)",
  "the code's reason",
  "YOUR VERDICT: the wine for this course (right / acceptable / poor)",
  "YOUR VERDICT: a better wine in this cellar? (yes / no / unsure)",
  "reviewer note",
];

const SHEET_FILE = /^(.+)-v7-(\d)-sheet\.json$/;
const nameOf = (key: string | null) =>
  key === null ? "(none)" : key === "?" ? "(a wine not in the cellar)" : wineLabel(key);
const wineLabel = (key: string) => {
  const w = wineByKey(key);
  return `${w.name}${w.year ? ` ${w.year}` : " NV"}`;
};

/** The answers of every complete v7 run of a readable set in `dir`, in file order. */
export function sheetAnswers(dir: URL): SheetAnswer[] {
  if (!existsSync(dir)) return [];
  const files = readdirSync(dir)
    .filter((f) => SHEET_FILE.test(f))
    .sort();
  return files.flatMap((f) => {
    const set = SHEET_FILE.exec(f)![1]!;
    if (holdsBlind(set)) throw new Error(`${f}: a blind set has no review sheet`);
    const summary = new URL(f.replace(/-sheet\.json$/, ".json"), dir);
    // A run without its vectors, or an incomplete one, is not in the sheets.
    if (!existsSync(summary)) return [];
    const vectors = JSON.parse(readFileSync(summary, "utf8")) as { incomplete?: boolean };
    if (vectors.incomplete) return [];
    return JSON.parse(readFileSync(new URL(f, dir), "utf8")) as SheetAnswer[];
  });
}

/** The menu sheet from one menu run's file (null when the run is missing or incomplete). */
export function menuSheet(file: URL): string | null {
  if (!existsSync(file)) return null;
  const f = JSON.parse(readFileSync(file, "utf8")) as {
    incomplete: boolean;
    rows: MenuArmScenario[];
  };
  if (f.incomplete) return null;
  let n = 0;
  const rows = f.rows.flatMap((r) => {
    const s = MENU_SCENARIOS.find((x) => x.id === r.id);
    if (!s) throw new Error(`${r.id} is not a menu scenario`);
    const cellar = (CELLARS[s.cellar] ?? []).map(wineLabel).join("; ");
    return r.strict.courses.map((c) => [
      ++n,
      s.id,
      s.lang,
      s.turns.map((t) => t.user).join(" / "),
      c.course,
      c.said,
      cellar,
      nameOf(c.wine),
      c.score,
      c.because,
      "",
      "",
      "",
    ]);
  });
  return csv([...PREAMBLE, MENU_HEADER, ...rows]);
}

/** Writes the sheets that can be made from `dir`; returns what was written and what is still missing. */
export function writeReviewSheets(dir: URL = DEFAULT_DIR) {
  const out = new URL("review/", dir);
  const answers = sheetAnswers(dir);
  const menu = menuSheet(new URL(MENU_RUN, dir));
  const written: string[] = [];
  const missing: string[] = [];
  mkdirSync(out, { recursive: true });
  if (answers.length > 0) {
    writeFileSync(new URL(SHEETS.removed, out), removedSheet(answers));
    writeFileSync(new URL(SHEETS.kept, out), keptSample(answers, 100));
    written.push(SHEETS.removed, SHEETS.kept);
  } else missing.push(`${SHEETS.removed}, ${SHEETS.kept} (no complete v7 run of a readable set)`);
  if (menu !== null) {
    writeFileSync(new URL(SHEETS.menu, out), menu);
    written.push(SHEETS.menu);
  } else missing.push(`${SHEETS.menu} (no complete ${MENU_RUN})`);
  return { dir: fileURLToPath(out), written, missing };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { values: args } = parseArgs({ options: { dir: { type: "string" } } });
  const dir = args.dir ? new URL(`file://${args.dir.replace(/\/?$/, "/")}`) : DEFAULT_DIR;
  const r = writeReviewSheets(dir);
  console.log(
    `Review sheets in ${r.dir}: ${r.written.join(", ") || "none"}.${r.missing.length > 0 ? ` Not made: ${r.missing.join("; ")}.` : ""}`,
  );
  // Nothing to review means the runs are missing or incomplete: a person looks before anything else.
  if (r.missing.length > 0) process.exitCode = 1;
}
