# Sommelier V1+ — status (resume from here)

A new session reads this file first, then [`SOMMELIER_CLOSEOUT.md`](SOMMELIER_CLOSEOUT.md) (the plan),
[`DECISIONS.md`](DECISIONS.md) from D-46 on (D-53 says which of them are confirmed, approved directions or proposals), `git log --oneline -15`, the open pull requests and the newest CI runs. It
then continues at **Next action**.

## Resume block

```text
UPDATED:     2026-12-01
PROJECT:     Sommelier V1+ (D-46): V1 with AI chooses; code adds facts, checks, limits and a no-model fallback.
ON MAIN:     P1 (#122), P2 (#123), P3 `check` (#128), P4+P5 `annotate`, `quantities` (#129), P6 `menu` (#133),
             P7 `fallback` (#141), monitoring (#160: `sommelier_answer`, `ai_budget_unguarded`), the P8 tests, tooling
             and release documents (#164). Every part is off by default; nothing is on in Production.
BETA:        PRIVATE_BETA.md (2026-12-01): two gates; P8 read: `check` regression detected (prompt v7), so
             the first beta step proposed is `annotate,quantities` (optionally `menu`).
GO-LIVE:     GO_LIVE_GAP_AUDIT.md (2026-12-01): six-area audit, backlog P0–P3, sub-sprints, integration order.
STAGING:     branch `staging/sommelier` (from main; to be synced with main before the first staging deployment). The owner has set its
             branch-scoped Preview variables (staging database, a separate model key, a $1 daily / $5 monthly app
             budget), a hard limit on the separate provider project, the allow-list and Vercel Authentication.
             STAGING_PREVIEW.md has the steps and checks; no staging deployment without the owner's go-ahead.
RELEASE:     RELEASE_DASHBOARD.md (every part NO-GO for Production today), PRODUCTION_READINESS.md, ACCEPTANCE_RUN.md,
             P8_ACCEPTANCE_MATRIX.md, PR_STATUS.md, MONITORING.md, review/ (forms, the owner's phone checklist).
P8 PAID:     approved by the owner (at most $5.00, §10 steps 1–3, P8_MEASUREMENT_PLAN.md §7). Build frozen at c5926890
             (branch claude/sommelier-v1plus-p8-results); running in the separate environment "CELLR P8 Evaluation"
             (project confirmed by the owner). The definitive holdout needs its own approval.
OLD STACK:   #100, #104, #106, #95: proposed to close (do not delete #95's branch: #97 is stacked on it). #94 and #97
             stay out of the release; their migration numbers clash with main's. Nothing is closed by the agent.
MIGRATIONS:  V1+ needs none and adds none.
PAID CALLS:  only the approved P8 runs; results and costs land on the results branch.
PRODUCTION:  not touched. No merge, deploy, db push, flag change or production write by the agent.
```

## Where things are

| What                                                           | Where                                                                                   |
| -------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Inventory of `main` and of the seven PRs, checked against code | `SOMMELIER_CLOSEOUT.md` §2                                                              |
| Outdated decisions and plans                                   | `SOMMELIER_CLOSEOUT.md` §3                                                              |
| V1+ architecture and what it reuses                            | `SOMMELIER_CLOSEOUT.md` §4                                                              |
| Quality gate                                                   | `SOMMELIER_CLOSEOUT.md` §5 (thresholds are a proposal, D-50)                            |
| PR order and what happens to each original PR                  | `SOMMELIER_CLOSEOUT.md` §6                                                              |
| Definition of done, GO/NO-GO, open owner decisions             | `SOMMELIER_CLOSEOUT.md` §7                                                              |
| Measurements of V1 with AI (S9, S10)                           | the S9 and S10 branches, `scripts/sommelier-eval/results/`; summary in `COST_REPORT.md` |
| Phase reports S0–S4                                            | `progress/S0.md` … `progress/S4.md` (history; S5–S11 reports are on their branches)     |

## Next action

1. Finish the P8 runs (steps 1–3) and read the results report; nothing on the answer path is merged before that.
2. The go-live backlog in GO_LIVE_GAP_AUDIT.md, sub-sprint by sub-sprint, one Sommelier core PR open at a time.
3. Sync `staging/sommelier` with `main`; STAGING_PREVIEW.md steps B–D; stop before the first staging deployment
   until the owner approves it; then a STAGING GO/NO-GO and the acceptance run (ACCEPTANCE_RUN.md).

Known unrelated flakes in CI: `e2e/scan-records.spec.ts:430` (the route announcer; #116 is open for it) and
`src/features/cellar/storage3d/premium-look.test.ts` (timing under load). A run that fails only on one of them is
started again; neither is skipped or changed here.

## Rules for whoever continues

- Never merge, deploy, `db push`, change a switch or write to production. Never edit an applied migration.
- No paid model call without the owner's budget approval (D-51).
- Every new table, route, `src/server` file and switch is registered in `apps/web/src/server/system/registry.ts`, in
  the same PR (`CLAUDE.md`: `pnpm architecture:inventory`, `pnpm architecture:impact`,
  `vitest run src/server/system`).
- Analytics events must be on the allow-list in `packages/domain/src/analytics.ts`. Never log typed text, wine names,
  friend data or prices (`docs/METRICS.md`).
- The benchmark's reference answers are never changed to make an engine pass. A wrong label is corrected with a note
  in `BASELINE.md` ("label corrections"), and the baseline is run again.
- The repository is public: no production observations, identifiers or user data in docs or code.
