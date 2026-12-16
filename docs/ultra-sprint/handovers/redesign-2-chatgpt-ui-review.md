# Workstream handover — Redesign 2.0 (ChatGPT UI review and orchestration session)

- Workstream ID / session ID: RED / `chatgpt-ui-review-20261216` (supplemental session handover).
- Status: **SUBMITTED (downloadable Markdown; central import pending). Not VALIDATED.**
- Verified on: 2026-12-16 (initial intake and follow-up read-only verification at approximately 18:54 UTC).
- Main SHA inspected: `96fdd2775de96e7eb3ce82c7e986ead67e4d3132` (scaffold PR #230 merge). The preliminary central inventory was pinned to `f776f7a2a18cbdb6015b14d1d9244731d77a3f6e`; it is not the latest inspected main.
- Intended destination: `docs/ultra-sprint/handovers/redesign-2-chatgpt-ui-review.md`; proposed docs branch `docs/ultra-sprint-redesign-chatgpt-ui-review-20261216`. Keep the main RED handover and any coding-session handover intact; coordinator reconciles this supplement. Do not copy this file into a feature branch. Owner instruction at follow-up: deliver the complete Markdown file only; no direct GitHub write attempts. Central Claude Code or Codex session will collect and import the handovers.
- Evidence: the full available UI redesign conversation, owner-provided Phase 0/1/1d/2c/3 and review-environment reports; current GitHub PRs/issue metadata, branch search, selected code, actual migration filenames and sprint/Ultra Sprint documents. The branch/PR inspection is read-only. Source references below use repository paths, PR numbers and descriptions of owner-held evidence rather than private artifact URLs.
- Limits: no access to the Claude coding environment, local worktrees, unpushed commits, raw local test runs or the missing Phase 3 screenshot assets. No independent execution of application tests or actual device review. No full code audit of every route/branch; selected files and metadata inspected. Do not treat PR descriptions or prior assistant GO recommendations as independent proof, or as owner release approval. Hosted settings, deployment/runtime behavior, database application, flags and acceptance remain **UNVERIFIED** for release purposes; private verification belongs to INF/other owners. No production observations, values, secrets, account identifiers or user data in this file.

## Scope and history

The owner wants CELLR to be a world-class premium consumer wine app, not merely a consistent generic dashboard. Redesign 2.0 must improve perceived design and usability as well as technical quality, retaining recognizable Maison and Noir themes, Instrument Serif and Geist, the existing wine artwork, accessible interactions and current feature contracts. Wine and collection are the hero, not third-party UI components. Preserve a better existing screen rather than replace for the sake of change. UI-only by default: no schema, AI prompt/engine, entitlement, auth, billing, privacy or domain changes unless separately approved. Zero new runtime dependencies, free legally permitted sources only. Existing React/Next.js, Tailwind, Motion, Lucide, Three.js and Playwright support the approach; no need to replatform.

This supplement covers the entire available redesign review session (including the infrastructure work prompted by unsafe UI previews and the subsequent Phase 3 local work). Other project conversations/workstreams are not claimed as exhaustively reviewed. They are linked for coordination, not transferred into RED ownership. The requested Ultra Sprint consolidates existing work, not permission to build, merge or activate it.

### Historical decisions and completed work

| Phase / reference                  | Outcome and current repository disposition                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Initial brief and Phase 0 (10 Dec) | Audit recommended no new dependencies, a missing Card primitive, 9 radius deviations, one elevation level, 52 arbitrary text sizes, 83 separate card implementations, 44 pages, no visual regression references at that baseline. Decisions: MIT-only reusable code, no Pro/Commons Clause in public repo, admin tokens only with simple chart reuse considered, defer 3D changes until upstream settled, local installation/baseline first. Old `docs/01-design-overhaul-plan.md` D0–D11 built per old report, D12 polish not equivalent to current completed work; superseded by Redesign 2.0. |
| Phase 1a #205 / 1b #206            | Baseline and Playwright screenshot harness, opt-in design system, Card/radius/elevation/type/motion/spacing, shared primitives and chart kit. Merged; do not rebuild. Proposed primitive inventory included StatTile, RollingNumber, SectionHeader, StatusPill, Banner, ConfirmSheet, Progress, Timeline, Tooltip/Menu, skeletons and chart kit; check DESIGN-SYSTEM-2.md for exact implemented vs deferred list rather than assume every proposed primitive shipped. No runtime dependency; UI Stacks used as reference, no external code adopted in Phase 1.                                   |
| Phase 1c #207 and 1d #209          | Six interactive core prototypes, later 14 variants; all merged as opt-in gallery work, not a production route redesign. First proposals rejected for generic look, abstract rack dots, inferior bottle hero and scanner. Owner direction in DECISIONS.md: Editorial Home A; existing wine cards with compact controls; rack C only if actual geometry; existing detail hero with anchor navigation; Sommelier 1d with better welcome; existing Insights layout made genuinely interactive; scanner A phone/B tablet-desktop, compact bulk review. No extra general prototype phase.              |
| Phase 2a #210 / 2b #211            | Merged. Noir ink-3 contrast improved and strict `/design` and `/design/prototypes` production gate, app shell/navigation, safe areas and route skeleton/system states, logo optimised. P5 solved, P7 studied and left intact to preserve fast tabs, P10 prototype CSS addressed earlier. Reverify in integration, not reimplement.                                                                                                                                                                                                                                                               |
| Phase 2c #212                      | Merged, contrary to stale README. Editorial Home with existing reliable recommendation logic; corrected distinction between best wine tonight and urgent wine past window, question fallback and Time to open shelf. Existing food pairing retained. Physical acceptance not proven.                                                                                                                                                                                                                                                                                                             |
| P3 #213                            | Merged, contrary to stale README/performance register. Three translation layers and graph test; retain architecture and remeasure later.                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Review infrastructure #214/#215    | Open. Preview isolation (build/runtime guard and staging badge) and separate synthetic review seed workflow. These are INF-owned gates, not phase 3 feature authorisations. Earlier owner approved Vercel configuration work; that scope does not authorise further hosted changes here. Current complete isolation not proven.                                                                                                                                                                                                                                                                  |
| Phase 3 (14–15 Dec)                | Five locally prepared workstreams reported, not pushed; no Phase 3 docs found on inspected main; no matching remote branch found in selected searches. Do not fabricate PR IDs. Reported improvements in cellar and wine detail, rack prototype, collection/history and lab measurements; final integrated E2E still not established. 3g follow-up proposal after review is not independently shown as built or approved.                                                                                                                                                                        |
| Sommelier polish #218–220, CI #221 | Merged. #218 handed two items to Redesign; #219/#220 fixed earlier interactive polish. #221 introduced production-equivalent E2E profile. #224 remains an open issue; #222/#223 are issues, not PRs.                                                                                                                                                                                                                                                                                                                                                                                             |
| Sommelier Premium #225–229         | Open stacked implementation includes Phase 4b as PR D (#228) and E acceptance (#229). Treat as duplicate implementation if another agent proposes rebuilding the same UI/chat history; SOP owns the stack. No inference of live feature, migration or activation.                                                                                                                                                                                                                                                                                                                                |
| Remaining phases                   | 4a scanner/add-wine, 4b integration plus remaining Tonight/Purchase Check, 5 full interactive Insights/taste profile/ratings/social/catalogue, 6 account/onboarding/import/admin, 7 final polish, actual device acceptance and release readiness.                                                                                                                                                                                                                                                                                                                                                |

### Product decisions to preserve (not new approvals)

The repository `DECISIONS.md` records five behavior choices: compact Home figures; safe filter/sort/view state in URL; Insights remains accessible from cellar; chart drill-down into filtered cellar; selecting a rack position during adding is optional. It also records Geist for numbers and Instrument Serif for editorial titles, the existing wine cards and detail hero, and the deferred Schap view. No new feature gates, runtime services, paid model calls, fake streaming/reasoning/progress/match percentages, unsupported trends or new scoring rules. Preserve all existing actions and gated availability. No new chart library or alternative 3D engine without explicit approval.

The latest review proposed additional conditional decisions: no dropped inputs for motion, Recent/Recent toegevoegd wording, preserve anchor rail subject to visual review, safe server profile read subject to authorization/cache/query cost review, no duplicate floating Open bottle button, app-wide font fallback as separate PR, rack recognition colors never presented as actual capsules, production rack integration blocked, history 500-scope disclosure, 3g performance/reliability follow-up, extra synthetic households. These were **assistant recommendations**, not blanket owner sign-off; transfer to OD-011 for confirmation where not already recorded in the original coding-session decisions. The owner previously sent implementation prompts/approved local development; this does not approve any new Ultra Sprint execution, push, merge, deployment, migration, seed or feature activation.

### Verified GitHub snapshot

PR metadata was checked against current repository rather than relying on earlier narrative. Full head SHAs are retained where important for transfer. Merged means GitHub merged only; deployment and activation are not implied. `mergeable=false` on a closed merged PR is not a defect; on an open PR it requires a fresh conflict/preflight check. CI and mergeability are snapshots, not guarantees.

| PR                        | State at inspection                        | Head / merge SHA or note                                                                                 |
| ------------------------- | ------------------------------------------ | -------------------------------------------------------------------------------------------------------- |
| #205                      | Merged                                     | `d488dcc4bef638a5f373f50679d135413d81abee` (merge)                                                       |
| #206                      | Merged                                     | `a5d20c165a2228804d3358cdc0260a7a1c9fd17b`                                                               |
| #207                      | Merged                                     | `e4d4dcc7df21940e68251ec3419bde1dd3629b76`                                                               |
| #209                      | Merged                                     | `09fefe1908763b0d2c58e22deefa867c62f94fd8`                                                               |
| #210                      | Merged                                     | `7e03f30c840550f4da8179cf593bb582c408f4e3`                                                               |
| #211                      | Merged                                     | `25251ddf552823ed5c2326508d164b907fd269b1`                                                               |
| #212                      | Merged                                     | `d16be80c31f1b6295809e0230e177a701f59a12d`                                                               |
| #213                      | Merged                                     | `1dcd2833180475affdc47ff1af8118f73af09300`                                                               |
| #214                      | Open, not draft, not mergeable             | `f4d0ddb689e979d21bf3769d8d02d0ae6474268f`; CI previously green on this head, not hosted isolation proof |
| #215                      | Open draft, not mergeable                  | `9142f0de7bbd18605a302c53384e08a42cf6c856`; CI previously green on this head, no seed implied            |
| #218                      | Merged docs                                | `bd1816de596dae392b5aae2018c0bc13104edf43`                                                               |
| #219                      | Merged                                     | `3205269447be73f6b76b0d932ee82f76d9c46e65`                                                               |
| #220                      | Merged                                     | `008ccf0acb23e77b97e9fc29207395b02278b12d`                                                               |
| #221                      | Merged                                     | `f776f7a2a18cbdb6015b14d1d9244731d77a3f6e`                                                               |
| #225                      | Open, mergeable relative to its base       | `475a52f93641d820bec8fd4e06bd0418a3b75a75`; history foundation                                           |
| #226                      | Open, stacked on A                         | `79f118a63ea4e10e17ff26eb270cb5e9b4c3efe3`                                                               |
| #227                      | Open, stacked on B                         | `831544382c7503877f9398549519dcbbd1c796a7`                                                               |
| #228                      | Open, stacked on C                         | `91e65a3fd73c1226b435c3c0b3a7984814ff6a7e`; Phase 4b redesign                                            |
| #229                      | Open, stacked on D                         | `f6d1d4d2312a7c90db01a29ac702b4dc3c74e504`; E acceptance/perf/cost                                       |
| #131                      | Open draft, not mergeable                  | `1124277a62f98c613537e10207aa11846a2bd532`                                                               |
| #143                      | Open draft, mergeable against stacked base | `3db1019068afa5be70460c0ef7d23d9189db43d0`; actual file overlap with cellar and wine pages               |
| #208                      | Open draft, stacked on #143                | `ea042433201b552143d41630adcd168c3ce9542d`                                                               |
| #132                      | Open draft, not mergeable                  | `6114f9483b429a630f208f80cac35595e6822967`; depth is 0068, not 0067                                      |
| #198                      | Open, not mergeable                        | `67ea6155d5e2ac02c50b212499aa5dd7b131ddf6`; overlaps scanner presentation                                |
| #204                      | Open, not mergeable                        | `ae8fcec1f3be3493188873b2ba84f4af270aa34b`; ratings/scanner acceptance order                             |
| #148, #126, #116, #94–106 | Relevant old open branches                 | See RAT, SCN, TST, SOI; reconcile semantics, not blanket merge.                                          |
| #230                      | Merged docs scaffold                       | `96fdd2775de96e7eb3ce82c7e986ead67e4d3132`; latest inspected main                                        |

Follow-up read-only verification (2026-12-16, approximately 18:54 UTC): main remains at the pinned SHA. PRs #214, #215, #131, #132, #143, #208, #198 and #225–229 retain the listed head SHAs, open/merge status and base branches; #230 remains merged. #143 and #208 are mergeable against their current stacked bases; #214, #215, #131, #132 and #198 are not currently mergeable. The redesign branch search again returned only earlier redesign branches and SOP D, not the five reported local Phase 3 workstreams. The primary `redesign-2.md` handover on main remains the pending scaffold, which this supplemental file does not overwrite. No new hosted verification or application test was performed during the follow-up.

Issue checks: #184 infrastructure launch gates, #183 scanner follow-up, #185 product/cost, #102 3D selection E2E, #222 CI shard/batch flake, #223 activation checklist docs, and #224 forced-colors current-year marker are relevant open items. #224 is addressed on the open #228 branch per PR body; not a merged fix. #222 and #223 returned 404 when queried as PRs and were then verified as issues. Other legacy issues listed in the master backlog belong to their workstream and need separate disposition; no claims that they were closed or solved here.

Selected direct main code inspection: `apps/web/src/features/cellar/cellar-screen.tsx` (523 lines at snapshot), `apps/web/src/features/cellar/vintage-screen.tsx` (956 lines), `apps/web/src/ui/charts/drink-window.tsx`, `apps/web/src/ui/charts/line-chart.tsx`, `apps/web/src/i18n/client-messages.test.ts`. These support the current main vs reported local distinction, not a full diff or code review. Main did not contain `docs/sprints/redesign-2/PHASE-3.md` or `PHASE-3-IPHONE-CHECKLIST.md` at the pinned SHA. Searches for `phase3`, `phase-3`, `review-dataset` yielded no remote branch; redesign branch search found prior phase branches and SOP D. Negative search is not proof of absence under every possible name; recover actual local refs from the original agent.

### Evidence map and common acceptance rules

Read `docs/sprints/redesign-2/{README,DECISIONS,ROUTE-REGISTER,BASELINE,DESIGN-SYSTEM-2,PROVENANCE,REFERENCE-REGISTER,PROTOTYPES,PHASE-1D,PHASE-2A,PHASE-2B,PHASE-2C,P3-TRANSLATIONS,PERFORMANCE-REGISTER,RISK-REGISTER,VISUAL-REGRESSION,MERGE-PREFLIGHT}.md`. Earlier Phase 0 and Phase 1/1d/2c reports and Phase 3 comparison/decision Markdown are owner-held supporting material. Phase 3 Markdown contains relative image references, not embedded actual image assets. Recover local `PHASE-3.md`, `PHASE-3C-RACKS.md`, `PHASE-3-IPHONE-CHECKLIST.md` and full raw measurements before relying on them. Review environment docs live on #214/#215 branches. Read `docs/sprints/sommelier-interactive-ux/HANDOVER-REDESIGN.md` and SOP D/E acceptance and cost records before any 4b work. No private artifact links or hosted evidence in public files.

All tasks inherit CLAUDE.md/AGENTS.md and the Ultra Sprint instructions. For subsequent authorised code changes: format, lint, typecheck, unit/integration (`pnpm format:check && pnpm lint && pnpm typecheck && pnpm test`); actual current architecture inventory/impact and registry tests (`pnpm architecture:inventory`, `pnpm architecture:impact`, `pnpm --filter @cellr/web exec vitest run src/server/system`), migrations additionally `pnpm db:types:check` by migration owner; no weakening of assertions or silent snapshot regeneration. Verify Playwright relevant flows locally and full manual CI on the final candidate tree, including appropriate production-equivalent profile, because regular PR CI is insufficient. Report before/after screenshots with synthetic identical data in NL/EN, Maison/Noir, mobile including 320 px and desktop, keyboard and reduced motion. Check actual device Safari/Android/PWA where relevant. Report all deviations, failures and remaining risks. Never use hosted production data, real AI calls or new runtime services solely for UI review. Apply existing baseline budgets; no invented metrics or thresholds mistaken for verified field measurements. Migration/feature gates remain unchanged unless an independently approved workstream owns them. Each implementation PR, merge, deployment, migration, seed, flag activation and owner acceptance is distinct. Shared migration and architecture ownership is centrally assigned.

## Current inventory

Priorities below are proposals per HANDOVER-TEMPLATE.md, not approvals. P0 = release-stop safety; P1 = launch blocker or major dependency; P2 = important nonblocking; P3 = optional/deferred. RED-001 and RED-002 preserve central seed IDs; RED-003–022/036/040/43/44 expand RED-001 and cross-cutting gates, RED-023–039/041/042 expand RED-002 and cross-workstream scope. Duplicates are deliberately linked, not independent work for two agents. The counts are task records, not an estimate of remaining engineering effort.

| Stable task ID | Title                                                                                | Priority | Status                                                                             | GitHub / code reference                                                                                                                                                                | Dependencies                                                          | Owner approval                                                                                                                            |
| -------------- | ------------------------------------------------------------------------------------ | -------- | ---------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| RED-001        | Preserve, recover and integrate the five Phase 3 local worktrees                     | P1       | LOCAL-ONLY REPORTED; not independently verified                                    | Owner-held Phase 3 comparison and decision reports (14 Dec); no PHASE-3.md or PHASE-3-IPHONE-CHECKLIST.md on pinned main; branch searches                                              | RED-003; SC3-002; TST-001                                             | Local work was reported complete; feature publication and merge not authorised                                                            |
| RED-002        | Reconcile roadmap and ownership of phases 4–7                                        | P2       | PARTLY BUILT elsewhere; remainder open                                             | README.md, ROUTE-REGISTER.md, DECISIONS.md, #218, #225–229, #224                                                                                                                       | RED-001; RED-027; SCN; RAT; APP; orchestration                        | Owner approval of consolidated scope and phase sequencing required                                                                        |
| RED-003        | Prove Preview/Production separation before publishing feature work or hosted reviews | P0       | BLOCKED; #214 open, non-mergeable at inspection                                    | INF-001, #214, #184, docs/review-environment/PREVIEW-ISOLATION.md (branch), OD-003                                                                                                     | INF owner; before RED-001 publication, RED-005 and staging acceptance | Owner approved configuration work earlier; no current permission to merge/deploy or assume isolation                                      |
| RED-004        | Dispose of legacy previews and credential risk with INF                              | P1       | OPEN / hosted evidence UNVERIFIED                                                  | INF-001, #214 procedure §6, #184; owner-held review environment audit                                                                                                                  | RED-003; INF, BAK, CST                                                | Separate approval for deletion, revocation or rotation                                                                                    |
| RED-005        | Finish synthetic staging review workflow and safe reviewer access                    | P1       | BUILT/PUSHED #215 draft, not merged; seed/acceptance UNVERIFIED                    | INF-002, #215, #184; REVIEW-DATASET.md on branch; OD-003                                                                                                                               | RED-003, INF; schema compatibility and approval                       | Separate merge, manual review-seed/check/reset/remove and reviewer approvals                                                              |
| RED-006        | Transfer review households 6–8 and large performance fixtures                        | P2       | LOCAL-ONLY REPORTED; remote branch not found                                       | Reported claude/review-dataset-phase3; Phase 3 decisions §6; #215                                                                                                                      | RED-005; RED-001; SC3 schemas                                         | Proposed/assistant GO-advice only; publish after explicit approval                                                                        |
| RED-007        | Reconcile eight Phase 3 E2E failures and validate definitive stack                   | P1       | LOCAL TESTS REPORTED; final green integrated run NOT demonstrated                  | Phase 3 reports §7; R28/R29; TST-001, #102, #116, #222                                                                                                                                 | RED-001, RED-003; TST/SC3/SCN                                         | No merge until complete evidence and separate owner decision                                                                              |
| RED-008        | Make filter and sorting motion reliable                                              | P1       | LOCAL-ONLY REPORTED; behaviour risk unresolved                                     | Phase 3 decisions §2; R7/R14; cellar-screen.tsx                                                                                                                                        | RED-001, RED-007, RED-011                                             | Keep animation only if input reliability proven; proposed clarification                                                                   |
| RED-009        | Complete safe URL-state, search/filter and navigation contract                       | P1       | LOCAL-ONLY REPORTED                                                                | DECISIONS.md §2; Phase 3 report; cellar-screen.tsx, cellar/page.tsx                                                                                                                    | RED-001, RED-007, RED-017; #143                                       | Five product behaviour decisions already documented; check privacy edge cases                                                             |
| RED-010        | Cellar presentation and compact controls acceptance                                  | P2       | LOCAL-ONLY REPORTED, visual acceptance open                                        | Phase 3 comparison; DECISIONS.md; ROUTE-REGISTER.md                                                                                                                                    | RED-001; RED-008; RED-009                                             | Approved direction; use Recent / Recent toegevoegd proposed; final owner review                                                           |
| RED-011        | Finish large-cellar performance and end-to-end usable interaction measurements       | P2       | LOCAL BASE IMPROVEMENT REPORTED; follow-up not verified                            | PERFORMANCE-REGISTER.md P1/P2; Phase 3 report §performance                                                                                                                             | RED-001, RED-008, RED-012                                             | 3g follow-up proposal, not new implementation authority                                                                                   |
| RED-012        | Reconcile P9 scroll results and bundle budgets                                       | P2       | DISPUTED lab result; follow-up UNVERIFIED                                          | BASELINE.md §7, PERFORMANCE-REGISTER.md P4/P9/P10, Phase 3 performance tables                                                                                                          | RED-001; RED-011                                                      | Approve documented route JS exception if justified                                                                                        |
| RED-013        | Wine page server profile loading, CLS and authorization                              | P1       | LOCAL-ONLY REPORTED; data-access change conditional                                | Phase 3 decisions §3; P6; vintage-screen.tsx and cellar/[vintageId]/page.tsx; #143                                                                                                     | RED-001; RED-007; SC3                                                 | Server read proposed/conditionally accepted in advice; confirm owner if not in decision record                                            |
| RED-014        | App-wide measured metric-adjusted font fallback                                      | P2       | LOCAL wine-only change REPORTED; broader change not built/verified                 | Phase 3 decisions §3, P6; typography tokens                                                                                                                                            | RED-013; RED-036                                                      | Separate small PR, scope approval                                                                                                         |
| RED-015        | Wine detail UX, anchored navigation and honest drink window                          | P2       | LOCAL-ONLY REPORTED; owner visual review pending                                   | DECISIONS.md; Phase 3 report, #218 chart ownership                                                                                                                                     | RED-001, RED-013, RED-028; #143                                       | Direction approved; desktop rail and order proposed, verify owner                                                                         |
| RED-016        | Finish rack miniature prototype quality                                              | P2       | LOCAL-ONLY PROTOTYPE REPORTED; not production                                      | Phase 3 report rack section; PHASE-3C-RACKS.md reported; DECISIONS.md R21                                                                                                              | RED-001; SC3-002; RED-017                                             | Only prototype refinement; production separate approval                                                                                   |
| RED-017        | Integrate rack visualization and preserve Shared Racks/3D contracts                  | P1       | BLOCKED; production work not authorised                                            | SC3-001/002/003, BAK-002; #130 #131 #143 #208 #132; Phase 3 report                                                                                                                     | RED-016, SC3/BAK migration/recovery/privacy; #143 overlapping files   | Separate owner GO once upstream dispositions and dependencies reconciled                                                                  |
| RED-018        | Connect wine selection with 2D and 3D physical locations and finish 3D chrome        | P2       | PROPOSED / integration deferred                                                    | DECISIONS.md, ROUTE-REGISTER.md, Phase 3 review advice; SC3 handover                                                                                                                   | RED-017; SC3                                                          | Separate product decision for new navigation; existing chrome phase conditional                                                           |
| RED-019        | Wishlist and bottle history UX, scope of history search                              | P2       | LOCAL-ONLY REPORTED; approval/acceptance open                                      | Phase 3 comparison and decisions §5; ROUTE-REGISTER.md                                                                                                                                 | RED-001; RED-020                                                      | Direction approved in advice; verify owner                                                                                                |
| RED-020        | Split shared search and filter controls for translation efficiency                   | P2       | FOLLOW-UP PROPOSED; local implementation UNVERIFIED                                | Phase 3 report §where to look; P3; client-messages.test.ts                                                                                                                             | RED-010; RED-019; RED-022                                             | Separate small follow-up after 3a                                                                                                         |
| RED-021        | Home final physical acceptance and retained UX                                       | P2       | MERGED #212; device acceptance UNVERIFIED                                          | PHASE-2C.md §10, DECISIONS.md, #212                                                                                                                                                    | RED-003, RED-005; APP                                                 | Owner device acceptance, any additional change separate                                                                                   |
| RED-022        | Maintain P3 translation and route budgets after integration                          | P1       | MERGED #213; regression gate remains                                               | P3-TRANSLATIONS.md, client-messages.test.ts, #213                                                                                                                                      | All UI agents, RED-020, TST                                           | No reimplementation or new i18n architecture                                                                                              |
| RED-023        | Phase 4a: premium scanner capture and physical-device usability                      | P1       | NOT BUILT on inspected main as redesign; existing scanner functional               | DECISIONS.md §1 Scanner; ROUTE-REGISTER.md; P6/P8; #183, #184, #198, #126                                                                                                              | RED-003, RED-005; SCN-001/002/003; RAT-001                            | Scanner direction documented; implementation and release scope require consolidated owner GO                                              |
| RED-024        | Phase 4a: compact multi-bottle review and trustworthy progress                       | P1       | PROPOSED DESIGN; scanner business-logic implementation elsewhere                   | DECISIONS.md Several bottles; ROUTE-REGISTER.md; Phase 1d report; #198/#183/#204                                                                                                       | RED-023; SCN, RAT, WIN; ordered release queue                         | Compact review direction approved; no change to scanner entitlement or limits                                                             |
| RED-025        | Add-wine flow and optional placement UI                                              | P2       | NOT BUILT as redesign; optional placement is approved design decision              | DECISIONS.md §2; ROUTE-REGISTER.md /cellar/add; Phase 3 report §5                                                                                                                      | RED-023; SC3/SCN; RED-017 for new rack UI                             | No mandatory placement or new placement logic; product approval for changes outside existing flow                                         |
| RED-026        | Resolve scanner and 3D-adjacent test instability with feature owners                 | P1       | OPEN / BASELINE FAILURES reported; exact current status needs reproduction         | R29; #78 #116 #126 #193 #222 #183 #184; e2e/scan.spec.ts:512; scanner2-photos.spec.ts                                                                                                  | SCN, TST, RED-007, RED-023                                            | No assertion/timeout weakening; separate release decision                                                                                 |
| RED-027        | Adopt rather than duplicate CELLR Sommelier Premium phase 4b                         | P1       | PUSHED OPEN stack #225–229, not merged; migration/activation/acceptance UNVERIFIED | SOP-001; #225 A, #226 B, #227 C, #228 D, #229 E; docs/sprints/sommelier-premium/ACCEPTANCE.md on E                                                                                     | SOP primary; SOI-001; INF-001/002; migration queue 0069               | Owner asked for multi-conversation/history and CELLR Sommelier name; retention, merge, migration and activation approvals remain separate |
| RED-028        | Sommelier handover items 4–5 and forced-colors chart fix                             | P1       | BUILT ON OPEN SOP STACK per #228/#229; issue #224 open; not on main                | HANDOVER-REDESIGN.md, #218 merged, #219/#220 merged, #224 issue, #228/#229 open; ui/charts/drink-window.tsx, ui/range.tsx, ui/disclosure.tsx, sommelier/interactive/drink-timeline.tsx | RED-015, RED-027, SOP, TST                                            | One shared chart owner; no duplicate implementation                                                                                       |
| RED-029        | Remaining Phase 4: Tonight, Purchase Check and shared answer UX                      | P2       | REMAINING scope; #228 explicitly leaves Tonight unchanged                          | ROUTE-REGISTER.md /tonight and /sommelier/purchase-check; #228; DECISIONS.md                                                                                                           | RED-027; SOI/SOP; SCN/WIN                                             | Owner to confirm scope after inspecting current routes                                                                                    |
| RED-030        | Phase 5: make full Insights page interactive and actionable                          | P2       | NOT BUILT as production redesign at pinned main; direction documented              | DECISIONS.md §1 Insights; ROUTE-REGISTER.md; Phase 1d; RED-009                                                                                                                         | RED-001, RED-009, RED-031; SC3, RAT, WIN                              | Existing visual page is starting point; chart→filtered cellar approved; scope owner GO                                                    |
| RED-031        | Chart-kit semantic and accessibility corrections before reuse                        | P1       | OPEN / known chart concerns; forced-colors fix on open SOP stack                   | DECISIONS.md Insights; ui/charts/line-chart.tsx (area path present), ui/charts/drink-window.tsx, #224; BASELINE/RISK                                                                   | RED-028, RED-030; shared chart owner                                  | No historical graph with unsupported data; separate approval if backend data changes needed                                               |
| RED-032        | Phase 5: taste profile, ratings and tasting journal                                  | P2       | NOT BUILT as redesign; ratings business work separately open                       | ROUTE-REGISTER.md /ratings, /taste-profile; #148, #204; RAT-001/002                                                                                                                    | RAT, SOI, RED-030/031                                                 | Preserve existing rating and taste logic, separate activation and moderation decisions                                                    |
| RED-033        | Phase 5: catalogue detail, friends and social presentation                           | P2       | NOT BUILT as redesign; gated functionality exists                                  | ROUTE-REGISTER.md /catalog/[recordId], /friends, /friends/[userId]; #94–106, #148, #204                                                                                                | WIN, RAT, SOI, SC3; RED-002                                           | No activation of social/ratings/catalogue features by UI work                                                                             |
| RED-034        | Phase 6: account, authentication, onboarding, import and remaining routes            | P2       | PLANNED; exact coverage needs re-inventory                                         | ROUTE-REGISTER.md /profile, /profile/import, /onboarding, /sign-in, /about/ratings; APP-001                                                                                            | APP, INF, CST, RED-022                                                | Owner confirms scope; no auth/billing/entitlement behavior changes                                                                        |
| RED-035        | Phase 6: admin token alignment and selective cost-chart reuse                        | P2       | PLANNED; no full admin redesign authorised                                         | DECISIONS.md, DESIGN-SYSTEM-2.md, ROUTE-REGISTER.md /admin + 17 subroutes; CST-001/002                                                                                                 | CST, RED-031                                                          | Token alignment approved; reuse chart kit only if simple, no new functionality                                                            |
| RED-036        | Phase 7: final consistency, budgets, accessibility and full regression gate          | P1       | PLANNED; final integrated evidence absent                                          | BASELINE.md §7, VISUAL-REGRESSION.md, RISK-REGISTER.md, PERFORMANCE-REGISTER.md, #221/#222/#223; APP-001                                                                               | All RED tasks and feature owners; TST, APP                            | Final owner visual/technical and release approval separate from build                                                                     |
| RED-037        | External component reference, licence and premium design discipline                  | P2       | REFERENCE REGISTER BUILT; continued selective research planned                     | PROVENANCE.md, REFERENCE-REGISTER.md, DESIGN-SYSTEM-2.md; Phase 0/1/1d reports; SOP UISTACKS-MATRIX.md on #228                                                                         | All UI agents, RED-002                                                | Zero new runtime deps; explicit approval for exception; no paid or restricted code                                                        |
| RED-038        | Additional Schap collection view                                                     | P3       | DEFERRED / explicitly not in redesign                                              | DECISIONS.md §1 Cellar; Phase 1d variant B                                                                                                                                             | RED-010; owner product backlog                                        | Not authorised for current sprint; separate decision later                                                                                |
| RED-039        | Full searchable history and richer wishlist/history data                             | P3       | DEFERRED / new product proposals only                                              | Phase 3 report §where to look and decisions; RED-019                                                                                                                                   | WIN/SC3; backend/API review                                           | Separate owner approval for API or data contract change                                                                                   |
| RED-040        | Recover actual visual artifacts and conduct independent visual review                | P1       | REPORT TEXT AVAILABLE; phase 3 image assets and interactive local UI UNVERIFIED    | Owner-held Phase 0 audit, Phase 1/1d/2c reports, Phase 3 Markdown and decisions; PHASE-3-IPHONE-CHECKLIST.md reported; RED-001                                                         | RED-001, RED-005, RED-036                                             | Owner acceptance required; keep screenshots synthetic and private if appropriate                                                          |
| RED-041        | Staging iPhone/PWA review workflow and distinct test icon                            | P2       | PROPOSED; device and hosted access UNVERIFIED                                      | INF-002, #214/#215, owner-held review environment proposal; APP-001                                                                                                                    | RED-003/005, APP, INF                                                 | No sharing/bypass/protection weakening, new hosted settings or paid plan without approval                                                 |
| RED-042        | Signature interactions and remaining visual polish backlog                           | P2       | PARTLY BUILT / remainder requires actual visual review                             | DECISIONS.md, DESIGN-SYSTEM-2.md, PROTOTYPES.md, PHASE-1D.md, RISK-REGISTER.md                                                                                                         | RED-010/015/023/027/030/036                                           | Improve only if demonstrated better; behavior changes separately approved                                                                 |
| RED-043        | CI coordination: production profile, shards, issue disposition                       | P1       | PROFILE MERGED #221; #222 and #223 open issues                                     | TST-001/002; #221/#222/#223; #116/#102; #218                                                                                                                                           | TST primary, all RED feature owners                                   | Do not touch central workflow without assigned ownership; no CI skipping                                                                  |
| RED-044        | Close documentation drift and keep architecture/register ownership coherent          | P2       | OPEN / stale main documentation verified                                           | README.md, ROUTE-REGISTER.md, PERFORMANCE-REGISTER.md, RISK-REGISTER.md; #205–213, #218, #219/220, #221; CLAUDE.md                                                                     | RED-001/002/036; orchestrator; all workstreams                        | Execution after Ultra Sprint scope approval, not this intake                                                                              |

## Task detail

### RED-001 — Preserve, recover and integrate the five Phase 3 local worktrees

- Status and evidence: LOCAL-ONLY REPORTED; not independently verified. Owner-held Phase 3 comparison and decision reports (14 Dec); no PHASE-3.md or PHASE-3-IPHONE-CHECKLIST.md on pinned main; branch searches.
- Already done: Five locally prepared PRs: 3d measurement, 3a cellar, 3b wine, 3c rack prototype, 3e collection. 3e depends on 3a. Fix rounds reported, no pushed PR identifiers.
- Exact remaining actions: Ask the original coding session to inventory each exact worktree path, base and head SHA, git status, staged/unstaged/untracked work, commits, patch and screenshot assets. Preserve it in place; make an owner-approved local backup or bundle with checksums and safe redacted fixtures. Transfer only after a separate permission; compare each diff against latest main and against other agents. Integrate with merge commits, proposed order 3d → 3a → 3b → 3c → 3e. Recompute ancestry, registry and generated inventory; never reconstruct from screenshots if original code is recoverable.
- Relevant commits/branches/files/issues/docs: Owner-held Phase 3 comparison and decision reports (14 Dec); no PHASE-3.md or PHASE-3-IPHONE-CHECKLIST.md on pinned main; branch searches. See verified SHA table above and local transfer matrix below.
- Dependencies and affected shared files: RED-003; SC3-002; TST-001.
- Risks, privacy/security and cost impact: Lost unpushed work, overlapping PRs, stale tests, inadvertent preview. No feature push or reset/clean/force push during preparation.
- Acceptance criteria and validation commands/evidence: All five heads, dependencies, tests and reproducibility instructions recorded; diff includes intended work only; independent full integrated CI after rebase/merge preparation; owner sees actual images and approves before merge. Common validation rules above apply.
- Migration, feature gate and rollback: None in RED; retain existing gates and rollback via normal approved code rollback. Do not change any flags or database.
- Owner approval or decision required: Local work was reported complete; feature publication and merge not authorised.
- Complexity: L.
- Priority and rationale: P1; major dependency, reliability or release gate.
- Last verified: 2026-12-16 intake; source class: Local reports only; remote Phase 3 not found. Implementation beyond cited repository evidence is UNVERIFIED.

### RED-002 — Reconcile roadmap and ownership of phases 4–7

- Status and evidence: PARTLY BUILT elsewhere; remainder open. README.md, ROUTE-REGISTER.md, DECISIONS.md, #218, #225–229, #224.
- Already done: Approved 1d directions; P3 translations and 2a–2c merged. Premium Sommelier stack now exists; its D/E are not a second redesign task.
- Exact remaining actions: Retain all actual routes; reconcile stale README/route/performance states and old D12 plan during execution, not this intake. Allocate one owner per file, avoid repeating existing code; approve remaining scanner, Insights, account and final polish scope in waves. Verify every route including gated routes and states against current tree.
- Relevant commits/branches/files/issues/docs: README.md, ROUTE-REGISTER.md, DECISIONS.md, #218, #225–229, #224. See verified SHA table above and local transfer matrix below.
- Dependencies and affected shared files: RED-001; RED-027; SCN; RAT; APP; orchestration.
- Risks, privacy/security and cost impact: Duplicate implementation, incorrect activation claims, scope creep.
- Acceptance criteria and validation commands/evidence: Master backlog has one primary owner per task; route register reflects verified merge/deploy/activation/acceptance separately; no route silently omitted or disabled. Common validation rules above apply.
- Migration, feature gate and rollback: None in RED; retain existing gates and rollback via normal approved code rollback. Do not change any flags or database.
- Owner approval or decision required: Owner approval of consolidated scope and phase sequencing required.
- Complexity: M.
- Priority and rationale: P2; important product or quality improvement, without independently established launch-stop status.
- Last verified: 2026-12-16 intake; source class: Existing seed RED-002. Implementation beyond cited repository evidence is UNVERIFIED.

### RED-003 — Prove Preview/Production separation before publishing feature work or hosted reviews

- Status and evidence: BLOCKED; #214 open, non-mergeable at inspection. INF-001, #214, #184, docs/review-environment/PREVIEW-ISOLATION.md (branch), OD-003.
- Already done: Build guard and negative controls built; branch PR reports next build and next dev refuse production database in non-production. Runtime check intentionally only refuses declared non-production; label and procedure built.
- Exact remaining actions: INF must reconcile #214 with main and verify configuration and credential provenance out of band: separate project scopes, staging URL/publishable/server keys, staging admin IDs, independent AI project key and app budgets; preserve staging/sommelier branch overrides and correct production-only entries. Check team/shared env, GitHub/other paths, Vercel system markers and fork protection, authentication/custom domains. Prove a new protected preview authenticates and writes only synthetic staging data; production remains untouched. Negative tests for wrong address; no secret values in repo. Owner confirms evidence, authorises merge and specific preview build separately.
- Relevant commits/branches/files/issues/docs: INF-001, #214, #184, docs/review-environment/PREVIEW-ISOLATION.md (branch), OD-003. See verified SHA table above and local transfer matrix below.
- Dependencies and affected shared files: INF owner; before RED-001 publication, RED-005 and staging acceptance.
- Risks, privacy/security and cost impact: Code guard cannot detect a wrong secret with a staging URL; unauthorised previews and cost exposure. No hosted observations or values committed.
- Acceptance criteria and validation commands/evidence: Code/CI fail closed, real deployment build/runtime isolation demonstrated and staged smoke/login/write checks passed; correct credential binding verified privately, not inferred from URL or green CI. Preserve production availability and rollback. Common validation rules above apply.
- Migration, feature gate and rollback: None in RED; retain existing gates and rollback via normal approved code rollback. Do not change any flags or database.
- Owner approval or decision required: Owner approved configuration work earlier; no current permission to merge/deploy or assume isolation.
- Complexity: L.
- Priority and rationale: P0; release must stop until the safety condition is proven.
- Last verified: 2026-12-16 intake; source class: Duplicate INF-001; priority P0 for this workstream. Implementation beyond cited repository evidence is UNVERIFIED.

### RED-004 — Dispose of legacy previews and credential risk with INF

- Status and evidence: OPEN / hosted evidence UNVERIFIED. INF-001, #214 procedure §6, #184; owner-held review environment audit.
- Already done: Procedure prepared; environment variable changes do not retroactively alter deployed builds.
- Exact remaining actions: Inventory old preview deployments, branch aliases, shared links, retained rollback/staging deployments and historical credentials privately. Retire only affected previews after review; check logs without claiming absence of incident. Identify modern secret vs legacy JWT service-role key and dependencies before planned rotation. Verify OpenAI test project/key limits are enforced (not just budget alerts); separate staging usage from commercial costs. Periodic scope checks.
- Relevant commits/branches/files/issues/docs: INF-001, #214 procedure §6, #184; owner-held review environment audit. See verified SHA table above and local transfer matrix below.
- Dependencies and affected shared files: RED-003; INF, BAK, CST.
- Risks, privacy/security and cost impact: Old deployments retain their built configuration; credential rotation can break dependent services.
- Acceptance criteria and validation commands/evidence: Owner signs off inventory and ordered cleanup; no affected accessible legacy preview remains or risk explicitly accepted; authorised rollback points retained. No credential exposed or unplanned interruption. Common validation rules above apply.
- Migration, feature gate and rollback: None in RED; retain existing gates and rollback via normal approved code rollback. Do not change any flags or database.
- Owner approval or decision required: Separate approval for deletion, revocation or rotation.
- Complexity: M.
- Priority and rationale: P1; major dependency, reliability or release gate.
- Last verified: 2026-12-16 intake; source class: Duplicate INF-001/CST; owner-held evidence. Implementation beyond cited repository evidence is UNVERIFIED.

### RED-005 — Finish synthetic staging review workflow and safe reviewer access

- Status and evidence: BUILT/PUSHED #215 draft, not merged; seed/acceptance UNVERIFIED. INF-002, #215, #184; REVIEW-DATASET.md on branch; OD-003.
- Already done: Five households built (empty, small, full, no windows, edge cases); local transaction/RLS tests and Playwright reported. No hosted seed inferred from merge.
- Exact remaining actions: Reconcile #215, test both current and target compatible schemas. Restrict explicit reviewers to staging allow-list and only tool-owned fixed namespace; verify no existing test data changes. Set up staging/review at approved commit after isolation, preserve staging/sommelier, mark build with visible Staging. Use counts-only workflows and owner-held evidence. Reviewers sign in, reset/check after approved runs, avoid performance tests during interactive review. Handle OTP rate limits and branch-specific config.
- Relevant commits/branches/files/issues/docs: INF-002, #215, #184; REVIEW-DATASET.md on branch; OD-003. See verified SHA table above and local transfer matrix below.
- Dependencies and affected shared files: RED-003, INF; schema compatibility and approval.
- Risks, privacy/security and cost impact: Accidentally running seed on wrong DB; mixed test households; staging auth/email delivery; branch/gate differences.
- Acceptance criteria and validation commands/evidence: Manual workflow approves each run; seed/reset/remove idempotent and rollback on any foreign household; synthetic review sign-in and controlled actions on actual device; compare unaffected data safely. Common validation rules above apply.
- Migration, feature gate and rollback: No migration in #215; seed must validate current schema and approved staging-only target; manual check/reset/remove of own namespace is the rollback mechanism.
- Owner approval or decision required: Separate merge, manual review-seed/check/reset/remove and reviewer approvals.
- Complexity: L.
- Priority and rationale: P1; major dependency, reliability or release gate.
- Last verified: 2026-12-16 intake; source class: Duplicate INF-002. Implementation beyond cited repository evidence is UNVERIFIED.

### RED-006 — Transfer review households 6–8 and large performance fixtures

- Status and evidence: LOCAL-ONLY REPORTED; remote branch not found. Reported claude/review-dataset-phase3; Phase 3 decisions §6; #215.
- Already done: Reported locally tested on disposable databases: ~1,000 different wines, one wine across every location type, two-year history with twelve wishlist entries.
- Exact remaining actions: Recover branch/SHA from coding session; separate follow-up after #215. Reuse scoped seed rules, not a second seed system. Extend later to 500/2,000 bottles with varied vintages, all furniture, Shared Racks, persisted Sommelier and label-photo fixtures only when their features/rights permit; never copy real data.
- Relevant commits/branches/files/issues/docs: Reported claude/review-dataset-phase3; Phase 3 decisions §6; #215. See verified SHA table above and local transfer matrix below.
- Dependencies and affected shared files: RED-005; RED-001; SC3 schemas.
- Risks, privacy/security and cost impact: Large seed/load conflicts and storage cost; synthetic only.
- Acceptance criteria and validation commands/evidence: Repeatable seed/check/reset on disposable DB, only approved namespace affected, verify counts and scenarios; actual hosted seed needs separate owner GO. Common validation rules above apply.
- Migration, feature gate and rollback: None in RED; retain existing gates and rollback via normal approved code rollback. Do not change any flags or database.
- Owner approval or decision required: Proposed/assistant GO-advice only; publish after explicit approval.
- Complexity: M.
- Priority and rationale: P2; important product or quality improvement, without independently established launch-stop status.
- Last verified: 2026-12-16 intake; source class: Local report only; no remote match. Implementation beyond cited repository evidence is UNVERIFIED.

### RED-007 — Reconcile eight Phase 3 E2E failures and validate definitive stack

- Status and evidence: LOCAL TESTS REPORTED; final green integrated run NOT demonstrated. Phase 3 reports §7; R28/R29; TST-001, #102, #116, #222.
- Already done: Reported 1,864 = 1,591 passed + 265 opt-in skipped + 8 failed; design 216 passed. Quick Add expected bare /cellar (now 3D URL), expectation fixed 18/18; anchor scroll immediately after jump fix 20/20. Other failures investigated but summary groups do not add one-to-one to eight.
- Exact remaining actions: Reconcile all eight by spec/project/failure/root cause/repair/owner. Investigate Home photo sheet Enter reopening and 3D Escape→Enter reopen (3/43 vs main 0/26), focus restoration, URL state, animation, scheduling and real user behaviour. Separate baseline failures (cellar3d-premium.spec.ts:124, scanner contrast, R29 glass door and scanner review; racks.spec.ts:183 transient timeout; cleanup.spec.ts:226 title timing reportedly fixed). Rerun full suite on exact integrated candidate; compare main under same load; run #221 approved production profile and actual applicable opt-in suites. Do not waive unexplained red or weaken tests.
- Relevant commits/branches/files/issues/docs: Phase 3 reports §7; R28/R29; TST-001, #102, #116, #222. See verified SHA table above and local transfer matrix below.
- Dependencies and affected shared files: RED-001, RED-003; TST/SC3/SCN.
- Risks, privacy/security and cost impact: Flake can mask functional or keyboard accessibility regression; CI success before fix is not equivalent to current head.
- Acceptance criteria and validation commands/evidence: Exact original eight accounted for; all in-scope regression fixes and full green final manual CI, design snapshots reviewed; documented pre-existing issues have explicit disposition/owner and release decision. Common validation rules above apply.
- Migration, feature gate and rollback: None in RED; retain existing gates and rollback via normal approved code rollback. Do not change any flags or database.
- Owner approval or decision required: No merge until complete evidence and separate owner decision.
- Complexity: L.
- Priority and rationale: P1; major dependency, reliability or release gate.
- Last verified: 2026-12-16 intake; source class: Local report + existing TST references. Implementation beyond cited repository evidence is UNVERIFIED.

### RED-008 — Make filter and sorting motion reliable

- Status and evidence: LOCAL-ONLY REPORTED; behaviour risk unresolved. Phase 3 decisions §2; R7/R14; cellar-screen.tsx.
- Already done: Card glide retained for chip, clear, reset and sort; deferring view/search render improves small cellars. Known possibility of second input lost within a frame; existing main also has this.
- Exact remaining actions: Test rapid chip/chip, chip/search, clear/reset, sort, keyboard and focus, filter sheet close, reduced-motion. Keep decorative motion only if all events applied; disable/interrupt during focus or fast input as necessary. Do not accept dropped actions as normal.
- Relevant commits/branches/files/issues/docs: Phase 3 decisions §2; R7/R14; cellar-screen.tsx. See verified SHA table above and local transfer matrix below.
- Dependencies and affected shared files: RED-001, RED-007, RED-011.
- Risks, privacy/security and cost impact: Motion-induced lost interaction; stale content despite fast paint.
- Acceptance criteria and validation commands/evidence: No lost input under realistic repeated interaction, correct final selection/count/order, accessible keyboard and reduced motion; timings include settled visible results. Common validation rules above apply.
- Migration, feature gate and rollback: None in RED; retain existing gates and rollback via normal approved code rollback. Do not change any flags or database.
- Owner approval or decision required: Keep animation only if input reliability proven; proposed clarification.
- Complexity: M.
- Priority and rationale: P1; major dependency, reliability or release gate.
- Last verified: 2026-12-16 intake; source class: Local report plus session-only stricter criterion. Implementation beyond cited repository evidence is UNVERIFIED.

### RED-009 — Complete safe URL-state, search/filter and navigation contract

- Status and evidence: LOCAL-ONLY REPORTED. DECISIONS.md §2; Phase 3 report; cellar-screen.tsx, cellar/page.tsx.
- Already done: View, sort, filters in address; reported search text and place names never included; restoration of scroll/card on back; true filtered wine and bottle counts.
- Exact remaining actions: Verify allowed params and validation, default/invalid state, direct links, browser/PWA Back/Forward, refresh, shared URL, Quick Add and transitions to/from 3D. Exclude search text, private location names/IDs or sensitive data from URL/analytics/logs. Verify URL state across household changes and filter drill-down from Insights. Maintain four views and direct search.
- Relevant commits/branches/files/issues/docs: DECISIONS.md §2; Phase 3 report; cellar-screen.tsx, cellar/page.tsx. See verified SHA table above and local transfer matrix below.
- Dependencies and affected shared files: RED-001, RED-007, RED-017; #143.
- Risks, privacy/security and cost impact: URL leakage or incorrect state; #143 modifies same route and screens.
- Acceptance criteria and validation commands/evidence: Full E2E with grid/list/racks/3D, filtered counts, reload and back, no disclosure or stale state; route cache and translations safe. Common validation rules above apply.
- Migration, feature gate and rollback: None in RED; retain existing gates and rollback via normal approved code rollback. Do not change any flags or database.
- Owner approval or decision required: Five product behaviour decisions already documented; check privacy edge cases.
- Complexity: M.
- Priority and rationale: P1; major dependency, reliability or release gate.
- Last verified: 2026-12-16 intake; source class: Existing approved behaviour, implementation local. Implementation beyond cited repository evidence is UNVERIFIED.

### RED-010 — Cellar presentation and compact controls acceptance

- Status and evidence: LOCAL-ONLY REPORTED, visual acceptance open. Phase 3 comparison; DECISIONS.md; ROUTE-REGISTER.md.
- Already done: Existing wine cards preserved; compact view selector, search, filters/counts, sort sheet, Insights link, desktop two-column list, skeleton. First card reported 275 vs 362 px at 390.
- Exact remaining actions: Review actual images and iPhone. Use short Recent and full accessible Recent toegevoegd if accepted (match visible text), make type chips discoverable at 320 px and touch targets 44 px. Keep ratings/counts/locations, direct search, wine artwork, all four views, no overlay labels on bottles. Confirm compact Insights link genuinely reachable; no extra shelf view.
- Relevant commits/branches/files/issues/docs: Phase 3 comparison; DECISIONS.md; ROUTE-REGISTER.md. See verified SHA table above and local transfer matrix below.
- Dependencies and affected shared files: RED-001; RED-008; RED-009.
- Risks, privacy/security and cost impact: Compactness can hide filter affordances; no real visual approval yet.
- Acceptance criteria and validation commands/evidence: Before/after identical fixtures in NL/EN, Maison/Noir, 320/390 and desktop; visual approval and all existing actions present; no clipping or inaccessible control. Common validation rules above apply.
- Migration, feature gate and rollback: None in RED; retain existing gates and rollback via normal approved code rollback. Do not change any flags or database.
- Owner approval or decision required: Approved direction; use Recent / Recent toegevoegd proposed; final owner review.
- Complexity: M.
- Priority and rationale: P2; important product or quality improvement, without independently established launch-stop status.
- Last verified: 2026-12-16 intake; source class: Local report; wording refinement session proposal. Implementation beyond cited repository evidence is UNVERIFIED.

### RED-011 — Finish large-cellar performance and end-to-end usable interaction measurements

- Status and evidence: LOCAL BASE IMPROVEMENT REPORTED; follow-up not verified. PERFORMANCE-REGISTER.md P1/P2; Phase 3 report §performance.
- Already done: Reported 160 wines switch 1096→88 ms, slowest search 752→72 ms; 1,000 wines switch 7360→432 ms and search 5280→64 ms (range to 144); 250 wines search 160 ms.
- Exact remaining actions: Separate follow-up after original stack, or orchestrator schedules with exclusive cellar owner. Target ≤200 ms switch at 1,000 unique wines and ≤100 ms key at 250 where feasible, restore Cellar→Home near baseline. Test actual ready-to-use view and correct search results, not just first paint; long frame, rendering, memory, scroll and rapid actions. No new runtime dependency or forced virtualisation.
- Relevant commits/branches/files/issues/docs: PERFORMANCE-REGISTER.md P1/P2; Phase 3 report §performance. See verified SHA table above and local transfer matrix below.
- Dependencies and affected shared files: RED-001, RED-008, RED-012.
- Risks, privacy/security and cost impact: Deferred painting can game first-paint metric; large DOM/layout cost; stale query result.
- Acceptance criteria and validation commands/evidence: Same machine/profile/datasets before/after, raw runs plus distributions at 12/40/160/250/1,000 unique wines and 500/2,000 physical bottles; 160 formal budgets held; exceptions explicitly approved. Common validation rules above apply.
- Migration, feature gate and rollback: None in RED; retain existing gates and rollback via normal approved code rollback. Do not change any flags or database.
- Owner approval or decision required: 3g follow-up proposal, not new implementation authority.
- Complexity: L.
- Priority and rationale: P2; important product or quality improvement, without independently established launch-stop status.
- Last verified: 2026-12-16 intake; source class: Follow-up local/session proposal. Implementation beyond cited repository evidence is UNVERIFIED.

### RED-012 — Reconcile P9 scroll results and bundle budgets

- Status and evidence: DISPUTED lab result; follow-up UNVERIFIED. BASELINE.md §7, PERFORMANCE-REGISTER.md P4/P9/P10, Phase 3 performance tables.
- Already done: Reported 160/2,000 scroll median 6→6 (range 4–9), varied 160 median 9→10; headline says 9 vs 6 yet passed; 1,000 DOM 42,309→3,880, scroll 49→15; shared JS +83 B; cellar route JS +6.6 KB/+14%, CSS +1.1 KB.
- Exact remaining actions: Repeat final same-build measurement including P9 worst/median/range, both 160 datasets, report all failures. Reconcile Cellar→Home 40→56 versus 48→72 and changing 40-wine numbers from earlier fix rounds. Recheck route JS +5% budget, shared +10 KB, CSS +4 KB and prototype CSS isolation, compare full first-load transfer and TBT (scanner/wine variability). Record justified exception with owner approval or reduce.
- Relevant commits/branches/files/issues/docs: BASELINE.md §7, PERFORMANCE-REGISTER.md P4/P9/P10, Phase 3 performance tables. See verified SHA table above and local transfer matrix below.
- Dependencies and affected shared files: RED-001; RED-011.
- Risks, privacy/security and cost impact: Inconsistent performance reports, budget overruns, first frame not usable.
- Acceptance criteria and validation commands/evidence: Single versioned report tied to exact commits, identical environment, raw measurement evidence. P9 only closed when criterion met or explicit exception accepted; no claim of field performance. Common validation rules above apply.
- Migration, feature gate and rollback: None in RED; retain existing gates and rollback via normal approved code rollback. Do not change any flags or database.
- Owner approval or decision required: Approve documented route JS exception if justified.
- Complexity: M.
- Priority and rationale: P2; important product or quality improvement, without independently established launch-stop status.
- Last verified: 2026-12-16 intake; source class: Local report + newly identified contradictions. Implementation beyond cited repository evidence is UNVERIFIED.

### RED-013 — Wine page server profile loading, CLS and authorization

- Status and evidence: LOCAL-ONLY REPORTED; data-access change conditional. Phase 3 decisions §3; P6; vintage-screen.tsx and cellar/[vintageId]/page.tsx; #143.
- Already done: Reported stored profile read parallel to wine, browser API fallback; worst CLS 0.0181 vs 0.0714, photo baseline 0.0704→0.0074.
- Exact remaining actions: Review exact data access under signed-in session/RLS, ownership and cache keys; distinguish existing read moved server-side from an extra request. Ensure no duplicate queries, no cross-user caching, fallback only where needed, stable title and value sections; measure TTFB, query count, total payload, failure paths. Correct price/place wrap at 320 px; retain all wine actions.
- Relevant commits/branches/files/issues/docs: Phase 3 decisions §3; P6; vintage-screen.tsx and cellar/[vintageId]/page.tsx; #143. See verified SHA table above and local transfer matrix below.
- Dependencies and affected shared files: RED-001; RED-007; SC3.
- Risks, privacy/security and cost impact: Data leak via cache or unauthorized read, added database cost, visible title lag.
- Acceptance criteria and validation commands/evidence: Eight wine cases CLS ≤0.05, same content as existing API, no new paid calls, proper isolation, no systematic query/TTFB regression, clean navigation title and P3 tests. Common validation rules above apply.
- Migration, feature gate and rollback: None in RED; retain existing gates and rollback via normal approved code rollback. Do not change any flags or database.
- Owner approval or decision required: Server read proposed/conditionally accepted in advice; confirm owner if not in decision record.
- Complexity: M.
- Priority and rationale: P1; major dependency, reliability or release gate.
- Last verified: 2026-12-16 intake; source class: Local report + conditional follow-up. Implementation beyond cited repository evidence is UNVERIFIED.

### RED-014 — App-wide measured metric-adjusted font fallback

- Status and evidence: LOCAL wine-only change REPORTED; broader change not built/verified. Phase 3 decisions §3, P6; typography tokens.
- Already done: Reported wine title fallback calibrated on 279 wine names; some devices lack the local fallback font; 7/60 navigations title just before page.
- Exact remaining actions: After 3b, test fallback metrics for Instrument Serif headings across Home, cellar, details, Insights and other relevant pages, both languages, long names and iOS. Verify fallback when named local fonts absent and variable widths; measure +~0.4 KB shared CSS proposal. Keep Instrument Serif and Geist; no remote fonts.
- Relevant commits/branches/files/issues/docs: Phase 3 decisions §3, P6; typography tokens. See verified SHA table above and local transfer matrix below.
- Dependencies and affected shared files: RED-013; RED-036.
- Risks, privacy/security and cost impact: Font fallback can vary across platforms; global CSS affects every page.
- Acceptance criteria and validation commands/evidence: Before/after CLS/LCP and visual snapshots on identical text, no adverse wrapping or font jumps, within CSS budget. Common validation rules above apply.
- Migration, feature gate and rollback: None in RED; retain existing gates and rollback via normal approved code rollback. Do not change any flags or database.
- Owner approval or decision required: Separate small PR, scope approval.
- Complexity: M.
- Priority and rationale: P2; important product or quality improvement, without independently established launch-stop status.
- Last verified: 2026-12-16 intake; source class: Local report / follow-up proposal. Implementation beyond cited repository evidence is UNVERIFIED.

### RED-015 — Wine detail UX, anchored navigation and honest drink window

- Status and evidence: LOCAL-ONLY REPORTED; owner visual review pending. DECISIONS.md; Phase 3 report, #218 chart ownership.
- Already done: Hero preserved pixel-for-pixel per report; horizontal anchor row, rail at ≥1280 with column 104 px left, year stepper, dashed rough estimates vs solid wine-specific curve, named 1–5 taste segments, reviews next to own notes. Duplicate radar removed.
- Exact remaining actions: Verify actual visuals and every existing sheet/action/label/source/notes/food pairing/location; anchor highlights track manual scroll immediately after jump, focus unobscured, long names, no duplicate floating Open bottle button. Assess desktop rail and existing plain Refetch control; distinguish estimate/evidence; missing scales omitted, never zero. Check shared chart forced-colors fixes (RED-028).
- Relevant commits/branches/files/issues/docs: DECISIONS.md; Phase 3 report, #218 chart ownership. See verified SHA table above and local transfer matrix below.
- Dependencies and affected shared files: RED-001, RED-013, RED-028; #143.
- Risks, privacy/security and cost impact: Misleading estimates, inaccessible sticky content, cross-PR chart edits.
- Acceptance criteria and validation commands/evidence: Before/after visual acceptance, no content removed; keyboard/touch year navigation accessible; correct chart text/legend, anchor/scroll and all previous actions tested. Common validation rules above apply.
- Migration, feature gate and rollback: None in RED; retain existing gates and rollback via normal approved code rollback. Do not change any flags or database.
- Owner approval or decision required: Direction approved; desktop rail and order proposed, verify owner.
- Complexity: M.
- Priority and rationale: P2; important product or quality improvement, without independently established launch-stop status.
- Last verified: 2026-12-16 intake; source class: Local report + established approved design. Implementation beyond cited repository evidence is UNVERIFIED.

### RED-016 — Finish rack miniature prototype quality

- Status and evidence: LOCAL-ONLY PROTOTYPE REPORTED; not production. Phase 3 report rack section; PHASE-3C-RACKS.md reported; DECISIONS.md R21.
- Already done: Reported all 14 templates, three occupancy cases from real Rack Builder geometry, front capsules/vertical labels/dual-depth/bins, selections and optional shape-coded drink-stage overlay. Big wall sections derived without crossing climate zones, 26px threshold, close view ≥40px bottles /44px targets.
- Exact remaining actions: Improve distant 900-slot metal Maison rendering (reads as stripes), free-slot pine outline contrast from 2.5:1 to ≥3:1, reduce ~333 ms zoom rerender; test all actual template/geometry/orientation and unknown positions. Clearly label open rendering of closed doors; fixed furniture finishes across themes. Hashed capsule colors explicitly recognition colors, never actual capsule claims. Avoid invented slot positions for bins, preserve overlay off by default.
- Relevant commits/branches/files/issues/docs: Phase 3 report rack section; PHASE-3C-RACKS.md reported; DECISIONS.md R21. See verified SHA table above and local transfer matrix below.
- Dependencies and affected shared files: RED-001; SC3-002; RED-017.
- Risks, privacy/security and cost impact: Misleading physical placement, visual contrast, large furniture performance; no new rendering engine.
- Acceptance criteria and validation commands/evidence: 14 templates × occupancies, exact capacity/position/orientation parity to actual model, keyboard/touch navigation and contrast AA, representative performance and true-device visual review. Common validation rules above apply.
- Migration, feature gate and rollback: None in RED; retain existing gates and rollback via normal approved code rollback. Do not change any flags or database.
- Owner approval or decision required: Only prototype refinement; production separate approval.
- Complexity: L.
- Priority and rationale: P2; important product or quality improvement, without independently established launch-stop status.
- Last verified: 2026-12-16 intake; source class: Local report; production intentionally blocked. Implementation beyond cited repository evidence is UNVERIFIED.

### RED-017 — Integrate rack visualization and preserve Shared Racks/3D contracts

- Status and evidence: BLOCKED; production work not authorised. SC3-001/002/003, BAK-002; #130 #131 #143 #208 #132; Phase 3 report.
- Already done: Isolated prototype reported, existing production rack view and 3D engine unchanged. #143 changes same files as 3a and 3b.
- Exact remaining actions: Build file-by-file integration matrix and agree one writer for cellar-screen.tsx, wine-card.tsx, vintage-screen.tsx, app/(app)/cellar/page.tsx and [vintageId]/page.tsx. Reconcile #131, #143, #208, #132 ordered dependencies with coordinator; never merge merely to unlock UI. Respect closed feature gates and privacy boundaries. Integrate miniature via existing geometry/positions when authorised; preserve grid sheets for move/where/place until separately assessed. Validate actual racks incl depth, shared ownership and unknown geometry.
- Relevant commits/branches/files/issues/docs: SC3-001/002/003, BAK-002; #130 #131 #143 #208 #132; Phase 3 report. See verified SHA table above and local transfer matrix below.
- Dependencies and affected shared files: RED-016, SC3/BAK migration/recovery/privacy; #143 overlapping files.
- Risks, privacy/security and cost impact: Cross-workstream conflicts, authorization and recovery risks, migrations not authorised by redesign.
- Acceptance criteria and validation commands/evidence: Correct same position/ownership/capacity in all views, no visibility of pre-membership or private shared data, no placement logic changes, existing 3D performance/functionality retained, SC3/BAK tests and separate owner visual approval. Common validation rules above apply.
- Migration, feature gate and rollback: SC3/BAK own 0065–0068 and the gated release/rollback; see migration sequence below. RED must not apply or renumber them.
- Owner approval or decision required: Separate owner GO once upstream dispositions and dependencies reconciled.
- Complexity: XL.
- Priority and rationale: P1; major dependency, reliability or release gate.
- Last verified: 2026-12-16 intake; source class: Duplicate/cross dependency SC3/BAK; RED owns presentation only. Implementation beyond cited repository evidence is UNVERIFIED.

### RED-018 — Connect wine selection with 2D and 3D physical locations and finish 3D chrome

- Status and evidence: PROPOSED / integration deferred. DECISIONS.md, ROUTE-REGISTER.md, Phase 3 review advice; SC3 handover.
- Already done: Existing 2D/3D access retained; prototype highlights a wine across racks.
- Exact remaining actions: Design safe grid/list/detail→actual rack positions flow using existing placement APIs and permission checks; distinguish multiple bottles/locations and unknown locations; consistent chrome, empty states, occupancy and fullscreen controls after SC3 integration. No separate placement logic or 3D engine rewrite. Keep /design/cellar-3d out of scope unless separately approved.
- Relevant commits/branches/files/issues/docs: DECISIONS.md, ROUTE-REGISTER.md, Phase 3 review advice; SC3 handover. See verified SHA table above and local transfer matrix below.
- Dependencies and affected shared files: RED-017; SC3.
- Risks, privacy/security and cost impact: False physical certainty, shared household leakage, conflict with Rack Builder.
- Acceptance criteria and validation commands/evidence: Exact known locations shown, navigation/back/focus correct, gated or unauthorized data never exposed; device review. Common validation rules above apply.
- Migration, feature gate and rollback: None in RED; retain existing gates and rollback via normal approved code rollback. Do not change any flags or database.
- Owner approval or decision required: Separate product decision for new navigation; existing chrome phase conditional.
- Complexity: L.
- Priority and rationale: P2; important product or quality improvement, without independently established launch-stop status.
- Last verified: 2026-12-16 intake; source class: Conversation-only navigation proposal; chrome in route register. Implementation beyond cited repository evidence is UNVERIFIED.

### RED-019 — Wishlist and bottle history UX, scope of history search

- Status and evidence: LOCAL-ONLY REPORTED; approval/acceptance open. Phase 3 comparison and decisions §5; ROUTE-REGISTER.md.
- Already done: Consistent rows, search and type/status chips from 8 items, truthful counts, desktop two columns/month rail, one back pattern, actions unchanged; existing 500 latest bottles limit.
- Exact remaining actions: Make scope of search clear when only latest 500 bottles loaded; accurate counts within that scope, no implication older rows disappeared. Preserve existing actions including undo/remove, restore two taps within 4 seconds, links only for eligible opened bottles. Keep wishlist already-owned note without ambiguous vintage link, long names and accessible labelled icon actions.
- Relevant commits/branches/files/issues/docs: Phase 3 comparison and decisions §5; ROUTE-REGISTER.md. See verified SHA table above and local transfer matrix below.
- Dependencies and affected shared files: RED-001; RED-020.
- Risks, privacy/security and cost impact: Users may misread search as exhaustive; unknown vintage cannot be linked; no API changes.
- Acceptance criteria and validation commands/evidence: Same dataset visual comparisons at 320/390/1280, both locales/themes; restore/purchase/edit/delete and no-results tested, scope label and counts truthful. Common validation rules above apply.
- Migration, feature gate and rollback: None in RED; retain existing gates and rollback via normal approved code rollback. Do not change any flags or database.
- Owner approval or decision required: Direction approved in advice; verify owner.
- Complexity: M.
- Priority and rationale: P2; important product or quality improvement, without independently established launch-stop status.
- Last verified: 2026-12-16 intake; source class: Local report plus conversation-only 500-scope label. Implementation beyond cited repository evidence is UNVERIFIED.

### RED-020 — Split shared search and filter controls for translation efficiency

- Status and evidence: FOLLOW-UP PROPOSED; local implementation UNVERIFIED. Phase 3 report §where to look; P3; client-messages.test.ts.
- Already done: Reported wishlist/history receive unused filter translations ~1.1 KB (EN 1,067 B, NL 1,161 B).
- Exact remaining actions: Separate filter button module from shared search; scope ClientMessages by route without duplicating used strings. Coordinate exact imports and behavior; measure actual transfer and navigation.
- Relevant commits/branches/files/issues/docs: Phase 3 report §where to look; P3; client-messages.test.ts. See verified SHA table above and local transfer matrix below.
- Dependencies and affected shared files: RED-010; RED-019; RED-022.
- Risks, privacy/security and cost impact: Regression in translation coverage or shared component behavior.
- Acceptance criteria and validation commands/evidence: P3 import-graph test, NL/EN navigation/sheets/no missing messages, no extra runtime requests; unused namespace absent. Common validation rules above apply.
- Migration, feature gate and rollback: None in RED; retain existing gates and rollback via normal approved code rollback. Do not change any flags or database.
- Owner approval or decision required: Separate small follow-up after 3a.
- Complexity: S.
- Priority and rationale: P2; important product or quality improvement, without independently established launch-stop status.
- Last verified: 2026-12-16 intake; source class: Local report / follow-up proposal. Implementation beyond cited repository evidence is UNVERIFIED.

### RED-021 — Home final physical acceptance and retained UX

- Status and evidence: MERGED #212; device acceptance UNVERIFIED. PHASE-2C.md §10, DECISIONS.md, #212.
- Already done: Editorial hero and compact figures; tonight prioritizes at-best then suitable in-window wines; past-window wines under Time to open, question fallback when no suitable wine; no extra AI. Home CLS reported 0.003 in phase 2.
- Exact remaining actions: Verify dark/light bottle visibility, long names and shapes, 320 px/notch/home indicator, Something else stable, food pairing path, Insights figures and fallback for empty/missing windows. No invented wine advice. Investigate photo sheet keyboard flake with TST (RED-007). Final polish if actual device shows weakness.
- Relevant commits/branches/files/issues/docs: PHASE-2C.md §10, DECISIONS.md, #212. See verified SHA table above and local transfer matrix below.
- Dependencies and affected shared files: RED-003, RED-005; APP.
- Risks, privacy/security and cost impact: Lab screenshots do not prove physical device ergonomics or recommendations on live data.
- Acceptance criteria and validation commands/evidence: Real iPhone and Android/browser/PWA results, both themes/locales, correct selection/fallback on synthetic fixtures, no layout jumps or lost access. Common validation rules above apply.
- Migration, feature gate and rollback: None in RED; retain existing gates and rollback via normal approved code rollback. Do not change any flags or database.
- Owner approval or decision required: Owner device acceptance, any additional change separate.
- Complexity: M.
- Priority and rationale: P2; important product or quality improvement, without independently established launch-stop status.
- Last verified: 2026-12-16 intake; source class: Existing merged work; acceptance outstanding. Implementation beyond cited repository evidence is UNVERIFIED.

### RED-022 — Maintain P3 translation and route budgets after integration

- Status and evidence: MERGED #213; regression gate remains. P3-TRANSLATIONS.md, client-messages.test.ts, #213.
- Already done: Three layers root/frame, app/shared, page ClientMessages; Home 333,787→243,243 EN / 246,605 NL bytes; compressed document 78.1→51.8 KB; whole first visit generally only 2–4 KB lighter; /tonight navigation +6.3 KB.
- Exact remaining actions: Update namespace lists and graph tests for every new route/primitive, avoid missing text and unnecessary shared layer growth. Exercise fresh and client navigation in NL/EN incl dynamic sheets/errors. Verify phase 2 locale-sync feedback test fix carried forward. Re-measure per-route payload, transfer, prefetch and performance; note P7 retained tab prefetch.
- Relevant commits/branches/files/issues/docs: P3-TRANSLATIONS.md, client-messages.test.ts, #213. See verified SHA table above and local transfer matrix below.
- Dependencies and affected shared files: All UI agents, RED-020, TST.
- Risks, privacy/security and cost impact: Global messages regression, hidden missing translations, misleading transfer claims.
- Acceptance criteria and validation commands/evidence: Home remains ≤250 KB uncompressed on like fixtures; no MISSING_MESSAGE, no new network fetch per interaction; full relevant E2E and graph budget green. Common validation rules above apply.
- Migration, feature gate and rollback: None in RED; retain existing gates and rollback via normal approved code rollback. Do not change any flags or database.
- Owner approval or decision required: No reimplementation or new i18n architecture.
- Complexity: M.
- Priority and rationale: P1; major dependency, reliability or release gate.
- Last verified: 2026-12-16 intake; source class: Existing merged task with regression gate. Implementation beyond cited repository evidence is UNVERIFIED.

### RED-023 — Phase 4a: premium scanner capture and physical-device usability

- Status and evidence: NOT BUILT on inspected main as redesign; existing scanner functional. DECISIONS.md §1 Scanner; ROUTE-REGISTER.md; P6/P8; #183, #184, #198, #126.
- Already done: Phase 1d preferred near-fullscreen variant A on phone and variant B in tablet/desktop shell. Existing scanner, camera and review contracts must remain.
- Exact remaining actions: Implement native-feeling camera chrome, maximum viewfinder, label framing, reachable shutter/upload, clear close/back and permission/denied/unsupported states. Flash only if actual hardware capability; do not simulate detection boxes or progress unsupported by backend. Preserve single, bulk and upload flows, privacy copy, permissions, camera lifecycle, original scan data, limits and entitlements. Real processing states and meaningful feedback. Check safe-area, rotation, small screens and standalone PWA. Coordinate exact scan-screen.tsx ownership with #198 and #126.
- Relevant commits/branches/files/issues/docs: DECISIONS.md §1 Scanner; ROUTE-REGISTER.md; P6/P8; #183, #184, #198, #126. See verified SHA table above and local transfer matrix below.
- Dependencies and affected shared files: RED-003, RED-005; SCN-001/002/003; RAT-001.
- Risks, privacy/security and cost impact: Native device limitations, image privacy, accidental scan charge or changed limits, camera overlay obstructs controls.
- Acceptance criteria and validation commands/evidence: Actual iPhone Safari/PWA and Android Chrome capture/upload/permissions/flash (where supported), no camera leak on exit, unchanged recognition and costs; P8 baseline 4.1s to live camera on slow profile not worsened, immediate permission/frame state; P6 scanner CLS no worse than baseline and ≤0.05; full scanner and applicable WebKit tests. Common validation rules above apply.
- Migration, feature gate and rollback: SCN owns 0064; RED does not alter scanner flags, limits or entitlements; preserve gated profiles and old behavior.
- Owner approval or decision required: Scanner direction documented; implementation and release scope require consolidated owner GO.
- Complexity: L.
- Priority and rationale: P1; major dependency, reliability or release gate.
- Last verified: 2026-12-16 intake; source class: Existing approved roadmap; physical acceptance duplicate SCN/APP. Implementation beyond cited repository evidence is UNVERIFIED.

### RED-024 — Phase 4a: compact multi-bottle review and trustworthy progress

- Status and evidence: PROPOSED DESIGN; scanner business-logic implementation elsewhere. DECISIONS.md Several bottles; ROUTE-REGISTER.md; Phase 1d report; #198/#183/#204.
- Already done: Phase 1d compared source photo with detected match; owner wanted faster review for larger batches. Existing batch flow and corrections retained.
- Exact remaining actions: One compact overview per photo/wine showing original image, recognized candidate, count, actual review status and expandable details/corrections. Show source and uncertain fields, duplicates, fallback choices and partial failures. Keep all mandatory checks and user confirmation, correct totals, genuine progress only; no auto-selection of ambiguous match, no fake confidence. Use original thumbnail and own 2D bottle only when valid. Preserve batch, retry, upload and rate-limit contracts from current code, not prototypes.
- Relevant commits/branches/files/issues/docs: DECISIONS.md Several bottles; ROUTE-REGISTER.md; Phase 1d report; #198/#183/#204. See verified SHA table above and local transfer matrix below.
- Dependencies and affected shared files: RED-023; SCN, RAT, WIN; ordered release queue.
- Risks, privacy/security and cost impact: Compaction may hide necessary checks; source photo privacy; unapproved paid calls; race with scanner recognition/rate-limit work.
- Acceptance criteria and validation commands/evidence: Single/bulk/large batch, multiple photos and duplicate vintages, unknown/ambiguous labels, limits and errors, no double processing or double additions; existing correction/quantity and privacy semantics unchanged. Same fixtures before/after, actual device acceptance. Common validation rules above apply.
- Migration, feature gate and rollback: SCN owns 0064; RED does not alter scanner flags, limits or entitlements; preserve gated profiles and old behavior.
- Owner approval or decision required: Compact review direction approved; no change to scanner entitlement or limits.
- Complexity: L.
- Priority and rationale: P1; major dependency, reliability or release gate.
- Last verified: 2026-12-16 intake; source class: Approved design direction, separate implementation pending. Implementation beyond cited repository evidence is UNVERIFIED.

### RED-025 — Add-wine flow and optional placement UI

- Status and evidence: NOT BUILT as redesign; optional placement is approved design decision. DECISIONS.md §2; ROUTE-REGISTER.md /cellar/add; Phase 3 report §5.
- Already done: Existing choose-wine/form flow; 1d decision to make placement optional and use Smart Cellar. Phase 3 proposed back above title.
- Exact remaining actions: Align add flow with scanner and wishlist; progress/step indicators with honest states, quantity controls, corrections, existing actions and success feedback (existing uncork moment if appropriate); optional existing place selection, skip without friction, no default assumption about physical location. Use consistent back above heading and actual supported data/fields.
- Relevant commits/branches/files/issues/docs: DECISIONS.md §2; ROUTE-REGISTER.md /cellar/add; Phase 3 report §5. See verified SHA table above and local transfer matrix below.
- Dependencies and affected shared files: RED-023; SC3/SCN; RED-017 for new rack UI.
- Risks, privacy/security and cost impact: New mandatory step or incorrect slot occupancy, changed billing or scanner behavior.
- Acceptance criteria and validation commands/evidence: Quick Add, manual add, no/one/many locations, gated 3D, error and empty states, back navigation, privacy/validation and no extra database/API calls except existing approved ones. Common validation rules above apply.
- Migration, feature gate and rollback: None in RED; retain existing gates and rollback via normal approved code rollback. Do not change any flags or database.
- Owner approval or decision required: No mandatory placement or new placement logic; product approval for changes outside existing flow.
- Complexity: M.
- Priority and rationale: P2; important product or quality improvement, without independently established launch-stop status.
- Last verified: 2026-12-16 intake; source class: Approved direction + local follow-up proposal. Implementation beyond cited repository evidence is UNVERIFIED.

### RED-026 — Resolve scanner and 3D-adjacent test instability with feature owners

- Status and evidence: OPEN / BASELINE FAILURES reported; exact current status needs reproduction. R29; #78 #116 #126 #193 #222 #183 #184; e2e/scan.spec.ts:512; scanner2-photos.spec.ts.
- Already done: Phase 2 noted scanner review measured while sliding; Phase 3 reported scanner contrast failing on main. #222 records batch-scan flake and shard imbalance.
- Exact remaining actions: Coordinate root cause and fix ownership: first-screen photo review timing, contrast of actual screen, batch photo read-once/find previously added wine, WebKit private IndexedDB / route.fetch problems in #184, OCR vintage read twice (#126), alert selector collisions (#116), and other SCN/TST items. Do not silently duplicate their PRs. Test with reduced motion and genuine camera state.
- Relevant commits/branches/files/issues/docs: R29; #78 #116 #126 #193 #222 #183 #184; e2e/scan.spec.ts:512; scanner2-photos.spec.ts. See verified SHA table above and local transfer matrix below.
- Dependencies and affected shared files: SCN, TST, RED-007, RED-023.
- Risks, privacy/security and cost impact: A flaky test can conceal image recognition, accessibility or navigation bugs; do not run paid calls for tests.
- Acceptance criteria and validation commands/evidence: Full targeted scanner specs and WebKit harness green, CI profile preserved; documented reproducible regression tests; #222 shard work assigned TST, no raised timeout/retries to hide fault. Common validation rules above apply.
- Migration, feature gate and rollback: SCN owns 0064; RED does not alter scanner flags, limits or entitlements; preserve gated profiles and old behavior.
- Owner approval or decision required: No assertion/timeout weakening; separate release decision.
- Complexity: L.
- Priority and rationale: P1; major dependency, reliability or release gate.
- Last verified: 2026-12-16 intake; source class: Duplicate TST/SCN; RED owns presentation and accessibility. Implementation beyond cited repository evidence is UNVERIFIED.

### RED-027 — Adopt rather than duplicate CELLR Sommelier Premium phase 4b

- Status and evidence: PUSHED OPEN stack #225–229, not merged; migration/activation/acceptance UNVERIFIED. SOP-001; #225 A, #226 B, #227 C, #228 D, #229 E; docs/sprints/sommelier-premium/ACCEPTANCE.md on E.
- Already done: D already implements gated branded heading/answers, start greeting/cards, context suggestion, recent conversations, docked composer, editorial answers; C history panel/sheet/search/rename/pin/delete; E navigation, focus, concurrency, loading and retry fixes. Existing #219/#220 polish merged.
- Exact remaining actions: Do not rebuild phase 4b separately. SOP reconciles all five PRs and existing engine decisions with main; check selected-conversation scope, persisted history, deletes, retention and privacy, no extra AI for history, old screen when gate off. Review actual screenshots/films with owner; check all approved Redesign interactions against actual backend. Coordinate #228 chart files and RED-028. Follow E release order with production-profile CI, staged migration/purge verification and owner-only staged acceptance.
- Relevant commits/branches/files/issues/docs: SOP-001; #225 A, #226 B, #227 C, #228 D, #229 E; docs/sprints/sommelier-premium/ACCEPTANCE.md on E. See verified SHA table above and local transfer matrix below.
- Dependencies and affected shared files: SOP primary; SOI-001; INF-001/002; migration queue 0069.
- Risks, privacy/security and cost impact: History persistence/privacy, migration and gated API, duplicate feature code, extra model calls, route JS +11.6 KB gzip also when off; budget impact.
- Acceptance criteria and validation commands/evidence: Exact stack integrated with full E2E and privacy/security/retention evidence; Dutch/English, both themes, history concurrency/back/keyboard and card interactions accepted; existing mode unchanged when off. Owner D1–D5 decisions before rollout, no invented advice. Common validation rules above apply.
- Migration, feature gate and rollback: SOP owns 0069, `sommelier_conversations` off by default, purge verification, retention/privacy and gate-off rollback; see sequence below.
- Owner approval or decision required: Owner asked for multi-conversation/history and CELLR Sommelier name; retention, merge, migration and activation approvals remain separate.
- Complexity: XL.
- Priority and rationale: P1; major dependency, reliability or release gate.
- Last verified: 2026-12-16 intake; source class: Duplicate SOP-001, implementation belongs to SOP; RED visual reviewer. Implementation beyond cited repository evidence is UNVERIFIED.

### RED-028 — Sommelier handover items 4–5 and forced-colors chart fix

- Status and evidence: BUILT ON OPEN SOP STACK per #228/#229; issue #224 open; not on main. HANDOVER-REDESIGN.md, #218 merged, #219/#220 merged, #224 issue, #228/#229 open; ui/charts/drink-window.tsx, ui/range.tsx, ui/disclosure.tsx, sommelier/interactive/drink-timeline.tsx.
- Already done: D reports composer 48→0 px at 1280 and 0 at 1440/phone; E covers long conversation. D removed Range.inputLabel and disabled (no caller/test), kept Disclosure props with tests. D fixes now tick forced colors in both places.
- Exact remaining actions: Preserve D/E behavior during integration with local 3b chart work; verify Windows forced-colors visual mark and phase distinctions with text/negative control, keyboard and reduced motion. Validate composer card/slider open and close, one/many answers, top/end, 1280×800/1440×900 and 320/375/390/430 phones; jump to latest, scrolling and both locales/themes. Verify retained Disclosure contract and planner assertions. #224 remains open until actual fix lands; do not close here.
- Relevant commits/branches/files/issues/docs: HANDOVER-REDESIGN.md, #218 merged, #219/#220 merged, #224 issue, #228/#229 open; ui/charts/drink-window.tsx, ui/range.tsx, ui/disclosure.tsx, sommelier/interactive/drink-timeline.tsx. See verified SHA table above and local transfer matrix below.
- Dependencies and affected shared files: RED-015, RED-027, SOP, TST.
- Risks, privacy/security and cost impact: Overlapping chart and range edits; gated Sommelier fix may not cover ungated shared chart unless verified; do not regress #219/#220.
- Acceptance criteria and validation commands/evidence: 0 px composer movement as specified in #218 handover; forced-colors current-year marker visible on both chart implementations; exact existing contracts tests and design suite green. Common validation rules above apply.
- Migration, feature gate and rollback: None in RED; retain existing gates and rollback via normal approved code rollback. Do not change any flags or database.
- Owner approval or decision required: One shared chart owner; no duplicate implementation.
- Complexity: M.
- Priority and rationale: P1; major dependency, reliability or release gate.
- Last verified: 2026-12-16 intake; source class: Existing #218/#224, superseded implementation candidates #228/#229. Implementation beyond cited repository evidence is UNVERIFIED.

### RED-029 — Remaining Phase 4: Tonight, Purchase Check and shared answer UX

- Status and evidence: REMAINING scope; #228 explicitly leaves Tonight unchanged. ROUTE-REGISTER.md /tonight and /sommelier/purchase-check; #228; DECISIONS.md.
- Already done: Current functional flows; #228 retains purchase check entry and cards/planner/reservations/formats/serving/follow-ups, not a full refresh of Tonight or purchase-check.
- Exact remaining actions: Apply same CELLR visual language/tokens and contextual CTAs, premium cards and honest progress to Tonight, purchase-check and AI entry points without modifying decision engine, price/confidence, prompts, model routing, requests, budget or behavior. Check taste-profile access; no fake streaming/reasoning. Avoid duplicating SOP welcome/composer. Improve contextual suggestions only using available facts; future unsupported comparisons documented, not faked.
- Relevant commits/branches/files/issues/docs: ROUTE-REGISTER.md /tonight and /sommelier/purchase-check; #228; DECISIONS.md. See verified SHA table above and local transfer matrix below.
- Dependencies and affected shared files: RED-027; SOI/SOP; SCN/WIN.
- Risks, privacy/security and cost impact: Prototype may imply unavailable backend data; AI costs and latency; overlap with SOI/SOP.
- Acceptance criteria and validation commands/evidence: Functional parity, synthetic tests for available and unavailable data, no additional model calls, unchanged engine outputs and gates; both themes/locales, mobile/desktop. Common validation rules above apply.
- Migration, feature gate and rollback: None in RED; retain existing gates and rollback via normal approved code rollback. Do not change any flags or database.
- Owner approval or decision required: Owner to confirm scope after inspecting current routes.
- Complexity: M.
- Priority and rationale: P2; important product or quality improvement, without independently established launch-stop status.
- Last verified: 2026-12-16 intake; source class: Existing phase 4 route scope; exact remainder after stack review. Implementation beyond cited repository evidence is UNVERIFIED.

### RED-030 — Phase 5: make full Insights page interactive and actionable

- Status and evidence: NOT BUILT as production redesign at pinned main; direction documented. DECISIONS.md §1 Insights; ROUTE-REGISTER.md; Phase 1d; RED-009.
- Already done: Owner preferred existing visual variety over mostly bar charts. 1d added interaction prototypes but not production.
- Exact remaining actions: Review every existing visualization, keep useful layout, improve genuinely interactive donuts (wine types), drink-window/timeline, vintage bars, geography, rack occupancy rings, taste profile radar where informative, consumption/history, rating distribution; responsive tooltips, selection/focus, legends, subtle chart motion. Every eligible segment drills into the exact underlying wines via safe filter contract. Provide accessible text/table equivalent and reset/back. Historical value/consumption trends only with reliable actual history; show missing data honestly. Do not invent totals, match scores, estimates as facts or add AI calls.
- Relevant commits/branches/files/issues/docs: DECISIONS.md §1 Insights; ROUTE-REGISTER.md; Phase 1d; RED-009. See verified SHA table above and local transfer matrix below.
- Dependencies and affected shared files: RED-001, RED-009, RED-031; SC3, RAT, WIN.
- Risks, privacy/security and cost impact: False history, non-zero area bias, ambiguous denominators, inaccessible color-only charts, stale filter state.
- Acceptance criteria and validation commands/evidence: All relevant existing charts inventoried and improved or explicitly retained with reason; click/touch/keyboard yields exact filtered wines, counts and correct navigation; NL/EN, Maison/Noir, synthetic empty/small/large fixtures, chart semantics and performance verified. Common validation rules above apply.
- Migration, feature gate and rollback: None in RED; retain existing gates and rollback via normal approved code rollback. Do not change any flags or database.
- Owner approval or decision required: Existing visual page is starting point; chart→filtered cellar approved; scope owner GO.
- Complexity: XL.
- Priority and rationale: P2; important product or quality improvement, without independently established launch-stop status.
- Last verified: 2026-12-16 intake; source class: Approved roadmap; expanded in session, recorded in DECISIONS.md. Implementation beyond cited repository evidence is UNVERIFIED.

### RED-031 — Chart-kit semantic and accessibility corrections before reuse

- Status and evidence: OPEN / known chart concerns; forced-colors fix on open SOP stack. DECISIONS.md Insights; ui/charts/line-chart.tsx (area path present), ui/charts/drink-window.tsx, #224; BASELINE/RISK.
- Already done: SVG chart kit built; line chart has fill on potentially non-zero axis; six wine-type colors not sufficiently distinguishable as chart palette per prior review.
- Exact remaining actions: Fix non-zero-baseline area fill (omit fill or semantically correct zero axis as appropriate); validate ticks, scale, units, labels, denominators, tooltip and keyboard interactions. Choose distinguishable palette plus shape/pattern/labels, support forced-colors and reduced motion, missing values not zero. Reconcile #224 with SOP chart changes and visual snapshots. Avoid new chart dependency.
- Relevant commits/branches/files/issues/docs: DECISIONS.md Insights; ui/charts/line-chart.tsx (area path present), ui/charts/drink-window.tsx, #224; BASELINE/RISK. See verified SHA table above and local transfer matrix below.
- Dependencies and affected shared files: RED-028, RED-030; shared chart owner.
- Risks, privacy/security and cost impact: Misleading interpretation of financial value or maturity, low contrast; shared primitive can affect multiple routes.
- Acceptance criteria and validation commands/evidence: Unit/visual tests for zero/non-zero, negative/flat, absent/partial data, high contrast, both themes, accessible descriptions; no misleading plot in production. Common validation rules above apply.
- Migration, feature gate and rollback: None in RED; retain existing gates and rollback via normal approved code rollback. Do not change any flags or database.
- Owner approval or decision required: No historical graph with unsupported data; separate approval if backend data changes needed.
- Complexity: M.
- Priority and rationale: P1; major dependency, reliability or release gate.
- Last verified: 2026-12-16 intake; source class: Known defect and issue cross-reference. Implementation beyond cited repository evidence is UNVERIFIED.

### RED-032 — Phase 5: taste profile, ratings and tasting journal

- Status and evidence: NOT BUILT as redesign; ratings business work separately open. ROUTE-REGISTER.md /ratings, /taste-profile; #148, #204; RAT-001/002.
- Already done: Phase 3 deliberately left /ratings to phase 5; taste profile current gauges and preferences.
- Exact remaining actions: Use consistent timeline, stars, compact insights and taste visualizations, explicit missing/insufficient evidence, accessible edit/empty states and honest source labels. Interactive personal taste radar only if real data supports it and not redundant. Preserve ratings provenance (community vs external), source scores and moderation; review #148 against 0062, not blindly merge. Coordinate RAT/WIN on catalogue/rating claims.
- Relevant commits/branches/files/issues/docs: ROUTE-REGISTER.md /ratings, /taste-profile; #148, #204; RAT-001/002. See verified SHA table above and local transfer matrix below.
- Dependencies and affected shared files: RAT, SOI, RED-030/031.
- Risks, privacy/security and cost impact: External score provenance, moderation and consent, old branch/schema conflict.
- Acceptance criteria and validation commands/evidence: All existing rating/proof-note/preference actions work, accessible keyboard and empty states, no fake data, no change to rating formula, visibility, import rights or taste AI. Common validation rules above apply.
- Migration, feature gate and rollback: RAT owns old #148 vs 0062 reconciliation and rating feature gates; no migration in RED.
- Owner approval or decision required: Preserve existing rating and taste logic, separate activation and moderation decisions.
- Complexity: L.
- Priority and rationale: P2; important product or quality improvement, without independently established launch-stop status.
- Last verified: 2026-12-16 intake; source class: Existing phase 5 scope; duplicate ratings logic belongs to RAT/SOI. Implementation beyond cited repository evidence is UNVERIFIED.

### RED-033 — Phase 5: catalogue detail, friends and social presentation

- Status and evidence: NOT BUILT as redesign; gated functionality exists. ROUTE-REGISTER.md /catalog/[recordId], /friends, /friends/[userId]; #94–106, #148, #204.
- Already done: Existing gates and route shells; catalog hero to match wine detail; friend lists/recommendations.
- Exact remaining actions: Align record page hero, ratings/source labels and status, friend rows/avatars, share cards, empty/error states. Keep consent, permissions and privacy boundaries, no invented public profile/collection facts. Coordinate legacy Sommelier social branch dispositions; English region localization belongs WIN (placeLine shared across ~22 locations, #218).
- Relevant commits/branches/files/issues/docs: ROUTE-REGISTER.md /catalog/[recordId], /friends, /friends/[userId]; #94–106, #148, #204. See verified SHA table above and local transfer matrix below.
- Dependencies and affected shared files: WIN, RAT, SOI, SC3; RED-002.
- Risks, privacy/security and cost impact: Unintended exposure of social data or unlicensed external content; cross-workstream overlap.
- Acceptance criteria and validation commands/evidence: Gated and ungated behavior correct across test profiles; all existing social/catalogue actions preserved, no cross-user leakage or new data use. Common validation rules above apply.
- Migration, feature gate and rollback: None in RED; retain existing gates and rollback via normal approved code rollback. Do not change any flags or database.
- Owner approval or decision required: No activation of social/ratings/catalogue features by UI work.
- Complexity: L.
- Priority and rationale: P2; important product or quality improvement, without independently established launch-stop status.
- Last verified: 2026-12-16 intake; source class: Existing scope; primary domain ownership WIN/RAT/SOI. Implementation beyond cited repository evidence is UNVERIFIED.

### RED-034 — Phase 6: account, authentication, onboarding, import and remaining routes

- Status and evidence: PLANNED; exact coverage needs re-inventory. ROUTE-REGISTER.md /profile, /profile/import, /onboarding, /sign-in, /about/ratings; APP-001.
- Already done: Existing profile cards, OTP/PIN, import flow and onboarding; shell states merged in #211.
- Exact remaining actions: Premium account groups, theme/language controls, avatar, confirmations, sign-in/onboarding step transitions, honest progress and import feedback; consistent settings, privacy, subscription/usage and all remaining user-facing/system states. Check actual feature entitlements and claims only; no forced upgrade or payment integration. Keep feedback locale sync, auth permission, account deletion/export and privacy flows intact. Audit actual routes including gated and newly added routes.
- Relevant commits/branches/files/issues/docs: ROUTE-REGISTER.md /profile, /profile/import, /onboarding, /sign-in, /about/ratings; APP-001. See verified SHA table above and local transfer matrix below.
- Dependencies and affected shared files: APP, INF, CST, RED-022.
- Risks, privacy/security and cost impact: Authentication breakage, misleading pricing, privacy flows, missing translation; scope creep.
- Acceptance criteria and validation commands/evidence: Both locales/themes, long texts, auth and OTP/PIN/keyboard, safe areas, error/offline/empty, import success/failure, existing settings and account privacy actions tested. Physical acceptance with APP where needed. Common validation rules above apply.
- Migration, feature gate and rollback: None in RED; retain existing gates and rollback via normal approved code rollback. Do not change any flags or database.
- Owner approval or decision required: Owner confirms scope; no auth/billing/entitlement behavior changes.
- Complexity: L.
- Priority and rationale: P2; important product or quality improvement, without independently established launch-stop status.
- Last verified: 2026-12-16 intake; source class: Existing phase 6 plus initial session ideas; coordinate APP/CST. Implementation beyond cited repository evidence is UNVERIFIED.

### RED-035 — Phase 6: admin token alignment and selective cost-chart reuse

- Status and evidence: PLANNED; no full admin redesign authorised. DECISIONS.md, DESIGN-SYSTEM-2.md, ROUTE-REGISTER.md /admin + 17 subroutes; CST-001/002.
- Already done: Owner wanted costs, AI, usage dashboards to benefit from existing chart/stat primitives if feasible.
- Exact remaining actions: Inventory actual admin routes, align radius/elevation/type and use existing StatTile/charts where justified for cost, AI, usage. Retain English admin and existing auth/actions, architecture visualization, source accuracy, units/time ranges. Do not implement new metering, pricing or probe logic here; refer CST.
- Relevant commits/branches/files/issues/docs: DECISIONS.md, DESIGN-SYSTEM-2.md, ROUTE-REGISTER.md /admin + 17 subroutes; CST-001/002. See verified SHA table above and local transfer matrix below.
- Dependencies and affected shared files: CST, RED-031.
- Risks, privacy/security and cost impact: Admin chart could distort cost basis; accidental expansion into infrastructure and billing.
- Acceptance criteria and validation commands/evidence: Admin functional parity and permission tests; no extra runtime deps or external data calls; no misleading or hidden cost values; charts pass semantics tests. Common validation rules above apply.
- Migration, feature gate and rollback: None in RED; retain existing gates and rollback via normal approved code rollback. Do not change any flags or database.
- Owner approval or decision required: Token alignment approved; reuse chart kit only if simple, no new functionality.
- Complexity: M.
- Priority and rationale: P2; important product or quality improvement, without independently established launch-stop status.
- Last verified: 2026-12-16 intake; source class: Existing scoped decision; duplicate CST data logic. Implementation beyond cited repository evidence is UNVERIFIED.

### RED-036 — Phase 7: final consistency, budgets, accessibility and full regression gate

- Status and evidence: PLANNED; final integrated evidence absent. BASELINE.md §7, VISUAL-REGRESSION.md, RISK-REGISTER.md, PERFORMANCE-REGISTER.md, #221/#222/#223; APP-001.
- Already done: Baseline screenshots and design visual regression harness merged #205; design system and opt-in prototypes #206/#207/#209; shell/logo #211; P3 #213.
- Exact remaining actions: Rebuild baseline and final candidate on same machine/fixtures/CPU/network, compare route JS ≤+5% unless approved exception, shared JS ≤+10KB, CSS ≤+4KB, LCP ≤2.5s and ≤+10% baseline spread, CLS ≤0.05 rebuilt, everyday interaction ≤baseline+16ms and rebuilt ≤200ms; no scroll regressions, scanner/3D pipeline unchanged. Full routes, feature flag profiles, 320px and up, desktop/tablet, actual iOS/Android, keyboard/assistive technology, WCAG 2.2 AA, reduced-motion, PWA/offline/back, long NL/EN strings, failure/empty states, large collections. Preserve deterministic screenshots and explicitly review changes. Audit route coverage, reconcile D12 of superseded first plan rather than falsely mark done. Run complete integration and production-equivalent CI; record independent reviewers.
- Relevant commits/branches/files/issues/docs: BASELINE.md §7, VISUAL-REGRESSION.md, RISK-REGISTER.md, PERFORMANCE-REGISTER.md, #221/#222/#223; APP-001. See verified SHA table above and local transfer matrix below.
- Dependencies and affected shared files: All RED tasks and feature owners; TST, APP.
- Risks, privacy/security and cost impact: Lab numbers not field metrics; changing browsers/snapshots, untested gates, delayed CI cancellations, real-device differences.
- Acceptance criteria and validation commands/evidence: All required functional/security/accessibility/visual/performance gates met or explicitly accepted with owner; final route and risk registers truthful; no code or deployment approved by documentation alone. Common validation rules above apply.
- Migration, feature gate and rollback: None in RED; retain existing gates and rollback via normal approved code rollback. Do not change any flags or database.
- Owner approval or decision required: Final owner visual/technical and release approval separate from build.
- Complexity: XL.
- Priority and rationale: P1; major dependency, reliability or release gate.
- Last verified: 2026-12-16 intake; source class: Existing phase 7 and public-release dependency APP. Implementation beyond cited repository evidence is UNVERIFIED.

### RED-037 — External component reference, licence and premium design discipline

- Status and evidence: REFERENCE REGISTER BUILT; continued selective research planned. PROVENANCE.md, REFERENCE-REGISTER.md, DESIGN-SYSTEM-2.md; Phase 0/1/1d reports; SOP UISTACKS-MATRIX.md on #228.
- Already done: Current React 19/Next 16/Tailwind 4/Motion/Lucide stack adequate; no external source adopted in phase 1/1d. Own primitives and chart kit built; research reach limited for some sources.
- Exact remaining actions: Use UI Stacks free MIT candidates selectively as visual/behavior reference: stat/rolling number, donut/ring, actual progress, ratings, filter chips, quantity stepper, search/combobox, avatar, timeline, skeleton/empty, approval/theme; plus shadcn, Motion Primitives, Magic UI, Animate UI, React Bits, 21st.dev and AI Elements where useful. Check exact per-component source, license/rights/terms, notices and dependencies before any adoption. Pro and Commons Clause code excluded from public repo, React Bits inspiration only, unknown 21st licences not adopted; shadcn charts would add Recharts, AI Elements must not drive AI SDK migration. Do not blindly run install/skills or install MCP/CLI without approval. Use own tokens, original implementation and provenance register; no CSS injections breaking CSP.
- Relevant commits/branches/files/issues/docs: PROVENANCE.md, REFERENCE-REGISTER.md, DESIGN-SYSTEM-2.md; Phase 0/1/1d reports; SOP UISTACKS-MATRIX.md on #228. See verified SHA table above and local transfer matrix below.
- Dependencies and affected shared files: All UI agents, RED-002.
- Risks, privacy/security and cost impact: Public-repository license contamination, generic templates, unnecessary dependencies, source unavailable.
- Acceptance criteria and validation commands/evidence: No new runtime dependencies; exact provenance and license review for adopted source; no prohibited code or asset, WCAG/reduced motion/CSP/perf; component only if genuine benefit. Common validation rules above apply.
- Migration, feature gate and rollback: None in RED; retain existing gates and rollback via normal approved code rollback. Do not change any flags or database.
- Owner approval or decision required: Zero new runtime deps; explicit approval for exception; no paid or restricted code.
- Complexity: M.
- Priority and rationale: P2; important product or quality improvement, without independently established launch-stop status.
- Last verified: 2026-12-16 intake; source class: Existing source register + session-specific component shortlist. Implementation beyond cited repository evidence is UNVERIFIED.

### RED-038 — Additional Schap collection view

- Status and evidence: DEFERRED / explicitly not in redesign. DECISIONS.md §1 Cellar; Phase 1d variant B.
- Already done: Shelf-like free-standing bottles visually appealing; fewer metadata visible.
- Exact remaining actions: Keep as future option only; if separately approved, prototype against existing four views, compare information density, large collection and mobile ergonomics.
- Relevant commits/branches/files/issues/docs: DECISIONS.md §1 Cellar; Phase 1d variant B. See verified SHA table above and local transfer matrix below.
- Dependencies and affected shared files: RED-010; owner product backlog.
- Risks, privacy/security and cost impact: Extra maintenance and reduced information density.
- Acceptance criteria and validation commands/evidence: No fifth view in current scope; future prototype has measurable value without removing core views. Common validation rules above apply.
- Migration, feature gate and rollback: None in RED; retain existing gates and rollback via normal approved code rollback. Do not change any flags or database.
- Owner approval or decision required: Not authorised for current sprint; separate decision later.
- Complexity: M.
- Priority and rationale: P3; optional or explicitly deferred.
- Last verified: 2026-12-16 intake; source class: Explicitly deferred in repository decisions. Implementation beyond cited repository evidence is UNVERIFIED.

### RED-039 — Full searchable history and richer wishlist/history data

- Status and evidence: DEFERRED / new product proposals only. Phase 3 report §where to look and decisions; RED-019.
- Already done: Existing history latest 500; wishlist/history lack some photos, places and prices; wishes not necessarily tied to a vintage.
- Exact remaining actions: If requested later design server pagination/search across history with accurate scope, permissions and scale; consider extra photos/places/prices only if source/contracts support, and safe navigation for already-owned wine. Do not extend backend in RED now.
- Relevant commits/branches/files/issues/docs: Phase 3 report §where to look and decisions; RED-019. See verified SHA table above and local transfer matrix below.
- Dependencies and affected shared files: WIN/SC3; backend/API review.
- Risks, privacy/security and cost impact: Privacy, pagination and changed semantics; invented or stale metadata.
- Acceptance criteria and validation commands/evidence: Current limit clearly stated; no lost data or false counts; future API change separately approved and tested. Common validation rules above apply.
- Migration, feature gate and rollback: None in RED; retain existing gates and rollback via normal approved code rollback. Do not change any flags or database.
- Owner approval or decision required: Separate owner approval for API or data contract change.
- Complexity: L.
- Priority and rationale: P3; optional or explicitly deferred.
- Last verified: 2026-12-16 intake; source class: Deferred local report / session-only proposal. Implementation beyond cited repository evidence is UNVERIFIED.

### RED-040 — Recover actual visual artifacts and conduct independent visual review

- Status and evidence: REPORT TEXT AVAILABLE; phase 3 image assets and interactive local UI UNVERIFIED. Owner-held Phase 0 audit, Phase 1/1d/2c reports, Phase 3 Markdown and decisions; PHASE-3-IPHONE-CHECKLIST.md reported; RED-001.
- Already done: Independent designer and fix round reported, 216 design snapshots equal; supplied Phase 3 Markdown references relative img/ paths and does not include them. Prior phase reports have images.
- Exact remaining actions: Recover actual screenshot tree/HTML or self-contained report and original test fixture/commit mapping from coding session, not a fabricated before/after. Reproduce 320/390/1280 NL/EN both themes, actual interactions, keyboard focus, loading and representative desktop; visually evaluate preserved wine cards and hero, racks, controls, scanner and later screens. Give owner safe local preview or approved isolated staging.
- Relevant commits/branches/files/issues/docs: Owner-held Phase 0 audit, Phase 1/1d/2c reports, Phase 3 Markdown and decisions; PHASE-3-IPHONE-CHECKLIST.md reported; RED-001. See verified SHA table above and local transfer matrix below.
- Dependencies and affected shared files: RED-001, RED-005, RED-036.
- Risks, privacy/security and cost impact: Text alt descriptions do not establish aesthetics; visual-regression snapshots can miss newly changed production routes.
- Acceptance criteria and validation commands/evidence: All Phase 3 and subsequent route comparisons use identical data/viewports with actual assets accessible; owner approves or rejects per screen, independent reviewer records issues; no real user data. Common validation rules above apply.
- Migration, feature gate and rollback: None in RED; retain existing gates and rollback via normal approved code rollback. Do not change any flags or database.
- Owner approval or decision required: Owner acceptance required; keep screenshots synthetic and private if appropriate.
- Complexity: M.
- Priority and rationale: P1; major dependency, reliability or release gate.
- Last verified: 2026-12-16 intake; source class: Local-only artifacts / acceptance gate. Implementation beyond cited repository evidence is UNVERIFIED.

### RED-041 — Staging iPhone/PWA review workflow and distinct test icon

- Status and evidence: PROPOSED; device and hosted access UNVERIFIED. INF-002, #214/#215, owner-held review environment proposal; APP-001.
- Already done: Proposed fixed staging/review branch, staging label, test households and actual iPhone comparison. Separate staging app icon/name suggested, not established.
- Exact remaining actions: Verify Vercel-authenticated Safari review and iOS Add to Home Screen manifest/icon, standalone storage and login cookies; Vercel auth can block manifest/icon requests, not yet proven. Prefer protected URL; if unsupported use Safari or owner-approved revocable narrowly scoped link with staging auth, never weaken all preview protection. Check Android browser/standalone, safe areas, feedback and reset workflow. Consider clearly distinct Staging icon/name only after verified safe test app install. Verify plan/share-link limits privately.
- Relevant commits/branches/files/issues/docs: INF-002, #214/#215, owner-held review environment proposal; APP-001. See verified SHA table above and local transfer matrix below.
- Dependencies and affected shared files: RED-003/005, APP, INF.
- Risks, privacy/security and cost impact: Auth cookies separate in iOS, leaked link, accidental production writes, rate-limited staging OTP, unexpected hosting cost.
- Acceptance criteria and validation commands/evidence: Owner can compare production version and approved staging revision on physical device without real data/costs; visible environment and exact reviewed commit, protection verified; fallback documented if standalone unavailable. Common validation rules above apply.
- Migration, feature gate and rollback: None in RED; retain existing gates and rollback via normal approved code rollback. Do not change any flags or database.
- Owner approval or decision required: No sharing/bypass/protection weakening, new hosted settings or paid plan without approval.
- Complexity: M.
- Priority and rationale: P2; important product or quality improvement, without independently established launch-stop status.
- Last verified: 2026-12-16 intake; source class: INF/APP duplicate plus optional session-only app icon. Implementation beyond cited repository evidence is UNVERIFIED.

### RED-042 — Signature interactions and remaining visual polish backlog

- Status and evidence: PARTLY BUILT / remainder requires actual visual review. DECISIONS.md, DESIGN-SYSTEM-2.md, PROTOTYPES.md, PHASE-1D.md, RISK-REGISTER.md.
- Already done: Earlier generic designs rejected: abstract rack dots, inferior bottle hero, dominant cards, generic scanner, low-variety Insights. Existing View Transitions, Motion and bottle artwork retained; some effects deliberately not built.
- Exact remaining actions: Review shared-element bottle→detail transitions, card expansion, segmented controls, filter/sort motion, chart/number animation, sheet transitions, contextual success and scanner uncork feedback, skeletons and native-style press feedback. Prefer transform/opacity and reduced-motion still state. Maintain non-gesture alternative for any future swipe, no gratuitous gradients/glows, no fake loading or animations delaying actions. Keep original Maison/Noir, Instrument Serif/Geist and wine as hero; no separate token system. Consider visual progress for actual image-generation state only if pipeline exposes it (do not build image backend here).
- Relevant commits/branches/files/issues/docs: DECISIONS.md, DESIGN-SYSTEM-2.md, PROTOTYPES.md, PHASE-1D.md, RISK-REGISTER.md. See verified SHA table above and local transfer matrix below.
- Dependencies and affected shared files: RED-010/015/023/027/030/036.
- Risks, privacy/security and cost impact: Decorative motion, dropped input, excessive UI density and public app identity diluted.
- Acceptance criteria and validation commands/evidence: Each changed interaction has concrete UX benefit and before/after proof, input reliability, browser fallback, accessible control and budget compliance; keep better existing elements. Common validation rules above apply.
- Migration, feature gate and rollback: None in RED; retain existing gates and rollback via normal approved code rollback. Do not change any flags or database.
- Owner approval or decision required: Improve only if demonstrated better; behavior changes separately approved.
- Complexity: M.
- Priority and rationale: P2; important product or quality improvement, without independently established launch-stop status.
- Last verified: 2026-12-16 intake; source class: Some session-only ideas, not mandatory new features. Implementation beyond cited repository evidence is UNVERIFIED.

### RED-043 — CI coordination: production profile, shards, issue disposition

- Status and evidence: PROFILE MERGED #221; #222 and #223 open issues. TST-001/002; #221/#222/#223; #116/#102; #218.
- Already done: #221 adds production-equivalent server 3105 from approved profile; #222 asks shard balance and scan flake, #223 activation checklist docs.
- Exact remaining actions: Use actual production-equivalent profile, maintain secret-safe tests and all gated test profiles; TST owns shard balance/timeout margin, scan and WebKit fixes with SCN, update required checklists and architecture if workflow changes. Run E2E manually on integrated branch before merge because PR CI alone omits it; sequence merge commits one by one to avoid canceled main runs, inspect next base/diff, production deploy/rollback owner approvals.
- Relevant commits/branches/files/issues/docs: TST-001/002; #221/#222/#223; #116/#102; #218. See verified SHA table above and local transfer matrix below.
- Dependencies and affected shared files: TST primary, all RED feature owners.
- Risks, privacy/security and cost impact: CI cancellation, load imbalance, false green from incomplete suite, exposure of secrets.
- Acceptance criteria and validation commands/evidence: CI proof tied to exact tested tree; all required checks run, no disabled tests, #222/223 disposition with primary owners; final acceptance evidence. Common validation rules above apply.
- Migration, feature gate and rollback: None in RED; retain existing gates and rollback via normal approved code rollback. Do not change any flags or database.
- Owner approval or decision required: Do not touch central workflow without assigned ownership; no CI skipping.
- Complexity: M.
- Priority and rationale: P1; major dependency, reliability or release gate.
- Last verified: 2026-12-16 intake; source class: Duplicate TST-001/002; integration gate. Implementation beyond cited repository evidence is UNVERIFIED.

### RED-044 — Close documentation drift and keep architecture/register ownership coherent

- Status and evidence: OPEN / stale main documentation verified. README.md, ROUTE-REGISTER.md, PERFORMANCE-REGISTER.md, RISK-REGISTER.md; #205–213, #218, #219/220, #221; CLAUDE.md.
- Already done: First plan superseded by Redesign 2.0; main README incorrectly lists 2c/P3 unmerged and Phase 3 not started; route register shell status stale; R25/hosted risks need current owner evidence.
- Exact remaining actions: Update actual source-of-truth phase/route/performance/provenance/risk and decision registers, link exact PRs and owner approvals, preserve open risks and baseline. Do not label local work merged, or code merged as deployed/migrated/activated. Coordinate architecture registry versions/inventory and shared messages/CI/env file conflicts; only code-backed edges confirmed, hosted facts unverified/private. Keep counts current via scripts rather than copy obsolete 44 routes/861 tests.
- Relevant commits/branches/files/issues/docs: README.md, ROUTE-REGISTER.md, PERFORMANCE-REGISTER.md, RISK-REGISTER.md; #205–213, #218, #219/220, #221; CLAUDE.md. See verified SHA table above and local transfer matrix below.
- Dependencies and affected shared files: RED-001/002/036; orchestrator; all workstreams.
- Risks, privacy/security and cost impact: Misleading later agents, register merge conflicts, accidental approval inference.
- Acceptance criteria and validation commands/evidence: All sprint docs match verified repository state, accepted exceptions explicit; architecture inventory/impact/system tests green for functional PRs. Only orchestrator edits master backlog/dependency/migration central files. Common validation rules above apply.
- Migration, feature gate and rollback: None in RED; retain existing gates and rollback via normal approved code rollback. Do not change any flags or database.
- Owner approval or decision required: Execution after Ultra Sprint scope approval, not this intake.
- Complexity: M.
- Priority and rationale: P2; important product or quality improvement, without independently established launch-stop status.
- Last verified: 2026-12-16 intake; source class: Repository documentation drift; newly reconciled. Implementation beyond cited repository evidence is UNVERIFIED.

## Reconciliation

### Status contradictions and precedence

1. Main `README.md`, `ROUTE-REGISTER.md` and `PERFORMANCE-REGISTER.md` are stale: 2c and P3 are merged (#212/#213), not drafts. Shell/system states are merged (#211). D12 of the first design overhaul is superseded, not automatically completed. Do not rebuild or overwrite these phases. Reconcile documentation in an assigned execution PR (RED-044), not this documentation intake.
2. Phase 3 is described as completed locally, not pushed. Its source, local branch names/heads (except the reported dataset branch), commits and actual screenshot files were not available here. Do not infer completion of code review or merge from a report, or say there are five existing GitHub PRs. The original implementation session must provide exact local state. The 3g proposal in this review is not evidence that it ran.
3. Phase 3 original full run 1,864 tests = 1,591 passed + 265 skipped + 8 failed; fix repetitions do not prove a new full green run. Summary groups two fixed, two baseline and two rare issues, leaving an accounting discrepancy; the detailed report additionally mentions cleanup, R29 and rack timeout. Reconcile actual logs, not guessed assignment of all eight. Earlier phase 2 CI counts differ by run (1,546/224 and later 1,551/225); do not sum or compare as a final current suite count. #221 production-equivalent CI profile was merged after local Phase 3 baseline; test the current integrated tree.
4. P1/P2/P6 lab results are strong but P9 claimed pass is disputed. Headline 9 vs 6 missed frames, detailed 6 vs 6 and 9 vs 10 on varied dataset; individual runs exceed. Some later measurements predate the second fix round. Cellar→Home numbers differ (40→56 vs 48→72), and 40-wine switch/search numbers differ by fix round. Reconcile commit-specific raw runs, not choose whichever is best. A +14% route-specific JS increase exceeds +5% budget even with shared JS nearly flat; owner must accept exception or reduce. Do not treat first paint as usable result. See RED-11/12 (IDs RED-011/012).
5. Phase 4b is no longer merely a proposal. #218 handover, #219/#220 merged, #228/#229 on open SOP stack build the requested UX and fix composer/forced-colors items. Do not assign a second agent to rewrite the same screen. SOP stack is gate-off until approvals and migration, and does not redraw Tonight. Issue #224 remains open pending actual verified landing. #222/#223 are issues, not PRs. Legacy Sommelier branches may be superseded or incompatible; SOI decides.
6. Infrastructure: a public URL pointing to staging does not prove its secret keys or all historic previews safe. Green #214 CI is not hosted proof; runtime check is intentionally less strict than build check; do not claim release safety without INF evidence. A documentation-only branch may trigger a hosting preview; previous scaffold workflow demonstrated that automatic deployment is possible. This intake made no remote write because the owner explicitly disallowed deployments and isolation is not yet demonstrated. The owner subsequently directed all sessions to deliver Markdown only, without retrying GitHub writes. The central importer must coordinate a safe publication path. No change to preview settings made during intake.
7. Some earlier assistant text rated visual designs or made recommendations before reviewing all actual images. Phase 3 text reports and alt descriptions do not establish aesthetics; owner explicitly criticized inferior scanner and rack dots at 1c. Preserve the actual approved design decisions, not arbitrary 0–100 scores. Require actual visuals and real device review.

### Local-only work and safe transfer plan

| Reported unit  | Proposed ancestry / scope                              | Known refs and gaps                                                                                                                            |
| -------------- | ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| 3d measurement | base, then 3a/3b etc                                   | Fixture generators, stopwatch, comparison/photo tools and performance test. Exact branch/commit unverified.                                    |
| 3a cellar      | after measurement                                      | Compact controls, four views, grid/list, URL state, deferred rendering, search and reliable interaction. Exact refs unverified.                |
| 3b wine        | after measurement, reconcile with 3a/other branch work | Anchor rail, drink window, taste, stored profile and metric-adjusted fallback. Exact refs unverified.                                          |
| 3c racks       | isolated gallery prototype only                        | Real model, prototype screenshots and integration plan; no production 3D/shared/rack edits; three WIP commits reported. Exact refs unverified. |
| 3e collection  | depends on 3a                                          | Wishlist/history and shared search rows. Exact refs unverified.                                                                                |
| Extra dataset  | separate branch after #215                             | Reported `claude/review-dataset-phase3`, 3 extra households; no remote match. Exact SHA unverified.                                            |
| 3g follow-ups  | separate work after above or exclusively scheduled     | Proposed performance, fonts, tests, component split, prototype fixes, integration matrix; implementation UNVERIFIED.                           |

Original Claude session should first capture read-only `git status --short`, `git branch --show-current`, `git rev-parse HEAD`, `git worktree list --porcelain`, `git log --oneline` and full diff for each actual worktree; record base refs and hashes, including untracked tests/screenshots. Do not discard work, rebase/checkout over a dirty tree, `git reset --hard`, `git clean`, squash or force-push. Preserve original refs and local files. Back up or bundle locally after confirming no credentials, user data or hosted observations are included; check uncommitted content separately because a git bundle alone does not include it. Verify recoverability before any changes. Transfer feature branches only under explicit owner authorisation after INF gate; target final PRs after actual ancestry check. No code push in documentation intake. Coordinator checks patch provenance and collisions. If lost, make a documented recovery plan with owner rather than falsely mark built.

### Migration/feature dependency and ownership

RED itself introduces no migration or feature-flag change. Verified actual filenames from relevant PR changed-file lists and central queue; do not infer applied histories. Queue is candidate only, verify SQL dependency order, branch ancestry and hosted history privately with primary migration owner. Existing migration immutable. #130 0065 on main per central queue; application UNVERIFIED. Candidate sequence:

| Version | Actual filename / source                                              | RED consequence                                                            |
| ------- | --------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| 0064    | `20261214000064_rate_limit_visibility.sql` (#198)                     | Scanner UI must honor real rate-limit behavior; SCN owns.                  |
| 0065    | `20261215000065_smart_cellar_layout_cas.sql` (#130, merged per queue) | SC3 owns CAS and placement parity; do not apply ahead of coordinated plan. |
| 0066    | `20261216000066_shared_racks.sql` (#131/#143)                         | SC3 foundation/UI and authorization gate; overlap with cellar screens.     |
| 0067    | `20261217000067_privacy_recovery_ledger.sql` (#208)                   | BAK recovery and privacy dependency, not depth storage.                    |
| 0068    | `20261218000068_smart_cellar_depth_additive.sql` (#132)               | Depth PR title says 0067, file is 0068. SC3 owner.                         |
| 0069    | `20261219000069_sommelier_multi_conversations.sql` (#225)             | SOP only; gated UI/API, purge and retention/privacy before activation.     |

SOP #229 acceptance records default seven days after last use; owner preference until deleted vs recommendation 24 months is unresolved in repository decision record. D1 retention, D2 rating after deletion (default yes without words), D3 privacy statement update, D4 exact merge and migration sequence, D5 whether pinned chats are exempt (default no) all need SOP/owner resolution; do not re-ask a decided item until latest decision evidence checked. A→B→C→D→E in merge-commit order if approved, staging migration first, verify `sommelier-conversations-purge` scheduled and actually run, then approved privacy wording/retention, staged switch activation and acceptance. Gate `sommelier_conversations` off by default; off returns previous screen, existing history remains subject to retention. No activation by RED. On #229, reported Data API own-data history callable even with switch off, no search index at 7 days, query text in same-origin no-store query string, pinned no max/no exemption, rename+pin two requests, loaded answers all rendered, small scroll/hydration caveats, +11.6 KB script even off. SOP to verify risk/retention, not silently adopt as accepted for a public release. #148 older ratings migration must be compared to 0062 (RAT). Legacy SOI branches are not approved merely because they exist.

| Shared resource / conflict                                                                                                       | Primary owner and sequencing                                                                                                                                                                |
| -------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `cellar-screen.tsx`, `wine-card.tsx`, `vintage-screen.tsx`, `app/(app)/cellar/page.tsx`, `app/(app)/cellar/[vintageId]/page.tsx` | RED 3a/3b vs SC3 #143 changed same files. One integration owner resolves actual diffs, preserves both contracts, tests all gates. No overwrite of placement/ownership/recovery logic.       |
| Rack Builder, placement, Shared Racks, 3D engine, privacy and recovery                                                           | SC3/BAK. RED owns prototype/chrome only until dependency and release approval. #208 stacked on #143; resolve #132 order using actual migrations.                                            |
| `features/scan/scan-screen.tsx`, OCR, limits, recognition, source/rating checks                                                  | SCN primary, WIN/RAT coordinate #198, #126, #183, #204. RED owns presentation with agreed contracts; S1/S2/S3 acceptance and activation order handled by RAT/SCN.                           |
| `features/sommelier/sommelier-screen.tsx`, interactive files, `ui/range.tsx`, `ui/disclosure.tsx`                                | SOP primary #225–229; #219/#220 already merged, preserve tests/behavior. SOI owns engine; RED reviews design only, remaining Tonight/Purchase Check coordinated.                            |
| `ui/charts/drink-window.tsx`, `features/sommelier/interactive/drink-timeline.tsx`, chart kit and phase 5                         | One shared chart owner; #228 forced-colors fix overlaps local 3b and future chart work. Reconcile before merge.                                                                             |
| `/ratings`, `/taste-profile`, `/catalog`, `/friends`                                                                             | RED presentation; RAT/WIN/SOI data/consent/activation and legacy PR disposition.                                                                                                            |
| `ClientMessages`/message JSON, app layout, tokens, global CSS, navigation, test fixtures                                         | Assign exclusive owners per wave; P3 graph test, layout #214 staging badge, shared app shell.                                                                                               |
| Architecture register, generated inventory, CI files, package/lock, migrations and feature gates                                 | Orchestrator / designated integration, migration and TST owners; no parallel independent version bumps. Recompute inventory and use actual ancestry, no unsupported confirmed hosted edges. |
| Review environment, credentials, historical deployments, seed and approvals                                                      | INF primary (BAK/CST/APP as needed); RED uses only proven safe review environment. No sensitive evidence in public records.                                                                 |
| Cost/usage dashboards and public store readiness                                                                                 | CST and APP own data/business/product release; RED only token/chart presentation and usability acceptance.                                                                                  |

Proposed next execution waves (no approval implied): resolve RED-003 with INF and preserve local branches in parallel; coordinate source transfer and reconcile current main/other PRs; complete RED-007 and actual image review, then review independent Phase 3 stack; rack production only after SC3/BAK dependencies; scanner and remaining Phase 4 with SCN/SOP; phase 5 and 6; final phase 7 and APP. A blocked task does not preclude safe local work once Ultra Sprint execution is authorised. Separate actual owner release decisions.

### Missing or conversation-only follow-ups (propose, do not create issues here)

The central RED seed has two grouped entries. The following are explicitly expanded so the orchestrator cannot lose local-only work or review proposals. The status is **not observed as a standalone remote issue/implementation in the inspected repository**, not a claim that no other session documented them elsewhere. Reconcile with coding-session handover before assigning:

- RED-001: five local Phase 3 branch bundles and screenshot recovery; RED-006: three extra local review households.
- RED-007/008: exact eight-failure reconciliation, 3D focus restoration and no lost input on gliding cards.
- RED-010: Recent/Recent toegevoegd, 320px chip discoverability and true visual acceptance.
- RED-011/012: 250/1,000-wine follow-up, usable-result latency, P9/report contradictions and route JS budget exception.
- RED-013/014: conditional stored-profile server read review, 320px price/place wrap and app-wide measured fallback fonts.
- RED-016/018: metal distant rack view, free-slot contrast, zoom performance, recognition color honesty and exact wine-to-2D/3D location navigation.
- RED-019/020: explicit latest-500 history search scope and shared filter module split to reduce unused translations.
- RED-039: deferred exhaustive history pagination/richer row fields, only after product/API approval.
- RED-040/041: actual visual assets, safe physical iPhone/PWA proof and optional visibly distinct Staging icon/name.
- RED-042: remaining signature interactions only when genuinely better (no mandatory new gestures or fake progress).
- RED-044: status/route/budget drift and final baseline reconciliation.

Do not create all these as separate issues automatically. Stable IDs and explicit source classes allow central de-duplication. Conversely, #214/#215, #218/#224, #225–229, #222/#223 and other existing PR/issue work must not be reimplemented or closed simply because the handover includes them. No duplicate/obsolete PR was closed during intake.

### Explicitly deferred or rejected

- Schap extra view (RED-038), full searchable history/API enrichment (RED-039), custom hand-configured rack sections, new production rack integration before SC3/BAK approval, changing all move/where/place sheets at once, new 3D engine and /design/cellar-3d redesign. Preserve old cards/hero; no abstract colored dots as main rack representation, no fictitious physical positions or actual capsule claims. No duplicate floating Open bottle action; only reconsider desktop after real review. Do not restore redundant wine-detail radar merely because personal Insights radar may be useful.
- No general additional prototype phase or redesign for its own sake, heavy generic animation or dashboard effects, fake scores/trends/streaming/progress, removing food pairing or Insights access, forcing optional placement, changing batch limits from old prototypes, shifting existing 3D/scanner AI logic, copying paid or unverified component source, Recharts/AI SDK migration or new runtime dependency without a separate reason and approval.
- Admin full redesign/new cost logic deferred to CST; only token alignment/simple reuse. English region names from stored data remain WIN/localization; do not fix via Sommelier-only strings. Keep tab prefetch (P7) until real evidence supports change. No new staging infrastructure/purchased service solely for review; prior proposal to move `staging/sommelier` rejected in favor of a separate review branch and structural isolation.
- No automatic approval for release, cleanup, migration, rotation, seeded users, feature activation, paid evaluations or App Store launch. The orchestrator owns final central records.

### Manual owner actions / evidence held privately

1. INF resolves configuration and confirms explicit staging isolation proof, legacy-preview disposal/credential action separately approved; #214 merge preflight. #215 reviewer allow-list and manual seed/check approval, verify staging sign-in and controlled actions. Reuse existing staging, never production copies. Owner-approved hosting preview with actual protected access; confirm exact commit and staged features. Do not use prior preview links until proven safe. Public handover contains only abstract gates and file/PR references.
2. Recover original local Phase 3 work and screenshot tree with coding agent, no loss; independent visual review and decisions (OD-011), final integrated CI and performance evidence. Approve pushes and individual merges separately once allowed. Safe physical iPhone tests per local checklist after recovery; Android and PWA where relevant. Record actual acceptance, not just screenshots.
3. Confirm conditional design decisions and any route-JS exception; approve or defer local follow-ups, no assumed approval of assistant recommendations. SOP resolves OD-010 retention/privacy/gates; SC3/BAK resolve OD-005/006 ordering and activation; SCN/RAT resolve OD-007/008; CST/APP resolve costs/limits and public launch. No production deployment/migration/activation inferred from a merged PR.
4. Central importer: collect this Markdown file with the other handovers and import under the intended supplemental path, preserving other contributors' files. No direct GitHub write attempt by this review session (owner instruction). Coordinate the automatic preview side effect of documentation-only publication under the existing no-deployment instruction; do not change hosted config or bypass protection to submit this file.

## Submission summary

- Total: **44** atomic/grouped task records; P0 **1**, P1 **18**, P2 **23**, P3 **2**, UNASSESSED **0**. Counts include cross-workstream gates and duplicates deliberately mapped to primary owners, not 44 newly proposed independent PRs.
- New or previously untracked detail: the missing-work section lists 18 task IDs with local-only or conversation-derived detail requiring reconciliation (some have broad parent coverage in main; none asserted to be new standalone features). The especially important discoveries are stale 2c/P3 status, unpushed Phase 3 source and assets, unresolved test accounting/3D focus risk, inconsistent P9 and JS budget, and pre-existing #225–229 Phase 4b implementation plus #224 overlap. The migration filename discrepancy for #132 was verified against its changed files.
- Dependency blockers: INF-001/002, SC3/BAK ordered release and privacy, SCN/RAT/WIN scanner and catalogue acceptance, SOP/SOI history and engine ownership, TST full integration, CST/APP commercial/device readiness. RED tasks themselves do not add migration/activation permission.
- Completeness: submitted for the **available conversation and inspected sources**; no claims of inaccessible local work or complete independent code, test, hosted or device verification. Original implementation session must supply missing branch SHAs, artifacts and current local state. User approvals outside available evidence must be reconciled by coordinator; no invented approvals. This supplement does not replace primary RED/INF/SOP/etc handovers.
- Publication: complete downloadable Markdown prepared for the unique supplemental path above. Per the owner's final instruction, the ChatGPT GitHub integration is used read-only; no write attempt, branch, commit or PR was created. The central Claude Code/Codex importer owns publication. The automatic preview constraint remains relevant to that importer. No code was modified, no merge/deployment/migration/flag change/paid model call made. No application tests run during documentation-only preparation. No VALIDATED status claimed.
