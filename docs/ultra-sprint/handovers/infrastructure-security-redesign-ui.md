# Workstream handover — Infrastructure & security (supplemental: session `redesign-ui`)

- Workstream ID / session ID: INF / `redesign-ui` (the claude.ai project "CELLR - UI redesign"). This file is
  **supplemental**: it covers only the part of INF that this project built or prepared, namely preview isolation
  (INF-001, #214), the review cellars on staging (INF-002, #215) and what the redesign needs from both. It does not
  replace [infrastructure-security.md](infrastructure-security.md). The redesign itself is in
  [redesign-2.md](redesign-2.md).
- Status: SUBMITTED
- Verified on (UTC/date): 2026-12-16
- Main SHA / branch SHAs inspected: `main` `96fdd27`; #214 `claude/project-thread-disnlx` at `f4d0ddb6`; #215
  `claude/project-thread-625h5t` at `9142f0de`; local-only `claude/review-dataset-phase3` at `d23dfa46` (in the bundle
  described in [redesign-2.md](redesign-2.md), § "Local-only work and safe transfer plan").
- Evidence and access limits (including local-only state):
  - Read: the project's history (owner messages of 2026-12-13 and 2026-12-15, thread reports, decision cards), the
    project's notes, both pull requests and their check runs through the GitHub REST API, the bundle.
  - Done for this handover: trial merges with `git merge-tree` of #214, #215 and the local branch against `main`.
  - **No hosted state was read for this handover** (hosting project, databases, model provider, GitHub secrets and
    environments). Earlier sessions read hosted settings by name and target only, on 2026-12-13; their findings are in
    owner-held documents and are deliberately not repeated here (the repository is public: no hosted observations).
    Everything hosted below is UNVERIFIED as of today.
  - Not re-run: builds and tests. Check results are GitHub's, read on 2026-12-16.
  - Not covered: INF-003 (the database function no migration creates), the storage backup item and the
    `staging/sommelier` sign-in item of #184. This session never worked on them; see "Reconciliation".

## Scope and history

**Intended outcome (owner decision 2026-12-13, for all of CELLR).** Production's database and every credential that
reaches production data or production spend exist in the hosting platform's Production environment only. Every
Preview runs on the staging project with staging's own keys, a separate model key and a small budget. A fixed,
shielded review address shows the version the owner asked to see, on synthetic review cellars, so that he can judge
the redesign on his own iPhone without touching production.

**How it came about.** At the merge preflight of redesign phase 1 (2026-12-11) the session found that previews used
production's database by default (also recorded in #184). The owner treated this as a security risk and approved a
structural separation, a fail-closed guard in code, a visible label, a fixed review address and a simple guide; the
work was split in two threads: the security pull request (#214) and the dataset (#215).

**Standing rules of the owner** (all still in force; do not ask again):

- He changes the hosting platform's variables himself, because he holds the secrets. A session delivers names and
  steps only and never sees a value. No secret in a chat, a log or a document.
- Nothing is deleted, revoked or rotated without his explicit permission. No new paid infrastructure or plan, no
  production migration, no key rotation, no deletion of an existing project, no merge without a separate go.
- `staging/sommelier` is assumed to be in use by other acceptance work (`docs/sprints/ratings/OWNER-ACCEPTANCE.md`)
  and is never moved or changed. The review uses its own pointer branch.
- No production data is copied to staging. The review data is synthetic, repeatable, idempotent and safe to reset.
- "Geen seed uitvoeren zonder mijn afzonderlijke akkoord": seed and reset touch only the designated review
  households, delete no existing test data, and run only on his go for that run.
- Production's protection is not weakened to make a phone review work.
- Never claim that certainly no incident happened: a log that shows nothing is "no indication found in what was still
  available".
- Until he confirms that preview isolation is proven: no AI feature and no writing test on any preview, and no push
  of redesign phase 3 (RED-011).

**Decisions already taken.**

- Reuse the existing staging project; no new paid environment.
- Four layers (`PREVIEW-ISOLATION.md` §1 in #214): credentials per environment; the build refuses the production
  address without proof of a production deployment; the server refuses on a deployment that declares itself
  non-production; a "Staging" pill.
- The session removed the exception for `next dev` (its choice; the owner may overrule): development runs on the
  local stack.
- Review cellars are households with fixed ids in their own namespace, written by the existing manual staging
  workflow, never by a merge.
- Rejected: moving `staging/sommelier` temporarily; recording hosted findings in the repository; a share link to a
  preview without the owner's word (creating one is a hosted change).

**Original documents.** In #214: `docs/review-environment/PREVIEW-ISOLATION.md` (rule, variables by name, the
owner's steps §4, the proof §5, old deployments and credentials §6, reviewing on a phone §7). In #215:
`docs/review-environment/REVIEW-DATASET.md`. On `main`: `docs/sprints/redesign-2/MERGE-PREFLIGHT.md` and
`RISK-REGISTER.md` (R24, R25), `docs/sprints/sommelier-3-mega/STAGING_PREVIEW.md` (isolation proof D1 to D6),
`docs/sprints/sprint-004c/STAGING_WORKFLOW.md`. Issue #184.

## Current inventory

Seed IDs are kept as parents: **INF-001** = INF-RUI-01 to INF-RUI-09, INF-RUI-15 and INF-RUI-16; **INF-002** =
INF-RUI-10 to INF-RUI-14. Class: B release blocker, F wanted functionality, O optional improvement, D deliberately
deferred.

| Stable task ID | Title                                                                   | Priority | Class | Status                                            | GitHub / code reference                    | Dependencies                    | Owner approval                       |
| -------------- | ----------------------------------------------------------------------- | -------- | ----- | ------------------------------------------------- | ------------------------------------------ | ------------------------------- | ------------------------------------ |
| INF-RUI-01     | Owner completes the hosted Preview switch and confirms it               | P0       | B     | started by the owner 2026-12-13; never confirmed  | `PREVIEW-ISOLATION.md` §4 (#214)           | none                            | owner-only action                    |
| INF-RUI-02     | Prove the separation after his confirmation                             | P1       | B     | not done                                          | `PREVIEW-ISOLATION.md` §5 (#214)           | INF-RUI-01                      | his go to read hosted settings       |
| INF-RUI-03     | #214: update with `main`, run CI, merge                                 | P1       | B     | open, conflicts with `main` (`registry.ts`)       | #214                                       | INF-RUI-02                      | separate final go                    |
| INF-RUI-04     | Old Preview deployments built before the switch                         | P1       | B     | plan written (owner-held); nothing deleted        | `PREVIEW-ISOLATION.md` §6                  | INF-RUI-01                      | explicit permission; owner deletes   |
| INF-RUI-05     | Credentials a Preview has had: revoke or rotate                         | P1       | B     | plan written (owner-held); nothing rotated        | `PREVIEW-ISOLATION.md` §6                  | INF-RUI-01                      | explicit permission per key          |
| INF-RUI-06     | Spending on a Preview really stops at its limit                         | P2       | F     | code finding open; provider setting UNVERIFIED    | `server/ai/budget.ts`; §3.7                | INF-RUI-01; CST                 | owner-only action                    |
| INF-RUI-07     | Fixed review address (`staging/review`) and the iPhone checks           | P1       | B     | branch does not exist (verified)                  | `PREVIEW-ISOLATION.md` §7                  | INF-RUI-02, INF-RUI-03          | go to move the pointer               |
| INF-RUI-08     | Protection of the production catalogue workflow's environment           | P2       | B     | UNVERIFIED (not readable by a session)            | `.github/workflows/production-catalog.yml` | none                            | owner-only check                     |
| INF-RUI-09     | Fork protection and the platform's system variables                     | P1       | B     | UNVERIFIED                                        | `RISK-REGISTER.md` R24, R25                | INF-RUI-01                      | owner-only check                     |
| INF-RUI-10     | #215: update with `main`, renumber, merge                               | P1       | B     | open draft, conflicts with `main` (`registry.ts`) | #215                                       | INF-RUI-03 (order)              | separate go                          |
| INF-RUI-11     | First run of the review seed on staging                                 | P1       | B     | **never run**                                     | `staging-catalog.yml`, mode `review-seed`  | INF-RUI-10                      | his go for each run                  |
| INF-RUI-12     | Review households 6 to 8 (follow-up pull request)                       | P2       | F     | built local-only, not pushed                      | bundle, `claude/review-dataset-phase3`     | INF-RUI-10; RED-010             | publish after isolation confirmation |
| INF-RUI-13     | Staging app icon and name                                               | P3       | O     | proposal shown; decision open; not built          | `app/layout.tsx`, `app/manifest.ts`        | INF-RUI-03                      | open decision                        |
| INF-RUI-14     | Review dataset backlog (furniture, Shared Racks, Sommelier, photos)     | P3       | D     | deferred by the owner 2026-12-13                  | `REVIEW-DATASET.md`, "Backlog" (#215)      | SC3, SOP, migrations on staging | none until needed                    |
| INF-RUI-15     | Notice to the other workstreams about previews                          | P2       | F     | text given to the owner; delivery UNVERIFIED      | none                                       | none                            | owner-only action                    |
| INF-RUI-16     | Hosted projects that may be removable; the temporary validation project | P2       | D     | owner decision open                               | none (owner-held inventory)                | BAK, SC3; CST                   | explicit permission                  |

Counts: P0 1, P1 8, P2 5, P3 2; 16 tasks.

## Task detail

### INF-RUI-01 — Owner completes the hosted Preview switch and confirms it

- Status and evidence: the owner started the switch himself on 2026-12-13 and said he would confirm separately. On
  2026-12-15 he wrote that hosted preview isolation is **not yet proven**. No confirmation has reached this project
  since. Hosted state today: UNVERIFIED.
- Already done: the guide with the steps (owner-held, Dutch) and the same steps in `PREVIEW-ISOLATION.md` §4 (#214).
  Which entries the session's read-only check of 2026-12-13 still listed as open is in the owner-held inventory, not
  here.
- Exact remaining actions (owner): finish §4, steps 1 to 7, in particular the Preview entries for the two secret keys
  of §3.1 (database and model provider) with staging's own values, the reviewers' ids for staging, step 3a (the
  provider's hard limit) and step 6 (fork protection); then say so in words.
- Risks, privacy/security: until this is confirmed, treat every preview as able to reach production. That is why no
  session signs in on a preview, runs an AI feature there or pushes redesign phase 3.
- Acceptance: his written confirmation; then INF-RUI-02.
- Owner approval: this is the owner's own action. Complexity: S. Priority: P0, because it is a security separation
  and it stops every push of RED-011 and every phone review (the seed lists INF-001 as P1; proposed higher here).
- Last verified: 2026-12-16 from the project history; hosted state not read.

### INF-RUI-02 — Prove the separation after his confirmation

- Status: not done. The owner listed what he wants checked (2026-12-13): every variable and branch override;
  variables shared at team level; GitHub secrets; that the Preview keys belong to staging and to the model
  provider's test project, without showing a value; the platform's system variables; fork protection; that
  deployment protection is kept; a new shielded preview; isolation at build and at run time; a controlled sign-in
  and one write on staging; production unchanged; full CI and end-to-end.
- Exact remaining actions: walk `PREVIEW-ISOLATION.md` §5, checks 1 to 10, reading names, targets and timestamps
  only; record the result in an owner-held report, not in the repository; then ask his separate final go for
  INF-RUI-03.
- Risks: reading a hosted variable list returns encrypted blobs: print key, target and branch only, never a value.
  A share link to a preview is a hosted change and needs his word.
- Acceptance: all ten checks as expected; production's counts unchanged while staging's change.
- Complexity: M. Priority: P1.

### INF-RUI-03 — #214: update with `main`, run CI, merge

- Status and evidence (GitHub, 2026-12-16): open, not a draft, head `f4d0ddb6`, required checks green on that head,
  **not mergeable**: `main` moved 36 commits. Trial merge: the only conflict is `apps/web/src/server/system/
registry.ts` (the version line: `main` is 1.24.0, #214 carries 1.24.1, #132 carries 1.24.1 as well).
- Content: 18 files, 857 insertions: the guard `apps/web/src/lib/database-isolation.ts` (strict in `next.config.ts`,
  lenient in `getPublicEnv`), `apps/web/scripts/preview-isolation-check.mjs` as a CI step, the "Staging" pill
  (`ui/environment-badge.tsx`, `app/layout.tsx`), `getEnvironmentLabel()` in `server/env.ts`, `docs/SETUP.md`,
  `PREVIEW-ISOLATION.md`, four lines in `CLAUDE.md`, the register with risk R-HOST-2.
- Exact remaining actions: merge `main` in, run `pnpm architecture:inventory`, take the next free register version,
  run the gate of `CLAUDE.md`, push, wait for CI; run the whole suite by hand on the branch (end-to-end does not run
  on pull requests); ask the final go; merge with a merge commit; check the next Production build was not refused as
  "unmarked" (§5, check 9).
- Risks: a merge to `main` deploys to production by itself. The guard is fail-closed at build: if the platform's
  system variables did not reach the build, the **production build would be refused** and the previous deployment
  stays live (safe, but the release waits). That is why INF-RUI-09 comes first. Rollback: the platform's instant
  rollback (`MERGE-PREFLIGHT.md` §7).
- Feature gate: none. Migration: none.
- Owner approval: separate final go, after INF-RUI-02. Complexity: S. Priority: P1.

### INF-RUI-04 — Old Preview deployments built before the switch

- Status: a deployment keeps the variables it was built with, so previews built before the owner's switch still
  carry what they had. The list (owner-held file `preview-isolation/oude-previews.tsv`) and the plan (owner-held
  document "Inventaris en verwijderings- en rotatieplan CELLR") exist; nothing was deleted.
- Exact remaining actions: the owner decides; he deletes in the platform's dashboard or with its CLI (no session
  tool deletes deployments). Keep Production deployments (rollback points) and previews of branches that already had
  staging values. Re-make the list first: it dates from 2026-12-13.
- Rule until then: do not use a preview built before the switch for any review.
- Owner approval: explicit permission. Complexity: S. Priority: P1.

### INF-RUI-05 — Credentials a Preview has had

- Status: plan only. `PREVIEW-ISOLATION.md` §6 gives the rule: a key Preview used alone is revoked; a key shared with
  Production is rotated at a calm moment (new key, enter for Production, redeploy, check sign-in and one AI feature,
  revoke the old one); legacy long-lived keys are a separate, standing exposure and are deactivated once nothing
  uses them. Which keys fall in which group is in the owner-held plan.
- Exact remaining actions: the owner decides per key; a session can prove a rotation afterwards from the database
  provider's request logs (key kind and distinct keys are visible without any value; logs are kept for days only).
- Risks: rotating a legacy signing secret signs every user out; deleting a secret key cannot be undone.
- Owner approval: explicit permission per key. Complexity: M. Priority: P1 (public-launch gate in #184).

### INF-RUI-06 — Spending on a Preview really stops at its limit

- Status: the owner fixed small daily and monthly amounts for Preview (`AI_BUDGET_DAILY_USD`,
  `AI_BUDGET_MONTHLY_USD`) and a separate test-project key, and required that the limits really enforce.
- Code finding (read in `apps/web/src/server/ai/budget.ts`; described in §3.7 of #214): the application budget is a
  hard stop when it works, but the five long-standing AI tasks **go ahead when the budget is unset or cannot be
  checked**. The guarantee is therefore the provider's limit, and that is an alert only until "enforce a hard limit"
  is switched on.
- Exact remaining actions: the owner confirms the provider's hard limit (§4, step 3a); decide in CST whether the
  five tasks should fail closed outside Production (a logic change, not this workstream's to make unasked).
- Priority: P2. Complexity: S (setting) or M (code).

### INF-RUI-07 — Fixed review address and the iPhone checks

- Status: the pointer branch `staging/review` **does not exist** on GitHub (verified 2026-12-16). It may be created
  only after the switch is proven, with the owner's go, by pushing the commit to review to that one branch
  (`PREVIEW-ISOLATION.md` §7). It has no variables of its own.
- Exact remaining actions: create the pointer; read the branch's stable address from the deployment page and give
  it to the owner outside the repository; he opens it in Safari, passes the host's authentication, signs in with his
  staging address and checks the pill; then the installed app.
- Unproven: whether the home-screen app stays signed in behind the host's authentication. Read in the framework's
  source: the manifest link gets `crossorigin="use-credentials"` on previews, so the manifest should load. Advice:
  sign in in Safari first, then add to the home screen. Record the result with the review.
- Blocks: RED-014 and RED-040 (the owner's phone review of the redesign).
- Complexity: S. Priority: P1.

### INF-RUI-08 — Protection of the production catalogue workflow's environment

- Status: UNVERIFIED. `production-catalog.yml` runs in the GitHub environment `cellr-production-catalog`. Whether it
  requires a reviewer, is limited to `main` and holds its secret at environment level cannot be read by a session
  (the secrets and environments API is closed to it).
- Exact remaining actions: the owner checks the three points in the repository's settings and says so.
- Priority: P2. Complexity: S.

### INF-RUI-09 — Fork protection and the platform's system variables

- Status: UNVERIFIED. The repository is public; a pull request from a fork must not get a deployment with any key
  without authorisation (§4, step 6). Whether `VERCEL_ENV` and the other system variables reach build and server is
  what the guard and the prototype gate rest on (`RISK-REGISTER.md` R24, R25).
- Partly evidenced: #214's description reports that its own preview build was refused with reason `preview`, which
  shows the system variables reached a **preview build** on 2026-12-13. Not shown: the server at run time, and a
  production build with the guard in it.
- Exact remaining actions: the owner reads the fork protection setting; a session reads the build log of a new
  preview and of the first production build after the merge for the absence of an "unmarked" refusal (§5, check 9).
- Priority: P1 (it decides whether INF-RUI-03 can merge without stopping the production build). Complexity: S.

### INF-RUI-10 — #215: update with `main`, renumber, merge

- Status and evidence (GitHub, 2026-12-16): open **draft**, head `9142f0de`, checks green on that head, not
  mergeable. Trial merge: `registry.ts` only. Newly found: #215 carries register **1.24.0, which `main` now has
  itself**; it needs a version above whatever #214 takes.
- Content: 14 files, 3,341 insertions: `scripts/catalog-tools/review-{model,scenarios,rows,seed}.ts` and tests, the
  mode in `staging-pilot.sh`, `staging-catalog.yml` and a rehearsal in CI's database job (`scripts/db-review-seed.sh`,
  on the schema with and without migration 0065), `apps/web/e2e/review-cellars.spec.ts`, `REVIEW-DATASET.md`.
- Exact remaining actions: merge `main` in (after #214 if that merges first), regenerate the inventory, renumber,
  gate, CI; mark ready; ask the go; merge. **Merging seeds nothing.**
- Owner approval: separate go. Complexity: S. Priority: P1.

### INF-RUI-11 — First run of the review seed on staging

- Status: **never run.** Five households with fixed ids in a reserved namespace (empty; small; filled with reliable
  windows; no windows; edge cases), names starting with "Review · ".
- Exact remaining actions, in this order, each on the owner's go: (optional) he adds the Actions secret
  `REVIEW_MEMBER_EMAILS` to the staging environment; he approves a run of `staging-catalog.yml` with mode
  `review-seed`; mode `review-check` reports counts; `review-remove` takes everything away again.
- How it stays safe: one transaction that deletes those households and inserts them again; counts outside the
  namespace are compared before and after and the run stops on any difference; the workflow holds the staging
  database address only; no address of a person is in the repository, an input or a log.
- Known limits: no label photos (INF-RUI-14); drinking-window phases hold for a year after seeding, then seed again.
- Acceptance: `review-check` reports the expected counts; the owner sees the five cellars in the household switcher.
- Owner approval: per run. Complexity: S. Priority: P1 (RED-014 needs it).

### INF-RUI-12 — Review households 6 to 8

- Status: built local-only on top of #215 (two commits, head `d23dfa46`, 6 files, 677 insertions, register 1.24.3):
  6 "Grote kelder" (1,000 wines, 2,000 bottles, 583 departed bottles), 7 "Verspreid" (one wine in all eight kinds of
  place), 8 "Geschiedenis" (two years of history and a wishlist of twelve). File:
  `scripts/catalog-tools/review-scenarios-phase3.ts`. The owner asked for them on 2026-12-15.
- Exact remaining actions: restore from the bundle (RED-010), rebase on the updated #215, publish as a follow-up
  draft (it is "PR 9" of RED-011) once isolation is confirmed; then a seed run on his go.
- Needed by: RED-014 (1,000-wine case on a real phone) and RED-018 (windowing measurement).
- Complexity: S. Priority: P2.

### INF-RUI-13 — Staging app icon and name

- Status: proposal shown to the owner on a decision card; unanswered; not built. Recommended: the icon in Noir
  colours with a band "TEST", name "CELLR Test" (a longer name is cut off under an iPhone icon).
- Exact remaining actions after #214 merges: follow `getEnvironmentLabel()` (exists only in #214) in
  `app/layout.tsx` (the `apple-touch-icon` link and `appleWebApp.title`) and `app/manifest.ts`; generate the icon with
  `scripts/generate-icons.mjs` (precedent: the admin app's manifest). Staging has its own address, so it installs
  beside the real app.
- Priority: P3. Complexity: S.

### INF-RUI-14 — Review dataset backlog

- Deferred by the owner (2026-12-13) until a review needs them: every kind of 3D furniture (needs the depth switch
  for more than one bottle per cell); Shared Racks (its migrations on staging first, then a new table in
  `review-rows.ts` and a second household); kept Sommelier conversations (a new table; migration 0069 on staging
  first); label photos (storage objects need staging's storage credentials, which the workflow does not hold).
- Priority: P3, deferred.

### INF-RUI-15 — Notice to the other workstreams

- Status: on 2026-12-13 the session gave the owner a short notice to paste into the other projects (previews now run
  on staging; previews built before the switch must not be used; no AI feature or writing test on a preview until he
  confirms). Whether it was delivered is UNVERIFIED. This handover and the Ultra Sprint documents can take its place.
- Priority: P2. Complexity: S.

### INF-RUI-16 — Hosted projects that may be removable

- Status: the owner-held inventory lists hosted projects that may no longer be needed. Standing instruction: the
  temporary validation project is **not deleted or paused** until the hosted validations of Shared Racks and of the
  Privacy Recovery Ledger are provably done (SC3, BAK). Cost impact belongs to CST.
- Owner approval: explicit permission per project. Priority: P2, deferred.

## Reconciliation

- Conflicting status claims and preferred source:
  1. The session reported #214 as mergeable and clean on 2026-12-13. GitHub on 2026-12-16: both #214 and #215
     conflict with `main` (`registry.ts` only). Preferred: GitHub.
  2. The seed backlog says "verify staged isolation". Nothing has been verified since 2026-12-13 and the owner's own
     word of 2026-12-15 is "not yet proven". Preferred: the owner.
  3. #214's description gives the order (the owner gives Preview its own values first, then the merge) and does not
     say the first step is complete. Do not read the green checks of #214 as proof of hosted isolation: the CI step
     proves the guard, not the hosting platform's variables.
  4. Register versions: `main` 1.24.0, #215 1.24.0, #214 1.24.1, #132 1.24.1, the local branch 1.24.3. One owner
     assigns the line (see RED-012).
- Duplicate or obsolete PR candidates (do not close): none. #184 stays open: three of its items are outside this
  file.
- Local-only work and safe transfer plan: `claude/review-dataset-phase3` (INF-RUI-12) is in the bundle described in
  [redesign-2.md](redesign-2.md); the same rules apply (no push before the isolation confirmation). The staging icon
  proposal picture and the list of old previews are in the project's shared files, not in GitHub.
- Missing GitHub items (propose, do not create without approval): an issue for the budget's fail-open behaviour
  (INF-RUI-06); an issue for the staging icon (INF-RUI-13); a checklist comment on #184 linking INF-RUI-01 to 05.
- Cross-workstream dependencies and proposed ownership:

  | With             | What                                                                                                                                                               | Proposed owner                      |
  | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------- |
  | RED              | RED-011, RED-014, RED-040 wait for INF-RUI-01, 02, 07, 11 and 12                                                                                                   | INF does the steps; RED consumes    |
  | Every workstream | No AI feature or writing test on a preview until INF-RUI-01; old previews are not used                                                                             | orchestrator repeats the rule       |
  | SOP, SCN, RAT    | `staging/sommelier` and its branch-scoped values stay as they are                                                                                                  | those workstreams                   |
  | SC3, BAK         | The temporary validation project (INF-RUI-16); migrations on staging before a preview can show them                                                                | SC3, BAK                            |
  | CST              | Preview budgets and the fail-open finding (INF-RUI-06); removable projects                                                                                         | CST                                 |
  | Migration owner  | Staging keeps production's migrations: a branch with a new migration cannot be reviewed on a preview until that migration is on staging                            | orchestrator (`MIGRATION-QUEUE.md`) |
  | All              | `registry.ts` version line; every new environment variable documented in `PREVIEW-ISOLATION.md` §3, never one credential entry for Production and Preview together | one register owner                  |

- Explicitly deferred/rejected tasks and why: INF-RUI-14 and INF-RUI-16 (owner, until needed or proven); moving
  `staging/sommelier` (rejected: assumed in use); a share link for review (rejected without his word).
- Not this session's, left to the INF owner: INF-003 (database function review), the production storage backup
  check and the `staging/sommelier` server key and sign-in item of #184. This session has no evidence on any of them.
- Manual owner-only tests/actions and evidence references: INF-RUI-01, 04, 05, 06 (provider limit), 08, 09, 11, 15.
  Evidence held by the owner outside the repository (titles as in the project): "Voorstel afgeschermde
  UI-reviewomgeving CELLR"; "Handleiding reviewomgeving en scheiding Preview en Production"; "Inventaris en
  verwijderings- en rotatieplan CELLR"; the file `preview-isolation/oude-previews.tsv`; the picture
  `review-dataset/staging-icoon-voorstel.png`.

## Submission summary

- Counts by priority: P0 1, P1 8, P2 5, P3 2 (16 tasks). By class: release blockers 10, wanted functionality 3,
  optional 1, deliberately deferred 2.
- New tasks not previously tracked: all sixteen are children of the two seeds; outside any GitHub item before this
  file: INF-RUI-04 to 09, 12, 13, 15 and 16. Newly found on 2026-12-16: #214 and #215 conflict with `main` again;
  #215's register version is taken by `main`; `staging/review` does not exist.
- Known omissions: INF-003 and the other #184 items named above; any hosted fact.
- Access limitations: no hosted read; no test re-run; GitHub secrets and environments are not readable by a session.
- The session considers this supplemental handover complete for its part of INF. Nothing here is VALIDATED.
