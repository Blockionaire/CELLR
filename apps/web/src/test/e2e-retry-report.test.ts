import { describe, expect, it } from "vitest";
import { retryReport, type ReportedTest } from "../../e2e/retry-reporter";

// What CI's Playwright reporter says of a run (e2e/retry-reporter.ts), on made-up results: a test that passed only on
// its retry must be named as such, in the job summary and as an annotation, while the run itself stays green.
const test = (
  title: string,
  outcome: ReportedTest["outcome"],
  attempts: ReportedTest["attempts"],
): ReportedTest => ({
  project: "phone",
  file: "e2e/made-up.spec.ts",
  line: 12,
  title,
  outcome,
  attempts,
});
const RUN = {
  label: "playwright.config.ts · phone · suite core · shard 2 of 7",
  seconds: 90,
  status: "passed",
};

const first = test("passes at once", "expected", [{ status: "passed", seconds: 1.2 }]);
const retried = test("passes on the retry", "flaky", [
  { status: "timedOut", seconds: 30.9 },
  { status: "passed", seconds: 25.4 },
]);
const broken = test("fails twice", "unexpected", [
  { status: "failed", seconds: 4 },
  { status: "failed", seconds: 5 },
]);
const skipped = test("is skipped here", "skipped", [{ status: "skipped", seconds: 0 }]);
const neverRan = test("was never started", "skipped", []);
const interrupted = test("was cut off", "skipped", [{ status: "interrupted", seconds: 3 }]);

describe("the retry report", () => {
  it("names a test that passed only on retry, in the summary and as a warning", () => {
    const report = retryReport([first, retried, skipped], RUN);
    expect(report.counts).toEqual({
      tests: 3,
      passedFirstTime: 1,
      passedOnRetry: 1,
      failed: 0,
      skipped: 1,
      didNotRun: 0,
    });
    expect(report.passedOnRetry).toEqual([retried]);
    expect(report.markdown).toContain("**Passed only on retry: 1.**");
    expect(report.markdown).toContain(
      "| [phone] e2e/made-up.spec.ts:12 › passes on the retry | timedOut after 30.9 s | passed after 25.4 s |",
    );
    expect(report.markdown).toContain("| 3 | 1 | 1 | 0 | 1 | 0 | 1.5 min | passed |");
    expect(report.markdown).not.toContain("passes at once");
    expect(report.commands).toEqual([
      "::warning title=Passed only on retry::[phone] e2e/made-up.spec.ts:12 › passes on the retry (first attempt: timedOut after 30.9 s)",
    ]);
  });

  it("says so when nothing needed a retry", () => {
    const report = retryReport([first, skipped], RUN);
    expect(report.markdown).toContain("**Passed only on retry: none.**");
    expect(report.markdown).not.toContain("Failed on every attempt");
    expect(report.commands).toEqual([]);
  });

  it("keeps a real failure apart from a retried pass", () => {
    const report = retryReport([first, retried, broken], { ...RUN, status: "failed" });
    expect(report.counts).toMatchObject({ passedFirstTime: 1, passedOnRetry: 1, failed: 1 });
    expect(report.failed).toEqual([broken]);
    expect(report.markdown).toContain("**Failed on every attempt: 1.**");
    expect(report.markdown).toContain(
      "| [phone] e2e/made-up.spec.ts:12 › fails twice | failed after 4.0 s | failed after 5.0 s |",
    );
    expect(report.commands).toHaveLength(2);
    expect(report.commands[1]).toBe(
      "::error title=Failed on every attempt::[phone] e2e/made-up.spec.ts:12 › fails twice (failed after 4.0 s; failed after 5.0 s)",
    );
  });

  it("counts a test that never ran or was cut off as not run, not as skipped or passed", () => {
    const report = retryReport([first, skipped, neverRan, interrupted], {
      ...RUN,
      status: "interrupted",
    });
    expect(report.counts).toMatchObject({ passedFirstTime: 1, skipped: 1, didNotRun: 2 });
  });

  it("cannot be made to write another annotation or table cell by a test's title", () => {
    const sly = test("50% | done\n::error::made up `x` <b>", "flaky", [
      { status: "failed", seconds: 1 },
      { status: "passed", seconds: 1 },
    ]);
    const report = retryReport([sly], RUN);
    expect(report.commands).toHaveLength(1);
    expect(report.commands[0]).not.toContain("\n");
    expect(report.commands[0]).toContain("50%25 | done%0A::error::made up");
    const row = report.markdown.split("\n").find((line) => line.includes("made up"));
    expect(row).toContain("50% \\| done ::error::made up \\`x\\` \\<b\\>");
    // still one row of three cells
    expect(row?.replace(/\\\|/g, "").split("|")).toHaveLength(5);
  });
});
