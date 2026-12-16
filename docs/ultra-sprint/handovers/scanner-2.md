# Workstream handover — Scanner 2.0

- Workstream ID / session ID: SCN / the Scanner 2.0 session that built and released Mega Sprint A–A.3 (#182, #186) and
  the rate-limit improvement (#198). Branch of that session: `claude/beautiful-hamilton-8co2ds`.
- Status: SUBMITTED
- Verified on (UTC/date): 2026-12-16
- Main SHA / branch SHAs inspected: main `96fdd27` (after #230); #198 head `67ea615` (merge of main `1dcd283` into
  `c41bb34`); migration checkout candidate `c41bb34`; #126, #116 heads read through GitHub only.
- Evidence and access limits (including local-only state):
  - Read: the full history of this session (2026-12-01 → 2026-12-16), current main, the #198 branch, GitHub PRs and
    issues #78, #116, #126, #161, #182–#186, #193, #198, #199, #208, #214, #223, and `docs/sprints/scanner-2/*`.
  - Hosted state, read-only, abstract only: the migration history of staging and production both end at `0063`.
    Neither has `0064` or `0065` (checked 2026-12-16). Production observations (counts, costs, timings, users) from
    earlier checks are kept with the owner and are deliberately **not** in this file.
  - Not verified here: hosted Vercel settings beyond variable _names_ (checked 2026-12-05), physical devices, Safari,
    Android, anything after 2026-12-16.
  - Local-only state: see [Reconciliation › Local-only work](#reconciliation). No unpushed feature commits exist.

## Scope and history

Scanner 2.0 turned the scanner into a two-mode (Single, Bulk) import flow with server batch sessions, once-only adds,
recovery, bottle-photo roles and a batch profile queue. Sprint records: `docs/sprints/scanner-2/` — `REPORT.md` (A),
`REPORT-A1.md` (hardening), `REPORT-A2.md` (release readiness), `ACCEPTANCE.md`, `DEVICE-ACCEPTANCE.md`,
`RELEASE.md` (runbook and rollback), `ENRICHMENT.md`, `PHOTOGRAPHY-LIFECYCLE.md`, `ENTITLEMENTS-AND-COSTS.md`,
`CLOSURE.md` (formal acceptance).

| Date       | Step                                                                                                                                          | Evidence                                    |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| 2026-12-01 | Mega Sprint A built (draft #182)                                                                                                              | `REPORT.md`                                 |
| 2026-12-02 | A.1 hardening (enrichment queue, quantities, cross-tab, photo roles, placement)                                                               | `REPORT-A1.md`                              |
| 2026-12-03 | A.2 release readiness; 0060/0061 applied on staging by the owner                                                                              | `REPORT-A2.md`, `RELEASE.md`                |
| 2026-12-03 | Owner chose production-first acceptance (the staging preview could not sign in); #182 merged (`a7baf11`); 0060/0061 in production             | `CLOSURE.md` §1–2                           |
| 2026-12-03 | Formal acceptance; backlog in #183 (scanner), #184 (infra/security), #185 (product/economics); #186 merged (docs)                             | `CLOSURE.md`, #183–#186                     |
| 2026-12-04 | L2 (first `scan-sessions-purge` run) verified and ticked                                                                                      | #183 comment                                |
| 2026-12-04 | A test user hit a limit while digitising about 50 wines → rate-limit improvement, #198                                                        | #198                                        |
| 2026-12-05 | Owner approved 200 readings / 500 uploads per hour, asked for refusal give-back, isolated E2E, env check, purge backlog (#199), cost exposure | #198, #199, `ENTITLEMENTS-AND-COSTS.md` §13 |
| 2026-12-13 | Owner decision **option 1**: keep 0064 and apply it **before 0065–0068 on every database**; main merged into #198 without force push          | #198, `docs/MIGRATIONS.md` (branch)         |

**Decisions and rejected alternatives that must survive the handover**

- The limits are **technical safety limits**, the same for every plan. Commercial Free/Premium allowances are a
  separate, later decision (#185, OD-007). `CELLR_BULK_SCAN` and `CELLR_SCAN_ALLOWANCE_*` stay unset in production;
  Bulk stays open to all test users.
- A scan refused by the hourly limit or by the AI budget does **not** use one of the 3 readings per photo. The reading
  is settled as `void` on the server (owner requirement of 2026-12-05). Abuse protection is kept: each retry is a new
  upload, counted under the upload limit.
- Migration order 0064 → 0065 → 0066 → 0067 → 0068. **Rejected:** renumbering 0064 after 0068 (option 2 of 2026-12-13).
  `--include-all` and `migration repair` are forbidden.
- Production-first acceptance of Scanner 2.0 was a conscious owner choice for the controlled test phase. It is not a
  precedent for the public launch.
- Mega Sprint B (Smart Scan, Wine Menu Scan, Wine Shelf Scan, Cellar Recognition) has **not** started. It needs the
  owner's explicit instruction.

## Current inventory

Status dimensions: B = built, P = pushed, R = reviewed, M = merged, D = deployed, Mi = migrated, Ac = activated,
OA = owner-accepted.

| Stable task ID | Title                                                                                                                            | Priority      | Status                                                                     | GitHub / code reference                                        | Dependencies                                | Owner approval                                 |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------- | ------------- | -------------------------------------------------------------------------- | -------------------------------------------------------------- | ------------------------------------------- | ---------------------------------------------- |
| SCN-001        | Scanner rate limits (parent)                                                                                                     | P1            | B, P, R; not M                                                             | #198                                                           | —                                           | Limits approved 2026-12-05                     |
| SCN-001a       | Bring #198 up to date with main (conflict in `registry.ts` only) and re-verify                                                   | P1            | Needed again: main moved after `67ea615`                                   | #198                                                           | Main                                        | Not needed for the update; needed for merge    |
| SCN-001b       | Merge #198                                                                                                                       | P1            | GO given 2026-12-13 on `67ea615`; not merged                               | #198                                                           | SCN-001a                                    | **Required** (explicit)                        |
| SCN-001c       | Apply 0064 on staging, then verify read-only                                                                                     | P1            | Not applied (staging ends at 0063)                                         | `supabase/migrations/20261214000064_rate_limit_visibility.sql` | Owner runs the CLI; must precede 0065       | Order approved; owner executes                 |
| SCN-001d       | Apply 0064 on production, then verify read-only                                                                                  | P1            | Not applied (production ends at 0063)                                      | same                                                           | SCN-001c                                    | **Required** (separate)                        |
| SCN-001e       | Tell the Smart Cellar 3D / Privacy Recovery Ledger session when 0064 is verified on each database                                | P1            | Promised, not yet due                                                      | Cross-session                                                  | SCN-001c, SCN-001d                          | —                                              |
| SCN-001f       | Add the CI-profile line to `scanner-2/RELEASE.md` activation checklist                                                           | P2            | Requested on #198 (2026-12-14), not done                                   | #198 comment, #223                                             | SCN-001a or right after merge               | None                                           |
| SCN-001g       | Shared translation budget after #198 (nl 62,686 of 64,000 B)                                                                     | P2            | Coordination only                                                          | `apps/web/src/i18n/client-messages.ts`, #143, #208             | Merge order of #198/#143/#208               | Budget raise is an owner decision              |
| SCN-001h       | Review nits on #198 (comment, wording, import)                                                                                   | P3            | Open, deliberately not pushed                                              | #198                                                           | SCN-001a                                    | None                                           |
| SCN-001i       | Post-merge monitoring of the limits (Admin › AI › per-person limits)                                                             | P2            | Not started (not merged)                                                   | `app/admin/ai/page.tsx`                                        | SCN-001b (+001d for usage)                  | None                                           |
| SCN-004        | Scheduled purge of `private.rate_events` (48 h retention)                                                                        | P2            | Proposed only                                                              | #199                                                           | SCN-001 merged; migration after 0068        | Migration approval required                    |
| SCN-002        | Scanner enrichment / device acceptance (parent)                                                                                  | P1            | Open                                                                       | #183                                                           | —                                           | —                                              |
| SCN-002a       | M1: automatic AI profiles of a batch stop early (likely backgrounding)                                                           | P1            | Not started; cause not proven                                              | #183, `features/scan/enrichment.ts`, `use-enrichment.ts`       | CST (cost), #185 shared-profile rule        | Approach decision (client vs server) advisable |
| SCN-002b       | M2: physical acceptance (exact rack spot, 3D after a scan, Safari/PWA, Android)                                                  | P1            | Not done; emulation only                                                   | #183, `DEVICE-ACCEPTANCE.md`                                   | APP, SC3; ideally working staging (INF-002) | Owner-only execution                           |
| SCN-002c       | L1: completion summary undercounts a late photo                                                                                  | P3            | Open                                                                       | #183, `REPORT-A2.md` §6                                        | —                                           | None                                           |
| SCN-002d       | L2: first `scan-sessions-purge` run                                                                                              | —             | **Done** 2026-12-04                                                        | #183 (ticked)                                                  | —                                           | —                                              |
| SCN-002e       | L3: two bottles of one wine added separately — real or a merge by recognition?                                                   | P2            | Owner question open                                                        | #183                                                           | Test user                                   | Owner action                                   |
| SCN-002f       | L4: a batch left open with photos read — intentional?                                                                            | P3            | Owner question open (that batch has since expired)                         | #183                                                           | Test user                                   | Owner action                                   |
| SCN-002g       | Open low review findings from A.1/A.2                                                                                            | P3            | Open, documented                                                           | `REPORT-A1.md` §12, `REPORT-A2.md` §6                          | —                                           | None                                           |
| SCN-002h       | No rate limit on `/bottles/lookup`, `/scan-sessions/:id/items`, `PATCH …/insight` (B3)                                           | P2            | Open                                                                       | `REPORT-A1.md` §12                                             | SCN-001 (limiter conventions)               | None                                           |
| SCN-002i       | UX follow-ups noted during A.1/A.2, never built                                                                                  | P3            | Ideas, not in GitHub                                                       | `REPORT-A1.md` §13–14, `REPORT-A2.md`                          | RED (Redesign ownership of UI)              | Product choice                                 |
| SCN-003        | OCR vintage and scanner tests (parent)                                                                                           | P2            | Other sessions' work; observed only                                        | #126, #78, #116, #193                                          | TST                                         | —                                              |
| SCN-003a       | #126 lone-vintage OCR fix: rebase, re-verify, decide                                                                             | P2            | Open PR since 2026-11-23; not touched by this session                      | #126, #78                                                      | Scanner code moved a lot since              | Merge approval                                 |
| SCN-003b       | #116 alert naming in e2e                                                                                                         | P3            | Open PR since 2026-11-22                                                   | #116                                                           | TST                                         | Merge approval                                 |
| SCN-003c       | Scanner flakes (#193) plus two new contrast-audit flakes seen 2026-12-13                                                         | P2            | Registered (#193); new ones not in GitHub                                  | #193                                                           | TST                                         | None                                           |
| SCN-005        | Product decisions that keep scanning free (Premium gate, intro batches, allowances, auto paid 2D, raw-photo retention)           | P1 (decision) | Deferred by owner; built and off                                           | #185, `ENTITLEMENTS-AND-COSTS.md`                              | CST-001, APP-001                            | **Owner decision** before public launch        |
| SCN-006        | Confirm the A.1 choices made without prior approval                                                                              | P3            | Implicitly accepted by the merge of #182; explicit confirmation UNVERIFIED | `REPORT-A1.md`, this file                                      | —                                           | Owner confirmation                             |
| SCN-007        | Mega Sprint B — Smart Scan preparation                                                                                           | Deferred      | Not started, by instruction                                                | `REPORT.md` §15                                                | SCN-005 (cost model)                        | **Owner instruction required**                 |
| SCN-008        | Infra items found by this workstream (staging credentials, preview isolation, DB function, Storage backup, WebKit/System Health) | P1            | Owned elsewhere                                                            | #184, #161, #214, #215                                         | INF, BAK, TST, CST                          | —                                              |

Counts by priority are in the [Submission summary](#submission-summary).

## Task detail

### SCN-001 — Scanner rate limits (#198)

- Status and evidence: built, pushed, independently reviewed (three reviews), **not merged**, not deployed, migration
  not applied, nothing to activate (no flag). The PR head `67ea615` was green on 2026-12-13:
  - local format, lint, typecheck and all unit tests;
  - `db:test` 2149/0, `db:types:check` clean, `db:test:refusals` (all five steps), register tests 27/27;
  - the full CI dispatch on `67ea615`, all 24 jobs, including all E2E and 3D shards;
  - local scanner E2E on phone and desktop: 327 passed, 13 skipped, 2 flaky (see SCN-003c), 0 failed.

  GitHub now reports #198 as **not mergeable (dirty)**. A trial merge against main `96fdd27` conflicts only in
  `apps/web/src/server/system/registry.ts`.

- Already done:
  - Readings 40 → 200 and uploads 60 → 500 per person per hour. The upload limit is configurable through
    `CELLR_UPLOAD_LIMIT_PER_HOUR` (1–5000). Insights stay at 40, a batch stays at 20 photos, and the daily and monthly
    AI budgets are unchanged.
  - The message names the limit and the time to resume (`Retry-After`), and a batch item is paused, not failed. Batches
    and unfinished scans are kept.
  - Refused readings (by limit or by budget) are given back on the server as `void`.
  - Admin › AI shows a "per-person limits" section with the values, setting names and use in the last hour (the use
    needs 0064).
  - Cost exposure is documented in `ENTITLEMENTS-AND-COSTS.md` §13: AI scanning and profiles at most about
    $1.0–1.3 per person per hour, with the platform budget as the real ceiling. The purchase check shares the `scans`
    bucket, so it also went from 40 to 200.
  - The register has R-RL-1 and the edges; `ci.yml` has the "Refused scan readings under concurrency" step;
    `docs/MIGRATIONS.md` has the agreed order.
  - Read-only check (2026-12-05): no Vercel production variable overrides the new defaults (variable names only).
- Exact remaining actions: SCN-001a … SCN-001i below.
- Relevant commits: `105c3ef` (feature), `367a20f` (first review), `18ff071` (refusal give-back, E2E, concurrency
  script), `c41bb34` (second review), `67ea615` (merge of main `1dcd283`, with `limitMessage` added to `TO_ERRORS` in
  `client-messages.test.ts`).
- Files:
  - Server: `server/ratelimit/{service,repository}.ts`, `server/env.ts`, `server/http.ts`, `server/scans/service.ts`,
    `server/scan-sessions/service.ts`, `server/admin/service.ts`, `server/privileged/admin.ts`.
  - Client: `lib/api.ts`, `lib/limit-message.ts`, `features/scan/{queue.ts,scan-screen.tsx,bulk-workspace.tsx,scan-review.tsx,photo-invite.tsx,use-series.ts}`.
  - Domain: `packages/domain/src/admin.ts`.
  - Messages: `messages/{nl,en}.json` (`errors.limit.*`, `scan.series.pausedLimit`, `scan.unreadLimitHint`).
  - Tests and scripts: `scripts/db-scan-refusal-concurrency.sh`, `e2e/scanner2-limits.spec.ts`,
    `supabase/tests/99_rate_limit_visibility.test.sql`.
- Risks, privacy/security and cost impact:
  - About five times more scanning per person per hour is possible; the daily and monthly budgets cap the platform.
  - More rows are kept in `private.rate_events` (personal data: user id, bucket, time) until SCN-004 ships.
  - `admin_rate_limit_usage` is service role only and returns no user ids.
  - `rate_limit_retry_after` is security definer, has an empty `search_path`, and reads only the caller's own events.
- Acceptance criteria and validation: the PR checks plus a full CI dispatch with all E2E shards, all green on the final
  head; `pnpm db:test`, `pnpm db:types:check`, `pnpm db:test:refusals`; an independent review of the merge with main.
- Migration: `20261214000064_rate_limit_visibility.sql`, sha256 prefix `243ddf3c09cc878e`, byte-identical in `c41bb34`
  and `67ea615`.
  - It adds two functions and an index on `private.rate_events (at)`, created without `CONCURRENTLY`, so writes block
    briefly on a small table. No row changes.
  - It must be applied **before** `20261215000065` on each database.
  - The app works without it: the message says "within the hour", and the admin section shows the limits without their
    use.
- Feature gate and rollback: no flag. To roll back, revert the merge or use Vercel Instant Rollback; the migration is
  additive and can stay.
- Owner approval: the merge (SCN-001b), production 0064 (SCN-001d), and a budget raise if SCN-001g requires one.
- Complexity: M (remaining work S). Priority P1: it unblocks digitising a whole cellar and gates the migration queue
  (SC3/BAK/SOP).
- Last verified: 2026-12-16, GitHub API and a local `git merge-tree`.

### SCN-001a — Update #198 with main and re-verify

- Exact remaining actions:
  1. `git merge origin/main` into `claude/beautiful-hamilton-8co2ds`. No force push.
  2. Resolve `registry.ts`: take main's content, keep the branch's R-RL-1, its edges and env var, and set a new
     `version` and `reviewedOn`.
  3. `pnpm architecture:inventory`; commit the result.
  4. `pnpm architecture:impact`, `pnpm --filter @cellr/web exec vitest run src/server/system`.
  5. `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test`, `pnpm db:types:check`, `pnpm db:test`,
     `pnpm db:test:refusals`.
  6. Run `apps/web/src/i18n/client-messages.test.ts`. Redesign P3 ships only the namespaces a page names. The test
     covers that, and the budget check is in the same file.
  7. Confirm that 0064 is unchanged: `git diff --quiet c41bb34 -- supabase/migrations/20261214000064_rate_limit_visibility.sql`.
  8. Dispatch the full CI:
     `gh api -X POST repos/blockionaire/cellr/actions/workflows/ci.yml/dispatches -f ref=claude/beautiful-hamilton-8co2ds -f 'inputs[features]=off'`.
     Check that all jobs, including the E2E shards, are green.
  9. An independent review of the merge diff.
  10. Optionally do SCN-001f and SCN-001h in the same push.
- Acceptance: mergeable `clean`; all checks green; 0064 identical.
- Complexity S. Priority P1.

### SCN-001b — Merge #198

- Exact remaining actions: present GO/NO-GO with the evidence of SCN-001a; merge only after the owner's explicit
  approval (merge commit, as with #182/#186). A merge to main deploys production through Vercel. After the merge, check
  the production deployment is READY, runtime errors are absent, System Health is healthy.
- Note: merging does not require 0064 first, and 0064 does not require the merge first (the migration can come from
  the `c41bb34` checkout).
- Release restrictions known on 2026-12-13: none for this merge. X-Wines Phase D has ended. The scanner closure lists
  no open controlled test phase. Unrelated launch gates are SCN-008 and #214.
- Complexity S. Priority P1.

### SCN-001c / SCN-001d — Apply 0064 on staging, then production

- Status: owner received the exact commands on 2026-12-13; staging and production both still end at `0063`
  (2026-12-16).
- Safe migration checkout: commit `c41bb34`. It holds migrations 0001–0064 only, with no 0065. Its 0001–0063 are
  identical to main's, and `scripts/migration-audit/*` is identical too. Commands run on the owner's laptop, which holds
  the database password:
  ```bash
  git fetch origin
  git worktree add --detach ../cellr-0064 c41bb34
  cd ../cellr-0064 && pnpm install --frozen-lockfile
  ls supabase/migrations | tail -2          # last line must be ..._0064_rate_limit_visibility.sql, no 0065
  shasum -a 256 supabase/migrations/20261214000064_rate_limit_visibility.sql   # starts with 243ddf3c09cc878e
  pnpm exec supabase link --project-ref <staging-ref>
  pnpm exec supabase migration list --linked
  pnpm exec supabase db push --linked --dry-run --skip-vault     # must list ONLY 20261214000064_rate_limit_visibility.sql
  pnpm exec supabase db push --linked --skip-vault
  bash scripts/migration-audit/compare.sh --target "$DATABASE_URL" --accept scripts/migration-audit/staging-accepted.txt
  ```
  Before applying, check for a recent backup in the dashboard. For production, use the same steps with the production
  ref and `production-accepted.txt`, after a **separate** owner approval. If the dry run shows anything other than 0064,
  stop. Never use `--include-all` or `migration repair`.
- Verification afterwards (read-only):
  - the history shows 0064;
  - `public.rate_limit_retry_after(text,int,int)` is executable by authenticated, not by anon or public;
  - `public.admin_rate_limit_usage(int)` is executable by service_role only;
  - the index `rate_events_at_idx` exists;
  - the security advisor shows nothing new;
  - after the merge, the Admin › AI limits section shows use figures.
- Staging caveat: sign-in on staging is broken (#184, INF-002), so app-level staging tests are impossible. The
  verification is database-level only. The `staging/sommelier` preview scope sets `CELLR_SCAN_ALLOWANCE_FREE`, a
  staging-only override whose value was not read, so an app test there would not use the default 200.
- If anyone applies 0065+ first on a database, 0064 can no longer be applied there by `db push`. It would then need a
  new migration file with a version after the last one recorded (the content copied, the old file left untouched on
  main), decided by the owner.
- Complexity S each. Priority P1, because it gates SC3-002 / BAK-002 / SOP-001 in the dependency map.

### SCN-001e — Notify the Smart Cellar 3D / PRL session

- That session (Shared Racks, Privacy Recovery Ledger: #131, #132, #143, #208) has committed not to apply or propose
  0065–0068 until 0064 is verified on **staging and production**. It reported its own DB suite green with 0064 → 0067
  applied in order.
- Action: after each verification, send a short message saying which database holds 0064, so it can sequence 0065–0068.
  In the Ultra Sprint, the coordinator's migration queue replaces this cross-session message.

### SCN-001f — CI-profile line in the Scanner 2.0 activation checklist

- Source: the comment on #198 of 2026-12-14 and #223. Add to `docs/sprints/scanner-2/RELEASE.md`:
  > E2E_PRODUCTION_PROFILE updated in the same change (PROD-EQUIVALENT-CI.md §3.4), and a CI run by hand with
  > `profile: approved` is green.
- #198 itself changes no production flag. Docs only, P2, S. TST-002 tracks the same request across workstreams, so
  coordinate to avoid a duplicate edit.

### SCN-001g — Shared translation layer budget

- Measured on `67ea615` with the test's own `pickMessages(FRAME+SHARED)`: nl 62,686 B and en 59,655 B, against
  `SHARED_BUDGET` 64,000. #198 adds about 728 B (nl) under `errors.limit`.
- The other session reports #143 at about 65.1 KB (its branch budget is 65,200, an owner decision) and #208 at
  65,301 B (budget 65,400, awaiting the owner). Together with #198, they come to about 65.8 KB and 66.0 KB, above both
  budgets.
- Action: whichever PR merges after #198 adds up the bytes and proposes a raise, or names paths instead of whole
  namespaces. The owner decides. The budget must not be raised silently.

### SCN-001h — Review nits on #198 (non-blocking)

1. `server/ratelimit/repository.ts`: two stacked JSDoc blocks on `retryAfter`. Keep the second; the first says "oldest
   counted call", but the SQL uses the p_limit-th most recent event.
2. `docs/MIGRATIONS.md` 0064 row: "0065–0068" names migrations that are not on this tree. Write "0065 and later
   (0066–0068 in open PRs #131/#132/#208)".
3. `features/scan/queue.ts` now imports `@/lib/api` for `limitOf`. This is acceptable; consider moving `limitOf` to
   `lib/limit-message.ts`.

### SCN-001i — Post-merge monitoring

- In the first week after the merge, check Admin › AI › per-person limits and System Health for 429s on `uploads` and
  `scans`. Confirm that a test user can digitise 50+ wines without a stop, and that the AI budget's daily and monthly
  use stays within the configured values.
- Do not commit production figures.

### SCN-004 — Purge `private.rate_events` (#199)

- Status: proposed only. Today the table is pruned only per person and bucket, inside `consume_rate_limit`.
- Actions are in #199:
  - `public.rate_events_purge()`, service role only, 48 h retention;
  - a daily `pg_cron` job with a fallback warning;
  - a register job with an owner;
  - DB tests and a concurrency test;
  - docs: MIGRATIONS, METRICS and the privacy notes;
  - a service test that every `LIMITS` window is ≤ retention / 2.
- Migration: new file, number after the last one in the coordinated queue (after 0068/0069). Never edit 0064.
- Privacy: shortens how long personal data is kept. Cost: none.
- Complexity M. Priority P2: not a launch blocker by itself; APP/privacy review may raise it.

### SCN-002a — M1: batch profiles stop early

- Evidence: the 2026-12-03 production check (details are owner-held). The free shared-profile checks ran, but fewer
  paid profiles were written than the policy allows (`AUTO_ENRICH_MAX = 5`). There were no errors, and the insights
  limit of 40/h was not hit. The likely cause is that the queue runs on the device and iOS suspends it in the
  background. **Not proven.**
- Remaining:
  1. Reproduce on a device, or instrument the queue (start, stop and resume events).
  2. Choose between resume-on-foreground on the client, or a server-side start of the allowed paid calls (more robust,
     needs a cost and abuse review).
  3. Keep the free shared-profile check first (#185).
  4. Tests: unit tests of the queue; E2E with `visibilitychange`.
- Files: `apps/web/src/features/scan/enrichment.ts`, `use-enrichment.ts`, `ENRICHMENT.md`, `server/insights/service.ts`.
- Cost: at most 5 paid profiles per batch (about $0.02–0.03 each, by the reference price); unchanged by design.
- Acceptance: on an iPhone, a batch of 5+ new wines → the app is backgrounded during the queue → after returning, all
  allowed profiles exist, with no double payment.
- Complexity M. P1, because #183 and `CLOSURE.md` §4 mark it as a public-launch blocker.

### SCN-002b — M2: physical device acceptance

- Remaining: run `DEVICE-ACCEPTANCE.md` (20 points plus Android) on a physical iPhone, in Safari and from the Home
  Screen, and on Android. Include an exact rack spot from a scan, the 3D cellar afterwards, the keyboard and the fixed
  "Add" bar, recovery after lock or app kill, and the unexplained ~500 ms late shutter seen in about 1 of 10
  navigations during A.1 (not reproduced since).
- Since 2026-12-04 the run should also cover the limit pause and resume (SCN-001), and the photo invitation layout
  shift (REPORT-A2 §6).
- Paid AI: roughly 20–60 label readings. Owner-only execution; the evidence is held by the owner.
- Dependency: a working staging (INF-002) is preferred. Production-first was accepted only for the controlled phase.
- Complexity M (owner time). P1, a public-launch blocker.

### SCN-002c/e/f — L1, L3, L4

- L1 (P3, S): `photosContributed` in the server summary misses a photo that finishes uploading just after completion.
  It is telemetry only; the screen is right. Fix it by counting at read time, or by recounting after late uploads.
- L3 (P2): ask the test user whether two bottles of the same wine added separately were really two bottles. If not,
  the recognition merged two wines and L3 becomes Medium, with an investigation of the matcher.
- L4 (P3): ask whether the open batch was intentional. That batch has since expired, so this is information only.

### SCN-002g — Open low review findings (A.1/A.2)

These are open, documented, and unchanged since 2026-12-03 (`REPORT-A1.md` §12, `REPORT-A2.md` §6):

- A4: a photo whose fingerprint is being computed during a recovery swap is dropped.
- C1: a tab writes the device record again after sign-out.
- C2: a lease can be held 12 s.
- C3: one malformed stored answer voids the whole recovery, so those photos are paid again.
- B2: role and hash are caller-supplied on direct RPC calls.
- In a reader tab, the shutter still takes a photo, which is then refused.
- A second tab can put a batch back after sign-out in the first.
- One empty session survives a gate switch from open to premium.
- A 0060 comment says "refused" where the function answers `mismatch`. **Do not edit 0060.** Fix it only in a later
  migration's comment, or leave it.

B1 (withdrawal after an admin draft) is an owner decision and is documented. All of these are P3. Priority goes to C3
(a paid re-read) and B2 (integrity), if any.

### SCN-002h — B3: no rate limit on three free routes

- `/bottles/lookup`, `/scan-sessions/:id/items` and `PATCH /cellar/:vintageId/insight` have no per-person limit. They
  are free or read-mostly, but they are abuse surface before a public launch.
- Add buckets in `server/ratelimit/service.ts` (`LIMITS`), using the message conventions of SCN-001.
- P2, S. INF may claim it under the launch security review.

### SCN-002i — UX follow-ups never built (conversation-only until now)

These come from the A.1/A.2 assessments. None is in GitHub as an issue. They are proposals, and Redesign 2.0 should own
the UI decisions:

- a "back to 3D" link after a batch started from the 3D view;
- a photo reminder on the batch completion screen (judged too complex for A.2);
- the review screen for a new wine is long;
- the Bulk screen with the camera off is a large empty area;
- the photo invitation for a found wine starts below the first screen at 667 px height;
- the retry time ("at 14:32") is not kept across a page reload; the batch says paused without the time (accepted in
  #198, documented in `ENTITLEMENTS-AND-COSTS.md` §13).

All are P3.

### SCN-003a/b/c — OCR and scanner tests (other sessions)

- #126 "read a lone vintage twice" (related #78) has been open since 2026-11-23. It touches `ocr.ts`, which Scanner 2.0
  did not change, but much of the scan code moved since. It needs a rebase, a rerun of `sprint-s.spec.ts`, and a
  decision. **This session did not author it**; its originating session should file a supplement. P2.
- #116 (e2e alert naming) has been open since 2026-11-22. TST owns it. P3.
- SCN-003c flakes:
  - #193 registers the Bulk/Premium time-outs under load and one desktop contrast audit.
  - **New, not in GitHub:** the local run of 2026-12-13 on `67ea615` had two phone-project axe contrast flakes, both
    passed on retry:
    - `e2e/scan-records.spec.ts:438`, Dutch external-record page; also seen before that merge;
    - `e2e/scan-resolver.spec.ts:354`, `.text-bronze` uppercase label in a `scan-candidate`, measured during a
      transition.
  - These are proposed additions to #193 under TST ownership. P2.

### SCN-005 — Owner decisions that keep scanning free

- Built and off (`ENTITLEMENTS-AND-COSTS.md`): the Premium gate for Bulk (`CELLR_BULK_SCAN`), intro batches, plan
  allowances (`CELLR_SCAN_ALLOWANCE_*`), automatic paid 2D generation, and raw-photo retention (proposal 90/180 days,
  both settings empty).
- Never set `CELLR_BULK_SCAN=premium` before 0060 is applied. It is applied now, but the rule stays in `RELEASE.md`.
- Owner decision before public launch (#185, OD-007, CST-001). Not a build.

### SCN-006 — A.1 choices made without prior approval

These were made in A.1 and listed for the owner on 2026-12-02. The merge of #182 implies they were accepted, but an
explicit confirmation is UNVERIFIED:

- at most 5 unrequested AI profiles per batch;
- no automatic price lookup for batch wines;
- idempotency keys are kept for 30 days;
- an exact spot choice on every scan review;
- the tab bar went from 90% to 95% coverage;
- migration 0060 was edited in place before it was applied anywhere.

P3, owner confirmation only.

### SCN-007 — Mega Sprint B (deferred)

Smart Scan, Wine Menu Scan, Wine Shelf Scan and Cellar Recognition. Sessions, the workspace, merging and completion are
mode-independent and reusable.

Decide first:

- the cost model for one photo with several wines;
- whether Smart shares the session reading cap.

Not started by explicit owner instruction (2026-12-03, repeated 2026-12-05 and 2026-12-13).

### SCN-008 — Infra items surfaced by this workstream (owned elsewhere)

These are owned elsewhere and listed here only for traceability:

- staging credentials and sign-in (INF-002, #184, #215);
- preview isolation (INF-001, #214, #184);
- the hosted database function outside the migrations (INF-003, #184; details are owner-held, deliberately not named
  here);
- the production Storage backup and restore (BAK-001, #161, #184);
- the WebKit scanner suite set-up failures (private-context IndexedDB blobs, one `route.fetch` that never returns) and
  System Health `delivery.ci` / `delivery.deploy` probes (TST-001, CST-002, #184).

All are public-launch blockers per `CLOSURE.md` §4.

## Reconciliation

- **Conflicting status claims and preferred source:**
  - The seed says "SCN-001: Open PR". It is still open, but it is **dirty again** (registry conflict) after main moved
    past `1dcd283`. Prefer the GitHub API (2026-12-16) over the 2026-12-13 "mergeable clean" report.
  - The seed groups enrichment and device acceptance under SCN-002 as P1. That agrees with #183, but L1–L4 are lower,
    and L2 is **done**. The children above split them.
  - `docs/MIGRATIONS.md` on main says nothing about 0064. The #198 branch carries the 0064 row with the owner's order.
    Prefer the branch, then the coordinator's MIGRATION-QUEUE.
  - SCN-003 references #126, #116, #78 and #193. Those were not authored by this session. Their authors' sessions
    should confirm their status.
- **Duplicate or obsolete PR candidates (do not close):**
  - #126 may be stale against the current scanner code (opened before #182) and needs a rebase check.
  - #116 may be superseded by later e2e changes; TST to decide.
  - No duplicate of #198 exists.
- **Local-only work and safe transfer plan:**
  - No uncommitted or unpushed feature work on `claude/beautiful-hamilton-8co2ds` (clean, equal to origin `67ea615`).
  - The session container has a git worktree of `c41bb34` (clean). It is the migration checkout and can be recreated
    with the commands in SCN-001c.
  - Two old worktrees and one stash hold an untracked, throwaway A.1 performance harness: `apps/web/e2e/zz-perf.spec.ts`,
    `apps/web/playwright.perf.config.ts` and `test-results-perf/`. It was used to compare shutter timing between main
    and head. It is not needed. If the device run (SCN-002b) wants a machine baseline, rebuild it from `REPORT-A1.md`
    §9's method rather than transferring the files.
  - This container is ephemeral. Nothing else is held only here.
- **Missing GitHub items (proposed, not created):**
  1. SCN-001f could be satisfied on #198 itself; otherwise add a tracking checkbox to #223.
  2. SCN-002h, B3 rate limits on the three free routes: new issue, or a checkbox in #184.
  3. SCN-002i, the UX follow-ups: one issue under Redesign 2.0.
  4. SCN-003c, the two new contrast flakes: a comment on #193.
  5. SCN-001g, the translation budget coordination: a note on #143 and #208, or in the coordinator's dependency map.
  6. SCN-006, the confirmation of the A.1 choices: an entry in OWNER-DECISIONS.
- **Cross-workstream dependencies and proposed ownership:**
  - MIGRATION-QUEUE: 0064 (SCN) before 0065 (on main), and before 0066/0067 (#131/#132) and 0068 (#208), on every
    database. SC3 and BAK wait for SCN-001c/d.
  - RED: `client-messages.ts` budget and namespaces (SCN-001g); UI follow-ups (SCN-002i).
  - TST: #193, the new flakes, WebKit, the #223 profile line.
  - CST: cost exposure, the Premium and allowance decisions (SCN-005), and the M1 server-side option's cost.
  - INF: staging sign-in (blocks app-level staging tests of SCN-001c and SCN-002b), preview isolation, B3 limits.
  - APP: M1 and M2 as public-launch gates.
  - WIN/RAT: scanner acceptance S1/S2/S3 (#204) uses the same scanner; no code dependency on #198 is known.
- **Explicitly deferred/rejected tasks and why:**
  - Mega Sprint B is deferred by owner instruction.
  - The Premium gate, intro batches, plan allowances, auto paid 2D and photo retention are deferred to an owner
    decision.
  - Renumbering 0064 was rejected (owner, 2026-12-13).
  - Commercial limits inside #198 were rejected; the limits stay technical.
  - A rate-event purge inside #198 was moved out to #199 by the owner (2026-12-05).
  - Keeping the retry time across a reload was accepted as a limitation.
  - Fixing the staging credentials during A.3 was deferred by the owner ("later; not a release blocker").
- **Manual owner-only tests/actions and evidence references:**
  - Run the 0064 CLI steps on staging, then on production (SCN-001c/d).
  - Approve the #198 merge.
  - Run the device acceptance (SCN-002b).
  - Ask the test user L3 and L4.
  - Decide the budget raise (SCN-001g) and the SCN-005/006 decisions.
  - Evidence of production checks (2026-12-03 acceptance, 2026-12-05 env names, 2026-12-13/16 migration history) is
    held by the owner and in this session's transcript, not in the repository.

## Submission summary

- **Open tasks by priority:**

  | Priority | Count | Tasks                                                                                 |
  | -------- | ----: | ------------------------------------------------------------------------------------- |
  | P0       |     0 | —                                                                                     |
  | P1       |     9 | SCN-001a, 001b, 001c, 001d, 001e, 002a, 002b, 005 (decision), 008 (tracked elsewhere) |
  | P2       |     8 | SCN-001f, 001g, 001i, 004, 002e, 002h, 003a, 003c                                     |
  | P3       |     7 | SCN-001h, 002c, 002f, 002g, 002i, 003b, 006                                           |
  | Deferred |     1 | SCN-007                                                                               |
  - Done: SCN-002d (L2).
  - The parents SCN-001, SCN-002 and SCN-003 are not counted separately.
  - Release blockers:
    - Current controlled test phase: none.
    - Migration queue: SCN-001c/d, which gate 0065–0068.
    - Public launch: SCN-002a, SCN-002b, SCN-005 and SCN-008.

- **New tasks not previously tracked in GitHub:**
  - SCN-001a: #198 is dirty again.
  - SCN-001e: the notification promised to the SC3/PRL session.
  - SCN-001g: the translation budget collision.
  - SCN-001h: the review nits.
  - SCN-001i: post-merge monitoring.
  - SCN-002i: the UX follow-ups.
  - SCN-003c: two new contrast flakes.
  - SCN-006: the unconfirmed A.1 choices.
  - SCN-001f is tracked in GitHub (#223 and a comment on #198), but it is not yet in the backlog.

- **Known omissions:**
  - #126, #116 and #78 were not re-run here.
  - Their originating sessions may hold context not in GitHub.
  - Vercel variable _values_ were never read, by design.

- **Access limitations:**
  - No database password, so migrations can only be applied by the owner.
  - Hosted checks were read-only, and are recorded only as abstract states.
  - No physical device.

- **Completeness:** the session considers this handover complete for everything it authored or was asked to do.
  It is not marked VALIDATED.
