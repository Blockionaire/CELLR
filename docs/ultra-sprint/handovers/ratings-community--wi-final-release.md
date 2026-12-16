# Workstream handover — Ratings & community / Wine intelligence (Wine Intelligence Final Release session)

- Workstream ID / session ID: **RAT** (primary) and **WIN** (secondary) / the "Wine Intelligence Final Release Sprint"
  session (Claude Code, session `013neB3mSP3qpcmUpwKPWKfe`), which ran from 2026-12-04 to 2026-12-16.
- Status: **SUBMITTED** (VALIDATED is coordinator-only).
- Verified on: 2026-12-16 (UTC).
- Main SHA inspected: `96fdd277` (#230 merged on `f776f7a2`). Branch heads inspected: #204 `ae8fcec1`, #148 `388d76e2`,
  #198 `67ea6155`, #126 `9dab6d3d`. The local branches `wi-final/{community,scanner,ux}`,
  `claude/scan-beta-cohort-1796391091`, `claude/migrations-0063-session-prep-1796390168` and
  `claude/eloquent-archimedes-zbbpb5` (before this PR) were compared with main.
- Why a supplemental file: `ratings-community.md` (RAT) and `wine-intelligence.md` (WIN) are seed placeholders, and RAT
  overlaps the session that owns #204. This file leaves both placeholders untouched. The coordinator can merge it into
  either or both.
- Evidence and access limits:
  - Repository, GitHub PRs, issues and CI runs were read on 2026-12-16.
  - **No hosted system was read for this handover.** The last read-only hosted checks this session made were on
    2026-12-10: production deployment state, runtime errors, the X-Wines provider scope, the community gate and the
    staging account state.
  - Production switch names were last read on 2026-12-07, with one-time owner permission. No values are recorded here.
  - Every hosted status below is therefore "last known", not re-verified.
  - #204's own claims, such as its S1 results, were not re-run by this session.

## Scope and history

**Intended outcome.** Wine Intelligence milestone 1 live in production: X-Wines catalogue, ratings and search. After
that, the database-first scanner (C5) and the CELLR community reviews (C6/C7) are released, each behind its own gate
and only with explicit owner GO.

**What happened.** Each record states the facts in its own PR or doc.

| Date (2026-12) | Event                                                                                                                                                                                                                                                                                                                                                                   | Record                                                                               |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| 04             | C1–C4 activation: X-Wines provider public; production switches `catalog_ratings`, `sources_panel` and `wine_search` added                                                                                                                                                                                                                                               | `docs/sprints/ratings/ACTIVATION.md`                                                 |
| 04             | #190 merged; #192 merged: community hardening A2 (migration 0062) and the database-first scanner C5 (migration 0063), **both closed**                                                                                                                                                                                                                                   | `docs/sprints/ratings/OWNER-ACCEPTANCE.md`                                           |
| 04             | The owner applied 0062 and 0063 to staging and production by route A; #196 records it                                                                                                                                                                                                                                                                                   | `docs/MIGRATIONS.md`                                                                 |
| 04             | #197 merged: scanner beta for named people. It is **off**: `CELLR_SCAN_BETA`, `CELLR_SCAN_BETA_USER_IDS`, fails closed                                                                                                                                                                                                                                                  | `docs/sprints/ratings/C5-OWNER-CHECKLIST.md` §7                                      |
| 04             | Staging Preview prepared (branch `staging/sommelier`); P4 (owner test accounts) did not complete, see RAT-001.1                                                                                                                                                                                                                                                         | `OWNER-ACCEPTANCE.md`                                                                |
| 04–07          | Phase D watch (72 h)                                                                                                                                                                                                                                                                                                                                                    | `ACTIVATION.md` "Phase D outcome"                                                    |
| 10             | #203 merged: Phase D and milestone 1 closed under the owner's eight conditions, without a new 72 h. Its wording: "no incident observed and no stop rule observed to have been triggered". The 2026-12-04 `sommelier_interactive` activation recorded; option A (keep it on) chosen by the owner; production change governance registered as R-GOV-1, with no sprint now | #203                                                                                 |
| 13–14          | #216 rewrote the Sommelier activation record ("authorisation given beforehand, not recorded beforehand"); #217 removed production figures; #221 added the production-equivalent CI server (3105) and the owner's rule that each flag change updates `E2E_PRODUCTION_PROFILE`                                                                                            | #216, #217, #221, `docs/sprints/sommelier-interactive-ux/PROD-EQUIVALENT-CI.md` §3.4 |

**Decisions in force, which a new agent must not relitigate:**

- **Scanner acceptance has three stages** (owner, 2026-12-04):
  - S1, automated;
  - S2, staging with 5–10 (ideally 30–50) real labels;
  - S3, a controlled production beta for named people, with ≥50 real scans, telemetry and a fair comparison.
- **The scanner** stays off until staging acceptance has passed and the owner gives an explicit GO.
- **Synthetic results never stand in for real-label validation.**
- **No new feature-flag platform**: the switches are global, and the beta is the named-people list from #197.
- **The community** opens no earlier than 24 h after the test accounts exist. It needs a moderator for the first 72 h.
- **Database rights** are not widened without justification. The staging sign-up allow-list stays.
- **Monitoring and alerting** are an App Store readiness item (R-MON-3) and are not built in this workstream.
- **Representative load tests** come before a large commercial launch. There is no new 72 h watch.
- **#194 (cold starts)** is backlog, not a release blocker. The stop criteria stay.

**Rejected alternatives:**

- Activating C5 globally without staging acceptance.
- A per-person flag platform.
- Merging #148 as is: superseded, see RAT-002.1.

**Rollback (in force):**

- To stop the source: `admin_catalog_provider_disable('xwines', reason, actor)`.
- Close the community first with `admin_community_open(false, …)`, then remove the switch names and redeploy.
- Promoting an older deployment keeps that build's environment, so it is not a switch rollback.

## Current inventory

Seed tasks are kept as parents and split into atomic children: RAT-001 → RAT-001.x, RAT-002 → RAT-002.x and
WIN-001 → WIN-001.x. Priorities are proposals.

| Stable task ID | Title                                                                                                      | Priority | Status                                                                 | GitHub / code reference                                                              | Dependencies                    | Owner approval                              |
| -------------- | ---------------------------------------------------------------------------------------------------------- | -------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------ | ------------------------------- | ------------------------------------------- |
| RAT-001        | Scanner/ratings activation acceptance (parent)                                                             | P1       | Open: milestone 1 done; C5 not activated                               | #203 (merged), #204 (open)                                                           | Children                        | Per child                                   |
| RAT-001.1      | Staging transactional e-mail so owner test accounts can be made (unblocks P4)                              | P1       | Open; plan only, in #204                                               | #204 `docs/AUTH-EMAIL.md`, R-AUTH-1 (on #204's branch only)                          | INF (staging)                   | Yes: provider account, hosted SMTP settings |
| RAT-001.2      | Bring #204 up to date with main, review and merge                                                          | P1       | Open; conflicts with main                                              | #204 `ae8fcec1`                                                                      | RAT-001.3                       | Yes: merge                                  |
| RAT-001.3      | CI-profile line in four activation checklists                                                              | P1       | Open                                                                   | #223                                                                                 | RAT-001.2; SCN (#198)           | No (docs), merge needs owner                |
| RAT-001.4      | Explain or fix the "features: on" e2e failures                                                             | P1       | Open; owned by this workstream                                         | `docs/sprints/sommelier-interactive-ux/RELEASE.md` "Dependency on Wine Intelligence" | CIQ, SOI                        | No (diagnosis); any fix merges with owner   |
| RAT-001.5      | S2: staging real-label acceptance (B1–B4)                                                                  | P2       | Not started                                                            | `C5-OWNER-CHECKLIST.md` §1–5, `OWNER-ACCEPTANCE.md` §B                               | RAT-001.1, RAT-001.4            | Owner performs it                           |
| RAT-001.6      | S3: controlled production beta and evaluation                                                              | P2       | Built (#197), off                                                      | `C5-OWNER-CHECKLIST.md` §7                                                           | RAT-001.5, RAT-001.3            | Yes: explicit beta GO, named list           |
| RAT-001.7      | C5a `scan_resolver`, then C5b `scan_record_text`, in production                                            | P2       | Not started; migration 0063 already applied                            | `OWNER-ACCEPTANCE.md` §B7                                                            | RAT-001.6, RAT-001.3, OD-007    | Yes: separate GO each                       |
| RAT-001.8      | Remove the production cold-start figure from `OWNER-ACCEPTANCE.md` §D (public-repo rule) and fix its label | P2       | Open; new                                                              | `docs/sprints/ratings/OWNER-ACCEPTANCE.md:143`                                       | RAT-001.2 (same file)           | No                                          |
| RAT-001.9      | Confirm the repository secret `PRODUCTION_DB_URL` no longer exists (original sprint brief)                 | P2       | UNVERIFIED: the Actions secrets API is not reachable from this session | GitHub repository settings                                                           | INF                             | Owner checks (names only)                   |
| RAT-002        | Community hardening / activation (parent)                                                                  | P2       | Hardening on main and migrated; community closed                       | #192, 0062                                                                           | Children                        | Per child                                   |
| RAT-002.1      | Disposition of #148 (superseded)                                                                           | P2       | Candidate obsolete; do not close without owner                         | #148 `388d76e2`                                                                      | None                            | Yes: close                                  |
| RAT-002.2      | Decide the form of the community's controlled phase                                                        | P2       | Open owner decision                                                    | #204 (`OWNER-ACCEPTANCE.md`), OD-008                                                 | None                            | Yes                                         |
| RAT-002.3      | C2–C4: admin and moderation queue, weights, moderator, then staging rehearsal                              | P2       | Not started                                                            | `OWNER-ACCEPTANCE.md` §C C2–C4                                                       | RAT-001.1, RAT-002.2            | Yes                                         |
| RAT-002.4      | C7: open the community, R7–R10, rollback rehearsal                                                         | P2       | Not started                                                            | `OWNER-ACCEPTANCE.md` §C C5–C8                                                       | RAT-002.3, RAT-001.3, RAT-001.4 | Yes: explicit C7 GO                         |
| RAT-002.5      | 0062 review follow-ups: allowance order; NOT VALID edge                                                    | P3       | Accepted as negligible                                                 | `OWNER-ACCEPTANCE.md` §D                                                             | Next free migration number      | No (only if a migration is made)            |
| RAT-002.6      | Correct `DESIGN.md:160` ("(wine unknown)" note)                                                            | P3       | Open; verified on main                                                 | `docs/sprints/ratings/DESIGN.md:160`                                                 | None                            | No                                          |
| RAT-002.7      | #190 review P3: refused review requests also do the household read                                         | P3       | UNVERIFIED on current main                                             | Ratings route/service                                                                | None                            | No                                          |
| WIN-001        | Wine recognition / catalogue / performance (parent)                                                        | P2       | Milestone 1 live; rest is backlog                                      | #32, #167, #194                                                                      | Children                        | Per child                                   |
| WIN-001.1      | Known UX P2 items on catalogue and record screens                                                          | P2       | Open; no GitHub issue                                                  | `OWNER-ACCEPTANCE.md` §D                                                             | RED (redesign 2)                | No                                          |
| WIN-001.2      | Representative load test before a large commercial launch                                                  | P2       | Open; no GitHub issue                                                  | Owner condition 2026-12-07; `ACTIVATION.md` "Phase D outcome"                        | CST, APP, INF                   | Yes: timing, any cost                       |
| WIN-001.3      | `provider_scope` is hard-coded to `"public"`, so the record-text fail-closed filter is cosmetic            | P3       | Open; verified on main                                                 | `apps/web/src/server/scans/repository.ts:111`, `packages/domain/src/record-text.ts`  | SCN                             | No                                          |
| WIN-001.4      | Known UX P3 items                                                                                          | P3       | Open; no GitHub issue                                                  | `OWNER-ACCEPTANCE.md` §D                                                             | RED                             | No                                          |
| WIN-001.5      | Load-sensitive unit timeouts                                                                               | P3       | Open; partly tracked                                                   | #166, #222                                                                           | CIQ                             | No                                          |
| WIN-001.6      | `/admin` is English-only                                                                                   | P3       | Deliberately deferred                                                  | —                                                                                    | None                            | No                                          |
| WIN-001.7      | Cheaper cold starts for catalogue search                                                                   | P3       | Deferred backlog (owner)                                               | #194                                                                                 | None                            | No                                          |
| WIN-001.8      | perf16: search at 16 concurrent under 250 ms                                                               | P3       | Deferred; growth target is an owner decision                           | #167                                                                                 | WIN-001.2                       | Yes: target                                 |
| WIN-001.9      | Shared Wine Intelligence & advanced recognition                                                            | P3       | Deferred, post-beta                                                    | #32                                                                                  | Release done                    | Yes: scope                                  |

## Task detail

### RAT-001.1 — Staging transactional e-mail (unblocks P4)

- **Status and evidence:**
  - Design is in #204 (`docs/AUTH-EMAIL.md`, risk R-AUTH-1 on that branch): staging's built-in Supabase sender refused
    the second test account. The proposal is a free transactional provider over SMTP, staging first.
  - Implementation, hosted configuration and acceptance: not started.
  - This session saw the earlier P4 blockers fixed by the owner on 2026-12-04 (`signup_disabled`, and the grants on
    `check_signup_allowed`/`pin_for_email`). The e-mail limit is #204's later finding; this session did not
    re-reproduce it.
- **Remaining:**
  1. Owner creates the provider account.
  2. Configure SMTP on the staging Supabase project only.
  3. Create the owner's test accounts through the allow-list.
  4. Record P4 as passed, in abstract terms only.
- **Dependencies:** INF (hosted staging). Shared file: `docs/AUTH-EMAIL.md` (in #204).
- **Risks:** credentials stay in hosted settings only, never in the repo. Production e-mail is a separate decision.
- **Acceptance:** two or more owner test accounts receive their code on staging, and the allow-list still refuses
  others.
- **Gate/rollback:** revert to the built-in sender in the staging settings.
- **Owner approval:** yes (account, hosted change). Complexity S. **P1**: every S2 and community step needs staging
  accounts. Last verified: #204 text, 2026-12-16.

### RAT-001.2 — Bring #204 up to date with main and merge

- **Status and evidence:**
  - #204 is open; GitHub reports it "dirty", with conflicts.
  - It touches `ACTIVATION.md`, `C5-OWNER-CHECKLIST.md` and `OWNER-ACCEPTANCE.md`, which #216, #217 and #221 have since
    changed on main, plus `registry.ts`, which is at 1.24.0 on main.
  - Content:
    - S1/S2/S3 written into every doc;
    - one order: staging → controlled beta → evaluation → activation;
    - P4 pre-checks;
    - the S1 results (scanner specs green with every switch on, synthetic bench, `verify-api-closed.sql` 22/23);
    - `docs/AUTH-EMAIL.md` and R-AUTH-1.
- **Remaining:**
  1. The owning session (branch `claude/project-thread-04rmz0`) merges main in. Do not push to it from another session.
  2. Re-run the architecture steps of CLAUDE.md for its register change (R-AUTH-1).
  3. Add the #223 lines (RAT-001.3) in the same PR, or straight after it.
  4. Re-check that no production figures were re-introduced (#217).
  5. Owner merges.
- **Risks:** a stale merge could reintroduce the wording #217 removed, or the record #216 superseded.
- **Acceptance:** CI green; architecture test green; `pnpm format:check`.
- **Owner approval:** merge. Complexity S–M. **P1**: it is the single source of the scanner and community order.
- Last verified: GitHub API, 2026-12-16.

### RAT-001.3 — CI-profile line in four activation checklists (#223)

- **Status:** open. Owner rule of 2026-12-14 (PROD-EQUIVALENT-CI.md §3.4).
- **Line to add, verbatim:** "E2E_PRODUCTION_PROFILE updated in the same change (PROD-EQUIVALENT-CI.md §3.4), and a CI
  run by hand with `profile: approved` is green."
- **Where it goes:**
  - `docs/sprints/ratings/ACTIVATION.md`
  - `docs/sprints/ratings/C5-OWNER-CHECKLIST.md`
  - `docs/sprints/wine-intelligence-mega/RELEASE_CHECKLIST.md`

  These three wait for #204, which edits them. `docs/sprints/scanner-2/RELEASE.md` belongs to SCN (#198).

- **Acceptance:** each file names the step before its switch change.
- Complexity S. **P1**: every later switch change in this workstream depends on it.

### RAT-001.4 — "features: on" e2e failures

- **Status and evidence:**
  - The CI mode run by hand with "features: on" (server 3101) fails about 14 default-behaviour tests: Tonight's
    "nothing fits" and "Take this bottle", reservation notes, Sommelier answers without AI, and two closed-gate tests.
  - The same set failed before #192 (`c3b5c14`).
  - The last run, on main on 2026-12-10, also failed one ratings test on desktop.
  - No later manual run with that mode was found (Actions list, 2026-12-16).
  - Nightly CI on main, including the production-equivalent profile, has been green since 2026-12-07, so production's
    current combination is not affected.
- **Remaining:**
  1. Run the mode on current main by hand.
  2. Per failing test, classify: expected under a closed gate, a test that assumes default switches, or a real defect.
  3. Fix tests or code, or document each one.
  4. Update the RELEASE.md section and the list of switches "not shown to be safe to activate".
- **Dependencies:** CIQ (shards, #222), SOI (Sommelier `fallback`/`check`/`menu`), SCN (`scan_resolver`, `purchase_intel`).
- **Risks:** while unexplained, activating `scan_resolver`, the community switches, `purchase_intel`, the Sommelier
  parts `fallback`/`check`/`menu`, `all` or any Sommelier 3.0 switch is not shown safe.
- **Acceptance:** every failure explained in writing or fixed; a green run, or the remaining failures justified one by
  one.
- **Owner approval:** none for diagnosis; a CI run by hand costs no paid API calls. Merging a fix needs owner merge.
- Complexity M–L. **P1**: it gates C5a and C7. Last verified: RELEASE.md on main and the Actions run list, 2026-12-16.

### RAT-001.5 — S2: staging real-label acceptance

- **Status:** not started. Procedure in `C5-OWNER-CHECKLIST.md` §1–5 and `OWNER-ACCEPTANCE.md` §B, rows B1–B4.
- **What it involves:**
  - 30–50 consented photos, git-ignored and never committed.
  - iPhone checklist steps 1–13 and 15, **never 14**: once with `scan_resolver`, once with both switches, on the
    staging Preview.
  - Batches of 5, 10 and 20 bottles.
- **Acceptance:**
  - wrong automatic identifications **0**; wrong vintages **0**;
  - a near twin is never shown as "We found it" or as a single record;
  - offline, blurry or unknown labels create nothing;
  - p50/p95 no worse than the previous period;
  - `pnpm scan:bench` (no paid calls) is optional;
  - `pnpm scan:eval` is paid and needs owner approval.
- **Dependencies:** RAT-001.1 (accounts), RAT-001.4. The staging Preview environment was prepared on 2026-12-04 and
  its state is UNVERIFIED now.
- **Owner approval:** the owner performs it. Complexity M (owner time). **P2**: desired functionality, not a launch
  blocker, because the current scanner works without it.

### RAT-001.6 — S3: controlled production beta and evaluation

- **Status:** built and merged in #197, off.
- **Remaining:**
  1. Owner GO.
  2. Set `CELLR_SCAN_BETA` and `CELLR_SCAN_BETA_USER_IDS` (names only here).
  3. Update the CI profile (RAT-001.3).
  4. Collect ≥50 real scans, with telemetry and a fair comparison.
  5. Write the evaluation.
- **Rollback:** unset the beta variable and redeploy; the beta fails closed. Complexity M. **P2**.

### RAT-001.7 — C5a / C5b production activation

- **Status:** migration `20261213000063` applied 2026-12-04 (additive and inert without the switch).
- **Order:**
  1. C5a: add `scan_resolver`, redeploy, iPhone steps 2, 9, 10 and 10b on production.
  2. Later, C5b: `scan_record_text`, which is NAMED_ONLY and needs `scan_resolver`.
- **Rollback:** remove the name and redeploy; no data changes.
- **Owner approval:** a separate GO for each (OD-007). Complexity S each. **P2**.

### RAT-001.8 — Production figure left in OWNER-ACCEPTANCE §D

- **Evidence:** `docs/sprints/ratings/OWNER-ACCEPTANCE.md:143` still gives a production cold-start range and calls it
  "end to end". #203 established that the measured cold start was server side, and #217 removed such figures elsewhere,
  leaving this file to #204/#198.
- **Remaining:** replace it with the verdict only ("within the owner's limit; issue #194"). Best done in #204 to avoid
  another conflict.
- Complexity S. **P2** (public-repository rule in CLAUDE.md).

### RAT-001.9 — `PRODUCTION_DB_URL` repository secret

- The original sprint brief (2026-12-04) asked to verify that this GitHub repository secret was removed.
- This session could not list repository secret names on 2026-12-16 (Actions API refused through the session proxy), and
  no confirmed absence is recorded in the repository.
- Remaining: the owner, or INF with access, checks the repository's Actions secrets by name and records only "absent" or
  "present" (never a value). If present: the owner decides on removal and rotation.
- Complexity S. **P2** (security hygiene; owned with INF).

### RAT-002.1 — Disposition of #148

- **Evidence:**
  - #148's head `388d76e2` is an ancestor of the local integration branch `wi-final/community`, whose content was
    squash-merged as #192.
  - #148 carries the old `20261204000056_community_hardening.sql`; main carries `20261212000062_community_hardening.sql`,
    which has been applied.
  - MIGRATION-QUEUE.md asks for the comparison; the semantics were carried over and extended in #192's review fixes.
- **Remaining:** owner confirms #148 is superseded and closes it. Never apply its 0056 file. **Do not close it without
  the owner.**
- Complexity S. **P2**: an accidental merge would add a second hardening migration.

### RAT-002.2 — Form of the community's controlled phase

- The community gate is global (`community_is_open()`, `admin_community_open`); there is no per-person gate.
- The owner must choose between:
  - opening to everyone with a moderator for 72 h;
  - a staging-only rehearsal followed by full opening;
  - building a cohort gate (scope growth, not recommended before launch).
- Recorded as open in #204. OD-008. **P2**.

### RAT-002.3 — C2–C4 and the staging rehearsal

- **Steps:**
  1. C2: set an admin; check that `/admin/reviews` loads on a phone.
  2. C3: choose `CELLR_COMMUNITY_WEIGHT` (1–20) and `CELLR_EXTERNAL_WEIGHT_CAP` (10–500), or keep the defaults 5/50.
  3. C4: arrange a moderator for 72 h.
  4. Staging rehearsal no earlier than 24 h after the accounts exist.
- **Dependencies:** RAT-001.1, RAT-002.2. Complexity S (owner time). **P2**.

### RAT-002.4 — C7: open the community

- **Order:** the switch, then `admin_community_open(true, …)`. Then:
  - R7: publish with consent; only the display name is shown and the private note never appears;
  - R8: a link, bare domain or e-mail address is refused with the reason;
  - R9: report from a second account;
  - R10: hide as moderator; the author cannot undo the moderation.
- **Rollback:** `admin_community_open(false, …)` first, then remove the name and redeploy. Rehearse it on paper.
- **Dependencies:** RAT-002.3, RAT-001.3, RAT-001.4.
- **Owner approval:** explicit C7 GO. Complexity S. **P2**.

### RAT-002.5 / RAT-002.6 / RAT-002.7 — small follow-ups

- **RAT-002.5:**
  - 0062 spends the hourly publish allowance before the daily cap refuses.
  - A review that breaks a NOT VALID check could only be hard deleted; impossible today, because no reviews exist.
  - The independent review judged both negligible. Any change needs a new migration, number ≥0070 (0069 is #225's);
    0062 is immutable.
- **RAT-002.6:** `docs/sprints/ratings/DESIGN.md:160` says that before 0062 `/admin/reviews` showed "(wine unknown)".
  Migration 0053 already named the wine; fix the doc. The 0062 header comment stays (immutable).
- **RAT-002.7:** in #190's review, refused review requests also performed the household read. Re-check on current main
  before acting (UNVERIFIED).
- All three: complexity S, **P3**.

### WIN-001.1 / WIN-001.4 — Known UX items (no GitHub issue)

- **P2:**
  - the record page's eyebrow reads "From the catalogue";
  - the place line shows a raw country code;
  - no back control on `/about/ratings` and `/catalog` in the home-screen app (relevant to App Store readiness);
  - the Koopcheck "type manually" button does not wrap at 320 px.
- **P3:**
  - a skeleton flash before "no ratings";
  - the about text: it describes the community while that is off, and does not name CC0;
  - the CELLR score wording;
  - the NV-only vintages line;
  - the Koopcheck result's credit;
  - an own wine and its record are both listed in search.
- Coordinate with RED (redesign 2), which may restyle the same screens. Complexity S–M.

### WIN-001.2 — Representative load test before commercial launch

- Owner condition of 2026-12-07; no GitHub issue exists.
- Define the scenario (search, ratings, scanner), the target and the cost ceiling, and run it before a large commercial
  launch. It feeds WIN-001.8 (perf16).
- Cross-workstream: CST, APP, INF. **P2**.

### WIN-001.3 — `provider_scope` hard-code

- `apps/web/src/server/scans/repository.ts:111` maps every record hit to `provider_scope: "public"`, so the fail-closed
  scope filter in `packages/domain/src/record-text.ts` never removes anything.
- Today the RPC only returns public providers, so there is no leak. Defence in depth is lost, though, if the RPC changes.
- Fix: select and pass the real scope, and add a unit test. Complexity S. **P3**.

### WIN-001.5 to WIN-001.9 — deferred or tracked elsewhere

- **WIN-001.5:** load-sensitive unit timeouts (premium-look, ladder, sommelier-eval fallback/results-report). Related:
  #166, #222. Owned by CIQ.
- **WIN-001.6:** `/admin` English-only; deliberate.
- **WIN-001.7 (#194):** cold starts, backlog.
- **WIN-001.8 (#167):** perf16; the owner decides the growth target.
- **WIN-001.9 (#32):** post-beta.

All **P3**, deliberately deferred.

## Verified done in this workstream (closed, for reference)

Verified on main `96fdd277`, 2026-12-16:

- **Milestone 1:** live and closed (#203).
- **Migrations:** 0062 and 0063 on main, with their rows in `docs/MIGRATIONS.md`.
- **Fixes from #192's reviews:**
  - record credit on the scan review (`scan-review.tsx` imports `RecordCredit`);
  - the re-match colour twin (`rematch.ts` uses the offered record hit);
  - the qualifiers roble, joven, dulce and francia (`label-text.ts`);
  - the publish-API message for a refused link (`ratings/service.ts`);
  - `getActiveHousehold` embed unit tests;
  - route test for 401/429/500;
  - R-COM-1 wording about 0053;
  - `catalog_search_timing` documented in `log.ts`.
- **Six scanner e2e specs** marked "rerun on branch" after a contaminated sub-agent run (scan-records, scan-resolver,
  scan) are covered by the nightly e2e shards on main. All are green, including on 2026-12-16; that is with default
  switches only.

## Addendum: completeness check (2026-12-16)

A last pass over the whole session for knowledge not yet in this file.

**The combined owner test session is the vehicle for RAT-001.5 and RAT-002.3.** Its procedure is
`docs/sprints/ratings/OWNER-ACCEPTANCE.md` "The combined owner test session" (steps P1–P6, then sessions 1–4). Its state,
as last known:

| Step | Who                                                                                        | Last known state                                                                                                                                             |
| ---- | ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| P1   | Agent: the staging Preview build on branch `staging/sommelier`                             | Done 2026-12-04                                                                                                                                              |
| P2   | Owner: staging sign-in settings                                                            | The owner fixed the sign-up and grant blockers on 2026-12-04, without widening database rights (owner instruction). Hosted state UNVERIFIED since 2026-12-10 |
| P3   | Owner: the staging allow-list holds the two test addresses                                 | UNVERIFIED; at the last read not complete                                                                                                                    |
| P4   | Owner: both test accounts signed in                                                        | Blocked on staging e-mail (RAT-001.1)                                                                                                                        |
| P5   | Agent, read-only: isolation check, then the branch's `CELLR_ADMIN_USER_IDS` and a redeploy | Not started. It needs the owner's GO, because it changes a hosted variable on the staging branch                                                             |
| P6   | Owner: consented photos, git-ignored                                                       | Not started                                                                                                                                                  |

**Staging Preview configuration (names only; branch-scoped to `staging/sommelier`):**

- `CELLR_FEATURES` is set to production's list for pass A. Pass B adds `scan_resolver,scan_record_text`.
- `CELLR_SCAN_ALLOWANCE_FREE` is raised for that branch only (owner decision of 2026-12-04, documented in
  `OWNER-ACCEPTANCE.md`); production keeps its default.
- `SUPABASE_SERVICE_ROLE_KEY` points at the staging project.
- X-Wines is `public` on **staging only**, with production's verified rights mirrored (owner option A of 2026-12-04).
- Only this branch's Preview uses the staging database; every other Preview uses production's (see #214, INF).

**Commitments made to the owner that the next agent inherits:**

- **During the scanner passes:**
  - watch staging AI usage, and report at once if the branch's AI budget runs out, because that would spoil pass A;
  - read each pass's logs within the hour, because Preview request logs are kept for one hour.
- **For each GO:** ask for C5a, C5b, the beta and C7 separately, each with its evidence.
- **Afterwards, on staging:**
  - return the branch's `CELLR_FEATURES` to production's list and redeploy;
  - close the staging community and check that it is closed;
  - write only counts and verdicts into the release record.
- **Phase D close conditions (owner, 2026-12-07):**
  - the stop criteria stay in force;
  - #194 stays backlog;
  - monitoring is an App Store readiness item;
  - load tests come before a large commercial launch (WIN-001.2).

**Switch rules that the activation steps rely on** (`packages/domain/src/features.ts`):

- `scan_record_text`, `catalog_ratings`, `community_reviews`, `sommelier_interactive` and the `sommelier_*` parts are
  NAMED_ONLY: `all` never turns them on.
- `scan_record_text` needs `scan_resolver`.
- `community_reviews` needs `catalog_ratings`.

**Closed coordination:** with Smart Cellar 3D about #202 and #130. #202 merged on 2026-12-10 and #130 is on main.
Nothing remains open between the workstreams except the migration numbering.

**Standing owner instructions to carry over:**

- No production change without an explicit GO.
- Do not read secret environment variables. The one-time permission to read production's `CELLR_FEATURES` has been
  used.
- No synthetic results instead of real-label validation.
- No widening of database rights without justification; the allow-list stays.
- The scanner beta stays off until staging acceptance passes and the owner gives a GO.

**Local and scratch state:** nothing is outside GitHub that a successor needs. The scratchpad's Phase D observations
are deliberately not transferred, because the repository is public and the verdicts are already in `ACTIVATION.md`.

## Reconciliation

- **Conflicting status claims and preferred source:**
  - **Sommelier Interactive activation of 2026-12-04:**
    - #203 recorded it as "not shown to have been authorised beforehand".
    - #216 (2026-12-13) records the owner's statement that a GO was given beforehand but not recorded.
    - **Preferred: #216.**
  - **MASTER-BACKLOG RAT-001** calls #203 an "open docs PR". It was merged on 2026-12-10.
  - **WIN-001's seed references #204**, which belongs to RAT (RAT-001.2).
  - **`OWNER-ACCEPTANCE.md` §D's "end to end" cold-start label** contradicts #203's correction (server side). See
    RAT-001.8.
- **Duplicate or obsolete PR candidates (do not close):**
  - #148: superseded by #192 (RAT-002.1).
  - #126 (OCR lone vintage) overlaps #78; both belong to SCN.
- **Local-only work and transfer plan:**
  - **None.** Every local branch's commits reached main through squash merges: `wi-final/*` → #192,
    `scan-beta-cohort` → #197, `migrations-0063-session-prep` → #196, `eloquent-archimedes` → #203. Every file they
    added exists on main.
  - The four `.claude/worktrees/agent-*` checkouts each hold the same uncommitted formatter changes to three files
    (`offline.html`, `docs/spikes/README.md`, `otp.html`). They are not work: discard them with the worktrees.
  - Production observations from Phase D stayed in the session's scratchpad on purpose. They are not for this public
    repository and are not needed to continue.
- **Missing GitHub items (proposed, not created):**
  - RAT-001.4: "features: on" failures. Today only a RELEASE.md section, no issue.
  - WIN-001.1 / WIN-001.4: UX backlog.
  - WIN-001.2: load test.
  - RAT-001.8: production figure.
  - RAT-002.6 / WIN-001.3: small fixes, could share one issue.
- **Cross-workstream dependencies and proposed ownership:**
  - **SCN:** #198 (0064, rate limits; also gets the #223 line), #183, #126, #78, #193.
  - **CIQ:** #222, #166, the "features: on" CI mode.
  - **SOI:** Sommelier parts tied to RAT-001.4; the release criteria for `sommelier_interactive`, which is on in
    production.
  - **INF:** staging SMTP; Preview isolation (#214); the review of an external AI tool's write access to the hosting
    project (owner); the hosting configuration's stale comment on the switch (owner).
  - **BAK:** #161 (B1.2–B1.5, R-BAK-1).
  - **APP:** R-MON-3, session-independent monitoring, a readiness item.
  - **Governance:** R-GOV-1, production change governance; five points registered on 2026-12-10, with no sprint yet.
  - **CST:** #185, and Observability Plus cost (owner).
  - **RED:** WIN-001.1 / WIN-001.4.
- **Migration numbering:** this workstream has no pending migration. 0064–0069 are claimed (MIGRATION-QUEUE.md), so
  any future Wine Intelligence migration takes the next free number after the queue is reconciled, at least 0070.
- **Explicitly deferred or rejected, and why:**
  - #194, #167, #32, `/admin` English-only: owner backlog decisions.
  - A new 72 h watch: owner, 2026-12-07.
  - A feature-flag platform: owner, 2026-12-04.
  - Building monitoring now: owner, 2026-12-07; it is an APP readiness item.
- **Manual tests and actions only the owner can do:**
  - P4 accounts (after RAT-001.1);
  - S2 iPhone run with real photos;
  - C2 admin on a phone;
  - C3 weights; C4 moderator;
  - beta GO; C5a/C5b GO; C7 GO;
  - Observability Plus; B1.2–B1.5 (BAK); the perf16 target.

  Procedures: `OWNER-ACCEPTANCE.md` and `C5-OWNER-CHECKLIST.md`. Evidence is kept by the owner and recorded in the repo
  only in abstract terms.

## Submission summary

- **Counts:** 25 tasks (children only; the three parents are not counted):

  | Priority | Count |
  | -------- | ----- |
  | P0       | 0     |
  | P1       | 4     |
  | P2       | 11    |
  | P3       | 10    |

- **By category:**
  - **Hard blockers for any further Wine Intelligence activation:** RAT-001.1–RAT-001.4.
  - **Security check (owner or INF):** RAT-001.9.
  - **Desired functionality:** RAT-001.5–RAT-001.7, RAT-002.2–RAT-002.4, WIN-001.1, WIN-001.2.
  - **Optional improvements:** RAT-001.8, RAT-002.1, RAT-002.5–RAT-002.7, WIN-001.3–WIN-001.5.
  - **Deliberately deferred:** WIN-001.6–WIN-001.9.
  - No item here blocks the milestone 1 functionality already live.
- **New tasks not tracked before (not in the seed or a GitHub issue):**
  - RAT-001.4 as a task;
  - RAT-001.8;
  - RAT-001.9 (carried over from the original sprint brief, not verified);
  - RAT-002.6;
  - RAT-002.7;
  - WIN-001.1–WIN-001.5;
  - the #204 merge conflict (RAT-001.2).
- **Known omissions and access limits:**
  - No hosted state re-read for this handover (last: 2026-12-10, switch names 2026-12-07).
  - #204's S1 results and e-mail finding not reproduced.
  - RAT-002.7 not re-checked in code.
  - The 2026-12-10 "features: on" failure list is not re-run.
- **Completeness:** this session considers the handover complete for its scope. Not VALIDATED.
