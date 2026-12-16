# Handover index — central intake register

**Intake record. NOT validated. NOT execution authorisation.** This index registers every Ultra Sprint handover that
was available on 2026-12-16 and records provenance, baseline, task counts, overlaps and limits. It is **not** the
reconciliation: nothing is deduplicated, re-prioritised or dropped here. Final deduplication, prioritisation, scoping and
execution planning belong to Ultra Sprint Phase 0. Every handover keeps its own status (SUBMITTED); none is marked
VALIDATED.

- **GitHub baseline of this intake:** `main` `96fdd2775de96e7eb3ce82c7e986ead67e4d3132` (merge of PR #230). The
  scaffold documents ([master backlog](MASTER-BACKLOG.md), hub README) were pinned to the older
  `f776f7a2a18cbdb6015b14d1d9244731d77a3f6e`; the two are distinct baselines. Phase 0 re-pins.
- **Intake date:** 2026-12-16. Open pull requests at that time: 34 (none newer than #242).
- **Method:** the 12 handover pull requests #231–#239, #241 and #242 were fetched and their files imported unchanged
  (byte-identical to the PR heads); eight ChatGPT Markdown handovers supplied by the owner were imported under unique
  names, with Prettier formatting only (word-for-word content check passed). Task counts were recounted independently by
  reading each file; every recount equals the count the file claims. Evidence statuses (built, pushed, merged, deployed,
  migrated, activated, accepted) are carried by the handovers themselves; anything the intake could not prove is
  **UNVERIFIED**.
- **Related central documents:** [README](README.md) · [master backlog](MASTER-BACKLOG.md) ·
  [dependency map](DEPENDENCY-MAP.md) · [migration queue](MIGRATION-QUEUE.md) · [owner decisions](OWNER-DECISIONS.md) ·
  [release readiness](RELEASE-READINESS.md) · [local and private work](LOCAL-WORK-INVENTORY.md) ·
  [handover template](HANDOVER-TEMPLATE.md) · [session instructions](SESSION-INSTRUCTIONS.md)

## 1. Totals (before any deduplication)

| Measure                                          | Count | Note                                                                                             |
| ------------------------------------------------ | ----- | ------------------------------------------------------------------------------------------------ |
| Substantive handover files                       | 21    | 13 from Claude sessions (12 PRs' files), 8 from ChatGPT sessions                                 |
| of which written by Claude                       | 13    | PRs #231–#239, #241, #242; one PR carries two files (#238, #239)                                 |
| of which written by ChatGPT                      | 8     | supplied as Markdown files, not in any PR at intake                                              |
| Placeholder files still unreplaced               | 8     | seed placeholders `PENDING`: APP, BAK, TST, INF, RAT, SOI, CST, WIN (see § 4)                    |
| Gross task records (child/atomic, own counts)    | 576   | Claude 297, ChatGPT 279. **Raw, before deduplication; many tasks are tracked under several IDs** |
| Additional parent/umbrella rows                  | 9     | SCN-001/002/003, RAT-001/002, WIN-001, SOP-001, CST-001/002                                      |
| Additional decision rows outside the task counts | 4     | `CST-OPS-01..04` in the ChatGPT CST file                                                         |
| Raw rows including parents and decision rows     | 589   | 576 + 9 + 4                                                                                      |
| Seed backlog items in `MASTER-BACKLOG.md`        | 24    | grouped items, not atomic; seed IDs are kept as parents                                          |

The 576 are neither unique nor all in scope. Known duplicates are listed in § 7; the true unique count is a Phase 0
result and is deliberately not estimated here.

## 2. Handover register

Each row is one file in [`handovers/`](handovers/). "Tasks" is the number of atomic task records the file inventories,
recounted by the intake (equal to the file's own claim in every case). Baseline abbreviations: **M** = `main`
`96fdd277` (all 21 files cite it). Priority split is P0/P1/P2/P3 as the file proposes it (proposals, not decisions).

### 2.1 Claude handovers

| #   | Workstream · session                                             | File                                                                                                       | Source PR    | Verified   | Tasks                                                   | P0/P1/P2/P3                   | Status    |
| --- | ---------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ------------ | ---------- | ------------------------------------------------------- | ----------------------------- | --------- |
| 1   | INF (supplemental) · `redesign-ui`                               | [infrastructure-security-redesign-ui.md](handovers/infrastructure-security-redesign-ui.md)                 | #239         | 2026-12-16 | 16 (`INF-RUI-01..16`)                                   | 1/8/5/2                       | SUBMITTED |
| 2   | BAK (supplemental) · `sharp-edison`                              | [backup-recovery-sharp-edison.md](handovers/backup-recovery-sharp-edison.md)                               | #236         | 2026-12-16 | 17 (`BAK-101..112`, `BAK-120..124`)                     | 1/6/5/5                       | SUBMITTED |
| 3   | BAK (supplemental, Privacy Recovery Ledger) · `sc3d-mega-sprint` | [backup-recovery-sc3d-mega-sprint.md](handovers/backup-recovery-sc3d-mega-sprint.md)                       | #238         | 2026-12-16 | 12 (`BAK-002-A..L`)                                     | 0/7/3/2                       | SUBMITTED |
| 4   | SC3 (primary) · `sc3d-mega-sprint`                               | [smart-cellar-3d.md](handovers/smart-cellar-3d.md)                                                         | #238         | 2026-12-16 | 24 (`SC3-001-A..` to `SC3-009`)                         | 0/12/5/7                      | SUBMITTED |
| 5   | SC3 (supplemental) · `adoring-cori`                              | [smart-cellar-3d-adoring-cori.md](handovers/smart-cellar-3d-adoring-cori.md)                               | #241         | 2026-12-16 | 14 (`SC3-AC-01..14`)                                    | 0/1\*/3/10                    | SUBMITTED |
| 6   | SCN (primary) · Scanner 2.0 rate limits                          | [scanner-2.md](handovers/scanner-2.md)                                                                     | #232 (draft) | 2026-12-16 | 26 + 3 parents (`SCN-001..008` with sub-IDs)            | 0/9/8/7 + 1 deferred + 1 done | SUBMITTED |
| 7   | WIN (supplemental) · `release-project`                           | [wine-intelligence-release-project.md](handovers/wine-intelligence-release-project.md)                     | #231         | 2026-12-16 | 23 (`WIN-101..123`)                                     | 0/11/5/7                      | SUBMITTED |
| 8   | RAT + WIN · Wine Intelligence Final Release                      | [ratings-community--wi-final-release.md](handovers/ratings-community--wi-final-release.md)                 | #237         | 2026-12-16 | 25 + 3 parents (`RAT-001.x`, `RAT-002.x`, `WIN-001.x`)  | 0/4/11/10                     | SUBMITTED |
| 9   | SOI (supplemental) · `v1plus-ux`                                 | [sommelier-intelligence-v1plus-ux.md](handovers/sommelier-intelligence-v1plus-ux.md)                       | #234         | 2026-12-16 | 32 (`SVX-001..032`)                                     | 0/11/12/9                     | SUBMITTED |
| 10  | SOI (supplemental) · `v1plus-consolidation`                      | [sommelier-intelligence-v1plus-consolidation.md](handovers/sommelier-intelligence-v1plus-consolidation.md) | #235         | 2026-12-16 | 22 (`SOI-V1C-01..22`)                                   | 2/7/8/5                       | SUBMITTED |
| 11  | SOP (primary) · Sommelier Premium                                | [sommelier-premium.md](handovers/sommelier-premium.md)                                                     | #233         | 2026-12-16 | 32 + 1 parent (`SOP-001..033`)                          | 0/10/11/6 + 5 deferred        | SUBMITTED |
| 12  | RED (primary) · `redesign-ui`                                    | [redesign-2.md](handovers/redesign-2.md)                                                                   | #239         | 2026-12-16 | 38 (`RED-010..028`, `040..044`, `050..058`, `070..074`) | 1/9/17/11                     | SUBMITTED |
| 13  | CST (supplemental) · `system-intelligence`                       | [system-health-costs-system-intelligence.md](handovers/system-health-costs-system-intelligence.md)         | #242         | 2026-12-16 | 16 (`CST-SI-001..016`)                                  | 0/2/7/6 + 1 deferred          | SUBMITTED |

\* `SC3-AC-03` is proposed as "P1, else P2". Item 6: the split is the file's own summary for its 26 children; the
inventory table also contains 3 parent rows.

### 2.2 ChatGPT handovers

| #   | Workstream · session                                            | File                                                                                                                                     | Source PR | Verified   | Tasks                                                                     | P0/P1/P2/P3 | Status    |
| --- | --------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | --------- | ---------- | ------------------------------------------------------------------------- | ----------- | --------- |
| 14  | APP · `appstore-readiness-chatgpt`                              | [appstore-readiness-chatgpt.md](handovers/appstore-readiness-chatgpt.md)                                                                 | none      | 2026-12-16 | 32 (`APP-001.01..32`) + `OD-APP-01..11`                                   | 4/26/2/0    | SUBMITTED |
| 15  | PRD · `NLPG` (Netherlands launch and partner growth)            | [product-strategy-growth-chatgpt-netherlands-partner-launch.md](handovers/product-strategy-growth-chatgpt-netherlands-partner-launch.md) | none      | 2026-12-16 | 45 (`PRD-NLPG-001..045`)                                                  | 0/14/25/6   | SUBMITTED |
| 16  | CST · `CST-ChatGPT-conversation-handover-2026-12-16`            | [system-health-costs-chatgpt.md](handovers/system-health-costs-chatgpt.md)                                                               | none      | 2026-12-16 | 25 + 2 parents (`CST-001-A..N`, `CST-002-A..K`) + 4 `CST-OPS-*` decisions | 1/17/7/0    | SUBMITTED |
| 17  | SOP · `chatgpt-sommelier-interactive-polish-premium-2026-12-16` | [sommelier-premium-chatgpt-interactive-polish.md](handovers/sommelier-premium-chatgpt-interactive-polish.md)                             | none      | 2026-12-16 | 31 (`SOP-001..031`)                                                       | 2/21/6/2    | SUBMITTED |
| 18  | SC3 · `chatgpt-continuation-20261216`                           | [smart-cellar-3d-chatgpt-continuation-20261216.md](handovers/smart-cellar-3d-chatgpt-continuation-20261216.md)                           | none      | 2026-12-16 | 37 (`SC3-CHAT-001..037`)                                                  | 2/19/9/7    | SUBMITTED |
| 19  | SCN · `scanner-2-release-rate-limits-smart-scan`                | [scanner-2-chatgpt-release-rate-limits-smart-scan.md](handovers/scanner-2-chatgpt-release-rate-limits-smart-scan.md)                     | none      | 2026-12-16 | 30 (`SCN-001..022` with sub-IDs)                                          | 1/12/14/3   | SUBMITTED |
| 20  | RAT · `chatgpt-release-acceptance`                              | [ratings-community-chatgpt-release-acceptance.md](handovers/ratings-community-chatgpt-release-acceptance.md)                             | none      | 2026-12-16 | 35 (23 shared `WIN-101..123`, `WIN-001.3`, 11 `RAT-101..111`)             | 0/17/9/9    | SUBMITTED |
| 21  | RED · `chatgpt-ui-review-20261216`                              | [redesign-2-chatgpt-ui-review.md](handovers/redesign-2-chatgpt-ui-review.md)                                                             | none      | 2026-12-16 | 44 (`RED-001..044`)                                                       | 1/18/23/2   | SUBMITTED |

The ChatGPT file names were chosen by the intake. The two ChatGPT files that target `scanner-2.md` and
`sommelier-premium.md` conflicted with the Claude versions (PRs #232, #233); both are kept as separate, uniquely named
supplemental handovers and neither overwrites the other.

### 2.3 Evidence, overlaps, limits and private work per handover

| #   | Inspected GitHub baseline (besides M)                                                                                  | Overlaps with other handovers (declared or detected)                                                                                       | Known limits                                                                                                    | Local or private work named                                                                                                                                      |
| --- | ---------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | #214 `f4d0ddb6`, #215 `9142f0de`, local `claude/review-dataset-phase3` `d23dfa46`                                      | RED (#239 file), ChatGPT RED (RED-003/004/005/006/041 ≙ INF-RUI-01/04/10–13), SC3 ChatGPT (preview credentials)                            | **No hosted state read**; INF-003, storage-backup and `staging/sommelier` sign-in items of #184 not covered     | Redesign bundle (§ LOCAL-WORK-INVENTORY 1); owner-held isolation guide, old-preview list, rotation plan, icon proposal                                           |
| 2   | #208 `ea042433`; merged branches `c517853e`, `714a6a9e`, `c7217c88`                                                    | SC3/BAK-002 (#208), ChatGPT RAT (RAT-106, #161), #240 (BAK-106/120), CST-002                                                               | No hosted reads; production state after 2026-11-30 UNVERIFIED; #208 code not reviewed (BAK-110)                 | OCR reproduction script and a schema-hash file in the author's scratchpad (never to be committed); password-manager copy of hosting variables (owner)            |
| 3   | #208 `ea042433`, CI run on `c41877bb` (25/25), #143 base                                                               | SC3 (SC3-002-A..G, SC3-003-B), SC3 ChatGPT (`SC3-CHAT-014..021` ≙ `BAK-002-A..L`), BAK sharp-edison BAK-110                                | Nothing of the ledger ran against real cloud accounts or hosted database; owner's AWS state UNVERIFIED          | Owner-held AWS guide (phases A–G), local legal dossier, offline escrow keyring; files existing only on #208                                                      |
| 4   | #131, #132, #143, #208, #130 and others; `claude/hosted-validation-bqvck4` `706f12df`                                  | BAK (12 `BAK-002-*` rows), SC3 adoring-cori, SC3 ChatGPT, RED, SCN, SOP, TST, INF (shared files `cellar-screen.tsx`, `vintage-screen.tsx`) | Several hosted validations are owner-held; "N commits behind main" claims UNVERIFIED by the intake              | `claude/sc3d-qa-bqvck4` `554803f9` with untracked `qa/` screenshots; `claude/legal-dossier-bqvck4`; owner-held GO/NO-GO v1–v3 and Dutch guides                   |
| 5   | `claude/adoring-cori-jn7num` `9fd15027`; #135 `961600c9`, #201 `8477ef22`                                              | SC3 primary (adds branches the primary omits), SC3 ChatGPT                                                                                 | Sprint 1A–7.2 history; production-release facts partly stale on main (see § 9)                                  | none                                                                                                                                                             |
| 6   | #198 `67ea6155`, candidate `c41bb344`                                                                                  | SCN ChatGPT (**same IDs, different meaning**), RAT/WIN, CST, PRD, APP                                                                      | Reports a full CI dispatch passed all jobs and an owner GO for #198; ChatGPT file disagrees (UNVERIFIED, § 8)   | Container worktree of `c41bb344`; two old worktrees and one stash holding an untracked perf harness; owner-held production-check evidence                        |
| 7   | #204 `ae8fcec1`, #148 `388d76e2`                                                                                       | RAT ChatGPT (reuses `WIN-101..123` with identical meaning), RAT/WIN primary (`WIN-001.x`), SVX                                             | Hosted items (SMTP, test accounts, allow-list, label photos) owner-held                                         | Owner-held: sender-service and staging mail settings, test accounts, real label photos, a temporary validation project                                           |
| 8   | #204 `ae8fcec1`, #148 `388d76e2`, #198 `67ea6155`, #126 `9dab6d3d`                                                     | RAT ChatGPT (24-row crosswalk), WIN release-project, SVX-015/018, SCN, INF, BAK (#161)                                                     | No hosted reads for the handover; last hosted checks 2026-12-10; #204 acceptance not re-run                     | Four disposable worktrees with identical uncommitted formatter changes (to discard); owner-held label photos and test accounts                                   |
| 9   | #225 `475a52f9`, #226 `79f118a6`, #229 `f6d1d4d2`; `staging/sommelier` `5e7d44da`                                      | SOI consolidation (≈ 1:1 mapping, § 7), SOP, TST, RED, RAT/WIN (SVX-015/018)                                                               | GitHub REST only; production configuration from owner confirmations only (latest 2026-12-13)                    | Blind-evaluation salt and raw holdout outputs and two spend ledgers in an ephemeral container, exported once to the owner (storage unconfirmed); local worktrees |
| 10  | `staging/sommelier` `5e7d44da` (0 ahead, 170 behind); branches 0 ahead of main                                         | SOI v1plus-ux (the two files do not reference each other), SOP (#225/#226, migration 0069), RED (#228)                                     | Hosted state not read; two diagnostic scripts lost (conclusion encoded in a test)                               | Owner-held reviewer forms and read-only cost-query results                                                                                                       |
| 11  | #225 `475a52f9`, #226 `79f118a6`, #227 `83154438`, #228 `91e65a3f`, #229 `f6d1d4d2`; CI run on the stack               | SOP ChatGPT (**same IDs, different meanings**), RED (#228), SOI, CST, TST                                                                  | Build session's working directory unreachable (uncommitted files not ruled out)                                 | Private gallery (pictures and films), privacy statement (owner-held); two scheduled read-only tasks outside GitHub                                               |
| 12  | #212, #213 merged; #214, #215; ten local branches in the bundle                                                        | RED ChatGPT (**24 shared IDs with different meanings**), INF-RUI, SOP (#228), SC3, SCN                                                     | Phase 3 container unreachable; bundle is the only copy; contents read, not re-tested                            | **Bundle `phase3-branches-2026-12-16.bundle`**; nine PR descriptions, decisions register, HTML report, raw measurements (private project files)                  |
| 13  | merged #85, #86, #88, #114, #117, #124                                                                                 | CST ChatGPT (`CST-SI-*` and `CST-002-*` cover the same seed CST-002), WIN-114, INF, BAK, APP                                               | GitHub REST only; hosting and monitoring not inspected; connector returned 403 for the hosting provider         | Owner-held alert-provider evidence, probe tokens, device acceptance                                                                                              |
| 14  | M tree only (no PR heads)                                                                                              | CST ChatGPT (`APP-001.16–.20`, `.28`), PRD, BAK (.29 = BAK-001/#161), INF (.30 = INF-001/003), SCN/SC3 (device acceptance)                 | No store-account, hosted or device evidence; platform rules and fees are time-sensitive and were not re-checked | none; owner-held: store accounts, signing, reviewer credentials, policy URLs                                                                                     |
| 15  | #131 `1124277a`, #143 `3db10190`, #208 `ea042433`, #198 `67ea6155`, #225 `475a52f9`, #229 `f6d1d4d2`                   | CST ChatGPT and APP (`PRD-NLPG-005..010` ≙ `CST-001-F/M/N` ≙ `APP-001.16–.20`), RED (PRD-018/023 ≙ RED-070/072), RAT                       | No transcripts of other sessions; no partner, contract or hosted evidence; code search weak                     | none; lists founder project-chat summaries and clearance work by name only                                                                                       |
| 16  | doc PR heads #231–#239; #198 `67ea615`, #225 `475a52f`, #229 `f6d1d4d`, #208                                           | CST system-intelligence (same CST-002 work), APP, PRD, WIN-115/116, SVX-007/008                                                            | Repository and PR metadata only; no billing, hosted or alert-delivery evidence                                  | none CST-specific; points to RED local-only work                                                                                                                 |
| 17  | stack heads A–E (`475a52f9`, `79f118a6`, `83154438`, `91e65a3f`, `f6d1d4d2`)                                           | SOP Claude file (**same IDs, different meanings**), RED, SOI, CST                                                                          | GitHub read-only; no access to the build session's directory or screenshots                                     | Owner-held gallery and production-profile secret name; Claude working directory UNVERIFIED                                                                       |
| 18  | #238 `ee6e7438`, #143, #208, #214, #215 and the review/validation branches                                             | SC3 primary and adoring-cori (three ID schemes, § 7), BAK-002-A..L, RED, INF                                                               | No access to the implementation environment, hosted state or private legal archive                              | Names owner-held GO/NO-GO files, hosted-validation guide, AWS guide, legal dossier (not transferred)                                                             |
| 19  | #198 `67ea6155`, `c41bb344`, #126 `9dab6d3d`, #116 `7da13fce`, #204 `ae8fcec1`, #214 `f4d0ddb6`, #215 `9142f0de`, #225 | SCN Claude file (**same IDs, different meanings**), RAT/WIN, SOP, INF, BAK, TST                                                            | No shell checkout, hosted reads or device tests; no view of other sessions' local trees                         | none identified; others' local state marked UNVERIFIED                                                                                                           |
| 20  | #204 `ae8fcec1`, #148 `388d76e2`, `staging/sommelier` `5e7d44da`; doc PRs #231, #232, #234, #237, #238, #239           | WIN release-project (`WIN-101..123` reused), RAT/WIN primary (24-row crosswalk), SVX, SCN, INF, BAK, APP, CST                              | Read-only; branch creation returned 403 so no branch or PR was made by that session                             | none; owner-held screenshots, logs, label truth, sender evidence, source-data permission                                                                         |
| 21  | #212, #213 merged; #214, #215, #225–#229; no local worktrees reachable                                                 | RED Claude file (24 shared IDs), INF-RUI, SOP, SCN, SC3                                                                                    | No access to the coding environment, worktrees, raw test runs or the phase 3 screenshots                        | States "no recoverable refs" for phase 3; the bundle (item 12) shows nine branches exist                                                                         |

## 3. Importing record: where every file came from

Imported Claude files were byte-identical to the head of their pull request on 2026-12-16 (`git diff` against the PR
head was empty for these paths) **before** the redactions of § 11; 9 of the 13 Claude files and 5 of the 8 ChatGPT files were
afterwards redacted. The public pull-request branches #231–#239, #241 and #242 still carry the unredacted text; the
intake did not modify them. The ChatGPT originals were formatted with the repository's Prettier (3.9.10) and, before
redaction, the word-for-word token streams of original and imported file were identical.

| Pull request | Head       | State at intake        | Files this intake imports                                                                                        | Absorbed by the central PR (after redaction § 11) |
| ------------ | ---------- | ---------------------- | ---------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| #231         | `67a69c48` | open, clean            | `handovers/wine-intelligence-release-project.md` (new)                                                           | fully                                             |
| #232         | `cc3eaccc` | open, **draft**, clean | `handovers/scanner-2.md` (replaces the placeholder)                                                              | fully                                             |
| #233         | `f0a662cd` | open, clean            | `handovers/sommelier-premium.md` (replaces the placeholder)                                                      | fully                                             |
| #234         | `9c618a5d` | open, clean            | `handovers/sommelier-intelligence-v1plus-ux.md` (new)                                                            | fully                                             |
| #235         | `6f400f6f` | open, clean            | `handovers/sommelier-intelligence-v1plus-consolidation.md` (new)                                                 | fully                                             |
| #236         | `881c90ed` | open, clean            | `handovers/backup-recovery-sharp-edison.md` (new)                                                                | fully                                             |
| #237         | `50ccbb4f` | open, clean            | `handovers/ratings-community--wi-final-release.md` (new; the double hyphen is the original name)                 | fully                                             |
| #238         | `ee6e7438` | open, clean            | `handovers/backup-recovery-sc3d-mega-sprint.md` (new), `handovers/smart-cellar-3d.md` (replaces the placeholder) | fully                                             |
| #239         | `139ad6db` | open, clean            | `handovers/infrastructure-security-redesign-ui.md` (new), `handovers/redesign-2.md` (replaces the placeholder)   | fully                                             |
| #241         | `7cd5e51f` | open, clean            | `handovers/smart-cellar-3d-adoring-cori.md` (new)                                                                | fully                                             |
| #242         | `ff59d48a` | open, clean            | `handovers/system-health-costs-system-intelligence.md` (new)                                                     | fully                                             |
| #240         | `95974a13` | open, clean            | **nothing imported**: changes existing production docs, not Ultra Sprint documents; assessed separately in § 10  | not absorbed                                      |

None of these pull requests changes anything outside `docs/ultra-sprint/handovers/` except #240. No pull request was
closed or merged by the intake; closing them after the central PR merges is a separate owner decision. When the
central PR merges, the eleven handover PRs have no remaining unique content (their files would already be on `main`);
if one of them is later updated by its author, that update must be reconciled with the imported copy.

ChatGPT sources (the owner's upload names are not retained in the repository; the checksums identify the originals):

| Imported as                                                     | SHA-256 of the original Markdown file                              |
| --------------------------------------------------------------- | ------------------------------------------------------------------ |
| `appstore-readiness-chatgpt.md`                                 | `e0918dfb8a8109b8947412f6fbc90eb21a7677466337f7cae6b47a62828ea709` |
| `product-strategy-growth-chatgpt-netherlands-partner-launch.md` | `f528278899920f0ea0657f4098e33d5ff9a7ebfaad30f98dbb69b499e1516114` |
| `system-health-costs-chatgpt.md`                                | `5e16119d47b2f6bf7261b07b80d610d53576d843505c3561622c7aa5b2c34b22` |
| `sommelier-premium-chatgpt-interactive-polish.md`               | `2e77ab8298104c2180ed9636bf22891544e965c4b4abd4d90edcb816bc3a8443` |
| `smart-cellar-3d-chatgpt-continuation-20261216.md`              | `93d98a019643673be8304b1e151f34c9a3d353bbd17d394e3301cdfd03b4b30a` |
| `scanner-2-chatgpt-release-rate-limits-smart-scan.md`           | `263e1a81fccdd2b453aae205be13d7c33e19ebb3fc127e1554a5116e4f1d1cf1` |
| `ratings-community-chatgpt-release-acceptance.md`               | `dbb8c8b35a58f334b6d4b372aba579f4d4b9e7b2d35f06e8cd8d1c1213af1269` |
| `redesign-2-chatgpt-ui-review.md`                               | `2abed78ed92c6a742250c3b1533104636fe8d41d344fe6ac028047726a24c036` |

The ChatGPT files' own "destination" notes (for example "replaces the placeholder `sommelier-premium.md`") describe
the intended path at their time of writing and are superseded by the names above; their instruction to "place this file
in `handovers/`" is satisfied by this import. Task IDs and text are unchanged.

## 4. Seed placeholders still on `main`

These eight files were created by the scaffold and are unchanged. They are **not** handovers; they keep the seed IDs
and the seed text. Content for these workstreams is in the files named in § 5.

| Placeholder                                                        | Workstream | Content now lives in (rows of § 2) |
| ------------------------------------------------------------------ | ---------- | ---------------------------------- |
| [infrastructure-security.md](handovers/infrastructure-security.md) | INF        | 1 (partial), 14 (`APP-001.30`)     |
| [backup-recovery.md](handovers/backup-recovery.md)                 | BAK        | 2, 3, 18                           |
| [wine-intelligence.md](handovers/wine-intelligence.md)             | WIN        | 7, 8, 20                           |
| [ratings-community.md](handovers/ratings-community.md)             | RAT        | 8, 20                              |
| [sommelier-intelligence.md](handovers/sommelier-intelligence.md)   | SOI        | 9, 10                              |
| [system-health-costs.md](handovers/system-health-costs.md)         | CST        | 13, 16                             |
| [ci-test-quality.md](handovers/ci-test-quality.md)                 | TST        | **none** (see § 6)                 |
| [appstore-readiness.md](handovers/appstore-readiness.md)           | APP        | 14                                 |

The four placeholders that a pull request replaced (`scanner-2.md`, `sommelier-premium.md`, `smart-cellar-3d.md`,
`redesign-2.md`) are now full handovers (rows 6, 11, 4, 12).

## 5. Coverage per workstream

"Full" means at least one handover with a task inventory that addresses the workstream's seed scope and its own
declared gaps are small. "Partial" means material seed scope is not covered. "Insufficient" means no dedicated
handover. This is a coverage judgement of the intake, not a quality validation.

| ID  | Workstream                              | Handovers (rows) | Coverage                 | Notes                                                                                                                                                                                                                            |
| --- | --------------------------------------- | ---------------- | ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| INF | Infrastructure & security               | 1                | **Partial**              | Only preview isolation (INF-001) and review cellars (INF-002) from the redesign session. **No handover for INF-003** (hosted database function review), the storage-backup item or the `staging/sommelier` sign-in item of #184. |
| BAK | Backup & recovery                       | 2, 3 (+18)       | **Full**                 | `BAK-001` split into BAK-101..112/120..124; `BAK-002` (#208) as BAK-002-A..L. The seed placeholder stays. Real recovery evidence is owner-held.                                                                                  |
| SC3 | Smart Cellar 3D                         | 4, 5, 18         | **Full**                 | Three independent handovers (three ID schemes).                                                                                                                                                                                  |
| SCN | Scanner 2.0                             | 6, 19            | **Full**                 | Two handovers with **colliding IDs** (§ 7).                                                                                                                                                                                      |
| WIN | Wine Intelligence                       | 7, 8, 20         | **Full**                 | Three ID schemes for the same release-project and final-release work.                                                                                                                                                            |
| RAT | Ratings & community                     | 8, 20            | **Full**                 | Milestone 1 closeout, scanner acceptance and #148 community milestone 2.                                                                                                                                                         |
| SOI | Sommelier intelligence                  | 9, 10            | **Full**                 | Legacy engine branches (#89–#106) are mainly covered by a disposition proposal; two files map ≈ 1:1 but do not reference each other.                                                                                             |
| SOP | Sommelier Premium                       | 11, 17           | **Full**                 | Two handovers with colliding IDs and different severities (§ 8).                                                                                                                                                                 |
| RED | Redesign 2.0                            | 12, 21 (+1)      | **Full**                 | Two handovers with 24 colliding IDs; the INF-RUI file is the redesign's infrastructure supplement.                                                                                                                               |
| CST | System Health & unit economics          | 13, 16           | **Full**                 | Same CST-002 work tracked under two schemes.                                                                                                                                                                                     |
| TST | CI & test quality                       | none             | **Insufficient**         | **No dedicated handover.** Test and CI items exist as fragments in rows 6, 8, 9, 10, 12, 19 and 20 (flaky tests, shards, WebKit, production-equivalent CI profile #221/#223). A TST session is missing.                          |
| APP | App Store readiness                     | 14               | **Full (single source)** | One ChatGPT handover; verdict NO-GO for a public store launch at this baseline. No Claude handover; no hosted/store evidence.                                                                                                    |
| PRD | Product strategy, monetisation & growth | 15               | **Full (single source)** | **Proposed 13th workstream.** One ChatGPT handover (Netherlands launch and partner growth); not part of the seed README or backlog; admission to Ultra Sprint scope is a coordinator and owner decision.                         |

Summary: 9 workstreams fully covered by two or more handovers (BAK, SC3, SCN, WIN, RAT, SOI, SOP, RED, CST), 2 fully
covered by a single handover (APP, PRD), 1 partially covered (INF), 1 insufficiently covered (TST).

## 6. Missing sessions and files

| Gap                                                                                          | Effect                                                                                                                        | Proposed next step (owner or Phase 0)                  |
| -------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| No TST (CI & test quality) handover                                                          | Flaky-test, shard, WebKit and CI-profile tasks only exist as fragments in other files                                         | A TST session, or Phase 0 collects the fragments       |
| No primary INF handover; INF-003, storage backup and `staging/sommelier` sign-in uncovered   | Public-launch security gates incomplete (INF-003 is P1 in the seed)                                                           | An INF session before Phase 0 scoping                  |
| No Claude-session handover for APP and PRD; no ChatGPT handover for TST and INF              | Single-source coverage for APP/PRD                                                                                            | Optional                                               |
| The intake assignment mentions ChatGPT files named `scanner-2.md` and `sommelier-premium.md` | Only the supplemental versions listed in § 2.2 were supplied (under unique names); no other ChatGPT files exist in the intake | Confirm none is missing                                |
| Local-only phase 3 work                                                                      | Present as a bundle; handed over this session                                                                                 | See [LOCAL-WORK-INVENTORY.md](LOCAL-WORK-INVENTORY.md) |
| Self-contained HTML report of redesign phase 3 and 3g (supplied as an owner upload)          | Not Markdown; 8.8 MB with embedded pictures; **not imported** (owner-held evidence)                                           | Stays private; see LOCAL-WORK-INVENTORY.md             |

## 7. Overlap and identifier signals (nothing is merged or removed)

**Identifier collisions — the same ID with a different meaning.** The same ID cannot be used across the two files; each
file's own numbering is unambiguous only inside that file.

| Family                                        | Files                                                                                              | Collision                                                                                                                                                                                                                                                                                                         |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SCN-001a..008`                               | `scanner-2.md` vs `scanner-2-chatgpt-release-rate-limits-smart-scan.md`                            | 14 IDs differ in meaning (for example `SCN-001a` = "update #198 with main" vs "order and apply migration 0064"; `SCN-004` = "rate-event purge" vs "isolated staging and auth"). Only parents SCN-001/002/003 agree. IDs 009–022 exist only in the ChatGPT file.                                                   |
| `SOP-002..031`                                | `sommelier-premium.md` vs `sommelier-premium-chatgpt-interactive-polish.md`                        | Only SOP-001 agrees. Examples of differing meaning: SOP-003, 006, 009, 014, 015, 021, 023, 029.                                                                                                                                                                                                                   |
| `RED-010..028`, `RED-040..044`, `RED-001/002` | `redesign-2.md` vs `redesign-2-chatgpt-ui-review.md`                                               | 24 shared IDs with different meanings (for example `RED-010` = "preserve local phase 3 work" (P0) vs "cellar presentation acceptance" (P2)). Other files cite RED IDs with the Claude meaning (`INF-RUI` cites RED-010/011/012/014/018/040; the PRD file cites RED-070/072, which exist only in `redesign-2.md`). |
| `E1..E10` source codes                        | `appstore-readiness-chatgpt.md` vs `product-strategy-growth-chatgpt-netherlands-partner-launch.md` | Source-evidence codes with different meaning; task IDs are distinct.                                                                                                                                                                                                                                              |

**Same work under several ID schemes (duplicates for Phase 0; none removed).**

| Work                                                    | Identifiers                                                                                                                                                                                                                                       |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Smart Cellar 3D                                         | `SC3-xxx` (primary) = `SC3-CHAT-*` = `SC3-AC-*` (for example `SC3-004` = `SC3-CHAT-010`; `SC3-002-A` = `SC3-CHAT-002`; `SC3-005` = `SC3-AC-12` (+ `SC3-CHAT-026`))                                                                                |
| Privacy Recovery Ledger (#208)                          | `BAK-002-A..L` = `SC3-CHAT-014..021`                                                                                                                                                                                                              |
| Wine Intelligence release and final release             | `WIN-101..123` (release-project, reused by the ChatGPT RAT file) = `RAT-001.x`/`RAT-002.x`/`WIN-001.x` (24-row crosswalk in the ChatGPT RAT file) = `SVX-015/018/022`                                                                             |
| Sommelier V1+ consolidation vs UX                       | `SVX-xxx` ≙ `SOI-V1C-xx` (for example `SVX-010`↔`01`, `SVX-009`↔`02`, `SVX-002`↔`03`, `SVX-003`↔`04`, `SVX-006/007/008`↔`05`, `SVX-001/004`↔`06`, `SVX-022`↔`07`, `SVX-021`↔`08`, `SVX-016`↔`12`, `SVX-017`↔`13`, `SVX-028`↔`14`, `SVX-019`↔`17`) |
| System Health and delivery observability (CST-002)      | `CST-SI-001/002/004/005/006/010/012` ≙ `CST-002-D/E/G/F/I/B`; `CST-SI-005` ≙ `WIN-114`; `CST-002-E/G` ≙ `WIN-114`/`SVX-007`                                                                                                                       |
| Free trial, Premium days, pricing and entitlements      | `CST-001-F/M/N` ≙ `APP-001.16–.20` ≙ `PRD-NLPG-005..010`; `CST-001-K` ≙ `WIN-116` ≙ `PRD-NLPG-043`; `CST-001-H` ≙ `WIN-115`/`SVX-008`                                                                                                             |
| Store distribution, backup and security as launch gates | `APP-001.29` = BAK-001/#161; `APP-001.30` = INF-001/INF-003; `APP-001.28` ≙ `CST-002-D/E/K`, `CST-SI-001/002`                                                                                                                                     |
| Preview isolation and review cellars                    | `INF-RUI-01/04/10–13` ≙ `RED-003/004/005/006/041` (ChatGPT RED) ≙ `INF-001/002` (seed)                                                                                                                                                            |

## 8. Contradictory priorities and status claims (to be resolved in Phase 0)

Priorities and classifications are proposals of the individual sessions. The intake did not choose.

| Topic                                               | Statement A                                                                                 | Statement B                                                                                                                                                        |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Premium conversation direct-API and deletion races  | `SOP-021` P2 and `SOP-025` P3 (`sommelier-premium.md`)                                      | ChatGPT `SOP-003`/`SOP-004` **P0** (`sommelier-premium-chatgpt-interactive-polish.md`); the first file also does not mention silent trimming of long conversations |
| Preview isolation                                   | `INF-001` P1 (seed backlog)                                                                 | `INF-RUI-01` P0 and ChatGPT `RED-003` P0                                                                                                                           |
| Ledger pilot and hooks                              | `SC3-002-I` P2, `BAK-002-H` P2                                                              | `SC3-CHAT-012` P1, `SC3-CHAT-018` P1; `SC3-CHAT-013`/`025` P0 while the primary has no P0                                                                          |
| Storage restore evidence                            | `BAK-101` P0 proposed (`backup-recovery-sharp-edison.md`)                                   | seed `BAK-001` P1                                                                                                                                                  |
| Provider spend cap                                  | `CST-001-H` P0                                                                              | `WIN-115`/`SVX-008` P1                                                                                                                                             |
| Sommelier V1+ items                                 | `SVX-021/022/016` P2, no P0                                                                 | `SOI-V1C-05/06` P0, `SOI-V1C-07/08` P1, `SOI-V1C-12` P3                                                                                                            |
| RAT/WIN acceptance (S2, S3, C5a, C7; `SVX-015/018`) | P2 (RAT/WIN primary, UX file)                                                               | P1 (`ratings-community-chatgpt-release-acceptance.md`, `WIN-110/113`)                                                                                              |
| Store distribution                                  | `APP-001.13/.14` P0 (no other file rates P0)                                                | Other files treat launch gates as P1                                                                                                                               |
| Scanner #198: CI and owner approval                 | `scanner-2.md`: a full CI dispatch on `67ea6155` passed all jobs, owner GO given 2026-12-13 | ChatGPT scanner file: browser jobs skipped on the latest head; no evidence of an owner GO (UNVERIFIED which is right)                                              |
| Hosted restore rehearsal                            | `BAK-104`: never validated on a hosted project                                              | `smart-cellar-3d.md`: owner-accepted hosted validation 2026-12-15 on a throwaway project (scope differs; #161 B1.2–B1.5 not closed)                                |
| Temporary validation project                        | `INF-RUI-16`: do not delete or pause until validations are proven                           | `smart-cellar-3d.md`: owner gave a go to delete it 2026-12-15; teardown completion UNVERIFIED                                                                      |
| Phase 3 test totals and measurements                | `redesign-2.md`: 1,864 end-to-end tests; P9 met; cellar to Home +8 ms                       | ChatGPT RED: 1,890 tests; P9 disputed; cellar to Home 40→56 and 48→72 ms                                                                                           |
| Local phase 3 work                                  | `redesign-2.md`: ten-branch bundle exists                                                   | ChatGPT RED: five worktrees, "no recoverable refs" (the bundle later proved otherwise)                                                                             |
| `OD-012` (Free/Premium limits)                      | `OWNER-DECISIONS.md`: pending reconciliation                                                | PRD file: calls it an owner decision already recorded (overstated)                                                                                                 |
| Migration numbering                                 | `scanner-2.md`: 0066/0067 = #131/#132, 0068 = #208, omits 0069                              | `MIGRATION-QUEUE.md` and both Sommelier files: 0066 = #131/#143, 0067 = #208, 0068 = #132, 0069 = #225 (main has 0065, no 0064)                                    |
| `SVX-016` flaky wall-clock test                     | open, P2                                                                                    | stale: fixed on `main`; `SOI-V1C-12` says "close"                                                                                                                  |
| #94 state                                           | UX file: "keep #94 as draft"                                                                | GitHub on 2026-12-16: #94 open, not a draft, conflicts with `main`                                                                                                 |
| #214 and #215 mergeability                          | INF-RUI file: reported clean on 2026-12-13                                                  | GitHub on 2026-12-16: both conflict with `main` (version line in the architecture register)                                                                        |
| Free trial length                                   | 7 days (founder's earlier discussions, PRD file)                                            | 30 days (assistant proposal in the same file); unresolved                                                                                                          |

State changes seen by the intake on GitHub on 2026-12-16 that handovers may not reflect: #198, #204, #214, #215 and
#94 conflict with `main` ("dirty"); #208, #225 and #229 are clean; no pull request exists beyond #242.

## 9. Documentation on `main` reported as stale (not changed by the intake)

Reported by the handovers and, where marked, checked by the intake against `main`:

- Hub README and master backlog pinned to `f776f7a2…`, not the current `main` (checked; this intake updates the hub README).
- `docs/sprints/redesign-2/` README, route register and performance register behind GitHub (RED-024).
- `docs/sprints/system-health/README.md` and `OPERATIONS.md` still say migration 0047 is pending while `docs/MIGRATIONS.md` says applied (checked).
- `PRODUCTION-RELEASE.md` says production history ends "0001–0047 and 0050" while the owner states 0063 (reported by `SC3-AC-01`).
- Sommelier `STATUS.md`, `RELEASE_DASHBOARD.md`, `PRIVATE_BETA.md`, `COST_REPORT.md` stale (reported by `SOI-V1C`).
- `docs/BACKUP-RECOVERY.md`, `BETA-OPERATIONS.md`, `MIGRATIONS.md` still announce a "planned Saturday" backup that never ran; pull request #240 corrects this (§ 10).
- `SCN-020` in the ChatGPT scanner file cites paths under `docs/sprints/ratings/` that do not exist there (the files are under `wine-intelligence-mega/` and `docs/SCAN-EVAL.md`) (checked).
- `PRODUCTION_DATABASE_HOSTS` comment and `ui/empty-state.tsx` import from `features/cellar/wine-visuals` (CST-SI; checked).

## 10. Pull request #240, assessed separately (not imported)

Title: "docs(backup): current recovery status; no production observations (BAK-106, BAK-120)". Head `95974a13`, open, clean,
required checks green on that head. It changes six existing documents (61 insertions, 67 deletions), no code,
migration, flag or register.

**Assessment.** The change is consistent with the owner's earlier decision to keep production observations out of the
public repository. It:

1. replaces a stale status ("first production Storage backup planned for Saturday 21 November 2026") with the owner's
   recorded deferral (R-BAK-1, `docs/sprints/ratings/ACTIVATION.md`, where B1.2 to B1.5 are listed as not done) and the
   follow-up issue #161 (checked: the referenced decision and the "not done, and not passed" statement exist on `main`);
2. corrects the pg_cron job list (four jobs scheduled by migrations 0024, 0046, 0047 and 0060; two were named before);
3. removes data counts, user activity and times of day that earlier sweeps missed.

**Recommendation (not a decision).** Reviewable and appropriate to merge **independently** of the intake, after the
owner's approval, because it edits production-adjacent documents that the intake does not own. It was not taken over.
Residuals it leaves, per its own text: `RELEASE_RUNBOOK_0042.md` still states per-object counts in its post-check
paragraph (about line 109), a script comment names one cron job, and the production project reference appears in code
and documents (risk R-SC-1, BAK-121).

## 11. Public-repository review and redactions

**Scan.** All 21 handovers and the three central documents were scanned for secret formats (JWT, `sk-`, `ghp_`, cloud
access key ids, private-key headers, publishable/secret key prefixes), email addresses, production/hosting URLs, IP
addresses and UUIDs: **no hit** except one public API hostname in the CST handover (an official provider documentation
host) and one prose mention of a key prefix without a value. No handover contains a credential value, a personal e-mail
address or a user record. The Redesign bundle and the HTML report were not added to the repository.

**Redaction (owner-approved, 2026-12-16).** The owner approved redacting the passages that matched categories treated as
non-public before (CLAUDE.md "no production observations"; the #217 sweep). 287 passages in 14 files were replaced by abstract gate or
status wording marked inline as `[redacted: <category>]`. Task IDs, titles (two titles that themselves described an
exposure were made generic), counts, priorities, owners, dependencies and next-action structure were kept; every
file's set of task IDs is unchanged. Hosted observations were replaced by "owner-held; UNVERIFIED" wording, which is the
permitted form (README rule 5). The removed text is **not** in this repository; the intake kept the originals outside it
(the session scratchpad, which is ephemeral). The unredacted versions still exist in the public branches of the handover
pull requests (#231–#239, #241, #242) and in the owner's original uploads: **whether to rewrite or close those branches
is the owner's decision** (nothing was changed or closed).

| Category               | Meaning                                                                                                                                            |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `security-exposure`    | description of an unresolved exposure, its mechanism, credential kinds or handling plan                                                            |
| `hosted-observation`   | state read from hosting, database, staging or production (migration histories, allow-lists, sign-in outcomes, switch states, backup configuration) |
| `cloud-account-detail` | design or plan details of owner-held cloud and provider accounts (region, retention, budget, plan tier, relay times, project names and costs)      |
| `legal-gap`            | enumerated legal and compliance gaps and lawyer-question counts                                                                                    |
| `commercial-detail`    | named partner prospects, proposed partner terms, domain and target-segment specifics                                                               |
| `personal-remark`      | working-style remarks about the owner                                                                                                              |
| `internal-identifier`  | an internal assistant session identifier                                                                                                           |
| `spend-figure`         | spend amounts from a local evaluation ledger                                                                                                       |

Redactions per file (marker counts; a passage can carry more than one marker):

| File                                                            | security-exposure | hosted-observation | cloud-account-detail | legal-gap | commercial-detail | personal-remark | internal-identifier | spend-figure | Total   |
| --------------------------------------------------------------- | ----------------- | ------------------ | -------------------- | --------- | ----------------- | --------------- | ------------------- | ------------ | ------- |
| `backup-recovery-sc3d-mega-sprint.md`                           |                   |                    | 10                   | 1         |                   |                 |                     |              | 11      |
| `backup-recovery-sharp-edison.md`                               | 6                 | 5                  |                      |           |                   |                 |                     |              | 11      |
| `infrastructure-security-redesign-ui.md`                        | 18                | 4                  |                      |           |                   |                 |                     |              | 22      |
| `product-strategy-growth-chatgpt-netherlands-partner-launch.md` |                   |                    |                      |           | 22                |                 |                     |              | 22      |
| `ratings-community--wi-final-release.md`                        | 4                 | 32                 | 3                    |           |                   |                 | 1                   |              | 40      |
| `ratings-community-chatgpt-release-acceptance.md`               | 1                 | 29                 | 5                    |           |                   | 4               |                     |              | 39      |
| `redesign-2-chatgpt-ui-review.md`                               | 13                |                    |                      |           |                   |                 |                     |              | 13      |
| `scanner-2-chatgpt-release-rate-limits-smart-scan.md`           | 3                 | 10                 |                      |           |                   |                 |                     |              | 13      |
| `scanner-2.md`                                                  | 1                 | 19                 |                      |           |                   |                 |                     |              | 20      |
| `smart-cellar-3d-chatgpt-continuation-20261216.md`              | 8                 | 9                  | 15                   | 4         |                   | 1               |                     |              | 37      |
| `smart-cellar-3d.md`                                            |                   | 8                  | 4                    | 3         |                   |                 |                     |              | 15      |
| `sommelier-intelligence-v1plus-consolidation.md`                |                   |                    |                      |           |                   |                 |                     | 1            | 1       |
| `sommelier-intelligence-v1plus-ux.md`                           |                   | 1                  | 2                    |           |                   |                 |                     | 1            | 4       |
| `wine-intelligence-release-project.md`                          | 2                 | 24                 | 13                   |           |                   |                 |                     |              | 39      |
| **Total**                                                       | 56                | 141                | 52                   | 8         | 22                | 5               | 1                   | 2            | **287** |

**Judgement calls the owner may want to revisit.**

- Some production-state phrases (for example whether a milestone is live, whether a source is public, which migration is
  applied) were reduced to "owner-held; UNVERIFIED" although the owner may prefer to keep them as abstract gate status.
  Phase 0 should re-add only gate-level facts, never values.
- Kept on purpose: approved budget ceilings and estimates, product retention periods, environment-variable and secret
  **names**, migration numbers, synthetic measurements, public risk IDs, the private branch names listed in the local-work
  inventory, and competitor names that are public.
- Possibly still under-redacted (not changed): generic "credential rotation" decision wording, a few CI counts and
  emulation observations in the scanner handovers, environment remarks about a replaced container in the Sommelier
  consolidation handover, and the founder's seven-day consumer-trial proposal in the PRD file.
- Names of owner-held documents are kept, as are references to PR #229 findings (without exploit-style detail).

The existing production observations on `main` that the BAK handover lists (BAK-120/121) are outside this intake and
are handled by pull request #240 and the owner.

## 12. Status vocabulary

Every handover separates built, pushed, reviewed, merged, deployed, migrated, activated and accepted; this index does
not upgrade any of them. A merged documentation pull request, a green check, or an entry in this index is not approval,
not validation and not execution authorisation. Hosted state, device acceptance and owner decisions remain
**UNVERIFIED** unless a handover cites owner-held evidence.
