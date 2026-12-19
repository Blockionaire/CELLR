# CI and test quality — Phase 0 reconstruction

TST • SUBMITTED • 2026-12-18 • code baseline `96fdd277`, intake `64cfb9b7`. Reconstructed from repository evidence, issue and check metadata and H06/H08/H09/H10/H17/H19/H20. No separate session history is assumed. Per-test retries, residual flake rates, hosted profile fidelity and device results remain UNVERIFIED.

## Baseline

[CI](../../../.github/workflows/ci.yml) uses seven core and seven 3D shards with a 30-minute job limit. The current [Playwright configuration](../../../apps/web/playwright.config.ts) retries once in CI and uses a list reporter. A passing job alone cannot establish first-attempt stability. The phone project explicitly uses Chromium. The [scanner WebKit configuration](../../../apps/web/playwright.webkit-scanner.config.ts) is separate and is not exercised by that workflow.

#198 at `67ea6155` shows skipped browser jobs in its PR checks. A separately reported manual dispatch is a different event. Require the exact event, SHA and profile before crediting either. No prior run substitutes for integrated-head evidence.

## Action register

| ID        | Priority | Work and acceptance                                                                                                                                                                                                                   | Primary references                      |
| --------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| TST-001-A | P1       | Measure per-shard duration on repeated runs of one tree. Rebalance while retaining headroom under the timeout. Require [suite equivalence](../../../apps/web/scripts/e2e-suites-check.mjs) and compare the test set before and after. | #77, #222, H09/SVX-014                  |
| TST-001-B | P1       | Run the scanner suite in WebKit. Record every failure and repeat after fixes. Record physical iPhone evidence separately.                                                                                                             | #184, H19/SCN-007, APP                  |
| TST-001-C | P1       | Require every shard, the profile check and aggregate result on the final integrated tree via an authorised event. Repeat the all-features failures with identical server and profile before attributing them.                         | H07/WIN-113, H08/RAT-001.4, H09/SVX-018 |
| TST-002-A | P1       | Align the four activation checklists with the [profile runbook](../../sprints/sommelier-interactive-ux/PROD-EQUIVALENT-CI.md). Record the input class and drift decision.                                                             | #221, #223, #204, #198                  |
| TST-002-B | P2       | Check secret scoping, new flags and additional test servers for consistency. Require both a valid fixture and a failing drift fixture.                                                                                                | #226, #208, Shared Racks                |
| TST-003-A | P1       | Reproduce OCR, scan and 3D failures under comparable load. Separate alert selection from behaviour. Record browser revision, fixture, seed, first result, retry and fix per case. Hand product failures to SCN or SC3.                | #78, #79, #102, #116, #126, #193, #222  |
| TST-003-B | P2       | Compare runner and locked browser versions. Preserve retry evidence without private traces in Git. Verify a known retry appears in the report.                                                                                        | H10/SOI-V1C-21, RED and CST             |
| TST-004   | P2       | Verify the deterministic replacement in [the review test](../../../packages/domain/src/sommelier-check.review.test.ts) on the final tree. Retain the timing benchmark separately. Propose closure only after evidence.                | #166, H09/SVX-016, H10/SOI-V1C-12       |
| TST-006   | P1       | Recheck the dependency audit against the locked tree and document reachability and a supported fix or explicit disposition.                                                                                                           | H02/BAK-122                             |

Nine checks under five groups. No timeout increases, extra retries, skipped coverage or weaker assertions as fixes. The coordinator serialises workflow and Playwright changes with SCN, SC3 and SOP. INF owns staging. CST owns delivery probes. Account or secret changes, additional billable jobs and closure decisions require owner approval. Preserve the existing main, scheduled and manual end-to-end policy.
