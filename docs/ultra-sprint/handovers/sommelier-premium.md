# CELLR Sommelier Premium — workstream handover

**Status: SUBMITTED** (by the session; not validated by the coordinator).

- Workstream ID: SOP
- Session: the CELLR project's handover thread "Schrijf CELLR Ultra Sprint-handover" (documentation only). It covers
  the whole CELLR project history: the project chat, the build thread "Bouw premium CELLR Sommelier-ervaring" (the
  session that wrote pull requests 225 to 229) and the two scheduled threads "Wekelijkse backlogreview" and
  "Wekelijkse CI- en deploycheck".
- Verified on: 2026-12-16 (UTC), against GitHub and a fresh clone.
- Main SHA inspected: `96fdd277` (merge of #230, the Ultra Sprint scaffold). The stack's merge base is `f776f7a2`;
  `main` is two commits ahead of it, both documentation only (#230).
- Branch SHAs inspected:

  | PR   | Branch                                  | Head       | Base branch                           |
  | ---- | --------------------------------------- | ---------- | ------------------------------------- |
  | #225 | `claude/project-thread-0jbf85`          | `475a52f9` | `main`                                |
  | #226 | `claude/sommelier-premium-b-api`        | `79f118a6` | `claude/project-thread-0jbf85`        |
  | #227 | `claude/sommelier-premium-c-history`    | `83154438` | `claude/sommelier-premium-b-api`      |
  | #228 | `claude/sommelier-premium-d-redesign`   | `91e65a3f` | `claude/sommelier-premium-c-history`  |
  | #229 | `claude/sommelier-premium-e-acceptance` | `f6d1d4d2` | `claude/sommelier-premium-d-redesign` |

- Evidence and access limits:
  - Read: every project-chat message and every message of the three threads; the nine sprint documents on the
    last branch; the diff of the whole stack against `main` (67 files, +8,890 −132); check runs of the five heads;
    the manual CI run on the last head; open pull requests and issues; trial merges (`git merge-tree`) of the last
    branch against every other open branch.
  - Not done, on purpose: no test suite was run again for this handover (no code changed; CI evidence on the exact
    heads is cited instead). No hosted environment was read: staging, production, their migration histories, flags,
    environment variables and the scheduled database job are all **UNVERIFIED**.
  - Not reachable: the working directory of the build session. Its thread reports everything pushed, and the heads
    above match the last reported state, but uncommitted files there cannot be ruled out (see Reconciliation).
  - The private screenshot gallery is the owner's (not in this public repository); its source pictures are in the
    project's shared folder. Its link is in the project thread, not here.

## Scope and history

**Intended outcome.** One integrated sprint ("Sommelier Premium Experience", ordered by the owner on 2026-12-14)
that combines _Sommelier Persistent Conversations & Chat History_ with _Redesign 2.0 phase 4b (Sommelier)_: several
personal conversations per person with a history (list, search, rename, pin, delete one, delete all, paging,
resume), the user-facing name "CELLR Sommelier", a premium start screen, a docked question box, editorial answers,
and all Interactive UX 1.0 and Polish behaviour kept. The owner's brief has workstreams A to G; the plan of record
is `docs/sprints/sommelier-premium/MASTER_PLAN.md` (on the stack, not on `main`).

**What exists.** Five stacked pull requests, all open, none reviewed by a person (0 reviews, 0 review comments;
the only comment on each is the preview bot's). Everything new is behind the named-only switch
`sommelier_conversations` (in `CELLR_FEATURES`, never part of `all`, off by default). Documents on the last branch,
all under `docs/sprints/sommelier-premium/`: `MASTER_PLAN.md`, `MIGRATION-0069.md`, `RETENTION-AND-PRIVACY.md`,
`API.md`, `HISTORY-UI.md`, `REDESIGN.md`, `UISTACKS-MATRIX.md`, `PERFORMANCE-AND-COST.md`, `ACCEPTANCE.md`. A new
agent should read `ACCEPTANCE.md` and `MIGRATION-0069.md` first.

**Status dimensions for the whole stack (SOP-001).**

| Dimension              | State                                                                                                                                                                                                                                                                                                         |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Design, implementation | Done, pushed (heads above).                                                                                                                                                                                                                                                                                   |
| Review                 | Three independent agent reviews (database and security; front end, UX and accessibility; performance and cost): no blocker, 13 important findings fixed, the accepted rest listed in `ACCEPTANCE.md` §2. **No human review.**                                                                                 |
| CI on pull requests    | Green on all five heads (format, lint, types, unit tests, database suite on Postgres 16, real Supabase stack, register, migration integrity, secret scan, dependency audit, `/design` visual regression). End-to-end jobs do not run on pull requests.                                                        |
| CI, full, by hand      | Run `49357674570` (workflow dispatch, 2026-12-14) on `f6d1d4d2`: success, including 7 e2e shards, 7 3D shards, the whole-app run and the production-equivalent profile. It proves the stack on base `f776f7a2`; `main` has since moved by documentation only. Only the last branch was run, not A to D alone. |
| Merge                  | Nothing merged. GitHub reports all five mergeable and clean.                                                                                                                                                                                                                                                  |
| Deployment             | Not deployed to production. Preview builds exist for the branches (preview bot); what database they reach is INF-001's subject, UNVERIFIED here.                                                                                                                                                              |
| Migration              | `20261219000069_sommelier_multi_conversations.sql` exists on the stack only. Applied locally and in CI databases only. Staging and production: not applied by this workstream; hosted history UNVERIFIED.                                                                                                     |
| Activation             | Switch off everywhere except the local and CI test server 3106. Hosted flags UNVERIFIED.                                                                                                                                                                                                                      |
| Acceptance             | Automated only. No owner walk-through, no physical device, no real screen reader. Owner decisions D1 to D5 open.                                                                                                                                                                                              |

**Decisions already taken (keep).**

- One store, two kinds: `sommelier_conversations.kind` is `single` (migration 0046's one conversation, unchanged)
  or `multi` (the history). No second storage structure.
- `multi` rows are reached only through `security definer` functions that take the person from `auth.uid()`; the
  existing row-level policies are narrowed to `single`. Reason: the application of today reads the table directly
  and deletes every row on "new conversation"; visible `multi` rows would break a rollback and could delete a
  history.
- Retention is configuration (`private.sommelier_retention`, `inactive_days`, null = until deleted), shipped at 7
  days so nothing changes until the owner decides. "Use" is a question asked; opening, renaming or pinning does not
  extend a conversation.
- Titles are cut from the first question in SQL; no model call for any history action; AI context stays the last 10
  turns of the open conversation only; no limit raised.
- An id that is not the caller's own live conversation is always "not found" (same answer for missing, foreign,
  other household, expired).
- The phone's history is the existing `Sheet`; the address `/sommelier?c=<id>` names the open conversation.
- UI Stacks is visual reference only: no source copied, no licence bought, no runtime dependency added.
- Division with Redesign 2.0: this workstream owns `/sommelier` (screen, composer, messages, start screen, history,
  interactive cards), `ui/range.tsx` and `ui/disclosure.tsx` (handover item 5) and the forced-colours rule in
  `ui/charts/drink-window.tsx`. Scanner, Purchase check, Tonight's own page, cellar and phases 3 and 5 to 7 stay
  with Redesign.

**Release limits set by the owner (2026-12-14, still in force).** Allowed: implementation, local migration tests,
reviews, opening pull requests. Not allowed without a separate GO: merge to `main`, staging or production
migration, production activation or deployment, production variables, paid UI licences, new models or budgets,
activating check, menu, fallback or other switched-off modules, commercial account limits.

## Current inventory

Priority mapping used here: **P1** = hard blocker for releasing or activating this workstream, or a dependency
another workstream must resolve first; **P2** = wanted, not blocking; **P3** = optional improvement; **DEFERRED** =
deliberately postponed or rejected (recorded so it is not rediscovered). No P0 was found. All priorities are
proposals. "Docs only" in the reference column means: written in a sprint document on the unmerged stack, with no
issue. "Conversation only" means: said in the project threads, or found during this handover, and nowhere in GitHub
until this file.

| Stable task ID | Title                                                                   | Priority | Status                            | GitHub / code reference                              | Dependencies              | Owner approval             |
| -------------- | ----------------------------------------------------------------------- | -------- | --------------------------------- | ---------------------------------------------------- | ------------------------- | -------------------------- |
| SOP-001        | Premium multi-conversation stack (parent of everything below)           | P1       | Built, pushed, unmerged           | #225 to #229                                         | SOP-002 to SOP-011        | Not given                  |
| SOP-002        | Human review and merge of the five pull requests as one unit            | P1       | Waiting for the owner             | #225 to #229                                         | SOP-003, SOP-010          | Required (D4)              |
| SOP-003        | Place migration 0069 in the queue before it is first applied            | P1       | Open, cross-workstream            | `MIGRATION-QUEUE.md`, `docs/MIGRATIONS.md`           | #198, #131, #208, #132    | Required (OD-005)          |
| SOP-004        | Apply 0069 on staging, check, then production                           | P1       | Not started; hosted UNVERIFIED    | `MIGRATION-0069.md` §4, §5                           | SOP-002, SOP-003          | Required per step          |
| SOP-005        | Hard gate: the clean-up job exists and is active                        | P1       | UNVERIFIED (hosted)               | `MIGRATION-0069.md` §4 step 5; migration 0046        | SOP-004                   | Evidence held by the owner |
| SOP-006        | Owner decision D1 (retention) and setting it                            | P1       | Open decision                     | `RETENTION-AND-PRIVACY.md` §4; OD-010                | SOP-004, SOP-015          | Required                   |
| SOP-007        | Owner decision D3: privacy statement, in-app and tester-guide wording   | P1       | Open; no text written             | `ACCEPTANCE.md` §6; `docs/BETA-TESTER-GUIDE.md`      | SOP-006, SOP-012          | Required                   |
| SOP-008        | Owner acceptance script and physical-device acceptance                  | P1       | Not started; conversation only    | `ACCEPTANCE.md` §5 step 6 (names a list, has none)   | SOP-009 (staging step)    | Required                   |
| SOP-009        | Staged activation of `sommelier_conversations` with the CI profile      | P1       | Not started                       | `ACCEPTANCE.md` §5; `PROD-EQUIVALENT-CI.md` §3.4     | SOP-004 to SOP-008        | Required per step          |
| SOP-010        | Integrate shared files with the other open pull requests                | P1       | Conflicts proven by trial merge   | `registry.ts`, inventory, `MIGRATIONS.md`, `ci.yml`  | All migration workstreams | Integration owner          |
| SOP-011        | Reconcile with the legacy Sommelier 3.0 and V1+ branches                | P1       | Conflicts proven by trial merge   | #94 to #106; SOI-001                                 | SOI-001                   | Required (OD-009 scope)    |
| SOP-012        | Owner decision D2: ratings outlive a deleted conversation               | P2       | Open decision; default shipped    | `RETENTION-AND-PRIVACY.md` §4                        | None                      | Required                   |
| SOP-013        | Owner decision D5: pinned conversations and expiry; a maximum of pins   | P2       | Open decision; default shipped    | `ACCEPTANCE.md` §2, §6                               | SOP-006                   | Required                   |
| SOP-014        | Conversations in the personal data export                               | P2       | Not built; docs only              | `RETENTION-AND-PRIVACY.md` §2; `server/export/`      | SOP-006                   | Scope approval             |
| SOP-015        | Search without an index: fix before retention is raised                 | P2       | Not built; docs only              | `MIGRATION-0069.md` §6; `PERFORMANCE-AND-COST.md` §3 | SOP-006; a new migration  | Scope approval             |
| SOP-016        | Close issue #224 by hand; record that handover item 4 needs the switch  | P2       | Open issue; conversation only     | #224, #228, `REDESIGN.md`                            | SOP-002, SOP-009          | None                       |
| SOP-017        | Owner confirmation: UI Stacks used as inspiration only                  | P2       | Open; docs only                   | `UISTACKS-MATRIX.md`                                 | None                      | Required                   |
| SOP-018        | Automated visual regression for the new `/sommelier`                    | P2       | Gap; conversation only            | `e2e/sommelier-premium-gallery.spec.ts`              | TST, RED                  | Scope approval             |
| SOP-019        | Accessibility check by a person (screen reader, High Contrast)          | P2       | Not done; docs only               | `PERFORMANCE-AND-COST.md` §5                         | SOP-009 (staging step)    | None                       |
| SOP-020        | Field measurements after activation                                     | P2       | Not possible yet; docs only       | `PERFORMANCE-AND-COST.md` §5                         | SOP-009                   | None                       |
| SOP-021        | History functions callable through the Data API while the switch is off | P2       | Accepted risk; docs only          | `MIGRATION-0069.md` §6; INF-003                      | INF-003                   | Risk acceptance            |
| SOP-022        | Two identical simultaneous questions (#76) against the new writer       | P2       | UNVERIFIED                        | #76; `API.md`; SOI-002                               | SOI-002                   | None                       |
| SOP-023        | Split the chat component (11.6 KB carried with the switch off)          | P3       | Not built; docs only              | `PERFORMANCE-AND-COST.md` §2                         | RED (shared with Tonight) | Scope approval             |
| SOP-024        | Long conversations draw every loaded answer                             | P3       | Accepted; docs only               | `PERFORMANCE-AND-COST.md` §2                         | SOP-020                   | None                       |
| SOP-025        | Small accepted edges of the history                                     | P3       | Accepted; docs only               | `ACCEPTANCE.md` §2; `MIGRATION-0069.md` §6           | None                      | None                       |
| SOP-026        | Live synchronisation between devices                                    | P3       | Idea; conversation only           | Owner's brief (workstream A); `HISTORY-UI.md`        | None                      | Scope approval             |
| SOP-027        | Corrections to the sprint documents on the stack                        | P3       | Found here; conversation only     | `MASTER_PLAN.md`, pull request bodies                | SOP-002                   | None                       |
| SOP-028        | Two interactive tests failed once locally under load                    | P3       | Not reproduced; conversation only | Build thread report of 2026-12-14                    | TST-001                   | None                       |
| SOP-029        | Retention per plan (free and paid)                                      | DEFERRED | Prepared, not built               | `private.sommelier_retention`; OD-012                | CST-001                   | Required before any work   |
| SOP-030        | A migration that removes the history's objects                          | DEFERRED | Deliberately not written          | `MIGRATION-0069.md` §3                               | None                      | Required before any work   |
| SOP-031        | Retire the single-conversation path once the switch is the default      | DEFERRED | Conversation only                 | `conversation.ts`, `sommelier-screen.tsx`            | SOP-009, SOP-020          | Required before any work   |
| SOP-032        | Tonight, Purchase check and the rest of Redesign phase 4                | DEFERRED | Other workstream                  | `MASTER_PLAN.md` §2; RED-002                         | RED-002                   | OD-011                     |
| SOP-033        | Rejected alternatives (record)                                          | DEFERRED | Rejected                          | See detail                                           | None                      | None                       |

## Task detail

### SOP-001 — Premium multi-conversation stack (parent)

- Status and evidence: see "Status dimensions" above. Built, pushed and green; unreviewed by a person, unmerged,
  unmigrated, inactive, unaccepted.
- Already done: workstreams A to G of the brief as far as code can go without a release step.
- Exact remaining actions: SOP-002 to SOP-011, in the order of the dependency column.
- Relevant commits, branches, files: the table of heads above; `docs/sprints/sommelier-premium/*.md`.
- Complexity: XL (done); remaining work is release and integration, M.
- Priority and rationale: P1, matches the seed. Last verified 2026-12-16, GitHub.

### SOP-002 — Human review and merge of the five pull requests as one unit

- Status and evidence: implementation pushed; review by a person none; merge none. Check runs green on all five
  heads; full run `49357674570` green on `f6d1d4d2`.
- Already done: the build session's last advice (2026-12-14) was GO for merging 225 to 229 in order. That advice is
  the session's own; nobody independent has confirmed it.
- Exact remaining actions:
  1. Resolve SOP-003 first: once 0069 is on `main` under its current number, the migration-integrity check treats
     it as fixed.
  2. Bring the stack up to current `main` (merge `main` into A and forward into B to E, as the stack has done so
     far; do not rebase or force-push the branches, the build session may still hold them).
  3. Run the full CI by hand on the resulting last head (workflow dispatch): e2e and the production-equivalent
     profile never run on pull requests, and the run of 2026-12-14 predates any later base.
  4. Owner reviews; then merge A, B, C, D, E in that order **with merge commits**. A squash of A would leave B to E
     carrying A's commits again and conflict. After A merges, #226's base must become `main` (GitHub retargets
     when the base branch is deleted; otherwise by hand), and so on.
  5. Treat the five as one release unit: **never release C or D without E.** The review fixes for the history and
     the redrawn screen (commit `17e2b077`: endless re-read, back button and address, search results after rename
     or delete, focus loss, a send overwritten by a re-read, touch targets, a wrong "end of its window" claim) are
     on the E branch only. The bodies of #227 and #228 present each as complete; that predates the reviews.
- Dependencies and affected shared files: SOP-003, SOP-010.
- Risks: with the switch off the screen and API are those of today (proven by the production-equivalent profile in
  the manual run), but the page carries 11.6 KB more script (SOP-023).
- Acceptance criteria: all five merged in order; `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test`,
  `pnpm db:test`, `pnpm db:types:check`, `pnpm --filter @cellr/web exec vitest run src/server/system` green on
  `main`; the first `main` CI run (which includes e2e and the profile) green.
- Feature gate and rollback: switch stays off; reverting is not needed for behaviour.
- Owner approval: required (D4 in `ACCEPTANCE.md` §6; OD-005). Complexity: S for the mechanics, M with integration.
- Priority: P1. Last verified 2026-12-16, GitHub API.

### SOP-003 — Place migration 0069 in the queue before it is first applied

- Status and evidence: found during this handover. `main` holds migrations up to 0063 plus 0065; open branches hold
  0064 (#198), 0066 (#131, #143), 0067 (#208), 0068 (#132). The stack adds 0069, dated `20261219`.
  `docs/MIGRATIONS.md` forbids `db push --include-all` (it would run migrations older than the newest recorded
  one). So if 0069 is recorded on a hosted database before 0064, 0066, 0067 or 0068, those four can no longer be
  applied by the normal procedure.
- Already done: the number was chosen to sit after every reserved one; nothing else.
- Exact remaining actions: the migration coordinator decides one of: (a) 0069 is applied last of 0064 to 0069,
  which makes this workstream wait for four others; (b) the others are renumbered behind 0069; (c) 0069 is given
  an earlier free slot. Options (b) and (c) are renames of unapplied files and must happen **before** the file
  reaches `main`; option (c) also touches `docs/MIGRATIONS.md`, `MIGRATION-0069.md`, the two scripts
  `scripts/db-sommelier-conversations-*.sh`, the CI step names and the test file's references.
- Dependencies: SCN-001, SC3-002, BAK-002, SC3-003; hosted histories (UNVERIFIED) decide what is still free.
- Risks: a wrong order blocks other workstreams' migrations or tempts someone into `--include-all`.
- Acceptance criteria: `MIGRATION-QUEUE.md` shows one agreed order; the owner has read-only evidence of both hosted
  histories; `supabase/tests` and the upgrade rehearsal pass under the final filename.
- Migration: `supabase/migrations/20261219000069_sommelier_multi_conversations.sql` (697 lines), additive, depends
  only on 0046's objects. It is independent in content of 0064 to 0068 (different tables), so any order is
  technically compatible; the constraint is the tool's ordering rule alone.
- Owner approval: OD-005. Complexity: S. Priority: P1 (blocks SOP-002 and SOP-004). Last verified 2026-12-16, branch
  trees.

### SOP-004 — Apply 0069 on staging, check, then production

- Status and evidence: not started. Local and CI only: the SQL tests in
  `supabase/tests/99_sommelier_multi_conversations.test.sql` (96 by the build session's count, not recounted
  here), the concurrency script and the upgrade rehearsal (a database that already holds 0046 conversations; every
  row compared before and after), all in CI's database job.
- Exact remaining actions: `MIGRATION-0069.md` §4 steps 2 and 3 by the procedure of `docs/MIGRATIONS.md` §2, then
  the read-only checks of §5 (only `single` rows; `default | 7` in `private.sommelier_retention`; both policies
  name `kind = 'single'`; `authenticated` cannot execute `sommelier_record_exchange_v2`).
- Compatibility: both directions hold (`MIGRATION-0069.md` §2). Migrate first, switch later: with the switch on and
  the migration missing, answers are given but not kept.
- Rollback: forward-only; the undo is the switch (SOP-030 for removing objects).
- Risks: none visible to users; no row is rewritten (`kind` gets its default without a table rewrite).
- Owner approval: a separate GO per environment. Complexity: S. Priority: P1. Hosted state UNVERIFIED.

### SOP-005 — Hard gate: the clean-up job exists and is active

- Status and evidence: UNVERIFIED. Migration 0046 schedules `sommelier-conversations-purge` hourly but only raises
  a warning when it cannot, so a missing job is silent.
- Why it is a gate: the job is the only thing that deletes an expired history conversation or the history of
  someone who left a household (those are hidden at once, but stored until the job runs). With a long retention
  the job is also what enforces it.
- Exact remaining action: on staging and production, read-only,
  `select jobname, active from cron.job where jobname = 'sommelier-conversations-purge'` must return one active
  row, and the job must have run after 0069 was applied. Evidence stays with the owner.
- Owner approval: none for the read; the result gates SOP-009. Complexity: S. Priority: P1.

### SOP-006 — Owner decision D1 (retention) and setting it

- Status: open. Shipped default 7 days without use. The owner's stated product preference (brief of 2026-12-14) is
  "until the person deletes it"; the build session recommends 24 months without use (data minimisation, bounded
  storage, abandoned histories clean themselves). Not decided.
- Inputs: `RETENTION-AND-PRIVACY.md` (GDPR table, options A, B, C); `PERFORMANCE-AND-COST.md` §4 (2 KB per
  exchange; at 100,000 people about 0.5 GB at 7 days, 48 GB at 24 months, +24 GB a year without a limit, under
  stated usage assumptions; the host's price is not recorded).
- Exact remaining actions after the decision: if not 7 days, first `select public.sommelier_purge_expired();`, then
  the single `update private.sommelier_retention …` of `MIGRATION-0069.md` §4 step 4, by the owner. Resolve SOP-015
  first (search), and decide SOP-014 (export) and SOP-013 (pins) with it.
- Risks: a longer retention keeps free text that can hold special categories of personal data for longer.
- Owner approval: required; OD-010. Complexity: S. Priority: P1 (the switch must not go on before D1).

### SOP-007 — Owner decision D3: privacy statement, in-app and tester-guide wording

- Status: nothing written. The privacy statement is the owner's document and is not in this repository.
- Exact remaining actions: update the statement for the history (what is kept, for how long, who sees it, that
  ratings without words outlive a deleted conversation if D2 stays, that deleted conversations stay in daily
  backups for their window); if D1 extends retention, tell existing users (a note in the app is enough when it only
  applies from then on); update `docs/BETA-TESTER-GUIDE.md` (it says the conversation is kept 7 days and that "new
  conversation" starts over, both untrue with the switch on). The screen itself reads `retentionDays` from the
  database, so no in-app number is hard-coded.
- Dependencies: SOP-006, SOP-012. Owner approval: required. Complexity: S. Priority: P1 (before the switch goes on).

### SOP-008 — Owner acceptance script and physical-device acceptance

- Status: missing. `ACCEPTANCE.md` §5 step 6 says "walk the acceptance list" but no list for a person exists: the
  only Dutch tester script (`docs/sprints/sommelier-interactive-ux/ACCEPTATIETEST.md`) is for Interactive UX 1.0.
- Exact remaining actions: write a Dutch acceptance script for the history and the redrawn screen (new
  conversation, resume on a second device, rename, pin, search, delete one, delete all, switch conversation while
  an answer is on its way, offline, a deleted conversation's address, long conversation, historic answer's date
  and its actions, both themes, NL and EN); walk it on staging on a real iPhone (Safari and the installed app:
  on-screen keyboard, safe areas, the sheet's drag, the tab bar) and on Android where applicable.
- Evidence so far: Chromium only, emulated phone widths. No WebKit run, no physical device.
- Dependencies: SOP-009's staging step; INF-002 (review cellars) helps. Complexity: M. Priority: P1 (gate before
  the switch goes on for everyone); see RELEASE-READINESS "Real device acceptance".

### SOP-009 — Staged activation of `sommelier_conversations` with the CI profile

- Status: not started. Order (`ACCEPTANCE.md` §5): staging on; acceptance (SOP-008); production for the owner's
  account; then everyone. Each step needs its own GO.
- Exact remaining actions: add `sommelier_conversations` to `CELLR_FEATURES` and, in the same change, to the
  approved production-equivalent CI profile (owner's rule on `main`, commit `bf6f7911`;
  `docs/sprints/sommelier-interactive-ux/PROD-EQUIVALENT-CI.md` §3.4). The profile is a repository secret only the
  owner can set. After activation, server 3106 (`CONVERSATIONS_ENV` in `apps/web/e2e/profiles/servers.ts`) becomes
  redundant with the profile and can be reviewed.
- Gap found here: the switch is read per deployment (`getFeatures()` in `app/(app)/sommelier/page.tsx` and
  `server/services.ts`), not per person. A per-person beta exists for the scanner only
  (`CELLR_SCAN_BETA_USER_IDS`). So the step "production for the owner's own account" **cannot be done with what is
  built**: either drop the step (staging, then everyone) or build a named-people gate for this switch first
  (code, tests, register). Decide before planning the activation.
- A tab open from before the switch keeps working (`API.md`, last section).
- Rollback: switch off; the screen of before returns at once; history conversations stay stored, unseen, and expire
  by the retention rule.
- Priority: P1. Complexity: S to M. Owner approval: required per step.

### SOP-010 — Integrate shared files with the other open pull requests

- Status and evidence: trial merges of `f6d1d4d2` against each open head, 2026-12-16. Clean against `main`.
  Conflicts:

  | Other pull request             | Conflicting files                                                                                    |
  | ------------------------------ | ---------------------------------------------------------------------------------------------------- |
  | #198 (scanner rate limits)     | `registry.ts`, `inventory.generated.json`, `docs/MIGRATIONS.md`                                      |
  | #131, #143 (Shared Racks)      | the same three, and `.github/workflows/ci.yml`                                                       |
  | #208 (recovery ledger)         | the same four, and `apps/web/playwright.config.ts`, `apps/web/src/server/services.ts`                |
  | #132 (depth)                   | the same four, and `apps/web/src/server/db/database.types.ts` (plus files of its own stack)          |
  | #214, #204, #126               | `registry.ts`                                                                                        |
  | #215                           | `registry.ts`, `ci.yml`                                                                              |
  | #148 (old community hardening) | `registry.ts`, inventory, `services.ts` (plus many files unrelated to this workstream)               |
  | #116                           | none with this workstream's files (`scan-records.spec.ts`: that branch conflicts with `main` itself) |

- Why: every pull request bumps the register's `version` (the stack goes 1.25.0 to 1.29.0 from `main`'s 1.24.0),
  regenerates the inventory and adds a row to a wide table in `docs/MIGRATIONS.md` (the stack also re-pads that
  whole table, so any other edit to it conflicts).
- Exact remaining actions: whoever merges second regenerates instead of hand-merging: `pnpm architecture:inventory`,
  then the register tests, then one version bump; `pnpm db:types:check` after combining migrations; keep both CI
  steps in `ci.yml` (the stack adds "Sommelier history under concurrency (0069)" and "Upgrade rehearsal").
- Owner: the integration owner the dependency map asks for. Complexity: M. Priority: P1 (it decides merge order
  across workstreams).

### SOP-011 — Reconcile with the legacy Sommelier 3.0 and V1+ branches

- Status and evidence: trial merges conflict in this workstream's core files. #94 (`claude/sommelier-3-s5-social`):
  `sommelier-screen.tsx`, `app/(app)/sommelier/page.tsx`, `server/sommelier/conversation.ts`, `services.ts`,
  `database.types.ts`, both message files, register and inventory. #106 (`claude/sommelier-3-s11-v1plus`): those and
  also `turns.ts`, `server/sommelier/types.ts`, `repository.ts`, `service.ts`, `features.ts`,
  `sommelier-conversation.ts`, `playwright.config.ts`, `e2e/helpers.ts`.
- The plan's claim that those drafts "change none of" the conversation files was true for file intent, not for
  mergeability: they are far behind `main`.
- Exact remaining action: SOI-001 decides what of #89 to #106 survives; whatever survives is rebuilt on top of this
  stack (after SOP-002), not merged beside it. This workstream changed no AI service file (`service.ts`, prompts,
  engines).
- Priority: P1 as a dependency for SOI, not for releasing SOP. Complexity: L (theirs).

### SOP-012 — Owner decision D2: ratings outlive a deleted conversation

- Shipped: a rating (ids, thumb, model, kind of question; no words) stays when its conversation is deleted and goes
  with the account, as since 0046. Recommended: keep, and say so in the statement; do not call the rows anonymous
  (they carry the person's id). Alternative: delete with the conversation (quality figures lose them), which would
  be a new migration. Feeds SOP-007. Priority: P2. Complexity: S.

### SOP-013 — Owner decision D5: pinned conversations and expiry; a maximum of pins

- Shipped: a pin does not exempt a conversation from expiry; pins have no maximum and do not count towards the
  1,000 conversations per person and household. Recommended: no exemption while retention is short; revisit with
  D1. Note: `MASTER_PLAN.md` §8 lists D1 to D4 only; D5 exists in `ACCEPTANCE.md` §6 only. Priority: P2.

### SOP-014 — Conversations in the personal data export

- Status: verified absent. Nothing under `apps/web/src/server/export/`, `packages/domain/src/export*.ts` or the
  export route reads `sommelier_conversations`, `sommelier_messages` or `sommelier_feedback`.
- Why: access and portability (GDPR art. 15 and 20). Tolerable at 7 days; expected with a long retention.
- Remaining: add conversations (titles, questions, answers, ratings) to the export; tests; register edge.
- Priority: P2, and **P1 if D1 is anything but 7 days**. Complexity: M. No issue exists (propose one).

### SOP-015 — Search without an index: fix before retention is raised

- Status: `sommelier_search_conversations` reads every message of the person in the household, no index. A few
  dozen rows at 7 days; unmeasured with a long history. Rate limit 600 an hour per person.
- Remaining: a stored text column with a trigram index, or a time limit on the function; a **new migration**
  (0069 must not be edited once applied); measure at a realistic size.
- Priority: P2, and **P1 if D1 is anything but 7 days** (`MIGRATION-0069.md` §6 names it as needed "before
  retention is raised"). Complexity: M. No issue exists (propose one).

### SOP-016 — Close issue #224 by hand; record that handover item 4 needs the switch

- #224 (forced colours) is fixed in #228 in shared components (`ui/charts/drink-window.tsx`,
  `interactive/drink-timeline.tsx`), so it holds without the switch. #228's body says "Closes #224 once merged",
  but #228 targets a stack branch, not `main`: GitHub will not close the issue. Close it by hand after SOP-002,
  with the owner's approval.
- Redesign handover item 4 (the question box jumping 48 px on a desktop) is fixed **only with the switch on**. The
  screen of today keeps the jump until SOP-009 completes. Do not report item 4 as done for production before then.
- Priority: P2. Complexity: S.

### SOP-017 — Owner confirmation: UI Stacks used as inspiration only

- `UISTACKS-MATRIX.md` records that the licence page (read 2026-12-14) says nothing about using a Pro component as
  visual inspiration for an own implementation, and marks it "an owner point to confirm". It is not among D1 to D5
  and was not raised as a decision in the thread. No source was copied (verified in the matrix; not independently
  audited against the Pro source, which this session cannot see). Priority: P2. Complexity: S.

### SOP-018 — Automated visual regression for the new `/sommelier`

- Status: the brief asked for the `/design` gallery and visual regression. `/design` is unchanged (no new
  primitive), so CI's visual-regression job does not look at the new screen at all. The 202 pictures and 3 films
  come from `e2e/sommelier-premium-gallery.spec.ts`, which runs only on request (`SOMMELIER_GALLERY=1`) and compares
  nothing.
- Remaining: decide with TST and RED whether a small committed baseline (for instance 390 and 1280 px, both themes)
  joins the visual job. Priority: P2. Complexity: M.

### SOP-019 — Accessibility check by a person

- Automated only: axe in both themes, roles and names, keyboard paths, forced colours with a negative control. No
  real screen reader (VoiceOver, NVDA) and no real Windows High Contrast session. Do it on staging during SOP-008.
  Priority: P2. Complexity: S.

### SOP-020 — Field measurements after activation

- Lab numbers only (one machine, shaped network, CPU four times slower): LCP 700 ms off and 704 ms on, layout
  shift 0 in both. Not measured: field Core Web Vitals, the database functions at production size and load.
  Reproduce the lab run with the command at the top of `PERFORMANCE-AND-COST.md`. Priority: P2. Complexity: S.

### SOP-021 — History functions callable through the Data API while the switch is off

- The read and change functions of the history are granted to `authenticated` (as 0046's rating function is). A
  signed-in person can call them without the application, for their own data only, from the moment 0069 is applied.
  Calling the list function that way adopts the caller's live conversation into the history while the switch is
  off; the application's rate limits do not apply there. No other person's data is reachable (tested).
- Remaining: include these nine functions in INF-003's database function review; the owner accepts the risk or
  asks for grants to be withheld until activation (a new migration). Priority: P2. Complexity: S.

### SOP-022 — Two identical simultaneous questions (#76)

- With the switch on, a replay is answered from the store before the model is asked (`sommelier_find_exchange`) and
  the writer takes an advisory lock. Whether two requests that arrive at the same instant can still both reach the
  model before either is stored was **not verified** here; #76 stays open and belongs to SOI-002. Priority: P2.

### SOP-023 — Split the chat component

- `/sommelier` carries +11.6 KB gzip (+3.1 %) and `/tonight` +11.4 KB with the switch off, because history and
  redesign live in the same component as today's screen (`sommelier-screen.tsx` went from 1,044 to 1,469 lines). Lazy
  loading the panel was tried and reverted (it delayed the whole chat). `MASTER_PLAN.md` §4.5 planned a `chat/`
  split for pull request D; it was not done (no `chat/` directory exists; only `history/` and `premium/`).
  Priority: P3. Complexity: M. Touches the live screen and Tonight, so coordinate with RED.

### SOP-024 — Long conversations draw every loaded answer

- 20 exchanges load at once, more on request; 22 answers are about 4,000 elements and 0.7 s on a slowed CPU. Remedy
  if field numbers ask for it: `content-visibility` on answers out of view. Priority: P3. Complexity: S.

### SOP-025 — Small accepted edges of the history

- Rename and pin together are two requests. A question id reused from another conversation is refused. A person who
  scrolls before the page has come to life is taken to the newest message once. A first question still with the
  model when "delete all" runs on another device is kept afterwards as a new conversation. A person who leaves a
  household and returns within the hour has that history back. Search text travels in the query string of a
  same-origin `no-store` request. None leaks or loses data. Priority: P3.

### SOP-026 — Live synchronisation between devices

- The brief asks for synchronisation between devices. Delivered: the list is read again when the app comes back
  into view, and a conversation when the list shows a later question than the screen. There is no live push.
  Whether that meets the owner's intent was never confirmed. Priority: P3 (idea). Complexity: M to L.

### SOP-027 — Corrections to the sprint documents on the stack

- `MASTER_PLAN.md` §1 says Redesign 2c and P3 were "in review" on 2026-12-14; #212 and #213 merged on 2026-12-13.
- `MASTER_PLAN.md` §4.5 and §5 describe the `chat/` split as part of D (SOP-023: not done).
- `MASTER_PLAN.md` §8 has D1 to D4; `ACCEPTANCE.md` §6 has D1 to D5.
- "Each is green on its own" (§5) is true for the pull-request checks, not for e2e (only the last branch was run),
  and C and D lack E's fixes (SOP-002).
- The bodies of #225 to #228 predate the reviews. Do not edit them during intake; correct the documents in a
  follow-up commit on the stack when SOP-002 is prepared. Priority: P3. Complexity: S.

### SOP-028 — Two interactive tests failed once locally under load

- In the last local e2e round two existing interactive tests failed on desktop, then passed 12 of 12 and passed in
  the manual CI run. Their names were not recorded anywhere. Judged load, not regression; that is a judgement, not
  proof. Hand to TST-001 as a watch item. Priority: P3.

### SOP-029 — Retention per plan (DEFERRED)

- `private.sommelier_retention` has tiers and `private.sommelier_retention_days(user)` chooses one; today everyone
  is `default`. Mapping a plan to a tier is one later migration. The owner said: no commercial limits now. Belongs
  to CST-001 and OD-012.

### SOP-030 — A migration that removes the history's objects (DEFERRED)

- Deliberately not written: it must first decide what happens to stored history conversations (delete, or keep the
  newest per person as `single`). Only if the feature is abandoned.

### SOP-031 — Retire the single-conversation path (DEFERRED)

- Once the switch has been on for everyone and proven (SOP-020), today's path (`single` rows, the singular
  `conversation` route, the non-history branch of the screen) is dead weight, and removing it also fixes item 4 for
  good and most of SOP-023. Not proposed before then: it is the rollback.

### SOP-032 — Tonight, Purchase check and the rest of Redesign phase 4 (DEFERRED here)

- Tonight renders the shared chat component and is not redrawn; the Purchase check keeps its entry card, link and
  test id. Both belong to RED-002. Any redesign of the shared chat parts there must keep this workstream's e2e
  specs green (`sommelier-premium*.spec.ts`, `sommelier-history*.spec.ts`).

### SOP-033 — Rejected alternatives (record)

- A second storage structure for the history (one table, two kinds instead).
- Row-level security for `multi` rows (functions instead; rollback safety).
- A left-edge drawer on the phone (the existing `Sheet` instead).
- Lazy loading of the history panel (tried, reverted).
- A model call for titles; streaming; invented reasoning steps or a progress bar (nothing reports progress).
- Copying UI Stacks source, buying a licence, adding a runtime dependency.
- Raising context limits, changing models or budgets, activating check, menu or fallback.

## Reconciliation

- **Conflicting status claims and preferred source.**
  - The build thread first said the production profile was green in CI, then corrected itself the same evening:
    e2e and the profile run on `main`, nightly and by hand, never on pull requests. Preferred source: the check
    runs and run `49357674570`, cited above.
  - "GO for merge" in the thread and in the project chat is the build session's own advice after agent reviews.
    This file treats review by a person as not done.
  - "Each pull request is green on its own" and the per-PR GO: see SOP-002 (C and D without E are incomplete).
  - The project chat says the switch stays NO-GO "until D1 and D3"; `ACCEPTANCE.md` adds the migration, the
    clean-up job gate and a staging walk. Preferred: the fuller list (SOP-004 to SOP-009).
  - The seed in `OWNER-DECISIONS.md` (OD-010) names #229 and the seven-day default: correct; the decisions behind
    it are D1 to D5 here (SOP-006, 007, 012, 013, and D4 inside SOP-002 and SOP-004).
  - Project memory says migration numbers "0064, 0066 to 0068 reserved by other open PRs": confirmed on the branch
    trees; 0065 is on `main`.
- **Duplicate or obsolete pull request candidates (do not close).** None inside this workstream. #218, #219 and
  #220 (seed references) are merged and are history, not open work. #224 is an issue that the stack fixes
  (SOP-016). #94 to #106 are SOI's to disposition (SOP-011).
- **Local-only work and safe transfer plan.**
  - This handover session: none. Its clone had no uncommitted or unpushed work before this file.
  - Build session: reports everything pushed; the five remote heads equal its last reported state. Its container
    could not be inspected. It is still open and waiting for the owner; anyone continuing should ask that thread
    for `git status` and `git stash list` before its container is reclaimed, and must not force-push or rebase its
    branches meanwhile.
  - Gallery: 202 pictures, 3 films and an index page exist outside the repository, in the project's shared folder
    and as a private page of the owner. They are reproducible from the last branch:
    `pnpm build`, then from `apps/web`
    `SOMMELIER_GALLERY=1 PLAYWRIGHT_CHROMIUM_PATH=<chromium> pnpm exec playwright test sommelier-premium-gallery --trace off`
    (synthetic data, fake model). The "before" pictures use server 3104; the approved production profile cannot be
    drawn locally.
  - Local tooling that works without Docker: `pnpm db:test` (Postgres 16), the local stack with mock auth and a
    fake model, Chromium. The real Supabase stack runs in CI only.
- **Missing GitHub items (propose, do not create without approval).** Issues for SOP-014 (export), SOP-015 (search
  index), SOP-018 (visual regression), SOP-023 (chat split), SOP-008 (acceptance script); a line in
  `MIGRATION-QUEUE.md` for SOP-003; a row for the UI Stacks confirmation (SOP-017) and for D2 and D5 in
  `OWNER-DECISIONS.md`.
- **Cross-workstream dependencies and proposed ownership.**
  - Migration coordinator: SOP-003 (order of 0064 to 0069).
  - Integration owner: SOP-010 (register, inventory, `MIGRATIONS.md`, `ci.yml`, generated types).
  - SOI: SOP-011, SOP-022. INF: SOP-021 (function review), and preview isolation for the stack's preview builds.
  - RED: `/sommelier` is taken (route register updated on the stack); Tonight and shared chat parts (SOP-032,
    SOP-023). RED-002's seed lists #228 and #224: both are this workstream's.
  - CST: SOP-029 and the storage figures of SOP-006. APP: SOP-007 (privacy), SOP-008 (device), SOP-014 (export).
  - TST: SOP-018, SOP-028, and from the project chat: when the project was set up (2026-12-14) two work threads
    were proposed and **never started**, for issue #222 (rebalance e2e shards, flaky `scan.spec.ts:512`) and issue
    #223 (four CI-profile lines in activation checklists). Both issues are still open; they belong to TST-001 and
    TST-002.
  - Outside GitHub entirely: the project has two scheduled, read-only tasks, a weekly CI and deployment check
    (Mondays) and a weekly backlog review (Fridays). Neither has run yet. They change nothing; the orchestrator
    should know they exist and may want them paused or pointed at the Ultra Sprint.
- **Explicitly deferred or rejected, and why.** SOP-029 to SOP-033.
- **Manual owner-only tests and actions.** Decisions D1 to D5 and SOP-017; the GO for each of merge, staging
  migration, production migration, each activation step; setting the CI profile secret; the retention `update`;
  the read-only job check (SOP-005); the device walk (SOP-008); closing #224. Evidence of hosted checks stays with
  the owner.

## Submission summary

- Counts by priority (32 child tasks under SOP-001): **P0 0 · P1 10 · P2 11 · P3 6 · DEFERRED 5.** Two P2 tasks
  (SOP-014, SOP-015) become P1 if D1 is anything but 7 days.
- New tasks not previously tracked in any issue, pull request or sprint document (11): SOP-003, SOP-008, SOP-010,
  SOP-011 (as proven conflicts), SOP-016, SOP-018, SOP-026, SOP-027, SOP-028, SOP-031, and inside SOP-002 the rule
  that C and D must not be released without E; also the gap in SOP-009 (no way to activate for one account). Tracked only in documents on the unmerged stack, with no issue (11): SOP-012 to SOP-015, SOP-017,
  SOP-019 to SOP-021, SOP-023 to SOP-025.
- Known omissions: no independent re-read of the 697-line migration or the application code for correctness (this
  handover verified state and claims, it did not repeat the reviews); the names of the two tests in SOP-028; the
  Sommelier V1+ session that preceded this project (its work, #198 and #204, belongs to other handovers and its
  conversation is not part of this project's history).
- Access limitations: hosted state not read (by instruction); the build session's container not reachable; the
  full test suite not re-run for a documentation change.
- The session considers this handover complete for workstream SOP within those limits. Nothing here is VALIDATED.
