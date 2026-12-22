# Phase 0 work packages

Use the package ID for scheduling and the qualified source ID for evidence. H01 through H21 follow the [intake register](HANDOVER-INDEX.md#2-handover-register) in its original order. For example, H06/SCN-001a and H19/SCN-001a are distinct records. Bare IDs in the master backlog name parent items. Evidence codes such as E1 remain local to their source.

Every one of the 576 source records has one primary destination below. The 70 packages group work by outcome. They are neither a count of unique atomic tasks nor permission to implement all child rows. Equivalent requests share one implementation and one acceptance record. Distinct requirements within a package retain their own source criteria. Record a disposition for each source before closing the package. Parent rows and the four CST decision records are tracked separately in the [plan](PHASE-0.md).

Priority applies to the relevant release gate. P0 stops exposure of the affected feature. P1 is a prerequisite or a major dependency. P2 and P3 are held unless explicitly pulled into scope. The [first increment](PHASE-0.md) takes precedence.

## Source key

- H01 [infrastructure-security-redesign-ui.md](handovers/infrastructure-security-redesign-ui.md) — 16
- H02 [backup-recovery-sharp-edison.md](handovers/backup-recovery-sharp-edison.md) — 17
- H03 [backup-recovery-sc3d-mega-sprint.md](handovers/backup-recovery-sc3d-mega-sprint.md) — 12
- H04 [smart-cellar-3d.md](handovers/smart-cellar-3d.md) — 24
- H05 [smart-cellar-3d-adoring-cori.md](handovers/smart-cellar-3d-adoring-cori.md) — 14
- H06 [scanner-2.md](handovers/scanner-2.md) — 26
- H07 [wine-intelligence-release-project.md](handovers/wine-intelligence-release-project.md) — 23
- H08 [ratings-community--wi-final-release.md](handovers/ratings-community--wi-final-release.md) — 25
- H09 [sommelier-intelligence-v1plus-ux.md](handovers/sommelier-intelligence-v1plus-ux.md) — 32
- H10 [sommelier-intelligence-v1plus-consolidation.md](handovers/sommelier-intelligence-v1plus-consolidation.md) — 22
- H11 [sommelier-premium.md](handovers/sommelier-premium.md) — 32
- H12 [redesign-2.md](handovers/redesign-2.md) — 38
- H13 [system-health-costs-system-intelligence.md](handovers/system-health-costs-system-intelligence.md) — 16
- H14 [appstore-readiness-chatgpt.md](handovers/appstore-readiness-chatgpt.md) — 32
- H15 [product-strategy-growth-chatgpt-netherlands-partner-launch.md](handovers/product-strategy-growth-chatgpt-netherlands-partner-launch.md) — 45
- H16 [system-health-costs-chatgpt.md](handovers/system-health-costs-chatgpt.md) — 25
- H17 [sommelier-premium-chatgpt-interactive-polish.md](handovers/sommelier-premium-chatgpt-interactive-polish.md) — 31
- H18 [smart-cellar-3d-chatgpt-continuation-20261216.md](handovers/smart-cellar-3d-chatgpt-continuation-20261216.md) — 37
- H19 [scanner-2-chatgpt-release-rate-limits-smart-scan.md](handovers/scanner-2-chatgpt-release-rate-limits-smart-scan.md) — 30
- H20 [ratings-community-chatgpt-release-acceptance.md](handovers/ratings-community-chatgpt-release-acceptance.md) — 35
- H21 [redesign-2-chatgpt-ui-review.md](handovers/redesign-2-chatgpt-ui-review.md) — 44

## Allocation

### APP-001 / android (P3)

Defer Android distribution and platform acceptance to a separate decision.

`H14/APP-001.04`, `H14/APP-001.05`, `H14/APP-001.24`.

### APP-001 / capture (P1)

Validate permission denial, retry, native capture and orientation.

`H14/APP-001.08`.

### APP-001 / client (P1)

Select the iPhone client only after a matched vertical slice on device.

`H14/APP-001.01`, `H14/APP-001.07`, `H15/PRD-NLPG-004`.

### APP-001 / delete (P0)

Verify export and deletion including photos, history and recovery.

`H02/BAK-111`, `H11/SOP-014`, `H14/APP-001.13`.

### APP-001 / listing (P1)

Check metadata, age classification and screenshots against the actual build.

`H14/APP-001.21`, `H14/APP-001.22`.

### APP-001 / offline (P1)

Restart offline and reconnect without exposing stale data or replaying writes twice.

`H14/APP-001.10`.

### APP-001 / onboard (P1)

Prove onboarding and household selection without access to another cellar.

`H12/RED-072`, `H14/APP-001.12`, `H15/PRD-NLPG-023`, `H21/RED-034`.

### APP-001 / phone (P1)

Record the signed build, device class and outcomes for each critical journey.

`H06/SCN-002b`, `H10/SOI-V1C-20`, `H11/SOP-008`, `H12/RED-040`, `H13/CST-SI-010`, `H14/APP-001.23`, `H19/SCN-002a`, `H21/RED-021`.

### APP-001 / review (P1)

Demonstrate repeatable reviewer access to synthetic content.

`H14/APP-001.06`, `H17/SOP-030`.

### APP-001 / rights (P0)

Resolve privacy, consent, content rights and notices before exposure.

`H03/BAK-002-F`, `H04/SC3-002-F`, `H04/SC3-008`, `H07/WIN-121`, `H11/SOP-007`, `H11/SOP-017`, `H14/APP-001.14`, `H14/APP-001.15`, `H14/APP-001.32`, `H15/PRD-NLPG-045`, `H17/SOP-007`, `H17/SOP-017`, `H17/SOP-029`, `H18/SC3-CHAT-005`, `H18/SC3-CHAT-006`, `H20/WIN-121`, `H21/RED-037`.

### APP-001 / sign (P1)

Verify signing, build provenance and internal TestFlight installation.

`H14/APP-001.02`, `H14/APP-001.03`, `H14/APP-001.31`.

### BAK-001 / back (P0)

Restore database and matching photos into isolation and verify counts, integrity and recovery time.

`H02/BAK-101`, `H02/BAK-102`, `H02/BAK-103`, `H02/BAK-104`, `H02/BAK-105`, `H02/BAK-107`, `H02/BAK-110`, `H02/BAK-112`, `H02/BAK-124`, `H03/BAK-002-K`, `H04/SC3-009`, `H14/APP-001.29`, `H18/SC3-CHAT-020`, `H19/SCN-005`.

### BAK-002 / ledger (P0)

Require ordered replay, withdrawal and failed-restore tests before dependent sharing.

`H03/BAK-002-A`, `H03/BAK-002-B`, `H03/BAK-002-C`, `H03/BAK-002-D`, `H03/BAK-002-E`, `H03/BAK-002-G`, `H03/BAK-002-H`, `H03/BAK-002-J`, `H03/BAK-002-L`, `H18/SC3-CHAT-013`, `H18/SC3-CHAT-014`, `H18/SC3-CHAT-015`, `H18/SC3-CHAT-016`, `H18/SC3-CHAT-017`, `H18/SC3-CHAT-018`, `H18/SC3-CHAT-019`, `H18/SC3-CHAT-021`.

### BAK-120 / public (P0)

Review public history and remove sensitive operational detail from the publishable tree.

`H02/BAK-106`, `H02/BAK-120`, `H02/BAK-121`, `H05/SC3-AC-01`, `H05/SC3-AC-02`, `H08/RAT-001.8`, `H13/CST-SI-009`.

### CST-001 / cap (P0)

Prove provider caps, alerts and safe failure using test doubles before paid use.

`H01/INF-RUI-06`, `H06/SCN-002h`, `H07/WIN-115`, `H09/SVX-008`, `H10/SOI-V1C-11`, `H16/CST-001-H`, `H16/CST-001-I`, `H19/SCN-014`, `H20/WIN-115`.

### CST-001 / cost (P1)

Attribute costs per completed action and reconcile estimates.

`H16/CST-001-A`, `H16/CST-001-B`, `H16/CST-001-C`, `H16/CST-001-D`, `H16/CST-001-G`, `H16/CST-001-L`, `H19/SCN-017`.

### CST-001 / pay (P2)

Gate subscriptions on server entitlements, purchase restoration and refund tests.

`H14/APP-001.17`, `H15/PRD-NLPG-009`, `H16/CST-001-N`.

### CST-001 / plans (P2)

Agree allowances and margin before exposing paid limits.

`H06/SCN-005`, `H11/SOP-029`, `H14/APP-001.16`, `H14/APP-001.18`, `H15/PRD-NLPG-005`, `H15/PRD-NLPG-006`, `H15/PRD-NLPG-008`, `H16/CST-001-F`, `H19/SCN-016`.

### CST-002 / ops (P1)

Verify delivery probes, alert receipt, support ownership and rollback.

Added 2026-12-22: the design for `H15/PRD-NLPG-024` is [PostHog EU Cloud: product analytics, privacy and rollout design](POSTHOG-PROPOSAL.md). It is a planning proposal and permits no implementation.

`H02/BAK-108`, `H02/BAK-109`, `H03/BAK-002-I`, `H05/SC3-AC-13`, `H06/SCN-001i`, `H07/WIN-114`, `H09/SVX-005`, `H09/SVX-007`, `H09/SVX-019`, `H10/SOI-V1C-17`, `H11/SOP-020`, `H13/CST-SI-001`, `H13/CST-SI-002`, `H13/CST-SI-003`, `H13/CST-SI-004`, `H13/CST-SI-005`, `H13/CST-SI-006`, `H13/CST-SI-007`, `H13/CST-SI-016`, `H14/APP-001.27`, `H14/APP-001.28`, `H15/PRD-NLPG-024`, `H16/CST-002-D`, `H16/CST-002-E`, `H16/CST-002-F`, `H16/CST-002-G`, `H16/CST-002-I`, `H16/CST-002-J`, `H16/CST-002-K`, `H17/SOP-022`, `H18/SC3-CHAT-030`, `H19/SCN-021`, `H20/WIN-114`, `H20/RAT-104`, `H20/RAT-105`.

### CST-002 / registry (P1)

Regenerate the inventory and review register evidence for each structural change.

`H13/CST-SI-008`, `H13/CST-SI-012`, `H13/CST-SI-013`, `H16/CST-002-A`, `H16/CST-002-B`, `H16/CST-002-C`, `H16/CST-002-H`.

### INF-001 / iso (P0)

Prove preview isolation on the integrated build and retire obsolete access safely.

`H01/INF-RUI-01`, `H01/INF-RUI-02`, `H01/INF-RUI-03`, `H01/INF-RUI-04`, `H01/INF-RUI-05`, `H01/INF-RUI-08`, `H01/INF-RUI-09`, `H01/INF-RUI-15`, `H06/SCN-008`, `H07/WIN-102`, `H14/APP-001.30`, `H18/SC3-CHAT-025`, `H20/WIN-102`, `H21/RED-003`, `H21/RED-004`.

### INF-002 / seed (P1)

Demonstrate a resettable synthetic household with a visible staging label.

`H01/INF-RUI-07`, `H01/INF-RUI-10`, `H01/INF-RUI-11`, `H01/INF-RUI-13`, `H19/SCN-004`, `H21/RED-005`, `H21/RED-041`.

### INF-003 / db (P0)

Review hosted function provenance and record a signed disposition.

`H19/SCN-006`.

### INF-004 / identity (P0)

Test session revocation and account switching without cross-account residue.

`H13/CST-SI-011`, `H19/SCN-013`.

### INF-004 / mail (P1)

Demonstrate isolated OTP, session renewal and rejection of unauthorised signups.

`H07/WIN-101`, `H07/WIN-108`, `H07/WIN-112`, `H07/WIN-123`, `H08/RAT-001.1`, `H09/SVX-022`, `H10/SOI-V1C-07`, `H14/APP-001.11`, `H20/WIN-101`, `H20/WIN-108`, `H20/WIN-112`, `H20/WIN-123`, `H20/RAT-102`, `H20/RAT-110`.

### INF-005 / cleanup (P3)

Confirm preservation and obtain individual authorisation before removing anything.

`H01/INF-RUI-16`, `H02/BAK-123`, `H04/SC3-004`, `H04/SC3-007`, `H05/SC3-AC-14`, `H09/SVX-020`, `H10/SOI-V1C-22`, `H12/RED-074`, `H18/SC3-CHAT-010`.

### PRD-001 / art (P3)

Defer generated artwork pending provenance, quality and cost approval.

`H15/PRD-NLPG-012`, `H15/PRD-NLPG-013`, `H16/CST-001-J`, `H19/SCN-019`.

### PRD-001 / brand (P2)

Verify naming and product claims before store copy.

`H15/PRD-NLPG-001`, `H15/PRD-NLPG-002`, `H15/PRD-NLPG-003`, `H15/PRD-NLPG-040`.

### PRD-001 / growth (P3)

Defer partnerships, campaigns and referrals pending separate commercial approval.

`H15/PRD-NLPG-016`, `H15/PRD-NLPG-017`, `H15/PRD-NLPG-022`, `H15/PRD-NLPG-025`, `H15/PRD-NLPG-026`, `H15/PRD-NLPG-027`, `H15/PRD-NLPG-028`, `H15/PRD-NLPG-029`, `H15/PRD-NLPG-030`, `H15/PRD-NLPG-031`, `H15/PRD-NLPG-032`, `H15/PRD-NLPG-033`, `H15/PRD-NLPG-034`, `H15/PRD-NLPG-035`, `H15/PRD-NLPG-036`, `H15/PRD-NLPG-037`, `H15/PRD-NLPG-038`, `H15/PRD-NLPG-039`, `H18/SC3-CHAT-034`.

### PRD-001 / later (P3)

Reassess optional features against the release goal before scheduling.

`H01/INF-RUI-12`, `H01/INF-RUI-14`, `H04/SC3-002-L`, `H05/SC3-AC-04`, `H05/SC3-AC-05`, `H05/SC3-AC-06`, `H05/SC3-AC-07`, `H05/SC3-AC-08`, `H05/SC3-AC-09`, `H05/SC3-AC-10`, `H05/SC3-AC-11`, `H07/WIN-119`, `H07/WIN-122`, `H08/WIN-001.6`, `H09/SVX-012`, `H09/SVX-031`, `H11/SOP-013`, `H11/SOP-023`, `H11/SOP-026`, `H11/SOP-030`, `H11/SOP-031`, `H11/SOP-032`, `H12/RED-026`, `H12/RED-027`, `H12/RED-058`, `H12/RED-070`, `H12/RED-071`, `H14/APP-001.09`, `H15/PRD-NLPG-018`, `H15/PRD-NLPG-019`, `H17/SOP-027`, `H18/SC3-CHAT-031`, `H18/SC3-CHAT-032`, `H18/SC3-CHAT-033`, `H18/SC3-CHAT-035`, `H18/SC3-CHAT-036`, `H20/WIN-119`, `H20/WIN-122`, `H20/RAT-111`, `H21/RED-006`, `H21/RED-030`, `H21/RED-031`, `H21/RED-032`, `H21/RED-033`, `H21/RED-035`, `H21/RED-038`, `H21/RED-039`, `H21/RED-042`.

### PRD-001 / reward (P3)

Hold trial and reward experiments until pricing, fraud and rights review.

`H14/APP-001.19`, `H14/APP-001.20`, `H15/PRD-NLPG-007`, `H15/PRD-NLPG-010`, `H16/CST-001-M`.

### RAT-001 / beta (P1)

Separate scoped beta, evaluation and expansion with a rollback at each step.

`H07/WIN-105`, `H07/WIN-106`, `H08/RAT-001.6`, `H08/RAT-001.7`, `H20/WIN-105`, `H20/WIN-106`, `H20/RAT-103`.

### RAT-001 / labels (P1)

Compare physical labels on staging and record both matches and errors.

`H07/WIN-103`, `H07/WIN-109`, `H07/WIN-111`, `H08/RAT-001.2`, `H08/RAT-001.5`, `H08/RAT-002.6`, `H19/SCN-020`, `H20/WIN-103`, `H20/WIN-109`, `H20/WIN-111`, `H20/RAT-101`, `H20/RAT-109`.

### RAT-002 / comm (P2)

Keep community closed pending moderation, consent and abuse controls.

`H07/WIN-104`, `H07/WIN-107`, `H07/WIN-118`, `H08/RAT-002.1`, `H08/RAT-002.2`, `H08/RAT-002.3`, `H08/RAT-002.4`, `H08/RAT-002.5`, `H08/RAT-002.7`, `H15/PRD-NLPG-041`, `H15/PRD-NLPG-042`, `H20/WIN-104`, `H20/WIN-107`, `H20/WIN-118`, `H20/RAT-107`.

### RED-001 / design (P1)

Restore the preserved bundle in isolation and review the integrated diff.

`H12/RED-010`, `H12/RED-011`, `H12/RED-012`, `H12/RED-015`, `H12/RED-024`, `H18/SC3-CHAT-027`, `H21/RED-001`, `H21/RED-002`, `H21/RED-040`, `H21/RED-044`.

### RED-001 / perf (P1)

Repeat the same phone, dataset and frame budget before accepting performance.

`H12/RED-017`, `H12/RED-018`, `H12/RED-020`, `H12/RED-055`, `H14/APP-001.26`, `H17/SOP-018`, `H21/RED-011`, `H21/RED-012`, `H21/RED-014`.

### RED-001 / rackui (P2)

Verify rack interactions without overriding SC3 ownership.

`H12/RED-021`, `H12/RED-022`, `H21/RED-016`, `H21/RED-017`, `H21/RED-018`.

### RED-001 / ui (P2)

Validate filters, navigation, wine details and interrupted loading on phone.

`H12/RED-016`, `H21/RED-008`, `H21/RED-009`, `H21/RED-010`, `H21/RED-013`, `H21/RED-015`, `H21/RED-019`, `H21/RED-020`.

### RED-002 / a11y (P1)

Test focus order, large text, contrast, forced colours and motion.

`H09/SVX-026`, `H09/SVX-030`, `H11/SOP-016`, `H11/SOP-019`, `H12/RED-044`, `H12/RED-073`, `H14/APP-001.25`, `H17/SOP-013`, `H21/RED-036`.

### RED-002 / bundle (P1)

Check cumulative localisation and route budgets after each integration.

`H04/SC3-002-B`, `H06/SCN-001g`, `H11/SOP-010`, `H12/RED-042`, `H18/SC3-CHAT-004`, `H21/RED-022`.

### RED-002 / scanui (P1)

Check multi-bottle review and camera navigation with SCN.

`H12/RED-051`, `H12/RED-052`, `H19/SCN-015`, `H21/RED-023`, `H21/RED-024`, `H21/RED-025`.

### RED-002 / ux (P2)

Review outstanding screens in both themes and record visual acceptance.

`H08/WIN-001.1`, `H08/WIN-001.4`, `H09/SVX-024`, `H09/SVX-025`, `H09/SVX-027`, `H11/SOP-018`, `H11/SOP-025`, `H12/RED-014`, `H12/RED-019`, `H12/RED-028`, `H12/RED-041`, `H12/RED-043`, `H12/RED-050`, `H12/RED-054`, `H17/SOP-012`, `H17/SOP-014`, `H17/SOP-026`, `H17/SOP-028`, `H17/SOP-031`, `H20/RAT-108`, `H21/RED-029`.

### SC3-001 / cas (P1)

Prove old and new layout clients handle stale concurrent updates.

`H04/SC3-001-A`, `H04/SC3-001-B`, `H04/SC3-001-C`, `H18/SC3-CHAT-001`, `H20/RAT-106`.

### SC3-002 / pilot (P2)

Hold sharing until recovery, rights and closed-cohort acceptance pass.

`H04/SC3-002-I`, `H04/SC3-002-K`, `H15/PRD-NLPG-014`, `H15/PRD-NLPG-015`, `H18/SC3-CHAT-012`, `H18/SC3-CHAT-028`.

### SC3-002 / racks (P1)

Verify cross-household permissions on the integrated foundation and UI.

`H04/SC3-002-A`, `H04/SC3-002-C`, `H04/SC3-002-E`, `H04/SC3-002-G`, `H04/SC3-002-H`, `H04/SC3-002-J`, `H12/RED-023`, `H18/SC3-CHAT-002`, `H18/SC3-CHAT-003`, `H18/SC3-CHAT-007`, `H18/SC3-CHAT-008`, `H18/SC3-CHAT-009`, `H18/SC3-CHAT-011`, `H18/SC3-CHAT-029`.

### SC3-003 / depth (P2)

Keep depth disabled until all readers pass mixed-layout tests.

`H04/SC3-003-A`, `H04/SC3-003-B`, `H04/SC3-003-C`, `H18/SC3-CHAT-022`, `H18/SC3-CHAT-023`, `H18/SC3-CHAT-024`.

### SC3-004 / three (P1)

Verify tap, placement and recovery on device with deterministic fixtures.

`H04/SC3-005`, `H04/SC3-006`, `H05/SC3-AC-03`, `H05/SC3-AC-12`, `H10/SOI-V1C-18`, `H18/SC3-CHAT-026`, `H21/RED-026`.

### SCN-001 / limit (P1)

Reconcile the rate-limit branch and test capacity, feedback and fail-closed paths.

`H06/SCN-001a`, `H06/SCN-001b`, `H06/SCN-001c`, `H06/SCN-001d`, `H06/SCN-001e`, `H06/SCN-001h`, `H19/SCN-001`, `H19/SCN-001a`, `H19/SCN-001c`.

### SCN-001 / purge (P1)

Verify scheduled retention and bounded deletion on synthetic events.

`H06/SCN-004`, `H06/SCN-002d`, `H19/SCN-001b`.

### SCN-002 / enrich (P1)

Prove background work resumes without losing or duplicating a scan.

`H06/SCN-002a`, `H19/SCN-002`, `H19/SCN-012`.

### SCN-002 / photo (P0)

Demonstrate consent, withdrawal and preservation of provenance through merges.

`H15/PRD-NLPG-011`, `H19/SCN-008`, `H19/SCN-009`, `H19/SCN-010`.

### SCN-002 / scan (P2)

Reproduce batch, summary and interrupted-session edge cases.

`H06/SCN-002c`, `H06/SCN-002e`, `H06/SCN-002f`, `H06/SCN-002g`, `H06/SCN-002i`, `H06/SCN-006`, `H19/SCN-002b`, `H19/SCN-002c`, `H19/SCN-022`.

### SCN-003 / ocr (P1)

Require unambiguous vintage results across the reference photo sizes.

`H06/SCN-003a`, `H19/SCN-003`.

### SOI-001 / archive (P3)

Preserve decision evidence and rejected alternatives without scheduling implementation.

`H09/SVX-032`, `H10/SOI-V1C-09`, `H10/SOI-V1C-10`, `H11/SOP-033`.

### SOI-001 / legacy (P1)

Compare legacy changes against current decisions and retain only justified deltas.

`H09/SVX-010`, `H09/SVX-021`, `H10/SOI-V1C-01`, `H10/SOI-V1C-08`, `H10/SOI-V1C-16`, `H11/SOP-011`, `H17/SOP-024`.

### SOI-002 / dedup (P1)

Bound provider calls under concurrent identical requests and retries.

`H09/SVX-028`, `H10/SOI-V1C-14`, `H11/SOP-022`, `H16/CST-001-E`, `H17/SOP-009`.

### SOI-002 / eval (P2)

Pin review-sheet sentence boundaries with a regression fixture.

`H09/SVX-017`, `H10/SOI-V1C-13`.

### SOI-002 / soqa (P1)

Require owner, expert and held-out evaluation before expanded advice.

`H09/SVX-001`, `H09/SVX-002`, `H09/SVX-003`, `H09/SVX-004`, `H09/SVX-006`, `H09/SVX-009`, `H09/SVX-011`, `H09/SVX-013`, `H09/SVX-023`, `H10/SOI-V1C-02`, `H10/SOI-V1C-03`, `H10/SOI-V1C-04`, `H10/SOI-V1C-05`, `H10/SOI-V1C-06`, `H10/SOI-V1C-15`, `H15/PRD-NLPG-021`, `H17/SOP-023`, `H17/SOP-025`.

### SOP-001 / expiry (P1)

Require retention decision, expired-row deletion proof and a working scheduled job.

`H11/SOP-005`, `H11/SOP-006`, `H11/SOP-012`, `H17/SOP-005`.

### SOP-001 / gate (P0)

Prove disabled and in-flight deletion behaviour at the service boundary.

`H11/SOP-021`, `H17/SOP-003`, `H17/SOP-004`.

### SOP-001 / history (P2)

Prove history integrity, limits and compatibility before enabling the feature.

`H11/SOP-003`, `H11/SOP-004`, `H11/SOP-015`, `H11/SOP-024`, `H17/SOP-002`, `H17/SOP-006`, `H17/SOP-008`, `H17/SOP-010`, `H17/SOP-016`.

### SOP-001 / premium (P2)

Hold the five-layer history stack until the combined review passes.

`H11/SOP-002`, `H11/SOP-009`, `H11/SOP-027`, `H12/RED-053`, `H12/RED-057`, `H15/PRD-NLPG-020`, `H17/SOP-001`, `H17/SOP-011`, `H17/SOP-015`, `H21/RED-027`, `H21/RED-028`.

### TST-001 / suite (P1)

Require reproducible CI baseline, WebKit and full integrated coverage.

`H04/SC3-002-D`, `H07/WIN-113`, `H08/RAT-001.4`, `H09/SVX-018`, `H10/SOI-V1C-21`, `H12/RED-013`, `H13/CST-SI-014`, `H13/CST-SI-015`, `H19/SCN-007`, `H20/WIN-113`, `H21/RED-007`.

### TST-002 / profile (P1)

Compare synthetic and approved profiles and record the exact input class.

`H06/SCN-001f`, `H07/WIN-110`, `H08/RAT-001.3`, `H08/RAT-001.9`, `H09/SVX-015`, `H09/SVX-029`, `H17/SOP-019`, `H17/SOP-021`, `H20/WIN-110`, `H21/RED-043`.

### TST-003 / alert (P1)

Match the intended alert and retain the original functional assertion.

`H06/SCN-003b`, `H19/SCN-003a`.

### TST-003 / flake (P1)

Reproduce shard and scanner failures with repeat runs and no weaker checks.

`H06/SCN-003c`, `H08/WIN-001.5`, `H09/SVX-014`, `H10/SOI-V1C-19`, `H11/SOP-028`, `H12/RED-025`, `H12/RED-056`, `H17/SOP-020`, `H19/SCN-003b`.

### TST-004 / timing (P2)

Verify current timing assertions before recommending closure.

`H09/SVX-016`, `H10/SOI-V1C-12`.

### TST-006 / deps (P1)

Triage the audit against runtime reachability and rerun dependency checks.

`H02/BAK-122`.

### WIN-001 / load (P1)

Measure representative concurrency, cold starts and failure rates before expansion.

`H07/WIN-116`, `H07/WIN-117`, `H08/WIN-001.2`, `H08/WIN-001.7`, `H08/WIN-001.8`, `H15/PRD-NLPG-043`, `H16/CST-001-K`, `H20/WIN-116`, `H20/WIN-117`.

### WIN-001 / smart (P3)

Defer richer recognition until source rights and accuracy baselines exist.

`H06/SCN-007`, `H07/WIN-120`, `H08/WIN-001.3`, `H08/WIN-001.9`, `H15/PRD-NLPG-044`, `H18/SC3-CHAT-037`, `H19/SCN-011`, `H19/SCN-018`, `H20/WIN-120`, `H20/WIN-001.3`.
