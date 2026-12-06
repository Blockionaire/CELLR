import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import type { AiResult, GenerateObjectRequest, LlmProvider } from "@/server/ai/types";
import { listedWines } from "./bench-harness";
import { v1PlusAi } from "./engines/v1plus-ai";
import { checkForms, expectedForms, PAID_FORMS, summarizeForm } from "./forms-check";
import { checkHumanDishes, type HumanDish } from "./human-holdout";
import { blockingChanges, checkSeries, SERIES, uncommittedPaths } from "./human-holdout-series";
import { runMenuArm } from "./menu-run";
import { argFor, dryRun, PAID_DIR, STEP3 } from "./p8";
import { Ledger, PAID_ENV, PAID_PHRASE } from "./paid";
import { REVIEW_DIR, VERDICT } from "./review-forms";
import { parseCsv, sheetDataPath } from "./review-sheet";
import { SHEETS, writeReviewSheets } from "./review-sheets";
import { scenariosOf } from "./sets";

/**
 * THE RUNBOOK AS IT WILL RUN ONCE THE BUDGET IS APPROVED (P8_MEASUREMENT_PLAN.md §10). No network and no model: the
 * paid engine gets a fake provider. What would otherwise only fail after money was spent: the paths the scripts write
 * to, the order of step 3, the reviewer's sheets made from the runs' files, and the blind holdout's messages.
 */
const APPROVED = { [PAID_ENV]: PAID_PHRASE, OPENAI_API_KEY: "sk-test-not-a-key" };
const outside = () => mkdtempSync(join(tmpdir(), "cellr-p8-runbook-"));

/** Answers like V1: the first two listed wines (v7 as refs), a price sentence for the check, a menu when asked. */
function fakeModel(): LlmProvider {
  return {
    async generateObject<T>(request: GenerateObjectRequest<T>): Promise<AiResult<T>> {
      const wines = listedWines(request.user);
      const v7 = !JSON.stringify(request.jsonSchema).includes('"price"');
      const say = (w: (typeof wines)[number] | undefined) =>
        !w ? "a wine" : v7 ? `[[${w.ref}]]` : `the ${w.name}`;
      const menu = request.user.split("Menu (the person's courses")[1] ?? "";
      const courses = [...menu.matchAll(/^(\d+)\. /gm)].map((m, i) => ({
        course: Number(m[1]),
        ref: wines[i % Math.max(1, wines.length)]?.ref ?? null,
        why: "It suits the course.",
      }));
      return {
        ok: true,
        value: request.parse({
          answer: `I would open ${say(wines[0])}: it suits the dish well. A bottle like it costs about €25 in most shops.`,
          bottle_refs: wines.slice(0, 2).map((w) => w.ref),
          verdict: "match",
          buy: [],
          used_taste: false,
          ...(courses.length > 0 ? { courses } : {}),
        }),
        usage: {
          model: "gpt-6-luna",
          tokensIn: 1200,
          tokensOut: 150,
          latencyMs: 0,
          reported: true,
        },
      };
    },
  };
}

describe("the runbook's commands, as they run", () => {
  it("pass every repository path as an absolute path (the scripts run in scripts/sommelier-eval)", async () => {
    const d = await dryRun();
    const env = {
      SOMMELIER_EVAL_BUDGET_FILE: "/private/b.json",
      SOMMELIER_EVAL_BLIND_DIR: "/blind",
    };
    const repo = "/repo";
    for (const cmd of [...d.steps[1], ...d.steps[2], ...STEP3]) {
      const run = cmd.map((a) => argFor(a, env, repo));
      for (const [i, a] of cmd.entries()) {
        if (a.startsWith("docs/")) expect(run[i]).toBe(`${repo}/${a}`);
        if (a === "$B") expect(run[i]).toBe("/private/b.json");
        if (a.startsWith("$O/")) expect(run[i]!.startsWith("/blind/")).toBe(true);
      }
      // No relative output path is left for a script that runs in another folder.
      for (const flag of ["--vectors", "--json", "--review-sheet", "--out", "--dir"]) {
        const at = run.indexOf(flag);
        if (at >= 0) expect(isAbsolute(run[at + 1]!), `${flag} in ${cmd.join(" ")}`).toBe(true);
      }
    }
    expect(argFor(PAID_DIR, env, repo)).toBe(`${repo}/${PAID_DIR}`);
  }, 120_000);

  it("step 3: the reviewer's sheets and the report before the cost check, whose result is kept", () => {
    const names = STEP3.map((c) => c.join(" "));
    const at = (s: string) => names.findIndex((n) => n.includes(s));
    expect(at("cp ")).toBe(0);
    expect(at("review-sheets")).toBeGreaterThan(0);
    expect(at("results-report --write")).toBeGreaterThan(at("review-sheets"));
    expect(at("cost-check")).toBe(names.length - 1);
    expect(names.at(-1)).toContain(`--json ${PAID_DIR}/cost-check.json`);
  });

  it("let the runs' own files wait uncommitted between the steps, and nothing else", () => {
    const r = "docs/sprints/sommelier-3-mega/results/";
    expect(blockingChanges([`${r}p8-paid/main-v6-1.json`, `${r}p8-paid/review/x.csv`])).toEqual([]);
    expect(blockingChanges(["scripts/sommelier-eval/run.ts"])).toHaveLength(1);
    expect(
      blockingChanges([`${r}p8-build-frozen.json`, `${r}p8-definitive-scored.json`]),
    ).toHaveLength(2);
    const repo = outside();
    const git = (...a: string[]) => execFileSync("git", a, { cwd: repo, stdio: "ignore" });
    git("init", "-q");
    writeFileSync(join(repo, "a b.txt"), "x");
    expect(uncommittedPaths(repo)).toEqual(["a b.txt"]);
    expect(uncommittedPaths(join(repo, "does-not-exist"))).toBeNull();
  });
});

describe("the reviewer's sheets from the paid runs (step 3)", () => {
  it("are made over all v7 runs with every verdict empty, and are the columns the instructions name", async () => {
    const dir = outside();
    const paidDir = pathToFileURL(`${dir}/`);
    for (const n of [1, 2]) {
      const run = v1PlusAi({
        estimate: false,
        maxUsd: 1,
        parts: "check",
        env: APPROVED,
        provider: fakeModel(),
        ledger: Ledger.open(join(dir, `budget-${n}.json`), 1_000_000),
        set: "holdout-dev",
      });
      for (const s of scenariosOf("holdout-dev").slice(0, 8)) await run.engine.run(s);
      const sheet = join(dir, `holdout-dev-v7-${n}-removed.csv`);
      writeFileSync(
        sheetDataPath(sheet),
        JSON.stringify(run.sheet.map((a) => ({ ...a, run: `r${n}` }))),
      );
      writeFileSync(join(dir, `holdout-dev-v7-${n}.json`), JSON.stringify({ incomplete: n === 2 }));
    }
    const rows = await runMenuArm("menu", fakeModel());
    writeFileSync(join(dir, "menu-menu-1.json"), JSON.stringify({ incomplete: false, rows }));
    const r = writeReviewSheets(paidDir);
    expect(r.written).toEqual([SHEETS.removed, SHEETS.kept, SHEETS.menu]);
    expect(r.missing).toEqual([]);

    const instructions = readFileSync(new URL("paid-sheets-instructions.md", REVIEW_DIR), "utf8");
    const nl = readFileSync(new URL("paid-sheets-instructions.nl.md", REVIEW_DIR), "utf8");
    for (const file of Object.values(SHEETS)) {
      const text = readFileSync(join(dir, "review", file), "utf8");
      const table = parseCsv(text);
      const header = table.find((x) => x[0] === "row")!;
      const body = table.slice(table.indexOf(header) + 1).filter((x) => x.some((c) => c !== ""));
      expect(body.length, file).toBeGreaterThan(0);
      // Only the complete run (r1) is in the sheets: the incomplete one goes to a person on its own.
      if (file !== SHEETS.menu)
        expect(
          body.every((x) => x[1] === "r1"),
          file,
        ).toBe(true);
      const verdicts = header.flatMap((h, i) => (h.startsWith(VERDICT) ? [i] : []));
      expect(verdicts.length, file).toBeGreaterThan(0);
      expect(body.every((x) => verdicts.every((i) => (x[i] ?? "") === ""))).toBe(true);
      // The instructions name the file and every verdict column, word for word, in both languages.
      for (const doc of [instructions, nl]) {
        expect(doc, file).toContain(file);
        for (const i of verdicts)
          expect(doc, header[i]).toContain(header[i]!.slice(VERDICT.length));
      }
      // forms-check counts them when they come back.
      const s = summarizeForm(file, text)!;
      expect(s.verdictCells, file).toBe(verdicts.length * body.length);
      expect(s.complete).toBe(false);
    }
    // Once generated, they are expected back with the other forms.
    expect(expectedForms(new URL("review/", paidDir))).toEqual(
      expect.arrayContaining([...PAID_FORMS]),
    );
    expect(checkForms(outside(), new URL("review/", paidDir)).missing).toEqual(
      expect.arrayContaining([...PAID_FORMS]),
    );
    // Before the paid runs nothing of them is expected.
    expect(expectedForms(new URL("nothing-here/", paidDir))).not.toContain("check-removed");
  }, 120_000);
});

describe("the blind holdout's messages", () => {
  const dish = (id: string, good: string[] = ["chablis"]): HumanDish => ({
    id,
    en: "Kale stamppot with smoked sausage",
    nl: "Boerenkool met rookworst",
    question_en: "Kale stamppot tonight, which wine?",
    question_nl: "Boerenkool vanavond, welke wijn?",
    truth: { main: "pork", weight: 4, fat: 2, acid: 1, sweet: 0, heat: 0, umami: 1 },
    good,
    ok: [],
    why: "x",
    by: "cook 1",
  });
  it("never print a dish's name from its id, nor a label, of a part", () => {
    const part = Array.from({ length: SERIES.definitive.dishes }, (_, i) =>
      dish(`hh-d-${String(i + 1).padStart(2, "0")}`),
    );
    part[4] = dish("hh-d-boerenkool");
    expect(() => checkSeries(part, "definitive")).toThrow(
      /ids not of the definitive part.*dishes 5$/m,
    );
    try {
      checkSeries(part, "definitive");
    } catch (error) {
      expect((error as Error).message).not.toMatch(/boerenkool/);
    }
    const wrong = [dish("hh-boerenkool-met-worst", ["rioja-reservaa"])];
    expect(() => checkHumanDishes(wrong)).toThrow(/not a benchmark wine/);
    try {
      checkHumanDishes(wrong);
    } catch (error) {
      expect((error as Error).message).toMatch(/not a benchmark wine/);
      expect((error as Error).message).not.toMatch(/boerenkool|rioja/);
    }
  });
});
