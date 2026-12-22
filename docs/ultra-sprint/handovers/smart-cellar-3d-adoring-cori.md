# Workstream handover — Smart Cellar 3D, supplemental (sprints 1A–7.2, first production release)

- Workstream ID / session ID: SC3 (supplemental) / Claude Code session `adoring-cori` (branch
  `claude/adoring-cori-jn7num`)
- Status: SUBMITTED
- Verified on (UTC/date): 2026-12-16
- Main SHA / branch SHAs inspected:
  - `main` `96fdd2775de96e7eb3ce82c7e986ead67e4d3132` (#230 merged; CI on `main` green on this SHA and on the three
    scheduled runs before it)
  - `claude/adoring-cori-jn7num` `9fd15027e38cfaeba4f0cae75bd82970c4e57bac`: **0 commits not in `main`** (#121 merged)
  - #238 `claude/ultra-handover-sc3-bqvck4`: the primary SC3 handover, read only
  - `claude/sc3d-3d-polish-bqvck4` `961600c9` and `claude/sc3d-release-1-docs-bqvck4` `8477ef22`: read only (see
    Reconciliation)
- Evidence and access limits:
  - GitHub through `gh api` REST and git. No hosted environment, database, Vercel setting or production data was read
    for this handover; every hosted status below is UNVERIFIED unless a repository document records it.
  - **Local-only state: none.** This session's container was replaced between the work and this handover. The work
    was pushed and merged before that; nothing uncommitted or unpushed is known. Local benchmark and regression logs
    from 2026-11-22 are gone (their results are in the sprint reports).
  - Relation to #238: the primary SC3 handover (session `sc3d-mega-sprint`, branches `*-bqvck4`) owns
    `smart-cellar-3d.md` and covers layout CAS, Shared Racks, depth, ledger and Release 1. **This file does not edit
    it**; it only adds what that file does not track, from this session's history.

## Scope and history

This session built the Smart Cellar 3D foundation and its first production release, then 3D Quick Add.

| Sprint                       | Outcome                                                                      | Merged      | Docs (`docs/sprints/smart-cellar-3d/`)            |
| ---------------------------- | ---------------------------------------------------------------------------- | ----------- | ------------------------------------------------- |
| 1A–1C                        | Domain, database, API                                                        | #69 #70 #74 | `ADR-001`, `SPRINT-1B-*`, `SPRINT-1C-REPORT.md`   |
| 2A–2B.3                      | Renderer, showcase, premium look, product integration                        | #71–#73 #84 | `ADR-002`–`ADR-006`, `SPRINT-2*-REPORT.md`        |
| 3                            | Rack Builder                                                                 | #87         | `ADR-007`, `SPRINT-3-REPORT.md`                   |
| 4                            | Placement, moves, swaps, zones                                               | #92         | `ADR-008`, `SPRINT-4-REPORT.md`                   |
| 5                            | Placement advice                                                             | #99         | `ADR-009`, `SPRINT-5-REPORT.md`                   |
| 6 + production authorisation | Demo environment, visual acceptance, explicit production write authorisation | #105        | `SPRINT-6-ACCEPTANCE.md`, `PRODUCTION-RELEASE.md` |
| 7                            | 3D Quick Add                                                                 | #118        | `SPRINT-7-REPORT.md`                              |
| 7.2                          | Glass placeholder bottles (no plus), Add bottle on top, one set of words     | #121        | `SPRINT-7.2-REPORT.md` §1–§8                      |

What other sessions did afterwards (tracked in #238, not here):

- The `bqvck4` session completed 7.2 as #134 (§9 of the 7.2 report) and added the 3D polish as #200.
- Release 1 went live, and the owner accepted it on a physical iPhone on 2026-12-06 (`RELEASE-1.md`, #202).

**Owner decisions from this session's conversation:**

- **Full rollout** of the supported Smart Cellar 3D to every signed-in user (2026-11-21). This one is recorded, in
  `PRODUCTION-RELEASE.md` line 3.
- **Per-PR merge authority.** Each PR's merge was the owner's own action, and every brief stated "no merge, deploy,
  production data or flag change" by the agent. The main SC3 handover records the general rule; nothing new here.
- **Plus symbols removed (2026-11-22).** The owner explicitly rejected plus symbols on the placeholders and wanted the
  empty bottle itself as the target. This is implemented, and asserted by tests on `main` (`e2e/quick-add.spec.ts`,
  `storage3d/resources.test.ts`).

**Rejected alternatives:**

- Gold disc markers (Sprint 7): replaced by glass bottles.
- A plus on the placeholders: rejected by the owner.
- A separate "Show empty spots" toggle: deliberately not built (SC3-AC-09).

## Current inventory

Prefix `SC3-AC-` keeps these IDs apart from #238's `SC3-001`…`SC3-009`.

| Stable task ID | Title                                                                                                                    | Priority                      | Status                                                                 | GitHub / code reference                                                                          | Dependencies                                     | Owner approval                           |
| -------------- | ------------------------------------------------------------------------------------------------------------------------ | ----------------------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ | ------------------------------------------------ | ---------------------------------------- |
| SC3-AC-01      | Remove production observations from this workstream's public docs                                                        | P2                            | Open; not in GitHub (an earlier suggested task was never done)         | `PRODUCTION-RELEASE.md` §1, §5; `SPRINT-6-ACCEPTANCE.md` §15                                     | INF hygiene, BAK #240 (same rule)                | No (docs only); owner reviews            |
| SC3-AC-02      | Hard-coded production database host in public code and scripts: decide exception or replacement                          | P2                            | Open; contradiction with CLAUDE.md "no production URLs"; not in GitHub | `lib/smart-cellar-write-target.ts` `PRODUCTION_DATABASE_HOSTS`, ~17 files repo-wide              | INF (owner), BAK, WIN (their scripts use it too) | **Required** (security/privacy decision) |
| SC3-AC-03      | Physical-device acceptance beyond Release 1's iPhone checks (Android, accessibility, memory pressure, large racks, heat) | P1 for public launch, else P2 | Open; partly owner-run                                                 | `SPRINT-6-ACCEPTANCE.md` §10, `SPRINT-10-3D-POLISH-REPORT.md` §8, §9b, `SPRINT-7.2-REPORT.md` §8 | APP-001, INF-002 (review environment)            | Owner performs                           |
| SC3-AC-04      | Look decision: brass wall pegs' back board                                                                               | P3                            | Open owner decision                                                    | `SPRINT-6-ACCEPTANCE.md` §13 #1; `SPRINT-10` §6 (proposal)                                       | None                                             | **Required** (look)                      |
| SC3-AC-05      | Inspection panel: appellation line appears late and moves the buttons                                                    | P3                            | Open; verified in code on `main`                                       | `smart-cellar-3d.tsx` ~l. 945; `SPRINT-6-ACCEPTANCE.md` §13 #2                                   | Placement API field                              | No                                       |
| SC3-AC-06      | Read-only mode: placement of the "read only" note above the advice                                                       | P3                            | Open; verified on `main`: the note still renders after the advice      | `SPRINT-6-ACCEPTANCE.md` §13 #4; `placement-panel.tsx` `placement-read-only`                     | None                                             | No                                       |
| SC3-AC-07      | Review advice weights with real cellars                                                                                  | P3                            | Open; no evidence it was done                                          | `ADR-009` §3; `SPRINT-6-ACCEPTANCE.md` §16 item 5                                                | INF-002 (synthetic review cellars)               | Owner (product)                          |
| SC3-AC-08      | Placeholder visibility on light furniture (opacity constant)                                                             | P3                            | Open owner judgement; release accepted as is                           | `SPRINT-7.2-REPORT.md` §8; `features/cellar/three/ghost-bottle.ts`                               | SC3-AC-03                                        | Owner (look)                             |
| SC3-AC-09      | "Show empty spots" toggle outside adding                                                                                 | P3                            | Deferred on purpose                                                    | `SPRINT-7.2-REPORT.md` §1 E                                                                      | None                                             | Owner if wanted                          |
| SC3-AC-10      | One word for a spot: "Position" vs "spot"                                                                                | P3                            | Open owner wording decision                                            | `SPRINT-7.2-REPORT.md` §9.2; `SPRINT-10` §9b                                                     | RED (copy ownership)                             | **Required** (copy)                      |
| SC3-AC-11      | Point into multi-bottle bins and the neutral picture in 3D (today: list)                                                 | P3                            | Idea; documented limitation                                            | `SPRINT-7-REPORT.md` §10; `quick-add/spots.ts` `spotMarkers`                                     | SC3-003-C (depth) for index > 1                  | Owner (scope)                            |
| SC3-AC-12      | Local-only e2e failures seen 2026-11-22 (`cellar3d.spec.ts:171`, `:293`, `racks.spec.ts:371`); CI green                  | P3                            | UNVERIFIED locally now; `:171` = #102                                  | #102 (SC3-005), `SPRINT-7-REPORT.md` §7                                                          | TST-001                                          | No                                       |
| SC3-AC-13      | Support and monitoring answer for placement after activation                                                             | P2                            | Open; nothing specific in `BETA-OPERATIONS.md`                         | `SPRINT-6-ACCEPTANCE.md` §16 item 7                                                              | APP-001, CST-002                                 | Owner (support process)                  |
| SC3-AC-14      | Delete branch `claude/adoring-cori-jn7num`                                                                               | P3                            | Verified safe: 0 unique commits                                        | —                                                                                                | None                                             | Owner UI action                          |

## Task detail

### SC3-AC-01 — Production observations in public docs

- **Status and evidence:**
  - `PRODUCTION-RELEASE.md` §1 lists what was read on production on 2026-11-21:
    - the migration history ("0001–0047 and 0050 recorded");
    - every place has `template = NULL`;
    - no bottles past index 1;
    - the depth setting and the slot indexes;
    - backups.
  - §5 repeats that production equals `main`. `SPRINT-6-ACCEPTANCE.md` §15 says "production has them (recorded
    2026-11-18)".
  - These are production observations, which the CLAUDE.md hard rule forbids. They are also **stale**: the main SC3
    handover records production at 0063 on the owner's word.
  - An earlier suggested follow-up (2026-11-22) to remove them was never carried out (verified: the text is unchanged
    on `main`).
- **Already done:** §1 already keeps the counts with the owner, not in the repository.
- **Remaining actions:**
  1. Replace the "Verified" column with abstract statements ("checked read-only on <date>; values held by the owner")
     and a pointer to `docs/MIGRATIONS.md` for history.
  2. Remove the per-table facts.
  3. Mark the document historical ("first production release, 2026-11-21"); it is superseded by `RELEASE-1.md`.
  4. Apply the same to `SPRINT-6-ACCEPTANCE.md` §15.
- **Related, owned elsewhere:** `RELEASE-1.md` §3–§4 hold similar observations: deployment times, "existing data
  identical", runtime errors. The coordinator should route that file to the SC3 main owner.
- **Risk:** low sensitivity, but a hard-rule breach in a public repository; staleness can mislead migration planning.
- **Acceptance:** grep the two files for migration numbers stated as production facts, data facts and dates of
  production reads: none remain. `pnpm format:check` passes.
- **Complexity:** S. **Priority P2** (rule compliance, no user impact).
- **Last verified:** 2026-12-16, `main` 96fdd277.

### SC3-AC-02 — Production database host in public code

- **Status and evidence:**
  - `apps/web/src/lib/smart-cellar-write-target.ts` lists the production Supabase host in `PRODUCTION_DATABASE_HOSTS`.
    It is a **denylist** that keeps every Smart Cellar write gate closed against production unless the explicit
    release authorisation holds (`smart-cellar-release.ts`).
  - The same literal host appears in about 17 files: Smart Cellar gate tests, `.github/workflows/*-catalog.yml`,
    `scripts/catalog-tools/*`, `scripts/storage-backup/*`, `scripts/migration-audit/*`.
  - Introduced 2026-11-17 to 2026-11-19 by several workstreams.
  - This contradicts CLAUDE.md "no production URLs … in code". The host is not secret in practice: the public client
    bundle carries the same Supabase URL. It is still an observation about production in a public repository.
- **Remaining actions:** an owner decision, either:
  - (a) record a documented exception (the denylist is a safety control, and the URL is public by design), and keep
    it in one module that the others import; or
  - (b) move the host to CI/Vercel configuration, and have the code refuse writes when that configuration is missing.
  - (b) touches several workstreams' scripts and workflows, so it needs one owner (INF) and one PR.
- **Risk:** removing the denylist without a replacement would weaken the production write guard. Never delete it
  without the replacement in place.
- **Acceptance:** the decision recorded in `OWNER-DECISIONS.md` or an ADR. Under (b), `smart-cellar-write-target.test.ts`
  and `smart-cellar-release.test.ts` keep proving that production writes stay refused without the authorisation.
- **Complexity:** M under (b), S under (a). **Priority P2.** This file deliberately does not repeat the host.
- **Last verified:** 2026-12-16 with `git grep`.

### SC3-AC-03 — Physical-device acceptance gaps

- **Already done:** the owner's iPhone acceptance of Release 1 on production (six checks passed, 2026-12-06,
  `RELEASE-1.md` §4).
- **Still open:**
  - **Android Chrome:** the whole `SPRINT-6-ACCEPTANCE.md` §10 table is unchecked.
  - **`SPRINT-10-3D-POLISH-REPORT.md` §8:**
    - item 2, reduced motion;
    - item 3, zoom limits;
    - item 4, rings on ebony and white lacquer, including a person with a colour-vision deficiency;
    - item 5, context loss under memory pressure;
    - item 6, heat and battery: 10 minutes on a 30 × 30 rack with placeholders;
    - item 7, frame rate from the device's own tools only.
  - **`SPRINT-10-3D-POLISH-REPORT.md` §9b:**
    - 44 px chips and the edge fade on a real phone;
    - the "tap again" line read aloud by VoiceOver and TalkBack;
    - no visible jump on a slow network;
    - the existing view after an iOS memory-pressure loss with Quick Add open.
  - **`SPRINT-7.2-REPORT.md` §8:** large racks (hundreds of free spots) on a mid-range phone.
    - Software-rendered benches cannot verify GPU cost: 30 × 30 half full draws about 289k triangles while adding.
    - Adaptive detail is already in place (`ghostRadial`: 16/12/10 segments).
- **Remaining actions:** the owner runs the checklists on iPhone Safari (including the installed app) and on an Android
  phone with Chrome. Record model, OS, browser, pass/fail and a screenshot of any failure, kept owner-side.
  - If large racks stutter or heat up: lower the placeholder detail further in `three/ghost-bottle.ts`. That is one
    constant, with no change to behaviour.
- **Dependencies:**
  - APP-001 (public launch device gate);
  - INF-002 (a staging review cellar, so production data is never needed for the large-rack test).
- **Acceptance:** every listed item passed or has an accepted exception, with the evidence reference owner-held.
- **Complexity:** M (owner time). **Priority:** P1 if Smart Cellar 3D is part of the public-launch scope (a
  release-readiness gate), otherwise P2.

### SC3-AC-04 — Brass wall pegs' back board

- **Issue:** with brass pegs, the board takes the brass colour and reads as a heavy gold slab (`SPRINT-6-ACCEPTANCE.md`
  §13 #1).
- **Existing proposal:** board role `frame` → the place's wood tone for metal pegs; one line in
  `storage3d/families.ts` plus the classic/premium parity test (`SPRINT-10` §6). No spot moves.
- **Next action:** the owner decides; then the change and a screenshot.
- **Complexity:** S. **Priority:** P3.

### SC3-AC-05 — Appellation line shift

- **Verified on `main`:**
  - `smart-cellar-3d.tsx` adds the appellation fact only when the wine's details arrive (`mine?.wine.appellation`,
    ~line 945), so the panel's buttons move down one line once.
  - "In cellar" is already reserved while loading (`pendingFor`).
- **Fix:** the placement API says whether the wine has an appellation, and the panel reserves the line.
  - This is an additive API field: `SmartPlacementView`, `server/smart-cellar/*`, and the domain view type.
  - Add a test: the panel's button position does not change between "taken out" and "details loaded".
- **Complexity:** S–M. **Priority:** P3.

### SC3-AC-06 — Read-only notice placement

- **Status:** `SPRINT-6-ACCEPTANCE.md` §13 #4 suggested moving the one-line read-only note above the advice options.
  Verified on `main`: `placement-panel.tsx` renders `<AdvicePanel>` (~line 436) before the note
  (`data-testid="placement-read-only"`, ~line 609).
- **Next action:** move the note above the advice; update the e2e that asserts it.
- **Complexity:** S. **Priority:** P3.

### SC3-AC-07 — Advice weights with real cellars

- **Status:** ADR-009 §3 fixes the weights. `SPRINT-6-ACCEPTANCE.md` §16 item 5 asks for a review against real cellars
  on a preview. No record of that review exists in the repository.
- **Next action:** after INF-002, review the advice on synthetic review cellars that mimic real ones, then on the
  owner's own cellar with consent. Any change of weights is an ADR-009 amendment with its unit tests
  (`packages/domain` advice tests).
- **Privacy:** never other people's cellars without consent.
- **Complexity:** M. **Priority:** P3 (quality, not safety).

### SC3-AC-08 — Placeholder visibility on light furniture

- On white lacquer the glass placeholders are deliberately faint (screens: `7.2-quick-add-furniture.jpg`).
- Opacity and tone now live in `features/cellar/three/ghost-bottle.ts`, the one source after #134/#200.
- **Next action:** the owner judges it on a device (SC3-AC-03 item 4); if needed, adjust one constant and re-run
  `e2e/quick-add.spec.ts` plus the screenshot spec.
- **Priority:** P3.

### SC3-AC-09 — "Show empty spots" toggle

- Deferred on purpose: add mode already shows the empty spots, and a second mode with the same picture but different
  taps adds a state without a use.
- **Next action:** none unless the owner asks; it can reuse the same placeholders.
- **Priority:** P3.

### SC3-AC-10 — "Position" vs "spot"

- The sheet and toasts say "shelf 3 · spot 3"; the add flow, racks and inspection say "Position".
- About 15 keys per language are involved, so this is a wording decision, not a key swap.
- **Next action:** the owner chooses the word, then one copy PR coordinated with RED (shared copy ownership).
- **Priority:** P3.

### SC3-AC-11 — 3D pointing into bins and the neutral picture

- **Today:** bins with more than one bottle per cell, and places drawn by the neutral picture, offer free spots only
  through the accessible list (`spotMarkers` returns null). This is by design: the picture does not say where in a
  pile a new bottle lies.
- **Idea:** offer the next place in a pile (`pileOf`) as one target per compartment.
- **Dependency:** the depth/ordinal semantics of SC3-003-C. Quick Add beyond index 1 is one of #132's seven activation
  preconditions.
- **Priority:** P3. Owner scope decision.

### SC3-AC-12 — Local-only e2e failures

- **Observed 2026-11-22** in this session's container, on `main` 835a68c and on the sprint branch alike:
  - `cellar3d.spec.ts:171` (= #102, tracked as SC3-005);
  - `cellar3d.spec.ts:293`;
  - `racks.spec.ts:371`.
- Full CI was green for the same suites, so they are environment- or timing-dependent (software rendering, a loaded
  machine).
- **Next action:** TST-001 reproduces them in the CI image with `--repeat-each`, and fixes the test or files an issue
  per test.
- **Status:** UNVERIFIED in a new container. **Priority:** P3.

### SC3-AC-13 — Support and monitoring for placement

- `SPRINT-6-ACCEPTANCE.md` §16 item 7 asked for:
  - monitoring of the move and advice endpoints' errors after activation;
  - a support answer for "my bottle is not where the app says".
- `BETA-OPERATIONS.md` has no placement-specific entry (verified by search).
- **Next action:** add one runbook line covering:
  - where runtime errors of `/api/smart-cellar/*` show;
  - the answer ("Undo", or move it back; the bottle's position is ordinary data);
  - escalation.
- Coordinate with CST-002 (system health probes) and APP (support).
- **Priority:** P2. Release 1 is live, so this concerns users now.

### SC3-AC-14 — Branch cleanup

- `claude/adoring-cori-jn7num` has 0 commits not in `main` (verified 2026-12-16), so it is safe to delete.
- Deletion is an owner action (the proxy blocks agent deletes).
- **Priority:** P3.

## Reconciliation

- **Resolved claims:**
  - `e2e/admin-system.spec.ts:67` failed on `main`'s CI after #114 and #118 (Nov 22). It passed on #121's full CI and
    on every `main` CI run up to 96fdd277. **Closed**; no task.
  - The Sprint 6 "hosted isolated preview" activation dependency (§16 item 2) is now INF-001/INF-002 (#214, #215).
    Treat it as a duplicate there.
- **Missing from #238's branch cleanup list (SC3-007):**
  - `claude/sc3d-3d-polish-bqvck4`: #135, closed and replaced by #200, 26 commits not in `main`;
  - `claude/sc3d-release-1-docs-bqvck4`: #201, squash-merged.
  - The coordinator should pass these to the SC3 main owner. Both likely need deletion after a content check; not
    verified here.
- **Contradictions:**
  - `PRODUCTION-RELEASE.md` states production migration facts from 2026-11-21 that are now stale (SC3-AC-01).
  - CLAUDE.md's "no production URLs" rule versus the production host in code (SC3-AC-02).
- **Duplicate or obsolete PRs:** none from this session; #105, #118 and #121 are merged.
- **Local-only work:** none (the container was replaced; everything was pushed before).
- **Missing GitHub items (proposed, not created):**
  - SC3-AC-01, SC3-AC-02, SC3-AC-05 and SC3-AC-13 as issues;
  - SC3-AC-03 as an owner checklist issue under APP-001.
- **Cross-workstream:**
  - INF: SC3-AC-02, INF-002 for AC-03/AC-07;
  - TST: AC-12;
  - RED: AC-10;
  - APP: AC-03, AC-13;
  - CST: AC-13;
  - BAK: the AC-01 rule matches #240.
- **Deferred or rejected:** the plus symbols (rejected by the owner), the toggle (AC-09), gold discs (replaced).
- **Manual owner-only actions:**
  - device checks (AC-03);
  - look and wording decisions (AC-04, AC-08, AC-10);
  - the host decision (AC-02);
  - the branch deletion (AC-14).

## Submission summary

| Priority | Count | IDs                                                                               |
| -------- | ----- | --------------------------------------------------------------------------------- |
| P0       | 0     | —                                                                                 |
| P1       | 1     | SC3-AC-03, conditional: P1 only if 3D is in the public-launch scope, otherwise P2 |
| P2       | 3     | SC3-AC-01, SC3-AC-02, SC3-AC-13                                                   |
| P3       | 10    | SC3-AC-04 … SC3-AC-12, SC3-AC-14                                                  |

**Total 14.** Hard release blockers: none for the live Release 1. For a public launch, SC3-AC-03 is a gate.

**New, not previously tracked in GitHub:**

- AC-01 and AC-02 (both rule compliance);
- AC-05, AC-06, AC-07, AC-11 and AC-13;
- the two branches missing from #238's cleanup list.

**Access limitations:**

- No hosted state was read. Production and staging are as recorded in other documents, otherwise UNVERIFIED.
- The local failures of AC-12 could not be re-run in this new container.

The session considers this handover complete for its own history.
