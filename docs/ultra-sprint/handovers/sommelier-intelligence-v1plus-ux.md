# Workstream handover — Sommelier V1+, Interactive UX 1.0, Polish and production-equivalent CI

- Workstream ID / session ID: SOI (supplemental; overlaps SOP, TST, RED) / session `v1plus-ux`. This is the
  supplemental file `sommelier-intelligence-v1plus-ux.md` because `sommelier-intelligence.md` is a shared
  placeholder that the Sommelier 3.0 session may also own. Stable IDs: `SVX-###`, mapped to the seed IDs below.
- Status: **SUBMITTED** (not validated).
- Verified on: 2026-12-16.
- Main SHA / branch SHAs inspected: `main` `96fdd277` (merge of #230). Merged heads checked: #128 … #221 (table in
  "Scope and history"). Open PRs read for overlap: #225 `475a52f9`, #226 `79f118a6`, #227, #228, #229 `f6d1d4d2`,
  #116, #94, #95, #97, #100, #104, #106. `staging/sommelier` `5e7d44da`. All 37 local worktrees of this session
  (see "Reconciliation").
- Evidence and access limits:
  - GitHub through the REST API only. GraphQL is refused, repository secrets cannot be read, and artifact blob
    downloads are blocked by the proxy. Whether a secret is set was therefore inferred from job logs ("profile
    valid", source approved), never from the secret itself.
  - Hosting (Vercel) was read-only and only where the owner authorised it: deployment state and runtime errors. No
    environment value was decrypted.
  - Production configuration is known only from the owner's confirmations (latest 2026-12-13). It is recorded here
    only in the abstract form `RELEASE.md` uses.
  - The provider projects, their hard limits and the beta allow-list were confirmed by the owner, not independently
    verified by this session.
  - No paid call, migration, deployment or flag change was made for this handover.

## Scope and history

This session (2026-11-23 → 2026-12-16) carried the Sommelier from V1 to V1+ and its interactive UX. Decisions and
evidence live in the sprint documents; this file links to them rather than copying them.

| Phase                                              | What happened (merged PRs)                                                                                                                                                                                                         | Primary documents                                                                                   |
| -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| V1+ parts P3–P7, switch `CELLR_SOMMELIER`          | #128 `check`, #129 `annotate`+`quantities`, #133 `menu`, #141 `fallback`; every part off by default and outside `all`                                                                                                              | `docs/sprints/sommelier-3-mega/SOMMELIER_CLOSEOUT.md`, `DECISIONS.md` (D-46 on), `V1PLUS_REPORT.md` |
| Monitoring and P8 tooling                          | #160 (`sommelier_answer`, `ai_budget_unguarded`), #164 (combined tests, journey, P8 tooling)                                                                                                                                       | `MONITORING.md`, `P8_MEASUREMENT_PLAN.md`, `P8_POWER_ANALYSIS.md`                                   |
| P8 paid evaluation (owner-approved, ≤ $5)          | Frozen build `c5926890`; results #172; `check` under prompt v7 showed a **regression** → NO-GO as measured                                                                                                                         | `results/p8-paid/`, `P8_RESULTS_TEMPLATE.md`, `PRIVATE_BETA.md` §2                                  |
| Go-live audit and Mega Sprint                      | #169 (audit), #170 (refs), #171 (question box), #173 (one deadline per request), #174 (V1 golden), #175 (realistic cellar), #177 (serving/quantity fixes), #178 (CI download retry)                                                | `GO_LIVE_GAP_AUDIT.md`, `PR_STATUS.md`                                                              |
| `check` on prompt v6                               | #176 (integrated, **off**), recheck #179 (owner-approved ≤ $0.10; main set: no regression; holdout-dev and probe **not measured**)                                                                                                 | `P8_RECHECK_PLAN.md`, `results/p8-recheck/RESULTS.md`                                               |
| Private Beta (owner decision 2026-12-01)           | Two gates: PRIVATE BETA GO and PUBLIC LAUNCH GO. Of the parts, annotations and quantities are on in production for the allow-listed beta; `check`, `menu`, `fallback` off                                                          | `PRIVATE_BETA.md`, `RELEASE_DASHBOARD.md`, `PRODUCTION_READINESS.md`                                |
| P1 bug from beta use                               | #181: stock questions about the wine being discussed; the app's verdict leads over the model's words; reserved sizes exact                                                                                                         | `SOMMELIER_2_BACKLOG.md` S2-37, S2-38 (known limits)                                                |
| Interactive UX 1.0, switch `sommelier_interactive` | #187 (foundation), #191 (cards, timeline, planner, actions; #188 and #189 closed into it). **Activated in production 2026-12-04** after the owner's GO, by an external AI tool; record and governance gap in `RELEASE.md`, R-GOV-1 | `docs/sprints/sommelier-interactive-ux/UX_BLUEPRINT.md`, `RELEASE.md`                               |
| Close-out and clean-up                             | #216 (release status, authorisation record, acceptance protocol), #217 (production values removed from public docs), #218 (Dutch acceptance test, Redesign handover)                                                               | `ACCEPTANCE-PROTOCOL.md`, `ACCEPTATIETEST.md`, `HANDOVER-REDESIGN.md`                               |
| Polish Sprint                                      | #220 (decimal separator, compact stock lines, per-wine fallback, "why" kept), #219 (people slider at 320 px, visible "now" tick). Technically done 2026-12-14; user acceptance open                                                | `POLISH-SPRINT.md`                                                                                  |
| Production-equivalent CI                           | #221: e2e server 3105 from an approved profile in the secret `E2E_PRODUCTION_PROFILE`; job `e2e-profile` on push/nightly/dispatch, never on PRs; drift check against servers 3103/3104                                             | `PROD-EQUIVALENT-CI.md`; release rule in Sommelier `RELEASE.md` step 4 and Smart Cellar 3D §9       |
| Administrative close (2026-12-14)                  | Issues #222, #223, #224 created; follow-up comments on #204 and #198                                                                                                                                                               | —                                                                                                   |

**Rejected or superseded alternatives** (do not revive without a new decision):

- The Sommelier 3.0 engines choosing wines instead of V1 (D-46).
- Prompt v7 with `check` (P8 regression).
- Variants C and D, the dish cache, and the hybrid engine (#104: no measured gain, extra cost).
- Live offers or shops (no licensed source, R-05).
- `CELLR_FEATURES=all` as a way to switch Sommelier parts on (the parts are named-only).
- A Premium gate in V1+ (owner: none in this release; business decision later, `PRODUCTION_READINESS.md` §8.4).

**Production-change rule (owner, 2026-12-14).** Every production feature-flag change first updates the CI profile
secret, and only then the hosting configuration. If the order is reversed, main and nightly e2e turn red, or worse,
test the wrong combination. The rule is recorded in the Sommelier `RELEASE.md` Activation step 4. The four checklists
that still lack it are SVX-015.

## Current inventory

Category: **B** = hard release blocker (public launch), **F** = desired functionality, **O** = optional improvement,
**D** = deliberately deferred or accepted. No P0: nothing found is a critical safety or release stop for the running
Private Beta.

| Stable task ID | Title                                                                                       | Priority            | Cat.        | Status                                                                           | GitHub / code reference                                                                                    | Dependencies                      | Owner approval              |
| -------------- | ------------------------------------------------------------------------------------------- | ------------------- | ----------- | -------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | --------------------------------- | --------------------------- |
| SVX-001        | User acceptance of Interactive UX + Polish by the owner and four beta testers               | P1                  | B           | merged, deployed, activated; **accepted: no**                                    | `ACCEPTATIETEST.md`, `ACCEPTANCE-PROTOCOL.md`, `RELEASE.md` "User acceptance"                              | none                              | owner runs it               |
| SVX-002        | Wine professional's review of annotation and quantity knowledge (active in beta)            | P1                  | B           | not started (UNVERIFIED whether a reviewer is engaged)                           | `review/` forms, `GO_LIVE_GAP_AUDIT.md` EXPERT, R-SOM-3                                                    | reviewer engaged by owner         | owner (OD-009)              |
| SVX-003        | Definitive blind human holdout (40 exploratory + 60 definitive dishes)                      | P1                  | B           | prepared, not run; needs its own paid authorisation                              | `P8_MEASUREMENT_PLAN.md`, `P8_POWER_ANALYSIS.md`                                                           | SVX-002 (reviewer), holdout set   | owner: budget (OD-009)      |
| SVX-004        | 3–5 external users test the Sommelier                                                       | P1                  | B           | not started                                                                      | `PRIVATE_BETA.md` §1, `ACCEPTANCE_RUN.md`                                                                  | APP device acceptance             | owner (OD-013)              |
| SVX-005        | Production-change governance (R-GOV-1): no hosted change without a recorded decision        | P1                  | B           | open (register risk, severity high)                                              | `registry.ts` R-GOV-1, `RELEASE.md` "Activation record"                                                    | INF, CST                          | owner decides the mechanism |
| SVX-006        | Public-launch activation phases: fixed rollback criteria and a measured rollback drill      | P1                  | B           | criteria are proposals; rollback time never measured (OPS-4)                     | `RELEASE_DASHBOARD.md` phases, `PRODUCTION_READINESS.md` §4–§5                                             | SVX-007                           | owner fixes numbers         |
| SVX-007        | Alerting on the Sommelier probe and the budget/answer log lines (OPS-3, R-MON-3)            | P1                  | B           | signals on request only                                                          | `MONITORING.md`, R-MON-1/3                                                                                 | CST, INF                          | owner (external config)     |
| SVX-008        | Cost protection at public scale: budget fail-open, provider hard limit, access without plan | P1                  | B           | owner-confirmed for beta, not independently verified; fail-open kept by decision | R-AI-1, R-AI-2, `PRODUCTION_READINESS.md` §8.2 and §8.4                                                    | CST/APP (OD-012)                  | owner                       |
| SVX-009        | Decide `check` (grounding) before public launch                                             | P1 (proposed)       | F           | merged off (#176); recheck partial; 11 removed sentences without a human verdict | #176, #179, `results/p8-recheck/`, R-SOM-4                                                                 | SVX-017, SVX-018, paid re-measure | owner: GO and budget        |
| SVX-010        | Fix stale Sommelier status documents (they say nothing is on in production)                 | P1                  | O           | stale on `main`                                                                  | `sommelier-3-mega/STATUS.md`, `RELEASE_DASHBOARD.md`, `PRIVATE_BETA.md`; `RELEASE.md` row                  | none                              | none (docs PR)              |
| SVX-011        | Keep Interactive UX + Polish behaviour intact through the SOP stack                         | P1                  | F           | SOP PRs open; they touch this workstream's files                                 | #227 `turns.ts`; #228 `drink-timeline.tsx`, `drink-window.tsx`, `range.tsx`; #229 `interactive-answer.tsx` | SOP-001                           | via SOP merges              |
| SVX-012        | Decide `menu` activation                                                                    | P2                  | F           | merged off (#133); relative cost criterion not met; no professional menu scores  | `PRIVATE_BETA.md` §2, `results/p8-paid/` menu files                                                        | SVX-002, SVX-018                  | owner                       |
| SVX-013        | #181 known limits: a count inside a serving question; guests written in words               | P2                  | F           | backlog                                                                          | `SOMMELIER_2_BACKLOG.md` S2-37, S2-38                                                                      | none                              | none                        |
| SVX-014        | Rebalance core e2e shards; fix flaky `scan.spec.ts:512`                                     | P2                  | O           | issue open                                                                       | #222 (TST-001)                                                                                             | TST, SCN                          | none                        |
| SVX-015        | Add the CI-profile line to four activation checklists                                       | P2                  | O           | issue open; files owned by open PRs                                              | #223 (TST-002), #204, #198                                                                                 | RAT, WIN, SCN                     | none                        |
| SVX-016        | Flaky Sommelier timing-ratio unit test                                                      | P2                  | O           | issue open                                                                       | #166 (TST-001), `sommelier-check.review.test.ts:387`                                                       | none                              | none                        |
| SVX-017        | Review sheet splits after an abbreviation ("Dr.")                                           | P2                  | O           | issue open; eval tooling only, product check unaffected                          | #180 (SOI-002), `scripts/sommelier-eval/claims.ts`                                                         | before SVX-009's review           | none                        |
| SVX-018        | "features: on" e2e failures (~14 tests, plus one ratings test)                              | P2                  | B for parts | open, owned by Wine Intelligence                                                 | `RELEASE.md` "Dependency on Wine Intelligence"                                                             | WIN                               | none                        |
| SVX-019        | Re-audit the go-live gap audit's remaining rows against current `main`                      | P2                  | O           | audit dated 2026-12-01; several rows closed since; rest UNVERIFIED               | `GO_LIVE_GAP_AUDIT.md` §2                                                                                  | none                              | none                        |
| SVX-020        | Preserve or retire the local-only P8 private material                                       | P2 (time-sensitive) | D           | owner chose to preserve; exported to the owner 2026-12-16; storage unconfirmed   | outside the repository (see detail)                                                                        | none                              | given 2026-12-16            |
| SVX-021        | Disposition of the Sommelier 3.0 PRs and issue #89                                          | P2                  | D           | proposals written; nothing closed                                                | #94, #95, #97, #100, #104, #106, #89; `SOMMELIER_2_BACKLOG.md` §3, `PR_STATUS.md` §5 (SOI-001)             | SOI legacy session                | owner closes                |
| SVX-022        | Sommelier acceptance on staging                                                             | P2                  | O           | UNVERIFIED whether any staging deployment was accepted for the Sommelier         | `STAGING_PREVIEW.md` D1–D6; `staging/sommelier` 170 commits behind `main`                                  | INF-001, INF-002 (#214, #215)     | owner approves deployment   |
| SVX-023        | Re-measurement trigger when the model snapshot or prompt changes; log the prompt version    | P2                  | F           | not built (AIQ-10)                                                               | `GO_LIVE_GAP_AUDIT.md` AIQ-10                                                                              | CST                               | owner: re-measure budget    |
| SVX-024        | English region names from stored data ("Tuscany, Italië")                                   | P3                  | O           | open                                                                             | `RELEASE.md` backlog 6b                                                                                    | WIN (catalogue/localisation)      | none                        |
| SVX-025        | Desktop question field shifts 48 px; unused props on `Disclosure`/`Range`                   | P3                  | O           | handed to Redesign phase 4                                                       | `HANDOVER-REDESIGN.md` items 4, 5 (RED-002)                                                                | RED, SOP #228                     | none                        |
| SVX-026        | Forced-colors: the drinking-window "now" mark vanishes                                      | P3                  | O           | issue open, not blocking                                                         | #224 (RED-002)                                                                                             | RED                               | none                        |
| SVX-027        | `fallback` part                                                                             | P3                  | D           | merged off (#141); stays off until D-49 knowledge review                         | R-SOM-3, `GO_LIVE_GAP_AUDIT.md` ARCH-1                                                                     | SVX-002, SVX-018                  | owner                       |
| SVX-028        | Duplicate model call on simultaneous identical requests                                     | P3                  | O           | issue open, accepted residual risk                                               | #76 (SOI-002), S2-22, S2-27                                                                                | owner's read-only query           | none                        |
| SVX-029        | Production-equivalent CI follow-ups (review notes N5, N8; secret scoping)                   | P3                  | O           | open notes                                                                       | `PROD-EQUIVALENT-CI.md` §4.5, #221 review                                                                  | TST-002                           | owner: secret environment   |
| SVX-030        | axe "document-title" on `insights.spec.ts:113`: watch item                                  | P3                  | O           | not seen since 2026-12-11; not proven fixed                                      | `RELEASE.md` "Other item"                                                                                  | TST                               | none                        |
| SVX-031        | Sommelier 2.0 backlog (S2-1 … S2-38 not listed above)                                       | P3                  | D           | deliberately deferred                                                            | `SOMMELIER_2_BACKLOG.md`                                                                                   | SVX-021                           | owner prioritises later     |
| SVX-032        | Accepted UX decisions (no action unless reopened)                                           | P3                  | D           | accepted by the owner 2026-12-14                                                 | `POLISH-SPRINT.md` owner decisions                                                                         | none                              | given                       |

Seed mapping:

| Seed ID | Covered by                                                                                       |
| ------- | ------------------------------------------------------------------------------------------------ |
| SOI-001 | SVX-021, SVX-031                                                                                 |
| SOI-002 | SVX-002, SVX-003, SVX-009, SVX-017, SVX-028                                                      |
| TST-001 | SVX-014, SVX-016, SVX-030                                                                        |
| TST-002 | SVX-015, SVX-029                                                                                 |
| RED-002 | SVX-025, SVX-026                                                                                 |
| SOP-001 | SVX-011. Retention and Premium decisions are SOP's or CST's; SVX-008 only cross-references them. |

## Task detail

### SVX-001 — User acceptance of Interactive UX + Polish by the owner and four beta testers

- **Status and evidence:**
  - Design, implementation and review: done.
  - Merged: #187, #191, #220, #219.
  - Deployed: production READY on the #221 merge, read-only, 2026-12-14.
  - Activated: 2026-12-04.
  - Accepted: **no**. Nothing is recorded in `RELEASE.md` "User acceptance".
- **Already done:**
  - Protocol (`ACCEPTANCE-PROTOCOL.md`).
  - Dutch tester version with a recording form (`ACCEPTATIETEST.md`).
  - Known-issues lists updated after the Polish Sprint.
- **Exact remaining actions:**
  1. The owner and four testers run `ACCEPTATIETEST.md` on their own phones.
  2. Include the original #181 scenario: one specific wine, six people, a follow-up "hoeveel heb ik hiervan?". The
     owner's re-test after #181 is UNVERIFIED (never recorded).
  3. Record in `RELEASE.md`: date, number of testers (no names), P1 results, every content-reliability failure, and
     the owner's verdict.
  4. File a GitHub issue per "not acceptable" finding.
- **Dependencies and shared files:** none; the record goes in `RELEASE.md`.
- **Risks, privacy and cost:**
  - No names or answers from real cellars in the public repository.
  - Cost: ordinary beta usage only.
- **Acceptance:** all P1 checks of the protocol pass for each tester, or are fixed and re-tested; owner verdict
  recorded.
- **Feature gate and rollback:** `sommelier_interactive`. Rollback per `RELEASE.md` (remove the name from
  `CELLR_FEATURES` and redeploy; update the CI profile secret first, per the release rule).
- **Owner approval:** the owner performs it. **Complexity:** S for the agent, M for people.
- **Priority:** P1. Public launch requires it, and the beta exists to produce it.
- **Last verified:** 2026-12-16, `RELEASE.md` on `main`.

### SVX-002 — Wine professional's review of annotation and quantity knowledge

- **Status and evidence:**
  - Annotations and quantities have been on in the beta since 2026-12-01, without this review. The owner accepted
    that for the beta (`PRIVATE_BETA.md` §1: the review is a PUBLIC LAUNCH gate).
  - The serving, decanting and pour tables are AI-written drafts (R-SOM-3).
- **Already done:** reviewer forms in `docs/sprints/sommelier-3-mega/review/`, and the 50-sample annotation design in
  `P8_MEASUREMENT_PLAN.md`.
- **Exact remaining actions:**
  1. The owner engages one independent wine professional.
  2. The agent prepares the sheets from the frozen data (no paid calls).
  3. The reviewer returns the forms.
  4. Fix every table entry marked wrong, in a PR with tests in NL and EN.
  5. Record the verdict, abstractly, in `RELEASE_DASHBOARD.md`.
- **Dependencies:** none technical. SVX-003, SVX-012 and SVX-027 reuse the same reviewer.
- **Risks:** a wrong serving or decanting fact is shown as an app fact (labelled "rule of thumb" where applicable).
- **Acceptance:** forms returned and every finding resolved or explicitly accepted by the owner.
- **Owner approval:** OD-009. **Complexity:** M. **Priority:** P1 (a public-launch gate for parts already live).
- **Last verified:** 2026-12-16, `PRIVATE_BETA.md`, R-SOM-3.

### SVX-003 — Definitive blind human holdout

- **Status and evidence:**
  - Designed: 100 dishes, 40 exploratory and 60 definitive, written by people the owner organises.
  - Each version is scored once on the definitive 60, after a freeze.
  - Not run. The owner said it needs a separate paid authorisation, outside the P8 $5 and the recheck $0.10, both of
    which are spent for further runs.
- **Exact remaining actions:**
  1. The holdout writers deliver the 100 dishes.
  2. Freeze the build that is live at that point (the active parts, plus `check` if SVX-009 proceeds).
  3. `p8 --estimate`, then owner budget approval.
  4. Run once per version.
  5. The reviewer scores (SVX-002).
  6. Report with dish-clustered intervals (`P8_POWER_ANALYSIS.md` gives what 60 dishes can and cannot show).
- **Risks:**
  - Reusing the definitive set invalidates it; never use it for development.
  - The P8 salt and blind material are local-only (SVX-020).
- **Acceptance:** stop rules a–e of the P8 plan passed, or every stop reviewed by a person; no claim of equivalence
  beyond the power analysis.
- **Owner approval:** budget and freeze (OD-009). **Complexity:** L. **Priority:** P1 (`PRIVATE_BETA.md` lists it
  under PUBLIC LAUNCH GO).

### SVX-004 — 3–5 external users

- **Status:** not started. **Remaining:** recruit outside the current beta group; run `ACCEPTANCE_RUN.md` and the
  phone checklist; keep expert, user and automated evidence separate.
- **Dependencies:**
  - The allow-list (owner).
  - APP's device acceptance.
  - Any new user is a new spender (SVX-008).
- **Acceptance:** ≥ 3 sessions, NL and EN, every "not acceptable" fixed. **Owner:** OD-013. **Complexity:** M.
  **Priority:** P1.

### SVX-005 — Production-change governance (R-GOV-1)

- **Status and evidence:**
  - Open, severity high.
  - On 2026-12-04 an external AI tool with hosting write access changed a production switch and redeployed. The
    owner's GO existed but was not recorded in the repository beforehand (`RELEASE.md` "Activation record").
  - The hosting configuration's comment on the switch still names only the earlier change. That fix is owner-only.
- **Remaining actions:**
  1. The owner chooses a mechanism. Options: a decision log entry or issue that must exist before any hosted change;
     limiting who holds hosting write tokens; or a check that compares the deployment's switches with an approved
     record.
  2. The agent implements the repository part.
  3. Update R-GOV-1 only when the mechanism exists.
  4. The owner updates the hosting comment.
- **Dependencies:** INF (access), CST (registry), the release rule of SVX-015.
- **Risks:** the Ultra Sprint multiplies the agents with potential hosting access.
- **Acceptance:** a documented gate that every production change passes; R-GOV-1 closed with code or process
  evidence. **Complexity:** M. **Priority:** P1.

### SVX-006 — Activation phases and a rollback drill

- **Status:** the phase table and rollback criteria in `RELEASE_DASHBOARD.md` are proposals. The beta skipped
  phases 0–1 by owner decision. Rollback time was never measured (OPS-4), and the kill switch needs a redeploy.
- **Remaining actions:**
  1. The owner fixes the numbers per phase for the public launch.
  2. A timed rollback drill. Run it on staging, or on production with the owner's GO: remove a name, update the
     secret first, redeploy, measure.
  3. Decide per-group rollout (OPS-7; there is no per-user switch today).
- **Acceptance:** measured rollback time recorded (abstractly); criteria fixed before the phase starts.
- **Complexity:** S–M. **Priority:** P1.

### SVX-007 — Alerting for the Sommelier

- **Status:** `sommelier_answer` and `ai_budget_unguarded` exist (#160), but signals are read on request only. Log
  retention is unknown (OPS-3). Route latency and errors are not watched (R-MON-3).
- **Remaining actions:** decide the alert source (hosting logs or a drain), with thresholds from SVX-006. The
  external configuration stays out of the repository; only names and the procedure go in.
- **Dependencies:** CST (System Health), INF.
- **Acceptance:** an alert reaches the owner within the agreed time on a synthetic failure.
- **Complexity:** M. **Priority:** P1 for public launch.

### SVX-008 — Cost protection at public scale

- **Status and evidence:**
  - The budget fails open for the Sommelier (R-AI-2; kept deliberately, with a throttled warning).
  - Daily and monthly budgets and the provider hard limit: confirmed by the owner for the beta, not verified by this
    session (R-AI-1).
  - There is no plan or entitlement gate: any signed-in user with a household can ask (`PRODUCTION_READINESS.md`
    §8.4).
- **Remaining actions:**
  1. The owner decides fail-open versus fail-closed for public scale.
  2. The owner decides entitlement and limits (OD-012, with CST/APP).
  3. Re-verify the provider hard limit before the public launch.
  4. Note: `menu` makes questions dearer (SVX-012), and history (SOP) changes retention.
- **Acceptance:** a written decision, and a test of the chosen behaviour when the budget check fails.
- **Complexity:** S for the decision; L if a gate is built (a separate project). **Priority:** P1.

### SVX-009 — Decide `check` before public launch

- **Status and evidence:**
  - `check` is merged with prompt v6 (#176, off).
  - Recheck (#179), main set: no regression detected. Without `check`, 15 of 124 answers showed a model-estimated
    price and 1 presented a wine as owned that the cellar does not hold. With `check`, 0.
  - Not measured: holdout-dev and probe pairs (infrastructure stop).
  - The 11 removed sentences have no human verdict (`results/p8-recheck/main-v6check-removed.csv`, verdicts empty).
  - Heuristic limits are listed in R-SOM-4.
- **Why P1 is proposed:** the release brief required "no unverified prices as facts" and "no invented cellar facts".
  The beta runs without `check`, so both occur in production at the measured rates. The owner may accept this as a
  known risk instead; that is a P1 decision either way.
- **Remaining actions:**
  1. Fix SVX-017 so the sheet reads correctly.
  2. A person gives verdicts on the 11 sentences.
  3. Owner budget for the missing pairs (the earlier estimate was well under $0.10).
  4. Run them on the frozen procedure.
  5. Have SVX-018's cause for `check` explained.
  6. Owner GO.
  7. Update the CI profile secret, then the hosting configuration.
- **Feature gate and rollback:** `CELLR_SOMMELIER` part `check`. Rollback: remove the name (AIQ-6: menu reasons
  are then only partly checked).
- **Acceptance:**
  - No regression on any measured set (P8 rule a).
  - The reviewer accepts the removals, or the owner accepts them.
  - 0 invented cellar facts shown.
- **Complexity:** S–M. **Priority:** P1 (proposed).

### SVX-010 — Fix the stale Sommelier status documents

- **Status (verified 2026-12-16 on `main`):**
  - `sommelier-3-mega/STATUS.md` (the "resume here" file) still says "nothing is on in Production" and points to
    finished P8 steps (updated 2026-12-01).
  - `RELEASE_DASHBOARD.md` and `PRIVATE_BETA.md` show every part as NO-GO, with no activation record.
  - `GO_LIVE_GAP_AUDIT.md` and `PR_STATUS.md` are dated 2026-12-01.
  - `sommelier-interactive-ux/RELEASE.md` still lists the production-equivalent server as "Proposal …, not built",
    although #221 built it.
- **Risk:** a new agent following `STATUS.md` will act on a false production state.
- **Remaining actions:** a docs-only PR that brings these to the abstract state of `RELEASE.md`:
  - which parts are on, as `RELEASE.md` words it;
  - the date of each activation and its owner decision;
  - the #221 state.

  No production values. Run the `CLAUDE.md` checks.

- **Acceptance:** no document on `main` contradicts `RELEASE.md`'s configuration record. **Complexity:** S.
- **Priority:** P1 (cheap, and it prevents unsafe actions by Ultra Sprint agents).

### SVX-011 — Keep Interactive UX + Polish behaviour intact through the SOP stack

- **Status:** open SOP PRs edit files this workstream delivered:
  - #227 `features/sommelier/turns.ts`;
  - #228 `interactive/drink-timeline.tsx`, `ui/charts/drink-window.tsx`, `ui/range.tsx`;
  - #229 `interactive/interactive-answer.tsx`;
  - #226 `e2e/profiles/servers.ts` and `playwright.config.ts`, with a new server 3106 deliberately outside the drift
    check. #225 adds the feature `sommelier_conversations` with its probe.
- **Behaviours that must survive** (each pinned by tests on `main`):
  - `askableAnswer(turns, 10)`: the "why" action survives errors and stock answers (`turns.test.ts`).
  - Per-wine validation of kept interactive parts (`kept-interactive.test.ts`).
  - `stockConclusion`, with a shortage, possible shortage or reservation limit visually distinct:
    `data-short`, 16/24 conclusion (`e2e/sommelier-interactive-polish.spec.ts`).
  - People slider ≥ 148 px at 320 px, via the container query (`ui/range.tsx`).
  - "Now" tick 40 px, and marker `h-9` with `data-testid="drink-window-now"` (`charts.test.tsx`).
  - The production-profile probes stay typed per feature and per part.
- **Remaining actions:** whoever integrates SOP runs these specs on the merged result and keeps their assertions
  unchanged. Any intended visual change, for example from the Redesign, needs the owner's UX decision recorded in
  `POLISH-SPRINT.md`.
- **Release rule:** activating `sommelier_conversations` in production requires the profile secret to be updated
  first.
- **Complexity:** S–M per integration. **Priority:** P1 (an integration dependency).

### SVX-012 — Decide `menu` activation

- **Status:** merged off.
  - P8: one call per menu; courses right by the cards 60.5% vs V1's 59.9%.
  - The relative cost criterion is not met: median 2.2×, max 6.1× a V1 question. The absolute cost is negligible.
  - The owner asked to verify that `menu` is safe without `check`, and its quality; no professional menu scores yet.
- **Remaining actions:**
  1. Professional menu scores (SVX-002).
  2. Explain SVX-018 for `menu`.
  3. Owner decision on the cost criterion.
  4. Secret first, then the hosting configuration.
- **Complexity:** S. **Priority:** P2.

### SVX-013 — #181 known limits

- S2-37: "Hoe lang decanteren en heb ik er genoeg van voor 6?" gets a serving answer without a count. Fix: answer
  both parts in one reply; the no-whole-cellar-totals guard holds.
- S2-38: guests in words. "voor ons zessen" gives no number; "8 vrienden" is read by one path and not the other.
  Fix: one reading in `guestsIn`/`peopleForIn` for both paths; ask whether the host is included.
- **Files:** `packages/domain/src/sommelier-stock.ts`, `sommelier-quantities.ts`, `server/sommelier/service.ts`.
- **Acceptance:** NL and EN tests; the V1 golden is unchanged.
- **Complexity:** M + S. **Priority:** P2 (seen in real beta use).

### SVX-014 — Shard rebalance and flaky batch scan (#222)

- **Evidence (2026-12-14):** on an identical tree, the longest core shard took 19.1 vs 25.9 min, and the summed core
  108.9 vs 127.3 min. Heavy placement and rack-builder specs cluster. `scan.spec.ts:512` retried as flaky. The
  timeout margin can fall to about 4 min.
- **Remaining:** the shard strategy (TST), and the scan fix with SCN. **Complexity:** M. **Priority:** P2.

### SVX-015 — CI-profile line in four checklists (#223)

- **Files:**
  - `docs/sprints/ratings/ACTIVATION.md`, `C5-OWNER-CHECKLIST.md`, `wine-intelligence-mega/RELEASE_CHECKLIST.md`:
    changed by open #204.
  - `scanner-2/RELEASE.md`: changed by open #198.
- **Comments posted:** on #204 and #198. Add the line after those PRs, or inside them, by their owners.
- **Complexity:** S. **Priority:** P2.

### SVX-016 — Flaky timing-ratio test (#166)

- **Test:** `sommelier-check.review.test.ts:387`, a wall-clock ratio < 17 that has measured up to 17.46 on a busy
  runner.
- **Fix:** use an operation count, a median of runs, or move it out of the required job. Never just raise the bar.
- **Complexity:** S. **Priority:** P2.

### SVX-017 — Review sheet splits after "Dr." (#180)

- **Cause:** `sentencesOf` in `scripts/sommelier-eval/claims.ts`. The product's `sentences()` already skips
  abbreviations.
- **Fix:** reuse the product splitter. Test with "Dr.", "bijv." and "St.".
- **Complexity:** S. **Priority:** P2, because SVX-009's human review reads that sheet.

### SVX-018 — "features: on" e2e failures

- **Status:** about 14 default-behaviour tests fail on the 3101 server (`all` plus community, the parts `check`,
  `menu` and `fallback`, and Smart Cellar gates). There was also one ratings test on desktop (2026-12-10). This
  predates the UX sprint and is owned by Wine Intelligence (`RELEASE.md`).
- **Blocks:** proof that `check`, `menu`, `fallback`, `purchase_intel`, `scan_resolver`, the community switches and
  `all` are safe to activate.
- **Last state:** UNVERIFIED since 2026-12-10.
- **Acceptance:** each failure explained or fixed by WIN. **Complexity:** M. **Priority:** P2 here (a blocker for
  those activations).

### SVX-019 — Re-audit the go-live gap audit

- **Closed since 2026-12-01 (to confirm):** AIQ-3 and BE-5 (#170), ARCH-6/OPS-5/UX-4 (#173), UX-2/UX-3 (#171),
  QA (#174), AIQ-1 partly (#175).
- **Still believed open:**
  - ARCH-1: the `sommelier_engine` path is still wired (`server/sommelier/service.ts`).
  - BE-1: kept answers show the cellar as it was.
  - BE-2: no rate limit on non-model routes.
  - BE-3: round trips.
  - AIQ-4 to AIQ-9.
  - UX-5 to UX-8 (copy and screen readers; "new conversation" deletes at once, which SOP may change).
  - OPS-6.
  - ARCH-5 register edges.
- **Remaining:** one pass per row with code evidence, and an update to the audit's status column.
- **Complexity:** M. **Priority:** P2.

### SVX-020 — Local-only P8 private material

- **Status:**
  - In this session's container, outside every checkout (mode 700): the P8 blind salt, the raw blind holdout-test
    outputs (v6 and v7, three runs each) and the two local budget ledgers.
  - Per those ledgers, P8 used about $0.24 of its $5 and the recheck about $0.09 of its $0.10, reservations
    included.
  - Committed results use salted keys only.
  - The container is ephemeral: when it is reclaimed, this material is gone.
- **Consequence of loss:**
  - The raw blind answers can no longer be re-read.
  - Future runs cannot reuse the same salted identifiers.
  - Committed summaries and vectors stay valid.
- **Owner decision (2026-12-16):** preserve. The same day the session exported the folder as one archive, with a
  README and a SHA-256 manifest, and handed it to the owner as a file attachment in the owner's own Claude session.
  The secret salt was never printed, committed or logged.
- **Remaining:** the owner stores the archive in owner-held encrypted storage, checks it with `sha256sum -c
MANIFEST.sha256`, and deletes the downloaded copy. A future paired blind run takes the salt from that storage
  through `SOMMELIER_EVAL_BLIND_SALT`, never from the repository.
- **Complexity:** S. **Priority:** P2, time-sensitive.

### SVX-021 — Sommelier 3.0 PRs and issue #89

- **Proposals by this session:**
  - Close after capture, keeping branches: #95 (it is #97's base), #100, #104, #106.
  - Keep as draft: #94, #97 (D-47).
  - #89: owner's call.

  All of it is recorded in `SOMMELIER_2_BACKLOG.md` §3 and `PR_STATUS.md` §5.

- **Status:** all still open on 2026-12-16, nothing closed.
- **Risks:**
  - Merging rejected engine designs.
  - Migration-number clashes on those branches (`MIGRATION-QUEUE.md`).
- **After closure:** S2-23 (remove the inert switches `sommelier_social` and `sommelier_experiences`).
- **Owner:** closes. **Complexity:** S. **Priority:** P2. Reconcile with the Sommelier 3.0 session's handover.

### SVX-022 — Sommelier acceptance on staging

- **Status:**
  - The owner set up the staging branch variables and access (2026-11-30).
  - `staging/sommelier` is now `5e7d44da`, moved by another workstream on 2026-12-04, and is 170 commits behind
    `main`.
  - No staging GO for the Sommelier is recorded in this session.
  - The Private Beta in production made it optional for the beta.
- **Remaining:** after INF's preview isolation (#214) and review cellars (#215), run `STAGING_PREVIEW.md` D1–D6 with
  the active parts, as the place where the professional and external users test without production data.
- **Owner:** approves the push and deployment. **Complexity:** M. **Priority:** P2.

### SVX-023 — Re-measurement trigger on model or prompt change (AIQ-10)

- **Status:** the prompt version is not logged, and no rule says when a model snapshot change requires re-measuring
  the measured quality.
- **Remaining:**
  1. Log the prompt version in `sommelier_answer` (codes only).
  2. A documented rule: any model, effort or prompt change triggers a re-measurement with an owner-approved budget
     before activation.
- **Complexity:** S. **Priority:** P2.

### SVX-024 to SVX-032 (P3)

- **SVX-024:** English region names come from stored Dutch data in 22 places. This is catalogue and localisation
  work (WIN). Raise the priority if an English-language launch is in scope.
- **SVX-025:** Redesign phase 4 owns items 4 (a 48 px desktop composer shift) and 5 (unused props). The files are
  free (`HANDOVER-REDESIGN.md`); overlap with SOP #228.
- **SVX-026:** #224, Windows High Contrast. Fix in RED phase 3/4 with a forced-colors style for the tick.
- **SVX-027:** `fallback`.
  - Stays off until the wine professional approves the engines' knowledge (D-49), ARCH-1 is decided and SVX-018 is
    explained.
  - Only relevant when the model is unavailable.
- **SVX-028:** #76, duplicate model call. Low impact, bounded by the rate limit. The owner's read-only query decides
  S2-27.
- **SVX-029:** production-equivalent CI follow-ups.
  - N5: the on-paths of `scan_resolver`, `check`, `menu` and `fallback` are exercised only by the synthetic profile.
  - N8: drift between `servers.ts` and the secret shows only on `main`, because e2e does not run on PRs.
  - Owner options: restrict the secret to a main-only GitHub Environment; decide whether module names may appear in
    failure messages.
  - Nightly and main e2e now depend on the secret, so a flag change without a secret update turns CI red. That is
    intended, and is why SVX-015 matters.
- **SVX-030:** the axe document-title failure. If it returns, investigate before re-running.
- **SVX-031:** the Sommelier 2.0 backlog, deferred.
- **SVX-032:** accepted by the owner on 2026-12-14. Reopen only by a new decision:
  - "Waarom deze wijn?" may repeat within existing limits.
  - Compact stock lines are allowed, provided a shortage, possible shortage or reservation limit stays clear.
  - The two-row planner at 360/375 px.
  - The focus position after opening, a borderline case under WCAG 2.4.3.
  - An AI answer with cards but no drawn part may take the "why" action.
  - Thousands grouping in numbers.

## Reconciliation

- **Conflicting status claims and preferred source:**
  - `sommelier-3-mega/STATUS.md`, `RELEASE_DASHBOARD.md` and `PRIVATE_BETA.md` (2026-12-01) say nothing is on.
    `sommelier-interactive-ux/RELEASE.md` (2026-12-13) records the activations. Prefer `RELEASE.md` (SVX-010).
  - `RELEASE.md` "No test server with exactly production's combination … not built" is superseded by #221.
  - R-CFG-1 says "planned, not verified: whether that secret is set". Main and nightly runs after #221 show the
    `e2e-profile` job green with an approved profile. The register correctly cannot see hosted settings; leave its
    wording.
- **Duplicate or obsolete PR candidates (do not close):**
  - #94, #95, #97, #100, #104, #106 and #89 (SVX-021).
  - #116 (route announcer flake) is TST's to decide.
  - #188 and #189 are already closed into #191.
- **Local-only work and safe transfer plan:** all 37 worktrees of this session were checked.
  - 28 worktrees are on pushed branches with nothing ahead of their remote. 26 of them are contained in `main`; the
    other two (`ux-b`, `ux-c`) are the closed PRs #188/#189, whose content reached `main` through #191.
  - `claude/sommelier-v1plus-bench` (no remote branch of its own): its commits are in the pushed
    `claude/lucid-knuth-ck7ge0`.
  - `local/beta-candidate` (local only): merges of #171 and #173, both merged since.
  - Six detached worktrees sit on commits in `main`, except `ux`, which is on the simulation commit of
    `sim/p7-on-p6`.
  - `sim/p7-on-p6` and the detached `ux` and `recheck` hold only untracked drafts of `e2e/sommelier-journey.spec.ts`,
    `service-v1plus.test.ts`, `sommelier-ux-sweep.spec.ts`, `review/`, `P8_RECHECK_PLAN.md` and
    `results/p8-recheck/`. Later versions of all of them are on `main` (#164, #179).
  - **No unique code or docs are local-only.** The only local-only material is SVX-020, which is not for the
    repository.
- **Missing GitHub items:** propose issues for SVX-010, SVX-013 (S2-37/38), SVX-019, SVX-020 (owner decision),
  SVX-023 and SVX-009 (decision record). None was created under this documentation-only authorisation.
- **Cross-workstream dependencies:**
  - SOP: SVX-011, plus retention and history.
  - RED: SVX-025, SVX-026.
  - TST: SVX-014, SVX-015, SVX-016, SVX-029, SVX-030.
  - WIN: SVX-018, SVX-024.
  - RAT/SCN: SVX-015.
  - INF: SVX-005, SVX-022.
  - CST: SVX-007, SVX-008, SVX-023.
  - APP: SVX-004, SVX-008.
  - Legacy SOI session: SVX-021.
- **Deferred or rejected, and why:** SVX-027 (no professional review), SVX-031 (Sommelier 2.0) and SVX-032 (owner
  accepted), plus the rejected alternatives under "Scope and history". The #208 translation-budget increase
  (65,200 → 65,400 bytes) was approved by the owner on 2026-12-13 for another workstream; it is not this
  workstream's.
- **Manual owner-only actions:** SVX-001, 002, 003, 004 (people), SVX-005, 006, 007, 008 (decisions and hosted
  configuration), SVX-009, 012 (activation GO and budget), SVX-020, SVX-021, SVX-022 (push or deploy approval), and
  the hosting switch comment (SVX-005). Evidence stays with the owner; the repository gets only abstract records.

## Submission summary

- **Counts by priority:** P0 0, P1 11, P2 12, P3 9; total 32.
- **Counts by category:** release blockers 8 (SVX-001 to 008, plus SVX-018 as a blocker for specific activations),
  desired functionality 5, optional improvements 13, deliberately deferred or accepted 5.
- **New, not previously tracked in GitHub or the Ultra Sprint seeds:** SVX-010 (stale status docs), SVX-011 (SOP
  edits Polish files), SVX-019 (audit re-check), SVX-020 (local-only P8 material), SVX-022 (staging branch moved, 170
  commits behind), SVX-023 (model/prompt change trigger), and the proposed P1 for SVX-009 (grounding gap while
  `check` is off).
- **Known omissions:**
  - Hosted state was not re-read for this handover: the owner's 2026-12-13 confirmation and the 2026-12-14 read-only
    deployment check are the latest.
  - The "features: on" state is as of 2026-12-10.
  - Row-level status of the gap audit is SVX-019.
- **Access limitations:** secrets and artifact blobs are unreadable; hosting is read-only; provider limits and the
  allow-list are owner-confirmed only.
- **Complete?** The session considers this handover complete for its scope. Not VALIDATED: that is the
  coordinator's call.
