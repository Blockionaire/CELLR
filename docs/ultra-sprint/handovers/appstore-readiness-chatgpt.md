# APP-001 — CELLR App Store Readiness & Commercial Product Readiness

**Workstream:** APP — App Store Readiness & Commercial Product Readiness  
**Session:** `appstore-readiness-chatgpt` (independent read-only supplemental submission)  
**Submission status:** **SUBMITTED** — **NOT VALIDATED**; coordinator validation and owner release GO remain separate.  
**As-of:** 2026-12-16 (UTC). **Inspected repository:** [`Blockionaire/CELLR`](https://github.com/Blockionaire/CELLR), `main` tree `96fdd2775de96e7eb3ce82c7e986ead67e4d3132` (inspect commit HEAD again at reconciliation).  
**Sources of authority:** `CLAUDE.md`, `AGENTS.md`, `docs/ultra-sprint/{README,MASTER-BACKLOG,DEPENDENCY-MAP,MIGRATION-QUEUE,OWNER-DECISIONS,RELEASE-READINESS,HANDOVER-TEMPLATE,SESSION-INSTRUCTIONS}.md`, `docs/ultra-sprint/handovers/appstore-readiness.md`, other workstream placeholders, current code and issues/PRs. The seed handover and central files are **not changed**.  
**Evidence limitations:** GitHub and official public platform/regulator pages only. **No Apple Developer/App Store Connect, Play Console, Google Payments, production/staging Supabase, Vercel, DNS, SMTP dashboard, actual iOS/Android device, physical performance session, Apple/Google review outcome, locally unpushed workspace, payment provider, or billing receipt was inspected. All such states are `UNVERIFIED`.** User chat reports are historical leads, not proof of hosted status. No build, migration, paid API call, write, branch, issue, or PR was performed.

## 1. Executive conclusion and classification

**Decision: NO-GO for a public App Store/Google Play commercial launch at the inspected baseline.** This is a risk/requirements assessment, **not** a finding that existing PWA beta functionality is broken and **not** an owner decision. CELLR is a substantial, tested Next.js/Supabase PWA, **not a signed, store-submittable iOS or Android binary**. No `ios/`, `android/`, `capacitor.config.*`, Xcode project, Android Gradle project, native entitlements or App Store/Play billing implementation was found in the complete 3,089-entry `main` tree. Store account setup and hosted status are unknown; absence of a store account cannot be inferred from Git alone. Native distribution strategy, commercial plans and launch market have not been formally approved.

Classification vocabulary used for every task:

- **STORE-HARD:** platform rule or technical submission prerequisite, conditional on distributing to that platform and enabling the relevant capability. Policies do not require a paid subscription if the product launches free, nor native push if no native push feature is promised.
- **INTERNAL-GATE:** a CELLR release stop/go condition for safety, service quality, reliability, operations, cost or privacy; may be stricter than store rules.
- **DESIRED:** valuable for a credible commercial product but not intrinsically required by both stores.
- **OPTIONAL:** growth/monetisation enhancement to consider after fundamental gates. Every priority and classification is proposed pending orchestrator reconciliation.

**Highest exposure:** (1) no native build/signing/review path; (2) privacy/legal and deletion/subscription semantics not verified; (3) no live billing/entitlements even though an internal scanner Premium plan field exists; (4) unresolved public-launch security, backup/restore and real-device gates tracked by INF/BAK/TST/SCN; (5) no credible acceptance evidence for the eventual store build. A PWA installed on an iPhone home screen is not the same as an App Store distributed iOS app. An Android Trusted Web Activity (TWA) and an iOS native web container are distinct distribution and billing implementations.

### Evidence status semantics

`BUILT/ON_MAIN` = implementation visibly in GitHub code; `PUSHED/OPEN_PR` = code on a GitHub branch only; `MERGED` = GitHub integration to `main`; `MIGRATED`, `DEPLOYED`, `ACTIVATED`, `LIVE_ACCEPTED` require independent hosted/device evidence. `UNVERIFIED` is used instead of guessing. A passing CI job, a branch handover, a release-plan statement, or a previous chat claim cannot establish the last four states. This document contains no real production URL, account secret, customer data or monitor ID.

## 2. Scope and historical reconstruction

The available session and project discussions consistently framed CELLR as **a premium intelligent wine cellar + personal sommelier** with AI scanning, household cellar management, tasting history, 3D shelves, wine insights, community ratings, wine/photo catalogue and later consumer subscriptions. The user explicitly raised **App Store readiness**, an initial **seven-day all-features trial followed by Free or Paid**, and **one extra Premium day per useful bottle-photo contribution**, as well as avoiding AI costs on free plans, growth partnerships, premium animations, and live camera permission friction. These were **ideas or requested analyses, not evidence that store billing or rewards have been approved, implemented or activated**.

Historical sprints C1/C2 (ratings/taste), D (three-mode scanning and permissions), E (taste-aware sommelier) and F (beta feedback) were reviewed and reported merged in the earlier conversation; the current main tree independently contains the corresponding broad features, but that does **not** validate their present hosted runtime. By 2026-12-16, other workstreams have developed substantially beyond that early history: catalogue/rights, Scanner 2.0 session APIs, 3D, Sommelier V1+, customer photo contributions/points, health/cost registries, and stacked Premium conversations. Re-read current code and active release runbooks before relying on old screen labels or earlier estimated percentages. In particular **photo points already exist; Premium-days rewards do not**.

### Observed architecture and existing capabilities

| Area            | Verified on `main`                                                                                                                                                                                                                                                            | Remaining qualification                                                                                                                                                |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Runtime         | pnpm monorepo, Node >=22.18, Next.js 16 App Router SSR/API on Vercel, React 19, pure TypeScript `@cellr/domain`, Supabase Auth/Postgres/Storage with RLS; extensive Playwright/Vitest/DB tests (`package.json`, `apps/web/package.json`, `docs/00-architecture-plan.md`)      | Native builds and store distribution absent; hosted correctness `UNVERIFIED`.                                                                                          |
| PWA             | Manifest (`apps/web/src/app/manifest.ts`), install icons, Apple home-screen metadata, service worker and offline fallback, viewport/safe-area handling; `next.config.ts` camera permission policy                                                                             | PWA install is not signed native app; offline feature transactions not guaranteed.                                                                                     |
| Devices         | Camera/live view + file-input fallback, multiple label photos, scan sessions/queue, OCR and media preparation, web push via VAPID, 3D WebGL; NL/EN                                                                                                                            | Native permissions, APNs/FCM, universal links, WebView/TWA lifetime and real devices not validated.                                                                    |
| Identity        | Supabase email OTP, optional PIN, signup allowlist, server-authenticated household scope; account deletion UI and server deletion + private data export                                                                                                                       | Hosted SMTP/rate-limit history and app-review access unresolved; deleting sole-owner account with other members may be blocked.                                        |
| Commerce        | `docs/sprints/scanner-2/ENTITLEMENTS-AND-COSTS.md` documents `scan_session_start`, a manually assigned **household** `premium` scanner policy, scan allowance configuration and intro batches; `apps/web/src/app/api/v1/me/points/route.ts` exposes photo-contribution points | Documentation explicitly states no price, subscription checkout, general Premium APIs, or app-store billing. Manual scanner plan is **not** a paid entitlement system. |
| Analytics       | First-party product metrics, `/admin` and `/admin/ai`, `ai_usage.cost_usd_micro`, budget holds, first-party events, feedback inbox; `docs/METRICS.md`, `docs/BETA-OPERATIONS.md`                                                                                              | Hosted spending, error monitoring, costs and actual user outcomes `UNVERIFIED`; CST owns cost model.                                                                   |
| Data protection | RLS security tests, email-based delete flow, data export, photo metadata stripping, feedback privacy, catalogue consent and community controls in code                                                                                                                        | Full GDPR audit, third-party terms, processor agreements, store privacy disclosures and hosted function review are not evidenced.                                      |
| Recovery        | `docs/BACKUP-RECOVERY.md`, local restore tooling and scripts                                                                                                                                                                                                                  | GitHub issue #161 remains open; real hosted restore and Storage backup gate unresolved.                                                                                |

### PWA-versus-store architecture decision (not yet made)

**Option A — PWA only:** fastest to keep existing PWA; can have a controlled commercial web beta, but **does not satisfy the goal of an Apple App Store listing**. Android store listing also needs a packaged app.  
**Option B — Web-first packaged app:** possible candidates are a carefully designed **iOS Capacitor/WKWebView shell** and **Android TWA** or Capacitor. Avoid assuming that `next build` automatically produces a distributable static bundle: CELLR relies on server-side rendering, Next.js route handlers, authentication cookies and private API endpoints. Capacitor's usual workflow copies built client assets into `webDir`; a genuinely hosted/remote shell or a static-client + hosted-backend architecture requires a design spike, permitted domains/CSP, auth session, cookies, offline, push and store-billing verification. A thin WebView may fail Apple's minimum-functionality rule 4.2: distinguish the actual product's native value, not just an icon around a website. [A1][C1]  
**Option C — true native client (React Native/Expo/Swift/Kotlin) using existing API:** highest device control and longer-term flexibility; significant rebuild, testing and UI divergence; not justified without owner approval.  
**Recommendation to evaluate (not decision):** time-box a native-shell proof of concept on real devices, assess App Review minimum functionality and Next SSR compatibility, then record platform-specific selection and stop conditions before extending either platform. Android TWA can use Chrome's Digital Goods/Payment Request approach for Play Billing, but requires explicit integration and tests; it is not automatic. [G10]

## 3. Official store/legal requirements checked on 2026-12-16

| Requirement            | Apple / Google / EU rule and nuance                                                                                                                                                                                                                                                                                                                                                         | Official sources |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- |
| iOS review             | Apple guideline **4.2 minimum functionality**: app must deliver app-like value beyond a repackaged website; working app, privacy and access for reviewers. Account creation requires in-app deletion initiation.                                                                                                                                                                            | [A1][A2][A3]     |
| iOS SDK                | Since **28 April 2026**, App Store Connect uploads require **Xcode 26+ and iOS/iPadOS 26 SDK+**; re-check immediately before submission.                                                                                                                                                                                                                                                    | [A4]             |
| Apple developer        | Paid Apple Developer Program membership currently **US$99/year**; individual vs organisation determines seller identity; organisation normally needs a D‑U‑N‑S number. Store signing profiles/certificates and TestFlight/App Store Connect still need configuring.                                                                                                                         | [A5][A6]         |
| TestFlight             | External TestFlight builds require Apple's beta review and can be distributed to up to **10,000** external testers; builds expire after **90 days**.                                                                                                                                                                                                                                        | [A7]             |
| Apple privacy          | Accurate App Privacy Details in App Store Connect, privacy-policy URL, SDK data disclosure; valid `PrivacyInfo.xcprivacy` / required-reason APIs and third-party SDK signatures/manifests **when applicable**. ATT is relevant if app/SKDs do cross-company tracking as Apple defines it; **not automatically mandatory** just for all analytics.                                           | [A8][A9][A10]    |
| iOS billing            | Premium digital features unlocked/sold inside an iOS app ordinarily trigger StoreKit/IAP under guideline 3.1; subscription trial/price/renewal disclosures and server lifecycle handling matter. EU alternative-payment rules exist and changed in **October 2026**: **legal/platform review required before choosing a variant**; do not assume web checkout is automatically permissible. | [A1][A11][A12]   |
| EU app seller          | Apple EU Digital Services Act trader status/contact disclosure must be completed where applicable. Brand, age rating (including new 2026 questions) and App Review metadata require owner validation.                                                                                                                                                                                       | [A13][A14]       |
| Android packaging      | A Play listing requires signed Android distribution, normally **AAB / Play App Signing**. Google Play target requirement for standard new/updated apps is **Android 16, API 36+** (as of this check); native 64-bit libraries should satisfy **16 KB page-size** rule where relevant.                                                                                                       | [G1][G2][G3]     |
| Google account/test    | Play Console **US$25 one-time** registration and verification. **New personal developer accounts** created after 13 Nov 2023 ordinarily need **12 continuously opted-in testers for 14 days** to qualify for production access; determine whether CELLR's chosen account is subject to it.                                                                                                  | [G4][G5]         |
| Google billing         | Play Billing generally required for digital Premium purchases in Play-distributed app unless an applicable current exception/program; verified purchase tokens, acknowledgement, renewals, refunds, and Real-time Developer Notifications must determine server entitlements. TWA needs separate billing integration.                                                                       | [G6][G7][G10]    |
| Google privacy/account | Data Safety form, accessible privacy policy, declared permissions, and **both in-app and web account-deletion routes** where account creation is offered; supply reviewer login instructions.                                                                                                                                                                                               | [G8][G9][G11]    |
| Permission/links       | Runtime device permissions must be tested. Android 13+ notification permission; use picker without broad library access when sufficient. Apple Universal Links require associated domains/AASA; Android App Links require `assetlinks.json`.                                                                                                                                                | [A15][G12][G13]  |
| Store listings         | Real in-app screenshots and localized descriptions, age/content rating questionnaires, support contact, review demo and pricing. As of Nov 2026 Apple says one suitable iPhone size is required (and iPad if supported); recheck specs before upload.                                                                                                                                       | [A16][G14][G15]  |
| EU legal/privacy       | GDPR Arts. 5, 6, 13, 17, 20, 28, 32, 33 and applicable consumer law require lawful basis, notices, erasure/export handling, processors, security, incident decisions and paid-terms disclosures. Not legal advice: obtain Dutch/EU legal review for subscriptions, withdrawal, VAT and photo licensing.                                                                                     | [E1][E2][E3]     |

**Conditionality is central:** Apple's privacy manifest only needs specific entries for used APIs/SDKs; subscription billing only if digital paid functionality is sold; native APNs/FCM only for native push. An account's identity/verification and external-payment entitlements cannot be established from repo evidence.

## 4. APP inventory: atomic children of APP-001

`APP-001` remains the overarching _Public launch gap assessment_ seed from the central master backlog. All work below is newly proposed subordinate work **`APP-001.01` … `APP-001.32`**. Do not copy INF/BAK/SCN/WIN/RAT/SOI/SOP/RED/CST/TST implementation into APP. Cross-stream work appears only as **acceptance/dependency gates**, with one proposed owner.

| Task ID      | Title                                                                            | P      | Classification                                             | Repository / operational status                                 | Owning stream / overlap              |
| ------------ | -------------------------------------------------------------------------------- | ------ | ---------------------------------------------------------- | --------------------------------------------------------------- | ------------------------------------ |
| `APP-001.01` | Approve distribution channels and Next.js/native architecture                    | **P1** | INTERNAL-GATE                                              | NEEDS DECISION / native implementation NOT FOUND                | APP/RED/INF                          |
| `APP-001.02` | Establish Apple Developer legal publisher and identities                         | **P1** | STORE-HARD                                                 | UNVERIFIED (external account)                                   | APP                                  |
| `APP-001.03` | Build, sign and deliver a reviewable iOS app/TestFlight                          | **P1** | STORE-HARD                                                 | NOT BUILT on main; hosted/TestFlight UNVERIFIED                 | APP                                  |
| `APP-001.04` | Establish Google Play Console legal publisher and identity                       | **P1** | STORE-HARD                                                 | UNVERIFIED (external account)                                   | APP                                  |
| `APP-001.05` | Build signed Android App Bundle and Play tracks                                  | **P1** | STORE-HARD                                                 | NOT BUILT on main; hosted/Play UNVERIFIED                       | APP                                  |
| `APP-001.06` | Reviewer access without personal OTP, production exposure or shared data         | **P1** | STORE-HARD                                                 | CURRENT OTP/allowlist BUILT; review access UNVERIFIED           | APP/INF                              |
| `APP-001.07` | Prove App Store minimum functionality and app-quality design                     | **P1** | STORE-HARD                                                 | WEB UX BUILT; iOS binary/review UNVERIFIED                      | APP/RED                              |
| `APP-001.08` | Normalize camera, photo picker and upload permissions by distribution            | **P1** | INTERNAL-GATE                                              | WEB IMPLEMENTED; NATIVE BEHAVIOUR UNVERIFIED                    | APP/SCN                              |
| `APP-001.09` | Choose native push, notification routing and deep links                          | **P1** | INTERNAL-GATE                                              | WEB PUSH BUILT; NATIVE INTEGRATIONS UNVERIFIED                  | APP/INF                              |
| `APP-001.10` | Define offline, reconnect, cache and background lifecycle contract               | **P1** | INTERNAL-GATE                                              | PWA OFFLINE FALLBACK BUILT; STORE LIFECYCLE UNVERIFIED          | APP/SCN                              |
| `APP-001.11` | Prove OTP, SMTP deliverability, auth abuse limits and provider readiness         | **P1** | INTERNAL-GATE                                              | AUTH CODE ON_MAIN; HOSTED SMTP UNVERIFIED                       | APP/INF                              |
| `APP-001.12` | Harden onboarding, account switching and registration conversion                 | **P1** | INTERNAL-GATE                                              | WEB ONBOARDING BUILT; PUBLIC ACCEPTANCE UNVERIFIED              | APP/RED                              |
| `APP-001.13` | Complete deletion/export and subscriber lifecycle compliance                     | **P0** | STORE-HARD                                                 | PARTIAL ON_MAIN; hosted and paid lifecycle UNVERIFIED           | APP/BAK                              |
| `APP-001.14` | Publish and approve GDPR privacy/terms, contracts and rights handling            | **P0** | STORE-HARD                                                 | POLICY DOCUMENTS NOT FOUND on main; legal compliance UNVERIFIED | APP/INF/legal                        |
| `APP-001.15` | Complete App Privacy labels, Android Data Safety and manifests/ATT assessment    | **P1** | STORE-HARD                                                 | NOT DOCUMENTED/UNVERIFIED (no native binary)                    | APP/legal                            |
| `APP-001.16` | Decide launch product, Free/Premium value, price and unit economics              | **P1** | INTERNAL-GATE                                              | UNDECIDED (scanner-only entitlement exists)                     | APP/CST                              |
| `APP-001.17` | Implement store-compliant paid subscriptions and purchase recovery               | **P1** | STORE-HARD (conditional on paid digital launch)            | NOT BUILT; external merchant state UNVERIFIED                   | APP/CST                              |
| `APP-001.18` | Create canonical server-enforced entitlements across devices and households      | **P1** | INTERNAL-GATE (conditional on paid tiers)                  | SCANNER-ONLY PARTIAL ON_MAIN; GENERAL PREMIUM NOT BUILT         | APP/CST/SCN/SOP                      |
| `APP-001.19` | Design seven-day all-features trial without surprise charges                     | **P2** | DESIRED (conditional on monetisation)                      | HISTORICAL IDEA; NOT BUILT                                      | APP/CST                              |
| `APP-001.20` | Evaluate one-extra-Premium-day per usable bottle-photo contribution              | **P2** | OPTIONAL COMMERCIAL                                        | HISTORICAL IDEA; POINTS ON_MAIN; DAYS NOT BUILT                 | APP/SCN/WIN                          |
| `APP-001.21` | Prepare Apple/Play metadata, in-app screenshots and localized storefront         | **P1** | STORE-HARD                                                 | BRANDING ASSETS BUILT; STORE LISTING NOT VERIFIED               | APP/RED                              |
| `APP-001.22` | Set age ratings, target audience, wine context and store compliance declarations | **P1** | STORE-HARD                                                 | UNVERIFIED STORE DECLARATIONS                                   | APP/RAT/legal                        |
| `APP-001.23` | Pass physical iOS acceptance matrix on actual build                              | **P1** | INTERNAL-GATE                                              | PLAYWRIGHT TESTS EXIST; PHYSICAL STORE BUILD UNVERIFIED         | APP/SCN/SC3/TST                      |
| `APP-001.24` | Pass physical Android acceptance and production eligibility                      | **P1** | INTERNAL-GATE                                              | ANDROID DEVICE ACCEPTANCE UNVERIFIED                            | APP/SCN/TST                          |
| `APP-001.25` | Validate accessibility in native and web app contexts                            | **P1** | INTERNAL-GATE                                              | PARTIAL AUTOMATED TESTS; HUMAN DEVICE ACCEPTANCE UNVERIFIED     | APP/RED/TST                          |
| `APP-001.26` | Measure startup, WebGL, camera and AI stability/cost on real devices             | **P1** | INTERNAL-GATE                                              | WEB PERF TOOLS BUILT; NATIVE PERF UNVERIFIED                    | APP/SC3/CST/TST                      |
| `APP-001.27` | Make commercial support, community moderation and complaints operational         | **P1** | INTERNAL-GATE                                              | BETA FEEDBACK BUILT; COMMERCIAL SERVICE UNVERIFIED              | APP/RAT                              |
| `APP-001.28` | Add release-grade observability and incident-response ownership                  | **P1** | INTERNAL-GATE                                              | SYSTEM HEALTH BUILT; HOSTED PROBES UNVERIFIED                   | APP/CST/INF                          |
| `APP-001.29` | Obtain independently verified database + Storage backup/restore gates            | **P0** | INTERNAL-GATE                                              | LOCAL TOOLS BUILT; HOSTED RECOVERY UNVERIFIED / #161 OPEN       | BAK (APP gate)                       |
| `APP-001.30` | Resolve preview isolation, migration queue and hosted security gates             | **P0** | INTERNAL-GATE                                              | OPEN PR/ISSUES; HOSTED STATE UNVERIFIED                         | INF/migration coordinator (APP gate) |
| `APP-001.31` | Establish reproducible signed release, store submission, rollout and rollback    | **P1** | INTERNAL-GATE / STORE-HARD build prerequisite              | WEB CI PRESENT; STORE DELIVERY NOT BUILT                        | APP/TST/INF                          |
| `APP-001.32` | Clear rights, catalogue/photo reuse, AI and community publication gates          | **P1** | INTERNAL-GATE / STORE-HARD content policy where applicable | PARTIAL ON_MAIN; public rights/activation UNVERIFIED            | WIN/RAT (APP gate)                   |

## 5. Atomic tasks and acceptance records

Every task below contains an independent status, verifiable evidence, actions, dependencies, risks, acceptance criteria, release/configuration step, named owner approval and complexity. Proposed priorities are **not** approved commitments. `MIGRATED`, `DEPLOYED`, `ACTIVATED` and `LIVE_ACCEPTED` are `UNVERIFIED` for all tasks unless separately noted in a workstream with current owner-held proof.

### APP-001.01 — Approve distribution channels and Next.js/native architecture

- **Priority / class / complexity:** P1 · INTERNAL-GATE · **XL**.
- **Verified status:** NEEDS DECISION / native implementation NOT FOUND. **Deployment / migration / activation / physical acceptance:** `UNVERIFIED` unless later independently evidenced.
- **Evidence (code / official guidance):** Complete main tree; `apps/web/package.json`, `apps/web/next.config.ts`, PWA manifest; Apple 4.2 [A1], Capacitor [C1], Android TWA [G10].
- **Already done:** Production-oriented PWA, authenticated API routes and installed-web-app UX are BUILT/ON_MAIN. No native platform project was located.
- **Exact remaining actions:** Write a one-page architecture decision record comparing iOS Capacitor+remote SSR, static client+remote APIs, fully native UI, Android Capacitor/TWA and PWA-only; build time-boxed unsigned local spikes (under separately approved implementation scope); test login cookies, CSP, photo handling, navigation, backgrounding, hot updates, App Review value, security, and subscription APIs; choose explicit MVP supported OS versions and app/website responsibilities.
- **Dependencies, shared ownership and affected interfaces:** APP lead; RED app-shell ownership, INF origin isolation, CST subscriptions; shared `apps/web/next.config.ts`, auth/cookie paths, native project scaffolds; orchestrator owns cross-platform choice.
- **Risk / privacy / security / cost:** An unreviewable website wrapper, remote-script risk, divergent session behaviour, unaffordable rewrite. Moderate engineering cost before decision.
- **Acceptance / evidence required:** ADR signed by owner, proof-of-concept on actual iPhone/Android documented, hard stop/go criteria, and a validated build strategy for App Store / Play / web with no invented reuse guarantees.
- **Migration / compatibility:** None required by audit; any new schema needs a new, sequenced migration.
- **Feature gate / rollback:** None; proposed implementation must be off until approved.
- **Owner approval / decision:** Owner selects platforms, packaging, spend/time cap, and if a staged PWA-only commercial launch is acceptable.
- **Last verified:** 2026-12-16 GitHub `main` / public official sources; hosted and local-only work `UNVERIFIED`.

### APP-001.02 — Establish Apple Developer legal publisher and identities

- **Priority / class / complexity:** P1 · STORE-HARD · **M**.
- **Verified status:** UNVERIFIED (external account). **Deployment / migration / activation / physical acceptance:** `UNVERIFIED` unless later independently evidenced.
- **Evidence (code / official guidance):** No account state accessible; Apple membership and EU trader [A5][A13].
- **Already done:** CELLR branding and PWA icons exist; Apple Developer Program membership, legal seller, D-U-N-S, trader status are NOT VERIFIED.
- **Exact remaining actions:** Decide individual vs registered business seller; verify legal entity, authority to enrol, D-U-N-S where applicable, Apple team access and least privilege; register/verify Account Holder, merchant/tax/banking agreements if IAP, EU trader contact, app name and bundle ID reservation; record safe status only.
- **Dependencies, shared ownership and affected interfaces:** Owner/legal/accountancy, APP, commercial APP-001.16, legal APP-001.14; no GitHub credentials.
- **Risk / privacy / security / cost:** Identity verification delays, wrong seller identity, rejected EU listing; membership and incorporation expenses.
- **Acceptance / evidence required:** Owner-held proof of approved active membership/team, accepted agreements, verified seller/trader disclosure and available app identifier; store account screenshots stay private.
- **Migration / compatibility:** No DB migration.
- **Feature gate / rollback:** Account administration separate from code release.
- **Owner approval / decision:** Owner approval for account/legal entity, annual membership and person authorised as Account Holder.
- **Last verified:** 2026-12-16 GitHub `main` / public official sources; hosted and local-only work `UNVERIFIED`.

### APP-001.03 — Build, sign and deliver a reviewable iOS app/TestFlight

- **Priority / class / complexity:** P1 · STORE-HARD · **XL**.
- **Verified status:** NOT BUILT on main; hosted/TestFlight UNVERIFIED. **Deployment / migration / activation / physical acceptance:** `UNVERIFIED` unless later independently evidenced.
- **Evidence (code / official guidance):** No `.xcodeproj` / `ios/` / `Info.plist` / signing artifacts on main; Apple minimum SDK [A4], signing [A6], TestFlight [A7].
- **Already done:** iOS home-screen PWA (`appleWebApp`) is present, not native distribution.
- **Exact remaining actions:** Following APP-001.01 choice, create versioned iOS project and bundle ID, capabilities, permitted URL policy, secure environment split, Info.plist usage descriptions, native app icons/splash, release certificates/profiles (automatic signing preferred), build number/version scheme; produce signed archive with Xcode 26+/SDK 26+; upload a TestFlight candidate; submit beta review; test clean install and updating without cookie/session loss.
- **Dependencies, shared ownership and affected interfaces:** APP-001.01/.02/.07/.08/.09/.17/.23/.31; INF preview isolation; TST build pipeline.
- **Risk / privacy / security / cost:** App Review 4.2 rejection, WebView security and cookie regressions, Apple SDK/build incompatibility, lost signing keys.
- **Acceptance / evidence required:** Xcode archive validated, signed binary uploaded and available to authorized TestFlight internal/external testers, review notes and working demo access, no secrets committed, install/update/rollback rehearsed on devices.
- **Migration / compatibility:** Native-only files; migration only if required for session/device tokens.
- **Feature gate / rollback:** No TestFlight or release before owner GO.
- **Owner approval / decision:** Owner authorises certificates/accounts, provisioning, TestFlight upload, invitation and later public submission separately.
- **Last verified:** 2026-12-16 GitHub `main` / public official sources; hosted and local-only work `UNVERIFIED`.

### APP-001.04 — Establish Google Play Console legal publisher and identity

- **Priority / class / complexity:** P1 · STORE-HARD · **M**.
- **Verified status:** UNVERIFIED (external account). **Deployment / migration / activation / physical acceptance:** `UNVERIFIED` unless later independently evidenced.
- **Evidence (code / official guidance):** No Play Console data accessible; Google registration & identity [G4], personal-account closed test [G5].
- **Already done:** CELLR PWA/web branding exists; Google developer account identity and account type are not verifiable from Git.
- **Exact remaining actions:** Choose company/personal publishing account, complete verification/contact information, payments merchant if charging, reserve package name; determine whether 12 opted-in testers for 14 uninterrupted days applies; plan test/production track access and owner-held evidence.
- **Dependencies, shared ownership and affected interfaces:** Owner, APP, payment APP-001.17 and release APP-001.31.
- **Risk / privacy / security / cost:** Production-track access delay, personal identity exposure and inaccurate trader/contact information; $25 registration fee.
- **Acceptance / evidence required:** Verified Console access and account type, production eligibility determination, package-name reservation and approved publisher identity.
- **Migration / compatibility:** No DB change.
- **Feature gate / rollback:** Credentials outside Git.
- **Owner approval / decision:** Owner chooses seller, funds/approves registration and verifies publisher identity.
- **Last verified:** 2026-12-16 GitHub `main` / public official sources; hosted and local-only work `UNVERIFIED`.

### APP-001.05 — Build signed Android App Bundle and Play tracks

- **Priority / class / complexity:** P1 · STORE-HARD · **XL**.
- **Verified status:** NOT BUILT on main; hosted/Play UNVERIFIED. **Deployment / migration / activation / physical acceptance:** `UNVERIFIED` unless later independently evidenced.
- **Evidence (code / official guidance):** No `android/`, Gradle, manifest, TWA or Capacitor platform tree; target API rule [G1], signing [G2], 16 KB [G3].
- **Already done:** Current PWA can run in browser but is not an AAB.
- **Exact remaining actions:** Following APP-001.01, build TWA or native Android container, configure package/application ID, assetlinks, Android 16/API 36 target, versionCode, adaptive icons, network safety and smallest-permission manifest; configure Play App Signing/upload key in secure custody; validate release AAB, 16 KB alignment/native libs if any, upload to internal/closed testing track, plan staged production release.
- **Dependencies, shared ownership and affected interfaces:** APP-001.01/.04/.06/.08/.09/.17/.24/.31; INF origins; TST production-equivalent testing.
- **Risk / privacy / security / cost:** Policy rejection, key loss, target SDK/16KB incompatibility, TWA payments/navigation differences.
- **Acceptance / evidence required:** Signed AAB accepted in Play internal/closed track; install/update, links and camera tested physically; target/API and library-size checks green; no privileged data in bundle.
- **Migration / compatibility:** No DB migration by default.
- **Feature gate / rollback:** Store rollout off before sign-off.
- **Owner approval / decision:** Owner approves account, app identity, upload key custody and each Play track/release.
- **Last verified:** 2026-12-16 GitHub `main` / public official sources; hosted and local-only work `UNVERIFIED`.

### APP-001.06 — Reviewer access without personal OTP, production exposure or shared data

- **Priority / class / complexity:** P1 · STORE-HARD · **L**.
- **Verified status:** CURRENT OTP/allowlist BUILT; review access UNVERIFIED. **Deployment / migration / activation / physical acceptance:** `UNVERIFIED` unless later independently evidenced.
- **Evidence (code / official guidance):** `apps/web/src/server/auth/{service,gateway}.ts`, signup allowlist; Apple App Review 2.1 [A1], Google reviewer access [G11].
- **Already done:** Email OTP and PIN paths plus invite-only onboarding exist; staging synthetic review cellars planned in #215.
- **Exact remaining actions:** Design a bounded, revocable synthetic review/demo flow compatible with the selected native binary and Apple/Google access instructions; make all advertised features inspectable without relying on a human forwarding OTP; isolate synthetic accounts from production data or clearly constrained reviewed production account; document read-only reviewer setup, feature flags, expiration and reset; verify no open signup bypass.
- **Dependencies, shared ownership and affected interfaces:** INF-001/002 (#214/#215), TST, APP-001.03/.05/.11, SCN & SOI feature reviewers.
- **Risk / privacy / security / cost:** App Review rejection due to login barrier; credentials or customer data exposed through reviewer access.
- **Acceptance / evidence required:** Apple and Google review teams can reliably enter a demo household, scan (safe sample), inspect 3D/Sommelier and purchase/paywall in sandbox where relevant; user cannot access other households.
- **Migration / compatibility:** Potential migration only if controlled demo auth policy needs one.
- **Feature gate / rollback:** Reviewer gate off/scope-limited outside approved review.
- **Owner approval / decision:** Owner approves synthetic reviewer access, data location, permitted feature scope and submission of instructions to stores.
- **Last verified:** 2026-12-16 GitHub `main` / public official sources; hosted and local-only work `UNVERIFIED`.

### APP-001.07 — Prove App Store minimum functionality and app-quality design

- **Priority / class / complexity:** P1 · STORE-HARD · **L**.
- **Verified status:** WEB UX BUILT; iOS binary/review UNVERIFIED. **Deployment / migration / activation / physical acceptance:** `UNVERIFIED` unless later independently evidenced.
- **Evidence (code / official guidance):** Apple guideline 4.2 and complete review [A1][A17]; 3D/scan/sommelier screens; RED handover and #239.
- **Already done:** CELLR has native-like complex user journeys and 3D, not a marketing microsite. No App Store review result exists.
- **Exact remaining actions:** Produce a device-based app-specific value matrix (fast camera flow, virtual cellar, on-device OCR where applicable, native OS back gesture/keyboard/safe areas, local files/notifications, meaningful offline states); test the chosen shell on real phones; demonstrate no Safari address bar, browser error, empty wrapping screen, broken links or login redirection; provide clear Apple review notes describing functionality.
- **Dependencies, shared ownership and affected interfaces:** APP-001.01/.03/.08/.10; RED-001/002 owns broad UI and premium component redesign; TST owns platform regression.
- **Risk / privacy / security / cost:** Guideline 4.2 rejection if only a website, degraded accessibility, inconsistent UI across themes.
- **Acceptance / evidence required:** Reviewed video/test evidence showing complete non-trivial app functions; product-specific screen map; successful submission/review when authorized.
- **Migration / compatibility:** None required by audit; any new schema needs a new, sequenced migration.
- **Feature gate / rollback:** None; proposed implementation must be off until approved.
- **Owner approval / decision:** Owner approves app scope and native experience tradeoffs; no automatic public submission.
- **Last verified:** 2026-12-16 GitHub `main` / public official sources; hosted and local-only work `UNVERIFIED`.

### APP-001.08 — Normalize camera, photo picker and upload permissions by distribution

- **Priority / class / complexity:** P1 · INTERNAL-GATE · **L**.
- **Verified status:** WEB IMPLEMENTED; NATIVE BEHAVIOUR UNVERIFIED. **Deployment / migration / activation / physical acceptance:** `UNVERIFIED` unless later independently evidenced.
- **Evidence (code / official guidance):** `apps/web/src/features/scan/`, `docs/SCANNING.md`, `docs/sprints/scanner-2/PHOTOGRAPHY-LIFECYCLE.md`, #183 and #232.
- **Already done:** Web `getUserMedia`, image chooser, EXIF removal, crop/OCR, batch scan and fallback exist; prior iPhone permission re-prompt was addressed for a single visit.
- **Exact remaining actions:** Create matrix Safari vs standalone PWA vs WKWebView/Capacitor vs Android TWA/native; request minimum camera/photo access only on action; configure iOS usage strings, Android camera/photo picker without broad gallery permission, correct secure upload MIME/size/EXIF; verify resumed capture, denial/retry, 20-item batch, duplicate photo, background shutdown, rollback and upload failure. Ensure native WebView does not silently bypass permission prompts.
- **Dependencies, shared ownership and affected interfaces:** SCN owns recognition and batch algorithms; APP only native integration/physical acceptance; #183 M2; WIN image rights.
- **Risk / privacy / security / cost:** Repeated permission prompts, privacy complaints, uploads lost, battery drain, 3D images missing; potential AP/Google rejection.
- **Acceptance / evidence required:** Clean install iOS+Android device tests for allowed/denied/limited media, image upload and cancellation, correct permission text, no accidental broad permissions or hidden live camera.
- **Migration / compatibility:** No migration expected; scanner migration 0064/other activation tracked SCN.
- **Feature gate / rollback:** Native capability access only after user action.
- **Owner approval / decision:** Owner approves native permission UX and any native plugin; no paid AI device tests without separate cost GO.
- **Last verified:** 2026-12-16 GitHub `main` / public official sources; hosted and local-only work `UNVERIFIED`.

### APP-001.09 — Choose native push, notification routing and deep links

- **Priority / class / complexity:** P1 · INTERNAL-GATE · **L**.
- **Verified status:** WEB PUSH BUILT; NATIVE INTEGRATIONS UNVERIFIED. **Deployment / migration / activation / physical acceptance:** `UNVERIFIED` unless later independently evidenced.
- **Evidence (code / official guidance):** `apps/web/src/server/push/service.ts`, `/api/v1/push`, Web Push/VAPID, cron; Apple APNs [A15], Android 13+ [G12], universal links [A18], app links [G13].
- **Already done:** Drink reminders exist as Web Push in PWA, requiring device subscription and hosted config.
- **Exact remaining actions:** For each chosen distribution, decide whether to reuse web push (TWA/web) or implement APNs/FCM bridge, device token lifecycle, notification categories and route handling; configure associated domains/AASA and Digital Asset Links; verify invitation/share/deep-link navigation, cold-start and revoked permissions, logout and unsubscribed devices; do not promise native push before it works.
- **Dependencies, shared ownership and affected interfaces:** APP-001.01/.03/.05/.08/.23/.24; SC3/RED for 3D targets; INF DNS/hosting; TST physical tests.
- **Risk / privacy / security / cost:** Broken reminders, stale/foreign push after account switch, exposed private data in notification content, bounced links.
- **Acceptance / evidence required:** Two real devices per platform receive/disable/remove a reminder with correct household identity; all supported deep links fall back safely to web; no unauthorised sensitive push payload.
- **Migration / compatibility:** New device-token schema only if required; migration coordinator manages.
- **Feature gate / rollback:** Push defaults opt-in; production push activation separately approved.
- **Owner approval / decision:** Owner decides push scope vs MVP deferral, APNs/FCM provider, whether to notify marketing vs functional reminders.
- **Last verified:** 2026-12-16 GitHub `main` / public official sources; hosted and local-only work `UNVERIFIED`.

### APP-001.10 — Define offline, reconnect, cache and background lifecycle contract

- **Priority / class / complexity:** P1 · INTERNAL-GATE · **M**.
- **Verified status:** PWA OFFLINE FALLBACK BUILT; STORE LIFECYCLE UNVERIFIED. **Deployment / migration / activation / physical acceptance:** `UNVERIFIED` unless later independently evidenced.
- **Evidence (code / official guidance):** `apps/web/public/offline.html`, service worker, `docs/BETA-CHECKLIST.md` and `docs/SCANNING.md`.
- **Already done:** Offline fallback and some scanner queue retention exist; no proven full offline transactional sync.
- **Exact remaining actions:** Document precise offline support (cached shell versus no offline cellar mutations); test airplane mode during login, scan, batch, save, payment, account deletion, app update, deep link and recovery; prevent half-saved bottles/duplicate additions; show state of retained local photos; preserve security on logout/account switch; ensure background pauses/cancels costly tasks and no insecure caching.
- **Dependencies, shared ownership and affected interfaces:** SCN scan queue, INF cache/security, TST real-device suite; APP-001.01/.08/.23/.24.
- **Risk / privacy / security / cost:** Data loss, stale private contents on shared device, duplicate AI charges or purchases, store low-quality perception.
- **Acceptance / evidence required:** Acceptance matrix signed with expected offline/reconnect outcomes; no false offline claims; user-visible fail-and-retry with idempotent storage after reconnect.
- **Migration / compatibility:** None required by audit; any new schema needs a new, sequenced migration.
- **Feature gate / rollback:** None; proposed implementation must be off until approved.
- **Owner approval / decision:** Owner approves offline MVP boundary and whether offline-first storage is deferred.
- **Last verified:** 2026-12-16 GitHub `main` / public official sources; hosted and local-only work `UNVERIFIED`.

### APP-001.11 — Prove OTP, SMTP deliverability, auth abuse limits and provider readiness

- **Priority / class / complexity:** P1 · INTERNAL-GATE · **L**.
- **Verified status:** AUTH CODE ON_MAIN; HOSTED SMTP UNVERIFIED. **Deployment / migration / activation / physical acceptance:** `UNVERIFIED` unless later independently evidenced.
- **Evidence (code / official guidance):** `server/auth/`, `docs/SETUP.md`, current allowlist; project discussion about 6-vs-8-digit OTP and rate-limit issues.
- **Already done:** Supabase email OTP, optional PIN and signup gate are built; historical troubleshooting changed templates/SMTP but was not rechecked live.
- **Exact remaining actions:** Host-owned read-only SMTP/TLS/SPF/DKIM/DMARC and rate-limit verification; test 6/8-character UI/server compatibility with actual Supabase settings, resend/cooldowns, multiple new users and real providers, email bounce/abuse, lockout, expired OTP, background switching, sign-out/in across PWA/native; verify staging vs production SMTP separation and URL/cookie policies; document auth/recovery support.
- **Dependencies, shared ownership and affected interfaces:** INF-002 staging, APP-001.03/.05/.06/.12; TST; email provider owner.
- **Risk / privacy / security / cost:** Users cannot register; mail loops; quota exhaustion under modest growth; reviewer rejection; account enumeration.
- **Acceptance / evidence required:** Controlled real-provider cohort signup/login across iPhone+Android, observed delivery thresholds, abuse testing and owner-held SMTP/rate evidence with no keys exposed.
- **Migration / compatibility:** No schema change unless strictly required.
- **Feature gate / rollback:** Do not open registration or increase quotas without owner GO.
- **Owner approval / decision:** Owner authorises hosting/mail settings and any paid email-volume or OTP policy change.
- **Last verified:** 2026-12-16 GitHub `main` / public official sources; hosted and local-only work `UNVERIFIED`.

### APP-001.12 — Harden onboarding, account switching and registration conversion

- **Priority / class / complexity:** P1 · INTERNAL-GATE · **M**.
- **Verified status:** WEB ONBOARDING BUILT; PUBLIC ACCEPTANCE UNVERIFIED. **Deployment / migration / activation / physical acceptance:** `UNVERIFIED` unless later independently evidenced.
- **Evidence (code / official guidance):** `features/account/onboarding-flow.tsx`, profile, `docs/BETA-TESTER-GUIDE.md`, `docs/BETA-CHECKLIST.md`.
- **Already done:** Email code, PIN offer, household creation/join, first-scan CTA and NL/EN screens exist.
- **Exact remaining actions:** Run unassisted first-run tests with 5–8 testers, test new empty account, invited member, household switch, PIN decline/recovery, denied camera, DNT/GPC, accessibility; identify time-to-first-bottle and crashes without inventing target evidence; align product copy and paid-plan promises; add reviewer-specific onboarding only after APP-001.06 approved.
- **Dependencies, shared ownership and affected interfaces:** RED owns broad UX, APP owns store account journey/gate, INF signup; CST owner of paywall and free limits.
- **Risk / privacy / security / cost:** Activation loss, invite loops, wrong household context, skipped consent, app-review dead end.
- **Acceptance / evidence required:** At least one clean phone per platform completes account→household→first bottle without help; beta notes and measured blockers triaged P0/P1.
- **Migration / compatibility:** None required by audit; any new schema needs a new, sequenced migration.
- **Feature gate / rollback:** None; proposed implementation must be off until approved.
- **Owner approval / decision:** Owner approves public signup opening, account defaults and commercial onboarding screen.
- **Last verified:** 2026-12-16 GitHub `main` / public official sources; hosted and local-only work `UNVERIFIED`.

### APP-001.13 — Complete deletion/export and subscriber lifecycle compliance

- **Priority / class / complexity:** P0 · STORE-HARD · **XL**.
- **Verified status:** PARTIAL ON_MAIN; hosted and paid lifecycle UNVERIFIED. **Deployment / migration / activation / physical acceptance:** `UNVERIFIED` unless later independently evidenced.
- **Evidence (code / official guidance):** `server/account/service.ts`, `features/account/delete-account-sheet.tsx`, export APIs, Apple [A3], Google account deletion URL [G8], GDPR [E1].
- **Already done:** In-app irreversible delete confirmation and server Auth deletion exist, plus export. The service blocks sole owners when other members remain; service-role availability is required.
- **Exact remaining actions:** Independently verify delete of sole member, multiple households, last owner with members (owner transfer/clear resolution), photos, submitted contribution points, reviews, feedback, signed-in clients, pending jobs and cached PWA/native data; provide **public web account-deletion request page** for Google; reconcile deletion against active subscriptions, refunds/cancellation and restored backups/ledger; test idempotency, partial failures and user-facing support path.
- **Dependencies, shared ownership and affected interfaces:** BAK-001/002 retention and recovery, INF privacy, APP-001.14/.17/.18/.29; account owner.
- **Risk / privacy / security / cost:** Store rejection, orphaned sensitive data, impossible account deletion, subscription still charging after account removal, legal exposure.
- **Acceptance / evidence required:** In-app initiation + functional web route with identity verification; a paid/free test user can complete documented deletion flows; data inventory and residual lawful exceptions recorded; export works; deletion retries safe.
- **Migration / compatibility:** Potential new migration/cleanup jobs to coordinate after privacy impact review.
- **Feature gate / rollback:** Deletion must remain available to every enrolled user, not be paywalled.
- **Owner approval / decision:** Owner/legal approves account-deletion policy, last-owner transfer/household handling, subscription cancellation instructions and retained records.
- **Last verified:** 2026-12-16 GitHub `main` / public official sources; hosted and local-only work `UNVERIFIED`.

### APP-001.14 — Publish and approve GDPR privacy/terms, contracts and rights handling

- **Priority / class / complexity:** P0 · STORE-HARD · **XL**.
- **Verified status:** POLICY DOCUMENTS NOT FOUND on main; legal compliance UNVERIFIED. **Deployment / migration / activation / physical acceptance:** `UNVERIFIED` unless later independently evidenced.
- **Evidence (code / official guidance):** Complete main tree lacks public privacy/terms pages by relevant names; `docs/BETA-OPERATIONS.md`, `docs/CATALOG.md`, GDPR [E1], AP app guidance [E2].
- **Already done:** Technical RLS, privacy notices for some photo contributions and account controls exist; no verified complete privacy/terms/processor register.
- **Exact remaining actions:** Map personal data and processors (Supabase, Vercel, OpenAI, SMTP, push, analytics, photos, catalogue contributors, payment providers), purposes/legal bases, retention and deletion, cross-border transfers, data access rights, cookie/SDK tracking, breach responses and lawful user content; draft NL/EN publicly accessible privacy policy, terms, support, processor agreements, records of processing, photo licence and age/UGC rules; independent Dutch/EU legal/privacy review before publication.
- **Dependencies, shared ownership and affected interfaces:** INF data security, BAK recovery/retention, RAT UGC, WIN source rights, SOP chat retention, APP-001.13/.15/.17/.20/.27.
- **Risk / privacy / security / cost:** GDPR fines/complaints, insufficient photo reuse consent, misleading privacy labels, unresolved legal entity/trader status.
- **Acceptance / evidence required:** Approved versioned NL/EN privacy/terms URLs reachable without authentication, accurate ROPA/DPA and subprocessor register, retention/rights matrix consistent with code, legal sign-off; changes tracked through review.
- **Migration / compatibility:** New user consent/audit schema only with privacy review and migration queue.
- **Feature gate / rollback:** Do not switch on catalogue learning or new tracking before owner/legal GO.
- **Owner approval / decision:** Owner retains counsel, approves data controller identity, legal bases, retention, privacy notice and commercial terms.
- **Last verified:** 2026-12-16 GitHub `main` / public official sources; hosted and local-only work `UNVERIFIED`.

### APP-001.15 — Complete App Privacy labels, Android Data Safety and manifests/ATT assessment

- **Priority / class / complexity:** P1 · STORE-HARD · **L**.
- **Verified status:** NOT DOCUMENTED/UNVERIFIED (no native binary). **Deployment / migration / activation / physical acceptance:** `UNVERIFIED` unless later independently evidenced.
- **Evidence (code / official guidance):** App Store Privacy Details [A8], SDK/required reason manifest [A9][A10], Google Data Safety [G9], existing web analytics `apps/web/src/lib/analytics.ts`.
- **Already done:** First-party analytics respects DNT/GPC; no native ATT/PrivacyInfo manifest or Play Data Safety submission is visible.
- **Exact remaining actions:** After selecting native SDKs, enumerate data categories, collection vs sharing, tracking and linked-to-user status from _actual_ iOS/Android binary + web backend; generate/apply `PrivacyInfo.xcprivacy` if APIs/SDKs require it and required reasons for covered APIs, verify SDK signatures; assess ATT requirement strictly by Apple tracking definition; complete Apple nutrition labels, Play Data Safety and privacy URLs; compare actual network traffic against declarations after every SDK change.
- **Dependencies, shared ownership and affected interfaces:** APP-001.01/.03/.05/.14, INF/RED SDK inventory, TST app review build; new analytics must not silently expand data collection.
- **Risk / privacy / security / cost:** False store declarations, hidden SDK tracking, Apple rejection, conflict with GDPR legal notice.
- **Acceptance / evidence required:** Completed category-by-category data map with evidence, signed privacy manifest report, App Store/Play declarations and privacy-policy parity, policy reviewer sign-off; no unsupported claim of zero data.
- **Migration / compatibility:** Manifest file(s) native-only, no SQL by default.
- **Feature gate / rollback:** No new SDK analytics without separate approval.
- **Owner approval / decision:** Owner approves data collection/tracking policy and store disclosure submissions.
- **Last verified:** 2026-12-16 GitHub `main` / public official sources; hosted and local-only work `UNVERIFIED`.

### APP-001.16 — Decide launch product, Free/Premium value, price and unit economics

- **Priority / class / complexity:** P1 · INTERNAL-GATE · **L**.
- **Verified status:** UNDECIDED (scanner-only entitlement exists). **Deployment / migration / activation / physical acceptance:** `UNVERIFIED` unless later independently evidenced.
- **Evidence (code / official guidance):** `docs/sprints/scanner-2/ENTITLEMENTS-AND-COSTS.md` says no selling implemented; GitHub #185 and CST-001; product history of personal sommelier + intelligent cellar.
- **Already done:** Scanner has server-side household premium flag, intro batch counters and rate/budget restrictions; AI cost dashboards exist.
- **Exact remaining actions:** Write full feature matrix (Free vs Premium vs trial) for scans, batch, AI profiles, 3D, sommelier conversations, smart cellar, exports, privacy and household sharing; define per-user vs per-household subscription ownership; model variable OpenAI/storage/2D costs, worst-case abuse and gross margin under App Store/Play fees/tax; decide web-only beta vs paid launch, prices/monthly/yearly, trial design and fallback behaviour after downgrade; have CST validate unit economics, not duplicate its cost code.
- **Dependencies, shared ownership and affected interfaces:** CST-001 #185 owns model and usage economics; SCN-001 scan allowance; SOP Premium conversations; APP-001.17/.18/.19/.20.
- **Risk / privacy / security / cost:** Unprofitable unlimited AI, household entitlement leakage, poor paid value proposition, bait-and-switch at downgrade.
- **Acceptance / evidence required:** Owner-approved plan matrix + cost ceiling with measurable unit costs, published prices and fair upgrade/downgrade rules; independent billing architecture can implement it without guessing.
- **Migration / compatibility:** Potential plan-model migration under central queue once approved.
- **Feature gate / rollback:** All Premium enforcement remains off until pricing/limits approved.
- **Owner approval / decision:** Owner decides prices, tiers, household vs individual, trials, geographical rollout and whether launch is free-only.
- **Last verified:** 2026-12-16 GitHub `main` / public official sources; hosted and local-only work `UNVERIFIED`.

### APP-001.17 — Implement store-compliant paid subscriptions and purchase recovery

- **Priority / class / complexity:** P1 · STORE-HARD (conditional on paid digital launch) · **XL**.
- **Verified status:** NOT BUILT; external merchant state UNVERIFIED. **Deployment / migration / activation / physical acceptance:** `UNVERIFIED` unless later independently evidenced.
- **Evidence (code / official guidance):** No StoreKit, Google Play Billing, Stripe/RevenueCat or receipt validators in main tree; Apple digital IAP [A1][A11], Google policy [G6], lifecycle [G7], TWA billing [G10].
- **Already done:** The web application does not currently sell plans. Existing scan `premium` is manually database-assigned, not a payment.
- **Exact remaining actions:** After price/platform decision, create product IDs and sandbox offers in store consoles; implement StoreKit 2 and Android Billing/TWA Digital Goods variant, server-side signed purchase verification, idempotent purchases, renewal and cancellation status updates, refunds/revocations, billing grace periods, family/account switching, restore purchases, subscription management links, receipts/transactions without PII; test sandbox events and cross-platform purchase conflicts; document EU alternative-payment rules separately before considering them.
- **Dependencies, shared ownership and affected interfaces:** APP-001.01/.02/.03/.04/.05/.16/.18/.19/.13; CST unit economics; INF webhook security; migrations under coordinator.
- **Risk / privacy / security / cost:** App rejection for outside checkout, fraudulent grants, double charge, inability to restore, web purchase mismatch, webhook abuse and revenue leakage.
- **Acceptance / evidence required:** End-to-end sandbox purchase/renewal/refund/restore/cancel/expired/fraud tests across iOS and Android; server verified entitlements updated promptly; disclosures, prices and policy-compliant purchase UI approved.
- **Migration / compatibility:** Likely new purchase/event tables + migrations; coordinate after 0064–0069 queue, no out-of-order SQL.
- **Feature gate / rollback:** Payment subsystem remains disabled until separate production GO.
- **Owner approval / decision:** Owner selects merchant, IAP vs legally permitted alternatives, pricing, territories, tax and monthly operating budget; authorises sandbox and production credentials separately.
- **Last verified:** 2026-12-16 GitHub `main` / public official sources; hosted and local-only work `UNVERIFIED`.

### APP-001.18 — Create canonical server-enforced entitlements across devices and households

- **Priority / class / complexity:** P1 · INTERNAL-GATE (conditional on paid tiers) · **XL**.
- **Verified status:** SCANNER-ONLY PARTIAL ON_MAIN; GENERAL PREMIUM NOT BUILT. **Deployment / migration / activation / physical acceptance:** `UNVERIFIED` unless later independently evidenced.
- **Evidence (code / official guidance):** `packages/domain/src/scan-plan.ts`, scan session RPCs and `docs/sprints/scanner-2/ENTITLEMENTS-AND-COSTS.md`.
- **Already done:** One server-enforced scanner `premium` flag and intro batches exist; no universal account/household subscription ledger or entitlement API.
- **Exact remaining actions:** Design central entitlement read model reconciling purchases, promotions, free use, trial, fraud flags and manual support grants; enforce authoritative permissions in all paid API routes (not merely UI): scan, Premium sommelier, smart cellar, future 2D generation; implement household/user mapping, conflict/ownership transfer, upgrade/downgrade and existing pilot grandfathering; add admin audit trail and limits, ensure no long-lived client token can upgrade itself; verify when billing data unavailable the safest feature outcome.
- **Dependencies, shared ownership and affected interfaces:** CST-001 plan/costs, APP-001.16/.17/.19/.20, SCN session flags, SOP conversation gate; architecture registry, Supabase migrations.
- **Risk / privacy / security / cost:** Free users taking paid AI, payment without access, duplicate credits, wrong-household premium, cost explosion.
- **Acceptance / evidence required:** Parallel-user and household RLS tests, trusted server enforcement, idempotent updates, graceful expiry, support grants with audit, no entitlement granted by client-only state.
- **Migration / compatibility:** New additive entitlement tables/RPCs likely; migration owner controls ordering.
- **Feature gate / rollback:** Feature gates fail closed for premium-only capabilities; existing free baseline maintained until approved.
- **Owner approval / decision:** Owner approves plan subject, sharing policy, grandfathering and fallback for payment verification outages.
- **Last verified:** 2026-12-16 GitHub `main` / public official sources; hosted and local-only work `UNVERIFIED`.

### APP-001.19 — Design seven-day all-features trial without surprise charges

- **Priority / class / complexity:** P2 · DESIRED (conditional on monetisation) · **M**.
- **Verified status:** HISTORICAL IDEA; NOT BUILT. **Deployment / migration / activation / physical acceptance:** `UNVERIFIED` unless later independently evidenced.
- **Evidence (code / official guidance):** Owner conversation: 7 days full feature access, then Free or paid; Apple introductory offers [A11], Google subscription offers [G7].
- **Already done:** Intro scan-batch allowance is documented but is not a time-based seven-day global trial.
- **Exact remaining actions:** Decide whether this is a no-payment seven-day promotional feature grant (automatically downgrades) or a store subscription free trial (may require payment method and renew); define eligibility, start moment, multiple accounts/devices/households, disclosure, reminders, grace period, anti-abuse and cost caps; implement time-based server grant in APP-001.18 only after approval; A/B test in closed beta, not production by default.
- **Dependencies, shared ownership and affected interfaces:** APP-001.16/.17/.18, CST usage caps, SOP Premium chat retention and SCN photo quotas.
- **Risk / privacy / security / cost:** Accidental auto-renewal, incorrect marketing, bot-created trial cost, unclear household scope.
- **Acceptance / evidence required:** Opt-in copy discloses trial length, billing/no-billing and transition; device time manipulation cannot extend trial; expiry/downgrade and refund/restore tests green.
- **Migration / compatibility:** Trial grant tables only with entitlements migration.
- **Feature gate / rollback:** Trial switch off until pricing/abuse tests accepted.
- **Owner approval / decision:** Owner decides whether to offer, whether payment method required, duration, cancellation rules and max AI spend per trial.
- **Last verified:** 2026-12-16 GitHub `main` / public official sources; hosted and local-only work `UNVERIFIED`.

### APP-001.20 — Evaluate one-extra-Premium-day per usable bottle-photo contribution

- **Priority / class / complexity:** P2 · OPTIONAL COMMERCIAL · **L**.
- **Verified status:** HISTORICAL IDEA; POINTS ON_MAIN; DAYS NOT BUILT. **Deployment / migration / activation / physical acceptance:** `UNVERIFIED` unless later independently evidenced.
- **Evidence (code / official guidance):** Owner conversation; `/api/v1/me/points`, `docs/sprints/scanner-2/PHOTOGRAPHY-LIFECYCLE.md`, `20261110000033_bottle_photo_contribution_status.sql`, `20261211000061_bottle_photo_roles.sql`.
- **Already done:** User can submit 1–3 whole-bottle photographs; moderation, status and **+10 points** reward exist. No approved Premium day conversion or payment extension was found.
- **Exact remaining actions:** Write separate business/legal assessment: explicit photo reuse licence (including training/2D generation/public sharing, withdrawal, copyright and minors), deterministic quality/acceptance rules, duplicate and coordinated-fraud controls, one reward per eligible confirmed contribution, revocation on abuse, point-to-day exchange, monthly cap, region restrictions and user transparency; decide whether grants extend CELLR feature entitlement only or store-billed renewal (never silently change store subscription state); prototype reversible grant event in ledger after APP-001.18, integrate with admin photo approval and deletion/restore.
- **Dependencies, shared ownership and affected interfaces:** APP-001.14/.16/.18/.19, SCN photography, WIN catalogue, RAT community rights, CST cost caps, BAK privacy ledger.
- **Risk / privacy / security / cost:** Abuse/spam and poor photos, license disputes, app-store billing confusion, indeterminate deferred liabilities, expensive AI illustration load.
- **Acceptance / evidence required:** Written owner+legal+store-policy GO, signed consent rules, no bonus for duplicate/rejected photos, idempotent audit and recoverable credits, caps with cost simulation, clear expiration UI.
- **Migration / compatibility:** Additive grant/award ledger after architecture review; never reinterpret old points without approval.
- **Feature gate / rollback:** Default off. No automatic financial entitlement changes.
- **Owner approval / decision:** Owner explicitly approves or rejects reward scheme, max days, photo rights, review process, credit valuation and whether trial credits may stack.
- **Last verified:** 2026-12-16 GitHub `main` / public official sources; hosted and local-only work `UNVERIFIED`.

### APP-001.21 — Prepare Apple/Play metadata, in-app screenshots and localized storefront

- **Priority / class / complexity:** P1 · STORE-HARD · **L**.
- **Verified status:** BRANDING ASSETS BUILT; STORE LISTING NOT VERIFIED. **Deployment / migration / activation / physical acceptance:** `UNVERIFIED` unless later independently evidenced.
- **Evidence (code / official guidance):** `brand/cellr-logo.png`, PWA icons and splash; Apple screenshot guidance [A16], Google listing specs [G14].
- **Already done:** CELLR identity supports Maison/Noir and NL/EN, but no verified App Store/Play listing/asset package on main.
- **Exact remaining actions:** Choose final public name, subtitle, category, keywords, short/long descriptions, promo text, release notes, privacy/support URLs and help page; produce actual signed-app screenshots of first-bottle scan, 3D cellar, taste-aware sommelier, metrics and honest Free/Premium paywall; localise NL/EN and actual territories; ensure store media represent live accessible features rather than mock screens; check iPhone/iPad and Play graphic dimensions; prepare support/review screenshots and attribution.
- **Dependencies, shared ownership and affected interfaces:** RED-001/002 owns broad UI and assets; APP owns store metadata/review; WIN/RAT photo and rating licences; APP-001.14/.16/.22.
- **Risk / privacy / security / cost:** Rejected misleading screenshots, infringement of competitor imagery, inconsistent branding, weak conversion, wrong store age/category.
- **Acceptance / evidence required:** Platform-specific asset ZIP/checklist and copy review approved, screenshots generated from actual build and matched to current released feature flags, live support/privacy links; no personal photos without permission.
- **Migration / compatibility:** No migration.
- **Feature gate / rollback:** Metadata publication only with release GO.
- **Owner approval / decision:** Owner approves name/brand usage, screenshots, claimed Premium features, marketing copy, launch languages and territories.
- **Last verified:** 2026-12-16 GitHub `main` / public official sources; hosted and local-only work `UNVERIFIED`.

### APP-001.22 — Set age ratings, target audience, wine context and store compliance declarations

- **Priority / class / complexity:** P1 · STORE-HARD · **M**.
- **Verified status:** UNVERIFIED STORE DECLARATIONS. **Deployment / migration / activation / physical acceptance:** `UNVERIFIED` unless later independently evidenced.
- **Evidence (code / official guidance):** Apple updated age questions [A14], Google IARC [G15]; catalogue/community content and wine recommendations in repo.
- **Already done:** Wine app supports personal collection, food pairing and potentially reviews; no verified direct alcohol checkout exists.
- **Exact remaining actions:** Complete Apple and Play age rating questionnaires truthfully including alcohol/wine themes, user-generated content/reporting, chat content, community and commerce (if future wine sales); decide intended adult audience and local minors/privacy constraints; verify wine advice is not falsely represented as regulated alcohol retail and that moderation/reporting policies match RAT; review export compliance and EU DSA trader details.
- **Dependencies, shared ownership and affected interfaces:** RAT UGC and moderation, WIN licensed sources, APP-001.02/.04/.14/.21; product owner.
- **Risk / privacy / security / cost:** Inaccurate rating, EU listing suspension, app targeting minors inconsistently, unlicensed alcohol sale claims.
- **Acceptance / evidence required:** Completed and reviewed age/questionnaire declarations, target-audience positioning, geographic availability and compliance documents consistent with actual app behaviour.
- **Migration / compatibility:** No migration by default.
- **Feature gate / rollback:** Any wine commerce feature separate approval.
- **Owner approval / decision:** Owner/legal decides launch audience, markets and whether any alcohol sales will ever occur.
- **Last verified:** 2026-12-16 GitHub `main` / public official sources; hosted and local-only work `UNVERIFIED`.

### APP-001.23 — Pass physical iOS acceptance matrix on actual build

- **Priority / class / complexity:** P1 · INTERNAL-GATE · **L**.
- **Verified status:** PLAYWRIGHT TESTS EXIST; PHYSICAL STORE BUILD UNVERIFIED. **Deployment / migration / activation / physical acceptance:** `UNVERIFIED` unless later independently evidenced.
- **Evidence (code / official guidance):** `docs/BETA-CHECKLIST.md`, #183 M2, scanner DEVICE-ACCEPTANCE.md, previous user camera feedback.
- **Already done:** Automated phone-sized E2E and WebKit-like tests exist; user historically tested a preview, but no signed native iOS acceptance evidence exists.
- **Exact remaining actions:** Test two representative actual iPhones (small + modern), latest and one supported prior iOS where feasible: clean install, first OTP, PIN, language, subscriptions, three scan modes, limited camera permissions, photo selection, background, offline/reconnect, WebGL 3D memory, Universal Links, push, deletion/export, VoiceOver, keyboard/safe area, upgrade over prior build, suspended AI queue and low-storage conditions. Capture device/OS/build/result; store private evidence outside repo.
- **Dependencies, shared ownership and affected interfaces:** SCN physical scanner M2 (#183), SC3 3D, RED UX, TST test matrix, APP-001.03/.08/.09/.10/.17/.25/.26.
- **Risk / privacy / security / cost:** Store reviewer reproduces crashes/permission bug, battery heat, broken keyboard or purchase flow.
- **Acceptance / evidence required:** Signed iOS candidate completes all P0/P1 journeys; no unresolved reproducible crash/privacy/data loss; device evidence and owner sign-off attached to private release record.
- **Migration / compatibility:** None.
- **Feature gate / rollback:** No TestFlight/public push or billing without prior gating.
- **Owner approval / decision:** Owner approves device access, test identities, any paid calls, and final iOS release acceptance.
- **Last verified:** 2026-12-16 GitHub `main` / public official sources; hosted and local-only work `UNVERIFIED`.

### APP-001.24 — Pass physical Android acceptance and production eligibility

- **Priority / class / complexity:** P1 · INTERNAL-GATE · **L**.
- **Verified status:** ANDROID DEVICE ACCEPTANCE UNVERIFIED. **Deployment / migration / activation / physical acceptance:** `UNVERIFIED` unless later independently evidenced.
- **Evidence (code / official guidance):** #183 M2, Play closed-test rules [G5], Android device docs [G1][G12][G13].
- **Already done:** PWA is testable in Chrome; Android packaged-binary and Play billing/device acceptance not seen.
- **Exact remaining actions:** Test real low/mid/high Android device set, supported Android versions incl 13/15/16, clean install/update from Play track, camera/gallery permission variations, TWA verification/origin fallback, back-button, deep links, offline reconnect, FCM/web push choice, 3D performance, file uploads, subscriptions, restore purchase, font scaling/TalkBack, account deletion and slow network; complete any required 12-tester/14-day closed test for eligible new personal accounts.
- **Dependencies, shared ownership and affected interfaces:** SCN #183, TST, APP-001.04/.05/.08/.09/.10/.17/.25/.26.
- **Risk / privacy / security / cost:** Play approval delay, browser handoff/cookies, SDK-level compatibility, payment/notification permission failures.
- **Acceptance / evidence required:** Signed tested AAB runs all core journeys without P0/P1, Play eligibility confirmed, owner-held test matrix and store-track evidence recorded.
- **Migration / compatibility:** None.
- **Feature gate / rollback:** Closed-test track before production.
- **Owner approval / decision:** Owner approves devices, closed-test invitees and staged track rollout.
- **Last verified:** 2026-12-16 GitHub `main` / public official sources; hosted and local-only work `UNVERIFIED`.

### APP-001.25 — Validate accessibility in native and web app contexts

- **Priority / class / complexity:** P1 · INTERNAL-GATE · **L**.
- **Verified status:** PARTIAL AUTOMATED TESTS; HUMAN DEVICE ACCEPTANCE UNVERIFIED. **Deployment / migration / activation / physical acceptance:** `UNVERIFIED` unless later independently evidenced.
- **Evidence (code / official guidance):** `@axe-core/playwright`, responsive screens, i18n; RED and TST handovers; Apple 4.2 [A1].
- **Already done:** Accessibility smoke tests exist in web tests; cannot prove VoiceOver or TalkBack behavior.
- **Exact remaining actions:** Audit every core screen and paywall with VoiceOver/TalkBack, Dynamic Type/text scaling, keyboard, contrast, tappable areas, reduced motion, screen reader reading order, charts and 3D accessible equivalents, permission error dialogs, safe-area/zoom, locale toggles; file prioritized issues to RED/SCN/SOI and re-accept signed store builds.
- **Dependencies, shared ownership and affected interfaces:** RED owns design fixes, TST automates, APP owns device/accessibility acceptance; APP-001.23/.24.
- **Risk / privacy / security / cost:** Users blocked from entering bottles/payments or deleting accounts; quality/review risk.
- **Acceptance / evidence required:** No blocking WCAG 2.2 AA failures in core flows (proposed internal standard), documented 3D alternative, screen reader core transaction evidence and owner accepted exceptions.
- **Migration / compatibility:** None.
- **Feature gate / rollback:** Acceptance release gate; not a new marketing feature.
- **Owner approval / decision:** Owner agrees supported accessibility baseline and any deliberate release exceptions.
- **Last verified:** 2026-12-16 GitHub `main` / public official sources; hosted and local-only work `UNVERIFIED`.

### APP-001.26 — Measure startup, WebGL, camera and AI stability/cost on real devices

- **Priority / class / complexity:** P1 · INTERNAL-GATE · **L**.
- **Verified status:** WEB PERF TOOLS BUILT; NATIVE PERF UNVERIFIED. **Deployment / migration / activation / physical acceptance:** `UNVERIFIED` unless later independently evidenced.
- **Evidence (code / official guidance):** `docs/sprints/sprint-d.md`, 3D performance scripts, `docs/METRICS.md`, `apps/web/e2e/perf*`, CST admin costs.
- **Already done:** Existing perf tests and 3D experiments under software WebGL were documented; those do not represent iPhone GPU performance.
- **Exact remaining actions:** Set agreed budgets for cold-start, input responsiveness, dropped frames, peak memory/OOM, battery/heat, upload latency, scan failure, web LLM latency, app resume and API stability on target devices; use WebKit/Android profilers and simulated slow network; ensure no paid AI bursts outside budget; coordinate fixes with SC3/SCN/SOI/RED, record post-release SLO monitoring.
- **Dependencies, shared ownership and affected interfaces:** SC3 owns 3D fix, SCN scanner queue, TST perf gate, CST cost, APP signs device acceptance.
- **Risk / privacy / security / cost:** Poor store reviews, app termination, UI freezing, unexpectedly high inference cost.
- **Acceptance / evidence required:** Baseline with device IDs and repeatable measurements, explicit budgets approved, no P1 perf regression on release candidate, health probe owners assigned.
- **Migration / compatibility:** None by default.
- **Feature gate / rollback:** Performance changes after measured diagnosis only.
- **Owner approval / decision:** Owner approves measurable SLO/performance budget and any paid benchmark credits.
- **Last verified:** 2026-12-16 GitHub `main` / public official sources; hosted and local-only work `UNVERIFIED`.

### APP-001.27 — Make commercial support, community moderation and complaints operational

- **Priority / class / complexity:** P1 · INTERNAL-GATE · **M**.
- **Verified status:** BETA FEEDBACK BUILT; COMMERCIAL SERVICE UNVERIFIED. **Deployment / migration / activation / physical acceptance:** `UNVERIFIED` unless later independently evidenced.
- **Evidence (code / official guidance):** `docs/BETA-OPERATIONS.md`, `/api/v1/feedback`, `/admin/feedback`, community/report routes; RAT handover.
- **Already done:** Explicit beta feedback and admin inbox exist; moderation and open community milestones are separately gated.
- **Exact remaining actions:** Create public support/help contact URL/email with response ownership, refund/billing help and deletion support; define P0/P1 triage, multilingual FAQ on scanner/OTP/PWA/native, public status or outage messaging, moderation and report/appeal paths for reviews, review-response policy, retention/copyright complaint handling; rehearse receiving a complaint without leaking private user data.
- **Dependencies, shared ownership and affected interfaces:** RAT owns UGC moderation gates, WIN rights, BAK privacy deletion, APP billing support, INF abuse/security.
- **Risk / privacy / security / cost:** Unanswered billing complaints, UGC abuse, app-store policy failure, GDPR access request neglected.
- **Acceptance / evidence required:** Public reachable support URL and working contact process; privacy/billing escalation owners and response SLAs; moderation policy tested when community live.
- **Migration / compatibility:** No new schema unless support tracking separately approved.
- **Feature gate / rollback:** Community activation remains gated.
- **Owner approval / decision:** Owner selects support channel, contact language, moderation and escalation staffing; activate community only via RAT owner approval.
- **Last verified:** 2026-12-16 GitHub `main` / public official sources; hosted and local-only work `UNVERIFIED`.

### APP-001.28 — Add release-grade observability and incident-response ownership

- **Priority / class / complexity:** P1 · INTERNAL-GATE · **L**.
- **Verified status:** SYSTEM HEALTH BUILT; HOSTED PROBES UNVERIFIED. **Deployment / migration / activation / physical acceptance:** `UNVERIFIED` unless later independently evidenced.
- **Evidence (code / official guidance):** `apps/web/src/server/system/registry.ts`, `/admin/system`, `docs/METRICS.md`, #184 CI/deploy probes, CST-002.
- **Already done:** App already has system/health registry, AI usage, activity and cost metrics; CI/deploy probe hookup and hosted notifications unresolved in #184.
- **Exact remaining actions:** Define app crash and API error capture with redaction, app-version/build correlations, incident classifications, on-call contact, external health probes, alerting for auth/AI/Storage/entitlement failures, user reports, rollback runbook and data breach decision tree; practice synthetic incidents; only collect what privacy policy covers and ensure DNT/GPC respected for optional analytics.
- **Dependencies, shared ownership and affected interfaces:** CST owns architecture/health/cost probes; INF infra security; TST CI; APP owns consumer support-facing incident SLA.
- **Risk / privacy / security / cost:** Silent failure, security data leaked into logs, billing outage undetected, missed breach notification window.
- **Acceptance / evidence required:** Observed alert reaches owner for agreed synthetic failure, incident commander/runbook/rollback drill, redacted log and privacy notice review, AI spend alert with threshold.
- **Migration / compatibility:** Schema only if genuinely necessary; secrets never in public registry.
- **Feature gate / rollback:** Alert integrations owner-gated; no sensitive telemetry by default.
- **Owner approval / decision:** Owner approves incident severity, response staffing, data in monitoring tools, vendors and budgets.
- **Last verified:** 2026-12-16 GitHub `main` / public official sources; hosted and local-only work `UNVERIFIED`.

### APP-001.29 — Obtain independently verified database + Storage backup/restore gates

- **Priority / class / complexity:** P0 · INTERNAL-GATE · **L**.
- **Verified status:** LOCAL TOOLS BUILT; HOSTED RECOVERY UNVERIFIED / #161 OPEN. **Deployment / migration / activation / physical acceptance:** `UNVERIFIED` unless later independently evidenced.
- **Evidence (code / official guidance):** `docs/BACKUP-RECOVERY.md`, `docs/MIGRATIONS.md`, issue #161 (B1.2–B1.5 + hosted rehearsal), BAK-001/002.
- **Already done:** Storage backup tools, encrypted archive process and local synthetic restore tests are documented; issue #161 remains open; current production Storage/hosted restore proof not available.
- **Exact remaining actions:** Do **not** implement in APP: require BAK evidence for verified encrypted Storage archive (incl photo object parity), database logical export with checksums, isolated restore including Auth/Storage/Cron and matching migration history, measured RTO/RPO, retention/erasure conflict and privacy-ledger replay if activated; APP records only abstract GO/NO-GO and dependent binary release gate.
- **Dependencies, shared ownership and affected interfaces:** BAK-001 #161, BAK-002 #208, INF staging isolation and migration queue; APP-001.13/.14/.30/.31.
- **Risk / privacy / security / cost:** Irrecoverable customer photos and bottles, wrongful deletion reversal after restore, data retention exposure.
- **Acceptance / evidence required:** BAK issues closed on independent evidence or explicitly risk accepted by owner with signed scope; no public monetized launch without documented recoverability and recovery rehearsal.
- **Migration / compatibility:** BAK controls migrations/ledger; APP adds none.
- **Feature gate / rollback:** Feature activation dependent on BAK owner gates.
- **Owner approval / decision:** Owner authorises hosted restore cost/test project, backup retention, encryption custody and release gate; APP does not run it.
- **Last verified:** 2026-12-16 GitHub `main` / public official sources; hosted and local-only work `UNVERIFIED`.

### APP-001.30 — Resolve preview isolation, migration queue and hosted security gates

- **Priority / class / complexity:** P0 · INTERNAL-GATE · **XL**.
- **Verified status:** OPEN PR/ISSUES; HOSTED STATE UNVERIFIED. **Deployment / migration / activation / physical acceptance:** `UNVERIFIED` unless later independently evidenced.
- **Evidence (code / official guidance):** INF-001/002/003, #184, #214, #215; `docs/ultra-sprint/MIGRATION-QUEUE.md` versions 0064–0069.
- **Already done:** `main` contains migration 0065; branch PR #198 contains 0064, later shared racks and premium conversations are not yet integrated. Previous read-only hosted statements were time-specific and not reverified here.
- **Exact remaining actions:** Have INF prove general preview cannot reach production secrets/data and synthetic staging reviewers work; have INF independently assess untracked hosted DB function and public API grants; have migration coordinator pin exact current staging/production migration histories, dry-run 0064 onward, check immutability and rollback, sequence SCN→SC3→BAK/SOP as approved; APP only records release-impact and refuses public GO while mandatory gates fail.
- **Dependencies, shared ownership and affected interfaces:** INF-001/002/003, SCN-001, SC3-001/002, BAK-002, SOP-001, TST CI; centralized migration owner.
- **Risk / privacy / security / cost:** Production data shown in preview, schema mismatch, privacy disclosure from Shared Racks, irrecoverable change, compromised reviewer credentials.
- **Acceptance / evidence required:** Owner-held evidence that preview isolation and staging work, untracked function classified/remediated, staging/prod migration matrix and API/RLS report verified with approvals; no unacknowledged high-risk discrepancy.
- **Migration / compatibility:** Version queue 0064,0065,0066,0067,0068,0069 proposed; never `--include-all` or edit old migrations.
- **Feature gate / rollback:** Public gate blocked until INF/BAK/TST signed evidence.
- **Owner approval / decision:** Owner separately authorises each credential/environment change, schema migration, merge, activation and security risk acceptance.
- **Last verified:** 2026-12-16 GitHub `main` / public official sources; hosted and local-only work `UNVERIFIED`.

### APP-001.31 — Establish reproducible signed release, store submission, rollout and rollback

- **Priority / class / complexity:** P1 · INTERNAL-GATE / STORE-HARD build prerequisite · **XL**.
- **Verified status:** WEB CI PRESENT; STORE DELIVERY NOT BUILT. **Deployment / migration / activation / physical acceptance:** `UNVERIFIED` unless later independently evidenced.
- **Evidence (code / official guidance):** `.github/workflows/`, `CLAUDE.md`, `docs/ultra-sprint/RELEASE-READINESS.md`, Google app signing [G2], Apple upload [A4].
- **Already done:** PR CI tests and Vercel release workflow exist; no native store release pipeline/config in tree.
- **Exact remaining actions:** Specify commit→build→sign→artifact fingerprint→TestFlight/Play internal→review→staged public track→monitor→rollback sequence; protect signing material and API tokens, ensure deterministic dependency lock, SBOM/security scan, release notes and entitlement build flags, pin version/build numbers and server compatibility; define store phased release/hold, stop rules, previous binary availability vs Vercel web rollback and web/native API backwards compatibility; run dry release and rollback simulation.
- **Dependencies, shared ownership and affected interfaces:** TST owns general CI/WebKit quality, INF secret isolation, BAK restore, APP native packaging and storefront; coordinator release owner.
- **Risk / privacy / security / cost:** Store build points to wrong environment, credentials leaked, old binaries crash against new schema, inability to stop failed releases.
- **Acceptance / evidence required:** Immutable signed artifact with hash/commit/environment, approved store review credentials, reproducible pipeline/runbook, staged rollout test and observed rollback path, compatibility tests against previous store binary.
- **Migration / compatibility:** No SQL by default; schema changes require version compatibility gates.
- **Feature gate / rollback:** Release track switch and public rollout owner-gated.
- **Owner approval / decision:** Owner approves signing custody, submission automation, country/rollout percentages and every store release separately.
- **Last verified:** 2026-12-16 GitHub `main` / public official sources; hosted and local-only work `UNVERIFIED`.

### APP-001.32 — Clear rights, catalogue/photo reuse, AI and community publication gates

- **Priority / class / complexity:** P1 · INTERNAL-GATE / STORE-HARD content policy where applicable · **L**.
- **Verified status:** PARTIAL ON_MAIN; public rights/activation UNVERIFIED. **Deployment / migration / activation / physical acceptance:** `UNVERIFIED` unless later independently evidenced.
- **Evidence (code / official guidance):** `docs/CATALOG.md`, `docs/sprints/ratings/ACTIVATION.md`, #204, #203, RAT-001/002, WIN-001; `docs/sprints/scanner-2/PHOTOGRAPHY-LIFECYCLE.md`.
- **Already done:** Catalogue rights/provider lifecycle, rating aggregates, contributor photos, UGC reviews/report workflows and manual moderation exist; open flags, rights constraints and hosted activation are not reverified.
- **Exact remaining actions:** Require WIN/RAT to supply rights ledger for X-Wines records, ratings, images, labels and model-generated illustrations, opt-in/out for catalogue learning and public posting, attribution, UGC moderation and reporting; prohibit copying Vivino ratings/imagery without permission; implement safe takedown/copyright claim procedure and appropriate AI-inaccuracy disclaimer; APP reviews consumer legal copy/metadata and accepts production rollout evidence, does not alter catalogue or moderation engine.
- **Dependencies, shared ownership and affected interfaces:** WIN-001, RAT-001/002, SCN photo consent, APP-001.14/.20/.21/.22/.27, owner legal review.
- **Risk / privacy / security / cost:** Copyright/licence violation, defamatory UGC, misleading aggregate scores, trademark confusion, unauthorised reuse of contributor images.
- **Acceptance / evidence required:** Approved rights-per-source and content-type matrix; source/credit pages match license; moderation/report and takedown work; closed features not claimed in listing; all public release flags separately authorised.
- **Migration / compatibility:** WIN/RAT migrations and flags only via central queue.
- **Feature gate / rollback:** Catalogue/review features stay gated until consent, moderation and rights gates pass.
- **Owner approval / decision:** Owner/legal approves every data provider licence, user photo licence, community activation and country-specific marketing claims.
- **Last verified:** 2026-12-16 GitHub `main` / public official sources; hosted and local-only work `UNVERIFIED`.

<!-- GENERATED_COUNT: 32 child tasks; P0=4, P1=26, P2=2, P3=0 -->

## 6. Reconciliation, dependencies and duplicate avoidance

### 6.1 Source-of-truth discrepancies and release status

1. **Baseline drift:** the initial Ultra Sprint README/master backlog was seeded from `main` `f776f7a...`; the **current inspected `main`** is `96fdd2775de96e7eb3ce82c7e986ead67e4d3132` (merge #230, 2026-12-16). Rebase this handover's conclusions to the integration coordinator's final pinned base; no work may use the older seed as if current.
2. **APP placeholder is still `PENDING` on main.** The present file is an independent supplemental `SUBMITTED` document. Since GitHub writes are unavailable, it is **not** submitted as a repository PR and does **not** replace `docs/ultra-sprint/handovers/appstore-readiness.md`. Coordinator must adopt/reconcile it before marking APP `VALIDATED`.
3. **Ultra Sprint handovers #231–239 are open GitHub pull requests**, not validated or merged central facts. Their PR bodies state `SUBMITTED`; their content should be reconciled in branch before any final backlog or APP sequencing decisions. #231 and #237 overlap Wine Intelligence/ratings; #234/#235 are Sommelier supplements; #236/#238 contain different backup/ledger coverage. Do not lose or deduplicate by PR title alone.
4. **Scanner premium is not commercial Premium.** `docs/sprints/scanner-2/ENTITLEMENTS-AND-COSTS.md` says there is **no plan sale in code** and `premium` is manually set at household level by privileged SQL. `CELLR_BULK_SCAN` defaults `open` and intro batches are not a seven-day free trial. This document does not approve any paid tier, nor does the earlier user's trial idea.
5. **Photo points are not Premium days.** A contribution status/points ledger and admin review exist (e.g. `apps/web/src/app/api/v1/me/points/route.ts`); no one-for-one extension of a paid trial was verified. The photo-retention proposal in `PHOTOGRAPHY-LIFECYCLE.md` is **off by default** and underlying migration/hosted state unknown.
6. **Migration queue discrepancy:** `main` contains 0065 whereas 0064 is still proposed in #198 (plus #199 follow-up); 0066–0069 are other workstreams' candidate releases. GitHub docs claim 0001–0063 previously deployed on hosted environments, but **this APP session did not independently read the hosted migration history**. State `UNVERIFIED` here rather than repeating an old timestamp as live evidence.
7. **Privacy/security runtime discrepancy:** issue #184 lists preview production-data exposure, staging auth, hosted database function review and WebKit CI/delivery probes as public-launch blockers. PR #214 contains a proposed isolation fix and #215 proposes synthetic review data; neither merge nor hosted isolation was proven in this audit. User/project session statements about successful local preview runs are **not** an external security attestation.
8. **Backup discrepancy:** legacy `docs/BETA-OPERATIONS.md` includes a dated backup plan; `docs/BACKUP-RECOVERY.md` documents local testing but not a verified hosted rehearsal. #161 remains open. Do not treat a dated plan or Supabase daily Postgres backup as an object-level photo backup.
9. **Scanner device acceptance:** #183 M1 (automatic AI profile work may stop when iOS backgrounds the app) and M2 (real iOS/Android, placement and 3D acceptance) are open. Those are acceptance dependencies, not new APP scanner implementation tasks. M1 was labelled a public-launch blocker; #183 L1/L3/L4 remain lower priority and L2 is marked complete.
10. **Community, catalogue and conversations:** open activation and staged PRs are not necessarily `DEPLOYED`/`ACTIVATED`. In particular Sommelier Premium #225–#229 (migration 0069, retention decisions) is not presumed live; do not make a public listing promise about multi-conversations until SOP signs it off. External wine ratings rights/attribution and review moderation are controlled by WIN/RAT activation runbooks, not an APP product text decision.
11. **Store requirements are route-specific:** Android API 36 is the checked standard Play new-app target rule; an iOS PWA alone has no native Xcode upload; Android TWA is not an entitlement to sell subscriptions without Play billing integration. EU alternative-payment terms changed in October 2026 [A12]. Verify current country and account policies again immediately before merchant integration and submission.
12. **Age/targeting is undecided.** Wine cellar management is not proof of selling alcohol, nor proof that CELLR should be classified as a children's app or as 18+. Use actual content plus regional store questionnaire answers and legal advice; don't invent a store age rating.

### 6.2 Preventing duplicate work with handovers / PRs #231–239

| Existing handover PR                                   | Stated material / overlap with APP                                               | Primary implementation owner; APP action only                                        |
| ------------------------------------------------------ | -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| [#231](https://github.com/Blockionaire/CELLR/pull/231) | Supplemental WIN release project, licence/source rights, scanner/catalogue gates | WIN/RAT; APP-001.32 receives a rights/activation sign-off.                           |
| [#232](https://github.com/Blockionaire/CELLR/pull/232) | Scanner 2.0 SCN handover, #198 rate-limits, physical acceptance, 0064            | SCN; APP-001.08/.23/.24 accept physical evidence and bounds, no scanner rewrite.     |
| [#233](https://github.com/Blockionaire/CELLR/pull/233) | SOP Premium multi-chat, #225–229, retention, privacy, 0069                       | SOP; APP-001.16/.18 only coordinates entitlement/paywall contract and launch claims. |
| [#234](https://github.com/Blockionaire/CELLR/pull/234) | Sommelier V1+/interactive UX, quality and CI supplement                          | SOI/TST; APP receives error/performance/cost/device acceptance.                      |
| [#235](https://github.com/Blockionaire/CELLR/pull/235) | Sommelier V1+ consolidation, gated decisions and risk flags                      | SOI; APP does not reopen rejected old sommelier designs.                             |
| [#236](https://github.com/Blockionaire/CELLR/pull/236) | BAK backup tooling/hosted rehearsal supplement                                   | BAK; APP-001.29 sets independent public-release acceptance and asks for evidence.    |
| [#237](https://github.com/Blockionaire/CELLR/pull/237) | RAT/WIN community and catalogue release, activation                              | RAT/WIN; APP-001.32 reviews public claims/rights only. Reconcile overlap with #231.  |
| [#238](https://github.com/Blockionaire/CELLR/pull/238) | SC3 3D and separate BAK Privacy Recovery Ledger supplement                       | SC3/BAK; APP-001.23/.26/.29 require device and recovery evidence, no 3D changes.     |
| [#239](https://github.com/Blockionaire/CELLR/pull/239) | RED redesign and INF preview-isolation supplement                                | RED/INF; APP-001.07/.21 need brand/UX assets; APP-001.30 gates security.             |

**Other assigned work:** INF-001/002/003 preview/staging/function review; BAK-001/002 backups/ledger; SC3-001/002/003 3D/shared racks; SCN-001/002/003 OCR/scanning; WIN-001 catalogue; RAT-001/002 UGC; SOI-001/002 quality; SOP-001 conversation stack; RED-001/002 design; CST-001/002 unit economics/health; TST-001/002 WebKit, CI, activation. These stay owned by the originating workstream; APP should only define a release acceptance contract and test evidence. Affected shared files (`server/services.ts`, `apps/web/package.json`, `.github/workflows/*`, i18n JSON, shared UI tokens, `registry.ts`, migrations) require **exclusive write ownership per integration wave** under `DEPENDENCY-MAP.md`.

### 6.3 Candidate execution order — proposal, not authorisation

- **Wave APP-0 — decision and risk baseline:** APP-001.01, .02, .04, .14, .16; confirm target stores, legal entity, paid vs free launch, account type, business model and compliance owner; coordinator reconciles #231–239 and 0064–0069, INF/BAK/TST blockers. No integration code until these decisions.
- **Wave APP-1 — device packaging and sandbox review:** APP-001.03/.05/.06/.07/.08/.09/.10/.11/.12; time-box chosen shell/native proof; signed internal builds; synthetic reviewer account; full PWA/native camera/auth/deep links verification. No production config writes without separate GO.
- **Wave APP-2 — commercial and legal foundations:** APP-001.13/.15/.17/.18/.19/.20/.21/.22/.27/.32; only implement/store-submit billing after APP-001.16 and legal GO. If public release is **free-only**, APP-001.17/.18/.19/.20 can be explicitly deferred; do **not** silently declare Premium commercially available.
- **Wave APP-3 — independent release rehearsal:** APP-001.23/.24/.25/.26/.28/.29/.30/.31; required hosted security and recovery evidence, physical devices, performance budgets, Play track eligibility, actual sandbox subscription lifecycle, owner support/incident rehearsal.
- **Wave APP-4 — owner publication:** freeze commit and binary signatures, approve legal/store declarations, staged TestFlight/Play rollout, Apple/Google review and explicit public store GO **per store, territory, build and feature activation**; monitor and retain rollback options.

## 7. Owner decision register (not yet decisions)

| Proposed APP decision                        | Related central OD     | Exact choice and why it gates work                                                                                   | State       |
| -------------------------------------------- | ---------------------- | -------------------------------------------------------------------------------------------------------------------- | ----------- |
| `OD-APP-01` iOS/Android/PWA launch route     | OD-013                 | iOS and Android both at day one, which native shell/TWA architecture, and fallback PWA-only beta                     | **PENDING** |
| `OD-APP-02` legal publisher                  | OD-013                 | Individual vs organisation, D-U-N-S/trader, App Store/Play identity and territory                                    | **PENDING** |
| `OD-APP-03` initial pay strategy             | OD-012                 | Free-only store MVP vs paid from day one, Free/Premium feature matrix, monthly/yearly pricing, per-user vs household | **PENDING** |
| `OD-APP-04` seven-day trial                  | OD-012                 | No-payment time-limited feature grant vs auto-renewing store subscription free trial, eligibility and downgrade      | **PENDING** |
| `OD-APP-05` contributor reward               | OD-012, OD-013         | One approved photo contribution = one Premium day? Alternative point rewards; cap, anti-abuse, rights and revocation | **PENDING** |
| `OD-APP-06` Apple/Google payment route       | OD-012                 | StoreKit + Play Billing vs legally reviewed alternatives in applicable regions, merchant, VAT, refunds               | **PENDING** |
| `OD-APP-07` privacy and product rights       | OD-013, OD-008, OD-010 | Privacy policy/terms, AI and photo licence, UGC moderation, data retention and tracking stance                       | **PENDING** |
| `OD-APP-08` native device/OS support         | OD-007, OD-013         | Device list, minimum iOS/Android, accepted offline/push behaviour and App Review 4.2 experience                      | **PENDING** |
| `OD-APP-09` security and recovery exceptions | OD-003, OD-004, OD-005 | Require INF preview isolation, BAK hosted recoverability, migration queue and WebKit reliability before a public GO  | **PENDING** |
| `OD-APP-10` launch territory/brand/support   | OD-011, OD-013         | NL-only vs EU/other, languages, final name, adult/wine positioning, legal support capacity                           | **PENDING** |
| `OD-APP-11` submission release authority     | OD-002, OD-013         | Who may upload builds, invite testers, accept IAP agreements, select phased rollout and halt a release               | **PENDING** |

**Owner approval checkpoints must be scoped.** Agreement on a handover or CI green does not authorise: developer-account spend; SDK/plugin additions; paid AI calls; payment product setup; production credential changes; applying SQL; activating catalogue/community/shared racks/conversations; moving a store track; approving App Review; shipping any public binary. Record approval with exact action, environment, commit/binary, expiry/scope and owner-held evidence reference.

## 8. Proposed public launch acceptance record

A public store candidate is `NO-GO` unless all applicable rows have named evidence owners, pass status and explicit owner acceptance:

| Gate                  | Minimum acceptable proof / release action                                                                                                  | Owns evidence                     |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------- |
| Distribution          | Approved strategy, signed store-compatible binary, accessible demo, metadata, actual review submissions completed                          | APP                               |
| Security and privacy  | Hosted preview isolation, database grants review, privacy notice + store data mapping accurate, deletion works                             | INF + APP/legal                   |
| Recovery              | Verified encrypted Storage backup, logical/database restore test, RTO/RPO and privacy replay policy                                        | BAK                               |
| Migration and rollout | Pinned migration history and compatibility for old binary; approved queue/version/rollback                                                 | Migration coordinator + INF + APP |
| Purchase/economics    | If paid: actual sandbox subscription events and secure entitlements; budgets and fees sustainable                                          | APP + CST                         |
| Device UX             | Signed iPhone and Android builds (if launching both) pass P0/P1 device matrix, permissions, authentication, 3D, scanning and accessibility | APP + SCN + SC3 + RED + TST       |
| Quality               | WebKit and production-equivalent automated suites, no unknown critical test gaps, staged release plan                                      | TST + APP                         |
| Rights and moderation | Licensed source data/photos, UGC report/takedown, flags and truthful store descriptions                                                    | WIN + RAT + APP/legal             |
| Operations            | Support contact, incident channel, monitored errors/costs, release stop conditions and rollback drill                                      | CST + INF + APP                   |
| Owner GO              | Signed decision for each target store, territory, app version, feature set and launch timing                                               | Owner                             |

**Suggested internal stop rules:** any P0 open ⇒ public NO-GO; any unmitigated P1 impacting registration, scanning, data rights, billing (if sold), backup, storefront review or device stability ⇒ public NO-GO; P2 may be documented and deferred with owner acceptance; P3 is not a launch dependency by default. Local simulated tests are not substitutes for TestFlight/Play closed-track evidence. For iOS native, a store reviewer can reject a repackaged website even if web features function. For a Free-only first release, paid-specific tasks should be recategorised as deferred, but the store/legal/privacy/identity and reliability gates remain.

## 9. Missing evidence, local-only work and handoff protocol

- **External-account checks not performed:** Apple Developer account/team and tax/trader state; App Store Connect and Google Play app record; Google Payments; actual submitted screenshots; signing credentials; TestFlight builds, Apple/Google review status; live store product IDs; refund/cancel setup; support mailbox; trademark clearance; real production privacy/terms URLs. All `UNVERIFIED`.
- **Production/staging checks not performed:** live SMTP and Supabase OTP length/provider quotas; app entitlements; row-level grants on production; preview environment secret isolation; 0064–0069 migration history; live feature flags; Storage object backup integrity; last backup/restore; hosted cron health and wake-up of scanner enrichments; real vendor AI spend; data deletion of actual users; DNT/GPC and network trace; performance and mobile crash data. All `UNVERIFIED`.
- **Local-only work:** reports of redesign Phase 3 and some test results appear in other workstreams, not as verified commits in this session. The source of truth is the authoring workstream's reproducible branch/commit or local transfer record; do not ask APP to publish it. No APP native implementation workspace was supplied or inspected.
- **Next coordinator action:** reconcile this supplemental APP submission with the placeholder and #231–239; pin final SHAs; assign owners for 32 children; merge _documentation only_ if separately approved; record owner responses to `OD-APP-01..11`; sequence native architecture spike and independent infrastructure/security gates. Do not move any work item to `VALIDATED` based on this submission alone.
- **Suggested missing GitHub items (do not create):** APP-001 native distribution ADR, Apple/Google account verification, iOS/Android signed-build acceptance, store data/privacy inventory, trial/entitlements/billing architecture, consumer terms/deletion web endpoint, reviewer/demo flow, store listing assets, operations and final release GO. They may become issues or be grouped after coordinator deduplication.

## 10. Submission summary

- **Parent:** `APP-001` (preserved); **32 atomic child tasks** `APP-001.01`–`APP-001.32`.
- **Proposed priority counts:** **P0 = 4** (`.13`, `.14`, `.29`, `.30`); **P1 = 26**; **P2 = 2** (`.19`, `.20`); **P3 = 0**. P1 store billing `.17` and central entitlements `.18` are **conditional on monetising digital features at first launch**; reclassify on an approved Free-only launch plan. All other P1 assignments are proposals, not validated priority decisions.
- **Distinct substantive new APP gaps:** native distribution/platform publisher accounts; store submission and review access; compliant subscriptions and entitlement lifecycle; public deletion web route; store privacy/terms/data declarations; Android API/packaging; real native device acceptance; native push/links/offline; store listing; support/incident/release process.
- **Overlapping work not duplicated:** INF/BAK/SCN/SC3/WIN/RAT/SOI/SOP/RED/CST/TST retain implementation ownership; APP has final acceptance and commercial/legal requirements. Explicit handover PR mapping #231–239 above.
- **Access/validation:** read-only GitHub + official public web sources; hosted, private, signing and physical outcomes `UNVERIFIED`. No implementation, GitHub writes, deployments, SQL, external account mutations, or paid calls.
- **Session conclusion:** Handover **SUBMITTED**, sufficiently complete for coordinator intake and owner decisions, **not VALIDATED**; public store launch remains **NO-GO pending independent evidence and approvals**.

## 11. Official external source register (checked 2026-12-16)

These are official Apple, Google/Android/Chrome, Capacitor and EU regulator/legal primary references. Platform policies change; the publishing owner must re-open the sources for the exact release date, app category, market and billing method. No commercial arrangement is presumed approved.

| Ref | Authority and requirement                                          | Official URL                                                                                                                                    |
| --- | ------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| A1  | Apple App Review Guidelines (including 2.1, 3.1, 4.2, 5.1)         | https://developer.apple.com/app-store/review/guidelines/                                                                                        |
| A2  | App Review quality / website wrappers                              | https://developer.apple.com/app-store/review/                                                                                                   |
| A3  | Apple account deletion in app, guideline 5.1.1(v)                  | https://developer.apple.com/help/app-review/guideline-reference/5-1-1-account-deletion/                                                         |
| A4  | Apple 2026 minimum Xcode/SDK (28 April 2026)                       | https://developer.apple.com/support/upcoming-requirements/requirement-20260428a                                                                 |
| A5  | Apple Developer Program enrollment and annual membership           | https://developer.apple.com/programs/enroll/                                                                                                    |
| A6  | App Store certificates/signing and provisioning                    | https://developer.apple.com/help/account/provisioning-profiles/create-an-app-store-provisioning-profile                                         |
| A7  | TestFlight limits and external review                              | https://developer.apple.com/help/app-store-connect/test-a-beta-version/testflight-overview/                                                     |
| A8  | App Privacy Details                                                | https://developer.apple.com/app-store/app-privacy-details/                                                                                      |
| A9  | Required-reason APIs and privacy manifests                         | https://developer.apple.com/documentation/bundleresources/describing-use-of-required-reason-api                                                 |
| A10 | Third-party SDK manifest and signature requirements                | https://developer.apple.com/support/third-party-SDK-requirements/                                                                               |
| A11 | Apple auto-renewable subscriptions and introductory trials         | https://developer.apple.com/app-store/subscriptions/                                                                                            |
| A12 | Apple EU store payment options, terms changed 2026                 | https://developer.apple.com/support/payment-options-on-the-app-store-in-the-eu/                                                                 |
| A13 | EU DSA trader requirements in App Store Connect                    | https://developer.apple.com/help/app-store-connect/manage-compliance-information/manage-european-union-digital-services-act-trader-requirements |
| A14 | Apple App Store age rating questionnaire                           | https://developer.apple.com/help/app-store-connect/manage-app-information/set-an-app-age-rating/                                                |
| A15 | Apple permission for notifications / APNs                          | https://developer.apple.com/documentation/usernotifications/asking-permission-to-use-notifications                                              |
| A16 | Apple screenshot specification                                     | https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications                                          |
| A17 | Apple complete App Review information / demo                       | https://developer.apple.com/help/app-review/before-submitting-for-review/complete-review/                                                       |
| A18 | Apple associated domains/Universal Links                           | https://developer.apple.com/documentation/xcode/supporting-associated-domains                                                                   |
| G1  | Google Play target API level requirements (2026: API 36)           | https://developer.android.com/google/play/requirements/target-sdk                                                                               |
| G2  | Android signing / Play App Signing                                 | https://developer.android.com/studio/publish/app-signing                                                                                        |
| G3  | 16 KB memory page-size compatibility for native Android components | https://developer.android.com/guide/practices/page-sizes                                                                                        |
| G4  | Google Play Console enrollment and verification                    | https://support.google.com/googleplay/android-developer/answer/6112435                                                                          |
| G5  | New personal Play account production testing requirement           | https://support.google.com/googleplay/android-developer/answer/14151465                                                                         |
| G6  | Google Play digital payments policy                                | https://support.google.com/googleplay/android-developer/answer/9858738                                                                          |
| G7  | Google Play subscription lifecycle, offer/trial basics             | https://developer.android.com/google/play/billing/subscriptions                                                                                 |
| G8  | Play account deletion in-app + web page                            | https://support.google.com/googleplay/android-developer/answer/13327111                                                                         |
| G9  | Google Play Data Safety section                                    | https://support.google.com/googleplay/android-developer/answer/10787469                                                                         |
| G10 | Google Play Billing via Trusted Web Activity / Digital Goods       | https://developer.chrome.com/docs/android/trusted-web-activity/receive-payments-play-billing                                                    |
| G11 | Google Play review/test account access                             | https://support.google.com/googleplay/android-developer/answer/15748846                                                                         |
| G12 | Android 13+ notification permission                                | https://developer.android.com/develop/ui/compose/notifications/notification-permission                                                          |
| G13 | Verified Android App Links                                         | https://developer.android.com/training/app-links/verify-applinks                                                                                |
| G14 | Play store listing screenshots and promotional assets              | https://support.google.com/googleplay/android-developer/answer/9866151                                                                          |
| G15 | Google Play IARC/content rating requirements                       | https://support.google.com/googleplay/android-developer/answer/9859655                                                                          |
| E1  | GDPR Regulation (EU) 2016/679                                      | https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX%3A32016R0679                                                                          |
| E2  | Dutch Data Protection Authority: app privacy                       | https://autoriteitpersoonsgegevens.nl/themas/internet-slimme-apparaten/smartphone-apps/privacy-bij-apps                                         |
| E3  | Dutch Data Protection Authority: breach reporting                  | https://autoriteitpersoonsgegevens.nl/themas/beveiliging/datalekken/zo-meldt-u-een-datalek                                                      |
| C1  | Capacitor getting started / copying web bundle to native projects  | https://capacitorjs.com/docs/getting-started                                                                                                    |

**End of APP-001 `SUBMITTED` read-only handover.**
