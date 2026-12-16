# Workstream handover — Wine Intelligence final release (supplemental: release project, 2026-12-10 → 2026-12-16)

- Workstream ID / session ID: **WIN** (supplemental; overlaps **RAT**). Session slug: `release-project`. This file
  covers the project "Wine Intelligence Final Release Sprint" (its project chat and its thread "Merge PR 203 and close
  Phase D"), which continued the earlier Wine Intelligence / ratings release session. It does **not** replace
  [`wine-intelligence.md`](wine-intelligence.md) or [`ratings-community.md`](ratings-community.md); the coordinator
  reconciles them.
- Status: **SUBMITTED** (not VALIDATED).
- Verified on: 2026-12-16 (UTC).
- Main SHA: `96fdd2775de96e7eb3ce82c7e986ead67e4d3132`. Branches inspected: `claude/project-thread-04rmz0` (#204) at
  `ae8fcec1f3be3493188873b2ba84f4af270aa34b`; `claude/festive-tesla-m2tp25-community` (#148) at
  `388d76e2453670a30c1f6a97fe47570c9a6fb7e2`.
- Evidence and access limits:
  - GitHub: full read of PRs, issues, branches and docs; write access to this documentation branch only.
  - Conversation history: the full project chat and the one earlier thread (2026-12-10). The pre-project session that
    this project was created from was **not** readable here; its content is known only through the repository docs it
    produced (`docs/sprints/wine-intelligence-mega/`, `docs/sprints/ratings/`).
  - Hosted state: one read-only query on the **staging** database (2026-12-16; counts only, recorded abstractly
    below). Production, Vercel settings, Supabase dashboard settings (SMTP, rate limits, templates) and Resend were
    **not** read. Production `CELLR_FEATURES` is taken from the repository's records, not observed.
  - Local-only work: none. This cloud session's clone was clean; the earlier thread pushed all its work to #204.

## Scope and history

The project's goal: finish the Wine Intelligence release after milestone 1 (X-Wines catalogue, ratings, wine search
live in production) by completing the **scanner acceptance (C5)** and preparing the **community (milestone 2, C6/C7)**,
without scope expansion and without any production change without the owner's explicit GO.

Chronology (all dates 2026-12-10 unless stated; sources: project chat, the thread, PRs):

1. **#203 merged** (owner's GO; docs only: Phase D and milestone 1 closed, register 1.21.3) as `0fd92dc`; the
   production deployment checked healthy. **No new 72-hour watch** (owner). #202 (Smart Cellar 3D docs) was merged
   right after via the owner's account, not by this workstream.
2. The Smart Cellar 3D / Shared Racks workstream was told that #203 is on `main` and that it must **re-determine its
   rollback target immediately before each of its own releases**; explicitly not a GO for #202 follow-ups or #130.
3. **Owner-approved scanner acceptance strategy** (replaces the old "30–50 owner label photos"):
   - **S1** maximal automated validation (Claude);
   - **S2** the owner tests **5–10 representative real labels** on staging (pass A current scanner, pass B new);
   - **S3** at least **50 real scans** in a controlled production beta for **named testers**
     (`CELLR_SCAN_BETA` + `CELLR_SCAN_BETA_USER_IDS`, already in `apps/web/src/server/env.ts`, fails closed).
   - All safety and quality criteria stay (0 wrong identities, 0 wrong vintages; performance no worse).
4. **One order everywhere:** staging acceptance → controlled production beta (named testers) → evaluation → general
   activation. **C5a** (`scan_resolver`) and **C5b** (`scan_record_text`) keep separate GOs; **C7** its own GO.
5. **Community decision (owner, option C):** now only the staging rehearsal; _how_ the controlled production phase is
   limited is decided **after the scanner evaluation**. Rejected for now: a "soft beta" without code (C7 technically
   open for all, only testers invited) and building a per-person community gate (scope expansion).
6. **P4 pre-checks (read-only):** the 2026-12-04 staging sign-in failures had two causes (wrong service-role key on the
   staging branch → 401 on `check_signup_allowed`; sign-ups disabled → 422). Both fixed before 2026-12-10; staging
   rebuilt after the key change; staging code equals `main` for scanner, community and sign-in; staging migrations
   0001–0063.
7. **S1 done:** bench, staging function tests, `verify-api-closed.sql` 22/23 (as expected), e2e with every feature on:
   **all scanner specs pass** (scan-resolver, scan-records, scanner2\*). 17 non-scanner e2e failures in that profile
   were only partly analysed (Smart Cellar gates and a known contrast flake assume other switches off; Sommelier,
   Tonight and reserved specs **not** analysed). Out of scope for this workstream → TST.
8. **P4 attempted by the owner:** account A signed in (6-digit OTP works); account B got `429
over_email_send_rate_limit` from Supabase's built-in mailer (about 2/hour, organisation members only).
9. **Owner decision: Resend as SMTP sender**, Free plan, staging first, production only after GO, separate subdomains
   and domain-limited keys per environment. Plan in `docs/AUTH-EMAIL.md` (in #204), register risk **R-AUTH-1**
   (register 1.21.4 on #204). No app change needed (SMTP is a per-project Auth setting; OTP length 6 in app and
   staging).
10. Owner steps handed over (Resend account + 2FA, staging subdomain in EU, SPF/DKIM/MX, DMARC `p=none`, staging key,
    Supabase staging SMTP with 30 s interval, rate limit 30/h, then tell Claude). **No reply since 2026-12-10.** The
    thread "Merge PR 203 and close Phase D" is **blocked on the owner**: (a) the Resend/SMTP staging steps, (b) the
    GO to merge #204, (c) an unanswered question whether account A's five failed code attempts were the owner's own
    typos/old codes.
11. 2026-12-14 (outside this project): the owner's rule that **every production feature-flag change also updates the
    CI profile** (`E2E_PRODUCTION_PROFILE`, #221/#223); the owner commented on #204 asking for the checklist line.
    2026-12-13: #217 moved production values/observations out of public records.

Key documents: `docs/sprints/ratings/{ACTIVATION,OWNER-ACCEPTANCE,C5-OWNER-CHECKLIST}.md`,
`docs/sprints/wine-intelligence-mega/{RELEASE_CHECKLIST,FINAL_REPORT,UX_ACCEPTANCE}.md`, `docs/AUTH-EMAIL.md` (#204
only), `docs/BETA-OPERATIONS.md`, `docs/sprints/scanner-2/CLOSURE.md` §4, `sommelier-3-mega/STAGING_PREVIEW.md`.

## Current inventory

Class: **BLK** hard release blocker (for the named release step) · **WNT** wanted · **OPT** optional · **DEF**
deliberately deferred. Priority per template (P0–P3). Seed mapping: WIN-001 → WIN-116/117/119–121; RAT-001 →
WIN-101…106, 109; RAT-002 → WIN-107, 118.

| Stable task ID | Title                                                                         | Class | Priority | Status                                     | GitHub / code reference              | Dependencies                 | Owner approval                 |
| -------------- | ----------------------------------------------------------------------------- | ----- | -------- | ------------------------------------------ | ------------------------------------ | ---------------------------- | ------------------------------ |
| WIN-101        | Finish P4: Resend SMTP on staging, then account B signs in                    | BLK   | P1       | Open; owner action pending since 12-10     | #204 `docs/AUTH-EMAIL.md`            | None                         | Owner does hosted steps        |
| WIN-102        | P5: staging isolation check, staging admin id, redeploy                       | BLK   | P1       | Not started                                | `OWNER-ACCEPTANCE.md` P5             | WIN-101                      | Covered (staging, prior GO)    |
| WIN-103        | S2: owner's 5–10 real labels on staging, pass A/B                             | BLK   | P1       | Not started                                | `C5-OWNER-CHECKLIST.md` §0–§2        | WIN-101, WIN-102             | Owner performs                 |
| WIN-104        | Community rehearsal on staging (R7–R10 + rollback), ≥24 h after P4            | BLK   | P1       | Not started                                | `OWNER-ACCEPTANCE.md` session step 3 | WIN-101, WIN-102             | Owner performs                 |
| WIN-105        | S3: scanner beta in production for 3–10 named testers                         | BLK   | P1       | Mechanism on main, off                     | `env.ts` scan beta; C5 checklist §7  | WIN-103, WIN-109, WIN-110    | **Separate GO required**       |
| WIN-106        | Beta evaluation (≥50 scans), then C5a, then C5b                               | BLK   | P1       | Not started                                | `OWNER-ACCEPTANCE.md` §4; C5 §6      | WIN-105                      | **Separate GO each**           |
| WIN-107        | Community production phase design + C6/C7                                     | DEF   | P2       | Deferred by owner until after WIN-106      | `ACTIVATION.md` C6/C7                | WIN-104, WIN-106             | Decision + GO required         |
| WIN-108        | Production sign-in e-mail on Resend (own subdomain, key, limits)              | BLK   | P1       | Prepared in docs, not done                 | `docs/AUTH-EMAIL.md`; R-AUTH-1       | WIN-101 proven               | **GO required**                |
| WIN-109        | Bring #204 up to date: conflict, register, public-record review, merge        | BLK   | P1       | Open, **conflicting** with main            | #204                                 | None                         | **Merge GO required**          |
| WIN-110        | Add CI-profile line to ratings + WI checklists (#223)                         | BLK   | P1       | Open                                       | #223, #204                           | WIN-109                      | Docs only                      |
| WIN-111        | Correct stale Wine Intelligence docs (30–50 photos, R-27, header, ordering)   | WNT   | P2       | Open (not in #204)                         | `wine-intelligence-mega/*`           | WIN-109                      | Docs only                      |
| WIN-112        | Account A's five failed OTP attempts: confirm owner error or investigate      | WNT   | P2       | Question unanswered                        | none                                 | Owner answer                 | None                           |
| WIN-113        | 17 non-scanner e2e failures in the all-features profile                       | WNT   | P2       | Partly analysed; handed to TST             | #222, #193, #102, PROD-EQUIVALENT-CI | TST                          | None                           |
| WIN-114        | Session-independent production monitoring/alerting (R-MON-3), incl. auth mail | BLK   | P1       | Open (public launch)                       | registry R-MON-3, R-AUTH-1           | CST/APP                      | Decision required              |
| WIN-115        | Hard spending cap + alert at the AI provider                                  | BLK   | P1       | UNVERIFIED (owner-held)                    | WI `RELEASE_CHECKLIST.md` Part D     | None                         | Owner action                   |
| WIN-116        | Representative load test of catalogue search before commercial launch; perf16 | WNT   | P2       | Open                                       | #167, `PERF-LADDER.md`               | CST (compute cost)           | Decision (compute size/cost)   |
| WIN-117        | Catalogue search cold starts                                                  | OPT   | P3       | Backlog (owner: not a blocker)             | #194                                 | None                         | Platform options need decision |
| WIN-118        | #148 disposition (superseded by #192 / 0062)                                  | OPT   | P3       | Open PR, likely obsolete                   | #148, #192                           | None                         | Owner closes                   |
| WIN-119        | `purchase_intel` (Koopcheck catalogue comparison) activation                  | DEF   | P3       | Built, off in production (per repo docs)   | WI Part C; PROD-EQUIVALENT-CI        | WIN-110 rule                 | Decision + GO                  |
| WIN-120        | Advanced recognition / shared wine intelligence (post-beta)                   | DEF   | P3       | Planned, not started                       | #32, `docs/RECOGNITION-ROADMAP.md`   | WIN-106 data                 | Scope decision                 |
| WIN-121        | Further sources (LWIN/Liv-ex), rights e-mails, R-23 bounded "recent wines"    | DEF   | P3       | Not started / UNVERIFIED                   | `SOURCE_RIGHTS_REGISTER.md`, R-23    | Rights evidence              | Decision                       |
| WIN-122        | Proposed project schedules (daily PR/CI status; weekly read-only advisors)    | OPT   | P3       | Proposed 12-10, never confirmed or created | none                                 | None                         | Owner choice                   |
| WIN-123        | Resend follow-ups: Pro plan decision, DMARC `p=none` → `quarantine`           | OPT   | P3       | Not due                                    | `docs/AUTH-EMAIL.md` §A4, §C, §D     | WIN-108 + 2 weeks of reports | Owner (cost)                   |

## Task detail

### WIN-101 — Finish P4: Resend SMTP on staging, then account B signs in

- Status and evidence: design done (`docs/AUTH-EMAIL.md` on #204, pushed, not merged). Hosted configuration **not
  done or not proven**: read-only staging check 2026-12-16 shows the allow-list still holds two addresses, only one
  test account was created on 2026-12-10, and there has been **no sign-in after 2026-12-10**. Whether Resend/SMTP was
  configured since is UNVERIFIED (dashboard not readable from here).
- Already done: root causes of 2026-12-04 fixed; staging rebuilt after the key change; account A works with the
  6-digit OTP.
- Exact remaining actions: owner performs `AUTH-EMAIL.md` §A1–A5 and §B1–B5 **for staging only** (Resend Free with
  2FA; `auth-staging.<domain>` in EU; MX/SPF/DKIM; DMARC `p=none` once per organisational domain, keep an existing
  record; key `cellr-staging-smtp`, sending access, domain-limited; Supabase staging SMTP `smtp.resend.com:465`, user
  `resend`, 30 s interval; rate limit 30/h; templates show the code). Claude then confirms read-only in staging's
  Auth logs that `mail.send` uses the new sender. Owner signs in with account B (Safari, not the home-screen app,
  because the staging Preview has Vercel Authentication), creates household B, and reports the time.
- Dependencies / shared files: none in code. INF-002 (#215 synthetic review cellars, staging sign-in) touches the same
  staging sign-in path.
- Risks: without it no further staging acceptance is possible. Keys never in chat, files or the repo.
- Acceptance: a code arrives from the new sender for a non-organisation-member allow-listed address; Resend shows
  _Delivered_; staging has both test accounts and households.
- Owner approval: owner performs; staging only.
- Complexity: S. Priority P1: blocks every remaining acceptance step.
- Last verified: 2026-12-16, staging read-only + GitHub.

### WIN-102 — P5: staging isolation, admin id, redeploy

- Status: not started. Exact actions (Claude, staging only): verify staging's account count rose by two and
  production's did not (record abstractly only); set the staging branch's `CELLR_ADMIN_USER_IDS` to account A's
  staging id; redeploy; check `/admin` opens for account A only. Starts the 24-hour clock for WIN-104 (0062 lets an
  account publish/report only 24 h after creation).
- Acceptance: as in `OWNER-ACCEPTANCE.md` P5. Complexity S. P1. Approval: within the existing staging authorisation.

### WIN-103 — S2 scanner acceptance on staging

- Status: not started; S1 done (2026-12-10, see history 7).
- Exact actions: owner chooses 5–10 labels covering the dangerous cases (`C5-OWNER-CHECKLIST.md` §0–§1). Pass A with
  production's `CELLR_FEATURES` in household A; Claude adds `scan_resolver,scan_record_text` to the staging branch
  and redeploys; pass B in household B; one Bulk batch of 5 in pass B; owner reports start/end of each pass at once
  (Preview request logs last one hour). Claude reads per pass (§0 "What Claude reads") and watches staging
  `ai_usage` (budget $1/day, $5/month; ~ $0.01 for the whole S2). Afterwards the staging branch returns to
  production's list.
- Acceptance: B3 0 wrong identities and 0 wrong vintages; B4 indicative, no regression. Optional no-cost
  `pnpm scan:bench`; `pnpm scan:eval` is paid and needs owner approval.
- Privacy: photos, label text and per-scan notes stay on the owner's machine; only counts and verdicts go into the
  release record. Complexity M (owner time 30–45 min). P1 for C5.

### WIN-104 — Community rehearsal on staging

- Status: not started; owner-chosen scope (option C). At least 24 h after both accounts exist.
- Exact actions: Claude adds `community_reviews` to the staging branch, redeploys, `admin_community_open(true, …)` on
  **staging**; owner runs R7–R10 (publish with consent, link/domain/e-mail refused, report by account B, moderation
  hides and holds); rollback rehearsal (`admin_community_open(false, …)`, switch out, redeploy, publishing refused);
  Claude closes the staging community and verifies.
- Acceptance: R7–R10 and rollback pass. Complexity M. P1 for milestone 2 (not for C5).

### WIN-105 — S3 scanner beta (production, named testers)

- Status: code on `main` (`parseScanBeta` in `apps/web/src/server/env.ts`, covered by
  `e2e-production-profile.test.ts`); **off** in production (repo records).
- Exact actions: after S1+S2 pass, owner names 3–10 consenting testers and gives the GO; Claude sets
  `CELLR_SCAN_BETA=scan_resolver` and `CELLR_SCAN_BETA_USER_IDS`, **updates `E2E_PRODUCTION_PROFILE` and runs CI with
  `profile: approved`** (owner's 2026-12-14 rule; the owner sets the secret), redeploys, checks a non-tester's scan is
  unchanged. `scan_record_text` added later with its own GO. Daily readout and stop rule (§0).
- Rollback: remove the variable(s), redeploy; no data change.
- Risks: production change; tester user ids are personal data, never in the repo. Complexity S (setup) + calendar
  time. P1; **separate GO**.

### WIN-106 — Evaluation, C5a, C5b

- Exact actions: after ≥50 real scans and no stop rule: evaluation readout (B3, B4 against the production baseline of
  the same weeks); GO for **C5a** (`scan_resolver` in `CELLR_FEATURES`); after C5a runs cleanly (B7), GO for **C5b**
  (`scan_record_text`). Each with the CI-profile update (WIN-110). `REAL_LABEL_VALIDATION_PENDING` in the WI docs is
  lifted only by this evidence.
- Acceptance: `C5-OWNER-CHECKLIST.md` §4 and §6; `sprint-004c/IPHONE_CHECKLIST.md` 1–13 and 15 (never 14).
- Complexity M. P1 for scanner launch. Three separate GOs.

### WIN-107 — Community production phase + C6/C7 (deferred)

- Owner decision 2026-12-10: decide the controlled production phase after the scanner evaluation. Technical fact: the
  community has **no per-person gate** (global `community_reviews` switch + `admin_community_open`). Options on record:
  soft beta without code; a per-person gate (new scope); later decision (chosen). 0062 is in production since
  2026-12-04 (repo record).
- Remaining: owner decision; C6 (admin set, `/admin/reviews` loads); C7 with its own GO and the CI-profile update.
- Complexity: S (soft beta) to M/L (gate). P2 now (deferred).

### WIN-108 — Production sign-in e-mail on Resend

- Status: prepared (`AUTH-EMAIL.md`), not executed. Production sender, OTP length and rate limits **not readable
  here**; owner reads them first.
- Exact actions after GO: `auth.<domain>` in Resend, key `cellr-production-smtp` limited to it, Supabase production
  SMTP + rate limit 30/h, OTP length 6, delivery test on iPhone Mail and Gmail from a non-member address
  (`scanner-2/CLOSURE.md` §4 item 8). Free plan's 100/day is **shared** with staging; above ~60/day or 2,000/month
  decide on Pro ($20/month).
- Rollback: disable custom SMTP (falls back to built-in sender). P1 for public launch (APP). **GO required.**

### WIN-109 — Bring #204 up to date and merge

- Status: pushed, CI was green on 2026-12-10, **now `mergeable_state: dirty`**. A trial merge shows one conflict:
  `apps/web/src/server/system/registry.ts` (#204 sets `version` 1.21.4 / `reviewedOn` 2026-12-10; `main` is at
  1.24.0 / 2026-12-14). R-AUTH-1 itself merges cleanly in content.
- Exact actions: merge `main` into `claude/project-thread-04rmz0` (no force-push); resolve the register by keeping
  main's entries, adding R-AUTH-1 and the `docs/AUTH-EMAIL.md` source, bumping to the next version and today's
  `reviewedOn`; run the CLAUDE.md architecture steps (`pnpm architecture:inventory`, `architecture:impact`, the
  `src/server/system` tests) and `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test`.
- **Public-record review:** #204 adds staging observations with clock times (2026-12-04 15:08–15:39 UTC, 401/422
  details) to `OWNER-ACCEPTANCE.md` and a dated 429 in R-AUTH-1. #217 removed _production_ observations from public
  records; staging is not covered by that rule explicitly. Decide with the owner whether to keep or abstract them.
- Also fold in WIN-110. Then owner's merge GO.
- Complexity S. P1: the approved S1/S2/S3 procedure and the Resend plan exist only on this branch.

### WIN-110 — CI-profile line in the activation checklists (#223)

- Add verbatim to `docs/sprints/ratings/ACTIVATION.md`, `docs/sprints/ratings/C5-OWNER-CHECKLIST.md` and
  `docs/sprints/wine-intelligence-mega/RELEASE_CHECKLIST.md`: "E2E_PRODUCTION_PROFILE updated in the same change
  (PROD-EQUIVALENT-CI.md §3.4), and a CI run by hand with `profile: approved` is green." The fourth file
  (`scanner-2/RELEASE.md`) belongs to #198 (SCN). Close #223 only when all four have it. Also mention it in
  `OWNER-ACCEPTANCE.md` §4 and the scan-beta steps. Complexity S. P1 (precondition for every flag change above).

### WIN-111 — Stale Wine Intelligence documents (new; not tracked anywhere)

- `wine-intelligence-mega/FINAL_REPORT.md` §9/§11 still says "thirty to fifty real label photos" and "no external
  source shown"; superseded by S1/S2/S3 and by milestone 1 (X-Wines public since 2026-12-04).
- `wine-intelligence-mega/RELEASE_CHECKLIST.md`: header state dated 2026-11-18; Part C order (`wine_search` first)
  differs from the executed ratings order (`catalog_ratings` → `sources_panel` → source public → `wine_search`);
  Part D still lists **R-27** unchecked although it was decided by migration 0050 (`sprint-004c/ACTIVATION_PLAN.md`
  step 3); "any provider public" and "sending the X-Wines e-mail" unchecked although X-Wines is public.
- `FINAL_REPORT.md` §9 notes `docs/MIGRATIONS.md` §4's migration count is stale (owner's document).
- Action: a docs PR after #204 (to avoid conflicts) pointing to `ratings/ACTIVATION.md` as the record of truth.
  Complexity S. P2.

### WIN-112 — Five failed OTP attempts on account A

- The thread asked on 2026-12-10 whether these were old or mistyped codes; no answer. If not, investigate staging
  Auth logs (expired/reused codes, double requests within the 30-second countdown, template showing a different
  token). Complexity S. P2; becomes P1 if not owner error (sign-in reliability before beta).

### WIN-113 — Non-scanner e2e failures with every feature on

- 17 failures in the all-features run of 2026-12-10; partly explained (Smart Cellar gates and contrast flake assume
  other switches off). Sommelier, Tonight and reserved specs unanalysed. #221 since added a production-equivalent
  server (3105); re-run there before analysing. Owner: TST (#222, #193, #102). P2.

### WIN-114 — Session-independent monitoring and alerting (R-MON-3)

- Recorded at milestone 1 close as an App Store readiness item; R-AUTH-1 adds auth-mail delivery (bounces, 429,
  SMTP errors, quota). Currently reviews are manual (`BETA-OPERATIONS.md`). Owner: CST/APP; this workstream supplies
  the scanner-beta and auth-mail signals. P1 for public launch.

### WIN-115 — AI provider hard spending cap

- Owner action listed in `wine-intelligence-mega/RELEASE_CHECKLIST.md` Part D and `SECURITY_AND_PRIVACY.md` §4; the
  app budget fails open for five existing tasks when it cannot be checked. Status UNVERIFIED (owner-held). Needed
  before the scanner beta grows beyond named testers. Shared with CST. P1 for public launch.

### WIN-116 — Load test and perf16

- Milestone 1 close (2026-12-10): representative load tests before a large-scale commercial launch. #167: perf16
  (16 concurrent under 250 ms) not met; CPU-bound; options compute size, less work per search, fewer round trips
  (R-SRCH-2), safe caching. Each option measured with the same ladder. Compute is a cost decision (CST). P2.

### WIN-117 — Cold starts (#194)

- Owner decision 2026-12-04: backlog, not a blocker. Cheapest first: log `cold: true`, move JWKS/client set-up to
  instance start, reduce bundle; platform options are a cost decision. P3.

### WIN-118 — #148 disposition

- #148 (community hardening, migration renamed to 0056 on its branch, last updated 2026-11-28) is functionally
  superseded on `main` by #192 (`c3b5c14`, migration `20261212000062_community_hardening.sql`: same text filter,
  24-hour account threshold, 40/day cap, `community_reviews_no_links_v2`) and by `CELLR_COMMUNITY_WEIGHT` /
  `CELLR_EXTERNAL_WEIGHT_CAP` already in `env.ts` and `rating-score.ts`. Its 0056 must never be applied. Proposal:
  owner closes it as superseded after a final diff for anything not carried over. **Do not close during intake.** P3.

### WIN-119 — `purchase_intel` (deferred)

- Built (WI-04), conditional GO in WI-08, but per `PROD-EQUIVALENT-CI.md` **not** in production's combination. No
  activation decision on record in this project. Needs its own GO + CI profile. P3.

### WIN-120 — Advanced recognition (#32, deferred)

- Post-beta by design: starts only after real scan data (WIN-106). Scope A–F in #32 / `RECOGNITION-ROADMAP.md`.
  Overlaps SCN-002/003. P3.

### WIN-121 — Further sources and R-23 (deferred)

- LWIN/Liv-ex: real file layout unknown, adapter refuses other files, rights (attribution, AI use clause) unresolved;
  e-mail drafts in `wine-intelligence-mega/emails/` — whether Liv-ex was sent is UNVERIFIED. R-23 bounded "recent
  wines" endpoint (replace full `GET /api/v1/wines` download): UNVERIFIED whether still needed after WI-02/03. P3.

### WIN-122 — Project schedules (optional)

- Proposed when the project was set up (daily 09:00 PR/CI status; weekly Monday read-only Supabase advisors and
  production errors summary). Never confirmed or created. P3; owner choice.

### WIN-123 — Resend follow-ups (optional)

- Raise DMARC to `p=quarantine` after two weeks of clean reports; decide Pro before volume passes ~60/day. P3.

## Reconciliation

- **Conflicting status claims:**
  - Old "30–50 owner photos" (WI `FINAL_REPORT.md`, D9) vs approved S1/S2/S3: S1/S2/S3 wins (owner, 2026-12-04 and
    2026-12-10); `main` still carries the old wording in places because #204 is unmerged (WIN-109, WIN-111).
  - WI `RELEASE_CHECKLIST.md` (R-27 open, no provider public) vs `ratings/ACTIVATION.md` (R-27 decided via 0050,
    X-Wines public): `ratings/ACTIVATION.md` and the release record are the source of truth.
  - Master backlog RAT-001 says "#204 open docs PR": true, but it is now conflicting and also carries
    `docs/AUTH-EMAIL.md` and R-AUTH-1 (an auth/infra item, not only ratings).
  - Project memory says staging P4 "OTP works, account B 429": still accurate; no later progress observed.
- **Duplicate or obsolete PR candidates (do not close):** #148 (superseded by #192/0062). #203 and #192 are merged.
- **Local-only work:** none known. All of this workstream's work is on #204's branch (6 commits, `e6deb86` … `ae8fcec`).
- **Missing GitHub items (proposals, not created):** WIN-111 (stale WI docs), WIN-112 (OTP failures, if not owner
  error), WIN-101/108 (Resend staging/production as an issue, so it does not live only in #204 and chat), WIN-107
  (community production-phase decision), WIN-115 (AI spending cap evidence).
- **Cross-workstream dependencies and proposed ownership:**
  - SCN: #198 (rate limits, 0064) and `scanner-2/RELEASE.md` (#223's fourth file); #183 enrichment/device findings;
    beta readout uses the same `/admin/ai` routes. SCN owns scanner code; this workstream owns the C5 acceptance.
  - RAT: this file covers RAT-001's acceptance and RAT-002's disposition; coordinator decides the primary file.
  - INF: #215/#214 touch staging sign-in and preview isolation (the staging Preview with its own database is a
    precondition for WIN-103/104); R-GOV-1 (configuration change by an external tool, 2026-12-04) is a governance item.
  - TST: WIN-113; #221/#223 CI profile.
  - CST/APP: WIN-114, WIN-115, WIN-116, Resend costs, R-MON-3.
  - SC3: told on 2026-12-10 to re-determine its rollback target before each release; no further dependency.
  - BAK: #161 (R-BAK-1, B1.2–B1.5 and hosted restore rehearsal) stays open from milestone 1. Read-only observation
    2026-12-16: a temporary validation project (created 2026-12-10) exists in the owner's Supabase organisation; its
    workstream and running cost are UNVERIFIED here — owner/BAK to confirm.
- **Explicitly deferred/rejected:** community soft beta and per-person gate (deferred, WIN-107); a new 72-hour watch
  (rejected by owner for milestone 1); the old 30–50 photo set (replaced); further development sprints or new
  infrastructure during acceptance (owner: no scope expansion).
- **Manual owner-only actions (in order):** WIN-101 Resend/SMTP staging + account B sign-in → (Claude WIN-102) →
  WIN-103 S2 → WIN-104 community rehearsal (≥24 h after P4) → name 3–10 consenting testers + GO for WIN-105 (and set
  `E2E_PRODUCTION_PROFILE`) → GOs for evaluation, C5a, C5b → community decision (WIN-107) → GO for WIN-108. Plus:
  answer WIN-112; merge GO for #204; confirm WIN-115. Evidence stays with the owner; only verdicts and counts go into
  `ratings/ACTIVATION.md`'s release record.

## Submission summary

- **Counts by class:** hard blockers **BLK 11** (WIN-101–106, 108–110, 114, 115) · wanted **WNT 4** (WIN-111, 112,
  113, 116) · optional **OPT 4** (WIN-117, 118, 122, 123) · deferred **DEF 4** (WIN-107, 119, 120, 121). Total 23.
- **By priority:** P0 0 · P1 11 · P2 5 (WIN-107, 111, 112, 113, 116) · P3 7 (WIN-117–123).
- **New tasks not previously tracked in GitHub:** WIN-109 conflict state of #204; WIN-111 stale WI docs; WIN-112
  OTP failures; WIN-122 unconfirmed schedules; the BAK temp-project cost question; the public-record review of
  staging observations in #204.
- **Known omissions:** the pre-project session's raw conversation was not accessible; Supabase dashboard settings,
  Resend and Vercel environment variables were not read; production was not queried.
- The session considers this handover complete for this project's scope. Not VALIDATED.
