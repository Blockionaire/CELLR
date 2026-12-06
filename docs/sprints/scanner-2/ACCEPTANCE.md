# Scanner 2.0 — acceptance criteria, reconciled

Every criterion of the two briefs (Mega Sprint A, sections 4–14; Mega Sprint A.1, sections 3–14) against what is in
pull request #182. Written at the end of A.1.

**Status**: **Met** = built and covered by a named automated test or check. **Partly** = built, with a stated gap.
**Device** = built and tested in emulation, but only a phone can confirm it. **Not met** = not done.

**Evidence** names a spec in `apps/web/e2e/`, a unit test beside the code, or a document in this folder. "Emulation"
always means desktop Chromium drawing a phone-sized page against the local stack with a programmed model. No
criterion below was verified on a phone, in Safari, against hosted Supabase or with a real model.

## Mega Sprint A

### 4. Scanner architecture

| Criterion                                           | Status | Evidence                                                              | Limitation                      |
| --------------------------------------------------- | ------ | --------------------------------------------------------------------- | ------------------------------- |
| Same Wine removed as a mode, its quantity kept      | Met    | `scanner2.spec.ts` (modes); `features/scan/modes.tsx`                 |                                 |
| Smart Scan prepared, not exposed                    | Met    | `packages/domain/src/scan-plan.ts`; no screen, entitlement always off | Nothing of Smart Scan was built |
| Routes, analytics, permissions, behaviour preserved | Met    | Existing scan specs unchanged and green (`scan*.spec.ts`)             |                                 |

### 5. Single Scan

| Criterion                                                | Status | Evidence                                                   | Limitation                                                                           |
| -------------------------------------------------------- | ------ | ---------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| Defaults to one bottle; quantity editable on the review  | Met    | `scanner2.spec.ts`, `scan.spec.ts`                         |                                                                                      |
| Several identical bottles without another reading        | Met    | `scanner2.spec.ts` (model calls counted)                   |                                                                                      |
| Vintage, price, location, individual placement preserved | Met    | `scanner2-placement.spec.ts`, `add-to-spot.spec.ts`        |                                                                                      |
| Unified review and catalogue resolution reused           | Met    | `scan-review.tsx` is the one review for both modes         |                                                                                      |
| Manual correction and alternatives kept                  | Met    | `scan.spec.ts`, `scan-provenance.spec.ts`                  |                                                                                      |
| Nothing created without explicit confirmation            | Met    | `scanner2.spec.ts`; restore never sends                    |                                                                                      |
| Provenance and confidence preserved                      | Met    | `scan-provenance.spec.ts`                                  |                                                                                      |
| Camera capture and gallery upload                        | Device | `scan-camera.spec.ts`, `scan-live.spec.ts` (fake camera)   | Real camera untested                                                                 |
| Recognition caching reused                               | Met    | `scan-api.spec.ts`                                         |                                                                                      |
| 3D cellar integration                                    | Met    | `scanner2-placement.spec.ts` (from a rack spot, back link) |                                                                                      |
| Time to first scan / to addition optimised               | Partly | `REPORT-A1.md` §7                                          | Machine time is equal to `main`, not better; fewer taps and scrolls is what improved |

### 6. Bulk Scan

| Criterion                                                                              | Status | Evidence                                                           | Limitation                                                          |
| -------------------------------------------------------------------------------------- | ------ | ------------------------------------------------------------------ | ------------------------------------------------------------------- |
| Maximum of 20 photos                                                                   | Met    | `scanner2.spec.ts`; server bound in `scan-sessions-api.spec.ts`    | A removed photo still counts toward the session's 30 (20 + retakes) |
| A: consecutive capture, camera stays available, instant feedback                       | Device | `scanner2.spec.ts`, `capture.tsx`                                  | Flash and haptics unmeasured; iOS has no vibration API              |
| A: counter, thumbnail tray, remove / retake, gallery multi-select                      | Met    | `scanner2.spec.ts`                                                 |                                                                     |
| A: asynchronous reading while capturing, concurrency limit unchanged                   | Met    | `queue.test.ts` (two at a time)                                    |                                                                     |
| A: explicit action to open the workspace                                               | Met    | "Review" in the tray, `scanner2.spec.ts`                           |                                                                     |
| B: totals, progress, ready, attention, failed, added, skipped                          | Met    | `scanner2.spec.ts`, `bulk-workspace.tsx`                           |                                                                     |
| B: thumbnail, identity, vintage, status per item; open any item                        | Met    | `scanner2.spec.ts`                                                 |                                                                     |
| C: review, correct, quantity, price, location                                          | Met    | `scanner2.spec.ts`                                                 |                                                                     |
| C: assign physical positions                                                           | Met    | `scanner2-placement.spec.ts` (closed in A.1: findings F-1, F-2)    | "Next free spot" is the first free from the top of the rack         |
| C: optional bottle photography in the review                                           | Met    | `scan-photo-invite.spec.ts`, `scanner2-photos.spec.ts`             | See A §7                                                            |
| C: confirm, skip, retry, back to the overview                                          | Met    | `scanner2.spec.ts`                                                 |                                                                     |
| C: prominent "Confirm & next", automatic continuation                                  | Met    | `scanner2.spec.ts`                                                 |                                                                     |
| C: default location for the batch; no silent use of an occupied slot                   | Met    | `scanner2-placement.spec.ts` (taken spot refused whole)            |                                                                     |
| D: duplicate detection, consolidation only after an explicit yes                       | Met    | `scanner2-quantities.spec.ts`, `queue.property.test.ts`            |                                                                     |
| D: bulk confirmation of reviewed items                                                 | Met    | `scanner2.spec.ts`, `scanner2-placement.spec.ts`                   |                                                                     |
| D: durable, resumable sessions; recovery after refresh, loss, closing                  | Met    | `scanner2-recovery.spec.ts`, `use-series.test.ts`                  | An app killed by the phone's system mid-save is untested            |
| D: unreviewed / reviewed / added kept apart                                            | Met    | `scanner2.spec.ts`                                                 |                                                                     |
| D: idempotency against duplicate inserts                                               | Met    | `db:test:add-once`, `scanner2-recovery.spec.ts`, `service.test.ts` | Needs migration 0060; without it adds are unkeyed as before         |
| D: explicit retry, partial failures safe                                               | Met    | `scanner2.spec.ts`, `scanner2-placement.spec.ts`                   |                                                                     |
| D: never auto-approve an uncertain wine                                                | Met    | `queue.test.ts` (`resultApprovable`), `scanner2.spec.ts`           |                                                                     |
| D: persist only what is needed; retention and cleanup                                  | Met    | `session-store.test.ts` (7 days idle, 14 absolute), purge function | pg_cron purge unverified on hosted Supabase                         |
| E: completion with wines, bottles, destinations, skipped, failed, photos, next actions | Met    | `scanner2.spec.ts`, `bulk-complete.tsx`                            | No "back to 3D" link after a batch started from the 3D view         |
| E: another batch keeping context                                                       | Met    | `scanner2.spec.ts`                                                 |                                                                     |

### 7. Bottle photography

| Criterion                                                           | Status | Evidence                                                     | Limitation                                                                                                 |
| ------------------------------------------------------------------- | ------ | ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------- |
| Existing mechanism enhanced, not duplicated                         | Met    | `PHOTOGRAPHY-LIFECYCLE.md` §1–2                              |                                                                                                            |
| Invitation after identification, only when no usable illustration   | Met    | `scan-photo-invite.spec.ts`                                  |                                                                                                            |
| Attractive, non-blocking, explains the benefit                      | Partly | `shots/after/photo-invite-card-*`; `scanner2-photos.spec.ts` | For a **new** wine the card sits under the whole wine form, below the first screen. See "Five questions" 2 |
| One front photo enough; up to three; front, back, extra             | Met    | `photo-slots.test.ts`, `scanner2-photos.spec.ts`             |                                                                                                            |
| Framing guidance; low-cost quality checks                           | Device | `photo-quality.test.ts`, `bottle-guide.tsx`                  | Thresholds set on synthetic pictures only                                                                  |
| Camera and gallery                                                  | Device | `bottle-photo.test.tsx`                                      |                                                                                                            |
| Never forced; skip immediate                                        | Met    | `scan-photo-invite.spec.ts`                                  |                                                                                                            |
| No repeat prompts; no fatigue                                       | Met    | `scan-photo-invite.spec.ts`                                  |                                                                                                            |
| Consent and lifecycle guarantees kept                               | Met    | `photos.spec.ts`, `PHOTOGRAPHY-LIFECYCLE.md` §6              |                                                                                                            |
| Tied to the confirmed wine and vintage; never to an unconfirmed one | Met    | `scan-photo-invite.spec.ts`, lifecycle §7                    | No packaging-variant dimension exists in the data model                                                    |
| Failed upload does not block the add; duplicates refused            | Met    | `scan-photo-invite.spec.ts`, `scanner2-photos.spec.ts`       | Content dedup needs migration 0061                                                                         |
| Private photos never public without processing                      | Met    | `photos.spec.ts` (private buckets), lifecycle §8             |                                                                                                            |
| Compact card in Bulk, no blocking dialogs                           | Met    | `scanner2-photos.spec.ts`                                    |                                                                                                            |
| No automatic paid 2D generation                                     | Met    | Read: no call path from a contribution to generation         |                                                                                                            |
| Lifecycle documented                                                | Met    | `PHOTOGRAPHY-LIFECYCLE.md`                                   |                                                                                                            |

### 8–9. Design, motion

| Criterion                                               | Status | Evidence                                                  | Limitation                                                       |
| ------------------------------------------------------- | ------ | --------------------------------------------------------- | ---------------------------------------------------------------- |
| Design system, light and dark, hierarchy, touch targets | Met    | `shots/after` (84 pictures), audits in `scanner2.spec.ts` | Judged from emulated screenshots                                 |
| Entry stays immediately actionable, no mode screen      | Met    | `scanner2.spec.ts`                                        |                                                                  |
| All key states designed                                 | Met    | One picture per state in `shots/after`                    | "Ambiguous" and "failed" share the review's existing treatment   |
| Transitions and micro-interactions                      | Device | `globals.css`, `capture.tsx`, `scanner2.spec.ts`          | Smoothness at phone frame rates is not something emulation shows |
| Haptics where supported                                 | Device | `navigator.vibrate` on capture                            | Android only                                                     |
| Reduced motion respected                                | Met    | `scanner2.spec.ts` ("with reduced motion")                |                                                                  |
| No continuous heavy animation; fast on older phones     | Device | Long tasks ≤ 79 ms in emulation (`REPORT-A1.md` §7)       | Older phones untested                                            |
| "Meets the premium ambition"                            | Partly | `REPORT-A1.md` §13                                        | A judgement, and the owner's to make on a phone                  |

### 10. Entitlements and AI economics

| Criterion                                                   | Status | Evidence                                                         | Limitation                                               |
| ----------------------------------------------------------- | ------ | ---------------------------------------------------------------- | -------------------------------------------------------- |
| Single Scan free within configurable allowances             | Met    | `CELLR_SCAN_ALLOWANCE_*`, `scan-api.spec.ts`                     |                                                          |
| Bulk Scan can be Premium-only, enforced server-side         | Met    | `scanner2.spec.ts` (Premium server), `scanner2-security.spec.ts` | Shipped open; plan checked at batch start, not per photo |
| Smart Scan boundary prepared                                | Met    | `scan-plan.ts`                                                   |                                                          |
| Endpoint bypass protected                                   | Met    | `scanner2-security.spec.ts`, `scan-sessions-api.spec.ts`         | No rate limit on three free read routes (review B3)      |
| Household and platform AI budgets preserved                 | Met    | Unchanged `server/ai/budget.ts`; unit tests                      |                                                          |
| Retry abuse and duplicate paid requests prevented           | Met    | 3 readings per photo, stored answers, recovery specs             |                                                          |
| Recognition and enrichment data reused                      | Met    | `scanner2-profiles.spec.ts`                                      |                                                          |
| One reading whatever the quantity                           | Met    | `scanner2.spec.ts`                                               |                                                          |
| Usage and cost telemetry                                    | Met    | `ai_usage`, `track(...)` events                                  |                                                          |
| Costs per scan and per batch documented                     | Met    | `ENTITLEMENTS-AND-COSTS.md` §9–12                                | Estimates only; nothing measured                         |
| Intro allowance prepared, not activated; no paid calls made | Met    | `CELLR_BULK_SCAN_INTRO_BATCHES` = 0                              |                                                          |

### 11–13. Performance, security, testing

| Criterion                                                                                                                                     | Status  | Evidence                                               | Limitation                                             |
| --------------------------------------------------------------------------------------------------------------------------------------------- | ------- | ------------------------------------------------------ | ------------------------------------------------------ |
| Baseline and after, comparable, no unproven claims                                                                                            | Met     | `REPORT-A1.md` §7 (n = 36, median and p95)             | Emulation; one intermittent outlier unexplained        |
| Memory, upload efficiency                                                                                                                     | Partly  | Heap delta and upload bytes in emulation               | Not on a phone; battery not at all                     |
| Auth, household isolation, RLS, storage, ownership                                                                                            | Met     | `scanner2-security.spec.ts`, `db:test` (2034)          |                                                        |
| Upload validation, limits, rate limits, budgets                                                                                               | Met     | `photos.spec.ts`, `scan-api.spec.ts`                   | Review B2, B3 open (low)                               |
| Idempotency, retention, concurrent updates, slot conflicts                                                                                    | Met     | `db:test:add-once`, `scanner2-placement.spec.ts`       | Advisory locks behind the hosted pooler unverified     |
| Migrations additive and governed                                                                                                              | Met     | `docs/MIGRATIONS.md`, immutability check               | 0060 was edited in place while unapplied (disclosed)   |
| Unit, domain, API, integration, e2e, security, DB, bypass, camera lifecycle, recovery, duplicates, photography, accessibility, reduced motion | Met     | `REPORT-A1.md` §9                                      |                                                        |
| Performance regression tests                                                                                                                  | Not met | —                                                      | Measured by hand; no automated performance gate exists |
| Sizes: iPhone SE, standard, large, Android, desktop; light and dark                                                                           | Met     | `scanner2-visual.spec.ts`, `shots/after`               |                                                        |
| Before/after screenshots, recordings                                                                                                          | Partly  | `shots/before` (22), `shots/after` (84), one recording | One recording, of the bulk flow                        |
| Emulation not presented as device proof                                                                                                       | Met     | `DEVICE-ACCEPTANCE.md`                                 |                                                        |

### 14. Definition of done (A)

| Criterion                                                     | Status | Note                                    |
| ------------------------------------------------------------- | ------ | --------------------------------------- |
| Same Wine gone; Single has quantities                         | Met    |                                         |
| Bulk: coherent capture, review, completion; 20 photos         | Met    |                                         |
| Efficient individual review; safe resume                      | Met    |                                         |
| Photography attractive, optional, integrated; 2D input reused | Partly | Prominence for new wines (above)        |
| Entitlements and cost controls implemented and tested         | Met    | Shipped switched off                    |
| Existing scanner functionality intact                         | Met    | Existing specs green                    |
| Premium design ambition                                       | Partly | Owner's judgement on a phone            |
| No critical security, accessibility, performance defect       | Met    | None known; see the unexplained outlier |
| Required CI checks pass                                       | Met    | `REPORT-A1.md` §9                       |
| Documentation updated; review findings resolved or disclosed  | Met    | `REPORT-A1.md` §12, §14                 |

## Mega Sprint A.1

| §   | Criterion                                                                                                                                                             | Status  | Evidence                                                         | Limitation                                                                                             |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- | ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| 1   | Secret scan investigated, not bypassed                                                                                                                                | Met     | False positive (made-up UUID); check green; `REPORT-A1.md` §2    | One fingerprint in `.gitleaksignore`, the repository's own practice                                    |
| 1   | Skipped E2E investigated                                                                                                                                              | Met     | Skipped on pull requests by design; run by hand                  |                                                                                                        |
| 2   | Agents with file ownership; lead verifies; a limit is not completion                                                                                                  | Met     | `REPORT-A1.md` §3                                                |                                                                                                        |
| 3   | Un-merge defect fixed; quantity conserved through merge, un-merge, edit, retry, confirm                                                                               | Met     | `queue.property.test.ts`, `scanner2-quantities.spec.ts`          |                                                                                                        |
| 3   | No accidental duplicate adds; idempotent across interruption                                                                                                          | Met     | `scanner2-recovery.spec.ts`, `service.test.ts`                   | Needs 0060                                                                                             |
| 3   | Concurrent inventory operations verified                                                                                                                              | Met     | `db:test:add-once`; e2e race, four rounds                        |                                                                                                        |
| 4   | Cross-tab single writer with safe recovery                                                                                                                            | Met     | `scanner2-recovery.spec.ts`, `session-store.test.ts`             | Safari's Web Locks and the lease fallback untested in a real browser                                   |
| 4   | Completed reading recovered without paying again                                                                                                                      | Met     | `scanner2-recovery.spec.ts` (`ai_usage` unchanged)               | One malformed stored answer voids the recovery (review C3)                                             |
| 4   | Never restart paid reading silently; expiry and cleanup; isolation                                                                                                    | Met     | `use-series.test.ts`, `scanner2-security.spec.ts`                | Review C1 (re-save after sign-out, own data) open                                                      |
| 5   | Profiles not omitted for Bulk; reuse first; deduplicated; non-blocking; states                                                                                        | Met     | `scanner2-profiles.spec.ts`, `enrichment.test.ts`                | Runs in the page: leaving stops it; the wine's page offers the rest                                    |
| 5   | Budgets and quotas respected; no new distributed system; no paid calls                                                                                                | Met     | Hourly limit asserted; no server queue added                     | Start policy (5 unasked) is the owner's to confirm                                                     |
| 5   | Compatible with sommelier, taste profile, insights                                                                                                                    | Partly  | Same `vintage_insights` rows as a single add                     | Read from the code; no dedicated test through the sommelier                                            |
| 6   | Invitation attractive, obvious, fast, optional                                                                                                                        | Partly  | See A §7                                                         | New-wine position                                                                                      |
| 6   | Roles stored; server-side content dedup                                                                                                                               | Met     | Migration 0061; `scanner2-photos.spec.ts`                        | Caller-supplied on a direct RPC (review B2)                                                            |
| 6   | Consent, withdrawal, deletion, retention, access, account deletion reviewed                                                                                           | Met     | `PHOTOGRAPHY-LIFECYCLE.md`; `scanner2-photos.spec.ts`            | Storage sweep unverified on hosted Storage                                                             |
| 6   | Retention proposed, nothing irreversible activated; no paid 2D                                                                                                        | Met     | Retention `NULL`; script deletes only with explicit confirmation |                                                                                                        |
| 7   | Critical design review from real screenshots                                                                                                                          | Met     | `REPORT-A1.md` §13                                               | "The running preview" was not reviewed: it is behind sign-in and in fallback mode                      |
| 8   | 271 vs 424 ms investigated; repeated; median and p95                                                                                                                  | Met     | `REPORT-A1.md` §7                                                |                                                                                                        |
| 8   | Capture feedback measured                                                                                                                                             | Not met | —                                                                | The timing attempt gave no data; stated from the code only                                             |
| 8   | Review, add, throughput, main thread, memory, upload size                                                                                                             | Met     | `REPORT-A1.md` §7                                                | Emulation, synthetic model                                                                             |
| 8   | Regressions identified and fixed                                                                                                                                      | Partly  | None found in the medians                                        | The intermittent ~500 ms outlier is not explained                                                      |
| 9   | Exact position (single); several identical; default location; per-item position; several destinations; occupied slots; unplaced; quantity edits; concurrent conflicts | Met     | `scanner2-placement.spec.ts` (16 tests)                          |                                                                                                        |
| 9   | 3D regression suite run                                                                                                                                               | Met     | CI, 7 shards                                                     |                                                                                                        |
| 10  | `CELLR_BULK_SCAN` open; Premium not activated; protections verified; costs recalculated, estimates apart from measurements                                            | Met     | `ENTITLEMENTS-AND-COSTS.md` §9–12                                | Mid-batch downgrade untested                                                                           |
| 11  | All CI failures resolved; complete suites rerun after the final changes                                                                                               | Met     | `REPORT-A1.md` §9                                                |                                                                                                        |
| 11  | WebKit                                                                                                                                                                | Not met | `REPORT-A1.md` §9                                                | Only the repository's one WebKit spec ran (12 passed); the scanner specs could not be run under WebKit |
| 11  | No test deleted or weakened                                                                                                                                           | Met     | Two waits changed, assertions unchanged (`REPORT-A1.md` §9)      |                                                                                                        |
| 11  | Updated screenshots and recordings                                                                                                                                    | Partly  | 84 pictures regenerated on the final build; one recording        |                                                                                                        |
| 12  | Device checklist; exact preview URL; prerequisites; account instructions; fallback not presented as validation                                                        | Met     | `DEVICE-ACCEPTANCE.md`                                           | The preview that exists today is in fallback mode; the full test needs the owner's staging steps       |
| 13  | Migration names, order, compatibility; deploy, migrate, configure, verify, rollback                                                                                   | Met     | `RELEASE.md`                                                     | Collision with #130–#132 to be settled by the owner                                                    |
| 14  | Register, report, pull request updated; GO / NO-GO; disclosures                                                                                                       | Met     | `REPORT-A1.md` §1, §11, §12                                      |                                                                                                        |

## Mega Sprint A.2 (release readiness)

| Asked                                                             | State                   | Evidence or limitation                                                            |
| ----------------------------------------------------------------- | ----------------------- | --------------------------------------------------------------------------------- |
| Preflight of `main`, the pull request, CI, environments, #130–132 | Done                    | `RELEASE.md` §7, §8. Vercel settings not readable                                 |
| 0060 edited only if never applied                                 | Established             | Neither hosted database has it                                                    |
| Wines beyond five profiles enrichable later                       | Met                     | Completion screen and the wine's page                                             |
| Compact photo invitation under the wine, first screen             | Met, with one exception | New wine: every size tested. Wine found on a 667 px phone: below the first screen |
| Skip in one tap, never blocking, no repeat prompts                | Met                     | `scan-photo-invite.spec.ts`, `scanner2-photos.spec.ts`                            |
| No upload for an unconfirmed wine, no paid generation             | Met                     | Photos leave only after the add; third review confirmed                           |
| Completion messages not over primary actions                      | Met                     | No message on the completion screen                                               |
| Photo reminder on completion                                      | Not built               | Judged not simple enough; `REPORT-A2.md` §5                                       |
| Compatibility plan for #130–#132                                  | Done                    | `RELEASE.md` §8; nothing changed on those branches                                |
| Final independent review, critical/high closed, medium resolved   | Met                     | `REPORT-A2.md` §6                                                                 |
| Staging environment complete and verified                         | **Not met**             | Blocked on the owner's steps, `RELEASE.md` §9                                     |
| Migrations on staging, Bulk session id shown                      | **Not met**             | As above                                                                          |
| Full automated QA on the final head                               | See pull request        | Full CI by hand on the head commit                                                |
| WebKit                                                            | Partly                  | Scanner suite on Linux WebKit, service worker blocked; Safari itself not          |
| Performance preserved, delay investigated                         | Partly                  | One round trip removed; no new measurement; cause not established                 |
| Updated screenshots and a recording                               | Done                    | `shots/after/`                                                                    |
| Device acceptance package                                         | Done, not performed     | `DEVICE-ACCEPTANCE.md`; no staging address exists yet                             |
| Merge gate, production gates, rollback, monitoring                | Done                    | `RELEASE.md` §10–§12                                                              |
