# System Health & unit economics — supplemental handover (session: System Intelligence)

- Workstream ID / session ID: CST (supplemental) / `system-intelligence` — the session that built the System
  Intelligence epic (Architecture Control Center, Live Monitoring, register automation), the Mobile Admin Portal 2.0
  and the CELLR Admin web app, and closed the docs clean-up PR #117.
- Status: SUBMITTED
- Verified on: 2026-12-16 (UTC)
- Main SHA inspected: `96fdd2775de96e7eb3ce82c7e986ead67e4d3132` (includes the Ultra Sprint scaffold, PR #230).
- Branch SHAs inspected: none open for this session. Merged work: #85 (`07bc80cf`), #86 (`c62af1a0`), #88
  (`7fae8dd2`), #114 (`835a68c1`), #117 (`b0c8c14d`), #124 (`589f2e18`). All local branches of this session are
  fully contained in `main`; the working tree was clean. There is **no local-only or unpushed work**.
- Evidence and access limits:
  - Repository, PRs, issues, branch protection and CI runs were read through the GitHub REST API.
  - Hosted state was **not** inspected for this handover: Vercel settings, Supabase history and Better Stack.
    Hosted claims below are either owner-reported in this session or taken from repository docs. They are marked as
    such.
  - The Vercel connector answered 403 for the project's team whenever this session tried (2026-11-20 and
    2026-11-23), so this session could never read a preview or production deployment itself.
- Why a supplemental file: the main CST handover (`system-health-costs.md`) also covers unit economics (CST-001,
  #185, #76), which this session did not work on. That file is left for the session that did, or for the coordinator.
  This file covers CST-002 and maps it to atomic child IDs `CST-SI-*`.

## Scope and history

**Intended outcome.** An admin-only control centre under `/admin/system` that shows:

- how CELLR is built (Architecture Control Center);
- whether it works right now (System › Health);
- what breaks when something fails (incidents and impact; not built).

The control centre stays true because CI checks it, and the admin portal is usable daily from an iPhone. The epic
plan has four sprints (`docs/sprints/system-health/README.md`).

| Step                                              | PR / commit       | Built | Merged     | Deployed    | Migrated      | Activated / accepted                                                                               |
| ------------------------------------------------- | ----------------- | ----- | ---------- | ----------- | ------------- | -------------------------------------------------------------------------------------------------- |
| Sprint 1: Architecture Control Center             | #85               | yes   | 2026-11-19 | UNVERIFIED¹ | n/a           | Owner used the admin on a device (2026-11-23, owner-reported)                                      |
| Next.js 16.4.1 → 16.4.6 security fix              | #86               | yes   | 2026-11-19 | UNVERIFIED¹ | n/a           | n/a                                                                                                |
| Sprint 2: Live Monitoring Engine                  | #88               | yes   | 2026-11-20 | UNVERIFIED¹ | 0047 applied² | See CST-SI-002                                                                                     |
| Register keeps itself current (CI job, CLAUDE.md) | #114              | yes   | 2026-11-22 | n/a         | n/a           | "Architecture · register matches the code" is a **required check** on `main` (verified 2026-12-16) |
| Better Stack registered as `unverified`           | #114 (`f98dd62`)  | yes   | 2026-11-22 | n/a         | n/a           | Owner-reported 2026-11-22: liveness, readiness, round trigger active; CELLR heartbeat confirmed    |
| Docs carry no production identifiers              | #117              | yes   | 2026-11-23 | n/a         | n/a           | R-SC-1 owner decision open (CST-SI-007)                                                            |
| Mobile Admin Portal 2.0                           | #124              | yes   | 2026-11-23 | UNVERIFIED¹ | n/a           | Owner tested on a real iPhone before the PWA fix: "works well" except the home-screen app          |
| CELLR Admin as its own home-screen app            | #124 (`c7320d87`) | yes   | 2026-11-23 | UNVERIFIED¹ | n/a           | Real-iPhone reinstall **not reported** after the fix (CST-SI-010)                                  |
| Sprint 3: Incident & intelligence engine          | —                 | no    | —          | —           | —             | Not started (CST-SI-005)                                                                           |
| Sprint 4: Hardening & release candidate           | —                 | no    | —          | —           | —             | Not started (CST-SI-006)                                                                           |

¹ Production deployment is presumed from Vercel's merge-to-production flow but was not checked by this session.
² `docs/MIGRATIONS.md` records 0047 as applied: production's `migration list` of 2026-12-04 shows it on both sides.
This session did not check it.

**Decisions taken in this session (owner).** Keep them unless the owner changes them.

- **D1–D4 (Sprint 2 plan).**
  - Heartbeat designed for every 10 minutes.
  - CI and deploy probes are optional, read `unknown` without tokens, and take no tokens by default.
  - The heartbeat is built, but activated only after its secrets are set.
  - Migration 0047 is tested locally and in CI, and applied by the owner.
- **No operational status in public GitHub Actions.** `.github/workflows/health-heartbeat.yml` has no schedule
  (`workflow_dispatch` only). Rounds come from a private external provider instead.
- **Better Stack is the external provider** (2026-11-22). It is registered as `unverified`, not `implemented`: its
  configuration lives outside the repository, and CI cannot see it.
- **Admin PWA scope is `/`, not `/admin`.** Sign-in, session refresh and sign-out live outside `/admin`. iOS would
  open out-of-scope pages in a browser sheet with other cookies, and the admin would never stay signed in.
- **Production identifiers stay in code as fail-closed guards** (#117). Docs no longer repeat them. The owner has
  not yet confirmed this (CST-SI-007).
- **Unit economics is out of this session's scope** (CST-001).

**Rejected alternatives.**

- Scheduling the heartbeat in this public repository: it would leak the outage history.
- Admin manifest scope `/admin`: it breaks sign-in in the installed app.
- Redirecting `/` to `/admin`: explicitly forbidden by the owner.
- Moving production identifiers into environment variables: weaker against a misconfigured environment; offered to
  the owner as an alternative, not taken.
- An AI review of architecture impact: the inventory diff and tests are deterministic and cheap.

**Key documents.**

- `docs/sprints/system-health/`:
  - `README.md`;
  - `ADR-001-architecture-registry.md`, including the 2026-11-22 addendum;
  - `ADR-002-live-monitoring.md`;
  - `OPERATIONS.md`;
  - `REGISTRY-GUIDE.md`;
  - `SPRINT-1-REPORT.md` and `SPRINT-2-REPORT.md`.
- `docs/sprints/mobile-admin/README.md`: audit, results, the two web apps, the 13-step iPhone procedure.
- `CLAUDE.md`: the architecture-impact routine for every sprint.

## Current inventory

| Stable task ID | Title                                                                              | Priority | Status                                             | GitHub / code reference                                                   | Dependencies                   | Owner approval               |
| -------------- | ---------------------------------------------------------------------------------- | -------- | -------------------------------------------------- | ------------------------------------------------------------------------- | ------------------------------ | ---------------------------- |
| CST-SI-001     | Connect the `delivery.ci` and `delivery.deploy` health probes (read tokens)        | P1       | Code merged; configuration UNVERIFIED              | #184 (last item); `server/health/probes.ts`; OPERATIONS.md §4             | Owner creates read-only tokens | Required (credential change) |
| CST-SI-002     | Prove external monitoring is operational (rounds for a day + one alert test)       | P1       | Owner-reported configured; alert test UNVERIFIED   | SPRINT-2-REPORT §10; OPERATIONS.md §3; register `better-stack`, R-MON-1   | CST-SI-001 (optional)          | Owner-held evidence          |
| CST-SI-003     | Correct stale System Health docs (0047 still "pending" / "not done")               | P2       | Open (docs contradiction)                          | `docs/sprints/system-health/README.md`, `OPERATIONS.md` §1–2              | None                           | Not needed (docs)            |
| CST-SI-004     | Alert when the daily drink-reminder cron fails or does not run (R-CRON-1)          | P2       | Open; not built                                    | register R-CRON-1; `server/push/cron.ts`; `apps/web/vercel.json`          | Better Stack (CST-SI-002)      | Required (hosted monitor)    |
| CST-SI-005     | Decide and scope Sprint 3 (incident & intelligence engine), incl. R-MON-2/R-MON-3  | P2       | Not started; scope decision open                   | register `plan-incident-engine`, R-MON-2, R-MON-3                         | CST-SI-002; APP-001, RAT       | Required (scope)             |
| CST-SI-006     | Disposition Sprint 4 (hardening & RC) across workstreams                           | P2       | Not started; likely distributed                    | register R-PRIV-1, R-CFG-1, R-BAK-1                                       | INF-003, BAK-001               | Coordinator                  |
| CST-SI-007     | Owner decision: keep production identifiers in code (R-SC-1)                       | P2       | Decision open                                      | register R-SC-1; #117                                                     | None                           | Required (decision)          |
| CST-SI-008     | Fix the stale comment above `PRODUCTION_DATABASE_HOSTS`                            | P3       | Open                                               | `apps/web/src/lib/smart-cellar-write-target.ts` (comment only)            | CST-SI-007                     | Code review                  |
| CST-SI-009     | Git history and PR #105 description still name production identifiers              | Deferred | Owner decision open; recommendation: leave         | #117 "Not changed"; PR #105                                               | None                           | Required (decision)          |
| CST-SI-010     | Real-iPhone acceptance of CELLR Admin as its own home-screen app                   | P2       | Built and e2e-tested; device acceptance UNVERIFIED | `docs/sprints/mobile-admin/README.md` (13 steps); `e2e/admin-pwa.spec.ts` | Deployment of `main`           | Owner (manual test)          |
| CST-SI-011     | Remove the shared-admin sign-in race and shared-switch races from e2e              | P2       | Open (TST overlap)                                 | `e2e/admin-session.ts`; 15 specs use the admin address, 2 use the helper  | TST-001                        | Not needed                   |
| CST-SI-012     | Detect `.rpc("…")` calls and runtime hosts in the architecture inventory (R-REG-1) | P3       | Proposal                                           | `apps/web/scripts/architecture/inventory-builder.ts`; R-REG-1             | Register integration owner     | Not needed                   |
| CST-SI-013     | Remove the UI kit's dependency on a feature module                                 | P3       | Open (registered as an edge)                       | `apps/web/src/ui/empty-state.tsx` → `features/cellar/wine-visuals`        | RED (shared UI ownership)      | Not needed                   |
| CST-SI-014     | `next dev` writes `apps/web/AGENTS.md`; a dev-server reload loop was seen once     | P3       | Open; loop UNVERIFIED                              | Next 16 agent-rules generator; `.gitignore`                               | TST                            | Not needed                   |
| CST-SI-015     | Node major used by Vercel is not pinned (`engines.node: ">=22.18"`)                | P3       | UNVERIFIED                                         | root `package.json`                                                       | INF                            | Hosted setting → owner       |
| CST-SI-016     | Let agents read previews and deployments (Vercel connector returns 403)            | P3       | Open (owner action)                                | —                                                                         | None                           | Required (account access)    |

## Task detail

### CST-SI-001 — Connect the `delivery.ci` and `delivery.deploy` health probes

- **Status and evidence.**
  - Code: merged in #88 (`apps/web/src/server/health/probes.ts`; the CI probe asks GitHub for `ci.yml` runs on
    `main`, the deploy probe asks Vercel for the newest production deployment).
  - Without configuration both probes read `unknown (not_configured)`, as designed.
  - Configuration in production: UNVERIFIED. #184 lists "Connect the `delivery.ci` and `delivery.deploy` probes of
    System Health" as a public-launch blocker.
- **Already done:**
  - both probes, bounded to 3 s;
  - tests: `apps/web/src/server/health/health.test.ts`, which mocks api.github.com and api.vercel.com;
  - the "Configured / Not configured" panel on System › Health;
  - the setup text in `docs/sprints/system-health/OPERATIONS.md` §4.
- **Exact remaining actions** (owner, hosted, Production scope only):
  1. Create a fine-grained GitHub token with read-only Actions access to this repository. Set
     `CELLR_HEALTH_GITHUB_REPO` (owner/repo) and `CELLR_HEALTH_GITHUB_TOKEN`.
  2. Create a Vercel token with read access to the project's deployments. Set `CELLR_HEALTH_VERCEL_PROJECT_ID`,
     `CELLR_HEALTH_VERCEL_TEAM_ID` and `CELLR_HEALTH_VERCEL_TOKEN`.
  3. Redeploy production.
  4. Trigger one round ("Measure now"). Confirm both probes leave `not_configured` and the configuration panel says
     "Configured".
- **Dependencies:** none in code. If the token is created per environment, coordinate with INF-001 (preview isolation)
  so preview deployments do not receive production tokens.
- **Risks:** tokens must be read-only and Production-scoped. The probes store only codes and numbers (migration 0047
  refuses free text). No cost.
- **Acceptance:** on production, `delivery.ci` and `delivery.deploy` read `healthy` or a coded reason other than
  `not_configured`. Owner-held evidence; record only "configured: yes" in the repository.
- **Owner approval:** required (new credentials).
- **Complexity:** S. **Priority:** P1, because #184 marks it as a public-launch blocker.
- **Last verified:** 2026-12-16, from repository code and issue #184. Hosted configuration not checked.

### CST-SI-002 — Prove external monitoring is operational

- **Status and evidence.**
  - Owner-reported in this session (2026-11-22): Better Stack liveness, readiness and the automatic health round are
    active, and the heartbeat from CELLR is confirmed.
  - The register records `better-stack` as `unverified` (correct: it lives outside the repository).
  - SPRINT-2-REPORT §10 defines "operational" as: production shows rounds every 10 minutes for a day, and one alert
    test has passed. Neither is evidenced in the repository: UNVERIFIED.
- **Exact remaining actions:**
  1. The owner confirms, from owner-held evidence, a day of rounds at the scheduled interval.
  2. The owner runs one deliberate alert test, for example pausing the round trigger or making readiness fail, and
     confirms the alert arrives.
  3. Record in the repository only "operational: yes, date". Keep monitor ids and contacts out (CLAUDE.md).
- **Dependencies:** CST-SI-001 is optional (it makes readiness cover CI and deploy too).
- **Risks:** R-MON-1 stays (configuration outside the repository; CI cannot see a paused monitor). No repository cost.
  Better Stack's free tier allows 10 monitors and heartbeats; A–D use four.
- **Acceptance:** the two evidence points above, plus System › Health showing the monitor "Running".
- **Owner approval:** owner-held evidence only. **Complexity:** S. **Priority:** P1 (Operations gate in
  RELEASE-READINESS.md).
- **Last verified:** 2026-12-16 (repository); 2026-11-22 (owner report).

### CST-SI-003 — Correct stale System Health docs

- **Status and evidence:** a contradiction between docs.
  - `docs/MIGRATIONS.md` (line 55): 0047 **applied** (production's migration list of 2026-12-04).
  - `docs/sprints/system-health/README.md`: Sprint 2 "migration 0047 pending".
  - `docs/sprints/system-health/OPERATIONS.md`: the §1 table and §2 heading "Apply migration 0047 (… not done)".
- **Exact remaining actions:**
  - Update the README row to "merged (#88); migration 0047 applied (see docs/MIGRATIONS.md)".
  - Mark OPERATIONS.md §2 as done, keeping the procedure as history.
  - Do not add production observations.
- **Acceptance:** no doc in the repository says 0047 is pending.
- **Complexity:** S. **Priority:** P2 (it misleads release planning).
- **Preferred source:** `docs/MIGRATIONS.md`.

### CST-SI-004 — Alert on a failed or missing drink-reminder run (R-CRON-1, medium)

- **Status and evidence.**
  - The register says: "The run logs errors, but nothing watches whether it ran or succeeded … Sprint 3 … is where
    this closes."
  - Not built.
  - The Vercel cron calls `/api/cron/drink-reminders` daily (`apps/web/vercel.json`).
- **Proposed design** (cheap, reuses Better Stack):
  - A second dead man's switch: a heartbeat monitor with a period of 1 day and a few hours of grace.
  - The cron handler pings `CELLR_REMINDERS_PING_URL` after a successful run (`https://` only, no credentials in it),
    as the health round already does with `CELLR_HEALTH_PING_URL` in `server/health/round.ts`.
  - The register gains an edge `cron-endpoint → better-stack`, kind `external-call`, with the ping code as evidence.
- **Exact remaining actions:**
  1. Implement the ping with tests.
  2. Update the register: edge, then close or lower R-CRON-1.
  3. The owner creates the heartbeat and sets the variable in Production.
  4. Run one alert test.
- **Risks:** none for users. A failed ping must never fail the run: wrap it, as `round.ts` does.
- **Owner approval:** required (hosted monitor and variable). **Complexity:** S.
- **Priority:** P2. Reminders are user-facing; a silent failure is noticed late.

### CST-SI-005 — Decide and scope Sprint 3 (incident & intelligence engine)

- **Status:**
  - Not started. The register has `plan-incident-engine` (`planned`) with planned edges from `health-monitor` and
    `better-stack`.
  - The original plan was thresholds, deduplication, alerting, impact via the graph, and an audit trail.
- **What changed since the plan:**
  - Better Stack now provides alerting (owner-reported).
  - R-MON-3 (medium) was added on main by another session. Route latency, cold starts and error rates are not
    watched without a session; it is an App Store readiness item, and the 72-hour watch of ratings milestone 1
    relied on a Claude session that restarted.
  - R-MON-2: checks measure aspects, not user journeys.
- **Proposed scope for the owner to choose from:**
  1. structural production alerting on route errors and latency, from Vercel observability or a log drain to the
     existing provider; this covers R-MON-3;
  2. synthetic journey checks (sign-in, one read API) as external monitors; this covers R-MON-2;
  3. an in-app incident list with impact traced on the existing graph (`traceComponent`).
  - 1 and 2 are likely launch-relevant. 3 is optional.
- **Dependencies:** CST-SI-002; APP-001 (launch gate "Operations"); the RAT activation watch rules; INF-001 (no
  production data in previews).
- **Risks and cost:**
  - Log drains and extra monitors can cost money: owner budget decision.
  - Nothing operational may become public (owner preference).
- **Owner approval:** required (scope and cost). **Complexity:** M–L.
- **Priority:** P2 overall, but the R-MON-3 part is likely P1 for a public launch: the coordinator should reconcile
  it with APP-001.

### CST-SI-006 — Disposition Sprint 4 (hardening & release candidate)

- **Status:** not started. Its intended content is now owned elsewhere:
  - R-PRIV-1, the privileged-boundary review (high), overlaps INF-003, the hosted database-function review;
  - R-BAK-1, unproven restore, is BAK-001;
  - R-CFG-1, unknown production switch values, is the CI production-equivalent profile (TST-002, #221) plus owner
    evidence.
- **Exact remaining actions:** the coordinator maps each risk to its owning workstream and closes Sprint 4 as
  "distributed". Then update `docs/sprints/system-health/README.md`'s table to say so.
- **Complexity:** S (planning). **Priority:** P2.

### CST-SI-007 — Owner decision: production identifiers stay in code (R-SC-1, low)

- **Status:** the register (on main) says "owner's decision, not yet confirmed".
- **Code:** four fail-closed guards keep the production host or ref, byte-identical since #117:
  - `apps/web/src/lib/smart-cellar-write-target.ts`;
  - `scripts/storage-backup/src/config.ts`;
  - `scripts/catalog-tools/lib.ts`;
  - `.github/workflows/staging-catalog.yml`.
- **Recommendation:** keep them in code. The host is in every browser bundle anyway, and a constant in reviewed code
  fails closed even when an environment is misconfigured.
- **Alternative:** move them to configuration with a fail-closed default.
- **Action after the decision:** update the R-SC-1 text to "confirmed by the owner on <date>" (register patch bump),
  or plan the move as code work with tests.
- **Moving them needs separate approval** (owner instruction, 2026-11-23).
- **Complexity:** S. **Priority:** P2 (a decision, not a defect).

### CST-SI-008 — Fix the stale comment above `PRODUCTION_DATABASE_HOSTS`

- **Status:** the comment still says the host is also in `docs/BACKUP-RECOVERY.md`. That stopped being true with
  #117 (verified 2026-12-16, line 25).
- **Action:** a one-line comment change; no behaviour change. Note that this file is a guard: the change needs
  review, not a functional edit.
- **Complexity:** S. **Priority:** P3.

### CST-SI-009 — Old text in git history and in PR #105's description (deferred)

- **Status:** listed by #117 as "Not changed, for the owner to decide":
  - git history still contains earlier docs with the production ref, host and row counts;
  - PR #105's description on GitHub names the production-database setting value and a place count.
- **Recommendation:** do not rewrite public history. It breaks forks, clones and commit links, and cannot undo
  copies. Editing #105's text is cosmetic, because GitHub keeps the edit history.
- **Priority:** Deferred (owner's decision; no release impact recorded).

### CST-SI-010 — Real-iPhone acceptance of the CELLR Admin home-screen app

- **Status and evidence.**
  - Built in `c7320d87` (#124):
    - `/admin.webmanifest` with `id /admin`, `start_url /admin` and scope `/`;
    - the admin layout links it, with the iOS title "CELLR Admin" and its own `apple-touch-icon`;
    - sign-out in the admin menu and sidebar.
  - `e2e/admin-pwa.spec.ts` is green in the nightly run on main (2026-12-16); later fixed by other sessions in
    `6d0137da` and `ce0b794f`.
  - Device acceptance: the owner found the original bug on a real iPhone and asked for the fix. The reinstall and
    re-test after the fix were **not reported**: UNVERIFIED.
- **Exact remaining actions:** the owner runs `docs/sprints/mobile-admin/README.md` → "Not verifiable here", steps
  1–13, on production. That includes removing the old icon, which was installed as the CELLR app and does not turn
  into CELLR Admin.
- **Acceptance:**
  - the installed icon is named "CELLR Admin" with the ivory-on-burgundy icon, and opens `/admin`;
  - sign-out and sign-in again stay inside the app;
  - the CELLR app icon still opens `/`.
- **Dependencies:** APP-001 (real-device acceptance gate). **Complexity:** S (manual).
- **Priority:** P2 (admin tooling, not user-facing).

### CST-SI-011 — Remove the shared-admin and shared-switch races from e2e (with TST-001)

- **Status and evidence.**
  - Observed in this session on 2026-11-23, with 4 workers against a production build:
    - `catalog-learning`, `sources`, `sprint-q`, `sprint-t` and, once, `admin-system` failed;
    - the same specs passed 23/23 with 1 worker;
    - the same failures happened on unchanged `main` in the baseline run.
  - Two causes:
    1. every admin spec signs in as the same test admin, and a new one-time code makes a concurrent one stale;
    2. specs share the `catalog_learning` switch.
  - `e2e/admin-session.ts`, added in #124, signs in once per worker with retries. Today 15 spec files use the admin
    address and only 2 use the helper (counted 2026-12-16).
  - The nightly CI is green, with one CI retry.
- **Exact remaining actions:**
  1. Move every admin sign-in to `admin-session.ts`; specs that sign out use `freshAdminContext`.
  2. Make specs that change `catalog_learning` serial within a project, or give them an isolated switch fixture.
- **Acceptance:** the admin specs pass 5 consecutive local runs with 4 workers, and the CI retry count does not rise.
- **Ownership:** TST, with the RAT/WIN spec owners. **Complexity:** M. **Priority:** P2.

### CST-SI-012 — Detect `.rpc("…")` calls and runtime hosts in the inventory (R-REG-1, low)

- **Status:** documented limit (REGISTRY-GUIDE.md §1 and §3; ADR-001 addendum). CI enforces imports and literal
  `.from("table")` only. RPC relations and hosts built at run time rely on review.
- **Proposal:**
  - Add RPC calls per area to `inventory-builder.ts`, mapped to the function's migration owner, with a test that
    every cross-component RPC is an edge.
  - Keep Node built-ins only and no network.
- **Risk:** a stricter check produces many missing edges at first; land it with the register fixes in the same PR.
- **Complexity:** M. **Priority:** P3.

### CST-SI-013 — Remove the UI kit's dependency on a feature module

- **Status:** `apps/web/src/ui/empty-state.tsx` imports `STAGE` from `@/features/cellar/wine-visuals`. It was
  `wine-card` when found in #114 and has since been refactored by another session, but the direction is unchanged.
  The register carries it as the edge `web-foundation → app-pwa`.
- **Action:** move the shared stage constants into `ui/` or `packages/domain`. Then remove the edge in the same PR.
- **Dependencies:** RED owns shared UI tokens (DEPENDENCY-MAP "Shared UI tokens, app shell"). **Complexity:** S.
  **Priority:** P3.

### CST-SI-014 — `next dev` writes `apps/web/AGENTS.md`; a reload loop was seen once

- **Status:**
  - Next 16's dev server writes an agent-rules file in `apps/web/`. It is not ignored, and it was removed by hand
    before every commit in this session.
  - Once (2026-11-23), `next dev` reloaded `/sign-in` in a loop until it was stopped. Cause UNVERIFIED: possibly that
    generated file, possibly icon generation running at the same time.
- **Action:** decide between ignoring the file and committing Next's block. If the loop recurs, reproduce it and
  report it upstream.
- **Complexity:** S. **Priority:** P3.

### CST-SI-015 — Node major used by Vercel is not pinned

- **Status:** `engines.node` is `">=22.18"`, set in #114 to match the architecture scripts' type stripping. Vercel
  may choose the newest major for a `>=` range; this was already true before (`">=22.12"`). The production Node
  version is UNVERIFIED.
- **Action:** check the project's Node setting (owner/INF). Consider `"22.x"` or a pinned project setting.
- **Complexity:** S. **Priority:** P3.

### CST-SI-016 — Let agents read previews and deployments

- **Status:** the Vercel connector answered 403 for the team in this session (2026-11-20 and 2026-11-23). An
  authorisation link was given to the owner on 2026-11-20; completion is UNVERIFIED.
- **Action:** the owner authorises the connector for the team, read-only use, if agents should verify previews
  during the Ultra Sprint.
- **Priority:** P3 (process enabler; raise to P2 if the coordinator relies on it for release verification).

## Reconciliation

- **Conflicting status claims.** 0047 is "pending" in the System Health README and OPERATIONS.md, but "applied" in
  `docs/MIGRATIONS.md`. Prefer MIGRATIONS.md; fix the others (CST-SI-003).
- **Seed mapping.** CST-002 ("System Health / architecture and delivery probes") maps to CST-SI-001 … CST-SI-006 and
  CST-SI-012. The architecture register itself is in place:
  - it is checked on every PR by a required check;
  - `CLAUDE.md` makes updating it the default in every sprint;
  - it stood at 1.24.0 on 2026-12-14, with many sessions contributing.
- **CST-001 (unit economics, #185, #76)** is not covered by this session: coverage exception. Facts this session can
  add:
  - the admin page `/admin/ai` ("AI & costs") shows estimated spend per day, month and task from the versioned price
    list;
  - those figures are estimates, not invoices.
- **Duplicate or obsolete PR candidates:** none. Every PR of this session is merged, and no open PR touches the
  System Intelligence code.
- **Local-only work:** none. Local branches `claude/festive-cannon-joten0`, `claude/security-next-16-4-6` and
  `claude/sleepy-cerf-yd2crv` are all fully in `main`. Scratch audit scripts lived only in the session's temporary
  directory and are not needed.
- **Missing GitHub items** (proposed; not created). Issues for CST-SI-004, CST-SI-005, CST-SI-011 and CST-SI-013 do
  not exist yet. CST-SI-001 is tracked inside #184.
- **Cross-workstream dependencies:**
  - INF-001: probe tokens scoped to Production only.
  - INF-003 and BAK-001: Sprint 4 content.
  - APP-001: operations, real-device and admin-PWA gates.
  - RAT: R-MON-3, the activation watch without a session.
  - TST-001: CST-SI-011.
  - RED: CST-SI-013.
- **Explicitly deferred or rejected:**
  - CST-SI-009: history rewrite; recommendation: do not rewrite.
  - Scheduled heartbeat in GitHub Actions: rejected; owner preference.
  - Admin manifest scope `/admin`: rejected; it breaks sign-in.
  - Redirecting `/` to `/admin`: rejected by the owner.
- **Manual owner-only actions:** CST-SI-001 (tokens), CST-SI-002 (evidence and alert test), CST-SI-004 (heartbeat
  monitor), CST-SI-007 and CST-SI-009 (decisions), CST-SI-010 (iPhone), CST-SI-015 (Node setting), CST-SI-016
  (connector access).

## Submission summary

- **Counts:** P0 0 · P1 2 · P2 7 · P3 6 · Deferred 1. Total 16 open, deferred or disputed items.
  - P1: CST-SI-001, CST-SI-002.
  - P2: CST-SI-003, 004, 005, 006, 007, 010, 011.
  - P3: CST-SI-008, 012, 013, 014, 015, 016.
  - Deferred: CST-SI-009.
- **New, not previously tracked in GitHub:** CST-SI-002 (evidence gate), 003, 004, 005, 006, 008, 010, 011, 012, 013,
  014, 015, 016.
- **Known omissions:**
  - unit economics (CST-001, coverage exception);
  - hosted verification of deployment, the Node version, Better Stack and the probe configuration, all left to the
    coordinator or the owner.
- **Access limitations:** GitHub REST read access only (no GraphQL); no Vercel deployment access (403); Supabase and
  Better Stack not inspected for this handover.
- The session considers this handover **complete for its own scope**. It is not VALIDATED: that is coordinator-only.
