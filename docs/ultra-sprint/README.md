# CELLR Ultra Sprint — preparation hub

**Phase 0 reviewed on 2026-12-18 at `f839f46f`. Implementation awaits owner approval.** Start with the [integration plan](PHASE-0.md) and [work packages](WORK-PACKAGES.md). Code and documentation are in English. Communicate with the owner in Dutch.

## Start here

- [Handover index](HANDOVER-INDEX.md): **register of all 21 collected handovers**, coverage per workstream, ID collisions, contradictions, missing sessions and public-repository review.
- [Local and private work](LOCAL-WORK-INVENTORY.md): the Redesign bundle (checksum, verification, restore procedure) and every other local-only or owner-held item.
- [Master backlog](MASTER-BACKLOG.md): inventory and consolidation index.
- [Dependency map](DEPENDENCY-MAP.md): sequencing and exclusive ownership.
- [Migration queue](MIGRATION-QUEUE.md): candidate ordering, not permission to apply SQL.
- [Owner decisions](OWNER-DECISIONS.md): explicit approvals and unresolved product decisions.
- [Release readiness](RELEASE-READINESS.md): evidence-based release gates.
- [Handover template](HANDOVER-TEMPLATE.md) and [session instructions](SESSION-INSTRUCTIONS.md).

## Workstreams

Handover files live in [`handovers/`](handovers/). Seed placeholders (`PENDING`) are unchanged where no pull request replaced them; the content for those workstreams is in the supplemental files listed in the [handover index](HANDOVER-INDEX.md). Coverage is the intake's judgement, not a validation.

| ID  | Workstream and seed handover                                       | Initial scope                                                                                                               | Handovers collected (see the index)                                                                                                                                                    | Coverage             |
| --- | ------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- |
| INF | [Infrastructure & security](handovers/infrastructure-security.md)  | Preview isolation, staging review environment, database function review and public-launch security gates.                   | [redesign-ui supplement](handovers/infrastructure-security-redesign-ui.md)                                                                                                             | Reconstructed        |
| BAK | [Backup & recovery](handovers/backup-recovery.md)                  | Storage backup and restore, hosted restore rehearsal, Privacy Recovery Ledger, real-AWS validation.                         | [sharp-edison](handovers/backup-recovery-sharp-edison.md), [ledger (sc3d mega sprint)](handovers/backup-recovery-sc3d-mega-sprint.md)                                                  | Full                 |
| SC3 | [Smart Cellar 3D](handovers/smart-cellar-3d.md)                    | Layout CAS, Shared Racks, privacy boundaries, depth storage and physical acceptance.                                        | [primary](handovers/smart-cellar-3d.md), [adoring-cori](handovers/smart-cellar-3d-adoring-cori.md), [ChatGPT continuation](handovers/smart-cellar-3d-chatgpt-continuation-20261216.md) | Full                 |
| SCN | [Scanner 2.0](handovers/scanner-2.md)                              | Rate limits, background enrichment, real-device tests, OCR and retention.                                                   | [primary](handovers/scanner-2.md), [ChatGPT](handovers/scanner-2-chatgpt-release-rate-limits-smart-scan.md)                                                                            | Full (ID collisions) |
| WIN | [Wine intelligence](handovers/wine-intelligence.md)                | Catalogue and recognition roadmap, source rights, search performance, scanner integration.                                  | [release project](handovers/wine-intelligence-release-project.md), [final release](handovers/ratings-community--wi-final-release.md)                                                   | Full                 |
| RAT | [Ratings & community](handovers/ratings-community.md)              | Milestone 1 closeout, scanner acceptance and community milestone 2; reconcile old hardening PR.                             | [final release](handovers/ratings-community--wi-final-release.md), [ChatGPT release acceptance](handovers/ratings-community-chatgpt-release-acceptance.md)                             | Full                 |
| SOI | [Sommelier intelligence](handovers/sommelier-intelligence.md)      | Reconcile legacy engine branches with V1+ decisions, quality evidence, human review and activation gates.                   | [V1+ UX](handovers/sommelier-intelligence-v1plus-ux.md), [V1+ consolidation](handovers/sommelier-intelligence-v1plus-consolidation.md)                                                 | Full                 |
| SOP | [CELLR Sommelier Premium](handovers/sommelier-premium.md)          | Multi-conversation, chat history and premium UX; migration 0069, retention decisions and staged acceptance.                 | [primary](handovers/sommelier-premium.md), [ChatGPT interactive polish](handovers/sommelier-premium-chatgpt-interactive-polish.md)                                                     | Full (ID collisions) |
| RED | [Redesign 2.0](handovers/redesign-2.md)                            | Phase 3 local work (now bundled and verified), phases 4–7, design references, Insights and cross-workstream UI ownership.   | [primary](handovers/redesign-2.md), [ChatGPT UI review](handovers/redesign-2-chatgpt-ui-review.md), plus the INF supplement above                                                      | Full (ID collisions) |
| CST | [System Health & unit economics](handovers/system-health-costs.md) | Cost per feature, entitlement and pricing decisions, architecture registry, CI/deploy probes and cost controls.             | [system intelligence](handovers/system-health-costs-system-intelligence.md), [ChatGPT](handovers/system-health-costs-chatgpt.md)                                                       | Full                 |
| TST | [CI & test quality](handovers/ci-test-quality.md)                  | Test flakiness, shard balance, WebKit and production-equivalent CI; coordinate fixes with feature owners.                   | [Phase 0 reconstruction](handovers/ci-test-quality.md)                                                                                                                                 | Reconstructed        |
| APP | [App Store readiness](handovers/appstore-readiness.md)             | Public-launch gates, current distribution approach, actual device acceptance, privacy, onboarding and commercial readiness. | [ChatGPT](handovers/appstore-readiness-chatgpt.md)                                                                                                                                     | Full (single source) |
| PRD | _Proposed 13th workstream_ (no seed placeholder)                   | Product strategy, monetisation and growth: Netherlands-first launch, partners, trial and Premium design inputs.             | [ChatGPT NLPG](handovers/product-strategy-growth-chatgpt-netherlands-partner-launch.md)                                                                                                | Full (single source) |

All collected handovers are SUBMITTED; none is VALIDATED. PRD is a proposal: admission to the Ultra Sprint scope is a coordinator and owner decision, not made by the intake.

## Parallel contribution protocol

1. The owner arranges one initial documentation PR. After its explicitly approved merge, every contributor branches from current `main`. If preparation must run before that merge, branch from the scaffold branch and target it in the handover PR; do not merge without approval. The coordinator must retarget/reconcile these PRs before integrating them into main.
2. Each session owns only its designated handover. Multiple sessions sharing a workstream use distinct supplemental files named `<workstream>-<session-slug>.md`; the coordinator reconciles them. Never overwrite another session's handover. New workstreams can propose a separate file.
3. Keep references to existing issues, PRs and sprint docs rather than copying all their text. Capture missing tasks and contradictions explicitly. Use stable IDs and mark duplicates; do not close issues or PRs during intake.
4. Local-only work: provide branch, commit and reproducibility details (no secrets); do not push feature code under this documentation-only authorisation. If access is missing, provide the full handover as Markdown for the coordinator.
5. The coordinator validates every submission, verifies current GitHub state and separately checks hosted state read-only where authorised. Never commit production observations, private data, production URLs, credentials or sensitive evidence. Record only permitted abstract gate/status information and a reference to owner-held evidence.
6. Update central files only after reconciliation. No approval is implied by a merged document, green CI, or a proposed priority.

## Intake and current scope

#243 consolidated 21 handovers from 11 source PRs and eight additional files. The index and local inventory describe the intake as it was. INF and TST were reconstructed separately in Phase 0. Review of historical public branches and #240 remain separate owner decisions. Keep private evidence outside Git.

## Intake exit gate

All sessions accounted for (or an explicit coverage exception), local-only work inventoried, duplicate/obsolete PRs dispositioned, dependencies and migrations reconciled, owner decisions collected, and baseline commit pinned. Unknowns remain explicit. Owner approves execution scope separately.
