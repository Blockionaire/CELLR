import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  backupOverLimit,
  parseWijnkelderBackup,
  planOverLimit,
  planWijnkelderImport,
  slimBackupTooBig,
  slimWijnkelderBackup,
} from "@cellr/domain";
import { describe, expect, it } from "vitest";

const root = (path: string) => fileURLToPath(new URL(`../../../../../${path}`, import.meta.url));
const planned = (...options: string[]) => {
  const file = execFileSync(
    process.execPath,
    [root("scripts/invented-wijnkelder-backup.mjs"), ...options],
    { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 },
  );
  const parsed = parseWijnkelderBackup(file);
  if (!parsed.ok) throw new Error(parsed.error);
  const backup = slimWijnkelderBackup(parsed.backup);
  const plan = planWijnkelderImport(backup, { currency: "EUR", language: "en" });
  return {
    report: plan.report,
    vintages: new Set(plan.bottles.map((b) => `${b.wineKey}|${b.year}`)).size,
    refused: backupOverLimit(backup) ?? planOverLimit(plan) ?? slimBackupTooBig(backup),
  };
};

/** The invented files for the try on staging: what the runbook says of them is what the app makes of them. */
describe("the invented backups of the runbook (docs/MIGRATIONS.md §2l)", () => {
  const runbook = readFileSync(root("docs/MIGRATIONS.md"), "utf8").replace(/\s+/g, " ");

  it("the ordinary one", () => {
    const { report, refused } = planned();
    expect(refused).toBe(false);
    expect(report.counts).toMatchObject({
      ...{ bottlesInCellar: 4000, bottlesOpened: 1000, wines: 500, units: 5 },
      ...{ tastings: 500, wishes: 100, values: 500, unplaced: 8 },
    });
    expect(report.warnings).toMatchObject([{ code: "spot-taken", count: 46 }]);
    expect(report.skipped).toEqual([]);
    expect(runbook).toContain(
      "The review says 4000 bottles in the cellar, 1000 opened, 500 wines, 5 racks, 500 ratings, 100 wishes and 500 own values, and that 46 bottles shared a spot and 8 have none yet.",
    );
  });

  it("the largest one is as large as the app takes, and no larger", () => {
    const { report, vintages, refused } = planned("--largest");
    expect(refused).toBe(false);
    expect(vintages).toBe(5000);
    expect(report.counts).toMatchObject({
      ...{ bottlesInCellar: 4000, bottlesOpened: 1000, wines: 2500, units: 200 },
      ...{ tastings: 10_000, wishes: 2500, values: 4000, unplaced: 0 },
    });
    expect(report.warnings).toEqual([]);
    expect(report.skipped).toEqual([]);
    expect(runbook).toContain(
      "The review says 4000 bottles in the cellar, 1000 opened, 2500 wines, 200 racks, 10,000 ratings, 2500 wishes and 4000 own values, and nothing about spots.",
    );
  });
});
