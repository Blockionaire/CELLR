# Sommelier V1+ — go-live gap audit and sprint plan

2026-12-01, against `main` at `e6e3111` (P3–P7, monitoring #160 and the P8 tooling #164 merged; every part off).
Six read-only audits (all vitest suites green behind an OpenAI guard: web 1,811, domain 2,105, sommelier-eval 127) (AI quality, UX, backend, production engineering, QA, architecture) built on the existing
documents and reported only what those miss or still hold open, with code evidence. The paid P8 evaluation measures
the frozen commit `c5926890` in a separate environment; nothing here changes it.

Three states are kept apart throughout: **technically ready** (code and tests on `main`), **approved on content** (P8,
the wine professional, real users), **activated in Production** (an owner decision per phase).

Severity: **P0** blocks any production activation · **P1** needed before a broad launch · **P2** soon after · **P3**
Sommelier 2.0. **BLOCKED-P8**: cannot be decided or finished before the P8 results are read.

## 1. Where it stands

| Area                   | Technically ready                                | Approved on content                         | Activated |
| ---------------------- | ------------------------------------------------ | ------------------------------------------- | --------- |
| `check` (P3)           | yes                                              | no: P8 running; removed-sentence review     | no        |
| `annotate` (P4)        | yes                                              | no: wine professional (tables, 50 samples)  | no        |
| `quantities` (P5)      | yes                                              | no: wine professional (pour rules)          | no        |
| `menu` (P6)            | yes                                              | no: P8 menu set; professional's menu scores | no        |
| `fallback` (P7)        | yes; needs a per-request deadline first (ARCH-6) | no: knowledge review (D-49)                 | no        |
| Monitoring, rollback   | yes (#160; remove the name and redeploy)         | rollback time not measured (OPS-4)          | —         |
| Production config      | —                                                | not verified (OPS-1, OPS-2: owner actions)  | —         |
| People on a real phone | protocols and checklists ready                   | not done (UX-1)                             | —         |

No P0 was found in the code. The P0s are approvals and owner actions.

## 2. Backlog

### P0 — before any production activation

| ID      | What is missing                                                                                                                                  | Who               | BLOCKED-P8 | Acceptance                                                                                                           |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------- | ---------- | -------------------------------------------------------------------------------------------------------------------- |
| P8      | The paid v6/v7 comparison and the menu set, read                                                                                                 | agent (running)   | —          | results report §1–§3; stop rules a–e passed or every stop reviewed                                                   |
| UX-1    | No person has used V1+ on a device                                                                                                               | owner, 3–5 users  | yes        | phone checklist signed NL+EN; ≥ 3 sessions; every "not acceptable" fixed                                             |
| EXPERT  | The wine professional's review: serving/decanting/pour tables, 50 annotations, the removed and kept sentences, the menus, the fallback knowledge | wine professional | partly     | the review forms returned; for `fallback` also D-49                                                                  |
| OPS-1   | Production configuration unverified; the form now also asks for the advice model and effort (§8.1 row 8)                                         | owner             | no         | §8.1 rows 1–8 filled in; Production's model and effort equal what P8 measured                                        |
| OPS-2   | Budget fails open for the sommelier; budgets and a blocking provider limit not confirmed for Production; a phase reaches every user at once      | owner             | no         | both budgets visible on the admin AI page; provider hard limit on; no `ai_budget_unguarded` line in the phase-0 week |
| STAGING | The staging Preview (STAGING_PREVIEW.md B–D) not yet deployed and proven isolated                                                                | owner, then agent | no         | D1–D6 pass; STAGING GO                                                                                               |

### P1 — before a broad launch

| ID                    | Finding (evidence)                                                                                                                                                                                                                                                                                      | Owner (sub-sprint)      | BLOCKED-P8     | Acceptance                                                                                                       |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------- | -------------- | ---------------------------------------------------------------------------------------------------------------- |
| AIQ-3                 | A ref with brackets or another case in `bottle_refs`, menu `courses[].ref` or the compare drops the card: exact lookups (`domain/sommelier.ts`, `sommelier-menu.ts`)                                                                                                                                    | S-CORE-1                | merge after P8 | all three paths normalise; bare refs unchanged; tests                                                            |
| BE-5                  | A failing household lookup while recording usage turns a paid answer into a 500 (`service.ts` recordUsage)                                                                                                                                                                                              | S-CORE-1                | merge after P8 | the answer survives; test                                                                                        |
| ARCH-6 / OPS-5 / UX-4 | No overall deadline: two 30 s attempts plus reads and the fallback against the route's 60 s; a stopped function gives an error and records nothing                                                                                                                                                      | S-CORE-2                | merge after P8 | one deadline passed down; worst case < 55 s in a test; the fallback always answers                               |
| AIQ-1                 | P8's cellars are one invented producer with single vintages: its false-positive and miss rates do not carry over to real cellars                                                                                                                                                                        | S-QUAL                  | no             | a reviewed sample on a realistic synthetic cellar (≥ 150 wines, real producers, several vintages) before phase 1 |
| AIQ-2                 | The "0 invented cellar facts" gate is wider than the check: no rule for ratings, maturity, reserved, grape/region of owned wines                                                                                                                                                                        | S-QUAL, then S-CORE     | partly         | rules for what the digest can verify, or the review instructions name these classes                              |
| BE-1                  | Kept answers show the cellar as it was (counts, places, reserved, free bottles) for up to 7 days                                                                                                                                                                                                        | S-CORE-3 + S-UI         | no             | cards re-read on load, or marked "at the time"; test: open a bottle, reload                                      |
| UX-2                  | The question box does not grow                                                                                                                                                                                                                                                                          | S-UI-1 (started)        | no             | grows to ~4 lines; e2e                                                                                           |
| UX-3                  | A tall new answer lands on its last card on a phone                                                                                                                                                                                                                                                     | S-UI-1 (started)        | no             | top of the new answer in view at 360 px; e2e                                                                     |
| UX-4c                 | Only "Thinking…" during a long wait                                                                                                                                                                                                                                                                     | S-UI-1 (started)        | no             | a second line after ~8 s                                                                                         |
| OPS-3                 | Signals only on request; log retention unknown; no alert on the sommelier probe or the budget lines                                                                                                                                                                                                     | owner (+ code optional) | no             | a week of `sommelier_answer` retrievable; test alert fires                                                       |
| OPS-4                 | Rollback time never measured; the kill switch needs a redeploy                                                                                                                                                                                                                                          | owner                   | no             | a redeploy and an instant rollback timed; §8.1 row 7                                                             |
| QA-1                  | No test sees real model output (fakes only; the check's corpus is AI-written)                                                                                                                                                                                                                           | P8, then S-QUAL         | yes            | the paid vectors committed; removed sentences reviewed; real answers kept as a re-runnable test set              |
| QA-2                  | Full CI with everything merged not yet green on one run: `c5926890` cancelled after a 3D shard's test server failed to start (infrastructure); `e6e3111` running. Nightly 3 of the last 10 green; flake list out of date (`smart-cellar-3d.spec.ts:466`, `filters.spec.ts:254`, `annotate.test.ts:669`) | S-DOCS / CI owner       | no             | one completed run of all 14 shards on a head with #164, recorded in the dashboard; flake list updated            |

### P2 — soon after launch

| ID       | Finding                                                                                                                                           | Owner                    | BLOCKED-P8 |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------ | ---------- |
| ARCH-1   | The 3.0 engine path (`sommelier_engine`) is still wired into requests and silently disables `fallback`                                            | S-CORE                   | yes        |
| ARCH-3/4 | Stale release docs; `CELLR_SOMMELIER` missing from SETUP.md                                                                                       | S-DOCS (this PR)         | no         |
| ARCH-5   | Register edges for svc-sommelier (domain rules, runtime config) and the latency risk                                                              | S-DOCS                   | no         |
| ARCH-9   | Open PRs: migration number clashes (SC3D `…055`, #148/#131 `…056`, #94 `…051`); #94 not marked draft                                              | owner / their sessions   | no         |
| BE-2     | Answers without the model, GET/DELETE conversation and PUT feedback have no rate limit                                                            | S-CORE                   | no         |
| BE-3     | 30–45 database round trips per question; household looked up ~6–8 times                                                                           | S-CORE                   | no         |
| BE-4     | "7 days" counts from the last question (policy decision; a migration if per-message)                                                              | owner                    | no         |
| AIQ-4    | The words are not checked against the cards (risk R-14 half mitigated)                                                                            | S-CORE                   | partly     |
| AIQ-5    | Above 120 wines the shortlist ignores the dish                                                                                                    | S-CORE                   | no         |
| AIQ-6    | Rolling back `check` alone leaves menu reasons only partly checked                                                                                | S-DOCS (rollback rule)   | no         |
| AIQ-7    | The menu prompt (up to 8 refs) contradicts "at most 3 refs"                                                                                       | S-CORE                   | yes        |
| AIQ-8    | A cut-off answer is not recognised; the repair repeats the same limit                                                                             | S-CORE                   | partly     |
| AIQ-9    | The plain no-model answer: prefix matching, no negation                                                                                           | S-CORE                   | no         |
| AIQ-10   | No re-measurement trigger when the model snapshot or prompt changes; prompt version not logged                                                    | S-CORE                   | no         |
| OPS-6    | The "probe degraded twice" stop criterion fires falsely at beta volume                                                                            | owner (wording proposed) | no         |
| OPS-7    | No rollout per group of users (all or nothing per deployment)                                                                                     | owner decision           | no         |
| UX-5..8  | Contradicting copy (budget/price, "nothing" with cards); screen readers hear too much; "New conversation" deletes at once; "Use my taste" unclear | S-UI-2                   | partly     |
| QA-3     | "V1 unchanged" is not reproducible from the repository (the 1,008-run proof was a scratch test); the v6 prompt is not pinned                      | S-QA                     | no         |
| QA-4     | The rollout phases (`annotate,quantities`; `check,…`; `…,menu`) never run in a browser; the 32-combination matrix is English, one turn, 4 wines   | S-QA                     | no         |
| QA-5     | No route or wiring test on pull requests (`route.ts`, the composition in `services.ts`, `getSommelierParts`)                                      | S-QA                     | no         |
| QA-6     | Timing assertions in the PR unit job (`sommelier-check.review.test.ts`, `annotate.test.ts`) can flake                                             | S-QA                     | no         |
| QA-7     | The phone checklist and UX protocol assume all five parts on; the phases show fewer; "AI unavailable" on the Preview has no written procedure     | S-DOCS                   | partly     |

### P3 — Sommelier 2.0

ARCH-2/7/8 (inert switches, duplication at the 3.0 seam, unused exports — after #95 closes), ARCH-10 (one risk list),
BE-6/7/8 (in-flight dedupe and a worst-case size test, cancelling the fallback's reads, shared profiles and the
catalogue), OPS-8/9, QA-8/9 (a D-step per part on staging; realistic 100–300-wine cellars and 12-message tests), UX-9..12 (replayed fade-in, the fallback's look, Tonight not kept, one conversation only).

## 3. Sub-sprints

One Sommelier core PR open at a time (the answer path: `server/sommelier/{service,intelligence}.ts`, `parts/*`,
`ai/prompts/sommelier*`, `domain/sommelier-*`). Nothing on the answer path is merged before P8 is read, so the measured
code is the shipped code until a deliberate change.

| Sub-sprint | Scope                                                                                                | Branch                             | Files (owner)                                                       | Depends on      | Tests                              | Conflict risk                 |
| ---------- | ---------------------------------------------------------------------------------------------------- | ---------------------------------- | ------------------------------------------------------------------- | --------------- | ---------------------------------- | ----------------------------- |
| S-DOCS     | ARCH-3/4, OPS-1 row, rollback rule, this audit                                                       | `claude/sommelier-golive-docs`     | `docs/**` only                                                      | —               | format                             | low                           |
| S-UI-1     | UX-2, UX-3, UX-4 (client)                                                                            | `claude/sommelier-ux-input-scroll` | `features/sommelier/**`, messages `sommelier`, one new e2e spec     | —               | unit, sommelier e2e phone+desktop  | low (messages)                |
| S-CORE-1   | AIQ-3, BE-5                                                                                          | `claude/sommelier-refs-normalise`  | `domain/sommelier{,-menu,-check}.ts`, `server/sommelier/service.ts` | P8 read (merge) | unit, 32 combinations, V1 proof    | medium (service.ts)           |
| S-CORE-2   | ARCH-6 deadline                                                                                      | next, after S-CORE-1               | `service.ts`, `ai/openai.ts`, `parts/fallback.ts`                   | S-CORE-1        | slow-fake-model test; e2e fallback | high (service.ts)             |
| S-CORE-3   | BE-1 kept answers vs current cellar                                                                  | after S-CORE-2                     | `conversation.ts`, repository, screen (with S-UI)                   | S-CORE-2        | reload after opening a bottle      | medium                        |
| S-QUAL     | AIQ-1/2: realistic synthetic cellar, review                                                          | after P8                           | new eval fixtures (not the frozen P8 sets)                          | P8              | free benchmark                     | low                           |
| S-UI-2     | UX-5..8                                                                                              | after S-UI-1                       | `features/sommelier/**`, messages                                   | S-UI-1          | unit, e2e                          | low                           |
| S-QA       | QA-3 committed V1 golden, QA-5 route/wiring test, QA-6 timing → operation counts, QA-4 phase servers | after S-CORE-1                     | tests and `playwright.config.ts` (integration owner)                | —               | the new tests themselves           | medium (playwright.config.ts) |

**Integration order:** S-DOCS and S-UI-1 any time → P8 read → S-CORE-1 → S-CORE-2 → S-CORE-3 / S-QUAL / S-UI-2 →
ARCH-1 (one decision) → the P2 list. The register: each PR adds its own entries, bumps `version` at rebase,
regenerates the inventory. Central regression after each core merge: the 32 combinations, the V1-unchanged proof,
the sommelier e2e specs and full CI with all 14 shards.

## 4. Critical path to a controlled launch

P8 read → (S-CORE-1, S-CORE-2 merged; a short re-measure only if the answer path changed what P8 measured) → staging
GO → owner on a phone + 3–5 users + the wine professional's forms → owner actions OPS-1/2/3/4 → phase 0 (baseline
week) → phase 1 `check` → phase 2 `annotate` + `quantities` → phase 3 `menu` → phase 4 `fallback` (after D-49), each
at least a week, with the stop criteria fixed beforehand.

## 5. Actions: what the agent prepares, what the owner does or approves

### Staging (one shielded Preview on the staging database; STAGING_PREVIEW.md)

| #   | Action                                                                                                                                     | Agent prepares (no deploy, no config change)                                                           | Owner does or approves                                                   |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------ |
| S1  | Bring `staging/sommelier` to the commit to be tested (main after the PRs chosen for the trial)                                             | names the exact commit and its CI run; the push itself starts a Preview build                          | approves the push (= a Preview deployment)                               |
| S2  | Branch-scoped variables (staging database, separate model key, budgets, `CELLR_SOMMELIER`, `CELLR_FEATURES` empty, `DESIGN_GALLERY` empty) | the exact list of names per phase, with the expected value class (never a secret)                      | sets them in Vercel (done for the first set; check C5 once)              |
| S3  | Staging Auth: site URL and one redirect on the stable branch address; e-mail only; allow-list                                              | the SQL and dashboard steps with their checks (B1–B6)                                                  | runs them; adds testers to the allow-list                                |
| S4  | Isolation proof D1–D6 after the first build                                                                                                | runs the read-only checks it can (staging SQL counts, logs) and the browser checks of D2–D5 on request | signs in (D1), confirms production counts unchanged, approves STAGING GO |
| S5  | `CELLR_ADMIN_USER_IDS` for staging                                                                                                         | the query to find the staging user id; an invalid value fails closed (nobody is admin)                 | sets it after the first sign-in                                          |
| S6  | Phase per trial (`annotate,quantities` first; `check`/`menu` only after P8 is read; `fallback` owner only)                                 | a checklist per phase (QA-7)                                                                           | edits `CELLR_SOMMELIER` for the branch and redeploys                     |

### Production (PRODUCTION_READINESS.md §4, §5, §8)

| #   | Action                                                                            | Agent prepares                                                          | Owner does or approves                                          |
| --- | --------------------------------------------------------------------------------- | ----------------------------------------------------------------------- | --------------------------------------------------------------- |
| P1  | The read-only configuration form §8.1 rows 1–8                                    | the form, the `vercel env ls` commands, what each answer means          | fills it in (names only), or grants the connector read access   |
| P2  | Daily and monthly budgets; a blocking hard limit on Production's provider project | the check on the admin AI page; the meaning of `ai_budget_unguarded`    | sets the variables and the provider limit                       |
| P3  | Log retention or a drain; one test alert                                          | which events to keep and alert on (MONITORING.md)                       | connects a drain / alert in the hosting provider                |
| P4  | Phase 0: baseline week, one timed redeploy and one timed instant rollback         | the baseline queries and the record template                            | runs the redeploy and rollback, notes the times                 |
| P5  | Stop criteria per phase fixed before phase 1 (OPS-6 wording)                      | the proposal (a probe "failed", or an error rate over at least N calls) | decides the numbers                                             |
| P6  | Each phase: `check` → `annotate`+`quantities` → `menu` → `fallback` (after D-49)  | the gate evidence per part on the dashboard                             | approves each phase separately; changes the Production variable |
