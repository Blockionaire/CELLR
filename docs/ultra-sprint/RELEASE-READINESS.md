# Public release readiness — evidence gates

Status: NOT ASSESSED. This checklist covers candidate gates; reconcile with existing runbooks and actual App Store distribution architecture and current requirements. It is not a claim that the app is App Store ready. Repository evidence alone is insufficient. Every check needs an owner, evidence, acceptance date and explicit scope; production observations stay outside this public repository.

| Gate                    | Candidate acceptance                                                                                                                                    | Evidence / starting point      | State      |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------ | ---------- |
| Intake complete         | Handovers reconciled, baseline pinned, scope approved                                                                                                   | MASTER-BACKLOG.md              | Pending    |
| Safe review environment | Preview cannot access production; staging login and synthetic data usable                                                                               | #214, #215, #184               | Unverified |
| Security and privacy    | RLS, grants, account lifecycle, data deletion, hosted function review, ledger where applicable                                                          | #184, #208, #131               | Unverified |
| Recoverability          | Database and Storage restore evidence, RTO/RPO reviewed, rollback plans                                                                                 | #161, #184, BACKUP-RECOVERY.md | Unverified |
| Database compatibility  | Ordered migrations, dry runs, compatibility, generated types and checks                                                                                 | MIGRATION-QUEUE.md             | Unverified |
| Feature integration     | Approved feature scope, stable UI and feature gates, no obsolete branches merged                                                                        | Workstream handovers           | Unverified |
| CI and test integrity   | Required checks plus appropriate production-equivalent E2E and WebKit; no untriaged critical failures                                                   | #221, #222, #184               | Unverified |
| Real device acceptance  | Physical iPhone/Safari/PWA and Android where applicable; scanner/3D/Sommelier journeys                                                                  | #183, BETA-CHECKLIST.md        | Unverified |
| Unit economics          | Measured cost per feature, approved allowance/pricing, spend limits and abuse protection                                                                | #185                           | Unverified |
| Store distribution      | Determine packaging/native approach; verify current review requirements, privacy disclosures, billing, account deletion, permissions, submission assets | APP handover; owner decision   | Unverified |
| Operations              | Support/feedback, monitoring, incident response, rollout and rollback                                                                                   | BETA-OPERATIONS.md, #184       | Unverified |
| Final approval          | Independent release review and explicit owner GO for each release action                                                                                | OWNER-DECISIONS.md             | Pending    |

## Release record template

Scope / commit / candidate deployment / authorised migration versions / abstract gate results / unresolved exceptions and risk acceptance / rollback reference / owner approval / release decision. Never include secrets, user data or production observations. A NO-GO remains until evidence and owner decision resolve it.
