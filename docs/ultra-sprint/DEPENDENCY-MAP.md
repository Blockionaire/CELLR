# Dependency map — proposed, pending validation

This is a candidate plan, not an execution order or merge approval. Use the [integration plan](PHASE-0.md) and the [branch review](MIGRATION-QUEUE.md) alongside these dependencies.

| Upstream                                    | Downstream                                | Why / evidence                                         | State                          |
| ------------------------------------------- | ----------------------------------------- | ------------------------------------------------------ | ------------------------------ |
| INF-001 Preview isolation                   | Staging-dependent acceptance and Redesign | #214; safe review environment                          | Pending verification           |
| INF-002 Review cellars                      | Device and UI acceptance                  | #215; synthetic data only                              | Pending                        |
| BAK-001 recovery evidence                   | Public release and risky schema changes   | #161, #184; apply actual runbook gates                 | Pending                        |
| SCN-001 + SC3-001 + migration queue         | SC3-002, BAK-002, SC3-003, SOP-001        | Candidate 0064–0069 order; verify hosted history       | Pending                        |
| SC3-002 Shared Racks                        | BAK-002 Ledger                            | #208 stacked on #143; recovery replay                  | Pending                        |
| SC3-002 + BAK-002 + approved privacy review | Shared Racks activation                   | Verify exact release gate in current runbooks          | Pending                        |
| SOP-001 A → B → C → D → E                   | Sommelier Premium acceptance              | #225 → #226 → #227 → #228 → #229                       | Branch stack observed; recheck |
| SOI-001                                     | SOP-001 integration                       | Shared Sommelier services and old decisions            | Conflict review required       |
| RED-001                                     | RED-002                                   | Phase order and owner approval; #228 overlaps phase 4b | Pending                        |
| SCN-002 + RAT-001                           | Scan-related catalogue activation         | S1/S2/S3; verify current #204 runbook                  | Pending                        |
| All workstreams                             | APP-001                                   | Public launch and independent quality gate             | Pending                        |

## Shared write ownership (orchestrator must assign before parallel work)

| Resource                                             | Coordination rule                                                                                 |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| SQL migrations, generated types, migration docs      | One migration coordinator, no concurrent numbering or application. Existing migrations immutable. |
| Architecture inventory, registry and risk IDs        | One integration owner reconciles every PR's changes; retain mandatory architecture checks.        |
| CI workflows, package/lock files                     | Reserve per wave; avoid independent incompatible edits.                                           |
| Shared UI tokens, app shell, Sommelier routes        | Redesign and Sommelier agents agree ownership before edits.                                       |
| Scanner, catalogue and ratings interfaces            | Agree API contracts and shared tests before parallel changes.                                     |
| Feature flags, deployment settings and release order | Orchestrator prepares; owner separately authorises any actual change.                             |

## First increment ownership

INF owns environment isolation and auth boundaries. TST alone edits test configuration and CI. APP owns the client comparison and device evidence. SCN owns camera contracts, SC3 owns placement, RED owns shared UI tokens, SOP owns chat routes and CST owns cost evidence. The coordinator serialises schema changes and register edits. A change crossing those boundaries needs both owners to agree on the contract before implementation.

Local fixtures can run independently. Hosted review waits for INF-001, INF-002 and INF-004. Signing waits for the selected client, device proof and specific owner approval. External exposure requires the relevant safety checks in [release readiness](RELEASE-READINESS.md).
