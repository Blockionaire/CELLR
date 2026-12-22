# Owner decisions and authorisation register

Current decisions take precedence over older intake proposals. Record private evidence outside this public repository.

| ID     | Decision / approval                                                                     | Workstream | State                                                          |
| ------ | --------------------------------------------------------------------------------------- | ---------- | -------------------------------------------------------------- |
| OD-001 | Approve preparation scaffold and handover integration                                   | All        | Approved for #243 only                                         |
| OD-002 | Approve reconciled Ultra Sprint scope, priorities, cost ceiling and agent plan          | All        | Phase 0 only                                                   |
| OD-003 | Confirm preview isolation and staging review/seed procedure; authorise individual steps | INF        | Verify existing authorisation                                  |
| OD-004 | Recovery evidence and real-AWS ledger validation; any temporary project cost            | BAK        | Verify existing authorisation                                  |
| OD-005 | Approve exact migration/release sequence and each operation                             | All        | Pending reconciliation                                         |
| OD-006 | Shared Racks pilot scope, privacy acceptance and depth activation (separate gates)      | SC3        | Verify existing decisions                                      |
| OD-007 | Scanner physical acceptance, beta exposure and scan limits/allowances                   | SCN / RAT  | Verify existing decisions                                      |
| OD-008 | Community reviews rollout, moderation and rights gates                                  | RAT        | Verify existing decisions                                      |
| OD-009 | Sommelier quality/human review and any paid evaluation budget                           | SOI        | Verify existing decisions                                      |
| OD-010 | Sommelier history retention and Premium activation                                      | SOP        | Verify existing decisions; #229 references seven-day default   |
| OD-011 | Redesign phase approvals and remaining design scope                                     | RED        | Verify existing decisions                                      |
| OD-012 | Free/Premium limits, AI generation, pricing and subscription policy                     | CST / APP  | Direction agreed, limits pending                               |
| OD-013 | Public launch scope, device acceptance and explicit release GO                          | APP        | Pending reconciliation                                         |
| OD-014 | Private read access to hosted settings (INF-003)                                        | INF / APP  | Read-only approved 2026-12-19                                  |
| OD-015 | Native client technology                                                                | APP        | Expo, approved 2026-12-19                                      |
| OD-016 | Merges of #247, #245, #246, #214 and #215                                               | All        | Approved with conditions 2026-12-19                            |
| OD-017 | Supabase publishable key in the native client                                           | APP / SEC  | Approved; distribution gated on direct-client hardening        |
| OD-018 | Native sign-up message for addresses not on the allow-list                              | APP        | Approved 2026-12-19                                            |
| OD-019 | Cost control for every tool and account                                                 | All        | Standing rule from 2026-12-19                                  |
| OD-020 | PostHog EU Cloud for product analytics ([proposal](POSTHOG-PROPOSAL.md))                | CST / APP  | In the planning; build decision pending, iPhone not before 1.1 |
| OD-021 | App name, store countries and bundle identifier                                         | APP        | Approved 2026-12-22                                            |

For each resolution record date, scope, permitted actions, conditions, reference, evidence location (safe/abstract), and what is explicitly NOT authorised. No approval transfers from one PR or environment to another automatically.

## Decisions recorded 2026-12-18

- **OD-001.** The owner confirmed preservation of the known material and authorised the final review and conditional merge of #243 alone. No closure, deletion or history rewrite is included. Keep original handovers and private evidence under owner control.
- **OD-002.** Phase 0 approved, including INF and TST reconstruction. Follow the [coordination plan](PHASE-0.md) for product direction, agent allocation and review. Use existing subscriptions only. No additional variable spend. The reconciled implementation scope still needs explicit approval.
- **OD-012.** Prepare freemium, iPhone first, Dutch and English, controlled beta and staged community exposure. Preserve the existing web product. Trial, price, allowance, rewards and paid activation remain undecided.
- **OD-013.** Owner reports Apple programme enrolment and TestFlight installation. Delivery, device acceptance and release are separate pending gates.
- **OD-014.** Reserve a separate decision on private read access for INF-003 and any subsequent remediation. No hosted inspection is inferred from this plan.

Evidence for the above is the owner-held planning conversation. Existing authorisations do not extend to merges other than #243, deployments, credential changes, migrations, activation, paid evaluations or public release.

## Decisions recorded 2026-12-19

- **OD-013.** The owner is enrolled in the Apple Developer Program as an individual. The team identifier is held privately; it enters a configuration only where a build needs it.
- **OD-014.** Read-only inspection of the hosted Auth settings and the row-level security of the hosted projects is approved. Writes, setting changes and data reads are not.
- **OD-015.** The native client is built directly with Expo (React Native). The Capacitor comparison is dropped. The Expo account is on the free plan; each EAS build needs the owner's approval beforehand.
- **OD-016.** Merge approval for #247, #245, #246, and then #214 and #215, each once its review and required checks are green. #214 additionally waits for the owner's Vercel steps in its preview-isolation runbook, because a merge deploys to production. No other merge, production migration, deployment or credential change is included.
- **OD-017.** The Supabase publishable key may ship in the native client. The key reaches external testers or the App Store only after the direct-client hardening work package (SEC) is merged and applied in production, each step under its own approval. Until then, internal builds stay on the owner's devices.
- **OD-018.** Native sign-up may tell an address that is not on the allow-list that it is "not on the list yet". The owner accepts that this reveals allow-list membership.
- **OD-019.** No cost, new subscription or free-tier overrun without the owner's prior approval, for every tool and account. Expected costs are raised early, before they arise.

Evidence for the above is the owner-held planning conversation. These approvals do not extend to other PRs, environments or operations.

## Decisions recorded 2026-12-22

- **OD-021.** The app keeps the name CELLR and is offered in the App Store of EU countries only. Any other country is a separate owner decision. The bundle identifier is neutral: it does not contain the app's name, so the name can change without a new app. Working value: `com.blockionaire.winecellar`; it becomes permanent when the app record is created in App Store Connect, and the owner confirms it once more before that. Not authorised: creating the app record, a build, a domain purchase or a trademark filing.
