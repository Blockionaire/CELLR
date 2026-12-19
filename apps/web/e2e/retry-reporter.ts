import fs from "node:fs";
import path from "node:path";
import type { FullConfig, FullResult, Reporter, Suite, TestCase } from "@playwright/test/reporter";

/**
 * RETRIES MADE VISIBLE (playwright.config.ts, CI only).
 *
 * CI gives a failed test one more attempt, and a test that passes on that retry leaves its job green: the only trace
 * was a line in the middle of the job's log. This reporter says it where a person looks: one warning annotation per
 * test that passed only on retry, and a table in the job's summary with what ran first time, what needed the retry
 * and what failed on every attempt. It also writes the same facts with every test's duration to
 * `test-results/retry-report.json`, which the job already uploads, so shard durations can be measured without
 * reading logs.
 *
 * It reports; it decides nothing: no retry, timeout, exit code or test is changed by it. It writes a test's name,
 * status and duration only, never an error message or a page's content: what a failure of the production-equivalent
 * spec says could describe that server (ci.yml keeps its results out of the artifact for the same reason).
 */

export type Attempt = {
  status: "passed" | "failed" | "timedOut" | "skipped" | "interrupted";
  seconds: number;
};
export type ReportedTest = {
  project: string;
  /** as the list reporter prints it: relative to the config, with forward slashes */
  file: string;
  line: number;
  title: string;
  /** Playwright's own verdict: `flaky` is "failed, then passed on a retry" */
  outcome: "expected" | "flaky" | "unexpected" | "skipped";
  attempts: Attempt[];
};
export type RetryReport = {
  counts: {
    tests: number;
    passedFirstTime: number;
    passedOnRetry: number;
    failed: number;
    skipped: number;
    didNotRun: number;
  };
  passedOnRetry: ReportedTest[];
  failed: ReportedTest[];
  /** Markdown for the job summary */
  markdown: string;
  /** GitHub workflow commands (annotations), one per line */
  commands: string[];
};

const nameOf = (t: ReportedTest) => `[${t.project}] ${t.file}:${t.line} › ${t.title}`;
const took = (a: Attempt) => `${a.status} after ${a.seconds.toFixed(1)} s`;
// A table cell: one line, and no character that ends the cell or starts markup.
const cell = (s: string) =>
  s
    .replace(/[\r\n]+/g, " ")
    .replace(/[\\|`<>]/g, (c) => `\\${c}`)
    .trim();
// A workflow command's message and its properties (GitHub's own escaping rules).
const message = (s: string) => s.replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
const property = (s: string) => message(s).replace(/:/g, "%3A").replace(/,/g, "%2C");

function table(tests: ReportedTest[]): string[] {
  return [
    "| Test | First attempt | Last attempt |",
    "| --- | --- | --- |",
    ...tests.map((t) => {
      const first = t.attempts[0];
      const last = t.attempts.at(-1);
      return `| ${cell(nameOf(t))} | ${first ? took(first) : "-"} | ${last && t.attempts.length > 1 ? took(last) : "-"} |`;
    }),
  ];
}

export function retryReport(
  tests: ReportedTest[],
  run: { label: string; seconds: number; status: string },
): RetryReport {
  // Playwright calls a test "skipped" both when it was skipped on purpose and when the run stopped before or during
  // it (no attempt, or an interrupted one): the second kind is said apart, so a cut-off run never reads as complete.
  const skippedOnPurpose = (t: ReportedTest) =>
    t.outcome === "skipped" && t.attempts.some((a) => a.status === "skipped");
  const passedOnRetry = tests.filter((t) => t.outcome === "flaky");
  const failed = tests.filter((t) => t.outcome === "unexpected");
  const counts = {
    tests: tests.length,
    passedFirstTime: tests.filter((t) => t.outcome === "expected").length,
    passedOnRetry: passedOnRetry.length,
    failed: failed.length,
    skipped: tests.filter(skippedOnPurpose).length,
    didNotRun: tests.filter((t) => t.outcome === "skipped" && !skippedOnPurpose(t)).length,
  };

  const markdown = [
    `### Playwright · ${cell(run.label)}`,
    "",
    "| Tests | Passed first time | Passed only on retry | Failed | Skipped | Did not run | Wall time | Result |",
    "| --- | --- | --- | --- | --- | --- | --- | --- |",
    `| ${counts.tests} | ${counts.passedFirstTime} | ${counts.passedOnRetry} | ${counts.failed} | ${counts.skipped} | ${counts.didNotRun} | ${(run.seconds / 60).toFixed(1)} min | ${cell(run.status)} |`,
    "",
    ...(passedOnRetry.length > 0
      ? [
          `**Passed only on retry: ${passedOnRetry.length}.** The first attempt failed and the retry passed, so these do not fail the job.`,
          "",
          ...table(passedOnRetry),
        ]
      : ["**Passed only on retry: none.** Every test that passed did so on its first attempt."]),
    "",
    ...(failed.length > 0
      ? [`**Failed on every attempt: ${failed.length}.**`, "", ...table(failed), ""]
      : []),
  ].join("\n");

  const commands = [
    ...passedOnRetry.map(
      (t) =>
        `::warning title=${property("Passed only on retry")}::${message(
          `${nameOf(t)} (first attempt: ${t.attempts[0] ? took(t.attempts[0]) : "unknown"})`,
        )}`,
    ),
    ...failed.map(
      (t) =>
        `::error title=${property("Failed on every attempt")}::${message(
          `${nameOf(t)} (${t.attempts.map(took).join("; ")})`,
        )}`,
    ),
  ];
  return { counts, passedOnRetry, failed, markdown, commands };
}

export default class RetryReporter implements Reporter {
  private config: FullConfig | undefined;
  private suite: Suite | undefined;

  onBegin(config: FullConfig, suite: Suite) {
    this.config = config;
    this.suite = suite;
  }

  private reported(test: TestCase): ReportedTest {
    const base = this.config?.configFile ? path.dirname(this.config.configFile) : process.cwd();
    // titlePath: root, project, file, then the describes and the test's own title
    return {
      project: test.parent.project()?.name ?? "",
      file: path.relative(base, test.location.file).split(path.sep).join("/"),
      line: test.location.line,
      title: test.titlePath().slice(3).join(" › "),
      outcome: test.outcome(),
      attempts: test.results.map((r) => ({ status: r.status, seconds: r.duration / 1000 })),
    };
  }

  onEnd(result: FullResult) {
    const config = this.config;
    if (!config || !this.suite) return;
    const tests = this.suite.allTests().map((t) => this.reported(t));
    // `--list` ends here too, with no attempt of any test: nothing ran, so there is nothing to report.
    if (!tests.some((t) => t.attempts.length > 0)) return;
    const label = [
      config.configFile ? path.basename(config.configFile) : "playwright",
      [...new Set(tests.map((t) => t.project))].join(" + "),
      process.env.E2E_SUITE ? `suite ${process.env.E2E_SUITE}` : "",
      config.shard ? `shard ${config.shard.current} of ${config.shard.total}` : "",
    ]
      .filter(Boolean)
      .join(" · ");
    const run = { label, seconds: result.duration / 1000, status: result.status };
    const report = retryReport(tests, run);

    // Reporting must never turn a run red or hide the list reporter's own output: a write that fails is said, no more.
    try {
      const summary = process.env.GITHUB_STEP_SUMMARY;
      if (summary) fs.appendFileSync(summary, report.markdown + "\n");
      else console.log("\n" + report.markdown);
      const out = config.projects[0]?.outputDir;
      if (out) {
        fs.mkdirSync(out, { recursive: true });
        fs.writeFileSync(
          path.join(out, "retry-report.json"),
          JSON.stringify({ ...run, counts: report.counts, tests }, null, 1),
        );
      }
    } catch (error) {
      console.log(`retry report: could not be written (${(error as Error).name})`);
    }
    // Annotations are read from the step's output, each on a line of its own.
    for (const command of report.commands) console.log(command);
  }

  printsToStdio() {
    return false;
  }
}
