# Backup & recovery — supplemental handover (session sharp-edison)

- Workstream ID / session ID: BAK / `sharp-edison` (development branch `claude/sharp-edison-371s0i`). Supplemental file
  per [README.md](../README.md) rule 2: other sessions created #161, #184 and #208 in this workstream, so the designated
  [backup-recovery.md](backup-recovery.md) is left for the coordinator to reconcile.
- Status: SUBMITTED
- Verified on (UTC/date): 2026-12-16
- Main SHA / branch SHAs inspected: `main` `96fdd2775de96e7eb3ce82c7e986ead67e4d3132`; #208 head `ea042433`; this
  session's merged branches `feature/production-backup-recovery` `c517853e`, `fix/audit-gate-withdrawn-advisory`
  `714a6a9e`, `docs/release-records-0046` `c7217c88` (all three ancestors of `main`).
- Evidence and access limits (including local-only state):
  - Read: GitHub REST (`gh api`) for issues, PRs, branches and check runs; the repository at `main`; local runs of
    `pnpm --filter @cellr/storage-backup test` (75/75 passed on `main`, 2026-12-16).
  - Not read, by rule: hosted Supabase, Vercel, AWS and the owner's records. Every production or owner-held state below
    is **UNVERIFIED** after the last date given for it. No production query was made for this handover.
  - Local-only work: **none**. All local branches are ancestors of `main`, the stash is empty, and the working tree was
    clean before this branch. The session scratchpad holds disposable logs and edit scripts, plus one OCR reproduction
    script (see Reconciliation). It also holds one further file [redacted: hosted-observation].
    That file is owner-held and is never committed.

## Scope and history

**Intended outcome of the workstream:** both halves of CELLR's data have a backup that is proven to restore, with a
measured recovery time:

- the Postgres database (incl. `auth`, `storage` metadata, `cron`, migration history);
- the Storage files (photos, avatars, bottle art). Supabase's database backups do not contain these files.

Without that evidence the "Recoverability" gate in [RELEASE-READINESS.md](../RELEASE-READINESS.md) and R-BAK-1 stay
open.

**What this session did, in order (all merged to `main`):**

1. **Backup & recovery sprint, PR #80** (merged 2026-11-18).
   - `scripts/storage-backup`, pnpm workspace `@cellr/storage-backup`, with the commands `inventory`, `backup`,
     `verify`, `restore`, `archive` and `age`-encrypted archives.
   - Exit codes: 0 verified, 1 failed, 2 usage, 3 key, 4 safety.
   - Safety rules:
     - a hard-coded list of protected project refs that `restore` refuses as target;
     - the URL ref must match `--project-ref`;
     - restore never overwrites an existing object;
     - unique report folders.
   - `scripts/db-backup/`: `pre-restore.sql`, `export-platform-objects.sql`, `rehearse-restore.sh` and
     `restore-accepted.txt`.
   - Documentation: [docs/BACKUP-RECOVERY.md](../../BACKUP-RECOVERY.md) and
     [TEST-REPORT.md](../../sprints/backup-recovery/TEST-REPORT.md).
   - The CI job "Backup & recovery · real Supabase round trip" runs on two local stacks with synthetic data only.
   - While fixing #80's CI, the report-folder name collision was found and fixed (`createUniqueDir`, report folder
     created early).
2. **Audit gate, PR #82** (merged 2026-11-18 with the owner's explicit GO). Advisory GHSA-fc5q-39xc-vjpf (picomatch) was
   withdrawn upstream. The gate's self-test now uses deterministic fixtures, and `audit-exceptions.json` is empty.
3. **OCR flake investigation**, a comment on #78. 15 of 71 label widths misread the vintage, so this is not a regression.
   Handed to TST-001.
4. **Release administration after 0037–0046, PR #83** (merged 2026-11-18). MIGRATIONS.md was set to 46/46, and the
   0037–0042 and 0043–0046 runbooks were closed.

**Decisions taken by others since, which this handover builds on:**

- **2026-11-30, R-BAK-1** ([ACTIVATION.md](../../sprints/ratings/ACTIVATION.md), "R-BAK-1: the owner's decision of
  2026-11-30"; register entry R-BAK-1 in `apps/web/src/server/system/registry.ts`).
  - The owner accepted R-BAK-1 for milestone 1 and deliberately skipped B1.2–B1.5:
    - the Storage backup;
    - the full logical export;
    - the separate restore;
    - the equivalence check.
  - These steps are recorded as **not done and not passed**.
  - Follow-up after milestone 1: the full B1.2–B1.5 plus a hosted restore rehearsal with timing (issue #161).
- **2026-12-03, #184**: "production Storage backup exists and restores" is a public-launch blocker.
- **"Docs carry no production identifiers or observations"** (commit `57bcd888`) is now the rule in CLAUDE.md. Several
  observations from this session's PRs #80 and #83 survived that sweep (BAK-120).

**Rejected alternatives (from the sprint, still valid):**

- Storage backups through SQL or `storage.objects`: forbidden. File contents only come through the Storage API.
- Restore tests against production: never.
- Scheduled or CI backups of production data: rejected for now. They need a machine holding the key and a
  destination, which are security decisions (BACKUP-RECOVERY.md §10).
- Uploading real data to GitHub, CI artifacts, Vercel or a cloud agent: never.

## Current inventory

Seed mapping: **BAK-001** splits into BAK-101 to BAK-109. **BAK-002** stays with the session that owns #208; this
file adds only BAK-110. New IDs use the range BAK-101 and up so they do not collide with other BAK supplements; the
coordinator may renumber.

Class: **RB** = hard release blocker, **W** = wanted, **O** = optional improvement. Deferred work is listed in
Reconciliation.

| Stable task ID | Title                                                                                               | Priority | Status                                                                      | GitHub / code reference                                                                                                 | Dependencies                     | Owner approval                       |
| -------------- | --------------------------------------------------------------------------------------------------- | -------- | --------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | -------------------------------- | ------------------------------------ |
| BAK-101        | First verified production Storage backup (B1.2), encrypted, key revoked                             | P0 (RB)  | Tool merged; production run not done as of 2026-11-30; since UNVERIFIED     | #161, #184, `scripts/storage-backup`, BACKUP-RECOVERY.md §4/§9                                                          | None (tool on `main`)            | Required: GO, key, destination       |
| BAK-102        | Full logical export of production (B1.3): six files, checksums, encrypted                           | P1 (RB)  | Not done as of 2026-11-30; since UNVERIFIED                                 | #161, BACKUP-RECOVERY.md §6.4, `scripts/db-backup`                                                                      | None                             | Required: GO, DB password handling   |
| BAK-103        | Separate restore of that export and equivalence proof (B1.4–B1.5)                                   | P1 (RB)  | Not done; procedure proven on synthetic data in CI (green on `main`)        | #161, §6.6, `rehearse-restore.sh`, `scripts/migration-audit`                                                            | BAK-102                          | Required: GO, private machine        |
| BAK-104        | Hosted restore rehearsal (DB + Storage) into a temporary project, RTO timed                         | P1 (RB)  | Not done; never validated on a hosted project                               | #161, #184, TEST-REPORT "Not validated", OD-004                                                                         | BAK-101, BAK-102                 | Required: GO + hourly project cost   |
| BAK-105        | Record the evidence and close R-BAK-1 in the register and records                                   | P1 (RB)  | Open (register says open)                                                   | `registry.ts` R-BAK-1, #161, ACTIVATION.md                                                                              | BAK-101–BAK-104                  | Required: owner accepts evidence     |
| BAK-106        | Correct the stale recovery status in BACKUP-RECOVERY.md now                                         | P2 (W)   | Review: docs PR #240 open, not merged (contradicts ACTIVATION.md on `main`) | #240; BACKUP-RECOVERY.md, MIGRATIONS.md, BETA-OPERATIONS.md                                                             | None                             | Docs PR merge only                   |
| BAK-107        | Windows validation of the Storage tool on the operator's machine                                    | P2 (W)   | Never run on Windows                                                        | TEST-REPORT "Not validated", BACKUP-RECOVERY.md §4.2                                                                    | Before BAK-101 if run on Windows | Owner runs it                        |
| BAK-108        | RTO/RPO review: backup cadence and the PITR decision                                                | P1 (RB)  | Undecided; [redacted: hosted-observation]                                   | RELEASE-READINESS "Recoverability", §6.2, §10                                                                           | BAK-104 (measured RTO)           | Required: decision; PITR costs money |
| BAK-109        | Backup automation and hardening: schedule, off-site copy, least-privilege                           | P3 (O)   | Not started (deliberately out of the sprint)                                | BACKUP-RECOVERY.md §10                                                                                                  | BAK-108                          | Required: security decisions         |
| BAK-110        | Keep the Storage tool's safety invariants in #208's changes                                         | P1 (RB)  | UNVERIFIED: this session has not reviewed #208                              | #208 (draft, stacked on #143), `scripts/storage-backup`                                                                 | #131 → #143 → #208; BAK-002      | Merge GO for #208 is separate        |
| BAK-111        | Account data export omits Sommelier conversations and ratings                                       | P2 (W)   | Confirmed on `main` (export service has no Sommelier data)                  | `apps/web/src/server/export/service.ts`, sommelier-v1 README                                                            | Proposed owner: SOP (#225–#229)  | Product/privacy decision             |
| BAK-112        | Recovery copy of Vercel environment variables (owner check)                                         | P2 (W)   | UNVERIFIED (owner-held)                                                     | BACKUP-RECOVERY.md §1                                                                                                   | None                             | Owner action                         |
| BAK-120        | Remove production observations from public docs (this session's PRs)                                | P2 (W)   | Review: docs PR #240 open, not merged                                       | #240; [redacted: security-exposure] locations: see PR #240 and the BAK-120 working list (owner-held)                    | None                             | Docs PR merge only                   |
| BAK-121        | Production project ref in public files [redacted: security-exposure]: policy and a hash-based guard | P3 (O)   | Present on `main`; register risk R-SC-1 (owner to confirm)                  | R-SC-1 in `registry.ts`; [redacted: security-exposure] locations: see PR #240 and the BAK-120 working list (owner-held) | INF decision                     | Required: policy decision            |
| BAK-122        | picomatch 4.0.7: CVE stands without an advisory; upgrade when patched                               | P3 (O)   | No patched release known on 2026-11-18; lockfile still 4.0.7                | CI_EXCEPTIONS_0042.md E1/F1, `pnpm-lock.yaml`                                                                           | Upstream release                 | None for an upgrade PR               |
| BAK-123        | Delete this session's three merged remote branches                                                  | P3 (O)   | Offered 2026-11-18, never answered                                          | Branch names in BAK-123 detail                                                                                          | None                             | Required (GitHub write)              |
| BAK-124        | Close the owner smoke-test rows of the 0037–0046 records (or supersede)                             | P3 (O)   | Open on `main` ("to be confirmed by the owner")                             | MIGRATIONS.md status table, sommelier-v1 RELEASE.md step 7                                                              | None                             | Owner confirms or supersedes         |

## Task detail

### BAK-101 — First verified production Storage backup (B1.2)

- **Status and evidence:**
  - Design, implementation, tests, CI and merge: done (#80, 2026-11-18). On 2026-12-16 `pnpm --filter
@cellr/storage-backup test` passed 75/75 on `main`, and the CI job "Backup & recovery · real Supabase round trip" is
    green on `main` `96fdd277`.
  - Deployment, migration and activation: not applicable (it is an operator tool, not deployed).
  - Acceptance (a production run): **not done** per the R-BAK-1 decision of 2026-11-30 and #161. State after
    2026-11-30 is **UNVERIFIED**.
  - BACKUP-RECOVERY.md still says the first run was "planned for 21 November 2026" (BAK-106).
- **Already done:**
  - The tool, with 75 tests and the real-stack round trip.
  - The Windows (§4.2) and macOS/Linux (§4.3) run guides.
  - The independent database count (§4.4) and the GO/NO-GO checklist (§9).
- **Exact remaining actions** (the owner on their own machine, never a cloud agent or CI: real photos are private user
  data):
  1. Work through the §9 checklist: a dedicated secret key (§3), an approved destination outside any synced or public
     folder, and `age` installed.
  2. Run `inventory`. It is read-only and also proves the hosted `sb_secret_` headers, which TEST-REPORT lists as
     not validated.
  3. Run `backup`, then `verify` (exit code 0, "VERIFIED"), then the §4.4 count. Then `archive` to an `age`-encrypted
     file, and decrypt-test a copy.
  4. Revoke the key if it was created for the run.
  5. Record in #161 only abstract facts: the date, VERIFIED yes/no, and where the evidence is kept (owner-held). No
     counts, paths or refs.
- **Relevant commits, branches, files, issue/PR and docs:**
  - #80 (merge chain ends at `c517853e`).
  - `scripts/storage-backup/src/*`.
  - BACKUP-RECOVERY.md §2–§4 and §9.
  - TEST-REPORT.md.
  - #161 (B1.2) and #184 (first item).
- **Dependencies and affected shared files:** none to start. #208 changes `scripts/storage-backup` (BAK-110), so run
  the version on `main` and do not wait for #208.
- **Risks, privacy/security and cost impact:**
  - **Today the Storage files have no backup at all.** The database backup (schedule: [redacted: hosted-observation]) holds only their metadata, so a lost
    or overwritten object cannot be recovered. This is why P0 is proposed although the owner accepted R-BAK-1 for
    milestone 1.
  - The ACTIVATION.md recovery table names "Storage from B1.2" as a recovery route. That route does not exist until
    this task is done.
  - The secret key bypasses RLS, so keep it out of shell history (the tool prompts for it hidden) and revoke it after
    the run.
  - The archive contains private photos.
  - Cost: none.
- **Acceptance criteria and validation:**
  - `verify` exits 0 with VERIFIED.
  - The §4.4 database count equals the manifest.
  - The decrypted archive copy also verifies.
  - The key is revoked or recorded as kept, with a reason.
  - An abstract record is in #161.
- **Migration:** none. **Feature gate and rollback:** none. The tool only reads the source.
- **Owner approval or decision required:**
  - GO for the run (§9).
  - The key and the destination.
  - Whether to run from Windows. If yes, do BAK-107 first or treat this first run as that validation.
- **Complexity:** S. About an hour of operator time.
- **Priority and rationale:** P0 proposed. This is an ongoing, irreversible data-loss exposure in a live product, it
  blocks public launch (#184), and it costs nothing. The coordinator may lower it to P1 if the owner confirms that a
  verified backup exists.
- **Last verified:** 2026-12-16 (repository, CI and GitHub). Production state from the 2026-11-30 decision.

### BAK-102 — Full logical export of production (B1.3)

- **Status and evidence:**
  - The procedure (§6.4) and `export-platform-objects.sql` are on `main`.
  - Not done for milestone 1 (2026-11-30 decision). Since then UNVERIFIED.
- **Already done:**
  - The six-file export is defined: roles, schema, data, platform objects, history schema and history data.
  - `export-platform-objects.sql` exports every named `cron.job` generically. On `main`, four migrations schedule
    jobs: 0024, 0046, 0047 and 0060.
  - There is no `vault` or `pg_net` use to carry along (checked in `supabase/migrations` on 2026-12-16).
- **Exact remaining actions** (the owner, on a private machine):
  1. Run the export as in §6.4, then `SHA256SUMS` and `age` encryption, and store it next to BAK-101's archive.
  2. Compare the number of exported cron jobs with `cron.job` (read-only).
  3. Decide whether to rotate the database password afterwards. It passed through the operator's machine (§6.4).
- **Files:**
  - BACKUP-RECOVERY.md §6.4–§6.5.
  - `scripts/db-backup/export-platform-objects.sql`.
- **Dependencies:** none.
- **Risks:**
  - The database password is handled on the operator machine.
  - The export contains all personal data, so it must stay encrypted at rest and never go to GitHub, CI or third
    parties.
  - Cost: none.
- **Acceptance:**
  - Six files present.
  - `sha256sum -c SHA256SUMS` passes.
  - An encrypted copy decrypts.
  - The platform-object cron jobs equal the production `cron.job` names.
  - An abstract record is in #161.
- **Migration, gate, rollback:** none (read-only).
- **Owner approval:** GO; password handling and rotation.
- **Complexity:** S.
- **Priority:** P1 (RB). Prerequisite for BAK-103 and BAK-104 and for the "restore the export into a new project"
  route, which ACTIVATION.md says is not available until this exists.
- **Last verified:** 2026-12-16 (repository).

### BAK-103 — Separate restore and equivalence proof (B1.4–B1.5)

- **Status and evidence:**
  - The procedure (§6.6) is proven on synthetic data. `rehearse-restore.sh` checks:
    - a schema fingerprint equal to the source, apart from `restore-accepted.txt`;
    - row counts in `auth`, `public`, `private`, `storage` and `cron`;
    - Storage files restored and verified.
  - The rehearsal runs in CI and is green on `main` `96fdd277`.
  - On production data: not done.
- **Exact remaining actions:**
  1. Restore BAK-102's export into an **empty local stack** on a private machine (§6.6, `pre-restore.sql` first).
  2. Run `scripts/migration-audit/compare.sh` against it with `restore-accepted.txt` until it reports equivalent.
  3. Check:
     - row counts per table against the source;
     - that `migration list` equals the repository;
     - that the cron jobs are present;
     - that no rows are orphaned.
  4. Record an abstract result in #161.
  5. Delete the local copy (B1.7).
  - Note: `rehearse-restore.sh` dumps its own local source. Whether it can take an external export as input is
    **UNVERIFIED**. Follow §6.6 by hand, or add an input option in a separate reviewed PR.
- **Files:**
  - `scripts/db-backup/*`.
  - `scripts/migration-audit/{compare.sh,fingerprint.sql}`.
  - BACKUP-RECOVERY.md §6.6.
- **Dependencies:** BAK-102.
- **Risks:** production personal data on a local machine. Disk encryption and deletion afterwards are required. Cost:
  none.
- **Acceptance:**
  - `compare.sh` reports equivalent with only the accepted deviations.
  - Row counts are equal.
  - Migration history is equal.
  - Cron jobs are present.
  - Zero orphan rows.
  - The local copy is deleted.
- **Owner approval:** GO; which machine.
- **Complexity:** M.
- **Priority:** P1 (RB).
- **Last verified:** 2026-12-16 (repository, CI).

### BAK-104 — Hosted restore rehearsal with measured RTO

- **Status and evidence:** never done. TEST-REPORT "Not validated" lists "Restore into a hosted Supabase project".
  Hosted Storage runs on S3, while the round trip used the local file backend.
- **Exact remaining actions:**
  1. With the owner's GO and cost approval (OD-004), create a **temporary** Supabase project.
  2. Restore BAK-102's export into it (§6.6, §7).
  3. Restore BAK-101's files with `storage-backup restore`. The tool refuses the protected production ref, so the
     target can only be the temporary project.
  4. Run `compare.sh` against the temporary project, then `verify` against it.
  5. Time the whole run from start to an app-ready database: this is the RTO.
  6. Delete the project and confirm that billing has stopped.
  7. Record the abstract result (the RTO and a pass/fail list) in #161.
- **Files:** BACKUP-RECOVERY.md §5 and §7; `scripts/storage-backup`; `scripts/migration-audit`.
- **Dependencies:** BAK-101 and BAK-102. Doing BAK-103 first lowers the risk.
- **Risks and cost:**
  - The temporary project is billed by the hour. A paid project needs the owner's approval (sprint rule).
  - Production data is held in a second hosted project until it is deleted.
- **Acceptance:**
  - Both restores complete.
  - `compare.sh` reports equivalent.
  - Storage `verify` exits 0.
  - The RTO is measured and recorded.
  - The project is deleted and billing confirmed stopped.
  - No production data is left anywhere else.
- **Owner approval:** GO and cost (OD-004).
- **Complexity:** M.
- **Priority:** P1 (RB, #161; DEPENDENCY-MAP "BAK-001 recovery evidence → public release and risky schema changes").
- **Last verified:** 2026-12-16 (repository).

### BAK-105 — Record the evidence and close R-BAK-1

- **Status:** R-BAK-1 is open (high) in `registry.ts`, and its text describes the 2026-11-30 deviation.
- **Exact remaining actions:**
  1. Once BAK-101 to BAK-104 pass, update the R-BAK-1 entry: close it or downgrade it, with the evidence dates.
  2. Add a dated follow-up note to ACTIVATION.md's R-BAK-1 section. Do not rewrite the decision itself.
  3. Close #161.
  4. Update the BACKUP-RECOVERY.md status block.
  5. Mark the #184 Storage item done.
  6. Run `pnpm architecture:impact` and the full pre-finish checks.
- **Files:** `apps/web/src/server/system/registry.ts` (a shared file: coordinate with CST-002 and SC3, who also edit
  the register), ACTIVATION.md, BACKUP-RECOVERY.md.
- **Dependencies:** BAK-101–BAK-104.
- **Acceptance:**
  - The register shows R-BAK-1 closed with the evidence dates.
  - The System Health architecture view reflects it.
  - `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test` passes.
- **Owner approval:** the owner accepts the evidence.
- **Complexity:** S.
- **Priority:** P1 (closes the Recoverability gate).
- **Last verified:** 2026-12-16.

### BAK-106 — Correct the stale recovery status in BACKUP-RECOVERY.md

- **Status:** the status block on `main` dates from 2026-11-16 and 2026-11-18. It:
  - says the first Storage backup is planned for 21 November;
  - states a hosted migration count [redacted: hosted-observation];
  - names one added cron job;
  - does not mention the 2026-11-30 R-BAK-1 deviation.

  §6.4 (migration history line) and §6.5 (history row) repeat the old migration state. This contradicts ACTIVATION.md
  and MIGRATIONS.md.

- **Exact remaining actions:**
  - Replace the dated update with a pointer: "status of B1.2–B1.5: see #161 and ACTIVATION.md R-BAK-1".
  - Remove the production facts in the same pass (BAK-120).
  - Describe the cron jobs generically ("every named job").
- **Acceptance:** no dated production state remains in the doc; a reader in an incident finds the real status in one
  hop; `pnpm format:check` passes.
- **Owner approval:** merging the docs PR. **Complexity:** S. **Priority:** P2 (wrong guidance in an incident).
- **Progress (2026-12-16):** done together with BAK-120 in docs PR #240 (open, not merged, owner's approval needed).
  It also corrects the stale statements in `MIGRATIONS.md` and `BETA-OPERATIONS.md`, and §6.3–§6.5's pg_cron lists:
  the migrations schedule four jobs (0024, 0046, 0047, 0060), not two, so §6.5's restore check "both, active" was
  wrong. Not in #240: the comment in `scripts/db-backup/export-platform-objects.sql` naming one job (a script, not a
  docs change).
- **Last verified:** 2026-12-16 (`main`).

### BAK-107 — Windows validation of the Storage tool

- **Status:** never run on Windows. TEST-REPORT lists PowerShell, `icacls`, the hidden prompt, `tar.exe`, `age.exe` and
  long paths as not validated.
- **Exact remaining actions:** on the owner's Windows machine, run `inventory`, `backup`, `verify` and `archive`
  against a local stack (§5), or treat the first BAK-101 run as the validation, with the §9 NO-GO rules. Record any
  defects as issues.
- **Acceptance:** all four commands exit 0, and the backup folder's ACL warning is understood or resolved.
- **Complexity:** S. **Priority:** P2. It becomes a prerequisite of BAK-101 if that is run from Windows.
- **Last verified:** 2026-12-16 (TEST-REPORT on `main`).

### BAK-108 — RTO/RPO review: backup cadence and the PITR decision

- **Status:** RELEASE-READINESS requires "RTO/RPO reviewed". Today:
  - the database RPO today: [redacted: hosted-observation] (§6.2);
  - the Storage RPO equals the age of the last manual backup;
  - RTO is unmeasured (BAK-104 measures it).
- **Exact remaining actions** (owner decision, prepared by an agent):
  - Set a written target RTO and RPO for public launch.
  - Set a manual cadence: for example, before each production migration and at a fixed interval.
  - Decide on PITR (a paid add-on) and record the decision in BACKUP-RECOVERY.md §10.
- **Acceptance:** a dated decision in BACKUP-RECOVERY.md and the release record, consistent with BAK-104's measured
  RTO.
- **Dependencies:** BAK-104. **Owner approval:** required; PITR costs money. **Complexity:** S. **Priority:** P1 (a
  gate item).
- **Last verified:** 2026-12-16.

### BAK-109 — Backup automation and hardening

- **Scope** (BACKUP-RECOVERY.md §10):
  - scheduled backups, which need a machine that holds the key and a destination;
  - off-site encrypted copies;
  - archive retention;
  - a least-privilege Storage key. Supabase has no read-only key, and a custom role would need RLS changes in
    production, which means a migration.
- **Acceptance:** each item is decided, and any implementation is reviewed separately.
- **Dependencies:** BAK-108. **Complexity:** L.
- **Priority:** P3 (post-launch). This was deliberately out of the sprint.

### BAK-110 — Keep the Storage tool's safety invariants in #208's changes

- **Status:** #208 (draft, "do not merge") changes `scripts/storage-backup` and the restore procedure:
  - restore flags `--only-rows-at-target` and `--exclude-list`;
  - a `storage-done` step;
  - an enforced order: hold → apply → Shared Racks replay → Storage → certify;
  - 79 Storage tests according to its description.

  This session has **not** reviewed those changes (UNVERIFIED).

- **Exact remaining actions:**
  1. Before #208 is merged, review its diff of `scripts/storage-backup` and BACKUP-RECOVERY.md against the invariants:
     - restore never overwrites an object;
     - protected refs are refused as restore targets;
     - the URL and `--project-ref` must match;
     - exit codes 0–4 keep their meaning;
     - report folders are unique;
     - no key or signed URL is printed.
  2. Run `pnpm --filter @cellr/storage-backup real-stack` and `bash scripts/db-backup/rehearse-restore.sh` on #208's
     branch.
  3. Check that BACKUP-RECOVERY.md §7.6, which exists only on #208's branch, stays consistent with §4–§7.
- **Dependencies:**
  - the stack #131 (0066) → #143 → #208 (0067), then a retarget to `main`;
  - real-AWS validation (§7.6.2 on #208's branch, owner-held);
  - OD-004;
  - the flag `CELLR_PRIVACY_LEDGER` stays off until then.
- **Acceptance:** an invariant checklist is posted on #208, both local suites pass on its branch, and CI is green.
- **Complexity:** M. **Priority:** P1, as part of BAK-002's merge readiness.

### BAK-111 — Account data export omits Sommelier conversations and ratings

- **Status:** confirmed on `main`. `apps/web/src/server/export/service.ts` (`everything`/`everythingV2`) has no
  Sommelier data. The sommelier-v1 README already noted this; account deletion does remove the data. No Ultra Sprint
  handover tracks it.
- **Exact remaining actions:**
  - Decide whether the export is meant to be a complete copy of a person's data under the GDPR right of access.
  - If so, add conversations and ratings to export V2, including Sommelier Premium's multi-conversations (#225–#229).
    Add tests.
- **Proposed owner:** SOP. **Complexity:** M. **Priority:** P2 (privacy completeness; a manual answer to an access
  request remains possible meanwhile).

### BAK-112 — Recovery copy of Vercel environment variables

- **Status:** BACKUP-RECOVERY.md §1 says nothing here backs up Vercel environment variables ("keep them in the password
  manager"). Whether that copy is current is **UNVERIFIED** (owner-held).
- **Action:** the owner confirms that a current copy of every production and staging variable exists in the password
  manager, and records the date (not the values).
- **Complexity:** S. **Priority:** P2.

### BAK-120 — Remove production observations from public docs

- **Status:** docs PR #240 (open, not merged). This session's PRs #80 and #83 left these observations on `main`, and
  the `57bcd888` sweep missed them. #240 applies that sweep's standard:
  - **Removed:** data counts (index coverage, Storage objects), user activity (a conversation's messages and rating)
    and times of day. Places on `main` `96fdd277`: [redacted: security-exposure] locations: see PR #240 and the BAK-120
    working list (owner-held).
  - **Kept, as in `57bcd888`:** schema-comparison results ("N object groups identical", function counts in the schema)
    and qualitative properties ("no user metadata", "single-part ETags").
  - **Out of scope, for the coordinator:** one further location in another session's rehearsal material; [redacted: security-exposure]
    see PR #240 and the BAK-120 working list (owner-held).
- **Exact remaining actions:** the owner reviews and merges #240. If the owner wants a stricter standard
  (schema-comparison counts too), that is a follow-up. Do not rewrite git history (see Deferred).
- **Acceptance:**
  - `grep` for the removed observations finds nothing.
  - `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test` passes (done locally for #240).
  - No migration or code file is touched.
- **Complexity:** S. **Priority:** P2. Low sensitivity (aggregates, no personal data), but it breaks the repository
  rule.

### BAK-121 — Production project ref in public files

- **Status:** the production project ref appears in public files on `main` [redacted: security-exposure]; locations: see PR #240 and
  the BAK-120 working list (owner-held).

  The `57bcd888` sweep kept these on purpose: "the guards that must know the production host or ref keep it in code".
  The register records this as risk **R-SC-1 (owner to confirm)**. The open point is the owner's confirmation, and
  whether test files and workflows need the plain ref too.

- **Exact remaining actions:**
  - INF and the owner decide whether the ref counts as a "production identifier".
  - If yes, replace plain-text guards with a hash comparison (`sha256(ref)`). The guard then keeps failing closed;
    an environment variable would fail open when unset. Adjust the tests to synthetic refs.
- **Risk:** low. Assumption, not verified: the ref is already public through the client bundle's Supabase URL unless a
  custom domain is used.
- **Complexity:** M (several workstreams' files). **Priority:** P3. **Proposed owner:** INF.

### BAK-122 — picomatch 4.0.7 without an advisory

- **Status:**
  - Exception E1 was removed on 2026-11-18 (#82) because GitHub withdrew GHSA-fc5q-39xc-vjpf. CVE-2026-112366 itself
    was not withdrawn (CI_EXCEPTIONS_0042.md, "Status after the withdrawal").
  - `pnpm-lock.yaml` on `main` still resolves `picomatch@4.0.7`.
  - The analysis of 2026-11-18: not deployed (absent from the server traces) and only reachable in development with
    message extraction configured, which CELLR does not use.
- **Action:** re-check with `pnpm why picomatch`, `pnpm audit` and the trace check in CI_EXCEPTIONS_0042.md. Upgrade
  when a patched picomatch or a `next-intl`/`@parcel/watcher` release without it exists. Re-run the analysis if CELLR
  configures `next-intl` message extraction.
- **Complexity:** S. **Priority:** P3. **Proposed owner:** INF (dependency security).

### BAK-123 — Delete this session's merged remote branches

- **Branches:**
  - `feature/production-backup-recovery` (`c517853e`);
  - `fix/audit-gate-withdrawn-advisory` (`714a6a9e`);
  - `docs/release-records-0046` (`c7217c88`).

  All three are ancestors of `main`, so nothing is lost by deleting them.

- **Action:** delete them after the owner's approval. This is a GitHub write and outside this documentation
  authorisation. **Complexity:** S. **Priority:** P3.

### BAK-124 — Close the owner smoke-test rows of the 0037–0046 records

- **Status:** two rows on `main` still read "to be confirmed by the owner":
  - the MIGRATIONS.md status table row "Production smoke test" (0042 runbook V5 and sommelier RELEASE step 7);
  - sommelier-v1 RELEASE.md step 7.

  Later releases (0047–0063, milestone 1 acceptance) most likely superseded them (assumption).

- **Action:** the owner confirms the smoke tests were done, or the rows are marked "superseded by later release
  acceptance" with a reference. Docs only.
- **Complexity:** S. **Priority:** P3.

## Reconciliation

- **Conflicting status claims and preferred source:**
  - BACKUP-RECOVERY.md ("first Storage backup planned 21 November") against ACTIVATION.md R-BAK-1 (2026-11-30: B1.2–B1.5
    not done). Prefer ACTIVATION.md and #161; fix the doc (BAK-106).
  - ACTIVATION.md's recovery table lists "Storage from B1.2" as a recovery route, and its decision text says recovery
    "depends on Supabase's daily backup alone". Neither restores files, so the Storage files currently have no recovery
    route at all (BAK-101).
  - #132's title says depth is migration "(0067)"; MIGRATION-QUEUE.md and its branch file say 0068, and #208 uses 0067.
    Prefer the queue. SC3-003 already records this.
- **Duplicate or obsolete PR candidates (do not close):** none in BAK. #80, #82 and #83 are merged. Their branches
  are BAK-123.
- **Local-only work and safe transfer plan:** no local-only code or docs. One disposable, non-repository script
  reproduced #78's OCR flake outside the browser. It renders the test's synthetic label at every width from 1100 to
  1170 px with `sharp`, runs `tesseract.js` with `eng` `4.0.0_best_int`, and records the year read. TST-001 can rebuild
  it from this description in about an hour, or ask the owner whether to publish it. It is not pushed under this
  authorisation.
- **Missing GitHub items (propose, do not create without approval):**
  - None for BAK-106 and BAK-120: docs PR #240 covers both.
  - BAK-111 (export completeness).
  - BAK-121 (ref policy).
  - BAK-122 (picomatch watch).
  - BAK-101 to BAK-105, BAK-107 and BAK-108 are covered by #161 and #184.
- **Cross-workstream dependencies and proposed ownership:**
  - **SC3-002 / BAK-002:** #208 is stacked on #143 → #131; migration 0067 must never be applied before 0066. BAK-110 is
    the Storage-tool side.
  - **TST-001:**
    - #78: this session's comment of 2026-11-18 (15 of 71 widths); #126 is a candidate fix.
    - #77 and #79: E2/E3 in CI_EXCEPTIONS_0042.md name the same storage specs.
    - The backup round-trip job must stay a required check; adding it as required is a coordinator decision.
  - **INF:** #184's other items (INF-001 to INF-003); BAK-121; BAK-122.
  - **CST-002:** register edits (BAK-105 touches `registry.ts`).
  - **SOP:** BAK-111.
  - **SOI-002/CST-001:** #76, seen during this session's CI work. Not BAK.
- **Explicitly deferred or rejected tasks and why:**
  - **D-1:** hosted rate limits (429), projects over 100k objects, multipart ETags (TEST-REPORT). Deferred until scale;
    revisit at about 1M objects.
  - **D-2:** restoring files into the existing production project (§7.5). Incident-only. Never rehearsed against
    production, by rule.
  - **D-3:** purging the BAK-120 observations from git history. Not proposed: they are low-sensitivity aggregates, and
    a history rewrite of a public repository is disruptive. An owner decision if wanted.
  - **D-4:** the owner's R-BAK-1 acceptance for milestone 1. A recorded, deliberate deviation that ends with BAK-105.
- **Manual owner-only tests and actions, and evidence references:**
  - BAK-101 to BAK-104 (runs).
  - BAK-107 (Windows).
  - BAK-108 (decisions).
  - BAK-112 (environment variable copy).
  - BAK-123 (branch deletion).
  - BAK-124 (smoke-test confirmation).
  - The real-AWS ledger validation of #208 (§7.6.2, BAK-002 owner).

  All evidence is owner-held. Only abstract outcomes go into GitHub.

## Submission summary

- **Counts by priority (17 tasks):**
  - P0: 1 (BAK-101).
  - P1: 6 (BAK-102, BAK-103, BAK-104, BAK-105, BAK-108, BAK-110).
  - P2: 5 (BAK-106, BAK-107, BAK-111, BAK-112, BAK-120).
  - P3: 5 (BAK-109, BAK-121, BAK-122, BAK-123, BAK-124).
  - UNASSESSED: 0.
  - Deferred: 4 (D-1 to D-4).
- **Hard release blockers (RB): 7.** BAK-101 to BAK-105, BAK-108 and BAK-110.
- **New tasks not tracked before:**
  - BAK-106 (stale status);
  - BAK-108 (an explicit RTO/RPO decision);
  - BAK-110 (the tool's invariants under #208);
  - BAK-111 (export gap);
  - BAK-112 (Vercel variable copy);
  - BAK-120 (production observations);
  - BAK-121 (ref policy; overlaps register risk R-SC-1);
  - BAK-122 (picomatch watch);
  - BAK-123 (branches);
  - BAK-124 (smoke-test rows).
- **Known omissions:**
  - #208's code is not reviewed (BAK-110).
  - BAK-002's own remaining work belongs to the #208 session's handover.
  - Hosted and owner-held state after 2026-11-30 is UNVERIFIED.
- **Access limitations:**
  - No hosted Supabase, Vercel or AWS reads, by rule.
  - GitHub through REST only.
- **Complete:** the session considers this handover complete for its own work. Not VALIDATED: that is the
  coordinator's step.
