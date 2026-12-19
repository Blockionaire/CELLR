# TST baseline — CI and test quality, 2026-12-18

TST phase 1 evidence for TST-001-A/B/C, TST-003, TST-004 and TST-006 ([handover](../handovers/ci-test-quality.md)). CI and test facts only: read from GitHub Actions job metadata and job logs of this repository, and from a local run. No hosted project, deployment, account or user data was read. Baseline commit `f839f46f` (`main` after #243); the application code is unchanged since `f776f7a2` (the commits after it change `docs/` and `AGENTS.md` only), so the eight most recent runs below are repeated runs of one application tree.

Method: for the twelve most recent completed runs of `ci.yml` on `main` (push and nightly schedule), the job list (`actions/runs/<id>/jobs`) gives each job's duration and result, and the log of each of the 168 end-to-end shard jobs gives Playwright's list-reporter output: every test's status and duration, and the `flaky` summary that names a test that failed and then passed on its retry. All 12 runs were first attempts (no job was re-run). The 21,504 test lines parsed agree with every shard's own totals.

## 1. End-to-end baseline: twelve runs on main

Every run: 14 shard jobs, all green; the profile job and the aggregate result green. `Retried` is a test that failed its first attempt and passed on its one retry. No test failed on both attempts in any run.

| Run         | Event    | Commit     | Tests | Passed first time | Retried | Failed | Skipped | Longest shard job | All shard jobs |
| ----------- | -------- | ---------- | ----- | ----------------- | ------- | ------ | ------- | ----------------- | -------------- |
| 50295380176 | push     | `f839f46f` | 1794  | 1563              | 1       | 0      | 230     | 18.5 min          | 192.5 min      |
| 50266460826 | schedule | `96fdd277` | 1794  | 1564              | 0       | 0      | 230     | 22.4 min          | 205.3 min      |
| 50023054823 | schedule | `96fdd277` | 1794  | 1564              | 0       | 0      | 230     | 18.3 min          | 186.0 min      |
| 49842450470 | push     | `96fdd277` | 1794  | 1563              | 1       | 0      | 230     | 23.7 min          | 208.4 min      |
| 49817041816 | schedule | `f776f7a2` | 1794  | 1563              | 1       | 0      | 230     | 20.8 min          | 198.5 min      |
| 49668622876 | schedule | `f776f7a2` | 1794  | 1564              | 0       | 0      | 230     | 18.8 min          | 192.7 min      |
| 49367063492 | schedule | `f776f7a2` | 1794  | 1563              | 1       | 0      | 230     | 19.1 min          | 205.5 min      |
| 49284345775 | push     | `f776f7a2` | 1794  | 1563              | 1       | 0      | 230     | 25.9 min          | 216.3 min      |
| 49278812173 | push     | `32052694` | 1790  | 1560              | 1       | 0      | 229     | 18.5 min          | 183.6 min      |
| 49275795517 | push     | `008ccf0a` | 1790  | 1559              | 2       | 0      | 229     | 16.9 min          | 184.4 min      |
| 49271273286 | push     | `bd1816de` | 1782  | 1553              | 0       | 0      | 229     | 21.0 min          | 186.9 min      |
| 49173205064 | push     | `1c134657` | 1782  | 1553              | 0       | 0      | 229     | 22.4 min          | 210.2 min      |

- 12 of 12 runs green. By first attempts, 5 of 12 runs were clean and 7 needed a retry somewhere (8 retried passes in all).
- The suite is 1,794 tests (1,396 core and 398 3D), not the "about 1,270" in the comment of `ci.yml`'s `e2e` job. 230 are skipped in every run (175 core, 55 3D).
- Environment, identical in all 12 runs: runner image `ubuntu-24.04` version `20261129.29.1`, Playwright 1.64.0, Chromium headless shell build 1248 (Chrome for Testing 156.0.8078.4), 2 workers per shard.

## 2. Tests that passed only on retry

| Test                                                                                            | Retried in      | Shard  | First attempt                                                                                                                                 |
| ----------------------------------------------------------------------------------------------- | --------------- | ------ | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `[phone] storage-gallery.spec.ts:238` a glass door does not get in the way of choosing a bottle | 3 of 12 runs    | 3D 2   | Test timeout of 30 s (runs 49367063492, 49817041816, 50295380176); once seen waiting for `data-showcase="idle"` while it stayed `"returning"` |
| `[phone] scan.spec.ts:512` a batch of different wines: each photo is read once and checked      | 1 (49284345775) | core 2 | The accessibility audit reported one `color-contrast` violation                                                                               |
| `[desktop] home-hero.spec.ts:158` no picture yet, a wine invited for photos                     | 1 (49842450470) | core 5 | The dialog "A photo of the bottle" was not visible within 5 s after Enter on the empty bottle place                                           |
| `[desktop] filters.spec.ts:254` sorting reorders without losing anything, and places filter too | 1 (49278812173) | core 5 | Test timeout of 30 s while clicking the Filter button                                                                                         |
| `[phone] admin-mobile.spec.ts:124` the header and tab bar reach every page                      | 1 (49275795517) | core 1 | `toHaveURL(/admin/wines)` saw `/admin/bottle-photos` for 5 s after a tap in the menu sheet                                                    |
| `[desktop] drink.spec.ts:116` filter by what can be opened, and sort by what to open first      | 1 (49275795517) | core 5 | The list still showed five wines 5 s after "Show 1 wine"                                                                                      |

- `storage-gallery.spec.ts:238 [phone]` is the one repeat offender: 3 first-attempt failures in 12 runs, all three on the current application tree (3 of 8). When it passes first time it takes 27 s (median) and up to 31 s, against a test timeout of 30 s: it runs at its limit on the software-WebGL runner. The same test on `desktop` takes 17 s and never failed. For SC3 (TST-003-A, related to #79): the test needs less work per run or to be split; the logs do not show whether the showcase really stays in `returning` or is only slow. Not changed here (a longer timeout is not a fix).
- The other five each occurred once. `scan.spec.ts:512` is a batch-scan test (#222 asks for a flaky one to be fixed) and its failure is of the kind #193 describes, a contrast audit that fails once and passes on the retry, possibly taken while the screen is still changing: for SCN. The last three occurred on commits before `f776f7a2` and were not seen on the current tree in 8 runs.
- Tests named in open issues, in these 12 runs: `sprint-s.spec.ts:104 [phone]` (#78) passed first time 12 of 12; `storage-showcase.spec.ts:82 [desktop]` (#79) passed first time 12 of 12, taking 138 s (median) to 210 s; `cellar3d.spec.ts:171` (#102) passed first time 12 of 12 on both projects. This is evidence that they did not recur here, not that they are fixed.

## 3. Shard durations

Job duration (checkout to artifact upload) over the 12 runs, in minutes; tests and skipped as in the latest run. The job limit is 30 minutes. A job spends a steady 1.8 minutes outside Playwright (install, browser, build, upload).

| Shard  | Tests | Skipped | Min  | Median | Max  |     | Shard | Tests | Skipped | Min  | Median | Max  |
| ------ | ----- | ------- | ---- | ------ | ---- | --- | ----- | ----- | ------- | ---- | ------ | ---- |
| core 1 | 195   | 13      | 12.3 | 15.6   | 19.2 |     | 3D 1  | 63    | 11      | 12.2 | 12.8   | 18.7 |
| core 2 | 199   | 10      | 14.6 | 16.1   | 25.9 |     | 3D 2  | 53    | 6       | 6.8  | 8.7    | 10.9 |
| core 3 | 195   | 34      | 12.1 | 13.6   | 17.6 |     | 3D 3  | 52    | 4       | 6.9  | 8.4    | 12.5 |
| core 4 | 208   | 50      | 15.2 | 17.4   | 21.0 |     | 3D 4  | 66    | 19      | 12.5 | 15.1   | 22.4 |
| core 5 | 198   | 19      | 15.4 | 16.8   | 23.7 |     | 3D 5  | 54    | 6       | 8.4  | 9.6    | 14.0 |
| core 6 | 195   | 14      | 13.2 | 14.8   | 18.6 |     | 3D 6  | 52    | 0       | 6.9  | 8.4    | 12.3 |
| core 7 | 206   | 35      | 12.9 | 18.2   | 18.8 |     | 3D 7  | 58    | 9       | 12.6 | 14.4   | 20.3 |

- No shard reached the limit in 168 jobs. The longest was 25.9 minutes (core 2, run 49284345775): 4.1 minutes of room.
- The spread of one shard on one tree is wide: the slowest run of a shard took up to 1.49 times (core) and 1.62 times (3D) its own median, with the same tests and no retry to explain it. Runner speed, not the suite, decides the worst case.
- A shard's wall time is its tests' time divided by its 2 workers (ratio 1.03 to 1.04), so test time predicts wall time well.
- Other jobs, median (min to max) over the 12 runs: format, lint, types and unit tests 4.4 (3.6 to 5.9); design visual regression 4.3 (3.4 to 6.0); backup and recovery 3.8 (3.1 to 4.1); database 2.5 (2.1 to 3.3); real Supabase stack 1.9 (1.5 to 2.2); architecture 0.5; dependency audit 0.4; profile 0.4; secret scan 0.2; migration integrity 0.1. All green in all 12 runs.

## 4. Local checks on the baseline commit

Windows 11, Node 22.24.0, pnpm 10.28.0, commit `f839f46f`, no Docker (so no local stack and no local end-to-end run). The same commit is green in CI (run 50295380176, job "Format · lint · types · unit tests": format 42 s, lint 53 s, typecheck 54 s, unit tests 101 s).

| Check                            | Result | Duration | Note                                                                                              |
| -------------------------------- | ------ | -------- | ------------------------------------------------------------------------------------------------- |
| `pnpm install --frozen-lockfile` | pass   | 614 s    |                                                                                                   |
| `pnpm format:check`              | fail   | 322 s    | 1,885 files reported; with line endings left as they are (`--end-of-line auto`) every file passes |
| `pnpm lint`                      | pass   | 332 s    | 2 warnings (`import/no-anonymous-default-export` in the two WebKit configs)                       |
| `pnpm typecheck`                 | pass   | 416 s    |                                                                                                   |
| `pnpm test`                      | fail   | 1,308 s  | 98 of 6,077 tests failed, in 27 files of 5 packages; `scan-eval` passed                           |

Both failures come from this machine, not from the commit:

- **Format.** Git on this machine checks text files out with CRLF (`core.autocrlf=true` in the system configuration; the repository has no `.gitattributes`), and Prettier's default is LF, so every text file is reported.
- **Unit tests.** 36 failures are timeouts (the default 5 s, or a test's or hook's own 10 to 30 s) on a slow disk, among them four register tests and twelve cases of `quantity-planner.test.tsx`; 15 are explicit path or operating-system errors (`/tmp/…` paths, a backslash in an expected path, `symlink` not permitted, a module path with its separators lost); the other 47 are assertions in tests that compare paths, generated text or the output of shell scripts (not traced one by one). By package: domain 1, storage-backup 4, web 36, catalog-tools 48, sommelier-eval 9.
- `node apps/web/scripts/e2e-suites-check.mjs` cannot start here (`spawnSync pnpm ENOENT`: on Windows `pnpm` is a `.cmd` file).

The same checks on this branch (`ead30fec`, same machine): format with line endings left as they are passes (341 s), lint passes (283 s), typecheck passes (73 s), and `pnpm test` fails 75 tests: 72 of the 98 above and 3 others, all three timeouts at 5 s in tests this change does not touch, while 26 that failed before passed. The set of failing tests is not stable on this machine, so a local comparison before and after cannot be exact; the new unit test passes, and the pull request's own run (50311539401) is green on Linux.

So on a Windows machine the documented pre-finish command cannot be green today, and CI on Linux is the only authoritative result. Two small fixes would change that (not made here): a `.gitattributes` with `* text=auto eol=lf`, and the Windows portability of the tests above.

**TST-004 (#166).** `packages/domain/src/sommelier-check.review.test.ts` on this commit counts work (reads of a cellar wine's fields at 300 and 3,000 wines) instead of timing it; the wall-clock version is kept in `sommelier-check.timing.ts`, outside the pull-request job. It passed in the local run above, on a machine slow enough to time out 36 other tests, and the unit-test job was green in 12 of 12 runs. Evidence for proposing closure of #166; the decision is the owner's.

**TST-006.** Dependency audit on this commit and lockfile (run 50295380176, 2026-12-18): `pnpm audit --prod` reports 3 advisories, 0 critical, 0 high, 2 moderate, 1 low (GHSA-rfgr-cjwv-66j6 in `semver` 7.8.5 through `scan-eval > sharp` and 6.3.1 through `web > next > styled-jsx > @babel/core`; GHSA-g7r4-m6w7-qqqr in `esbuild` 0.27.7 through `catalog-tools > tsx`, a development server on Windows). The gate passes with no exception in `scripts/audit/audit-exceptions.json`. Reachability of the two `semver` paths was not analysed here.

## 5. What this change adds

- **Retries are visible.** In CI, `apps/web/e2e/retry-reporter.ts` names every test that passed only on its retry in the job's summary, as a warning annotation on the run, and in `test-results/retry-report.json` in the job's artifact (with every test's duration, so section 3 can be repeated without reading logs). Before, such a test left a green job and one line in its log: the 8 retried passes above were found only by parsing 168 logs. It reports names, statuses and durations, never an error message. No retry, timeout, exit code or test changed.
- **Scanner specs in WebKit, by hand.** A run started by hand with `webkit_scanner` runs `playwright.webkit-scanner.config.ts` (68 tests in 7 files, iPhone 13 size) as the job `e2e-webkit-scanner`, with the `e2e` job's set-up and no secret. It never runs on a pull request, a push or the nightly schedule, and the end-to-end result does not wait for it.
- Verified before the run below: a unit test of the report (5 tests), and a real Playwright 1.64 run without a browser in which a test made to fail once was reported as a retried pass and a test made to fail twice as a failure (TST-003-B).

## 6. Manual run on this branch (run 50311573229)

`workflow_dispatch` on `tst/phase1-baseline` at `ead30fec`, inputs `features: off`, `profile: approved`, `webkit_scanner: true`. One run, first attempt, no job re-run. Same runner image, Playwright and Chromium build as the baseline; WebKit 27.2 (Playwright build 2370). The pull request's own run (50311539401) skipped every end-to-end job, the WebKit job included, as intended.

**Core and 3D (Chromium).** 14 of 14 shards green, the profile job and the end-to-end result green: 1,794 tests, 1,562 passed first time, 2 passed only on retry, 0 failed, 230 skipped. Job minutes: core 13.9, 22.9, 13.4, 15.3, 23.4, 15.8, 18.7; 3D 12.7, 6.8, 9.2, 22.3, 9.4, 11.2, 14.2 (209.1 in all; longest 23.4). Every other job green.

| Retried in this run                                                                        | Shard  | First attempt                                                                | Class                  |
| ------------------------------------------------------------------------------------------ | ------ | ---------------------------------------------------------------------------- | ---------------------- |
| `[phone] scan-sessions-api.spec.ts:348` a scan without a session is exactly what it was    | core 2 | The fake model counted 2 calls for the photo's size where the test expects 1 | Test isolation         |
| `[desktop] drink.spec.ts:116` filter by what can be opened, and sort by what to open first | core 5 | The list still showed five wines 5 s after "Show 1 wine" (expected one)      | Unclear; product owner |

- `scan-sessions-api.spec.ts:348`: the fake model counts calls per photo size, and each scan spec makes its "unique" sizes with its own formula over overlapping ranges (`uniqueSize` in `scan-api`, `scan-sessions-api`, `scan-resolver`, `scan.spec`, `scanner2-kit`), so two tests running side by side can meet on one size. This matches the shared counter described in `docs/sprints/scanner-2/REPORT-A1.md` §9. Test infrastructure, for SCN with TST: one generator for all scan specs, or a counter per test. Not changed here: it touches five spec files, and the collision itself was not proven from this run's log.
- `drink.spec.ts:116 [desktop]`: the second first-attempt failure of this test in 13 runs (the other in run 49275795517), both in core 5, both with the same symptom at a different step: a filter was chosen and applied, and the cellar list had not changed 5 s later. Either the list is slow to follow the filter on a busy runner or a filter is lost when the sheet closes; the log cannot tell which. Neither scanner nor 3D: for the owner of the cellar list, with the trace of a failing attempt.

**The reporter in a real run.** Both retried passes appear as "Passed only on retry" warning annotations on their jobs, and the WebKit job carries one such warning and three "Failed on every attempt" errors. Each job's artifact holds `test-results/retry-report.json` (checked for 3D shard 2: 53 tests, 47 passed first time, 6 skipped, 309 s).

**Scanner specs in WebKit.** Job red, as a job of its own; 15.5 minutes, 13.4 of them Playwright, 2 workers. 68 tests: 64 passed first time, 1 passed only on retry, 3 failed on both attempts, 0 skipped.

| Spec                          | Tests | Passed first time | Retried | Failed |
| ----------------------------- | ----- | ----------------- | ------- | ------ |
| `scanner2.spec.ts`            | 27    | 25                | 0       | 2      |
| `scanner2-placement.spec.ts`  | 16    | 16                | 0       | 0      |
| `scanner2-photos.spec.ts`     | 6     | 5                 | 1       | 0      |
| `scanner2-quantities.spec.ts` | 6     | 6                 | 0       | 0      |
| `scanner2-recovery.spec.ts`   | 6     | 5                 | 0       | 1      |
| `scanner2-profiles.spec.ts`   | 4     | 4                 | 0       | 0      |
| `scanner2-security.spec.ts`   | 3     | 3                 | 0       | 0      |

| Test                                                                                                                   | Result  | What happened                                                                                                  | Class                                |
| ---------------------------------------------------------------------------------------------------------------------- | ------- | -------------------------------------------------------------------------------------------------------------- | ------------------------------------ |
| `scanner2.spec.ts:821` a photo that was still being read when the app went away comes back paused                      | Failed  | The batch kept on the device holds 2 items and 0 photos; the test expects 1 photo                              | Test set-up (private WebKit context) |
| `scanner2.spec.ts:924` signing out lets go of the batch kept on this device                                            | Failed  | The same: 0 photos stored where 1 is expected, before the part of the test that signs out                      | Test set-up (private WebKit context) |
| `scanner2-recovery.spec.ts:225` a reading the server answered but the page never received is taken over after a reload | Failed  | The held-back model answer never reached the page: the test's own counter of answers stayed 0 for 30 s         | Test set-up, cause not established   |
| `scanner2-photos.spec.ts:328` for a new wine the invitation sits above the wine's fields, on the first screen          | Retried | First attempt: the invitation's lower edge was at 520.8 px, 4.8 px below the top of the fixed Add bar (516 px) | Product, to confirm (SCN)            |

- The three failures are the three reported from the first WebKit run in a container (`docs/sprints/scanner-2/REPORT-A2.md` §7): they reproduce on a GitHub runner, on both attempts. Two expect a photo to be kept on the device, which a private WebKit context cannot do (files in IndexedDB); the app then behaves as it documents for a private window. The third holds a model answer back with `route.fetch`, which did not return under WebKit; its cause is still not established, so a product fault in recovery after a reload is not excluded by this run. For SCN: decide per test whether WebKit gets a persistent context, a WebKit-specific expectation, or a device check instead. Nothing was skipped or changed to make the job green.
- `scanner2-photos.spec.ts:328` is new evidence: on its first attempt in WebKit the photo invitation reached 4.8 px under the fixed Add bar, and on the retry it did not. A layout that depends on timing (a font or an image arriving after the measurement) is the likely kind, and that is the app's behaviour, not the test's. For SCN, with RED for the fixed bar; one sample, so first to be repeated.
- Not said by this run: anything about the service worker (blocked), the camera, permission prompts, the on-screen keyboard or iOS itself.

## 7. Shard rebalance proposal (TST-001-A): proposed, not applied

The measurements do not call for a change today: no shard reached the limit in 168 jobs and the worst had 4.1 minutes of room. They do show where the room is thin and what would widen it. Predictions use each test's median duration over the eight runs of the current tree, in Playwright's order, split by count; replaying the present layout this way lands within 1.4 minutes of every observed median, so read the predictions as plus or minus 1.5 minutes. "Slowest runner seen" multiplies Playwright's time by the largest slow-down one shard showed against its own median (1.49 for core, 1.62 for 3D).

| Layout                                                                              | Jobs | Longest shard, median job | Same on the slowest runner seen | Runner minutes |
| ----------------------------------------------------------------------------------- | ---- | ------------------------- | ------------------------------- | -------------- |
| Core today: 7 shards by count                                                       | 7    | 18.6 (observed 18.4)      | 26.9 (observed 25.9)            | 117            |
| Core: 8 shards by count                                                             | 8    | 17.1                      | 24.6                            | 119            |
| Core: 9 shards by count                                                             | 9    | 16.1                      | 23.2                            | 120            |
| Core: 7 shards if balanced by time (lower bound)                                    | 7    | 16.7                      | 24.0                            | 117            |
| 3D today: 7 shards by count                                                         | 7    | 17.5 (observed 17.1)      | 27.2 (observed 22.4)            | 82             |
| 3D: 9 shards by count                                                               | 9    | 14.6                      | 22.4                            | 85             |
| 3D as two suites: heavy (precision, showcase, quick-add) in 3 shards, the rest in 4 | 7    | 14.3                      | 22.1                            | 82             |
| 3D as two suites: heavy (precision, showcase) in 3 shards, the rest in 5            | 8    | 12.6                      | 19.2                            | 83             |
| 3D: 7 shards if balanced by time (lower bound)                                      | 7    | 11.6                      | 17.7                            | 82             |

- **Core.** The split by count is already close to even: 12 to 17 minutes of Playwright time per shard against 14.9 if perfectly balanced. Two files carry the weight, `placement.spec.ts` (13.5 minutes of test time) and `rack-builder.spec.ts` (11.2), and they sit together in shards 2 and 5, the two shards with the worst runs. The manual run of section 6 agrees: its longest jobs were core 5 (23.4), core 2 (22.9) and 3D 4 (22.3). An eighth shard buys about 1.3 minutes on the longest shard for one more job. Proposal: go to 8 core shards only when a core shard's median passes 20 minutes or a run passes 27; until then leave it.
- **3D.** This is where the imbalance is: shards 1, 4 and 7 take 13 to 17 minutes and shards 2, 3, 5 and 6 take 8 to 10, because a few tests of 2 to 5 minutes each (`cellar3d-precision.spec.ts`, 19.6 minutes in 12 tests, and `storage-showcase.spec.ts`, 23.7 minutes) land together, on `desktop`. More shards by count do not separate them (9 shards still leave one at 14.6). Giving those specs shards of their own does, the way `THREE_D_SPECS` was split off for #77: with `cellar3d-precision` and `storage-showcase` as a third suite in 3 shards and the rest of 3D in 5, the longest 3D job goes from 17.1 to about 12.6 minutes (median) for one more job, and the modelled worst case from 27 to about 19.
- **What a rebalance must keep.** `e2e-suites-check.mjs` extended to the third suite (the suites together are exactly the whole suite, none in two), the same 1,794 test identities before and after, and the measurement repeated on the new layout with `retry-report.json`. One 3D test takes up to 366 s on its own; if it fails and is retried, its shard grows by that much, whatever the layout.

## 8. Open risks and what is not verified

- **A retried pass still fails nothing.** The reporter makes it visible in each job; nothing counts it across runs or stops a merge. One test (`storage-gallery.spec.ts:238 [phone]`) failed its first attempt in 3 of 13 runs, and with the manual run 8 of 13 runs needed a retry somewhere.
- **End-to-end does not run on pull requests** (register risk R-CI-1): the reporter and the WebKit job were exercised by one manual run (section 6), not by this pull request's own checks.
- **WebKit on Linux is not Safari.** No camera, no permission prompt, the service worker blocked, a private context. Physical iPhone evidence remains separate (TST-001-B).
- **The second WebKit config** (`playwright.webkit.config.ts`, the home hero spec) is still not run by CI.
- **Runner variance** of up to 1.6 times the median decides the worst case; a slower runner image or a new slow test in shard core 2, core 5 or 3D 4 can reach the limit without any code change.
- **GitHub's warning in every job**: `actions/checkout@v4`, `actions/setup-node@v4` and `pnpm/action-setup@v4` target Node.js 20 and are forced onto Node.js 24. Not changed here.
- **Not measured**: the all-features run (`features: on`), the synthetic profile, repeated manual runs of this branch (one run is one sample), and any failure under load (TST-003-A).
- The comment in `ci.yml` ("about 1,270 tests", "nearly four hours") is out of date: 1,794 tests and about 5.6 hours of test time (203 core and 133 3D minutes at median). Left as it is to keep this change small.
