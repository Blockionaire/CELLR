# Workstream handover — Sommelier intelligence: V1+ consolidation session (supplemental)

- Workstream ID / session ID: SOI (supplemental to [`sommelier-intelligence.md`](sommelier-intelligence.md)) / session
  slug `v1plus-consolidation` (the session that delivered #113 follow-ups, #122 P1, #123 P2, #125 and #127).
- Status: SUBMITTED
- Verified on (UTC/date): 2026-12-16
- Main SHA / branch SHAs inspected: `main` `96fdd2775de96e7eb3ce82c7e986ead67e4d3132` (after #230).
  `staging/sommelier` `5e7d44da5d0c3aedec29f2db4aaee660967a2f7a` (0 ahead, 170 behind `main`).
  This session's branches are all fully merged (0 commits ahead of `main`): `claude/sommelier-v1plus-closeout` (#122),
  `claude/sommelier-v1plus-p2` (#123), `claude/ci-stability-3d-ocr` (#125), `claude/admin-e2e-ci-fix` (#127),
  `claude/zealous-cray-4jbkui` (#112). The P8 result branches `claude/sommelier-v1plus-p8-results` and
  `claude/sommelier-p8-recheck-results` are also 0 ahead.
- Evidence and access limits:
  - **Read:** GitHub REST (PRs, issues, branches, compare, Actions runs) and the repository at the SHAs above.
  - **Not read:** hosted state (Vercel and Supabase configuration, production `CELLR_SOMMELIER`, budgets, provider
    limits, logs). Everything hosted below is UNVERIFIED unless the repository records it.
  - **Container:** this session's container was replaced before this handover. No uncommitted or unpushed work
    existed: every branch above was pushed and merged.
  - **Lost scratch files:** two diagnostic scripts (a static-server and CDP comparison of the headless shell against
    full Chromium for #127) lived only in the old container's scratchpad. They are not needed: their conclusion is
    encoded in `apps/web/e2e/admin-pwa.spec.ts` and the #127 description.
  - **No paid calls, merges, migrations, deployments or flag changes** were made for this handover.

## Scope and history

This session ran the **Sommelier V1+ consolidation**: V1 with AI stays the primary sommelier, and code adds facts,
checks, limits and a no-model fallback (D-46). The session's chronology:

1. **Architecture and CI repairs around #113 and #114.** Merged earlier; out of scope here.
2. **P1 (#122, merged 2026-11-23).** Closeout and consistency of the Sommelier documents:
   - `SOMMELIER_CLOSEOUT.md`;
   - `DECISIONS.md` D-46 to D-53, where D-53 classifies each of D-46 to D-52 as confirmed, approved direction or
     proposal.
3. **CI stability (#125, merged).** Test-only changes:
   - `storage-premium` and `storage-gallery` split into one test per case;
   - a measured test timeout;
   - the OCR fixture wording;
   - the `settled()` helper for animations in `racks.spec.ts`.
4. **P2 (#123, merged as `b13cf26`).** The V1-with-AI evaluation harness on `main` (`scripts/sommelier-eval`):
   - a fail-closed paid guard: `SOMMELIER_EVAL_PAID=owner-approved`, a required `--budget-file` outside the
     repository, `--total-usd`, a reservation per call, an incomplete run exiting with code 3, and `--estimate`
     making no network calls;
   - the `CELLR_SOMMELIER` release configuration (parts `check`, `annotate`, `quantities`, `menu`, `fallback`),
     empty by default;
   - D-54, which proposes $2 for three baseline runs. It is a proposal, not approved.
5. **Admin test repair (#127, merged).** It fixed main's red E2E after #124:
   - `ensureAdmin()` now runs before `seed()`;
   - the PWA identity is read via `Page.getAppManifest`, because `Page.getAppId` is empty in the headless shell.
6. **Final post-merge CI on `b13cf26`** (run 45235862106): 23 of 23 jobs green on attempt 2, after one re-run of 3D
   shard 4 for `cellar3d.spec.ts:171`.

**After this session, other sessions continued the workstream on `main`.** None of this is work from this session;
it is listed so the reader knows what supersedes this session's last report:

- the parts: P3 `check` (#128), P4+P5 (#129), P6 `menu` (#133), P7 `fallback` (#141);
- monitoring (#160);
- P8 tooling and docs (#164);
- the go-live audit (#169);
- the UX fixes (#171);
- P8 paid results (#172) and the recheck of `check` on prompt v6 (#176, #179);
- the S-CORE, S-QA and S-QUAL fixes (#170, #173, #174, #175, #177, #181);
- Sommelier Interactive UX 1.0 (#187, #191; activated in production on 2026-12-04 according to the repository's
  release record);
- the polish PRs (#219, #220);
- the acceptance handover (#218);
- the production-equivalent CI profile (#221).

The Sommelier Premium stack (#225 to #229) is open and belongs to SOP.

**Rejected alternatives that must not come back by merging old branches:**

- the 3.0 engines in front of V1 (D-46);
- variant C (AI dish reader), variant D (second opinion), the dish cache and the hybrid engine: measured with no gain
  and extra cost;
- merging the S5 to S11 stack as a stack (D-47).

Primary sources: `docs/sprints/sommelier-3-mega/` (start at `STATUS.md`, then `SOMMELIER_CLOSEOUT.md`, `DECISIONS.md`
D-46 onward, `GO_LIVE_GAP_AUDIT.md`, `SOMMELIER_2_BACKLOG.md`, `PR_STATUS.md`) and
`docs/sprints/sommelier-interactive-ux/`.

## Current inventory

Task IDs are new child IDs: `SOI-V1C-nn` maps to seed SOI-001 or SOI-002, or hands over to another workstream as
shown. Priorities are proposals.

| Stable task ID | Title                                                                                                                                                      | Priority                                                | Status                                                                                                          | GitHub / code reference                                                               | Dependencies                    | Owner approval                               |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- | ------------------------------- | -------------------------------------------- |
| SOI-V1C-01     | Bring the Sommelier status documents in line with #176/#179, P8, the spent budgets and the Interactive UX activation (SOI-002)                             | P1                                                      | Open; the documents contradict each other (see Reconciliation)                                                  | `STATUS.md`, `RELEASE_DASHBOARD.md`, `PRIVATE_BETA.md`, `COST_REPORT.md`              | None                            | None for docs; no decision implied           |
| SOI-V1C-02     | Finish the evidence for activating `check` on prompt v6 (SOI-002)                                                                                          | P1                                                      | Partly done: main set measured; holdout-dev and probe pairs missing; removed sentences not reviewed by a person | #176, #179, `results/p8-recheck/RESULTS.md`                                           | SOI-V1C-13 (review sheet)       | Paid budget required (D-51)                  |
| SOI-V1C-03     | Wine professional's review: serving, decanting and pour tables, annotations, menus, removed sentences, fallback knowledge                                  | P1                                                      | Not started (no returned forms in the repository)                                                               | `review/` forms, GO_LIVE_GAP_AUDIT P0 "EXPERT", D-49                                  | None                            | Owner engages the reviewer                   |
| SOI-V1C-04     | Definitive blind human holdout, scored once (D-50)                                                                                                         | P1                                                      | Not run                                                                                                         | `scripts/sommelier-eval/human-holdout.ts`, `review/holdout-*`                         | SOI-V1C-03 recommended first    | Paid and human approval required             |
| SOI-V1C-05     | Production prerequisites before any `CELLR_SOMMELIER` part: configuration form, budgets and provider hard limit, rollback timing, log retention and alerts | P0                                                      | UNVERIFIED (owner-held)                                                                                         | PRODUCTION_READINESS §8.1–§8.3; GO_LIVE_GAP_AUDIT OPS-1..4                            | INF (#184)                      | Owner performs                               |
| SOI-V1C-06     | Real-device acceptance of the Sommelier (owner plus 3–5 users)                                                                                             | P0 for public launch, P1 for beta                       | Not recorded; Interactive UX "user acceptance open"                                                             | `review/owner-phone-checklist.nl.md`, `ACCEPTATIETEST.md`, UX-1                       | SOP-001 E (#229), APP-001       | Owner                                        |
| SOI-V1C-07     | Staging Preview for the Sommelier: sync `staging/sommelier`, prove isolation (steps D1–D6), STAGING GO                                                     | P1                                                      | Not deployed; branch 170 behind                                                                                 | `STAGING_PREVIEW.md`; INF-001 (#214), INF-002 (#215)                                  | INF-001, INF-002                | Owner approves the push (it is a deployment) |
| SOI-V1C-08     | Disposition of the legacy 3.0 stack (SOI-001)                                                                                                              | P1                                                      | Proposals written; nothing closed                                                                               | #94, #95, #97, #100, #104, #106, #89; `SOMMELIER_2_BACKLOG.md` §3                     | SOI-V1C-09 before closing       | Owner closes or changes drafts               |
| SOI-V1C-09     | S2-1: copy the cited evidence files from the branches onto `main` before any close                                                                         | P2                                                      | Open                                                                                                            | `SOMMELIER_2_BACKLOG.md` S2-1                                                         | None                            | None (docs and results only)                 |
| SOI-V1C-10     | S2-2: archive decisions D-19 to D-45 on `main`                                                                                                             | P3                                                      | Open                                                                                                            | `SOMMELIER_2_BACKLOG.md` S2-2                                                         | None                            | None                                         |
| SOI-V1C-11     | Paid-evaluation budget register: supersede D-54 and D-51's amounts with what was actually approved and spent                                               | P2                                                      | Open; D-54 still reads "Proposal"                                                                               | `DECISIONS.md` D-51, D-53, D-54; `P8_MEASUREMENT_PLAN.md` §7; `P8_RECHECK_PLAN.md`    | OD-009                          | Owner confirms wording                       |
| SOI-V1C-12     | Issue #166 is fixed in code; propose closing it                                                                                                            | P3                                                      | Fixed by #174 (`0488bb9`); issue still open                                                                     | #166, `packages/domain/src/sommelier-check.review.test.ts`                            | None                            | Owner closes                                 |
| SOI-V1C-13     | Issue #180: the evaluation's sentence splitter cuts after abbreviations                                                                                    | P2                                                      | Open; reproduced in code                                                                                        | #180, `scripts/sommelier-eval/claims.ts:104-106`                                      | Blocks a clean SOI-V1C-02 sheet | None                                         |
| SOI-V1C-14     | Issue #76: two identical concurrent requests both call the model                                                                                           | P3 (P2 if the CST cost review requires it)              | Open; accepted V1 residual risk                                                                                 | #76, S2-22, S2-27                                                                     | CST-001                         | Owner runs the read-only query               |
| SOI-V1C-15     | Owner goal: reliable wine answers and buying advice without invented prices                                                                                | P1 (no invented prices shown); P3 (sourced price bands) | Partly delivered: `check` on v6 removes prices, but only while `check` is on                                    | #176, #179; S2-21; risk R-05                                                          | SOI-V1C-02, SOI-V1C-05          | Activating `check` needs an owner GO         |
| SOI-V1C-16     | Remove the 3.0 engine path's side effect (ARCH-1) and the inert switches (S2-23)                                                                           | P2                                                      | Open; `sommelier_engine` still referenced in `service.ts`                                                       | `service.ts:185`, `:575`; `features.ts` (`sommelier_social`, `sommelier_experiences`) | SOI-V1C-08                      | Decision on ARCH-1                           |
| SOI-V1C-17     | Remaining items of the go-live audit, re-verified one by one                                                                                               | P2                                                      | Mixed; see detail                                                                                               | `GO_LIVE_GAP_AUDIT.md` §2                                                             | Various                         | Per item                                     |
| SOI-V1C-18     | → TST: `cellar3d.spec.ts:171` still flaky on `main`                                                                                                        | P2                                                      | Open; issue #102 not updated since 2026-11-20                                                                   | #102; run 45235862106                                                                 | TST-001                         | None                                         |
| SOI-V1C-19     | → TST: five flaky observations recorded only in this conversation                                                                                          | P2                                                      | Not in GitHub                                                                                                   | see detail                                                                            | TST-001                         | Coordinator decides whether to create issues |
| SOI-V1C-20     | → APP/INF: manual iPhone install check of the CELLR Admin PWA                                                                                              | P2                                                      | UNVERIFIED (no acceptance recorded)                                                                             | `docs/sprints/mobile-admin/README.md` "Not verifiable here"; #124, #127               | INF-001 (a preview deployment)  | Owner performs                               |
| SOI-V1C-21     | → TST: local Playwright browser mismatch in cloud containers                                                                                               | P3                                                      | Environment note                                                                                                | `apps/web/playwright.config.ts:47-48`                                                 | None                            | None                                         |
| SOI-V1C-22     | Delete this session's merged branches                                                                                                                      | P3                                                      | Optional                                                                                                        | branches listed in the header                                                         | None                            | Owner                                        |

Priority counts: P0 = 2, P1 = 7, P2 = 8, P3 = 5 (22 tasks).

- **P0:** SOI-V1C-05 and SOI-V1C-06.
- **SOI-V1C-06** is P0 for the public launch and P1 for the private beta.
- **SOI-V1C-14** is counted as P3.
- **SOI-V1C-15** is counted as P1.

## Task detail

### SOI-V1C-01 — Reconcile the Sommelier status documents

- **Status and evidence:** the documents were last updated on 2026-12-01 or 2026-12-02 (`git log` per file). Since
  then:
  - #176 (check on prompt v6) and #179 (recheck: no regression detected on the main set) merged;
  - Interactive UX was activated in production (`sommelier-interactive-ux/RELEASE.md`, 2026-12-04);
  - the polish PRs #219 and #220 merged;
  - the paid budgets were approved and spent.
- **Already done:** none of this is reflected in `STATUS.md`, `RELEASE_DASHBOARD.md`, `PRIVATE_BETA.md` or
  `COST_REPORT.md`.
- **Exact remaining actions:**
  1. `STATUS.md` resume block:
     - P8 is finished, not "running";
     - add #176/#179 and S-CORE/S-QA/S-QUAL (#170, #173, #174, #175, #177, #181);
     - add the Interactive UX and the polish PRs;
     - replace the "Next action" list.
  2. `RELEASE_DASHBOARD.md` and `PRIVATE_BETA.md`: `check` is no longer "NO-GO, prompt v7 regression". It runs on
     v6 now; what remains open is in SOI-V1C-02.
  3. `COST_REPORT.md`: the V1+ row says "pending (proposed $3), $0". Record the P8 approval ($5, 2026-11-30) and the
     recheck approval ($0.10, 2026-12-01) with the amounts the repository's results files state.
  4. Mark a production state only from the owner's abstract confirmation; never from observations.
- **Relevant files:** `docs/sprints/sommelier-3-mega/{STATUS,RELEASE_DASHBOARD,PRIVATE_BETA,COST_REPORT,PR_STATUS}.md`.
- **Dependencies:** none. These files are shared with whoever owns the main SOI handover.
- **Risks:** release decisions are taken from these pages. Today they understate `check` and overstate the money not
  yet spent.
- **Acceptance:** each claim cites a PR or results file; `pnpm format:check` passes.
- **Complexity:** S–M.
- **Priority rationale:** P1, because the activation order depends on these pages.
- **Last verified:** 2026-12-16, `git log` on `main` `96fdd27`.

### SOI-V1C-02 — Evidence for activating `check` on prompt v6

- **Status:** code merged (#176). The paid recheck (#179, within the approved evaluation budget (owner-held ledger)) [redacted: spend-figure] measured the main set:
  - no regression detected;
  - prices shown dropped from 15 of 124 answers to 0;
  - one invented "owned" wine dropped to 0.

  Two runs were stopped by the session's local proxy (stop rule e): holdout-dev and the probe pairs were not
  measured. `main-v6check-removed.csv` has empty verdicts.

- **Exact remaining actions:**
  1. Fix SOI-V1C-13, or note the known split in the sheet.
  2. A person fills in the verdicts in `results/p8-recheck/main-v6check-removed.csv`.
  3. With a new explicit budget approval (estimate: well under $0.05, from `P8_RECHECK_PLAN.md`'s per-set figures),
     run the missing holdout-dev and probe pairs with the existing harness:
     - a new budget file outside the repository;
     - the separate evaluation project;
     - unchanged stop rules.
  4. Update the dashboard (SOI-V1C-01).
- **Risks:**
  - **Cost:** small and bounded by the guard.
  - **Privacy:** synthetic sets only.
- **Acceptance:**
  - the pairs complete with no stop;
  - no regression detected on the paired measures (P8 rule a);
  - 0 shown invented facts;
  - removed-sentence false positives reviewed and acceptable to the owner.
- **Feature gate and rollback:** `check` in `CELLR_SOMMELIER`. Rollback: remove the name and redeploy. Every flag
  change also updates the CI profile `E2E_PRODUCTION_PROFILE` and needs a green run by hand with `profile: approved`
  (`sommelier-interactive-ux/RELEASE.md` step 4).
- **Owner approval:** the paid budget (OD-009) and, separately, any activation.
- **Complexity:** S.
- **Priority:** P1.

### SOI-V1C-03 — Wine professional's review

- **Status:**
  - the forms and instructions exist in `docs/sprints/sommelier-3-mega/review/` (NL+EN);
  - the owner decided (2026-11-25) on one independent wine professional and three cooks;
  - no returned review is in the repository.
- **Remaining:** the owner engages the reviewer and sends the forms. Returned forms are kept by the owner. The
  repository records only abstract outcomes.
- **Gates:**
  - production for `annotate` and `quantities` (public launch);
  - `menu`;
  - always `fallback` (D-49).
- **Complexity:** M (external).
- **Priority:** P1.

### SOI-V1C-04 — Definitive blind human holdout

- **Status:** the frame exists (`human-holdout.ts`, escrow and seal, `review/holdout-*`). P8 used model-scored
  holdout sets; the definitive human holdout (D-50, confirmed) has not been scored.
- **Remaining:**
  1. Seal procedure per `human-holdout/README.md`.
  2. A budget approval.
  3. Score once after the build freeze.
- **Acceptance:** scored once, seal intact, and the results are reported with clustered intervals.
- **Complexity:** M.
- **Priority:** P1, because definitive quality claims require it.

### SOI-V1C-05 — Production prerequisites (owner)

- **Status:** UNVERIFIED. These rows are owner actions:
  - OPS-1: configuration form §8.1 rows 1–8, including the advice model and reasoning effort matching what P8
    measured;
  - OPS-2: `AI_BUDGET_*` and a blocking hard limit on the provider project;
  - OPS-3: log retention or a drain, and one alert;
  - OPS-4: one timed redeploy and one timed instant rollback;
  - fixing the stop criteria (OPS-6 wording).
- **Acceptance:** per GO_LIVE_GAP_AUDIT §2 P0. No `ai_budget_unguarded` line during the phase-0 week.
- **Privacy:** only abstract confirmation in the repository.
- **Priority:** P0 for any part activation.

### SOI-V1C-06 — Real-device acceptance

- **Status:**
  - no person has used the V1+ parts on a device according to the repository (UX-1);
  - Interactive UX: "user acceptance open";
  - the Premium stack adds its own acceptance (#229).
- **Remaining:** one combined acceptance session plan with SOP and APP, so testers are not asked three times. Use the
  phone checklist (NL), `ACCEPTATIETEST.md`, and the parts actually switched on (QA-7: the checklists assume all five
  parts).
- **Priority:** P0 for the public launch, P1 for the private beta.

### SOI-V1C-07 — Sommelier staging Preview

- **Status:**
  - `staging/sommelier` is at `5e7d44d`, 170 commits behind `main`, and has never been deployed as far as the
    repository shows;
  - `STAGING_PREVIEW.md` holds steps B–D and checks D1–D6;
  - it overlaps INF-001 (preview isolation, #214) and INF-002 (review cellars, #215).
- **Remaining:**
  1. Decide with INF whether the Sommelier still needs its own staging branch or uses the INF staging review
     environment.
  2. Then sync the branch (a push is a deployment, and needs the owner's approval), run D1–D6, and record STAGING
     GO/NO-GO.
- **Risk:** a Preview with production credentials (exactly INF-001's subject).
- **Priority:** P1.

### SOI-V1C-08 — Legacy 3.0 stack disposition (SOI-001)

- **Status, verified 2026-12-16:**
  - **#94** is open and **not a draft**. This contradicts D-47's approved direction ("stay open as unmerged drafts")
    and SOMMELIER_2_BACKLOG §3 ("set to draft").
  - **#95, #97, #100, #104 and #106** are open drafts.
  - **#98** is closed.
  - **#89**, the tracking issue, still describes the S0–S8 plan and migrations 0048/0049.
  - The capture is complete in `SOMMELIER_2_BACKLOG.md` §1 and §2 (S2-1 to S2-38), with closing proposals in §3 and
    draft comments in `PR_STATUS.md` §5.
- **New fact: migration numbers 0051–0053 are now taken on `main`** by the ratings work:
  - `20261129000051_catalog_ratings.sql`;
  - `20261130000052_community_reviews.sql`;
  - `20261201000053_catalog_record_page.sql`.

  The legacy files `…0051_social_sommelier.sql` (#94), `…0052_sommelier_learning.sql` (#97) and
  `…0053_sommelier_friend_cellar.sql` (#100) can therefore never be applied as they are. Any revival needs the next
  free number from the migration coordinator (MIGRATION-QUEUE).

- **Remaining (owner):**
  1. Set #94 to draft.
  2. Close #95, #100, #104 and #106 after SOI-V1C-09, **with "delete branch" unticked**. The branches are each
     other's bases, and `main` cites files on them.
  3. Keep #97 as a draft.
  4. Update or close #89 with a link to `SOMMELIER_2_BACKLOG.md`.
- **Risk:** deleting a base branch closes the stacked PR above it.
- **Priority:** P1 for the backlog hygiene of the Ultra Sprint. It is not a release blocker.

### SOI-V1C-09 — S2-1: evidence onto `main`

- **Remaining:** copy, unchanged and with their source commit noted:
  - `results/s9-ai-comparison.json` and `AI_COMPARISON.md` (#100);
  - `results/s10-paid-comparison.json` and `HYBRID_EVALUATION.md` (#104);
  - `FINAL_REPORT.md` (`claude/sommelier-3-s8-release`).
- **Why:** D-46 and `COST_REPORT.md` rest on them.
- **Acceptance:** no `main` document cites a branch-only file.
- **Complexity:** S.
- **Priority:** P2.

### SOI-V1C-10 — S2-2: archive D-19 to D-45

- **Remaining:** add an archive file marked "superseded in direction by D-46 to D-53". Keep D-20, D-21, D-22, D-29,
  D-30 and D-39 visible as the privacy guarantees a social or learning revival must keep.
- **Priority:** P3.

### SOI-V1C-11 — Paid-evaluation budget register

- **Status:**
  - D-51's amounts ($3 for the release) and D-54 ($2 for three baseline runs) are still "Proposal";
  - the standalone three-run V1 baseline that D-54 budgeted was never run as such;
  - the paid work that did run was approved separately: P8 up to $5 (2026-11-30, `P8_MEASUREMENT_PLAN.md` §7) and
    the recheck up to $0.10 (2026-12-01, `P8_RECHECK_PLAN.md`).
- **Assumption, UNVERIFIED with the owner:** P8's v6 arm serves as the V1 baseline, which would make D-54 obsolete.
- **Remaining:** append a new decision entry that states:
  - D-54 is superseded or withdrawn;
  - which approvals exist, with scope and amount;
  - that any further run needs a new approval.

  Correct `COST_REPORT.md` (SOI-V1C-01). Record under OD-009.

- **Priority:** P2.

### SOI-V1C-12 — #166 is stale

- **Evidence:** the wall-clock ratio assertion `toBeLessThan(17)` no longer exists. #174 (`0488bb9`, "counts instead
  of clocks") replaced it.
- **Remaining:** the owner closes #166 with that reference.
- **Priority:** P3.

### SOI-V1C-13 — #180: sentence splitter in the evaluation

- **Evidence:** `scripts/sommelier-eval/claims.ts:104-106` still splits on `(?<=[.!?…])\s+(?=[A-Z0-9À-Ý"“(])`. The
  product's `sentences()` in `packages/domain/src/sommelier-check.ts` already skips known abbreviations.
- **Remaining:** reuse the domain's abbreviation list or splitter in `claims.ts`, and add a unit test with "Dr.
  Loosen".
- **Acceptance:** `pnpm --filter sommelier-eval test` is green, and the recheck sheet regenerated without paid calls
  shows one row per sentence.
- **Complexity:** S.
- **Priority:** P2, because it makes SOI-V1C-02's human review cleaner.

### SOI-V1C-14 — #76: duplicate concurrent model call

- **Status:** open. It was accepted as a residual risk in `sommelier-v1/README.md` §6. The decision query exists only
  on #97's branch (`COST_REPORT.md` §"The duplicate model call (#76)", D-25).
- **Remaining:**
  1. S2-22: the owner runs the read-only query; the results stay owner-held.
  2. Then decide on S2-27 (in-flight dedupe).
- **Dependency:** CST-001 unit economics.
- **Priority:** P3. Raise it to P2 if CST finds a material cost.

### SOI-V1C-15 — Reliable answers and buying advice without invented prices

- **Origin:** this session's last report (2026-11-23) named the owner's next goal as "betrouwbare wijnantwoorden en
  aankoopadvies zonder verzonnen prijzen". It was recorded only in this conversation. No single GitHub item names it.
- **What `main` delivers:**
  - `check` on prompt v6 (#176) removes model-estimated prices and invented "owned" wines from V1's answers. It was
    measured at 15 of 124 answers showing a price without `check`, and 0 with it.
  - The engine path's D-17 drops `verdict` and `buy` when `sommelier_engine` is on. That path is not the product
    path (D-46).
- **Not delivered:**
  - the protection is active only while `check` is switched on in production (UNVERIFIED; the repository records no
    activation of `check`);
  - sourced "usually from about" price bands (S2-21; alcohol marketing and age check, R-07);
  - live offers (blocked on a licensed source, R-05).
- **Remaining:**
  1. SOI-V1C-02.
  2. SOI-V1C-05.
  3. An owner GO for `check`.
  4. S2-21 stays a deferred design item.
- **Acceptance:** in production, no answer shows a model-estimated price or a wine as owned that the cellar does not
  hold. Monitored through `sommelier_answer` codes (`trimmed` and `replaced` rates); thresholds in
  `RELEASE_DASHBOARD.md` phase 1.
- **Priority:** P1 for "no invented prices shown"; P3 for sourced price bands.

### SOI-V1C-16 — ARCH-1 and the inert switches

- **Evidence:** `apps/web/src/server/sommelier/service.ts:185` and `:575` still branch on `sommelier_engine`.
  `packages/domain/src/features.ts` keeps `sommelier_social` and `sommelier_experiences`, which do nothing (R-15).
- **Remaining:** after SOI-V1C-08, one decision PR:
  - remove the engine branch, or keep it with a test that `fallback` is not silently disabled;
  - remove the inert switches and their register entries (S2-23).
- **Shared files:** the answer path. It needs coordination with SOP, because #225 touches
  `packages/domain/src/sommelier.ts`.
- **Priority:** P2.

### SOI-V1C-17 — Go-live audit items, re-verified

**Merged on `main` and verified by PR state:**

| Audit item     | PR   |
| -------------- | ---- |
| AIQ-3 and BE-5 | #170 |
| ARCH-6         | #173 |
| UX-2, 3, 4c    | #171 |
| AIQ-1, 2       | #175 |
| QA-3, 5, 6     | #174 |

The stock and quantity fixes also merged: #177 and #181 (with follow-ups S2-37 and S2-38).

**Not re-verified one by one; treat as open until checked against code:**

- BE-1 (kept answers show an old cellar), BE-2 (rate limits on GET, DELETE and PUT), BE-3 (round trips), BE-4
  (retention; SOP takes this over with 0069);
- AIQ-4 to AIQ-10;
- UX-5 to UX-8;
- QA-2, QA-4, QA-7;
- OPS-6, OPS-7;
- ARCH-5, ARCH-9.

**Remaining:** a read-only pass mapping each item to code or PR evidence, then the result into the main SOI
handover.

**Priority:** P2.

### SOI-V1C-18 — `cellar3d.spec.ts:171` (hand over to TST)

- **Evidence:**
  - on the `main` push run 45235862106 (`b13cf26`, 2026-11-23), 3D shard 4 failed on `[desktop]
cellar3d.spec.ts:171` in both tries of attempt 1, and passed on a re-run of the failed job;
  - it had passed on the three runs before;
  - no 3D code had changed;
  - documented as flaky since `SPRINT-2A-REPORT.md`.

  Issue #102 has had no update since 2026-11-20, so this recurrence is not in GitHub.

- **Remaining:** TST reproduces the failure under load and fixes it as test-only, like #125. No skip, no general
  timeout increase, no extra retries.
- **Priority:** P2.

### SOI-V1C-19 — Flaky observations recorded only in this conversation (hand over to TST)

These were observed during this session (2026-11-22 and 2026-11-23); none has an issue. The line numbers are from
`main` around `b13cf26` and may have moved.

| Test                          | Observation                                                                                                                                                                |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `storage-gallery.spec.ts:232` | flaky in CI and passed on retry; also named in the Smart Cellar 3D Sprint 10 report                                                                                        |
| `sprint-u.spec.ts:520`        | flaky in CI, passed on retry                                                                                                                                               |
| `sources.spec.ts:272`         | flaky in CI, passed on retry                                                                                                                                               |
| `admin-mobile.spec.ts:286`    | flaky in CI, passed on retry                                                                                                                                               |
| `admin-http.spec.ts:46`       | timed out once locally with all admin specs on 3 workers: a sign-in race, because it uses `helpers.signIn` without the admin-session retry. It passed alone and on a rerun |

- **Remaining:** TST checks these against the current flake list (#193, #222) and opens one issue or adds them to an
  existing one. Proposal only: no issue was created.
- **Priority:** P2.

### SOI-V1C-20 — CELLR Admin PWA on a real iPhone (hand over to APP or INF)

- **Status:** #127 proves the manifests in the headless shell (`Page.getAppManifest`). The manual iPhone check in
  `docs/sprints/mobile-admin/README.md` ("Not verifiable here", steps 1–7) was an acceptance criterion of the #127
  request. No result is recorded.
- **Remaining:** the owner runs it once on a preview deployment that is safe per INF-001, and records an abstract
  pass or fail.
- **Priority:** P2. It is admin-only, so not a public-launch blocker.

### SOI-V1C-21 — Local Playwright browser in cloud containers (hand over to TST)

- **Facts:**
  - `@playwright/test` is 1.64.0 and expects its own Chromium build;
  - cloud containers ship `/opt/pw-browsers/chromium_headless_shell-1243`;
  - local runs need `PLAYWRIGHT_CHROMIUM_PATH` pointing at that headless shell (`apps/web/playwright.config.ts:47-48`);
  - CI uses the headless shell, so CDP `Page.getAppId` returns nothing there; use `Page.getAppManifest`.
- **Remaining:** none required. Optionally add a line to the testing docs.
- **Priority:** P3.

### SOI-V1C-22 — Merged branch cleanup

- **Candidates:** `claude/sommelier-v1plus-closeout`, `claude/sommelier-v1plus-p2`, `claude/ci-stability-3d-ocr`,
  `claude/admin-e2e-ci-fix`, `claude/zealous-cray-4jbkui`. Each is 0 commits ahead of `main`.
- **Do not delete** any `claude/sommelier-3-s*` branch (see SOI-V1C-08).
- **Owner only. Priority:** P3.

## Reconciliation

### Conflicting status claims and preferred source

1. **`check` status.**
   - `RELEASE_DASHBOARD.md`, `PRIVATE_BETA.md` and `STATUS.md` (2026-12-01) say NO-GO because of the prompt v7
     regression.
   - `results/p8-recheck/RESULTS.md` (#179) and #176 (merged) say `check` now runs on v6, with no regression
     detected on the main set.
   - **Preferred:** the recheck results, with its stated limits.
2. **Paid spend.**
   - `COST_REPORT.md` says "none has been made for V1+ … $0".
   - The P8 results and the recheck record approved, executed runs.
   - **Preferred:** the plans' §7 and the results files.
3. **`STATUS.md` "P8 running" and "Next action 1".** Stale, because #172 and #179 are merged.
4. **D-47 against reality.** #94 is not a draft.
5. **The legacy migrations 0051–0053.**
   - D-48 says they are not applied without approval. That remains true, but the numbers are now used by applied
     ratings migrations on `main`.
   - `MIGRATION-QUEUE.md`'s note "Older Sommelier 3.0 branches may contain conflicting legacy migration proposals" is
     confirmed.
6. **This session's last report** said "next is P3". In the V1+ plan, P3 (`check`) was then delivered by another
   session (#128). The owner's underlying goal is tracked as SOI-V1C-15.

### Duplicate or obsolete PR candidates (do not close)

| PR / issue            | Disposition                              |
| --------------------- | ---------------------------------------- |
| #95, #100, #104, #106 | Close after capture; keep their branches |
| #94, #97              | Keep as drafts                           |
| #89                   | Update or close                          |
| #166                  | Fixed in code; close                     |

### Local-only work and transfer plan

None. Everything this session produced is merged. The two diagnostic scripts were not committed and are not needed
(see the header).

### Missing GitHub items

Proposals only; nothing was created:

1. An issue for SOI-V1C-19 (flake list).
2. A comment on #102 with the recurrence of 2026-11-23.
3. A docs PR for SOI-V1C-01 and SOI-V1C-11.
4. An issue for SOI-V1C-15 as the owner-visible goal, linking S2-21.

### Cross-workstream dependencies

| Workstream | What connects                                                                                                                                                                                                                                                                                   |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SOP        | #225 touches `packages/domain/src/sommelier.ts`, `server/sommelier/types.ts` and adds migration 0069; #226 touches `server/sommelier/conversation.ts`. These overlap with BE-4, S2-35 and S2-36 (multi-conversation is SOP's now) and with SOI-V1C-16. One owner for the answer path is needed. |
| RED        | #228 redraws the Sommelier screen. `sommelier-interactive-ux/HANDOVER-REDESIGN.md` hands two items over. UX-5..8 and S2-33/34 overlap.                                                                                                                                                          |
| INF        | SOI-V1C-07 and SOI-V1C-20 depend on preview isolation and staging.                                                                                                                                                                                                                              |
| CST        | SOI-V1C-05 (budgets), SOI-V1C-14 (#76), menu relative cost.                                                                                                                                                                                                                                     |
| TST        | SOI-V1C-18, 19, 21; the production-equivalent profile (#221) must be updated with any `CELLR_SOMMELIER` change.                                                                                                                                                                                 |
| APP        | SOI-V1C-06.                                                                                                                                                                                                                                                                                     |

### Explicitly deferred or rejected

| Item                                                | Status and reason                                                                                                      |
| --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Social sommelier (S2-12 to S2-15)                   | Deferred. D-48 is an approved direction; option A (no friend data reaches a model) is a proposal still to be confirmed |
| Outcome learning (S2-10, S2-11)                     | Deferred, D-48                                                                                                         |
| `fallback` activation                               | Deferred until the expert review, D-49                                                                                 |
| Variants C and D, the dish cache, the hybrid engine | Rejected: measured with no gain                                                                                        |
| The engines in front of V1                          | Rejected, D-46                                                                                                         |
| Live offers                                         | Blocked, R-05                                                                                                          |
| The S2-3 to S2-9 engine improvements                | Deferred to Sommelier 2.0                                                                                              |

### Manual owner-only actions

SOI-V1C-03, 04, 05, 06, 07 (push approval), 08, 12, 20 and 22. Evidence stays with the owner; the repository gets
only an abstract pass or fail and a date.

## Submission summary

- **22 tasks:** P0 = 2, P1 = 7, P2 = 8, P3 = 5.
- **Hard release blockers:**
  - before any `CELLR_SOMMELIER` activation: SOI-V1C-05;
  - before the public launch: SOI-V1C-06;
  - before the public launch or `check` activation respectively: SOI-V1C-02, 03 and 04;
  - before the public launch: SOI-V1C-07.
- **Wanted:** SOI-V1C-01, 08, 09, 11, 13, 15, 16, 17.
- **Optional:** SOI-V1C-10, 12, 14, 21, 22.
- **Handed over:** SOI-V1C-18, 19 and 21 to TST; SOI-V1C-20 to APP or INF.

**New, not previously tracked in GitHub:**

- SOI-V1C-01: the status documents contradict #179;
- SOI-V1C-11: D-54 is obsolete;
- SOI-V1C-12: #166 is stale;
- SOI-V1C-15: the owner goal, recorded only in conversation;
- the reuse of migration numbers 0051–0053 (in SOI-V1C-08);
- the #102 recurrence;
- the SOI-V1C-19 flake list;
- the SOI-V1C-20 iPhone check result being absent.

**Known omissions:**

- hosted state is not inspected;
- the go-live audit items in SOI-V1C-17 are not individually re-verified;
- the work of the P3 to P8, UX and polish sessions is summarised from repository evidence, not from those sessions'
  conversations.

**Is the handover complete?** It is complete for this session's own scope. The main SOI handover file is left to the
session or sessions that delivered P3 to P8 and the UX work; the coordinator reconciles the two. Not VALIDATED.
