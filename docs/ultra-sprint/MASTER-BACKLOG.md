# Master backlog — preliminary inventory

**NOT validated / NOT execution authorisation.** Source: GitHub inspection on 2026-12-16; `main` baseline `f776f7a2a18cbdb6015b14d1d9244731d77a3f6e`. The snapshot had 22 open PRs (10 draft) and 20 open issues. This is a seed of 24 grouped items, not an exhaustive task count. Priorities are proposed, and all runtime/hosted state is unverified. Session handovers may split these groups into atomic tasks; maintain stable IDs and link duplicates. No task is implicitly authorised.

| ID      | Work item                                        | Proposed priority | GitHub                                            | Initial status / next reconciliation                                      |
| ------- | ------------------------------------------------ | ----------------- | ------------------------------------------------- | ------------------------------------------------------------------------- |
| INF-001 | Preview isolation                                | P1                | #214, #184                                        | Open PR; verify staged isolation and owner release sequence.              |
| INF-002 | Synthetic review cellars / staging sign-in       | P1                | #215, #184                                        | Draft PR; reconcile owner actions and verify staging access.              |
| INF-003 | Hosted DB function security review               | P1                | #184                                              | Issue open; exact current evidence owner-held.                            |
| BAK-001 | Storage backup and restore rehearsal             | P1                | #161, #184                                        | Issues open; confirm actual evidence separately.                          |
| BAK-002 | Privacy Recovery Ledger                          | P1                | #208                                              | Draft; real-AWS validation and release approval required.                 |
| SC3-001 | Layout CAS                                       | P1                | #130                                              | Merged to main; actual migration/activation UNVERIFIED.                   |
| SC3-002 | Shared Racks foundation and UI                   | P1                | #131, #143                                        | Draft stack; reconcile privacy and recovery dependencies.                 |
| SC3-003 | Depth storage                                    | P2                | #132                                              | Draft; actual branch filename 0068; description stale.                    |
| SCN-001 | Scanner rate limits                              | P1                | #198, #199                                        | Open PR; migration 0064; purge follow-up.                                 |
| SCN-002 | Scanner enrichment / device acceptance           | P1                | #183                                              | Open issue; split medium and low findings.                                |
| SCN-003 | OCR vintage and scanner tests                    | P2                | #126, #78, #116, #193                             | Open PRs/issues; cross-check current regressions.                         |
| WIN-001 | Wine recognition / catalogue / performance       | P2                | #32, #167, #194                                   | Open issues; confirm scope and launch relevance.                          |
| RAT-001 | Scanner/ratings activation acceptance            | P1                | #204, #203                                        | Open docs PR; reconcile with milestone 1 closeout.                        |
| RAT-002 | Community hardening / activation                 | P2                | #148                                              | Open older PR; compare against 0062 on main before disposition.           |
| SOI-001 | Legacy Sommelier branch reconciliation           | P1                | #89, #94, #95, #97, #100, #104, #106              | Open stack; do not indiscriminately merge rejected engine designs.        |
| SOI-002 | Quality review, cost, duplicate model calls      | P2                | #76, #166, #180                                   | Review V1+ runbooks and remaining human gates.                            |
| SOP-001 | Premium multi-conversation stack                 | P1                | #225–229                                          | Five open stacked PRs; 0069, retention, privacy and acceptance.           |
| RED-001 | Redesign status and local phase 3                | P1                | #212, #213, #214                                  | README stale; phase 3 local work reported but not independently verified. |
| RED-002 | Redesign phases 4–7 and Insights                 | P2                | #218, #224, #228                                  | Reconcile scope, premium UI references and Sommelier overlap.             |
| CST-001 | Unit economics and free/Premium decisions        | P1                | #185, #76                                         | Open owner/product decisions and cost analysis.                           |
| CST-002 | System Health / architecture and delivery probes | P1                | #184                                              | Verify CI/deploy observability and architecture registry.                 |
| TST-001 | CI flakiness, shards, WebKit                     | P1                | #77, #78, #79, #102, #116, #126, #166, #193, #222 | Coordinate with workstream owners; baseline and reproduce.                |
| TST-002 | Activation checklists CI profile                 | P2                | #221, #223                                        | Profile merged; documentation follow-up open.                             |
| APP-001 | Public launch gap assessment                     | P1                | #184, #185, #161, #183                            | No integrated App Store readiness verification in this inventory.         |

## Source of truth and reconciliation

GitHub code/PR evidence is authoritative for repository state, not hosted deployment, database, flags, device acceptance or local-only work. Read actual branch files when a PR title is stale. Use owner-held evidence for hosted checks; never commit production observations. See [handovers](handovers/), [dependency map](DEPENDENCY-MAP.md) and [owner decisions](OWNER-DECISIONS.md).

## Coordinator checklist

- [ ] All handovers collected or missing coverage documented.
- [ ] Every open PR and issue dispositioned: keep, integrate, revise, defer, superseded or investigate (no closing until approved).
- [ ] All local-only work preserved via separately authorised transfer plan.
- [ ] All duplicate tasks mapped to one primary owner.
- [ ] Atomic acceptance criteria, dependency graph and priorities validated.
- [ ] Migration and release sequencing rechecked at pinned baseline.
- [ ] Owner approves sprint scope, budget and release gates separately.
