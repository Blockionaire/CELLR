# Sommelier V1+ — status (resume from here)

A new session reads this file first, then [`SOMMELIER_CLOSEOUT.md`](SOMMELIER_CLOSEOUT.md) (the plan),
[`DECISIONS.md`](DECISIONS.md) from D-46 on (D-53 says which of them are confirmed, approved directions or proposals), `git log --oneline -15`, the open pull requests and the newest CI runs. It
then continues at **Next action**.

## Resume block

```text
UPDATED:     2026-11-29
PROJECT:     Sommelier V1+ (D-46): V1 with AI chooses; code adds facts, checks, limits and a no-model fallback.
ON MAIN:     P1 (#122), P2 (#123), P3 `check` (#128), P4+P5 `annotate`, `quantities` (#129), P6 `menu` (#133,
             merged 2026-11-29). Every part is off by default.
OPEN PRs:    #141 P7 `fallback` (claude/sommelier-v1plus-p7, head d6a014b = main with #133 merged in; the same tree
             as the rehearsed P3–P7 combination): local checks, the 32 combinations, the V1 proof and 94 sommelier
             browser tests green; full CI by hand, see the PR. GO/NO-GO is given on that run.
PREPARED:    claude/sommelier-v1plus-monitoring (on top of P7): one `sommelier_answer` log line per answer while a
             part is on (production-readiness P1-1; MONITORING.md). Opened as its own PR after #141 is merged.
             The final small PR from main: the combined tests, the journey and UX sweep, the P8 tooling and docs.
INTEGRATION: claude/lucid-knuth-ck7ge0 = every part merged together plus the tests, tools and documents that are not
             on main yet. The source of the final small pull request; never merged as a whole.
RELEASE:     RELEASE_DASHBOARD.md (GO/NO-GO per part: every part NO-GO for production today),
             PRODUCTION_READINESS.md (findings, Preview limits, phases, rollback, the read-only configuration form,
             the budget's fail-open path), P8_ACCEPTANCE_MATRIX.md, PR_STATUS.md, review/owner-phone-checklist.nl.md.
P8 PREP:     P8_MEASUREMENT_PLAN.md: paid runs executable, NOT run; estimate 1,622 calls, $2.53 high, $4.14
             reserved of the proposed $5 (re-checked 2026-11-29 offline). The definitive holdout (60, blind) is scored
             once per arm (v6 and v7), only after freeze.
OLD STACK:   #100, #104, #106: proposed to close now; #95 after P6 (now possible; do not delete its branch: #97 is
             stacked on it). #94 and #97 stay out of the release; their migration numbers clash with main's.
             Nothing is closed by the agent (PR_STATUS.md has the comments).
MIGRATIONS:  V1+ needs none and adds none.
SWITCHES:    nothing new is on anywhere. Production configuration NOT verified (the connector answers 403).
PAID CALLS:  none made. No authorisation given; the $5 is a proposal (D-51).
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

1. The owner merges **#141** on its green full CI. P7 stays off in production until the wine professional has
   approved the engines' knowledge.
2. Then, without force-push: merge `origin/main` into `claude/sommelier-v1plus-monitoring`, open it as its own PR,
   full CI. And one small PR from a new branch off `main` with only what is missing there:
   `service-v1plus.test.ts`, `e2e/sommelier-journey.spec.ts`, `e2e/sommelier-ux-sweep.spec.ts`, the benchmarks and
   P8 scripts under `scripts/sommelier-eval/`, the results and review files, the P8 and release documents,
   `V1PLUS_REPORT.md` and this file; full CI. Never the integration branch as a whole.
3. Waiting on the owner (RELEASE_DASHBOARD.md, last section of the session report): the paid runs' authorisation,
   the read-only configuration form, the budget mitigation, the people, the stop criteria's numbers, closing the
   old PRs.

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
