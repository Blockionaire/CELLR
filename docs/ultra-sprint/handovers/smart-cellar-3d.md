# Workstream handover — Smart Cellar 3D

- Workstream ID / session ID: SC3 / Claude Code session "Smart Cellar 3D mega sprint" (session slug `sc3d-mega-sprint`,
  branches `claude/*-bqvck4`)
- Status: SUBMITTED
- Verified on (UTC/date): 2026-12-16T16:19Z
- Main SHA / branch SHAs inspected:
  - `main` `96fdd2775de96e7eb3ce82c7e986ead67e4d3132` (#230 merged)
  - #131 `claude/sc3d-shared-racks-foundation-bqvck4` `1124277a62f98c613537e10207aa11846a2bd532`
  - #143 `claude/sc3d-shared-racks-ui-bqvck4` `3db1019068afa5be70460c0ef7d23d9189db43d0`
  - #208 `claude/privacy-recovery-ledger-bqvck4` `ea042433201b552143d41630adcd168c3ce9542d`
  - #132 `claude/sc3d-depth-bqvck4` `6114f9483b429a630f208f80cac35595e6822967`
  - `claude/hosted-validation-bqvck4` `706f12df61e892437b8b35b0a018ab404d9448cd` (never to be merged)
  - #198 `claude/beautiful-hamilton-8co2ds` `67ea6155d5e2ac02c50b212499aa5dd7b131ddf6` (Scanner workstream; read only)
- Evidence and access limits:
  - GitHub: read through `gh api` REST; branch contents through git.
  - Local-only state: every worktree of this session was inspected for uncommitted and unpushed work (see
    Reconciliation).
  - Hosted, read-only, 2026-12-16:
    - staging's migration history was read: it ends at 0063, nothing from 0064 on applied;
    - the production migration history was **not** read (the query was refused in this session) and is UNVERIFIED
      here. The owner stated on 2026-12-13 that production ends at 0063;
    - Vercel branch-scoped variables and the Supabase project list were read (see SC3-004).
  - No observation beyond these abstract statuses is recorded here.
- Supplemental file of this session: [backup-recovery-sc3d-mega-sprint.md](backup-recovery-sc3d-mega-sprint.md)
  (Privacy Recovery Ledger, #208, real-AWS validation). The BAK placeholder itself was not edited.

## Scope and history

**Intended outcome.** The 3D cellar's remaining work in four parts:

1. Rack Builder layout saves that compare the revision inside the database (compare-and-swap, migration 0065).
2. Shared Racks: one physical rack shared by several households. A closed pilot of at most three people first; a
   public release only later.
3. Its privacy boundaries: retention, anonymisation, rights, a legal hold, and recovery after a restore.
4. Depth storage: more than one bottle per cell. Built, but disabled, with separate activation gates.

**What happened, in order** (the sprint documents hold the detail; this list only points at them):

- **Release 1 (Quick Add and 3D polish), merged and accepted.**
  - #121 merged 2026-12-06; #134 merged 2026-12-06; #200 merged 2026-12-06 (it replaces #135, which was closed).
  - The owner's iPhone acceptance passed, and Release 1 was closed by #202 (merged 2026-12-10; the owner accepted it
    after the fact).
  - Docs: `docs/sprints/smart-cellar-3d/RELEASE-1.md`, `SPRINT-7.2-REPORT.md`, `SPRINT-10-3D-POLISH-REPORT.md`.
- **Release 2 (compare-and-swap), merged, not migrated.**
  - #130 was merged on 2026-12-10 as a merge commit, on the owner's explicit GO for #130 only.
  - The owner decided: "Migratie 0065 niet toepassen" until the coordinated order allows it.
  - Docs: `SPRINT-8-LAYOUT-CAS-REPORT.md`, `PROPOSAL-layout-compare-and-swap.md`.
- **Shared Racks, draft stack, CI green, not merged.**
  - #131 (foundation, migration 0066) is the base; #143 (screens) sits on it.
  - Privacy work: retention, anonymisation, rights, legal hold, ops view and in-app notice.
  - 13 rounds of independent review.
  - Docs: `ADR-010-shared-racks.md`, `SHARED-RACKS-REPORT.md` (§7 is the risk register), `SHARED-RACKS-PRIVACY.md`,
    `SHARED-RACKS-PRIVACY-ASSESSMENT.md`, `SHARED-RACKS-PILOT.md` (pilot runbook) on the #143/#208 branches.
- **Hosted validation, passed and accepted by the owner (2026-12-15).**
  - What ran: a throwaway hosted Supabase project and a real Vercel preview, with 80,002 history lines, covering the
    migrations, permission suite, roles and grants, the paged and streamed export, the restore, the privacy replay and
    the Storage restore.
  - Record: `docs/sprints/smart-cellar-3d/HOSTED-VALIDATION-RESULTS.md` (on #143 and #208).
  - Deviations HV-1 to HV-3 are `SHARED-RACKS-REPORT.md` §7 items 12–14.
- **Depth storage (#132), draft and stale.** Built and reviewed behind a closed gate, but not restacked since 2026-12-07.
- **Privacy Recovery Ledger (#208), draft.** Stacked on #143; see the supplemental file.

**Owner decisions this workstream depends on.** Many exist only in this session's conversation and are not yet in the
repository; they are listed here so they are not lost.

| Date       | Decision (abstract)                                                                                                                                                                                                                                                                                                                               | Recorded in repo?                                                                                             |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| 2026-12-06 | Shared Racks starts as a closed pilot; a public release needs a separate GO. The last owner deleting their account archives the rack. History is visible from a member's latest joining. Privacy GO and its amendment                                                                                                                             | yes, `SHARED-RACKS-REPORT.md` §10, §11, §14                                                                   |
| 2026-12-10 | #130: GO for #130 only (merged). #202 accepted after the fact. **Merge authorisations are recorded per PR; one PR's GO never covers another PR or a release**                                                                                                                                                                                     | partly (MIGRATIONS.md reserved numbers); the rule itself: **no**                                              |
| 2026-12-10 | Do not apply 0065                                                                                                                                                                                                                                                                                                                                 | #130 description; **not** in a decision log                                                                   |
| 2026-12-10 | `privacy_ledger_held()` is a hygiene exception: boolean only, no data, no writes, function-specific, documented and tested                                                                                                                                                                                                                        | yes (ADR-001 line ~165, `00_hygiene.test.sql`), on #208 only                                                  |
| 2026-12-10 | Throwaway hosted validation project: synthetic data only, separate credentials, staging and production untouched, ≥ 80,000 lines; delete afterwards. "Hosted validation is not skipped without concrete need"                                                                                                                                     | yes, `HOSTED-VALIDATION-RESULTS.md`                                                                           |
| 2026-12-10 | Temporary pilot risk acceptance (≤ 3 users, without the ledger). Conditions: hosted restore validation, CI and review green, legal conditions, a published privacy notice, a fresh backup, and the restored environment stays closed. **Not** permission to activate. **No public Shared Racks release without an operational, validated ledger** | partly (`SHARED-RACKS-PILOT.md` §2a says the pilot does not wait for the ledger); the conditions list: **no** |
| 2026-12-10 | No subscription upgrade and no paid service without the owner's approval                                                                                                                                                                                                                                                                          | no                                                                                                            |
| 2026-12-10 | Functional scope frozen: no merge, staging or production migration, activation or flag change without a separate GO                                                                                                                                                                                                                               | no                                                                                                            |
| 2026-12-13 | Legal dossier kept **outside** the public repository                                                                                                                                                                                                                                                                                              | no (see SC3-008)                                                                                              |
| 2026-12-13 | #198 and 0064 are handled first; 0065–0068 are not applied until 0064 is applied **and verified on staging and production**; the order is coordinated with the Scanner workstream                                                                                                                                                                 | #198 description only                                                                                         |
| 2026-12-13 | Shared translation layer: `sharedRacks.inRack` added; `SHARED_BUDGET` 64,000 → 65,200 on #143                                                                                                                                                                                                                                                     | yes, the comment in `apps/web/src/i18n/client-messages.ts` on #143                                            |
| 2026-12-14 | `SHARED_BUDGET` 65,400 on #208, for `errors.TRY_LATER` and `errors.MAINTENANCE` only. Conditions: reason recorded, CI check kept, no general margin, a raise for #198 decided separately, cumulative impact checked at integration                                                                                                                | yes, the comment in `client-messages.ts` on #208                                                              |
| 2026-12-15 | Hosted validation results accepted. GO to delete **only** the throwaway project, after durable documentation (done). HV-1 to HV-3 go into the risk register and are assessed separately before the release                                                                                                                                        | yes, `HOSTED-VALIDATION-RESULTS.md`; the teardown is open (SC3-004)                                           |

**Rejected or retired alternatives:**

- #135 was replaced by #200.
- The depth migration was renumbered 0054 → 0067 → 0068; the ledger took 0067.
- The Shared Racks migration was renumbered (now 0066).
- The streamed-export test on the preview did not use a bypass token or a firewall change. It ran in a headless browser
  through the owner's share link, on the owner's one-off choice.

## Current inventory

Seed IDs are kept; SC3-001 to SC3-003 are split into child tasks. New IDs start at SC3-004.

| Stable task ID | Title                                                                                    | Priority | Status                                                                     | GitHub / code reference                               | Dependencies                                            | Owner approval                                              |
| -------------- | ---------------------------------------------------------------------------------------- | -------- | -------------------------------------------------------------------------- | ----------------------------------------------------- | ------------------------------------------------------- | ----------------------------------------------------------- |
| SC3-001-A      | Apply 0065 (layout CAS) on staging                                                       | P1       | Not started; staging ends at 0063 (read 2026-12-16)                        | #130, `20261215000065_smart_cellar_layout_cas.sql`    | SCN 0064 applied and verified on staging and production | Required (per operation)                                    |
| SC3-001-B      | Apply 0065 on production                                                                 | P1       | Not started; production UNVERIFIED (owner: 0063 on 2026-12-13)             | #130                                                  | SC3-001-A; fresh backup                                 | Required                                                    |
| SC3-001-C      | Post-0065 check of Rack Builder saves (production smoke, phone)                          | P2       | Not started                                                                | `SPRINT-8-LAYOUT-CAS-REPORT.md`                       | SC3-001-B                                               | Owner performs or approves                                  |
| SC3-002-A      | Re-integrate current `main` into #131 → #143 → #208                                      | P1       | Not started; all three are 36 commits behind `main` (#218–#230)            | #131, #143, #208                                      | None                                                    | Asked 2026-12-15, **unanswered**                            |
| SC3-002-B      | Cumulative shared-translation budget across workstreams; decide a raise for #198 overlap | P1       | Measured partly (estimates); main's new messages not yet measured          | `client-messages.ts`, #198                            | SC3-002-A, SCN #198, RED                                | Required (budget raise)                                     |
| SC3-002-C      | Independent re-review of #131/#143 since the last review                                 | P1       | Not started                                                                | #131, #143                                            | SC3-002-A                                               | No (review), owner reads the result                         |
| SC3-002-D      | Full CI (all e2e shards) on the final heads                                              | P1       | Last full CI green on earlier heads (see detail)                           | runs 49145420502, 49145422733, 49145424903            | SC3-002-A                                               | No                                                          |
| SC3-002-E      | Owner assessment of HV-1, HV-2, HV-3                                                     | P1       | Proposals written; assessment open                                         | `SHARED-RACKS-REPORT.md` §7 items 12–14               | None                                                    | **Required**                                                |
| SC3-002-F      | Legal and notice preconditions for the pilot ([CONFIRM] points, published notice, DPAs)  | P1       | Open; legal dossier is a draft held outside the repo                       | `SHARED-RACKS-PILOT.md` §2 P3, P4                     | SC3-008, APP                                            | Required (owner with counsel)                               |
| SC3-002-G      | Merge #131, then #143 (separate GO each)                                                 | P1       | Draft; no merge authorisation                                              | #131, #143                                            | SC3-002-A…E; SC3-001-B before 0066 on hosted            | **Required per PR**                                         |
| SC3-002-H      | Apply 0066 on staging, then production, with the runbook's read-only checks              | P1       | Not started                                                                | `SHARED-RACKS-PILOT.md` §3 steps 2–3                  | SC3-001-B, SC3-002-G                                    | Required (per operation)                                    |
| SC3-002-I      | Closed pilot: open for ≤ 3 people, phone acceptance, two-week watch, end report          | P2       | Not started                                                                | `SHARED-RACKS-PILOT.md` §3 steps 4–6, §4, §6          | SC3-002-F, SC3-002-H                                    | Required (flag change, pilot ids)                           |
| SC3-002-J      | Bring stale statements in the pilot runbook and report up to date                        | P2       | Not started                                                                | `SHARED-RACKS-PILOT.md` §2, §2a; report §7            | SC3-002-A                                               | No                                                          |
| SC3-002-K      | Public Shared Racks release beyond the pilot                                             | P3       | Deferred by owner decision                                                 | `lib/shared-racks-gate.ts`                            | SC3-002-I, BAK-002 ledger operational                   | Required                                                    |
| SC3-002-L      | Review the open product gaps in report §7 (items 3–6, 10) for staleness and follow-up    | P3       | Documented gaps; not re-verified against the current branch                | `SHARED-RACKS-REPORT.md` §7                           | SC3-002-A                                               | No                                                          |
| SC3-003-A      | Restack #132 on the final chain, correct its description, CI incl. `e2e-depth`           | P2       | Stale: 115 commits behind `main`; conflicts with #208 in 4 files           | #132                                                  | SC3-002-A; BAK-002 (0067 before 0068)                   | No (restack), merge later required                          |
| SC3-003-B      | Apply 0068 (depth, additive) after 0067                                                  | P2       | Not started                                                                | `20261218000068_smart_cellar_depth_additive.sql`      | 0067 applied (or renumbering decision)                  | Required                                                    |
| SC3-003-C      | Depth activation: unmet preconditions, gated index drop, switch                          | P3       | Deferred; 7 preconditions unmet                                            | #132, `SPRINT-9-DEPTH-REPORT.md`                      | SC3-003-B                                               | Required (each gated step)                                  |
| SC3-004        | Tear down the hosted validation and verify the preview points to staging again           | P1       | **Open**: project and 6 branch variables still exist (read 2026-12-16)     | `HOSTED-VALIDATION-RESULTS.md` §6                     | None                                                    | Given 2026-12-15 (project only); the rest are owner actions |
| SC3-005        | Disposition of issue #102 (3D tap e2e)                                                   | P3       | Issue open; test active on `main`; green in full CI on this session's runs | #102                                                  | TST-001                                                 | No                                                          |
| SC3-006        | Local-only QA test (Quick Add on a 375×667 phone) and QA screenshots                     | P3       | **Local only**, never pushed                                               | branch `claude/sc3d-qa-bqvck4` `554803f9`             | None                                                    | Decide transfer or discard                                  |
| SC3-007        | Delete obsolete branches of this workstream                                              | P3       | Verified safe (no unique content); deletion is an owner UI action          | see detail                                            | SC3-004 for the validation branch                       | Owner action                                                |
| SC3-008        | Legal dossier: local-only draft, owner-held copy; transfer to the legal/APP owner        | P1       | **Local only** (deliberately not pushed); copy delivered to the owner      | local branch `claude/legal-dossier-bqvck4` `b981e420` | APP, BAK-002-F                                          | Owner (placement outside repo decided)                      |
| SC3-009        | Owner-facing guides that exist only outside the repository                               | P3       | Owner-held (sent in chat as files)                                         | see detail                                            | None                                                    | No                                                          |

## Task detail

### SC3-001-A / SC3-001-B — Apply 0065 (layout compare-and-swap)

- Status and evidence:
  - Built: yes. Pushed: yes. Reviewed: yes. Merged: yes (#130, 2026-12-10).
  - Deployed: UNVERIFIED in this session. `main` deploys to production by the normal Vercel flow; no deployment was
    inspected.
  - Migrated: **no on staging** (read 2026-12-16); production UNVERIFIED (owner: 0063 on 2026-12-13).
  - Activated: there is no flag. Both deploy orders are safe according to #130: the app works with and without the
    function.
- Already done: the code is on `main`; the SQL is unchanged since its review (written as 0051, renumbered).
- Exact remaining actions: once the Scanner workstream reports 0064 applied **and verified on staging and production**,
  apply 0065 by `docs/MIGRATIONS.md` §2. The dry run must show exactly 0065. Staging first, then production after a
  fresh backup. Never use `--include-all` or migration repair.
- Relevant files: `supabase/migrations/20261215000065_smart_cellar_layout_cas.sql`; `docs/MIGRATIONS.md`.
- Dependencies: SCN-001 (0064). Applying 0065 before 0064 makes `supabase db push` refuse 0064 later.
- Risks: low, the migration is additive. Ordering is the main risk.
- Acceptance: the migration history shows 0065 after 0064; `pnpm db:types:check` passes; the Rack Builder saves
  (SC3-001-C).
- Migration: `20261215000065_smart_cellar_layout_cas.sql`, the 2nd in the 0064–0069 queue.
- Feature gate and rollback: no gate. Rollback is a forward fix; the old app path works without the function.
- Owner approval: required per environment.
- Complexity: S. Priority P1: it is a link in the migration chain that 0066–0069 depend on.
- Last verified: 2026-12-16, git and a read-only staging query.

### SC3-001-C — Rack Builder check after 0065

- Remaining: on staging and then production, save a layout twice from two tabs and check that the second is refused
  as stale; one save on a phone.
- Acceptance: no lost update; no error in runtime logs.
- Complexity: S. Priority P2.

### SC3-002-A — Re-integrate current `main` into the Shared Racks and ledger chain

- Status: #131 shows `dirty` against `main`. The only textual conflict is `apps/web/src/server/system/registry.ts`
  (version/description), the same pattern resolved twice before (commits `91cf1a53`, `1124277a`).
  `main` gained #218–#221 and #230: the production-equivalent e2e server and **CI profile** (#221, with the owner's rule
  that every production flag change also updates the CI profile), Sommelier polish, and Ultra Sprint docs. There are
  no new migrations.
- Exact remaining actions:
  1. In #131, merge `main` (no rebase, no force push); resolve the register by taking `main`'s text plus this branch's
     components; bump `version`/`reviewedOn`; run `pnpm architecture:inventory`, `architecture:impact` and
     `vitest run src/server/system`.
  2. Merge #131 into #143, then #143 into #208, with the same register handling (each branch keeps its own version line).
  3. Check that the Shared Racks e2e specs still get `CELLR_SHARED_RACKS=1` under #221's production-equivalent profile.
     If the profile fixes flags to production values, the Shared Racks specs need the non-production server, as before.
  4. Run the CLAUDE.md gate (`pnpm format:check && pnpm lint && pnpm typecheck && pnpm test`, plus
     `pnpm db:types:check`) on each branch.
- Dependencies: #221 (TST-002), RED's `client-messages.ts` (SC3-002-B).
- Acceptance: all three branches are clean against `main`, local gates are green, and then SC3-002-D.
- Owner approval: asked 2026-12-15 together with SC3-002-B…D ("GO to re-merge main, measure budgets, re-review, full
  CI?"); not answered before the Ultra Sprint intake. This is not a functional change, but the scope freeze asks for an
  explicit GO.
- Complexity: M. Priority P1: it blocks every merge decision for the chain.

### SC3-002-B — Shared translation budget across workstreams

- Status:
  - Measured with `pickMessages(FRAME+SHARED)` in Dutch, the binding language:

    | Branch                                              | Measured      | Budget on that branch |
    | --------------------------------------------------- | ------------- | --------------------- |
    | #143                                                | about 65.1 KB | 65,200                |
    | #208                                                | 65,301 B      | 65,400                |
    | `main` + #198 (per the Scanner session, 2026-12-13) | 62,686 B      | 64,000                |

  - #198 adds about 728 B under `errors.limit`.
  - Estimated combined size: about 65.8 KB (#143 with #198) and about 66.0 KB (#208 with #198). Both exceed their
    budget.
  - `main`'s messages after #218 are not measured.

- Remaining: after SC3-002-A, measure each integrated tree with `apps/web/src/i18n/client-messages.test.ts`; propose
  the exact raise per merge order to the owner; record the reason in the `SHARED_BUDGET` comment. Do not weaken the
  test.
- Dependencies: SCN-001 (#198), RED (owner of P3 translations, `docs/sprints/redesign-2/P3-TRANSLATIONS.md`).
- Owner approval: required for any raise (2026-12-14 conditions).
- Complexity: S. Priority P1: CI turns red at integration otherwise.

### SC3-002-C — Independent re-review of #131/#143

- Status: the last full independent review of the foundation and screens predates about 52 commits. Those commits
  include the Redesign 1a–1d, 2a–2c and P3 integration (per-page translation lists, the split of `lazy-cellar.tsx`, a
  new `/shared-racks/privacy/loading.tsx`) and the budget change. The ledger branch had review runs 18–20 (verdict: GO
  for the merge decision, not for activation).
- Remaining: a fresh-context reviewer reads the diff of #131/#143 since the last reviewed commit (`517e89af`), with the
  focus on privacy boundaries, the gate (`lib/shared-racks-gate.ts`), P3 translation completeness and the register.
- Acceptance: no blocker; findings fixed or recorded in report §7.
- Complexity: M. Priority P1.

### SC3-002-D — Full CI on the final heads

- Evidence (full dispatch, `features=off`, 2026-12-13):

  | PR   | Commit     | Run         | Result                                         |
  | ---- | ---------- | ----------- | ---------------------------------------------- |
  | #131 | `1124277a` | 49145420502 | 24/24                                          |
  | #143 | `d2abc0c0` | 49145422733 | 24/24                                          |
  | #208 | `c41877bb` | 49145424903 | 25/25 (one shard rerun after a runner apt 403) |

  The owner independently confirmed earlier runs: 49093641968, 49093643769 and 49093645698. Later commits on
  #143/#208 change only documentation and a comment.

- Remaining: dispatch full CI on the heads after SC3-002-A with
  `gh api -X POST repos/Blockionaire/CELLR/actions/workflows/ci.yml/dispatches -f ref=<branch> -f 'inputs[features]=off'`
  (a newer dispatch cancels an older one on the same branch).
- Acceptance: all jobs green, no skipped jobs.
- Complexity: S. Priority P1.

### SC3-002-E — Owner assessment of HV-1, HV-2, HV-3

| Id   | Deviation                                                                                                                                                                   | Proposal                                                                              |
| ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| HV-1 | After a restore, a withdrawn photo contribution's row (`bottle_photo_submissions`) is back; its file is not. This is a known residual risk (`docs/BACKUP-RECOVERY.md` §7.6) | Low; accept. The operator checks the moderation queue after a recovery                |
| HV-2 | The export page budget's refusal (SQLSTATE 54000) is HTTP 500 for a direct data-API client. The app maps it to `rate_limited`                                               | Low; accept under the scope freeze. A later migration could raise PostgREST's `PT429` |
| HV-3 | 0064 and 0067/0068 were not part of the hosted validation                                                                                                                   | Accept, provided staging gets 0064 first and then 0065–0068                           |

- Remaining: the owner records an assessment per item. Update report §7 items 12–14 ("Owner assessment: open").
- Priority P1: the owner made it a condition before the definitive release.

### SC3-002-F — Legal and notice preconditions (pilot P3, P4)

- Status: open. The code implements the proposals marked [CONFIRM] in `SHARED-RACKS-PRIVACY-ASSESSMENT.md` §6, §7.
  - The notice text exists in Dutch and English; the in-app layers are built.
  - Not published.
  - No DPAs recorded.
  - Counsel not consulted.
- Remaining:
  1. The owner with counsel validates bases, periods, roles and the DPIA screening.
  2. Publish the notice where testers receive CELLR's privacy statement (`docs/BETA-OPERATIONS.md` §6), with the
     controller identity.
  3. Record the DPAs.
  4. A change of period is a forward-fix migration.
- Dependencies: SC3-008 (dossier), APP (store privacy disclosures), BAK-002-F (ledger legal points).
- Priority P1 for the pilot.

### SC3-002-G / SC3-002-H — Merge #131 and #143; apply 0066

- Runbook: `SHARED-RACKS-PILOT.md` §3 steps 1–3.
  1. Merge #131, then #143, each with its own GO; retarget bases as they merge. Production changes nothing: the gate is
     closed and the code reads "not set up".
  2. Apply 0066 on staging.
  3. Apply 0066 on production after a fresh backup.
- Read-only checks after each migration: the seven `private` tables; grants (no `anon`; `admin_*` to `service_role`
  only); `pnpm db:types:check`; the catalogue audit; the cron job `shared-racks-retention` at `29 * * * *`, active; and
  one `select private.shared_rack_retention();` with all counts 0.
- Measured on a local rehearsal: about 0.08 s on 300,000 bottles; additive; short locks on `bottles` and `auth.users`.
- Hosted proof on a throwaway project: `HOSTED-VALIDATION-RESULTS.md`.
- Migration `20261216000066_shared_racks.sql`, after 0065. 0066 and 0067 each create the ledger capture triggers when
  the other exists (`608e481f`, `99_shared_racks_ledger_trigger.test.sql`).
- Rollback: unsetting `CELLR_SHARED_RACKS` closes everything (kill switch). The schema is additive, so a forward fix
  only.
- Complexity: M. Priority P1: a merge and migration-queue link before 0067–0069.

### SC3-002-I — Closed pilot

- Remaining (`SHARED-RACKS-PILOT.md` §3 steps 4–6, §4, §6):
  1. In Vercel Production only, set `CELLR_SHARED_RACKS=1` and `CELLR_SHARED_RACKS_PILOT_USER_IDS` (at most three
     accounts; the ids are never in the repo). Redeploy.
  2. Verify: a non-pilot account gets 404.
  3. Acceptance on the pilot members' phones.
  4. A two-week watch.
  5. An end report.
- The owner's conditions (2026-12-10), with their state:

  | Condition                             | State                         |
  | ------------------------------------- | ----------------------------- |
  | Hosted restore validation             | met                           |
  | CI and review green                   | SC3-002-C, SC3-002-D          |
  | Legal conditions                      | SC3-002-F                     |
  | Published notice                      | SC3-002-F                     |
  | Fresh backup                          | at the time of the migration  |
  | The restored environment stays closed | operator rule at any recovery |

- Risk acceptance: temporary, at most 3 users, without the ledger; it is **not** an activation GO.
- Priority P2: it is a product milestone, not a store-launch blocker; the owner may re-prioritise.

### SC3-002-J — Stale documentation

- `SHARED-RACKS-PILOT.md`:
  - §2 P1 says #130 waits for Phase D: #203 closed Phase D and #130 is merged.
  - §2a says the ledger has "no pull request yet": #208 exists.
  - The preconditions do not list "hosted validation passed" nor the 2026-12-10 risk-acceptance conditions.
- `SHARED-RACKS-REPORT.md` §7 item 9 ("no retention job") predates the hourly retention of §14/§16.
- Fix within SC3-002-A, documentation only.
- Priority P2.

### SC3-002-K — Public release beyond the pilot (deferred)

- Needs all of:
  - the [CONFIRM] points closed;
  - a DPIA re-screening;
  - a reviewed change of `lib/shared-racks-gate.ts` (today production opens only through the pilot list);
  - per the owner, an operational and validated Privacy Recovery Ledger (BAK-002).
- Priority P3 (post-pilot).

### SC3-002-L — Product gaps in report §7

- Open items:
  - item 3: a deadlock between account deletion and a write is possible; Postgres resolves it; not reproduced;
  - item 4: the account screen does not warn that the last owner's deletion archives the rack;
  - item 5: an owner who left the household stays named on the placement;
  - item 6: export N3 has no `sharedRack` column; a format decision;
  - item 10: "not set up" is not exercised end to end.
- Remaining: re-check each against the integrated branch and propose keep or close. Owner decisions for 4 and 6.
- Priority P3.

### SC3-003-A / -B / -C — Depth storage (#132)

- Status: draft, reviewed (no blocker with depth off).
  - The branch is based on the old UI head: 115 commits behind `main`, 4 files conflicting with #208.
  - **The PR description is stale:** it says 0067; the file is `20261218000068_smart_cellar_depth_additive.sql`.
  - The gate is `CELLR_SMART_CELLAR_DEPTH` (development and previews only).
- Remaining:
  - A. Restack it on the final #208 head (or on #143, if the ledger is deferred: see the dependency below). Update the
    description and run full CI, including the `e2e-depth` job.
  - B. Apply 0068 after 0067.
  - C. Activation needs the seven unmet preconditions listed in #132:
    - Quick Add beyond index 1;
    - legacy capacity counts;
    - `occupiedSlots`;
    - export v1;
    - the `friend_racks` index;
    - the existing 3D view for deep templated places;
    - the shared-rack front/back rule in the transaction.

    Then a backup, the gated index drop and the switch. **The first cell that holds two bottles is the point of no
    return.**

- **Dependency risk:** 0068 is numbered after the ledger's 0067. If #208 is deferred while depth or Sommelier Premium
  (0069, #225) need to ship, migration numbering needs a coordinated decision; `db push` refuses an older version
  after a newer one.
- Priority: A and B P2; C P3.

### SC3-004 — Hosted validation teardown

- Status (read-only, 2026-12-16): the throwaway Supabase project still exists; its cost is about $0.32/day, about
  $1.60 by 2026-12-15. All six branch-scoped Preview variables of `claude/sc3d-shared-racks-ui-bqvck4` still exist.
- Owner actions:
  1. Delete the throwaway Supabase project. The Supabase MCP has no delete operation; use the Dashboard: Project
     Settings → General → Delete project.
  2. Delete the GitHub Environment `validation-tmp`.
  3. Remove the six branch-scoped Vercel variables (keep every general Preview, staging and Production variable, and the
     variables of other branches):
     - `SUPABASE_SERVICE_ROLE_KEY`
     - `NEXT_PUBLIC_SUPABASE_URL`
     - `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
     - `CELLR_SHARED_RACKS`
     - `CELLR_SMART_CELLAR`
     - `CELLR_SMART_CELLAR_WRITE_DATABASE`
  4. The preview share link was set to expire 2026-12-16 07:34 (local time of creation). The API could not revoke it
     (404); the owner can check under Deployment Protection → Shareable Links.
- Agent action afterwards:
  1. `filter_project_envs` for that branch returns none.
  2. Redeploy the UI-branch preview: it then uses the general Preview variables, which point to staging.
  3. Check that the deployment is READY with no runtime errors.
  4. Update `HOSTED-VALIDATION-RESULTS.md` §6.
- Done already: the local password, hash, cookies and test data were removed (2026-12-15).
- Priority P1: credentials and ongoing cost.

### SC3-005 — Issue #102

- The test `cellar3d.spec.ts:171` still exists on `main`, unskipped, and passed in this session's full CI runs
  (shard runs green). The local headless reproduction from the issue was not re-run: UNVERIFIED.
- Remaining: TST-001 reproduces it on the current `main`; close it or fix it.
- Priority P3.

### SC3-006 — Local-only QA work

- Local worktree only, branch `claude/sc3d-qa-bqvck4` at `554803f9`, never pushed:
  - one commit adds `apps/web/e2e/smart-cellar-3d-qa-small-phone.spec.ts` (Quick Add at the top of a place on a
    375×667 phone), based on an old `main`;
  - an untracked `qa/` folder of about 570 KB of QA screenshots (cas, depth, polish, prl, shared-racks, final).
- No equivalent spec exists on `main`.
- Safe transfer: create a patch (`git format-patch -1 554803f9`) and replay it on a new test branch from `main` after an
  approved scope. Or discard it: Quick Add is covered by the merged specs of #134.
- The screenshots are local evidence only; never commit them without checking for private data.
- **The session container is ephemeral: this local work is lost when the container is reclaimed.**
- Priority P3.

### SC3-007 — Obsolete branches

| Branch                                                    | Content check                                                    | Recommendation                                                                                        |
| --------------------------------------------------------- | ---------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `claude/cellr-smart-cellar-3d-sprint-bqvck4` (`034bbb8f`) | contained in `claude/sc3d-depth-bqvck4`, 0 unique commits, no PR | delete (owner UI)                                                                                     |
| `claude/sc3d-quick-add-bqvck4`                            | 0 commits not in `main`                                          | delete                                                                                                |
| `claude/sc3d-3d-polish-release-bqvck4`                    | 0 commits not in `main`                                          | delete                                                                                                |
| `claude/sc3d-layout-cas-bqvck4`                           | 0 commits not in `main`                                          | delete                                                                                                |
| `claude/sc3d-release-1-close-bqvck4`                      | squash-merged as #202 (`84d207b8`)                               | delete                                                                                                |
| `claude/hosted-validation-bqvck4`                         | holds the validation scripts and the `HV_WORK` fix (`706f12df`)  | keep until SC3-004 is done; never merge; a push starts the workflow, which needs the owner's approval |

- The proxy blocks branch deletion for agents; it is an owner action. Priority P3.

### SC3-008 — Legal dossier (local-only)

- Local branch `claude/legal-dossier-bqvck4`, never pushed, on the owner's decision to keep legal material out of the
  public repository:
  - `3158b5ed`: eight files under `docs/legal/` — the Art. 30 record, DPIA screening, processor/DPA register, bases and
    retention, a nl/en privacy-notice draft, rights procedures, and open questions;
  - `b981e420`: AWS region eu-north-1.
- The owner received a ZIP and an overview (2026-12-13):
  - the overview counts 36 lawyer questions (A 11, B 8, C 9, general 8), split into Shared Racks pilot, ledger
    activation and App Store readiness;
  - **contradiction:** the commit message says 41 open questions; the overview grouped and deduplicated them. Prefer
    the owner-held overview and re-count at transfer.
- Gaps named:
  - no published notice;
  - no DPAs;
  - no breach procedure;
  - no terms or age limit;
  - no App Store submission document;
  - the OpenAI US transfer;
  - the pilot maximum of 3 is configuration only (the code allows 50).
- Transfer: the owner keeps the ZIP in the central legal location outside GitHub. The coordinator assigns follow-up to
  APP/legal. **Do not push this branch.** Delete the local branch after the owner confirms custody.
- Priority P1: it is a precondition of the pilot, the ledger activation and the store launch.

### SC3-009 — Owner-held guides

- Sent to the owner as files during the session; not in the repository:
  - the Dutch step-by-step guide for the hosted-validation secrets (now historical);
  - GO/NO-GO v1–v3 (v3 2026-12-15 is the latest consolidated status);
  - the Dutch AWS setup guide for the ledger (see BAK-002-J in the supplemental file).
- Nothing in them is needed beyond this handover except the AWS guide.
- Priority P3.

## Reconciliation

- **Conflicting status claims and preferred source:**
  - The seed says SC3-001's "migration/activation UNVERIFIED". It is not applied on staging (verified 2026-12-16).
    Production is unverified here; the owner said 0063 on 2026-12-13.
  - #132's description (0067) versus its file (0068): the file is authoritative.
  - `SHARED-RACKS-PILOT.md` §2/§2a: stale (SC3-002-J).
  - Report §7 item 9: stale.
  - The legal question count, 36 versus 41 (SC3-008).
  - GO/NO-GO v3 (owner-held) matches this handover at 2026-12-15, except that `main` moved further (#230) and the
    teardown is still open.
- **Duplicate or obsolete PR candidates (do not close):**
  - none open in this workstream;
  - #135 is already closed (replaced by #200);
  - #132 needs a restack and a description update, but is not obsolete.
- **Local-only work and safe transfer plan:**
  - SC3-006 (QA spec and screenshots) and SC3-008 (legal dossier).
  - Local coordination notes in the session container: their content is captured in this handover. They contain
    project identifiers and are never to be committed.
  - All feature branches are pushed and have no uncommitted changes (checked 2026-12-16).
- **Missing GitHub items (proposed, not created):**
  - an issue for the teardown (SC3-004);
  - an issue for the HV-1…HV-3 assessment;
  - an issue for the #102 re-run;
  - a decision-log entry for the 2026-12-10/13/14/15 owner decisions in `docs/ultra-sprint/OWNER-DECISIONS.md` (the
    coordinator's file).
- **Cross-workstream dependencies and proposed ownership:**

  | Dependency                                             | Detail                                                                                                   | Owner                 |
  | ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------- | --------------------- |
  | SCN-001 (0064) gates SC3-001 and every later migration | The Scanner session reports when 0064 is verified on staging and on production                           | migration coordinator |
  | SOP-001 (0069, #225)                                   | Numbered after 0064–0068: Sommelier Premium cannot apply 0069 before 0064–0068, or renumbering is needed | migration coordinator |
  | RED (P3 translations)                                  | Owns `client-messages.ts`                                                                                | RED; SC3-002-B        |
  | TST-002 (#221 CI profile)                              | Affects the Shared Racks e2e flags                                                                       | TST; SC3-002-A        |
  | APP/legal                                              | SC3-002-F, SC3-008                                                                                       | APP/legal             |
  | BAK                                                    | Ledger (supplemental file), BAK-001 hosted restore evidence                                              | BAK                   |

- **Explicitly deferred or rejected tasks and why:**
  - SC3-002-K: public release, by owner decision.
  - SC3-003-C: depth activation, for its irreversibility.
  - Hourly ledger relay: needs a paid Vercel plan; no upgrade without approval.
  - Bypass tokens or firewall changes for preview tests: rejected; a share link is used.
- **Manual owner-only tests and actions, with evidence references:**
  - the SC3-004 teardown;
  - migrations SC3-001-A/B and SC3-002-H (owner runs §2 with the CLI);
  - phone acceptance (SC3-001-C, SC3-002-I);
  - the legal steps.
  - The owner holds the evidence; only abstract states go into this repository.

## Submission summary

- **Counts by priority (24 atomic tasks):**

  | Priority   | Count | Tasks                                                                                      |
  | ---------- | ----- | ------------------------------------------------------------------------------------------ |
  | P0         | 0     | —                                                                                          |
  | P1         | 12    | SC3-001-A, 001-B, 002-A, 002-B, 002-C, 002-D, 002-E, 002-F, 002-G, 002-H, SC3-004, SC3-008 |
  | P2         | 5     | SC3-001-C, 002-I, 002-J, 003-A, 003-B                                                      |
  | P3         | 7     | SC3-002-K, 002-L, 003-C, SC3-005, SC3-006, SC3-007, SC3-009                                |
  | UNASSESSED | 0     | —                                                                                          |

- **Seed mapping:** SC3-001 → SC3-001-A/B/C; SC3-002 → SC3-002-A…L; SC3-003 → SC3-003-A/B/C.
- **New tasks not previously tracked on GitHub:**
  - SC3-002-A/B/C (integration, budget, re-review);
  - SC3-002-E (HV assessment);
  - SC3-004 (teardown open);
  - SC3-006 (local QA spec);
  - SC3-007 (branch cleanup);
  - SC3-008 (local legal dossier);
  - the migration-numbering dependency of 0068/0069 on 0067.
- **Known omissions:**
  - the production migration history and the production deployment were not read;
  - the hosted Vercel deployment of `main` was not inspected;
  - #102 was not re-run locally;
  - this session's GitHub view is REST only.
- **Access limitations:** no branch deletion (proxy); no Supabase project deletion through MCP; production read-only
  SQL refused in this session.
- The session considers this handover complete for SC3. Coordinator validation is pending; nothing here is marked
  VALIDATED.
