# CELLR Ultra Sprint — preparation hub

**State: collecting handovers; execution NOT authorised.** Initial GitHub inventory: 2026-12-16, main `f776f7a2a18cbdb6015b14d1d9244731d77a3f6e`. The inventory is a starting point, not a complete or live verification. All documents and code comments are in English; communicate with the owner in Dutch, per CLAUDE.md.

## Start here

- [Master backlog](MASTER-BACKLOG.md): inventory and consolidation index.
- [Dependency map](DEPENDENCY-MAP.md): sequencing and exclusive ownership.
- [Migration queue](MIGRATION-QUEUE.md): candidate ordering, not permission to apply SQL.
- [Owner decisions](OWNER-DECISIONS.md): explicit approvals and unresolved product decisions.
- [Release readiness](RELEASE-READINESS.md): evidence-based release gates.
- [Handover template](HANDOVER-TEMPLATE.md) and [session instructions](SESSION-INSTRUCTIONS.md).

## Workstreams

| ID  | Handover                                                           | Initial scope                                                                                                               | State                       |
| --- | ------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------- | --------------------------- |
| INF | [Infrastructure & security](handovers/infrastructure-security.md)  | Preview isolation, staging review environment, database function review and public-launch security gates.                   | Awaiting session validation |
| BAK | [Backup & recovery](handovers/backup-recovery.md)                  | Storage backup and restore, hosted restore rehearsal, Privacy Recovery Ledger, real-AWS validation.                         | Awaiting session validation |
| SC3 | [Smart Cellar 3D](handovers/smart-cellar-3d.md)                    | Layout CAS, Shared Racks, privacy boundaries, depth storage and physical acceptance.                                        | Awaiting session validation |
| SCN | [Scanner 2.0](handovers/scanner-2.md)                              | Rate limits, background enrichment, real-device tests, OCR and retention.                                                   | Awaiting session validation |
| WIN | [Wine intelligence](handovers/wine-intelligence.md)                | Catalogue and recognition roadmap, source rights, search performance, scanner integration.                                  | Awaiting session validation |
| RAT | [Ratings & community](handovers/ratings-community.md)              | Milestone 1 closeout, scanner acceptance and community milestone 2; reconcile old hardening PR.                             | Awaiting session validation |
| SOI | [Sommelier intelligence](handovers/sommelier-intelligence.md)      | Reconcile legacy engine branches with V1+ decisions, quality evidence, human review and activation gates.                   | Awaiting session validation |
| SOP | [CELLR Sommelier Premium](handovers/sommelier-premium.md)          | Multi-conversation, chat history and premium UX; migration 0069, retention decisions and staged acceptance.                 | Awaiting session validation |
| RED | [Redesign 2.0](handovers/redesign-2.md)                            | Phase 3 local work reported but unverified; phase 4–7, design references, Insights and cross-workstream UI ownership.       | Awaiting session validation |
| CST | [System Health & unit economics](handovers/system-health-costs.md) | Cost per feature, entitlement and pricing decisions, architecture registry, CI/deploy probes and cost controls.             | Awaiting session validation |
| TST | [CI & test quality](handovers/ci-test-quality.md)                  | Test flakiness, shard balance, WebKit and production-equivalent CI; coordinate fixes with feature owners.                   | Awaiting session validation |
| APP | [App Store readiness](handovers/appstore-readiness.md)             | Public-launch gates, current distribution approach, actual device acceptance, privacy, onboarding and commercial readiness. | Awaiting session validation |

## Parallel contribution protocol

1. The owner arranges one initial documentation PR. After its explicitly approved merge, every contributor branches from current `main`. If preparation must run before that merge, branch from the scaffold branch and target it in the handover PR; do not merge without approval. The coordinator must retarget/reconcile these PRs before integrating them into main.
2. Each session owns only its designated handover. Multiple sessions sharing a workstream use distinct supplemental files named `<workstream>-<session-slug>.md`; the coordinator reconciles them. Never overwrite another session's handover. New workstreams can propose a separate file.
3. Keep references to existing issues, PRs and sprint docs rather than copying all their text. Capture missing tasks and contradictions explicitly. Use stable IDs and mark duplicates; do not close issues or PRs during intake.
4. Local-only work: provide branch, commit and reproducibility details (no secrets); do not push feature code under this documentation-only authorisation. If access is missing, provide the full handover as Markdown for the coordinator.
5. The coordinator validates every submission, verifies current GitHub state and separately checks hosted state read-only where authorised. Never commit production observations, private data, production URLs, credentials or sensitive evidence. Record only permitted abstract gate/status information and a reference to owner-held evidence.
6. Update central files only after reconciliation. No approval is implied by a merged document, green CI, or a proposed priority.

## Intake exit gate

All sessions accounted for (or an explicit coverage exception), local-only work inventoried, duplicate/obsolete PRs dispositioned, dependencies and migrations reconciled, owner decisions collected, and baseline commit pinned. Unknowns remain explicit. Owner approves execution scope separately.
