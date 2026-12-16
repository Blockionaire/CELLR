# Workstream handover — Redesign 2.0

- Workstream ID / session ID: RED / `redesign-ui` (the claude.ai project "CELLR - UI redesign": the Redesign 2.0 threads
  for phases 0 to 3g and the phase 4 preflight). The same project also built preview isolation and the review cellars;
  those are in the supplemental file [infrastructure-security-redesign-ui.md](infrastructure-security-redesign-ui.md).
- Status: SUBMITTED
- Verified on (UTC/date): 2026-12-16
- Main SHA / branch SHAs inspected: `main` `96fdd27` (merge of #230). Open pull requests read at their heads: #214
  `f4d0ddb6`, #215 `9142f0de`, #198 `67ea6155`, #131 `1124277a`, #143 `3db10190`, #132 `6114f948`, #208 `ea042433`,
  #225 `475a52f9`, #229 `f6d1d4d2`. Local-only branches read from the bundle (§ "Local-only work"): heads in the table
  there.
- Evidence and access limits (including local-only state):
  - Read: the whole project history (owner messages, thread reports, decision cards), the project's notes, the
    project's shared files, `main`, every pull request named here through the GitHub REST API, and the bundle of
    local branches (verified and fetched into a scratch clone; nothing pushed).
  - Done for this handover: trial merges with `git merge-tree` (no working tree, nothing written to GitHub) of every
    local branch against `main`, and of the local integration branch against nine open pull requests.
  - Not re-run: builds, unit tests, end-to-end runs, measurements. Every test result and number below is the
    session's own earlier lab result, reported as such.
  - Not checked: any hosted state (hosting project, databases, flags, deployments). Everything hosted is UNVERIFIED
    here; owner-held evidence is named by title only.
  - The container in which phase 3 was built is not reachable from the handover session. The bundle is the only copy
    this handover could verify.

## Scope and history

**Intended outcome.** One coherent, premium evolution of CELLR's own design system across every route, in phases 0
to 7 that the owner approves one at a time. Plan of record: `docs/sprints/redesign-2/README.md`; scope per route:
`ROUTE-REGISTER.md`; decisions: `DECISIONS.md` (on `main`) and `PHASE-3.md` §6 (local only, see below).

**Phases as the owner defined them (2026-12-10).** 0 audit; 1 design system and prototypes; 2 app shell, navigation,
Home; 3 cellar, wine page, wishlist, locations and 3D presentation; 4 scanner, add-wine flows, Sommelier; 5 Insights,
taste profile, tasting notes, ratings, social; 6 account, onboarding, subscription UI, admin, remaining routes; 7
final consistency, performance, accessibility, regression and release-readiness review.

**Where it stands (verified 2026-12-16).**

| Phase             | Pull requests          | Built | Pushed | Merged                 | Deployed / accepted                                                                                           |
| ----------------- | ---------------------- | ----- | ------ | ---------------------- | ------------------------------------------------------------------------------------------------------------- |
| 0                 | none (report)          | n/a   | n/a    | n/a                    | approved by the owner 2026-12-10                                                                              |
| 1a, 1b, 1c, 1d    | #205, #206, #207, #209 | yes   | yes    | 2026-12-11             | deployment follows a merge to `main` by itself; hosted state UNVERIFIED here                                  |
| 2a, 2b            | #210, #211             | yes   | yes    | 2026-12-13             | same; the session reported CI on `main` green after each merge                                                |
| 2c (Home)         | #212                   | yes   | yes    | 2026-12-13 (`d16be80`) | approved by the owner; real-phone check never done (RED-040)                                                  |
| P3 (translations) | #213                   | yes   | yes    | 2026-12-13 (`1dcd283`) | same                                                                                                          |
| 3a to 3e, 3g      | nine local drafts      | yes   | **no** | no                     | direction accepted 2026-12-15; **no** visual acceptance, **no** go to push or merge                           |
| 4                 | none                   | no    | no     | no                     | read-only preflight only; ten owner decisions open; the Sommelier half exists in another workstream (SOP-001) |
| 5, 6, 7           | none                   | no    | no     | no                     | not started; each needs the owner's explicit go                                                               |

**Standing rules of the owner for this workstream** (all still in force; do not ask again):

- Each phase starts only on his explicit go. One scoped pull request per phase part. A go for a merge covers only the
  automatic production deployment of that merge.
- Presentation layer only: no change to business logic, schema, flags, environment variables, AI prompts, billing, API
  contracts, privacy or feature gates outside an explicitly approved presentation change. No new runtime dependency.
  The repository is public: only legally free sources, no UI Stacks Pro or Commons Clause code, no unverified licence.
- Two equal goals: technical design quality and visibly better perceived quality. An existing part is replaced only
  when the new one is demonstrably more beautiful, easier or functionally better ("change in itself is not an
  improvement"). No arbitrary scores without reasoning.
- Per changed route: before and after pictures on identical synthetic data, Maison and Noir, Dutch and English, phone
  (from 320 px) and desktop, interaction tests, performance check, accessibility check, full functional parity.
- Honest UI: no made-up progress, simulated reasoning, invented scores or trends. Only what the backend really gives.
- Never weaken an assertion, remove a test or raise a timeout without a proven cause.
- Lab numbers are never presented as production speed. Compare production and a prototype only on the same dataset.
- For phase 3 and everything after it, until he says otherwise: **no push that can start a hosted preview**, no merge,
  no deployment, no hosted change, no migration, no paid AI call. Publishing waits for his separate confirmation that
  preview isolation is proven (INF-001).

**Decisions already taken (summary; full text in the repository documents named).**

- Phase 1d (2026-12-10/11), `DECISIONS.md`: Home variant A (Editorial); cellar keeps the existing bottle cards with
  variant A's compact controls; racks variant C (premium 2D miniature) only from real Rack Builder configurations;
  wine page keeps its hero and gets anchor navigation; Sommelier 1d direction; Insights keeps its page and becomes
  more interactive in phase 5; scanner variant A on phones and B on tablet and desktop, torch only where the device
  reports it; multi-bottle 1d direction with a more compact review. Five behaviour decisions: three figures on Home
  yes; filter, sort and view in the URL yes (nothing personal in the URL); the cellar keeps a way to Insights; chart
  links to a filtered cellar yes; choosing a rack place when adding a bottle yes, optional.
- Phase 2 review (2026-12-13), `DECISIONS.md` §5 and `PHASE-2C.md` §10: Home's suggestion order (at its best, then
  drink soon and still in its window, then other suitable wines with a reliable window; none gives the question hero);
  shelf title "Tijd om te openen"; P3 criteria.
- Phase 3 review (2026-12-15), `PHASE-3.md` §6.1 (local only): the table of twenty-three decisions per part. Rejected
  or removed on his word: coloured dots as bottles in racks; a floating "Fles openen" button; the taste radar that
  repeated the scales; gliding cards on filter taps (removed because taps were lost); a needless sort button on the
  collection; manual section configuration in the Rack Builder.
- Deferred by him: the "Schap" cellar view (product backlog); ratings (phase 5); a consistent way back across the app
  (phase 4); search over the whole history (proposal only); racks in production (after #131, #132, #143, #208 and a
  separate go).

**Original documents.** On `main`: `docs/sprints/redesign-2/` (17 documents), `docs/sprints/sommelier-interactive-ux/
HANDOVER-REDESIGN.md`. Local only (in the bundle): `PHASE-3.md`, `PHASE-3A-CELLAR.md`, `PHASE-3B-WINE.md`,
`PHASE-3B-FONTS.md`, `PHASE-3C-RACKS.md`, `PHASE-3E-COLLECTION.md`, `PHASE-3G-PERF.md`, `PHASE-3-FIXTURES.md`,
`PHASE-3-INTEGRATION.md`, `PHASE-3-IPHONE-CHECKLIST.md`. Owner-held, outside the repository: the phase reports, the
Dutch decisions register of phase 3, the nine pull request descriptions and the phase 4 plan (§ "Manual owner-only
tests/actions and evidence references").

## Current inventory

Seed IDs are kept as parents: **RED-001** = RED-010 to RED-044; **RED-002** = RED-050 to RED-074. Class: B release
blocker for this workstream's own release, F wanted functionality, O optional improvement, D deliberately deferred.

| Stable task ID | Title                                                                   | Priority | Class | Status                                            | GitHub / code reference                         | Dependencies                        | Owner approval                    |
| -------------- | ----------------------------------------------------------------------- | -------- | ----- | ------------------------------------------------- | ----------------------------------------------- | ----------------------------------- | --------------------------------- |
| RED-010        | Preserve the local-only phase 3 and 3g work                             | P0       | B     | local-only; one verified copy (bundle)            | bundle, ten branches                            | none                                | needed for any transfer to GitHub |
| RED-011        | Publish the nine prepared pull requests as drafts                       | P1       | B     | built, local-only, not pushed                     | bundle; nine descriptions (owner-held)          | INF-001, RED-010, RED-012           | waits for isolation confirmation  |
| RED-012        | Reconcile the branches with current `main` and renumber the register    | P1       | B     | trial merges clean; versions collide              | `registry.ts`, `inventory.generated.json`       | RED-010; migration/register owner   | none (mechanical)                 |
| RED-013        | Whole end-to-end suite in CI on the top of the stack                    | P1       | B     | not run in CI (local runs only)                   | `ci.yml` dispatch                               | RED-011                             | none; result is a release gate    |
| RED-014        | Owner's visual acceptance of phase 3 on a real iPhone                   | P1       | B     | not done                                          | `PHASE-3-IPHONE-CHECKLIST.md` (local only)      | INF-001, INF-002, RED-011           | owner-only action                 |
| RED-015        | Merge sequence of phase 3, one pull request at a time                   | P1       | B     | not started                                       | order in § RED-015                              | RED-011 to RED-014, RED-016         | separate go per merge             |
| RED-016        | Server fixes: a history of 500 fails to load; bottle art read twice     | P1       | B     | built local-only (PR 8); decision card unanswered | `server/cellar/repository.ts`, `bottle-library` | RED-010; must merge before PR 5     | open decision                     |
| RED-017        | 3g trade-offs (a) to (d)                                                | P2       | F     | built as recommended; owner's answer open         | `PHASE-3G-PERF.md` §7 (local only)              | RED-014                             | open decision                     |
| RED-018        | Windowing for cellars above about 200 wines                             | P2       | F     | not built; known exception (616 ms)               | `features/cellar/cellar-collection.*`           | RED-015, review household 6         | follows RED-017 (c)               |
| RED-019        | Navigation pill in CSS instead of framer-motion                         | P3       | O     | not built                                         | app shell navigation                            | RED-015; shared shell ownership     | follows RED-017 (d)               |
| RED-020        | Fonts for every page (PR 6): measure on a real phone before merging     | P2       | F     | built local-only                                  | `claude/redesign2-3b-fonts`                     | RED-014                             | merge go                          |
| RED-021        | Racks prototype: four open design questions                             | P2       | F     | prototype built local-only                        | `PHASE-3C-RACKS.md` §8 (local only)             | RED-014                             | open decisions                    |
| RED-022        | Racks in production, and the chrome around racks, 3D and Rack Builder   | P2       | F     | not started; plan written                         | `PHASE-3C-RACKS.md` §4 to §6, §9                | SC3-002, SC3-003, BAK-002           | separate go, own visual review    |
| RED-023        | Resolve the conflicts with #143, #132 and #208                          | P1       | B     | conflict set verified by trial merge              | `PHASE-3-INTEGRATION.md` (local only)           | SC3-002, SC3-003, BAK-002           | orchestrator assigns merge order  |
| RED-024        | Stale redesign documents on `main`                                      | P2       | O     | corrected on the local branches only              | `README.md`, `ROUTE-REGISTER.md`, perf register | RED-011 or a docs-only pull request | none                              |
| RED-025        | Unsteady end-to-end tests handed to their owners                        | P2       | B     | each accounted for; none fixed outside phase 3    | table in § RED-025                              | TST-001, SC3, SCN, SOP              | none                              |
| RED-026        | Search over the whole history (server search)                           | P3       | D     | proposal only                                     | `/cellar/history`                               | none                                | product decision                  |
| RED-027        | "Schap" cellar view                                                     | P3       | D     | product backlog                                   | `DECISIONS.md` §1                               | none                                | product decision                  |
| RED-028        | Small leftovers of phase 3                                              | P3       | O     | listed, not built                                 | § RED-028                                       | RED-015                             | none                              |
| RED-040        | Real-phone check of phase 2 (shell, Home), already in production        | P2       | F     | never done                                        | `PHASE-2B.md` §9, `PHASE-2C.md` §9              | INF-001, INF-002; APP-001           | owner-only action                 |
| RED-041        | Home: choices the owner may overrule, and the newest-bottle proposal    | P3       | O     | built as chosen; proposal not built               | `PHASE-2C.md` §10                               | none                                | optional decision                 |
| RED-042        | `/tonight` carries the whole `sommelier` namespace on each navigation   | P3       | O     | accepted by the owner at the P3 merge             | `P3-TRANSLATIONS.md`                            | SOP-001                             | none                              |
| RED-043        | Photographer: five screens differ per run; in-app error page not shot   | P3       | O     | open since 2a and 2b                              | `PHASE-2B.md` §9                                | none                                | none                              |
| RED-044        | Accessibility: the "now" mark vanishes in forced colours                | P3       | O     | open issue, not fixed in phase 3                  | #224                                            | SOP-001 (shared file)               | none                              |
| RED-050        | Phase 4: the ten owner decisions                                        | P1       | B     | open since 2026-12-15                             | phase 4 plan (owner-held)                       | SCN-001, SOP-001                    | open decisions                    |
| RED-051        | 4a Scanner: the camera screen                                           | P2       | F     | not started (prototypes on `main`)                | `features/scan/*`, app shell                    | RED-050, SCN-001                    | phase 4 go                        |
| RED-052        | 4b Scanner: several bottles, compact review                             | P2       | F     | not started                                       | `features/scan/bulk-workspace.tsx`              | RED-051                             | phase 4 go                        |
| RED-053        | 4c Sommelier: acceptance and finish on top of the Premium stack         | P2       | F     | not started; do not rebuild                       | #225 to #229                                    | SOP-001, RED-050                    | phase 4 go; SOP decisions         |
| RED-054        | 4d Purchase check, Tonight, adding a bottle, one way back               | P2       | F     | not started; may slip                             | route register rows                             | RED-051, RED-053                    | phase 4 go                        |
| RED-055        | 4e Measure and accept phase 4, real devices                             | P2       | B     | not started                                       | #183 (M2)                                       | RED-051 to RED-054; APP-001         | owner-only action                 |
| RED-056        | Unsteady scanner test repaired at its cause (R29)                       | P2       | F     | recorded, not repaired                            | `scanner2-photos.spec.ts`; #193, #222           | RED-051; TST-001                    | none                              |
| RED-057        | Sommelier handover items 4 and 5: verify, do not redo                   | P2       | F     | reported solved in the Premium stack; UNVERIFIED  | `HANDOVER-REDESIGN.md`; #228, #229              | SOP-001                             | none                              |
| RED-058        | Answer cards "My choice / Also good / Why / Certainty"                  | P3       | D     | blocked by the backend (`answer.plan`)            | 1d prototype; `server/sommelier`                | SOI-001                             | product and AI decision           |
| RED-070        | Phase 5: Insights, more interactive                                     | P2       | F     | not started                                       | `/insights`; chart kit                          | RED-015 (URL state); phase 5 go     | phase 5 go                        |
| RED-071        | Phase 5: taste profile, journal and ratings, catalogue record, friends  | P2       | F     | not started                                       | route register rows                             | RAT-001, RAT-002 (#148), WIN-001    | phase 5 go                        |
| RED-072        | Phase 6: profile, import, onboarding, sign-in, about, admin (tokens)    | P3       | F     | not started                                       | route register rows                             | CST-002 (admin dashboards)          | phase 6 go                        |
| RED-073        | Phase 7: consistency, budgets, accessibility, final measurement, review | P1       | B     | not started                                       | `BASELINE.md`, `PERFORMANCE-REGISTER.md`        | every phase; APP-001                | phase 7 go; release go            |
| RED-074        | Merged redesign branches still on GitHub                                | P3       | O     | seven branches, all merged                        | § RED-074                                       | none                                | approval to delete                |

Counts: P0 1, P1 9, P2 17, P3 11; 38 tasks.

## Task detail

### RED-010 — Preserve the local-only phase 3 and 3g work

- Status and evidence: built and committed locally, never pushed (the owner's limit). The work exists in two places:
  the container of the thread "Fase 3 afronden en versnellen (3g)" (not reachable, lost when that container is
  reclaimed) and a git bundle in the project's shared files. The bundle was verified on 2026-12-16: complete history,
  ten branches, 197 commits on the integration branch beyond `f776f7a`, 174 files changed against `main`.
- Already done: bundle written 2026-12-16 00:29 UTC; SHA-256 recorded below; fetched into a scratch clone and read.
- Exact remaining actions: (1) the owner downloads the bundle from the project's files and keeps a second copy; (2)
  the orchestrator decides the transfer route in § "Local-only work and safe transfer plan"; (3) nothing is pushed
  before the owner's go.
- Relevant commits, branches, files: § "Local-only work".
- Dependencies and affected shared files: none.
- Risks: a single copy of about 23,000 added lines; loss means rebuilding phase 3. No secret, user data or
  production value is in the bundle (synthetic fixtures only; the session's statement, not re-audited line by line).
- Acceptance: `sha256sum` matches; `git bundle verify` passes; ten heads match the table.
- Migration / feature gate / rollback: none.
- Owner approval: needed for any push; not needed to copy the file.
- Complexity: S. Priority: P0, because every other RED-01x task depends on this one file.
- Last verified: 2026-12-16, bundle verified and fetched.

### RED-011 — Publish the nine prepared pull requests as drafts

- Status and evidence: nine branches built; descriptions written (owner-held, `redesign-3/prs/1` to `9`); pushed: no;
  reviewed by the owner: direction only (2026-12-15).
- Already done: per pull request the local gate (`format:check`, `lint`, `typecheck`, `test`), the architecture
  register steps of CLAUDE.md, targeted end-to-end specs, and one full local end-to-end run on the merged build.
- Exact remaining actions: after the owner confirms preview isolation (INF-001): restore the branches (RED-010),
  reconcile with `main` (RED-012), push each as its **own draft** in the order of the table below, set the bases as
  listed, paste the prepared descriptions, add the attribution lines, subscribe to CI.
- Pull requests, bases and register versions as prepared:

  | #   | Branch                             | Base          | Register | Content                                                                              |
  | --- | ---------------------------------- | ------------- | -------- | ------------------------------------------------------------------------------------ |
  | 1   | `claude/redesign2-3d-measure`      | `main`        | 1.25.0   | fixtures, stopwatch, comparison script, photographer; the phase 3 overview documents |
  | 2   | `claude/redesign2-3a-cellar`       | `main`        | 1.25.1   | `/cellar` grid and list: compact head, state in the URL, P1, P2, P9                  |
  | 3   | `claude/redesign2-3b-wine`         | `main`        | 1.25.2   | `/cellar/[vintageId]`: anchors, explorable drinking window, taste scales, P6         |
  | 4   | `claude/redesign2-3c-racks`        | `main`        | 1.25.3   | racks prototype in the gated gallery and the integration plan; no production code    |
  | 5   | `claude/redesign2-3e-collection`   | 3a            | 1.25.4   | `/wishlist`, `/wishlist/add` details step, `/cellar/history`; contains 3a            |
  | 6   | `claude/redesign2-3b-fonts`        | 3b            | 1.25.5   | stand-in fonts for display text on every page                                        |
  | 7   | `claude/redesign2-3g-perf`         | 3e            | 1.25.6   | large-cellar performance, structural fix for lost taps                               |
  | 8   | `claude/redesign2-3g-server-fixes` | `main`        | 1.24.4   | two server reads (RED-016)                                                           |
  | 9   | `claude/review-dataset-phase3`     | #215's branch | 1.24.3   | review households 6 to 8 (INF supplemental, INF-RUI-11)                              |

- Dependencies and affected shared files: `messages/{en,nl}.json`, `registry.ts`, `inventory.generated.json`,
  `README.md`, `ROUTE-REGISTER.md`, `PERFORMANCE-REGISTER.md` of redesign-2, `packages/domain/src/filters.ts` (three
  search helpers, tested), `globals.css` (`.sticky-bar`).
- Risks: a push of any branch starts a hosted preview build; that is why nothing was pushed. No migration, no new
  dependency, no workflow change, no flag, no environment variable (verified in the diff against `main`: nothing
  under `supabase/`, no `package.json` or lockfile change, `.github/` untouched except through #215 in PR 9).
- Acceptance: nine drafts open, each with green required checks; descriptions name the changed snapshots.
- Feature gate / rollback: none; the racks prototype sits behind the existing gallery gate (closed on production).
- Owner approval: his confirmation of preview isolation; then publishing as drafts is covered by his message of
  2026-12-13. Merging is not.
- Complexity: M. Priority: P1. Last verified: 2026-12-16 (bundle heads, trial merges).

### RED-012 — Reconcile the branches with current `main` and renumber the register

- Status and evidence: every branch was cut from `f776f7a`; `main` is two documentation commits further (#230).
  Trial merges on 2026-12-16: all eight redesign branches and the integration branch merge into `main` **without
  conflict**; `claude/review-dataset-phase3` conflicts only in `registry.ts` (it sits on #215, 36 commits behind).
- Version collisions found (verified by reading `registry.ts` at each head): `main` is already **1.24.0**; #215 carries
  1.24.0; #214 and #132 both carry 1.24.1; PR 9 has 1.24.3 and PR 8 1.24.4; phase 3 uses 1.25.0 to 1.25.6 while #225 to
  #229 use 1.25.0 to 1.29.0 and #208 uses 1.25.6; #131 and #143 are still at 1.23.16 and 1.23.18.
- Exact remaining actions: one integration owner assigns the version line for all streams; at each merge: merge `main`
  into the next branch, run `pnpm architecture:inventory`, commit what it writes, take the next free version, set
  `reviewedOn`, read the real diff again. Merge commits only, never squash; after a base branch merges, set the next
  pull request's base to `main` by hand (branches are not deleted on merge; `RISK-REGISTER.md` R26, R27).
- Acceptance: `pnpm --filter @cellr/web exec vitest run src/server/system` green on every branch after renumbering.
- Owner approval: none. Complexity: S per branch. Priority: P1. Last verified: 2026-12-16.

### RED-013 — Whole end-to-end suite in CI on the top of the stack

- Status and evidence: end-to-end tests do not run on pull requests. The last full run was local, on the merged
  build of phase 3 and 3g: 1,890 tests, 1,613 passed, 269 skipped, 8 failed; design suite 220 passed. All eight
  failures are in screens phase 3 does not change and were repeated on `main` (RED-025).
- Exact remaining actions: after RED-011, dispatch the CI workflow by hand on the top branch of the stack (the
  runbook in `MERGE-PREFLIGHT.md` §8), read the job logs, and account for every failure against the table in
  RED-025. Watch `cellar3d.spec.ts:298`, `home-hero.spec.ts:158` and `sommelier-interactive-polish.spec.ts:205`.
- Acceptance: a green run, or every failure shown to fail equally on `main` with its owner named. The owner called
  this run a separate release gate (2026-12-15).
- Dependencies: TST-001 (shard balance, the 30-minute limit, #77, #222). Complexity: S. Priority: P1.

### RED-014 — Owner's visual acceptance of phase 3 on a real iPhone

- Status: not done. The owner accepted the direction on 2026-12-15 and said explicitly that this is not the visual
  acceptance.
- Already done: the checklist (`PHASE-3-IPHONE-CHECKLIST.md`, seven sections: before you start, cellar, wine page,
  wishlist, history, racks prototype, across every screen), a self-contained visual report with embedded before and
  after pictures (owner-held).
- Exact remaining actions: a shielded review build on staging with the review cellars (INF-001, INF-002, and
  household 6 for the 1,000-wine case), then the owner walks the checklist on his iPhone in Safari and as installed
  app. Open for his eye in particular: the cellar's head; the vertical rail on the wine page from 1280 px; the racks
  prototype (RED-021); the collection.
- Risks: every number so far is a lab number on one cloud machine with a slowed CPU and synthetic data.
- Owner approval: this is the approval. Complexity: S for the session, owner time about an hour. Priority: P1.

### RED-015 — Merge sequence of phase 3

- Status: not started; no merge go exists for any phase 3 pull request.
- Order prepared: #214, #215, PR 9, PR 8, then PR 1 to 7 in number order. PR 8 must merge before PR 5 (the 500-bottle
  history test relies on the server fix). PR 2 alone keeps view transitions off by refusing
  `document.startViewTransition` (`still-transition.ts`); PR 7 replaces that by a structural fix: merge both, or
  accept the patch in between.
- Exact remaining actions per merge: current preflight (parallel releases, register version, CI, production impact,
  rollback point noted), merge commit, then check the production deployment, runtime errors and CI on `main` before
  the next one. One at a time: CI on `main` cancels a run in progress on the next push.
- Rollback: the hosting platform's instant rollback to the previous production deployment (`MERGE-PREFLIGHT.md` §7).
- Owner approval: a separate go per merge. Complexity: M. Priority: P1.

### RED-016 — Server fixes found in phase 3 (PR 8)

- Status and evidence: built local-only as one commit (`2a3413b3`, 5 files, 164 insertions: `server/cellar/
repository.ts`, `server/bottle-library/repository.ts`, their tests, the register). Both faults exist on `main`:
  (1) `/cellar/history` with 500 departed bottles shows an error page locally, because the list of bottle ids no
  longer fits in the request address; the fix reads the person's own scores in parts. (2) a wine's bottle art is
  read twice per page render; the fix asks a few wines' art by GET.
- Already done: unit tests for both; the history test passed 4 of 4 with the fix; merges without conflict on #132.
- Exact remaining actions: the owner answers the open decision card (build as one bug-fix pull request, recommended,
  or only document). Then publish with RED-011. This is the one part of phase 3 that is **not presentation**: it
  changes server reads (no contract, schema or authorisation change).
- Risks: without it, a household with a long history cannot open its history; severity for real users UNVERIFIED
  (it needs 500 departed bottles).
- Acceptance: `history` end-to-end test with a 500-bottle history green; no duplicate read in the server render.
- Owner approval: open. Complexity: S. Priority: P1 (a functional bug on `main`).

### RED-017 — 3g trade-offs (a) to (d)

- Status: built as the session recommended; the owner has not answered. Text: `PHASE-3G-PERF.md` §7.
  - (a) The view switch moves differently: the pill still slides, the word appears in place, colours change at once.
    The old motion cost 430 ms of work at 160 wines. Recommendation: keep.
  - (b) The racks and 3D scripts (about 30 KB) are fetched once the cellar is idle. Alternative: only on intent, and
    then the first switch waits for the download. Recommendation: keep.
  - (c) 1,000 wines: accept the exception now and build windowing as its own pull request (RED-018), or
    `content-visibility` from card 201 (switch about 200 ms, scrolling past card 200 five times rougher; not
    recommended).
  - (d) A small shell pull request for the navigation pill (RED-019). Recommendation: do it, measured before and after.
- Measurement of record (lab, `main` `1dcd283` against the merged build `8a354af`, alternating on one machine, twenty
  runs a side for daily taps): P1 120 ms (budget 200), P2 72 ms (budget 100), P6 0.018 (budget 0.05), P9 met (median
  9 and 9 missed frames against 16 and 12), a key at 250 wines 64 ms (target 100), zero lost taps or keys (up to 8 of
  8 on `main`), zero wrong screens (17 on `main`), memory at 1,000 wines 13 MB (42 to 65), the cellar's own
  JavaScript 34.3 KB (48.5). Not met: the 1,000-wine switch after scrolling through every card, 616 ms (120 to 184 ms
  before that); "Cellar to Home" 56 ms against 48.
- Owner approval: open decisions. Complexity: S. Priority: P2.

### RED-018 — Windowing for cellars above about 200 wines

- Status: not built. Cause proven: once every card is in the page, the browser's hit testing runs over about 34,000
  elements on each tap.
- Exact remaining actions: after phase 3 merges, a pull request that keeps only the cards near the screen in the
  page; no library unless measurement shows the plain approach fails (the plan's rule); measure on review household 6
  with the stopwatch of PR 1; keep search, counts, URL state, the card morph and keyboard order correct.
- Acceptance: the 1,000-wine view switch at most 200 ms also after a full scroll; no more missed frames than the
  measurement of record; `cellar-rapid.spec.ts` green.
- Complexity: M. Priority: P2.

### RED-019 — Navigation pill in CSS

- Status: not built. Estimated gain 20 to 30 ms on every tab tap on every page; closes "Cellar to Home" (+8 ms).
- Dependencies: the app shell is shared with phase 4a (a screen form without the tab bar) and with every workstream;
  assign one owner. Shared JavaScript budget P4.
- Acceptance: the same twenty-run measurement before and after; visual regression unchanged in both themes; reduced
  motion respected. Complexity: S. Priority: P3.

### RED-020 — Fonts for every page (PR 6)

- Status: built local-only on top of 3b. Lab: layout shift while loading Home 0.0066 to 0.0005, Scan 0.0243 to 0.0085;
  the shared stylesheet grows 0.4 KB.
- Open: the cellar's first paint came about 150 ms later in the lab (weak evidence, unexplained; the wine page, whose
  fonts did not change, moved too). The stand-ins only match where a device has the local fonts they name.
- Exact remaining actions: measure on a real phone before merging; if the later paint is real, drop or narrow the PR.
- Complexity: S. Priority: P2.

### RED-021 — Racks prototype: four open design questions

- Status: prototype built local-only at `/design/prototypes/racks` (gated). Decided by the owner and built: sections
  from geometry, closed doors drawn open with a sentence, furniture colours equal in both themes, capsule colours as
  recognition colours with a note, readiness layer optional and off, free places at least 3:1 everywhere, far view of
  big metal racks, tapped part drawn first on zoom (first frame 1,007 to 244 ms, CPU 4x).
- Open for the owner: (1) is the far view of the 900-place rack good enough, or should the rails vanish from afar;
  (2) the threshold below which a rack is shown in sections (judge on his own phone); (3) a shortcut from a cellar
  card to the racks; (4) lighting a wine in 3D. All four feed RED-022.
- Known: the whole 900-place rack is complete only after about 1.5 s on the slowed CPU; three `wip(racks)` commits
  are kept in the branch history on purpose.
- Complexity: S. Priority: P2.

### RED-022 — Racks in production, and the chrome around racks, 3D and Rack Builder

- Status: not started. The route register rows "`/cellar` (racks, 3D)" and "`/cellar/builder`" (tokens on the chrome
  only) wait with it. The production rack code, the 3D engine and the placement logic were read, never changed.
- Plan: `PHASE-3C-RACKS.md` §4 (what it touches), §4.1 (from a wine to its places: `/cellar?unit=…&wine=…&view=racks`
  or `3d`), §5 (sequence), §6 (requirements), §9 (the parallel pull requests).
- Blocked by: #131 (updated to `main`), #143, #132, the order of #208 relative to #143, and the owner's separate go.
  #132 adds `reachable()` for bottles behind another; the prototype's adapter duplicates that rule (`covered`) until
  the integration. #143 adds an owner per bottle that a production rack figure must name.
- Must keep: exact positions, capacity, empty places, selectable bottles, Smart Cellar, Shared Racks, the 3D engine,
  every Rack Builder geometry, the existing grid in the move, where and spot-picker sheets. No hardcoded furniture.
- Also repairs here: the unsteady 3D test `storage-gallery.spec.ts` (glass door, phone, software WebGL; R29).
- Owner approval: separate go and its own visual review. Complexity: L. Priority: P2.

### RED-023 — Resolve the conflicts with #143, #132 and #208

- Status and evidence (trial merges of the local integration branch on 2026-12-16):
  - #143: `cellar/[vintageId]/page.tsx`, `features/cellar/cellar-screen.tsx`, `features/cellar/vintage-screen.tsx`,
    `registry.ts`.
  - #132: the same three plus `cellar/page.tsx`, `.github/workflows/ci.yml`, `inventory.generated.json`,
    `registry.ts`, `docs/sprints/smart-cellar-3d/README.md` (#132 also conflicts with `main` itself).
  - #208: the same three plus `apps/web/playwright.config.ts`, `registry.ts`.
  - #131, #198, #214, #215, #225, #229: `registry.ts` only.
- Already done: `PHASE-3-INTEGRATION.md` (file by file, the shared translation layer, order and rules); 3b kept
  `placeValue` and `BottleSpot` textually identical to keep the #143 merge small; no other stream's branch was touched.
- Exact remaining actions: the orchestrator fixes the order (phase 3 first or the Shared Racks stack first); whoever
  merges second resolves by the strategy in that document and re-runs the cellar, wine and Shared Racks specs. Also
  check `features/wine-ratings/ratings-panel.tsx` against #148 (3b adds two optional props, `flush` and `headline`).
- Complexity: M. Priority: P1 (major dependency between RED, SC3 and BAK).

### RED-024 — Stale redesign documents on `main`

- Evidence: `README.md` of redesign-2 on `main` still says 2c is "in review again; not merged" and P3 "not merged";
  `ROUTE-REGISTER.md` says `/` is not merged and the shell "not started"; `PERFORMANCE-REGISTER.md` has the same P3
  row. #212 and #213 merged on 2026-12-13 (verified). The local branches correct all three.
- Exact remaining actions: nothing if RED-011 is published soon; otherwise a docs-only pull request with these rows.
- Complexity: S. Priority: P2.

### RED-025 — Unsteady end-to-end tests handed to their owners

Reproduction and acceptance criteria per test: `PHASE-3.md` §5 and §7 (local only). None was weakened or skipped.

| Test                                                                      | Seen                                                                 | On `main`             | Proposed owner         |
| ------------------------------------------------------------------------- | -------------------------------------------------------------------- | --------------------- | ---------------------- |
| `cellar3d.spec.ts:298` (3D panel does not reopen with Enter after Escape) | 3 of 43 in the first round, green in the final run                   | same ignore window    | SC3 (not a regression) |
| `cellar3d-premium.spec.ts:124`                                            | fails                                                                | fails the same way    | SC3                    |
| `scan-records.spec.ts:204` and `:438`, `scan-resolver.spec.ts:145`        | contrast findings on suggestions; once two model calls for one label | as often (11 v 9/144) | SCN, RED-051           |
| `taste.spec.ts:30`                                                        | contrast finding on a tab right after a tap                          | also (1 of 5)         | RED-071                |
| `sommelier-interactive-polish.spec.ts:205`                                | 1 of 18 with phase 3                                                 | 0 of 17               | SOP (screen unchanged) |
| `home-hero.spec.ts:158`                                                   | once in the first run, then 1 of 28; green in the final run          | not reproduced        | RED (watch in CI)      |
| `cleanup.spec.ts:226`                                                     | now and then until 3b merges (3b removes the cause)                  | now and then          | RED-015                |
| `racks.spec.ts:183` (phone)                                               | once out of its 30 s on a loaded machine                             | not reproduced        | SC3 / TST              |
| `insights.spec.ts:113` (R28)                                              | 1 of 10 at the phase 1 preflight, cause not found                    | yes                   | RED-070 / TST          |
| `storage-gallery.spec.ts` glass door; `scanner2-photos.spec.ts` (R29)     | second attempt needed in some full runs                              | yes                   | RED-022; RED-056       |

Finding worth keeping: accessibility audits taken right after a tap or during a 150 ms colour fade fail now and then
under load; the fix is to wait for the end state, never to weaken the audit. Priority: P2.

### RED-026 — Search over the whole history

- Status: proposal only, on the owner's word. Today the history searches the newest 500 loaded bottles and says so
  while a search runs ("Alleen je 500 meest recente flessen worden doorzocht."). A full search needs a server search.
- Priority: P3, deferred.

### RED-027 — "Schap" cellar view

- Status: phase 1d's variant B, placed on the product backlog by the owner on 2026-12-11. Not in redesign scope.
  Prototype: `/design/prototypes` on `main`. Priority: P3, deferred.

### RED-028 — Small leftovers of phase 3

- The first wine opened after a full page load, and a browser Back, do not morph (as on `main`).
- The morph from a history row to a wine with a photo changes shape.
- "Opnieuw opzoeken" in "Waarde nu" on the wine page is a bare text button (seen, not 3b's).
- The collection advises the same 2.5 rem edge fade for the cellar's chip row (3a keeps 1.5 rem).
- Reduced motion on the collection is covered by the global rules, not by an end-to-end test of its own.
- In 7 of 60 measured navigations the wine page's title still came one reveal before the page.
- A scroll of the list right after a switch, while rows are still drawn, can miss one long frame.
- Priority: P3.

### RED-040 — Real-phone check of phase 2

- Status: never done; phase 2 is merged. Open since `PHASE-2B.md` §9 and `PHASE-2C.md` §9: safe-area insets in
  landscape, the installed app (standalone), the notch (only emulated), the feel of "Iets anders" on Home.
- Exact remaining actions: add to the owner's iPhone session of RED-014. Priority: P2.

### RED-041 — Home: choices the owner may overrule, and one proposal

- Built as chosen by the session, reversible: "other suitable wine" means inside its window and still opening up;
  the hero is 34 px (phone) and 45 px (desktop) taller to hold the longest suggestion.
- Proposal, not built (`PHASE-2C.md` §10.4): in a cellar with no finished bottle picture and no photo invitation, show
  the drawn bottle of the newest wine in the question hero. It changes a deliberate Sprint 002 rule held by a test
  (`e2e/home-hero.spec.ts`): a product decision of its own. Priority: P3.

### RED-042 — `/tonight` carries the whole `sommelier` namespace

- Status: accepted by the owner when P3 merged (6.3 KB per navigation, 18.6 KB namespace). Narrowing needs code
  changes in components that use a namespace with non-literal keys. The Premium stack adds 11.4 KB to `/tonight`
  (its own measurement): decide together in RED-053. Priority: P3.

### RED-043 — Photographer leftovers

- Five screens photograph differently on every run (friends, profile, Home, empty Home, cellar filter sheet: invite
  code, account address, scan button position, lazy label photos): pin them with fixed test content. The in-app
  error page was never photographed (no way to make a page fail without changing server code). Priority: P3.

### RED-044 — The "now" mark vanishes in forced colours (#224)

- Status: open issue; not addressed by phase 3 (no `forced-colors` rule anywhere in `apps/web/src`, also not on the
  local branches). Files: `ui/charts/drink-window.tsx`, `features/sommelier/interactive/drink-timeline.tsx`.
- Acceptance: as in the issue (a `forced-colors` style and a check with emulated forced colours). Priority: P3.

### RED-050 — Phase 4: the ten owner decisions

- Status: open since 2026-12-15. No phase 4 implementation is approved. The plan (owner-held Claude document "Fase 4
  preflight: Scanner en CELLR Sommelier") proposes five pull requests (RED-051 to RED-055).
- The decisions, with the session's recommendation:
  1. #198 (scanner rate limits, migration 0064): update and merge first, or park until after phase 4. Recommended:
     merge first. It edits six of the screen files phase 4 redraws (`scan-screen.tsx`, `scan-review.tsx`,
     `bulk-workspace.tsx`, `queue.ts`, `use-series.ts`, `photo-invite.tsx`) and conflicts with `main` in `registry.ts`.
  2. Adopt the Sommelier Premium stack (#225 to #229) as phase 4b of the redesign. Recommended: yes; limit this
     workstream to acceptance and finish (RED-053), and name who may edit `sommelier-screen.tsx` while it is open.
  3. Conversation retention and the decisions around it (D1 to D5 of the Premium stack; OD-010). Recommended: 24
     months without use, and extend the data export before retention exceeds seven days.
  4. Alternatives and reasoning in answers: stay within today's answer, or extend the backend. Recommended: stay.
  5. Tab bar hidden only on the camera screen and its review sheet, or in the whole scan flow. Recommended: only there.
  6. Mode words "Enkel" and "Bulk" (production) or "Eén fles" and "Meerdere" (prototype). Recommended: production's.
  7. Unfolding a row in the bulk review for every correction or only small ones. Recommended: vintage, count and
     another candidate only.
  8. 4d inside this sprint or after it. Recommended: inside, last, allowed to slip.
  9. UI Stacks Pro components as visual inspiration only: confirm, or ask the vendor. The licence page (read
     2026-12-15) is silent on it. No code was taken.
  10. Real phones: who and which devices. Recommended: the owner, an iPhone in Safari and installed, plus one Android.
- Priority: P1 (decisions 1 and 2 decide whether phase 4 can start at all).

### RED-051 — 4a Scanner: the camera screen

- Status: not started. Prototypes on `main` at `/design/prototypes/scan` (gated, synthetic). Findings of the
  preflight (read on `main` `f776f7a`): production (Scanner 2.0) is already close to variant B; the prototype notes
  calling it "a small box" are outdated. Real work: variant A on phones.
- Exact remaining actions: a screen form without the tab bar in the app shell, used only by the camera screen at
  phone width (the shell cannot hide the tab bar today); the viewfinder into the safe areas; close at top left;
  torch through the camera stream only where the device reports it (no torch code exists); on phones the existing
  `ScanReview` (813 lines, unchanged in fields) as a sheet over the frozen photo; from tablet width variant B in the
  shell, finished on tokens; "manual entry" as a link to `/cellar/add`.
- Constraints: do not rely on the Fullscreen API (partial on iOS); a sheet opened from a sheet works only with the
  `ui/sheet.tsx` fix in #227; do not touch the spot picker's logic (#132 changes `storage-placement.ts`); keep every
  permission flow, privacy line, scan option and limit; no change to `queue.ts`, `session-store.ts`, `use-series.ts`
  or the server beyond what the form strictly needs.
- Acceptance (from the plan): at 320, 375, 390 and 430 px the viewfinder fills to the safe areas with no tab bar and
  a fixed shutter position; from 768 px the scanner sits in the shell; the torch button is absent, not disabled,
  where unsupported, proven with a mocked camera and on one real iPhone and one real Android phone; every camera
  state shows the existing texts in both languages; every existing scanner test green without a weakened assertion;
  camera live no later than 4,083 ms and shutter visible no later than 1,046 ms in the same lab run (P8); layout
  shift at most 0.024 (P6); shared JavaScript within budget (P4); axe clean; focus returns after closing the sheet.
- Dependencies: RED-050 (1, 5, 6), SCN-001 (#198), #126 (touches `ocr.ts` only), SC3-003. Complexity: L. Priority: P2.

### RED-052 — 4b Scanner: several bottles

- Status: not started. Production's bulk workspace is already more compact than the 1d prototype: refine from
  production, not from the prototype.
- Exact remaining actions: tray, counter and "Controleren" inside the full view; a compact row (original photo, wine
  and vintage, count, check status on one line height) keeping the five groups and four counters; a detail that
  unfolds in the row for vintage, count and another candidate; everything else still opens the full review; the
  finish with the cellar's own 2D bottles in a row.
- Acceptance: an approvable row at most 88 px high on a 390 px phone (about 143 px today); every existing rule still
  demonstrable (20 photos per batch, one photo per wine, nothing approved for the person, merging only after a yes
  and reversible, pause at limit or budget, recovery after reload without a paid read); limits read again from
  `main`, never from the prototype; the tests of #193 and #222 investigated.
- Complexity: M. Priority: P2.

### RED-053 — 4c Sommelier: acceptance and finish

- Status: not started. **Do not rebuild `/sommelier`.** The Premium stack (#225 migration 0069, #226 API, #227
  history UI, #228 redrawn screen, #229 acceptance) is open, clean against its bases, CI green on #229 including the
  full end-to-end suite (verified 2026-12-16), behind the switch `sommelier_conversations` (off by default per the
  repository; hosted state UNVERIFIED). #228 calls itself "Redesign 2.0 phase 4b".
- Exact remaining actions, only after the stack merges or as a pull request on top of #229: judge the stack against
  the redesign's rules (before and after on identical data, both themes, both languages, phone, desktop, a real
  iPhone); start screen from one to at most three cards from the person's own cellar using only facts Home already
  computes; investigate whether the order of bottles in an answer expresses a preference before drawing a "My
  choice" card; measure conversations of 50 and 100 answers; optionally split the chat component to win back 11.6 KB.
- Acceptance: with the switch off `/sommelier` is exactly `main`'s screen and every existing Sommelier test passes
  unchanged; nothing shown that the answer does not carry; no extra model call or context tokens; the question field
  moves 0 px at 1280 x 800, 1440 x 900 and four phone widths; the owner's visual go in both themes.
- Dependencies: SOP-001 and its owner decisions D1 to D5 (OD-010), SOI-001. Complexity: M. Priority: P2.

### RED-054 — 4d Purchase check, Tonight, adding a bottle, one way back

- Status: not started; the part that may slip. Scope: `/sommelier/purchase-check` in the same language as scanner and
  Sommelier (no new camera); `/tonight` finished on tokens; `/cellar/add` with a step indicator, consistent fields and
  the optional rack-place choice the owner approved on 2026-12-10; **one pattern for the way back** out of scanner,
  wine page, wishlist and history (the owner's decision of 2026-12-15: handle this in phase 4).
- Complexity: M. Priority: P2.

### RED-055 — 4e Measure and accept phase 4

- Scope: before and after in one container with the baseline's lab settings; the whole local end-to-end suite on the
  merged build and a green CI run on the top of the stack as a separate gate; the iPhone checklist extended with
  scanner and Sommelier, which also covers the physical acceptance open since Scanner 2.0 (#183, M2); a visual
  report as a self-contained file with embedded pictures (the owner asked for this format on 2026-12-15).
- Priority: P2.

### RED-056 — Unsteady scanner test repaired at its cause

- `scanner2-photos.spec.ts` ("above the wine's fields, on the first screen") measures while the review slides in
  (R29). Repair with RED-051, where the review becomes a sheet. Related: #193, #222. Priority: P2.

### RED-057 — Sommelier handover items 4 and 5

- `HANDOVER-REDESIGN.md` (owner decision 2026-12-13) gives two items to redesign phase 4: the question field that
  moves 48 px on desktop when a card opens, and unused props on `Disclosure` and `Range`. The Premium stack's own
  documents say both are solved in #228 and #229 (0 px; props removed or justified). Not independently verified by
  this session. Action: verify in RED-053 against the acceptance criteria in that file; do not redo. Priority: P2.

### RED-058 — "My choice / Also good / Why / Certainty"

- The 1d answer-card parts read `answer.plan` (`picks`, `considered`, `setAside`, `confidence`). The code fills
  `plan` only when the Sommelier 3.0 engine answers (`sommelier_engine`), for the `fallback` part, or for a menu; a
  normal V1 answer carries none. A design leaning on it would show nothing for most answers. Extending the backend
  (a reason per alternative, streaming, follow-up questions) is a product and AI decision with its own cost, outside
  a presentation sprint. Priority: P3, deferred; owner: SOI.

### RED-070 — Phase 5: Insights

- Status: not started; needs the owner's go. His direction (2026-12-11): keep the existing page as the base and go
  clearly further than the four grafts of 1d: clickable donuts, interactive drinking windows, radar, interactive
  vintages, geography, rack occupancy, tooltips, subtle animation, drill-down to the bottles, consumption history and
  value development only with reliable data; keep the page's visual variety.
- Known before starting: `LineChart` (1b) fills the area under a non-zero-based axis and must be fixed before the
  value chart is used; production's six wine-type colours fail as a chart palette (sparkling and dessert too close);
  colour is never the only carrier; missing data is never zero; hand-built SVG, no chart library; chart links to a
  filtered cellar use the URL state built in 3a (so RED-015 first).
- Contradiction to settle: `DESIGN-SYSTEM-2.md` lists "Donut chart: not built, on purpose", while the owner asks for
  clickable donuts in phase 5. Priority: P2.

### RED-071 — Phase 5: taste profile, journal and ratings, catalogue record, friends

- Status: not started. Routes: `/taste-profile`, `/ratings`, `/catalog/[recordId]`, `/friends`, `/friends/[userId]`.
  3e left the tasting journal alone because #148 and phase 5 touch it. Coordinate with RAT-001, RAT-002 and WIN-001
  before starting. `taste.spec.ts:30` (RED-025) is repaired here. Priority: P2.

### RED-072 — Phase 6

- Status: not started. Routes: `/profile`, `/profile/import`, `/onboarding`, `/sign-in`, `/about/ratings`, `/admin` and
  its sub-routes. Admin gets token alignment only; check reuse of the chart kit and `StatTile` for the cost, AI and
  usage dashboards, with no new functionality (owner decision 2026-12-10; coordinate with CST-002). The owner's
  original scope also names subscription and usage UI, households and settings: map them to routes at the start of
  the phase. Priority: P3.

### RED-073 — Phase 7: final review and release readiness

- Status: not started. Scope from the owner's brief: consistency sweep; budgets (`BASELINE.md`; shared JavaScript not
  above baseline + 10 KB, P4; what is fetched ahead, P7); full accessibility pass (WCAG 2.2 AA) and end-to-end run;
  the **final performance measurement with the baseline commit and the final commit built in one container, one
  after the other** (his instruction of 2026-12-13); a final review from seven perspectives (UI/UX designer, frontend
  engineer, mobile designer, accessibility, performance, security and privacy, product owner); proof that no route,
  action, feature, security check or flow disappeared.
- Priority: P1 (the redesign's own release gate; feeds APP-001).

### RED-074 — Merged redesign branches still on GitHub

- `claude/project-thread-rxbpmn` (#205, #210), `claude/redesign2-1b-design-system`, `-1c-prototypes`,
  `-1d-visual-excellence`, `-2b-app-shell`, `-2c-home`, `-p3-translations`: all merged, not deleted (branches are not
  deleted on merge). Do not delete without approval; deleting a base of an open stacked pull request closes it.
  Priority: P3.

## Reconciliation

### Conflicting status claims and preferred source

1. **Seed RED-001 lists #212, #213 and #214 as open redesign work.** #212 and #213 merged on 2026-12-13; #214 is open
   and belongs to INF. Preferred source: GitHub.
2. **`README.md`, `ROUTE-REGISTER.md` and `PERFORMANCE-REGISTER.md` of redesign-2 on `main`** are behind GitHub
   (RED-024). Preferred source: GitHub, then the local branches' versions of those files.
3. **"Phase 3 local work reported but unverified"** (central README). Now verified as far as a handover can: the
   bundle is complete and its ten heads match the session's reports; contents were read, not re-tested.
4. **The session's earlier note that #214 was mergeable and clean** (2026-12-13) no longer holds: on 2026-12-16 GitHub
   reports #214 and #215 as conflicting. Cause verified by trial merge: `registry.ts` only (`main` moved 36 commits).
5. **The first phase 3 report said all four budgets were met**; the owner questioned P9. Preferred source: the
   measurement of record in `PHASE-3G-PERF.md` (RED-017), which replaces every earlier number.
6. **The 3D panel failure** (3 of 43 with phase 3, 0 of 26 on `main`) looked like a regression. Investigated: the
   same ignore window exists on `main` (29 to 321 ms against 35 to 257 ms); handed to SC3 with reproduction.
7. **The route register gives `/sommelier` to redesign phase 4, "not started"**, while #228 in another workstream has
   redrawn it and calls itself phase 4b. Preferred: adopt the stack (RED-050 decision 2), pending the owner.
8. **`HANDOVER-REDESIGN.md` assigns two Sommelier items to redesign phase 4**; the Premium stack reports them solved
   (RED-057). Preferred: verify there, do not rebuild.
9. **The prototype notes describe production's scanner as a small box**; production has moved on (RED-051).
10. **Register versions** collide across almost every open stream (RED-012).
11. **Seed RED-002 cites #218 and #224.** #218 is a merged documentation pull request (the Sommelier handover file);
    #224 is an open accessibility issue (RED-044).

### Duplicate or obsolete PR candidates (do not close)

- None of this workstream's pull requests is obsolete. #228 overlaps the route register's phase 4 row for
  `/sommelier`: integrate, do not duplicate (RED-053).
- Merged branches left on GitHub: RED-074.

### Local-only work and safe transfer plan

**The bundle.** `redesign-3/phase3-branches-2026-12-16.bundle` in the shared files of the claude.ai project "CELLR - UI
redesign" (105,639,924 bytes; SHA-256 `ea3285708eb05b4ce15ddbc630932569a1be1e562466f044372ff0fbe886c161`). It is not
in GitHub and not reachable from another project: the owner has to hand the file to whoever continues.

| Branch                             | Head       | Commits beyond `f776f7a` | Files changed | Merges into `main` `96fdd27`    |
| ---------------------------------- | ---------- | ------------------------ | ------------- | ------------------------------- |
| `claude/redesign2-3d-measure`      | `867f712c` | 19                       | 13            | clean                           |
| `claude/redesign2-3a-cellar`       | `90b5daa0` | 44                       | 38            | clean                           |
| `claude/redesign2-3b-wine`         | `fe4b434c` | 25                       | 27            | clean                           |
| `claude/redesign2-3c-racks`        | `8e938c92` | 35                       | 54            | clean                           |
| `claude/redesign2-3e-collection`   | `ac1eb5bb` | 84 (contains 3a)         | 61            | clean                           |
| `claude/redesign2-3b-fonts`        | `ddf98ffd` | 30 (contains 3b)         | 30            | clean                           |
| `claude/redesign2-3g-perf`         | `51ba4577` | 117 (contains 3e)        | 74            | clean                           |
| `claude/redesign2-3g-server-fixes` | `2a3413b3` | 1                        | 5             | clean                           |
| `claude/review-dataset-phase3`     | `d23dfa46` | 2 on top of #215         | 15            | `registry.ts` conflicts         |
| `claude/project-thread-y1eyak`     | `0c72e861` | 197 (integration of all) | 174           | clean; never meant to be merged |

Restore, read-only (creates no local branch and pushes nothing):

```bash
sha256sum phase3-branches-2026-12-16.bundle        # compare with the value above
git clone https://github.com/Blockionaire/CELLR.git && cd CELLR
git bundle verify ../phase3-branches-2026-12-16.bundle
git fetch ../phase3-branches-2026-12-16.bundle 'refs/heads/*:refs/remotes/phase3/*'
git log --oneline main..phase3/claude/redesign2-3a-cellar | head
git worktree add --detach ../wt/cellar phase3/claude/redesign2-3a-cellar   # to build or test one part
```

Rules for the transfer:

- **Do not push any of these branches** until the owner confirms that preview isolation is proven: a pushed branch
  starts a hosted preview build. A push is also outside the documentation-only authorisation of this intake.
- Proposed routes, for the owner to choose: (a) wait for INF-001, then publish as nine drafts (RED-011), the route he
  already approved; (b) if the Ultra Sprint needs the code earlier, the owner gives the bundle file to the
  orchestrator, who works from a local fetch as above; (c) only on his explicit word, push after INF-001's hosted
  part is confirmed even if #214 itself is not merged yet.
- Working locally on these branches: Node 22.18 or newer, `pnpm install` in each worktree after merging `main`;
  `apps/web` needs a dummy `NEXT_PUBLIC_SUPABASE_URL` and a `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` of at least 20
  characters (any local-stack value) and `PLAYWRIGHT_CHROMIUM_PATH`; the end-to-end configuration starts the local
  stack itself (`scripts/local-stack/up.sh`, no Docker); fixed test ports 3100 to 3105, 3110, 54321 and 54997, so
  run heavy builds and end-to-end runs one at a time; a full local end-to-end run takes about 1.7 hours with two
  workers; `next` writes an untracked `apps/web/AGENTS.md` that must never be committed; a stale `apps/web/.next/dev`
  breaks `pnpm build`.
- Also local-only, in the same project files: the nine pull request descriptions (`redesign-3/prs/`), the Dutch
  decisions register (`redesign-3/besluiten-fase-3.md`), the self-contained report
  (`redesign-3/CELLR-fase-3-en-3g-rapport.html`), raw measurements (`redesign-3/perf-before-main-1dcd283/`,
  `perf-final/`, `perf-3g-final/`), baseline screenshots (`redesign-2/`), phase 4 preflight pictures
  (`redesign-4/preflight/`). The English content of the decisions register and of the measurements is inside the
  bundle's documents; only the descriptions and pictures exist nowhere else.

### Missing GitHub items (proposed, not created)

- An issue for the history of 500 that fails to load (RED-016), if PR 8 is not published soon.
- An issue for windowing (RED-018) and one for the navigation pill (RED-019).
- An issue per handed-over unsteady test that has none yet (RED-025: the 3D Enter-after-Escape window,
  `taste.spec.ts:30`, `sommelier-interactive-polish.spec.ts:205`).
- A tracking issue for phases 4 to 7 with the route register's rows.

### Cross-workstream dependencies and proposed ownership

| With             | What                                                                                                         | Proposed owner of the shared part                                  |
| ---------------- | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------ |
| INF-001, INF-002 | Publishing and the owner's phone review wait for preview isolation and the review cellars                    | INF (supplemental file)                                            |
| SC3-002, SC3-003 | `cellar-screen.tsx`, `vintage-screen.tsx`, wine `page.tsx`, `cellar/page.tsx`; racks integration             | whoever merges second resolves; orchestrator fixes the order       |
| BAK-002          | #208 sits on #143 and meets the same three files plus `playwright.config.ts`                                 | same                                                               |
| SCN-001          | #198 edits six scanner screen files phase 4 redraws                                                          | SCN merges or parks first (RED-050, 1)                             |
| SOP-001          | `sommelier-screen.tsx`, `ui/sheet.tsx`, `ui/range.tsx`, `ui/disclosure.tsx`; `/tonight` weight               | SOP until the stack merges, then RED for 4c                        |
| SOI-001          | `answer.plan` for richer answer cards                                                                        | SOI                                                                |
| RAT-001, RAT-002 | `ratings-panel.tsx` (two props from 3b), the tasting journal                                                 | RAT; RED checks at merge                                           |
| CST-002          | Architecture register version line and inventory; admin dashboards in phase 6                                | one integration owner for the register                             |
| TST-001          | End-to-end does not run on pull requests; shard limits; the unsteady tests of RED-025                        | TST, with each feature owner                                       |
| APP-001          | Real-device acceptance of the redesigned screens; phase 7 as input to release readiness                      | APP                                                                |
| All              | `messages/{en,nl}.json` (every stream adds keys; P3's `client-messages.test.ts` enforces lists and a budget) | each stream; conflicts are mechanical, the test names what is left |

### Explicitly deferred or rejected tasks and why

- Deferred by the owner: "Schap" view (RED-027); full history search (RED-026); racks in production (RED-022);
  ratings redesign (phase 5); consistent way back (phase 4, RED-054); richer answer cards (RED-058).
- Deliberately not built by the plan: sheet snap points, an indeterminate progress bar, a virtualisation library, a
  primitives library for Tooltip and Menu, a streaming UI for the Sommelier, an admin redesign.
- Rejected by the owner: see "Decisions already taken". Also rejected by measurement: P3 with per-page message lists
  only (total transfer grew); `content-visibility` from card 201 (rough scrolling).
- Out of scope for phase 4 as proposals only: several bottles in one photo ("Smart" mode), barcode scanning,
  streaming answers, switching on the Sommelier 3.0 engine, automatic AI profiles of a batch that stop early (#183
  M1, logic), conversations in the data export, voice input.

### Manual owner-only tests/actions and evidence references

- Confirm preview isolation (INF-001); only then may phase 3 be published.
- Answer the decision card on the server fixes (RED-016) and the trade-offs (RED-017); judge the racks (RED-021).
- Walk the iPhone checklist (RED-014, RED-040); later the phase 4 devices (RED-050, 10).
- Take the ten phase 4 decisions (RED-050).
- Keep a second copy of the bundle (RED-010).
- Evidence held by the owner outside the repository (titles as in the project): "CELLR Redesign 2.0: Fase 0 audit en
  plan"; "Fase 1 voor en na"; "Fase 1d vergelijking en advies"; "merge-preflight Fase 1"; "Fase 2a", "Fase 2b", "Fase
  2c, Home"; "P3, vertalingen naar de browser"; "CELLR · Fase 3 voor en na" and its self-contained HTML; "Fase 4
  preflight: Scanner en CELLR Sommelier".

## Submission summary

- Counts by priority: P0 1, P1 9, P2 17, P3 11 (38 tasks). By class: release blockers for this workstream 12, wanted
  functionality 15, optional 8, deliberately deferred 3.
- New tasks not previously tracked in the master backlog: all except the two seed parents. Found only in the
  conversation and nowhere in GitHub: RED-010 to RED-023, RED-025 to RED-028, RED-040 to RED-043, RED-050 to RED-058.
  Newly found while verifying on 2026-12-16: `main` already carries register 1.24.0 so #215's version is taken; #214
  and #215 conflict with `main` again; the exact conflict sets with #143, #132 and #208; issue #224 is not addressed
  by phase 3; seven merged branches remain; a history of 500 departed bottles
  fails to load on `main` (RED-016).
- Known omissions: the route-level detail of phases 5 to 7 is the route register's, not re-derived here; the Phase 0
  audit and the 1d reference register were not re-read for this handover; the first weeks' owner messages were read
  in full except the tail of two long messages, whose content is in `DECISIONS.md`.
- Access limitations: no hosted state checked; no test or measurement re-run; the phase 3 container not reachable
  (bundle only); other projects' sessions (Sommelier Premium, Smart Cellar, Scanner) known from GitHub only.
- The session considers this handover complete for RED. Nothing here is VALIDATED.
