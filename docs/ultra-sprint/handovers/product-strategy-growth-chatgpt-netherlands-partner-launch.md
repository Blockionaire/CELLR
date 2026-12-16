# Workstream handover — Product Strategy, Monetisation & Growth

- **Workstream ID / session ID:** PRD / NLPG (Netherlands launch and partner growth)
- **Status: SUBMITTED** — not VALIDATED; validation and admission to Ultra Sprint scope are coordinator-only.
- **Verified on:** 2026-12-16 (UTC date).
- **Main SHA inspected:** `96fdd2775de96e7eb3ce82c7e986ead67e4d3132` ([main snapshot](https://github.com/Blockionaire/CELLR/commit/96fdd2775de96e7eb3ce82c7e986ead67e4d3132)). Initial hub inventory used `f776f7a2a18cbdb6015b14d1d9244731d77a3f6e`; it is not the current baseline. Some governance files were fetched from the default branch before pinning this SHA; selected sprint files and tree were fetched at the pinned SHA. Open PR metadata was fetched separately; see evidence index.
- **Evidence and access limits:** read-only GitHub connector, current visible conversation, available project conversation excerpts/summaries. No complete transcript of other sessions, local-only branches, hosted settings, App Store account, private contracts, partner willingness, production data or live entitlement/activation tests. No local source changes, paid calls, tests, migration, flag activation, PR creation or deployment. This file is the only deliverable; coordinator should place it at `docs/ultra-sprint/handovers/product-strategy-growth-chatgpt-netherlands-partner-launch.md` after review.
- **Authority:** [CLAUDE.md](https://github.com/Blockionaire/CELLR/blob/96fdd2775de96e7eb3ce82c7e986ead67e4d3132/CLAUDE.md), [AGENTS.md](https://github.com/Blockionaire/CELLR/blob/96fdd2775de96e7eb3ce82c7e986ead67e4d3132/AGENTS.md), [hub](https://github.com/Blockionaire/CELLR/blob/96fdd2775de96e7eb3ce82c7e986ead67e4d3132/docs/ultra-sprint/README.md), [template](https://github.com/Blockionaire/CELLR/blob/96fdd2775de96e7eb3ce82c7e986ead67e4d3132/docs/ultra-sprint/HANDOVER-TEMPLATE.md), [session instructions](https://github.com/Blockionaire/CELLR/blob/96fdd2775de96e7eb3ce82c7e986ead67e4d3132/docs/ultra-sprint/SESSION-INSTRUCTIONS.md). All read. The central backlog, dependency map, migration queue, decisions and release readiness were read, along with all nine requested main handover placeholders. No change or new work is authorised by this submission.

## 1. Scope and history

### Provenance and boundaries

This session contains the founder's Netherlands-first launch and partnership question (explicitly naming a partner prospect; owner-held) [redacted: commercial-detail], the assistant's extensive launch strategy and the current handover request. The project context additionally exposes summaries/excerpts from the following separate threads; these are cross-session leads, not complete transcripts, and the original threads must be reconciled by their owners:

| Conversation date / subject                            | Preserved product signal                                                                                                                   | Tasks             |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------ | ----------------- |
| 3 Nov — Back-ups & users                               | App Store readiness; seven-day full access then Free or paid; one additional Premium day per useful bottle-photo contribution              | 005–012, 023, 043 |
| 8 Nov — Brainstorm                                     | Founder explicitly chose personal sommelier + intelligent cellar; one main proposition and Hormozi-inspired offer                          | 001–003           |
| 2/14/15 Nov — bottle illustration, logo and automation | Clean 2D illustrations with brand mark, 1–3 user photos, automated generation and database reuse; logo directions                          | 010–013, 040      |
| 14 Nov / 6 Dec — Smart Cellar 3D                       | Shared Racks, privacy, recovery-ledger and physical acceptance                                                                             | 004, 014–017, 030 |
| 18 Nov — Insights / architecture                       | Modern interactive Insights; feature-level cost and free allowance visibility                                                              | 018–019, 024, 043 |
| 20 Nov — competitor analysis and name                  | Number-one ambition, competitor strengths/weaknesses; candidate-domain and European name collision questions [redacted: commercial-detail] | 003, 040          |
| 23 Nov — reviews                                       | Licensed reviews / X-Wines, cold start and user trust when scores differ from Vivino                                                       | 041–042           |
| 28 Nov — launch and partnerships (this session)        | Positioning, partner models, order imports, hardware bundles, commercial funnel, founding offer, phased launch, content, independence      | 001–045           |
| 30 Nov / 10 Dec — Sommelier and redesign               | History, multiple conversations, CELLR Sommelier naming; premium UI and licensed reference components                                      | 018, 020–021, 023 |
| 1 Dec / 21 Nov — scanner and delivery                  | Scanner batch / artwork reuse, acceptance and limits; no parallel technical implementation                                                 | 006, 011–013, 044 |

No numerical acquisition forecasts, market sizes, speculative conversion rates, user targets, revenue projections or historical illustrative budget amounts are carried into this backlog. Historical proposed offer durations and commission structure are retained strictly as unapproved design inputs, not forecasts or contractual commitments. External partner names are leads from the conversation, not independently reverified current facts. No external browsing was necessary to preserve these ideas; the actions call for dated official-source verification where it becomes necessary. No claim is made about trademark clearance, domain availability, current competitor features, partner scale, commercial relationships or current store policy.

### Intended product outcome

**Proposed single promise:** Your wine. Your cellar. Your sommelier. CELLR helps a wine lover know what they own, what to open, when and why, and what to discover next. The operating model is personal AI sommelier + intelligent cellar, not a feature checklist or review marketplace first. Organise → Understand → Enjoy → Discover. Netherlands-first is the launch preference, not a verified market forecast; international expansion follows evidence of retention, rights and repeatable partner distribution.

The wedge is the connected journey: identify a bottle, add it quickly, recognise it in the digital cellar, get useful advice based on real inventory and preference, open/rate it and refine future advice. A 3D view and consistent 2D artwork make this demonstrable, not necessarily unique. Advice must remain grounded, independent and transparent. No claim of superiority over Vivino or other apps without a current benchmark.

| User decision | Product job                                                                                              | Evidence to collect                                                              |
| ------------- | -------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| Download      | See a useful visual cellar and solve the immediate problem of choosing or organising wine                | Demo comprehension, source attribution and registration, not raw downloads alone |
| Activate      | Correctly add and locate the first bottle and obtain relevant advice; allow a manual path                | Time-to-first-value, successful adds and advice, device drop-off                 |
| Return        | Use the cellar for occasions, drink windows, purchase decisions, reminders and tasting history           | Cohort retention and meaningful cellar actions, qualitative usefulness           |
| Pay           | Save time with batch flows, more useful personal advice/history and rich cellar value, with clear limits | Trial-to-paid, willingness to pay, contribution margin and cancellation reasons  |
| Advocate      | Invite collaborators or voluntarily share a safe snapshot; partner order becomes useful immediately      | Consented invite/share-to-activation, partner-specific retention and cost        |

**Offer framework (adapted from the earlier discussion of Alex Hormozi's $100M Offers):** increase the desired outcome and confidence that the app can deliver it; decrease time to first useful result and user effort. Make value visible before asking for payment; use guided setup, demonstrable advice and a transparent free fallback. Test a genuine low-risk trial, founding benefits and credible proof; no false scarcity, misleading guarantees or pressure to consume alcohol. No reproduction of book text or claim that this framework guarantees business performance.

### Free vs Premium — decision draft, not product entitlement specification

| Capability                                      | Candidate Free                                                                                        | Candidate Premium                                                    | Dependency / caveat                                                       |
| ----------------------------------------------- | ----------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| Core cellar, own data, basic 3D and manual adds | Useful baseline; do not make a collection hostage to payment                                          | Convenience, richer layouts or advanced workflows only if tested     | SC3 / RED; no current feature change implied                              |
| Recognition                                     | Basic single scans with approved ceiling                                                              | Batch sessions, higher bounded allowances, intro batches if approved | SCN-005 / CST-001; built knobs, recorded off; keep test users free        |
| AI sommelier                                    | Meaningful starter experience with spend ceiling                                                      | More usage, advanced experiences and possibly history                | SOI / SOP; feature quality, history retention and cost are separate gates |
| Taste and insights                              | Basic profile, ratings, core insights                                                                 | Advanced drill-down/personalisation if real incremental value        | RED / RAT; do not invent metrics or charge for unbuilt features           |
| Sharing                                         | Safe invite path if authorised                                                                        | Optional advanced collaboration only after privacy and ledger gates  | SC3 / BAK; public Shared Racks deferred                                   |
| Contributions                                   | Voluntary submission; current points preserved                                                        | Proposed extra trial days on qualifying contribution                 | SCN / CST / WIN; distinct from current points, no coercion                |
| Rights and settings                             | Export, deletion, consent, accessibility, subscription cancellation and support must not be paywalled | Same                                                                 | APP / INF; verify applicable requirements                                 |

Seven-day all-feature access is an earlier founder proposal, not approved. Proposed, unapproved partner/founding access terms: owner-held [redacted: commercial-detail]; do not stack or select any trial proposal without OD-012. Any trial still observes safety gates, per-feature caps, data rights, truthful expiry and store rules. Monthly/annual, household/individual, paid trial extension and offer codes require entitlement and billing policy, not just UI.

## 2. Evidence and status convention

Evidence hierarchy: pinned source and actual PR status > current registered decisions/runbooks > seed backlog > historical conversation summaries. PR status is not deployment or activation evidence. Main tree was complete (`truncated: false`). The read-only connector returned the current open PR list (30 entries at inspection, including newly submitted handovers), a search result of 21 issues (20 open, one closed), and the first page of closed PRs. Issue and code searches for partner, referral, affiliate, trial, subscription, points, 2D and share were targeted; code search returned no matches even for known terminology, so a zero hit is weak evidence. The absence of a task below means **not located in the inspected material**, not exhaustive proof of absence across all branches, unindexed docs or local work. No GitHub writes attempted.

| Code | Requested category             | Interpretation                                                                                                                                |
| ---- | ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------- |
| 1    | Already built                  | Implementation exists on main or is documented as merged; deployed/migrated/active/accepted UNVERIFIED unless separately evidenced.           |
| 2    | Built but not activated        | Implementation exists on a pushed branch or as a closed/default-off feature. If not merged, explicitly identified. No hosted-state assertion. |
| 3    | Planned and registered         | A decision, plan, issue or workstream explicitly covers it. Does not mean all implementation exists.                                          |
| 4    | Discussed only, not registered | Distinct commercial/product delta not found in inspected registrations; adjacent work may exist. Provisional negative finding.                |
| 5    | Rejected/deferred              | Explicit recorded deferral where available; assistant-only recommendations clearly labelled and must not be treated as owner decisions.       |

A row's category applies to its named scope (e.g. photo contribution exists, automatic generation does not). For every item: actual deployment, hosted migration, flag, and live acceptance are **UNVERIFIED** in this submission. Existing tests are referenced, not rerun. Where implementation has not been located, code/push/review/merge are unverified or not applicable; do not read category 4 as proof that no code exists anywhere. No new migration number or gate name is allocated. Proposed future implementation must use orchestrator-assigned migration ordering, explicit activation approval and reversible gates where applicable. Commercial/marketing-only actions do not require migrations unless later split into a product build.

Priority: P0 critical safety/release-stop; P1 launch blocker or major dependency (a product decision can be P1 without a build); P2 important nonblocking; P3 optional/post-launch. No P0 newly assigned by this session; existing safety blockers remain authoritative. Priorities are not approved Ultra Sprint scope. Ratings are qualitative judgement, not measured facts: user value / differentiation / revenue potential / implementation or preparation complexity / recurring operating cost / strategic relevance. H = high, M = medium, L = low (for complexity only: S small, M medium, L large, XL very large). Operating cost includes AI, support, storage, moderation, commissions or ongoing campaign workload as applicable. Revenue potential is qualitative, not a prediction. Existing items also carry ratings for consistency.

Activity lanes: P = product development, C = commercial preparation/decision, M = marketing activity. All IDs have unique session prefix `PRD-NLPG-`; do not renumber on reconciliation. A duplicate maps to the original owner task, not a second implementation.

## 3. Current inventory

| Stable task ID | Title | Lane | Category | Priority | Value / Diff / Revenue / Complexity / Op cost / Strategy | Evidence / dependency | Owner approval |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PRD-NLPG-001 | Unified positioning and ICP | Commercial | 4 | P1 | H/H/H/S/L/H | Session; APP-001, OD-013 (adjacent only) | Required before action |
| PRD-NLPG-002 | Hormozi-inspired no-brainer offer | Commercial | 4 | P1 | H/H/H/M/L/H | Session; CST-001, APP-001 | Required before action |
| PRD-NLPG-003 | Competitive positioning and benchmark | Commercial | 4 | P2 | H/H/M/M/L/H | Session; historical 20 Nov project summary | Required before action |
| PRD-NLPG-004 | Core personal cellar and AI sommelier baseline | Product | 1 | P1 | H/H/H/L/M/H | E3,E4,E7; SC3-001, SOI-001, RED-001 | Required before action |
| PRD-NLPG-005 | Free/Premium feature matrix and entitlement policy | Commercial | 3 | P1 | H/M/H/M/L/H | E1,E2; #185; CST-001, SCN-005, OD-012 | Required before action |
| PRD-NLPG-006 | Scanner Premium/intro allowance enforcement | Product | 2 | P1 | H/M/H/M/M/H | E2; #182,#185,#198; SCN-005, CST-001 | Required before action |
| PRD-NLPG-007 | Seven-day all-feature trial and free fallback | Product | 4 | P1 | H/M/H/L/M/H | Session + 3 Nov project summary; #185 adjacent; CST/APP | Required before action |
| PRD-NLPG-008 | Pricing and subscription business model | Commercial | 3 | P1 | H/M/H/M/L/H | E1,E2; #185, OD-012 | Required before action |
| PRD-NLPG-009 | Billing and durable entitlement lifecycle | Product | 3 | P1 | H/L/H/XL/M/H | E1,E2; OD-012, APP-001; RED-072 adjacent | Required before action |
| PRD-NLPG-010 | Premium days for usable bottle photo contributions | Product | 4 | P2 | H/H/H/L/M/H | Session + 3 Nov project summary; E2,E5; SCN-005, CST-001 | Required before action |
| PRD-NLPG-011 | Existing photo contribution and art reuse | Product | 1 | P2 | H/H/M/M/M/H | E5; #182; SCN-005, WIN-001 | Required before action |
| PRD-NLPG-012 | Automatic AI 2D illustration pipeline | Product | 5 | P2 | H/H/M/XL/H/H | E2,E5; #185, SCN-005, OD-012 | Required before action |
| PRD-NLPG-013 | Illustration brand quality and scalable art operations | Product | 4 | P2 | H/H/M/M/M/H | 2 Nov and 15 Nov project summaries; E5; RED, SCN, WIN | Required before action |
| PRD-NLPG-014 | Shared Racks collaboration and invitation foundation | Product | 2 | P2 | H/H/M/L/M/H | E1,E6; #131,#143,#208; SC3-002, BAK-002 | Required before action |
| PRD-NLPG-015 | Public Shared Racks rollout and virality | Commercial | 5 | P3 | H/H/M/M/M/H | #238 SC3-002-K, #208; E6 | Required before action |
| PRD-NLPG-016 | Privacy-safe shareable cellar and social assets | Product | 4 | P2 | H/H/M/L/M/H | Session growth roadmap; SC3, RAT, RED, APP | Required before action |
| PRD-NLPG-017 | Consumer referral and invitation attribution | Product | 4 | P2 | H/M/H/L/M/H | Session; E4, E8 adjacent; SC3/RAT/CST/APP | Required before action |
| PRD-NLPG-018 | Interactive Insights and visual drill-down | Product | 3 | P2 | H/H/M/L/L/H | E3,E9; RED-070, RED-002 | Required before action |
| PRD-NLPG-019 | Taste profile and personalization feedback loop | Product | 1 | P2 | H/H/H/M/M/H | E3,E4; RAT, SOI, RED-070 | Required before action |
| PRD-NLPG-020 | Sommelier premium conversation experience | Product | 2 | P2 | H/H/H/L/M/H | E7; #225–229, SOP-001, RED-002 | Required before action |
| PRD-NLPG-021 | Sommelier usefulness: dinner, purchase, serving and timing | Product | 1 | P2 | H/H/H/M/M/H | E3,E7; SOI-001/002, #176,#191,#220 | Required before action |
| PRD-NLPG-022 | Engagement and retention loops | Product | 4 | P2 | H/M/H/M/M/H | Session; E3,E4,E8 adjacent; RED/SOI/CST | Required before action |
| PRD-NLPG-023 | Onboarding and fast activation | Product | 3 | P1 | H/M/H/M/M/H | E3,E4,E9; RED-072, APP-001 | Required before action |
| PRD-NLPG-024 | Product analytics and commercial funnel | Product | 1 | P1 | H/M/H/M/L/H | E8; CST-002, APP-001 | Required before action |
| PRD-NLPG-025 | Founding partner programme and operating terms | Commercial | 4 | P1 | H/H/H/M/M/H | Session launch sections 2–5; no direct registration located | Required before action |
| PRD-NLPG-026 | Named-partner order-to-cellar pilot [redacted: commercial-detail] | Commercial | 4 | P1 | H/H/H/M/M/H | Session; WIN, SCN, CST, APP | Required before action |
| PRD-NLPG-027 | Wine shop, subscription box and importer prospecting | Commercial | 4 | P2 | H/M/H/M/M/H | Session; WIN, RAT, APP | Required before action |
| PRD-NLPG-028 | Wine club, events, sommeliers and knowledge partners | Commercial | 4 | P2 | H/H/M/M/M/H | Session; RAT, SOI, WIN, APP | Required before action |
| PRD-NLPG-029 | AI and wine platform ecosystem partnerships | Commercial | 4 | P3 | M/M/M/M/M/M | User request; SOI/WIN/CST | Required before action |
| PRD-NLPG-030 | Hardware partnership and digital twin templates | Commercial | 4 | P2 | H/H/H/M/M/H | Session hardware-partner concept [redacted: commercial-detail]; SC3, RED, CST | Required before action |
| PRD-NLPG-031 | Partner catalog and order import infrastructure | Product | 4 | P2 | H/H/H/L/M/H | Session; E3,E5; WIN-001, SCN, SC3 | Required before action |
| PRD-NLPG-032 | Partner codes, offers and attribution | Product | 4 | P2 | H/M/H/L/M/H | Session; E8, CST/APP | Required before action |
| PRD-NLPG-033 | Partner dashboard, commissions and self-service | Product | 4 | P3 | M/M/H/XL/M/M | Session; CST/APP, analytics E8 | Required before action |
| PRD-NLPG-034 | Neutral purchase advice and affiliate revenue | Commercial | 4 | P3 | H/H/H/L/M/H | Session; SOI purchase-check route E3, WIN, CST, APP | Required before action |
| PRD-NLPG-035 | B2B/B2B2C revenue and API licensing | Commercial | 4 | P3 | M/H/H/L/M/H | Session; CST/WIN/APP | Required before action |
| PRD-NLPG-036 | Founding Members and launch offer campaign | Marketing | 4 | P2 | H/M/H/M/M/H | Session; founder trial idea vs earlier partner/founding proposal (terms owner-held) [redacted: commercial-detail]; CST/APP | Required before action |
| PRD-NLPG-037 | Pre-launch waitlist, press kit and founder narrative | Marketing | 4 | P2 | H/M/M/M/L/H | Session; APP/RED | Required before action |
| PRD-NLPG-038 | Coordinated launch and partner marketing experiments | Marketing | 4 | P2 | H/M/H/M/M/H | Session; APP, CST, WIN-001.2/WIN-116 | Required before action |
| PRD-NLPG-039 | Visual product marketing content | Marketing | 4 | P2 | H/H/M/S/M/H | Session; RED/SOI/SC3/SCN | Required before action |
| PRD-NLPG-040 | Brand name, trademark and domains | Commercial | 4 | P1 | H/H/H/M/M/H | 20 Nov project summary and 14 Nov logo summaries; APP, RED | Required before action |
| PRD-NLPG-041 | Reviews cold-start, rating credibility and licensed data | Commercial | 3 | P2 | H/H/M/L/M/H | 23 Nov project summary; E1,E10; WIN/RAT, #148,#204,#203 | Required before action |
| PRD-NLPG-042 | Community review and social trust | Product | 3 | P2 | H/M/M/L/M/H | E1,E10; RAT-002,#148,#192 | Required before action |
| PRD-NLPG-043 | Scale and unit economics release gates | Commercial | 3 | P1 | H/L/H/M/L/H | E1,E2,E8; #185,#76,#184; WIN-001.2/WIN-116, CST, APP | Required before action |
| PRD-NLPG-044 | Future smart scanning and advanced recognition | Product | 3 | P3 | H/H/M/XL/H/M | E2,E10; #32, SCN-005, WIN-001, RED #239 | Required before action |
| PRD-NLPG-045 | Explicit guardrails on commercial expansion | Commercial | 5 | P2 | H/M/M/S/L/H | Session; E1,E6,E7 | Required before action |

## 4. Task details and acceptance

### PRD-NLPG-001 — Unified positioning and ICP

- **Status and evidence:** 4 — Discussed / not located. Founder explicitly chose the combination of personal sommelier and intelligent cellar in the 8 Nov project summary; the launch conversation proposed a Netherlands-first collector segment (target segment hypothesis: owner-held) [redacted: commercial-detail]. Conversation proposal; no distinct registration located; implementation/push/review/merge UNVERIFIED.
- **Already done / references / dependencies:** Session; APP-001, OD-013 (adjacent only). Preserve existing owner boundaries; no parallel changes to shared files.
- **Exact remaining actions:** Write one promise, test it with target users and partners; compare collector vs casual wine lover without claiming market size.
- **Acceptance and validation evidence:** A single approved proposition, audience, use cases, objections and consistent Dutch/English copy; qualitative comprehension evidence.
- **Risk, privacy, cost and rollback:** Do not claim uniqueness or universal AI accuracy; no paid research without approval. If a later technical build is authorised, use the existing release/migration/rollback process; no migration or flag action is authorised here.
- **Assessment:** H/H/H/S/L/H (value / differentiation / revenue / complexity / operating cost / strategic relevance); P1 proposed. Lane: Commercial.
- **Owner decision:** approval required before commercial commitment, implementation, spend or rollout; coordinator to reconcile scope first. Last checked: 2026-12-16; evidence references above and index below.

### PRD-NLPG-002 — Hormozi-inspired no-brainer offer

- **Status and evidence:** 4 — Discussed / not located. The earlier brainstorm invoked $100M Offers; this session proposed reduced risk, quick value, founding benefits and limited introduction. Conversation proposal; no distinct registration located; implementation/push/review/merge UNVERIFIED.
- **Already done / references / dependencies:** Session; CST-001, APP-001. Preserve existing owner boundaries; no parallel changes to shared files.
- **Exact remaining actions:** Translate dream outcome, perceived likelihood, time delay and effort into testable offer components: accurate import, first useful recommendation, transparent trial, proof and support. Test alternatives, not manipulative scarcity.
- **Acceptance and validation evidence:** Approved offer matrix, test protocol and truthful claims; users understand price, expiry, cancellation and free fallback.
- **Risk, privacy, cost and rollback:** Avoid guaranteed taste, health, drinking-window or monetary outcomes; no false scarcity. If a later technical build is authorised, use the existing release/migration/rollback process; no migration or flag action is authorised here.
- **Assessment:** H/H/H/M/L/H (value / differentiation / revenue / complexity / operating cost / strategic relevance); P1 proposed. Lane: Commercial.
- **Owner decision:** approval required before commercial commitment, implementation, spend or rollout; coordinator to reconcile scope first. Last checked: 2026-12-16; evidence references above and index below.

### PRD-NLPG-003 — Competitive positioning and benchmark

- **Status and evidence:** 4 — Discussed / not located. The prior conversation referenced Vivino overlap and a broader competitor study, but the complete study is not visible here. Conversation proposal; no distinct registration located; implementation/push/review/merge UNVERIFIED.
- **Already done / references / dependencies:** Session; historical 20 Nov project summary. Preserve existing owner boundaries; no parallel changes to shared files.
- **Exact remaining actions:** Reconstruct a dated matrix for Vivino and cellar-first alternatives (e.g. CellarTracker, InVintory, Oeni as research candidates); compare scanning, 3D fidelity, recommendations, reviews, data portability, price, privacy and activation. Verify official sources and real journeys when authorised.
- **Acceptance and validation evidence:** Evidence-backed matrix and three demonstrable differentiators; mark unavailable evidence explicitly.
- **Risk, privacy, cost and rollback:** No unsupported superiority, competitor ratings scraping or speculative market share; competitor names are research candidates, not current findings. If a later technical build is authorised, use the existing release/migration/rollback process; no migration or flag action is authorised here.
- **Assessment:** H/H/M/M/L/H (value / differentiation / revenue / complexity / operating cost / strategic relevance); P2 proposed. Lane: Commercial.
- **Owner decision:** approval required before commercial commitment, implementation, spend or rollout; coordinator to reconcile scope first. Last checked: 2026-12-16; evidence references above and index below.

### PRD-NLPG-004 — Core personal cellar and AI sommelier baseline

- **Status and evidence:** 1 — Already built. Main contains cellar, 3D release PRs, sommelier routes, wine insight, opening/rating and purchase check flows. Release and acceptance docs exist, but current hosted status unverified. Main implementation/merged evidence as described; review and hosted acceptance not independently established.
- **Already done / references / dependencies:** E3,E4,E7; SC3-001, SOI-001, RED-001. Preserve existing owner boundaries; no parallel changes to shared files.
- **Exact remaining actions:** Do not rebuild. Establish an approved end-to-end demo: scan, place, ask what to open, open, rate, improve taste profile. Cross-check real-device evidence.
- **Acceptance and validation evidence:** One coherent journey with real data and error/empty states, no fake confidence. Use APP's acceptance gate.
- **Risk, privacy, cost and rollback:** Privacy boundary, model quality and scanning limits; no claim that all subfeatures are active. If a later technical build is authorised, use the existing release/migration/rollback process; no migration or flag action is authorised here.
- **Assessment:** H/H/H/L/M/H (value / differentiation / revenue / complexity / operating cost / strategic relevance); P1 proposed. Lane: Product.
- **Owner decision:** approval required before commercial commitment, implementation, spend or rollout; coordinator to reconcile scope first. Last checked: 2026-12-16; evidence references above and index below.

### PRD-NLPG-005 — Free/Premium feature matrix and entitlement policy

- **Status and evidence:** 3 — Planned / registered. OD-012 is pending reconciliation in OWNER-DECISIONS.md; the session reports earlier discussions (owner-held); scan household plan and intro batch primitives exist, not full product tiering. Prior conversation proposed bounded free vs paid access. Registered decision/plan; implementation only to the extent described, other implementation and review state UNVERIFIED.
- **Already done / references / dependencies:** E1,E2; #185; CST-001, SCN-005, OD-012. Preserve existing owner boundaries; no parallel changes to shared files.
- **Exact remaining actions:** Decide free core cellar, manual add, basic scan/taste/insights and bounded AI vs possible Premium batch, richer insights, chat/history and higher allowances; assess household vs individual membership, legacy users, exports/deletion, accessibility, caps and downgrade behaviour.
- **Acceptance and validation evidence:** Signed feature-by-plan and cost table, approved unit definitions and migration path; free remains genuinely useful and paid cost is bounded.
- **Risk, privacy, cost and rollback:** No activation or restriction of existing testers; never gate rights, privacy or account deletion. CST owns economics and enforcement. If a later technical build is authorised, use the existing release/migration/rollback process; no migration or flag action is authorised here.
- **Assessment:** H/M/H/M/L/H (value / differentiation / revenue / complexity / operating cost / strategic relevance); P1 proposed. Lane: Commercial.
- **Owner decision:** approval required before commercial commitment, implementation, spend or rollout; coordinator to reconcile scope first. Last checked: 2026-12-16; evidence references above and index below.

### PRD-NLPG-006 — Scanner Premium/intro allowance enforcement

- **Status and evidence:** 2 — Built, not activated. Server scan-session entitlements and allowance knobs are built; restrictive policy deferred/off by recorded decision. Actual flags unverified. Pushed or merged implementation as described; restrictive or feature gate not approved for general activation; branch review/merge as described, otherwise UNVERIFIED.
- **Already done / references / dependencies:** E2; #182,#185,#198; SCN-005, CST-001. Preserve existing owner boundaries; no parallel changes to shared files.
- **Exact remaining actions:** Reconcile existing policy with agreed tiers, keep free testers and single-scan behaviour until approval; validate single-scan bypass and per-person/hour and household scopes; no duplicate implementation.
- **Acceptance and validation evidence:** SCN/CST evidence of fail-closed policy, idempotency, allowances, clear error states and rollback, with real device tests.
- **Risk, privacy, cost and rollback:** No unlimited paid calls; keep shared-profile reuse. Gate names in E2 only, no values from hosting. If a later technical build is authorised, use the existing release/migration/rollback process; no migration or flag action is authorised here.
- **Assessment:** H/M/H/M/M/H (value / differentiation / revenue / complexity / operating cost / strategic relevance); P1 proposed. Lane: Product.
- **Owner decision:** approval required before commercial commitment, implementation, spend or rollout; coordinator to reconcile scope first. Last checked: 2026-12-16; evidence references above and index below.

### PRD-NLPG-007 — Seven-day all-feature trial and free fallback

- **Status and evidence:** 4 — Discussed / not located. Founder proposed seven days of all functionality then Free or paid. No trial lifecycle found; a previous launch reply separately proposed partner/founding-cohort trial terms (owner-held) [redacted: commercial-detail]. Conversation proposal; no distinct registration located; implementation/push/review/merge UNVERIFIED.
- **Already done / references / dependencies:** Session + 3 Nov project summary; #185 adjacent; CST/APP. Preserve existing owner boundaries; no parallel changes to shared files.
- **Exact remaining actions:** Design capped trial, explicit start/expiry, no surprise charge, grace and restore, free fallback without deleting cellar/history; reconcile the competing trial-length proposals (partner terms owner-held) [redacted: commercial-detail] and store eligibility.
- **Acceptance and validation evidence:** Owner-approved state diagram, expiry/timezone, replay/reinstall, restore, cancellation, downgrade and cap acceptance tests.
- **Risk, privacy, cost and rollback:** Trials have AI cost; prevent repeated signup abuse without disproportionate tracking. APP verifies current store terms before implementation. If a later technical build is authorised, use the existing release/migration/rollback process; no migration or flag action is authorised here.
- **Assessment:** H/M/H/L/M/H (value / differentiation / revenue / complexity / operating cost / strategic relevance); P1 proposed. Lane: Product.
- **Owner decision:** approval required before commercial commitment, implementation, spend or rollout; coordinator to reconcile scope first. Last checked: 2026-12-16; evidence references above and index below.

### PRD-NLPG-008 — Pricing and subscription business model

- **Status and evidence:** 3 — Planned / registered. OD-012 is pending reconciliation in OWNER-DECISIONS.md; the session reports earlier discussions (owner-held). Previous numerical price, commission, conversion and budget examples were illustrations, not accepted. Registered decision/plan; implementation only to the extent described, other implementation and review state UNVERIFIED.
- **Already done / references / dependencies:** E1,E2; #185, OD-012. Preserve existing owner boundaries; no parallel changes to shared files.
- **Exact remaining actions:** Evaluate monthly and annual, household vs person, introductory price, renewal, refunds, tax/platform fees and cost across free, trial and paid cohorts. Validate willingness to pay with users.
- **Acceptance and validation evidence:** Owner-approved pricing hypothesis, measured cost ledger and margin guardrails, consumer-facing terms; no forecasts presented as evidence.
- **Risk, privacy, cost and rollback:** No actual price selected, no lifetime entitlement commitment; CST owns model, APP owns distribution rules. If a later technical build is authorised, use the existing release/migration/rollback process; no migration or flag action is authorised here.
- **Assessment:** H/M/H/M/L/H (value / differentiation / revenue / complexity / operating cost / strategic relevance); P1 proposed. Lane: Commercial.
- **Owner decision:** approval required before commercial commitment, implementation, spend or rollout; coordinator to reconcile scope first. Last checked: 2026-12-16; evidence references above and index below.

### PRD-NLPG-009 — Billing and durable entitlement lifecycle

- **Status and evidence:** 3 — Planned / registered. Subscription policy is recorded, but E2 explicitly says no subscription sold in code; no billing-specific implementation located. Registered decision/plan; implementation only to the extent described, other implementation and review state UNVERIFIED.
- **Already done / references / dependencies:** E1,E2; OD-012, APP-001; RED-072 adjacent. Preserve existing owner boundaries; no parallel changes to shared files.
- **Exact remaining actions:** After commercial decision, select approved distribution/payment architecture, implement authoritative entitlement, renewals, cancellations, refunds, revocations, restore purchases, household role changes and support reconciliation.
- **Acceptance and validation evidence:** Sandbox lifecycle and webhook/idempotency/replay tests, server-side access enforcement and accurate receipts; APP policy review and independent acceptance.
- **Risk, privacy, cost and rollback:** No payment data beyond necessity; no hosted setup or paid call. Migration/gate design by coordinator; no ID reserved. If a later technical build is authorised, use the existing release/migration/rollback process; no migration or flag action is authorised here.
- **Assessment:** H/L/H/XL/M/H (value / differentiation / revenue / complexity / operating cost / strategic relevance); P1 proposed. Lane: Product.
- **Owner decision:** approval required before commercial commitment, implementation, spend or rollout; coordinator to reconcile scope first. Last checked: 2026-12-16; evidence references above and index below.

### PRD-NLPG-010 — Premium days for usable bottle photo contributions

- **Status and evidence:** 4 — Discussed / not located. Founder proposed one extra Premium day per usable bottle-photo contribution. Existing photo invitation/points are separate; no days-to-entitlement policy found. Conversation proposal; no distinct registration located; implementation/push/review/merge UNVERIFIED.
- **Already done / references / dependencies:** Session + 3 Nov project summary; E2,E5; SCN-005, CST-001. Preserve existing owner boundaries; no parallel changes to shared files.
- **Exact remaining actions:** Define eligible unique wine, usefulness review, cap, duplicate/fraud controls, one reward per eligible contribution, transparent status, denial/appeal and interaction with trial/subscription. Consider reward only after approval, not upload.
- **Acceptance and validation evidence:** Auditable idempotent reward ledger with expiry, caps, rollback/reconciliation, rights/withdrawal handling; no consent coercion or unapproved billing adjustment.
- **Risk, privacy, cost and rollback:** AI and moderation costs, gaming, household/user ownership, store restrictions; owner decides whether to replace, coexist with or convert current points. If a later technical build is authorised, use the existing release/migration/rollback process; no migration or flag action is authorised here.
- **Assessment:** H/H/H/L/M/H (value / differentiation / revenue / complexity / operating cost / strategic relevance); P2 proposed. Lane: Product.
- **Owner decision:** approval required before commercial commitment, implementation, spend or rollout; coordinator to reconcile scope first. Last checked: 2026-12-16; evidence references above and index below.

### PRD-NLPG-011 — Existing photo contribution and art reuse

- **Status and evidence:** 1 — Already built. Optional front plus back/extra, quality hints, reward points, manual moderation, publication and verified reuse are documented; main has routes and admin UI. Main implementation/merged evidence as described; review and hosted acceptance not independently established.
- **Already done / references / dependencies:** E5; #182; SCN-005, WIN-001. Preserve existing owner boundaries; no parallel changes to shared files.
- **Exact remaining actions:** Preserve consent, distinct raw-photo/art lifecycle and canonical matching. Move invitation only via agreed SCN/RED UX task. Verify physical camera and contribution acceptance.
- **Acceptance and validation evidence:** No duplicate or private art leaks; bottle addition succeeds if contribution fails; tests and photo deletion/withdrawal checks.
- **Risk, privacy, cost and rollback:** No generation claim; actual migration, gate, retention and acceptance unknown. Follow existing retention decisions. If a later technical build is authorised, use the existing release/migration/rollback process; no migration or flag action is authorised here.
- **Assessment:** H/H/M/M/M/H (value / differentiation / revenue / complexity / operating cost / strategic relevance); P2 proposed. Lane: Product.
- **Owner decision:** approval required before commercial commitment, implementation, spend or rollout; coordinator to reconcile scope first. Last checked: 2026-12-16; evidence references above and index below.

### PRD-NLPG-012 — Automatic AI 2D illustration pipeline

- **Status and evidence:** 5 — Deferred / rejected (qualified). Paid auto-generation explicitly deferred pending owner decision; E5 confirms no automatic generation or publication. Existing manual pipeline is not the proposed automation. Deferred as described; approval provenance explicitly qualified; do not execute.
- **Already done / references / dependencies:** E2,E5; #185, SCN-005, OD-012. Preserve existing owner boundaries; no parallel changes to shared files.
- **Exact remaining actions:** Approve staged pilot: consented 1–3 photos, canonical wine identity, dedup and quality gate; queue with budget/idempotency, reference-safe generation, brand template, reject inaccurate label/vintage, human review then publish reusable illustration. Start with high-value missing art.
- **Acceptance and validation evidence:** Representative consented sample with human identity/visual assessment, measured cost per approved illustration, reproducibility, retries, rejection and manual fallback; zero cross-household leaks.
- **Risk, privacy, cost and rollback:** Provider rights/retention, trademarks/labels, raw photos, hallucinations and spend. No automatic public publication until independently authorised. If a later technical build is authorised, use the existing release/migration/rollback process; no migration or flag action is authorised here.
- **Assessment:** H/H/M/XL/H/H (value / differentiation / revenue / complexity / operating cost / strategic relevance); P2 proposed. Lane: Product.
- **Owner decision:** approval required before commercial commitment, implementation, spend or rollout; coordinator to reconcile scope first. Last checked: 2026-12-16; evidence references above and index below.

### PRD-NLPG-013 — Illustration brand quality and scalable art operations

- **Status and evidence:** 4 — Discussed / not located. Historical manual image work requested crisp flat 2D, correct labels, clean silhouette, centered gold CELLR mark; existing art lifecycle documented, no automated quality rubric located. Conversation proposal; no distinct registration located; implementation/push/review/merge UNVERIFIED.
- **Already done / references / dependencies:** 2 Nov and 15 Nov project summaries; E5; RED, SCN, WIN. Preserve existing owner boundaries; no parallel changes to shared files.
- **Exact remaining actions:** Document approved art specification, identity fidelity, vintage policy, logo placement, no glare/background, human review checklist and reject/replace process; measure coverage and review workload.
- **Acceptance and validation evidence:** Approved reference samples and rubric, accurate wine/label, accessible fallback and moderation SLA chosen by owner.
- **Risk, privacy, cost and rollback:** Do not invent label text or imply winery endorsement. Keep raw images and private art subject to rights/consent. If a later technical build is authorised, use the existing release/migration/rollback process; no migration or flag action is authorised here.
- **Assessment:** H/H/M/M/M/H (value / differentiation / revenue / complexity / operating cost / strategic relevance); P2 proposed. Lane: Product.
- **Owner decision:** approval required before commercial commitment, implementation, spend or rollout; coordinator to reconcile scope first. Last checked: 2026-12-16; evidence references above and index below.

### PRD-NLPG-014 — Shared Racks collaboration and invitation foundation

- **Status and evidence:** 2 — Built, not activated. Pushed draft foundation/UI behind closed gate; ledger dependency. Public beyond pilot explicitly deferred in #238 supplemental. Pushed or merged implementation as described; restrictive or feature gate not approved for general activation; branch review/merge as described, otherwise UNVERIFIED.
- **Already done / references / dependencies:** E1,E6; #131,#143,#208; SC3-002, BAK-002. Preserve existing owner boundaries; no parallel changes to shared files.
- **Exact remaining actions:** SC3 owns implementation, privacy and pilot. PRD only validate collaboration as a retention/acquisition hypothesis after lawful pilot.
- **Acceptance and validation evidence:** Only permitted current inventory, no pre-membership history inference; owner-approved pilot and subsequent public gate.
- **Risk, privacy, cost and rollback:** Do not publish or market as currently available. No public activation without validated ledger, legal review and separate GO. If a later technical build is authorised, use the existing release/migration/rollback process; no migration or flag action is authorised here.
- **Assessment:** H/H/M/L/M/H (value / differentiation / revenue / complexity / operating cost / strategic relevance); P2 proposed. Lane: Product.
- **Owner decision:** approval required before commercial commitment, implementation, spend or rollout; coordinator to reconcile scope first. Last checked: 2026-12-16; evidence references above and index below.

### PRD-NLPG-015 — Public Shared Racks rollout and virality

- **Status and evidence:** 5 — Deferred / rejected (qualified). Owner explicitly deferred public Shared Racks beyond closed pilot until operational validated ledger. Deferred as described; approval provenance explicitly qualified; do not execute.
- **Already done / references / dependencies:** #238 SC3-002-K, #208; E6. Preserve existing owner boundaries; no parallel changes to shared files.
- **Exact remaining actions:** After SC3/BAK/APP gate, test invitation-to-activation and recurring shared use; no invite pressure, public-by-default or referral reward tied to drinking.
- **Acceptance and validation evidence:** Evidence of privacy-safe conversion and mutual consent, invite revocation, abuse controls and support plan.
- **Risk, privacy, cost and rollback:** Public rollout not a prerequisite for the rest of the launch; no workaround around legal/ledger gate. If a later technical build is authorised, use the existing release/migration/rollback process; no migration or flag action is authorised here.
- **Assessment:** H/H/M/M/M/H (value / differentiation / revenue / complexity / operating cost / strategic relevance); P3 proposed. Lane: Commercial.
- **Owner decision:** approval required before commercial commitment, implementation, spend or rollout; coordinator to reconcile scope first. Last checked: 2026-12-16; evidence references above and index below.

### PRD-NLPG-016 — Privacy-safe shareable cellar and social assets

- **Status and evidence:** 4 — Discussed / not located. Existing household/friend invitation and Shared Racks are not public shareable cellar previews. No separate export/share-card feature located. Conversation proposal; no distinct registration located; implementation/push/review/merge UNVERIFIED.
- **Already done / references / dependencies:** Session growth roadmap; SC3, RAT, RED, APP. Preserve existing owner boundaries; no parallel changes to shared files.
- **Exact remaining actions:** Prototype opt-in static cellar snapshot, taste card and insight card with CELLR branding; choose redacted fields and recipient visibility; later evaluate revocable link, no indexing by default.
- **Acceptance and validation evidence:** Preview and explicit opt-in, no private positions/location, value or identity by default; revoke/expire links, test nonmember isolation; measure share-to-activation.
- **Risk, privacy, cost and rollback:** Do not expose inventory or collection value/security risks, no historical membership leak. Prefer local export first. If a later technical build is authorised, use the existing release/migration/rollback process; no migration or flag action is authorised here.
- **Assessment:** H/H/M/L/M/H (value / differentiation / revenue / complexity / operating cost / strategic relevance); P2 proposed. Lane: Product.
- **Owner decision:** approval required before commercial commitment, implementation, spend or rollout; coordinator to reconcile scope first. Last checked: 2026-12-16; evidence references above and index below.

### PRD-NLPG-017 — Consumer referral and invitation attribution

- **Status and evidence:** 4 — Discussed / not located. Household invites exist; commercial referral codes, rewards and funnel not found. Conversation proposal; no distinct registration located; implementation/push/review/merge UNVERIFIED.
- **Already done / references / dependencies:** Session; E4, E8 adjacent; SC3/RAT/CST/APP. Preserve existing owner boundaries; no parallel changes to shared files.
- **Exact remaining actions:** Test simple referral link/code, claim once, distinguish invite membership from promotion, no contact scraping; opt-in tracking, fraud/duplicate and refund logic if rewards later approved.
- **Acceptance and validation evidence:** Attribution and referral cohort measured accurately; anti-spam, opt-out and no cross-tenant exposure; no reward until economics approved.
- **Risk, privacy, cost and rollback:** Do not conflate growth invite with Shared Racks permissions. Store/marketing compliance required. If a later technical build is authorised, use the existing release/migration/rollback process; no migration or flag action is authorised here.
- **Assessment:** H/M/H/L/M/H (value / differentiation / revenue / complexity / operating cost / strategic relevance); P2 proposed. Lane: Product.
- **Owner decision:** approval required before commercial commitment, implementation, spend or rollout; coordinator to reconcile scope first. Last checked: 2026-12-16; evidence references above and index below.

### PRD-NLPG-018 — Interactive Insights and visual drill-down

- **Status and evidence:** 3 — Planned / registered. Insights screen, hooks and charts exist; phase 5 interactive redesign registered, not started per RED handover. Registered decision/plan; implementation only to the extent described, other implementation and review state UNVERIFIED.
- **Already done / references / dependencies:** E3,E9; RED-070, RED-002. Preserve existing owner boundaries; no parallel changes to shared files.
- **Exact remaining actions:** Route all presentation work to RED; agree actionable filters/drill-down, provenance, useful chart interactions, accessible animation and responsive layouts.
- **Acceptance and validation evidence:** Real aggregates reconcile with cellar, tappable drill-down works, reduced-motion and two themes/languages, empty states and budgets.
- **Risk, privacy, cost and rollback:** No fabricated metrics, animations or scores. New domain calculation separate from presentation-only scope. If a later technical build is authorised, use the existing release/migration/rollback process; no migration or flag action is authorised here.
- **Assessment:** H/H/M/L/L/H (value / differentiation / revenue / complexity / operating cost / strategic relevance); P2 proposed. Lane: Product.
- **Owner decision:** approval required before commercial commitment, implementation, spend or rollout; coordinator to reconcile scope first. Last checked: 2026-12-16; evidence references above and index below.

### PRD-NLPG-019 — Taste profile and personalization feedback loop

- **Status and evidence:** 1 — Already built. Taste screen/preferences and service in main; baseline beta covers ratings-derived vs declared taste. Some data sparse; runtime unverified. Main implementation/merged evidence as described; review and hosted acceptance not independently established.
- **Already done / references / dependencies:** E3,E4; RAT, SOI, RED-070. Preserve existing owner boundaries; no parallel changes to shared files.
- **Exact remaining actions:** Use existing explicit preferences, ratings and cellar context; evaluate sparse-data confidence, explain why, permit correction/opt-out. Propose feedback improvements only via SOI/RAT.
- **Acceptance and validation evidence:** No fake taste match; users can see distinction between explicit/inferred tastes and correct input; useful recommendation tested.
- **Risk, privacy, cost and rollback:** Data minimisation, consent and no partner-level individual taste disclosure. If a later technical build is authorised, use the existing release/migration/rollback process; no migration or flag action is authorised here.
- **Assessment:** H/H/H/M/M/H (value / differentiation / revenue / complexity / operating cost / strategic relevance); P2 proposed. Lane: Product.
- **Owner decision:** approval required before commercial commitment, implementation, spend or rollout; coordinator to reconcile scope first. Last checked: 2026-12-16; evidence references above and index below.

### PRD-NLPG-020 — Sommelier premium conversation experience

- **Status and evidence:** 2 — Built, not activated. Stack pushed, not merged; multi-conversation, history search/rename/pin/delete and CELLR Sommelier naming. No claim all live. Pushed or merged implementation as described; restrictive or feature gate not approved for general activation; branch review/merge as described, otherwise UNVERIFIED.
- **Already done / references / dependencies:** E7; #225–229, SOP-001, RED-002. Preserve existing owner boundaries; no parallel changes to shared files.
- **Exact remaining actions:** SOP owns code and migration 0069; PRD validate packaging/benefit, retention and free access boundaries, no separate chat system.
- **Acceptance and validation evidence:** Approved retention and deletion, isolation, real-device quality, accessible UX and capped cost; gate separately.
- **Risk, privacy, cost and rollback:** Current seven-day history default in owner decision register is not a trial length. Keep distinct from billing. If a later technical build is authorised, use the existing release/migration/rollback process; no migration or flag action is authorised here.
- **Assessment:** H/H/H/L/M/H (value / differentiation / revenue / complexity / operating cost / strategic relevance); P2 proposed. Lane: Product.
- **Owner decision:** approval required before commercial commitment, implementation, spend or rollout; coordinator to reconcile scope first. Last checked: 2026-12-16; evidence references above and index below.

### PRD-NLPG-021 — Sommelier usefulness: dinner, purchase, serving and timing

- **Status and evidence:** 1 — Already built. Core sommelier/purchase check routes and interactive UX code present. V1+ variants have separate activation and human review gates. Main implementation/merged evidence as described; review and hosted acceptance not independently established.
- **Already done / references / dependencies:** E3,E7; SOI-001/002, #176,#191,#220. Preserve existing owner boundaries; no parallel changes to shared files.
- **Exact remaining actions:** Demonstrate advice using existing collection, food pairing, drink window, serving and quantities; route quality/grounding, legacy branches and approval to SOI. Avoid overclaiming variants.
- **Acceptance and validation evidence:** Independent blind/real-device evaluations and safe fallbacks; clear provenance/uncertainty and no sponsored bias.
- **Risk, privacy, cost and rollback:** Do not merge legacy branches or activate paid variants under PRD; model spend/duplicate calls #76. If a later technical build is authorised, use the existing release/migration/rollback process; no migration or flag action is authorised here.
- **Assessment:** H/H/H/M/M/H (value / differentiation / revenue / complexity / operating cost / strategic relevance); P2 proposed. Lane: Product.
- **Owner decision:** approval required before commercial commitment, implementation, spend or rollout; coordinator to reconcile scope first. Last checked: 2026-12-16; evidence references above and index below.

### PRD-NLPG-022 — Engagement and retention loops

- **Status and evidence:** 4 — Discussed / not located. Opening/rating, wishlist, reminders and analytics exist; no consolidated lifecycle experiment plan found. Conversation proposal; no distinct registration located; implementation/push/review/merge UNVERIFIED.
- **Already done / references / dependencies:** Session; E3,E4,E8 adjacent; RED/SOI/CST. Preserve existing owner boundaries; no parallel changes to shared files.
- **Exact remaining actions:** Map weekly/occasion-based use: meal planning, drink-window reminder, wishlist purchase, opening/rating and taste refresh. Test opt-in helpful notifications, return from advice to exact bottle, dormant-user recovery.
- **Acceptance and validation evidence:** Cohort retention and meaningful actions improve versus baseline; quiet hours/preferences, unsubscribe, no excessive alcohol prompts.
- **Risk, privacy, cost and rollback:** Avoid incentivising consumption volume or misleading readiness predictions; limit notification and AI spend. If a later technical build is authorised, use the existing release/migration/rollback process; no migration or flag action is authorised here.
- **Assessment:** H/M/H/M/M/H (value / differentiation / revenue / complexity / operating cost / strategic relevance); P2 proposed. Lane: Product.
- **Owner decision:** approval required before commercial commitment, implementation, spend or rollout; coordinator to reconcile scope first. Last checked: 2026-12-16; evidence references above and index below.

### PRD-NLPG-023 — Onboarding and fast activation

- **Status and evidence:** 3 — Planned / registered. Onboarding route, activation definition and UI redesign exist; launch journey needs product-level acceptance. Registered decision/plan; implementation only to the extent described, other implementation and review state UNVERIFIED.
- **Already done / references / dependencies:** E3,E4,E9; RED-072, APP-001. Preserve existing owner boundaries; no parallel changes to shared files.
- **Exact remaining actions:** Define first value moment: account, first correctly identified/placed bottle, first useful advice; optional guided quick setup/bulk or manual import; measure abandonment and time-to-value.
- **Acceptance and validation evidence:** Physical-device first session, accessible copy, recoverable failure, clear permission explanations; no paywall before promised value.
- **Risk, privacy, cost and rollback:** No changes to authentication or preview isolation via PRD; APP/INF own deliverability and safety. If a later technical build is authorised, use the existing release/migration/rollback process; no migration or flag action is authorised here.
- **Assessment:** H/M/H/M/M/H (value / differentiation / revenue / complexity / operating cost / strategic relevance); P1 proposed. Lane: Product.
- **Owner decision:** approval required before commercial commitment, implementation, spend or rollout; coordinator to reconcile scope first. Last checked: 2026-12-16; evidence references above and index below.

### PRD-NLPG-024 — Product analytics and commercial funnel

- **Status and evidence:** 1 — Already built. First-party analytics, activation, DAU/MAU, retention and feature adoption documented. Partner/trial/paid attribution extension not found. Main implementation/merged evidence as described; review and hosted acceptance not independently established.
- **Already done / references / dependencies:** E8; CST-002, APP-001. Preserve existing owner boundaries; no parallel changes to shared files.
- **Exact remaining actions:** Reuse baseline analytics; define actively managed cellar and events for first advice, partner, trial, conversion, churn, renewal, cost per activated/paid user; propose only missing events.
- **Acceptance and validation evidence:** Versioned metric dictionary, consent-respecting aggregate cohort dashboard, server-truth billing events when available, test dedup; no personal partner data.
- **Risk, privacy, cost and rollback:** Respect DNT/GPC and retention; no unapproved third-party SDK. Current analytics retention review with CST/APP. If a later technical build is authorised, use the existing release/migration/rollback process; no migration or flag action is authorised here.
- **Assessment:** H/M/H/M/L/H (value / differentiation / revenue / complexity / operating cost / strategic relevance); P1 proposed. Lane: Product.
- **Owner decision:** approval required before commercial commitment, implementation, spend or rollout; coordinator to reconcile scope first. Last checked: 2026-12-16; evidence references above and index below.

### PRD-NLPG-025 — Founding partner programme and operating terms

- **Status and evidence:** 4 — Discussed / not located. Five models proposed: ambassadors, retail, hardware, knowledge, experience. A founding pilot would exchange distribution for customer value. Conversation proposal; no distinct registration located; implementation/push/review/merge UNVERIFIED.
- **Already done / references / dependencies:** Session launch sections 2–5; no direct registration located. Preserve existing owner boundaries; no parallel changes to shared files.
- **Exact remaining actions:** Prepare nonbinding partner deck, pilot term sheet, distribution deliverables, attribution, sunset, privacy, approved commission base and termination; target a few anchor partners first.
- **Acceptance and validation evidence:** Reusable offer and qualified prospects; signed pilot only after owner/legal approval, no unsupported volume guarantees.
- **Risk, privacy, cost and rollback:** Proposed, unapproved partner terms (pilot length, Premium days, commission): owner-held [redacted: commercial-detail]. No equity, permanent exclusivity or lifetime commission proposed. If a later technical build is authorised, use the existing release/migration/rollback process; no migration or flag action is authorised here.
- **Assessment:** H/H/H/M/M/H (value / differentiation / revenue / complexity / operating cost / strategic relevance); P1 proposed. Lane: Commercial.
- **Owner decision:** approval required before commercial commitment, implementation, spend or rollout; coordinator to reconcile scope first. Last checked: 2026-12-16; evidence references above and index below.

### PRD-NLPG-026 — Named-partner order-to-cellar pilot [redacted: commercial-detail]

- **Status and evidence:** 4 — Discussed / not located. Founder explicitly named a partner prospect (owner-held) [redacted: commercial-detail]. Proposed order confirmation/parcel QR, six-bottle example, one-step import, partner page and repeat-purchase link. Conversation proposal; no distinct registration located; implementation/push/review/merge UNVERIFIED.
- **Already done / references / dependencies:** Session; WIN, SCN, CST, APP. Preserve existing owner boundaries; no parallel changes to shared files.
- **Exact remaining actions:** Approach with mock demo and low-tech CSV/QR pilot; negotiate permission to use catalog data, partner distribution and success metrics; no API build before demand.
- **Acceptance and validation evidence:** Partner interest/consent recorded, sample order maps exact wines/quantity and users opt in; customer benefit and economics evaluated.
- **Risk, privacy, cost and rollback:** No claim of existing relationship, rights or reach. Do not copy catalog/photos or share customer history without legal basis. If a later technical build is authorised, use the existing release/migration/rollback process; no migration or flag action is authorised here.
- **Assessment:** H/H/H/M/M/H (value / differentiation / revenue / complexity / operating cost / strategic relevance); P1 proposed. Lane: Commercial.
- **Owner decision:** approval required before commercial commitment, implementation, spend or rollout; coordinator to reconcile scope first. Last checked: 2026-12-16; evidence references above and index below.

### PRD-NLPG-027 — Wine shop, subscription box and importer prospecting

- **Status and evidence:** 4 — Discussed / not located. Historical shortlist of named retailer, subscription-box and importer prospects (owner-held) [redacted: commercial-detail]; no verified agreement. Conversation proposal; no distinct registration located; implementation/push/review/merge UNVERIFIED.
- **Already done / references / dependencies:** Session; WIN, RAT, APP. Preserve existing owner boundaries; no parallel changes to shared files.
- **Exact remaining actions:** Qualify current businesses, decision-makers and assortment/metadata rights; design retailer, club and importer value cases; trial simple partner onboarding.
- **Acceptance and validation evidence:** Prioritised prospect sheet and at least one testable mutual-value pilot proposed; record rejection/learning.
- **Risk, privacy, cost and rollback:** Partner names only historical leads; no current footprint, availability, willingness or market-size claims. If a later technical build is authorised, use the existing release/migration/rollback process; no migration or flag action is authorised here.
- **Assessment:** H/M/H/M/M/H (value / differentiation / revenue / complexity / operating cost / strategic relevance); P2 proposed. Lane: Commercial.
- **Owner decision:** approval required before commercial commitment, implementation, spend or rollout; coordinator to reconcile scope first. Last checked: 2026-12-16; evidence references above and index below.

### PRD-NLPG-028 — Wine club, events, sommeliers and knowledge partners

- **Status and evidence:** 4 — Discussed / not located. Historical leads: named club, media, education and expert prospects (owner-held) [redacted: commercial-detail]. Conversation proposal; no distinct registration located; implementation/push/review/merge UNVERIFIED.
- **Already done / references / dependencies:** Session; RAT, SOI, WIN, APP. Preserve existing owner boundaries; no parallel changes to shared files.
- **Exact remaining actions:** Qualify club/event acquisition, tasting educational content and independent expert QA; consider consented licensed knowledge/reviews with provenance.
- **Acceptance and validation evidence:** Document partner-fit, permissions, deliverables and measurement; qualified expert evaluation distinct from sponsored content.
- **Risk, privacy, cost and rollback:** No unlicensed reviews, no undisclosed endorsement, no assumed relationship or rights; verify names before outreach. If a later technical build is authorised, use the existing release/migration/rollback process; no migration or flag action is authorised here.
- **Assessment:** H/H/M/M/M/H (value / differentiation / revenue / complexity / operating cost / strategic relevance); P2 proposed. Lane: Commercial.
- **Owner decision:** approval required before commercial commitment, implementation, spend or rollout; coordinator to reconcile scope first. Last checked: 2026-12-16; evidence references above and index below.

### PRD-NLPG-029 — AI and wine platform ecosystem partnerships

- **Status and evidence:** 4 — Discussed / not located. General opportunity to cooperate with relevant AI or wine platforms; no specific AI partner agreement in visible history. Conversation proposal; no distinct registration located; implementation/push/review/merge UNVERIFIED.
- **Already done / references / dependencies:** User request; SOI/WIN/CST. Preserve existing owner boundaries; no parallel changes to shared files.
- **Exact remaining actions:** Identify complementary provider/data/integration candidates and evaluation criteria: rights, cost, reliability, interoperability and neutrality. Prioritise only concrete mutual benefit.
- **Acceptance and validation evidence:** Shortlist with documented source terms and owner-approved discovery; no provider lock-in or paid call.
- **Risk, privacy, cost and rollback:** No disclosure of user data, credentials or sensitive architecture; avoid dependency duplication. If a later technical build is authorised, use the existing release/migration/rollback process; no migration or flag action is authorised here.
- **Assessment:** M/M/M/M/M/M (value / differentiation / revenue / complexity / operating cost / strategic relevance); P3 proposed. Lane: Commercial.
- **Owner decision:** approval required before commercial commitment, implementation, spend or rollout; coordinator to reconcile scope first. Last checked: 2026-12-16; evidence references above and index below.

### PRD-NLPG-030 — Hardware partnership and digital twin templates

- **Status and evidence:** 4 — Discussed / not located. A named hardware/appliance partner prospect and further appliance-maker candidates (owner-held) [redacted: commercial-detail]. Offer a matching digital model and partner-funded Premium at purchase. Conversation proposal; no distinct registration located; implementation/push/review/merge UNVERIFIED.
- **Already done / references / dependencies:** Session hardware-partner concept [redacted: commercial-detail]; SC3, RED, CST. Preserve existing owner boundaries; no parallel changes to shared files.
- **Exact remaining actions:** Validate demand with manufacturer/retailer, obtain dimensions/SKU and brand rights, mock exact cabinet selection, test bundle economics. Physical template engineering remains SC3.
- **Acceptance and validation evidence:** One qualified pilot, verified measurements/capacity and owner-approved bundle terms before integration.
- **Risk, privacy, cost and rollback:** No affiliation or compatibility claim until verified; avoid false hardware accuracy, paid rights or unauthorised plans. If a later technical build is authorised, use the existing release/migration/rollback process; no migration or flag action is authorised here.
- **Assessment:** H/H/H/M/M/H (value / differentiation / revenue / complexity / operating cost / strategic relevance); P2 proposed. Lane: Commercial.
- **Owner decision:** approval required before commercial commitment, implementation, spend or rollout; coordinator to reconcile scope first. Last checked: 2026-12-16; evidence references above and index below.

### PRD-NLPG-031 — Partner catalog and order import infrastructure

- **Status and evidence:** 4 — Discussed / not located. Proposed one-step order import, batch quantities and catalog metadata; existing scan/batch, catalog and recognition are separate primitives. Conversation proposal; no distinct registration located; implementation/push/review/merge UNVERIFIED.
- **Already done / references / dependencies:** Session; E3,E5; WIN-001, SCN, SC3. Preserve existing owner boundaries; no parallel changes to shared files.
- **Exact remaining actions:** After partner validation, design signed claim/deep link or CSV manifest, exact canonical/vintage matching, quantity confirmation, dedup and fallback manual correction. Standardise later API.
- **Acceptance and validation evidence:** Import same order twice without duplicates, no guessing identity, no exposure of order details to wrong user; provenance/license and delete flows.
- **Risk, privacy, cost and rollback:** No order integration until rights and security; coordinator owns API/migration, no new migration assigned. If a later technical build is authorised, use the existing release/migration/rollback process; no migration or flag action is authorised here.
- **Assessment:** H/H/H/L/M/H (value / differentiation / revenue / complexity / operating cost / strategic relevance); P2 proposed. Lane: Product.
- **Owner decision:** approval required before commercial commitment, implementation, spend or rollout; coordinator to reconcile scope first. Last checked: 2026-12-16; evidence references above and index below.

### PRD-NLPG-032 — Partner codes, offers and attribution

- **Status and evidence:** 4 — Discussed / not located. Growth roadmap proposed unique partner link/code, deep link, install/activation/subscription attribution and Premium offer management. Conversation proposal; no distinct registration located; implementation/push/review/merge UNVERIFIED.
- **Already done / references / dependencies:** Session; E8, CST/APP. Preserve existing owner boundaries; no parallel changes to shared files.
- **Exact remaining actions:** Start manually with consented landing/source codes and aggregated cohorts; then durable attribution and approved entitlement claims. Handle cross-device and unknown source without fingerprinting.
- **Acceptance and validation evidence:** Code claims, expiry, attribution precedence and opt-out tested; no false precision; offer reconciliation with billing.
- **Risk, privacy, cost and rollback:** Store terms, abuse, referral leakage and privacy; no SDK or new paid tool by default. If a later technical build is authorised, use the existing release/migration/rollback process; no migration or flag action is authorised here.
- **Assessment:** H/M/H/L/M/H (value / differentiation / revenue / complexity / operating cost / strategic relevance); P2 proposed. Lane: Product.
- **Owner decision:** approval required before commercial commitment, implementation, spend or rollout; coordinator to reconcile scope first. Last checked: 2026-12-16; evidence references above and index below.

### PRD-NLPG-033 — Partner dashboard, commissions and self-service

- **Status and evidence:** 4 — Discussed / not located. Proposed partner portal, self-registration, campaign results and commissions; current admin product analytics not partner portal. Conversation proposal; no distinct registration located; implementation/push/review/merge UNVERIFIED.
- **Already done / references / dependencies:** Session; CST/APP, analytics E8. Preserve existing owner boundaries; no parallel changes to shared files.
- **Exact remaining actions:** Manual partner reports first; after validation design aggregate dashboard, role isolation, attribution corrections, payout reconciliation, net revenue definition and export controls.
- **Acceptance and validation evidence:** Partners see only own aggregates, no personal user/household data; refunds and payout disputes reconciled; test authorisation and access revocation.
- **Risk, privacy, cost and rollback:** Avoid building marketplace/accounting before pilot; legal/tax/commission obligations; no hosted financial actions. If a later technical build is authorised, use the existing release/migration/rollback process; no migration or flag action is authorised here.
- **Assessment:** M/M/H/XL/M/M (value / differentiation / revenue / complexity / operating cost / strategic relevance); P3 proposed. Lane: Product.
- **Owner decision:** approval required before commercial commitment, implementation, spend or rollout; coordinator to reconcile scope first. Last checked: 2026-12-16; evidence references above and index below.

### PRD-NLPG-034 — Neutral purchase advice and affiliate revenue

- **Status and evidence:** 4 — Discussed / not located. Purchase advice code exists; affiliate monetisation and merchant links proposed, not found as commercial plan. HOLD is mapped to P3 pending trust/rights policy. Conversation proposal; no distinct registration located; implementation/push/review/merge UNVERIFIED.
- **Already done / references / dependencies:** Session; SOI purchase-check route E3, WIN, CST, APP. Preserve existing owner boundaries; no parallel changes to shared files.
- **Exact remaining actions:** Create independent recommendation and disclosure policy; validate user demand and partners; distinguish organic advice from explicitly commercial links, validate actual availability and seller terms.
- **Acceptance and validation evidence:** No commission signal influences organic ranking; sponsored/affiliate labels visible; no sharing of taste/collection; legal review and transparent link metrics.
- **Risk, privacy, cost and rollback:** Alcohol advertising, age, platform, privacy and commission risk; no affiliate activation before owner approves. If a later technical build is authorised, use the existing release/migration/rollback process; no migration or flag action is authorised here.
- **Assessment:** H/H/H/L/M/H (value / differentiation / revenue / complexity / operating cost / strategic relevance); P3 proposed. Lane: Commercial.
- **Owner decision:** approval required before commercial commitment, implementation, spend or rollout; coordinator to reconcile scope first. Last checked: 2026-12-16; evidence references above and index below.

### PRD-NLPG-035 — B2B/B2B2C revenue and API licensing

- **Status and evidence:** 4 — Discussed / not located. Consumer subscription, B2B subscription, affiliate, hardware bundles, API/integration services were proposed as possible revenue streams. Conversation proposal; no distinct registration located; implementation/push/review/merge UNVERIFIED.
- **Already done / references / dependencies:** Session; CST/WIN/APP. Preserve existing owner boundaries; no parallel changes to shared files.
- **Exact remaining actions:** Validate retailer/club/hardware willingness to pay, distribution and support costs. Define narrow pilot and standard contract before pricing or API promises.
- **Acceptance and validation evidence:** Document unit economics and real prospect feedback; no unsupported revenue numbers; API access scoped and revocable if later approved.
- **Risk, privacy, cost and rollback:** No sale of individual wine/taste data or sublicense without rights; avoid enterprise support burden at launch. If a later technical build is authorised, use the existing release/migration/rollback process; no migration or flag action is authorised here.
- **Assessment:** M/H/H/L/M/H (value / differentiation / revenue / complexity / operating cost / strategic relevance); P3 proposed. Lane: Commercial.
- **Owner decision:** approval required before commercial commitment, implementation, spend or rollout; coordinator to reconcile scope first. Last checked: 2026-12-16; evidence references above and index below.

### PRD-NLPG-036 — Founding Members and launch offer campaign

- **Status and evidence:** 4 — Discussed / not located. A founding-members cohort concept (cohort size owner-held) [redacted: commercial-detail] proposed badge, early feature access, feedback, introductory year discount and temporary Premium. Conversation proposal; no distinct registration located; implementation/push/review/merge UNVERIFIED.
- **Already done / references / dependencies:** Session; founder trial idea vs earlier partner/founding proposal (terms owner-held) [redacted: commercial-detail]; CST/APP. Preserve existing owner boundaries; no parallel changes to shared files.
- **Exact remaining actions:** Validate offer and actual capacity; make scarcity truthful; use approved trial/pricing; no lifetime free commitment. Draft eligibility and campaign terms.
- **Acceptance and validation evidence:** Clear cohort eligibility, transparent expiry and cancellation, owner-approved cost cap and accurate fulfilment.
- **Risk, privacy, cost and rollback:** No unverified claims about store offer eligibility; APP verifies current official requirements. If a later technical build is authorised, use the existing release/migration/rollback process; no migration or flag action is authorised here.
- **Assessment:** H/M/H/M/M/H (value / differentiation / revenue / complexity / operating cost / strategic relevance); P2 proposed. Lane: Marketing.
- **Owner decision:** approval required before commercial commitment, implementation, spend or rollout; coordinator to reconcile scope first. Last checked: 2026-12-16; evidence references above and index below.

### PRD-NLPG-037 — Pre-launch waitlist, press kit and founder narrative

- **Status and evidence:** 4 — Discussed / not located. Proposed landing page/waitlist, 60–90s demo, founder story, partner pitch, interviews, Dutch-first launch. Conversation proposal; no distinct registration located; implementation/push/review/merge UNVERIFIED.
- **Already done / references / dependencies:** Session; APP/RED. Preserve existing owner boundaries; no parallel changes to shared files.
- **Exact remaining actions:** Prepare brand-approved landing, opt-in list and unsubscribe, concise deck/demo, press fact sheet, NL/EN copy. Only demonstrate approved features or label concepts.
- **Acceptance and validation evidence:** Assets reviewed for factual product claims, consent and trademark; test waitlist flow and demo clarity.
- **Risk, privacy, cost and rollback:** No premature launch date or claims of live features; no scraping personal contacts. If a later technical build is authorised, use the existing release/migration/rollback process; no migration or flag action is authorised here.
- **Assessment:** H/M/M/M/L/H (value / differentiation / revenue / complexity / operating cost / strategic relevance); P2 proposed. Lane: Marketing.
- **Owner decision:** approval required before commercial commitment, implementation, spend or rollout; coordinator to reconcile scope first. Last checked: 2026-12-16; evidence references above and index below.

### PRD-NLPG-038 — Coordinated launch and partner marketing experiments

- **Status and evidence:** 4 — Discussed / not located. Proposed T−12…T+12 relative roadmap, beta, campaign coordination, event, PR, creators, paid ads and post-launch optimisation. Conversation proposal; no distinct registration located; implementation/push/review/merge UNVERIFIED.
- **Already done / references / dependencies:** Session; APP, CST, WIN-001.2/WIN-116. Preserve existing owner boundaries; no parallel changes to shared files.
- **Exact remaining actions:** Set go/no-go gates, secure partner deliverables, run small consented cohort, stage campaign spend, monitor auth, scanner, AI cost, support and rollback. Scale only measured acquisition/retention.
- **Acceptance and validation evidence:** Owner-approved release gates, representative load/device tests, attribution and incident runbook; stop rules for cost, retention and outages.
- **Risk, privacy, cost and rollback:** Previous budgets/targets/conversion were examples, excluded here. No spend or event commitment; alcohol advertising/legal review. If a later technical build is authorised, use the existing release/migration/rollback process; no migration or flag action is authorised here.
- **Assessment:** H/M/H/M/M/H (value / differentiation / revenue / complexity / operating cost / strategic relevance); P2 proposed. Lane: Marketing.
- **Owner decision:** approval required before commercial commitment, implementation, spend or rollout; coordinator to reconcile scope first. Last checked: 2026-12-16; evidence references above and index below.

### PRD-NLPG-039 — Visual product marketing content

- **Status and evidence:** 4 — Discussed / not located. Five formats: physical-to-digital cellar, dinner pairing, scan to art, when to drink, independent sommelier comparison. Conversation proposal; no distinct registration located; implementation/push/review/merge UNVERIFIED.
- **Already done / references / dependencies:** Session; RED/SOI/SC3/SCN. Preserve existing owner boundaries; no parallel changes to shared files.
- **Exact remaining actions:** Produce actual screen capture and verified demo cellar; label concept/AI output clearly; obtain expert permission; test short-form variants and message comprehension.
- **Acceptance and validation evidence:** Truthful feature demonstration, no fake reviews or guarantee; content has approved usage rights, accessible captions and measured engagement.
- **Risk, privacy, cost and rollback:** Avoid alcohol-consumption pressure and unsubstantiated comparison; no paid influencers without approval. If a later technical build is authorised, use the existing release/migration/rollback process; no migration or flag action is authorised here.
- **Assessment:** H/H/M/S/M/H (value / differentiation / revenue / complexity / operating cost / strategic relevance); P2 proposed. Lane: Marketing.
- **Owner decision:** approval required before commercial commitment, implementation, spend or rollout; coordinator to reconcile scope first. Last checked: 2026-12-16; evidence references above and index below.

### PRD-NLPG-040 — Brand name, trademark and domains

- **Status and evidence:** 4 — Discussed / not located. Founder asked whether a candidate domain (owner-held) [redacted: commercial-detail] and the CELLR name in Europe can be retained; gold/bordeaux and monochrome C/wine-glass concepts discussed. Outcome/rights not available. Conversation proposal; no distinct registration located; implementation/push/review/merge UNVERIFIED.
- **Already done / references / dependencies:** 20 Nov project summary and 14 Nov logo summaries; APP, RED. Preserve existing owner boundaries; no parallel changes to shared files.
- **Exact remaining actions:** Commission clearance of word/device marks, relevant classes, NL/EU registers, domain/handles and conflicting use; confirm ownership and international naming plan before major spend. Preserve brand work only if cleared.
- **Acceptance and validation evidence:** Owner-approved clearance/risk decision and verified domain/handle availability/control with dated authoritative sources; approved brand kit.
- **Risk, privacy, cost and rollback:** No legal conclusion or domain availability claim here; professional counsel where needed, no registrations made. If a later technical build is authorised, use the existing release/migration/rollback process; no migration or flag action is authorised here.
- **Assessment:** H/H/H/M/M/H (value / differentiation / revenue / complexity / operating cost / strategic relevance); P1 proposed. Lane: Commercial.
- **Owner decision:** approval required before commercial commitment, implementation, spend or rollout; coordinator to reconcile scope first. Last checked: 2026-12-16; evidence references above and index below.

### PRD-NLPG-041 — Reviews cold-start, rating credibility and licensed data

- **Status and evidence:** 3 — Planned / registered. Founder raised X-Wines import/review permissions and consistency vs Vivino; ratings/catalog milestone exists, source activation gated. Registered decision/plan; implementation only to the extent described, other implementation and review state UNVERIFIED.
- **Already done / references / dependencies:** 23 Nov project summary; E1,E10; WIN/RAT, #148,#204,#203. Preserve existing owner boundaries; no parallel changes to shared files.
- **Exact remaining actions:** RAT/WIN verify licenses, provenance, score scale and counts, duplicate/bias/coverage, professional vs community labels; no copying Vivino or adjusting to match it. Evaluate licensed sources (named candidates owner-held) [redacted: commercial-detail] only with permission.
- **Acceptance and validation evidence:** Audit sources and labels, known scale/coverage, defensible differences and uncertainty; owner gate for activation, no fabricated reviews.
- **Risk, privacy, cost and rollback:** Imported aggregates not equivalent to CELLR users' reviews. Existing source licensing and acceptance decisions take precedence. If a later technical build is authorised, use the existing release/migration/rollback process; no migration or flag action is authorised here.
- **Assessment:** H/H/M/L/M/H (value / differentiation / revenue / complexity / operating cost / strategic relevance); P2 proposed. Lane: Commercial.
- **Owner decision:** approval required before commercial commitment, implementation, spend or rollout; coordinator to reconcile scope first. Last checked: 2026-12-16; evidence references above and index below.

### PRD-NLPG-042 — Community review and social trust

- **Status and evidence:** 3 — Planned / registered. Community hardening recorded; older #148 requires comparison with main 0062/#192; no extra parallel system. Registered decision/plan; implementation only to the extent described, other implementation and review state UNVERIFIED.
- **Already done / references / dependencies:** E1,E10; RAT-002,#148,#192. Preserve existing owner boundaries; no parallel changes to shared files.
- **Exact remaining actions:** RAT owns moderation, verified source separation and community acceptance; PRD define safe engagement and review prompt after opening, not incentive for positive ratings.
- **Acceptance and validation evidence:** Moderation, deletion, reporting, provenance and anti-abuse accepted; fair feedback and no fake counts.
- **Risk, privacy, cost and rollback:** No public community growth until legal/moderation/activation approved. If a later technical build is authorised, use the existing release/migration/rollback process; no migration or flag action is authorised here.
- **Assessment:** H/M/M/L/M/H (value / differentiation / revenue / complexity / operating cost / strategic relevance); P2 proposed. Lane: Product.
- **Owner decision:** approval required before commercial commitment, implementation, spend or rollout; coordinator to reconcile scope first. Last checked: 2026-12-16; evidence references above and index below.

### PRD-NLPG-043 — Scale and unit economics release gates

- **Status and evidence:** 3 — Planned / registered. Cost tracking, AI budgets and commercial-load gate already registered; no proven commercial funnel economics. Registered decision/plan; implementation only to the extent described, other implementation and review state UNVERIFIED.
- **Already done / references / dependencies:** E1,E2,E8; #185,#76,#184; WIN-001.2/WIN-116, CST, APP. Preserve existing owner boundaries; no parallel changes to shared files.
- **Exact remaining actions:** CST model costs per feature, free/trial/paid cohort, storage, moderation, payment, support, commission and refunds; WIN/INF run approved representative load tests before large launch.
- **Acceptance and validation evidence:** Observed cohort unit costs, owner-approved spend caps and support/rollback gates; no speculative forecast.
- **Risk, privacy, cost and rollback:** Cost column cost_usd_micro, unknown is not zero; reuse shared profiles before paid calls. No paid eval or load test here. If a later technical build is authorised, use the existing release/migration/rollback process; no migration or flag action is authorised here.
- **Assessment:** H/L/H/M/L/H (value / differentiation / revenue / complexity / operating cost / strategic relevance); P1 proposed. Lane: Commercial.
- **Owner decision:** approval required before commercial commitment, implementation, spend or rollout; coordinator to reconcile scope first. Last checked: 2026-12-16; evidence references above and index below.

### PRD-NLPG-044 — Future smart scanning and advanced recognition

- **Status and evidence:** 3 — Planned / registered. Smart mode (multiple bottles in one photo) explicitly not implemented in E2; advanced recognition registered; barcode and smart scan out of RED phase 4. Registered decision/plan; implementation only to the extent described, other implementation and review state UNVERIFIED.
- **Already done / references / dependencies:** E2,E10; #32, SCN-005, WIN-001, RED #239. Preserve existing owner boundaries; no parallel changes to shared files.
- **Exact remaining actions:** Keep in SCN/WIN future backlog; validate demand, accuracy, cost and ambiguity handling before any proposal to expand scope.
- **Acceptance and validation evidence:** Representative consented tests, correct wine/vintage/quantity and graceful manual correction; cost ceiling and separate decision.
- **Risk, privacy, cost and rollback:** Do not infer approval from discussion of batch scanning; no speculative recognition or auto-confirm. If a later technical build is authorised, use the existing release/migration/rollback process; no migration or flag action is authorised here.
- **Assessment:** H/H/M/XL/H/M (value / differentiation / revenue / complexity / operating cost / strategic relevance); P3 proposed. Lane: Product.
- **Owner decision:** approval required before commercial commitment, implementation, spend or rollout; coordinator to reconcile scope first. Last checked: 2026-12-16; evidence references above and index below.

### PRD-NLPG-045 — Explicit guardrails on commercial expansion

- **Status and evidence:** 5 — Deferred / rejected (qualified). Assistant recommended no permanent exclusivity/equity/lifetime commissions or free Premium, no all-integrations-first, no paid-ranking bias. These are recommendations, not recorded owner rejections. Deferred as described; approval provenance explicitly qualified; do not execute.
- **Already done / references / dependencies:** Session; E1,E6,E7. Preserve existing owner boundaries; no parallel changes to shared files.
- **Exact remaining actions:** Confirm guardrails with owner; retain staged/manual-first pilot approach, data independence, free export/deletion and responsible marketing. Reopen only by explicit decision.
- **Acceptance and validation evidence:** Signed guardrails and exceptions register; no commercial contract before approval.
- **Risk, privacy, cost and rollback:** Category 5 here denotes proposed deferral, not an owner-approved rejection. No unsupported lifetime commitments. If a later technical build is authorised, use the existing release/migration/rollback process; no migration or flag action is authorised here.
- **Assessment:** H/M/M/S/L/H (value / differentiation / revenue / complexity / operating cost / strategic relevance); P2 proposed. Lane: Commercial.
- **Owner decision:** approval required before commercial commitment, implementation, spend or rollout; coordinator to reconcile scope first. Last checked: 2026-12-16; evidence references above and index below.

## 5. Reconciliation and exclusive ownership

| Existing workstream          | PRD overlap                               | Proposed owner / nonduplication boundary                                                                                                                                                        |
| ---------------------------- | ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SC3                          | 004, 014–017, 030–031                     | SC3 owns 3D, racks, permissions, physical fit and hardware template engineering. PRD owns demand and commercial pilot only; SC3-002-K public rollout remains deferred.                          |
| SCN                          | 006, 010–013, 023, 031, 044               | SCN owns scanning, batch limits, raw-photo workflow and quality, physical acceptance; CST decides spend/entitlement with PRD commercial input. SCN-005 explicitly covers auto paid 2D decision. |
| WIN                          | 003, 011–013, 026–032, 041, 043–044       | WIN owns canonical identity, rights, catalogue/search/load acceptance, safe matching and import contracts; partner data not automatically reusable.                                             |
| RAT                          | 016–019, 022, 028, 041–042                | RAT owns rating provenance, moderation, community security and activation. PRD owns review cold-start question and engagement hypothesis.                                                       |
| SOI                          | 004, 019–022, 028–029, 034, 039           | SOI owns engine, quality, advice and model cost/legacy branch disposition; PRD owns product positioning and independent commercial policy.                                                      |
| SOP                          | 005, 009, 020                             | SOP owns multi-conversation stack and history/privacy. Do not equate history retention with trial length or paid entitlement.                                                                   |
| RED                          | 013, 016, 018–020, 023, 030, 037, 039–040 | RED owns existing visual system, accessible motion and phase 5/6. Interactive Insights already RED-070; reference libraries subject to provenance and dependency rules.                         |
| CST                          | 005–012, 017, 024–025, 029, 032–035, 043  | CST-001/002 owns cost truth, entitlement and enforcement design, budgets; PRD supplies business hypotheses and partner/offer requirements.                                                      |
| APP                          | 001–009, 014–017, 022–025, 032–040, 043   | APP owns distribution, current platform requirements, privacy disclosures, billing review, physical acceptance and launch GO; marketing cannot bypass these.                                    |
| INF / BAK / TST (additional) | 014–017, 023, 031–033, 038, 043           | Safe preview/auth, recovery ledger and quality checks are prerequisites. Do not modify environment, migrations or test workflows in PRD.                                                        |

### Contradictions and preferred source

- Seed backlog still lists #212/#213 as open/reconciliation candidates; closed PR listing shows both merged. #203, #182, #191, #218–220 also show merged; do not treat their merge as current production acceptance. The Redesign README is stale about phases 2c/P3; #239 reports phase 3 local work and details RED-070/072. Coordinator should reconcile, not merge twice.
- Earlier launch reply described a broad feature set; Shared Racks #131/#143 remain open drafts, #208 ledger open, #225–229 history stack open, #198 rate-limit fix open, #204 scanner acceptance docs open, #148 older community hardening open. These cannot be marketed as unrestricted live features. #238 confirms public Shared Racks is deferred beyond the gated pilot.
- #185 and #232 SCN-005 say keep Single/Bulk Scan free for current testers and defer Premium restrictions, intro batches, automatic paid 2D generation, and related decisions. E5 explicitly says no picture is generated or published automatically. Do not infer implementation of generation from wording such as “built and off” in a grouped row; only the entitlement and existing photo/art workflow have positive implementation evidence.
- A historic founder trial proposal and a separate partner/founding offer proposal (terms owner-held) [redacted: commercial-detail] are competing proposals; seven-day conversation retention is a separate SOP matter. Current points are not Premium days. No paid plan price or owner-approved commercial terms were found.
- Ratings-source similarity to Vivino is not an acceptance criterion; provenance, legality and honest calibration are. Milestone 1 closure and activation are not equivalent to unrestricted public availability.
- Existing release gate requires representative catalogue load test before major commercial launch (WIN-001.2 / WIN-116). Large promotional push must not pre-empt that gate or APP's independent release readiness.

### Duplicate or obsolete PR candidates / local-only work

No PR closure proposed by PRD. #148 vs main 0062/#192 belongs to RAT; legacy Sommelier #94–106 belongs to SOI; #225–229 belongs to SOP; #132 migration numbering discrepancy belongs to SC3/BAK. #239 reports local RED branches: their owner must preserve and transfer them with separate authorisation. No local-only PRD implementation or transferable commit is known. No branch or PR created for this submission; deliver file to coordinator. No technical implementation or hosted observations copied from other handovers.

### Proposed additions for coordinator intake (not issues created)

The category-4 rows in the inventory are the proposed missing deltas, particularly photo-to-Premium reward, the full trial lifecycle, independent brand/positioning/offer decisions, shareable private-by-default snapshots, commercial referral/partner attribution, partner programme and low-tech order pilot, hardware bundles, partner order import, dashboard/commissions, affiliate neutrality and B2B testing, founding member campaign, waitlist/marketing assets and brand clearance. Category 3 items should attach to existing workstreams rather than spawn redundant engineering tickets. Category 5 is not a request to reverse a decision. A dedicated PRD coordinator should link to CST and APP, not take ownership of their release approvals.

### Proposed sequencing (not execution scope)

1. **Decision foundation:** PRD-NLPG-001/002/005/007/008/040/043 with owner; APP gate and existing CST decisions first. Run competitor and qualitative offer research without unapproved spending. Define actual activation and retention evidence before scaling.
2. **Commercial discovery in parallel:** PRD-NLPG-025/026/027/028/030/037; qualify a small number of anchor partners. Use pitch, mock/demo clearly labelled, manual CSV/QR and nonbinding term sheet. No contract or promised integration before demand/rights/owner approval. Historic suggested first meetings: named partner prospects (owner-held) [redacted: commercial-detail].
3. **Product readiness:** existing SC3, SCN, WIN, RAT, SOI, SOP, RED, CST and APP tasks follow orchestrator dependency order. Only after tier policy, decide whether to build billing/trial, photo reward and missing attribution. Treat auto 2D as separately costed gated pilot. Do not require public sharing or full hardware/partner portal to release core product.
4. **Controlled launch:** closed beta and independent quality, load, cost, recovery, store, privacy, auth/email, support and rollback checks; run pre-launch content/partner campaign only with truthful claims. Define measured stop/go rules. No production release without explicit owner GO.
5. **Post-launch experiments:** scale channels using active cellars, retention and measured contribution, not download count. Order API, dashboards, affiliate/B2B and larger campaigns follow evidence, consent and commercial agreements.

### Partner value exchange and flywheel

Retailer/club offers a useful digital after-sale experience, CELLR receives qualified distribution, users gain a faster cellar setup. Hardware manufacturer may offer a validated digital counterpart and fund a bundle. Knowledge partner may support education, QA or licensed data. Events/ambassadors may demonstrate the product. Standardise terms only after learning from pilots. Proposed flywheel: partners → qualified users → accurately managed collections → consented taste/feedback → more useful advice → retention and referrals. This is a hypothesis; it must not rely on collecting more personal data than needed or monetising personal cellar data.

A partner offer should record partner deliverables (e.g. order confirmation, optional parcel QR, newsletter or content), duration, data rights, claims, attribution, commission base/net receipts, refunds, expiry, support and termination. Do not offer permanent exclusivity or equity merely for distribution. A possible future dashboard reports permitted aggregate activation and conversion only. Commercial advice must never silently bias an organic recommendation; merchant links must be labelled and separable.

### Marketing and measurement gates

Relative 12-week preparation concept from this session: T−12…−8 proposition/partner discovery; T−8…−4 pilot and beta; T−4…−1 campaign preparation and release checks; T0 only after GO; T+1…+4 measure onboarding/retention; T+4…+12 scale proven channels. Timing is illustrative, not a release commitment. Start with small experiments rather than committing a historical example budget. Use real demo footage, clear disclosures, licensed assets and a founder narrative only with approval. Validate current alcohol advertising, consumer protection, privacy, trademark, platform billing and offer-code requirements from authoritative sources before a live campaign; this file is not legal advice or an assertion of the current rules.

### Owner decisions / acceptance references (add to OD register only after reconciliation)

- OD-012: approve segment/offer, Free/Premium matrix, cost limits, trial duration and fallback, pricing/billing, photo reward and automation; distinguish household/user and contribution consent. Existing OD-007 and OD-010 remain separate.
- OD-006 / OD-008 / OD-009: collaboration, community, quality and activation only through existing acceptance paths. No public Shared Racks without operational validated recovery ledger and privacy approval.
- OD-013: launch readiness, name/brand clearance, approved distribution, campaign and commercial spend; actual physical device and load evidence; approve launch separately from marketing planning.
- Proposed new decisions (no central IDs allocated): launch partner programme terms, individual commercial commitment authority, attribution/privacy, affiliate neutrality and B2B rights, brand/domain decision, campaign budget and stopping thresholds. Owner-held evidence only where sensitive; no production observations in public repo.
- If a product task is later approved, use CLAUDE.md checks (`pnpm format:check && pnpm lint && pnpm typecheck && pnpm test`), architecture inventory/impact/registry checks, relevant end-to-end/physical-device evidence and `pnpm db:types:check` after new migration. Existing migrations immutable. Orchestrator owns migrations, registry and shared UI/API ownership. No tests run for this documentation-only intake.

## 6. Evidence index (repository sources)

Links below refer to repository records. They are evidence of documented design/source or PR status, not proof of hosted state. The governance files and seed handovers were read in full; targeted excerpts, file listings and PR patches were inspected for other areas. PR patch excerpts may omit content and are not a full review of every branch.

- **E1 — governance and central backlog:** [README](https://github.com/Blockionaire/CELLR/blob/96fdd2775de96e7eb3ce82c7e986ead67e4d3132/docs/ultra-sprint/README.md), [MASTER-BACKLOG](https://github.com/Blockionaire/CELLR/blob/96fdd2775de96e7eb3ce82c7e986ead67e4d3132/docs/ultra-sprint/MASTER-BACKLOG.md), [DEPENDENCY-MAP](https://github.com/Blockionaire/CELLR/blob/96fdd2775de96e7eb3ce82c7e986ead67e4d3132/docs/ultra-sprint/DEPENDENCY-MAP.md), [MIGRATION-QUEUE](https://github.com/Blockionaire/CELLR/blob/96fdd2775de96e7eb3ce82c7e986ead67e4d3132/docs/ultra-sprint/MIGRATION-QUEUE.md), [OWNER-DECISIONS](https://github.com/Blockionaire/CELLR/blob/96fdd2775de96e7eb3ce82c7e986ead67e4d3132/docs/ultra-sprint/OWNER-DECISIONS.md), [RELEASE-READINESS](https://github.com/Blockionaire/CELLR/blob/96fdd2775de96e7eb3ce82c7e986ead67e4d3132/docs/ultra-sprint/RELEASE-READINESS.md), [seed handovers](https://github.com/Blockionaire/CELLR/tree/96fdd2775de96e7eb3ce82c7e986ead67e4d3132/docs/ultra-sprint/handovers), [issue #185](https://github.com/Blockionaire/CELLR/issues/185), [issue #184](https://github.com/Blockionaire/CELLR/issues/184). Main baseline was rechecked via branch API; not a hosted check.
- **E2 — scanner entitlements:** [ENTITLEMENTS-AND-COSTS](https://github.com/Blockionaire/CELLR/blob/96fdd2775de96e7eb3ce82c7e986ead67e4d3132/docs/sprints/scanner-2/ENTITLEMENTS-AND-COSTS.md), [#182](https://github.com/Blockionaire/CELLR/pull/182), [#198](https://github.com/Blockionaire/CELLR/pull/198), [#185](https://github.com/Blockionaire/CELLR/issues/185), [SCN handover #232](https://github.com/Blockionaire/CELLR/pull/232). Documents explicitly separate open single/batch, manual Premium mark, intro batches, cost allowance and no sold subscriptions. The actual code policy/flags were not exercised.
- **E3 — main source tree:** [Insights route](<https://github.com/Blockionaire/CELLR/blob/96fdd2775de96e7eb3ce82c7e986ead67e4d3132/apps/web/src/app/(app)/insights/page.tsx>), [taste profile route](<https://github.com/Blockionaire/CELLR/blob/96fdd2775de96e7eb3ce82c7e986ead67e4d3132/apps/web/src/app/(app)/taste-profile/page.tsx>), [Sommelier route](<https://github.com/Blockionaire/CELLR/blob/96fdd2775de96e7eb3ce82c7e986ead67e4d3132/apps/web/src/app/(app)/sommelier/page.tsx>), [purchase check](<https://github.com/Blockionaire/CELLR/blob/96fdd2775de96e7eb3ce82c7e986ead67e4d3132/apps/web/src/app/(app)/sommelier/purchase-check/page.tsx>), [onboarding](<https://github.com/Blockionaire/CELLR/blob/96fdd2775de96e7eb3ce82c7e986ead67e4d3132/apps/web/src/app/(onboarding)/onboarding/page.tsx>), [server features](https://github.com/Blockionaire/CELLR/tree/96fdd2775de96e7eb3ce82c7e986ead67e4d3132/apps/web/src/server), [client features](https://github.com/Blockionaire/CELLR/tree/96fdd2775de96e7eb3ce82c7e986ead67e4d3132/apps/web/src/features). These are paths observed in the tree; not every file body was read. [#200](https://github.com/Blockionaire/CELLR/pull/200), [#201](https://github.com/Blockionaire/CELLR/pull/201), [#202](https://github.com/Blockionaire/CELLR/pull/202) are merged 3D release evidence.
- **E4 — baseline user journeys:** [BETA-CHECKLIST](https://github.com/Blockionaire/CELLR/blob/96fdd2775de96e7eb3ce82c7e986ead67e4d3132/docs/BETA-CHECKLIST.md), [architecture plan](https://github.com/Blockionaire/CELLR/blob/96fdd2775de96e7eb3ce82c7e986ead67e4d3132/docs/00-architecture-plan.md). Documents distinguish test and physical acceptance; no current hosted acceptance independently verified. Existing invitations/reminders also observed in main tree.
- **E5 — photography and reuse:** [PHOTOGRAPHY-LIFECYCLE](https://github.com/Blockionaire/CELLR/blob/96fdd2775de96e7eb3ce82c7e986ead67e4d3132/docs/sprints/scanner-2/PHOTOGRAPHY-LIFECYCLE.md), [ART-LIFECYCLE](https://github.com/Blockionaire/CELLR/blob/96fdd2775de96e7eb3ce82c7e986ead67e4d3132/docs/sprints/unified-scan/ART-LIFECYCLE.md), [bottle-photo API](https://github.com/Blockionaire/CELLR/tree/96fdd2775de96e7eb3ce82c7e986ead67e4d3132/apps/web/src/app/api/v1/bottle-photos), [points route](https://github.com/Blockionaire/CELLR/blob/96fdd2775de96e7eb3ce82c7e986ead67e4d3132/apps/web/src/app/api/v1/me/points/route.ts), [admin photos](https://github.com/Blockionaire/CELLR/tree/96fdd2775de96e7eb3ce82c7e986ead67e4d3132/apps/web/src/app/admin/bottle-photos). Existing art belongs to wine, not physical bottle; private-to-canonical reuse requires verified link, and admin reviews. No automatic generation/publishing. Raw retention is separate (documented proposals off; hosted unverified).
- **E6 — Shared Racks:** [#131](https://github.com/Blockionaire/CELLR/pull/131), [#143](https://github.com/Blockionaire/CELLR/pull/143), [#208](https://github.com/Blockionaire/CELLR/pull/208), [#132](https://github.com/Blockionaire/CELLR/pull/132), [#238 handovers](https://github.com/Blockionaire/CELLR/pull/238), [#130](https://github.com/Blockionaire/CELLR/pull/130). Closed-gate draft implementation, recovery/privacy sequencing and deferred public activation. No production details reproduced.
- **E7 — Sommelier:** [#176](https://github.com/Blockionaire/CELLR/pull/176), [#191](https://github.com/Blockionaire/CELLR/pull/191), [#220](https://github.com/Blockionaire/CELLR/pull/220), [#225](https://github.com/Blockionaire/CELLR/pull/225) through [#229](https://github.com/Blockionaire/CELLR/pull/229), [#233](https://github.com/Blockionaire/CELLR/pull/233), [#234](https://github.com/Blockionaire/CELLR/pull/234), [#235](https://github.com/Blockionaire/CELLR/pull/235), [#76](https://github.com/Blockionaire/CELLR/issues/76). SOI/SOP own acceptance, shadow and activation gates. Legacy stacks remain for reconciliation, not automatic merge.
- **E8 — existing measurement and economics:** [METRICS](https://github.com/Blockionaire/CELLR/blob/96fdd2775de96e7eb3ce82c7e986ead67e4d3132/docs/METRICS.md), [analytics service path](https://github.com/Blockionaire/CELLR/blob/96fdd2775de96e7eb3ce82c7e986ead67e4d3132/apps/web/src/server/analytics/service.ts), [pricing path](https://github.com/Blockionaire/CELLR/blob/96fdd2775de96e7eb3ce82c7e986ead67e4d3132/apps/web/src/server/ai/pricing.ts), [#185](https://github.com/Blockionaire/CELLR/issues/185). First-party analytics and cost fields exist; commercial attribution not located. `cost_usd_micro` is the documented field, unknown cost is not zero; shared profiles reused before paid calls.
- **E9 — Redesign:** [README](https://github.com/Blockionaire/CELLR/blob/96fdd2775de96e7eb3ce82c7e986ead67e4d3132/docs/sprints/redesign-2/README.md), [#205–207](https://github.com/Blockionaire/CELLR/pull/207), [#212](https://github.com/Blockionaire/CELLR/pull/212), [#213](https://github.com/Blockionaire/CELLR/pull/213), [#239](https://github.com/Blockionaire/CELLR/pull/239). #239 adds RED-070 (interactive Insights) and RED-072 (onboarding and remaining routes); reported local phase 3 not independently checked. No separate redesign implementation in PRD.
- **E10 — Wine Intelligence and ratings:** [RECOGNITION-ROADMAP](https://github.com/Blockionaire/CELLR/blob/96fdd2775de96e7eb3ce82c7e986ead67e4d3132/docs/RECOGNITION-ROADMAP.md), [#32](https://github.com/Blockionaire/CELLR/issues/32), [#148](https://github.com/Blockionaire/CELLR/pull/148), [#192](https://github.com/Blockionaire/CELLR/pull/192), [#203](https://github.com/Blockionaire/CELLR/pull/203), [#204](https://github.com/Blockionaire/CELLR/pull/204), [#231](https://github.com/Blockionaire/CELLR/pull/231), [#237](https://github.com/Blockionaire/CELLR/pull/237), [#167](https://github.com/Blockionaire/CELLR/issues/167). Source rights, scanner acceptance, representative load and community activation remain with WIN/RAT.

### Additional handover branch evidence inspected

Open PR metadata/head SHAs at inspection and targeted handover patch excerpts (not independently tested):

| PR   | Head SHA                                   | Relevant overlap                                    |
| ---- | ------------------------------------------ | --------------------------------------------------- |
| #239 | `139ad6db8f2ae1fbadce394e1ff1f735fd1cf2f7` | RED-070/072; subscription UI mention is not billing |
| #238 | `ee6e74380bc81f916a5484270898f9e7808933e2` | SC3-002-K, BAK ledger gates                         |
| #237 | `50ccbb4f73f34c6ec56322832d6650d1e0babfd6` | RAT/WIN; WIN-001.2 representative load              |
| #235 | `6f400f6fad3a4850aa2a02123dd6401653eb953c` | SOI quality and future price-band review            |
| #234 | `9c618a5d743670952c2b8e94faa2d9b94f554999` | SOI activation/acceptance                           |
| #233 | `f0a662cd3a8b1a6f6d6f23226658fc1901e0720a` | SOP scope and conflicts                             |
| #232 | `cc3eaccc5d9f4352930548d8055d6514d3150835` | SCN-005 / #185 decision coverage                    |
| #231 | `67a69c48613c9a3dba51c0617e65db2eba0ad5ec` | WIN-116 load and public-launch readiness            |

Relevant feature heads from metadata: #131 `1124277a62f98c613537e10207aa11846a2bd532`, #143 `3db1019068afa5be70460c0ef7d23d9189db43d0`, #208 `ea042433201b552143d41630adcd168c3ce9542d`, #198 `67ea6155d5e2ac02c50b212499aa5dd7b131ddf6`, #225 `475a52f93641d820bec8fd4e06bd0418a3b75a75`, #229 `f6d1d4d2312a7c90db01a29ac702b4dc3c74e504`. These are metadata-only inspections, not verified branch tree contents or CI results.

## 7. Submission summary

- **45 stable task IDs** (grouped product/commercial proposals, not approved engineering ticket count).
- By category: 1 Already built: 5; 2 Built, not activated: 3; 3 Planned / registered: 9; 4 Discussed / not located: 25; 5 Deferred / rejected (qualified): 3.
- By priority: P0: 0; P1: 14; P2: 25; P3: 6.
- By lane: Product: 23; Commercial: 18; Marketing: 4.
- Candidate new deltas: PRD-NLPG-001, PRD-NLPG-002, PRD-NLPG-003, PRD-NLPG-007, PRD-NLPG-010, PRD-NLPG-013, PRD-NLPG-016, PRD-NLPG-017, PRD-NLPG-022, PRD-NLPG-025, PRD-NLPG-026, PRD-NLPG-027, PRD-NLPG-028, PRD-NLPG-029, PRD-NLPG-030, PRD-NLPG-031, PRD-NLPG-032, PRD-NLPG-033, PRD-NLPG-034, PRD-NLPG-035, PRD-NLPG-036, PRD-NLPG-037, PRD-NLPG-038, PRD-NLPG-039, PRD-NLPG-040. These require coordinator deduplication; absence is provisional.
- Completeness: submitted for the visible session and available project excerpts; full prior competitor/name research, earlier brainstorming transcripts and all other sessions were not available. Current PRD-related source verification is targeted, not an exhaustive audit. No evidence of actual partner deals, paid conversion, prices, cost ceilings for launch, brand rights or App Store readiness. No market data or forecasts added.
- Decisions made without explicit guidance: `NLPG` prefix; qualitative ratings and proposed priorities; grouping and inferred ownership boundaries; suggested free/paid matrix, target segment, acceptance and safeguards are analyst proposals. All require reconciliation; no final commercial decision inferred. One category-5 row captures assistant-proposed guardrails rather than an approved rejection (explicitly flagged).
- **SUBMITTED**, not VALIDATED. No implementation, GitHub write, merge, deployment, migration, activation, commercial contact or paid service undertaken. Coordinator must independently validate and obtain owner scope approval.
