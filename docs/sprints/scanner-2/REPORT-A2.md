# Scanner 2.0 — Mega Sprint A.2: release readiness

> **Closed.** Released and accepted on 2026-12-03: see [`CLOSURE.md`](./CLOSURE.md). The text below is as written
> before the release.

The third and last report on the scanner of pull request #182. `REPORT.md` (A) and `REPORT-A1.md` (hardening) stay as
they were; where this one differs, this one is right. Runbook: [`RELEASE.md`](./RELEASE.md). Phone checklist:
[`DEVICE-ACCEPTANCE.md`](./DEVICE-ACCEPTANCE.md).

Every statement below is one of: **implemented** (in the code of this pull request), **automatically tested**,
**manually tested** (by a person, on a device), **deployed**, **activated**, or **not verified**. Nothing here was
manually tested, nothing is deployed to production, nothing is activated.

## 1. Executive summary

- The code is finished and reviewed. **Recommendation: GO for merge, on the owner's word. NO-GO for the production
  migrations** until staging has both migrations and the phone checklist is done.
- **Merging deploys to production by itself** (Vercel follows `main`). After the merge and before the migrations the
  new scanner is live in its fallback: Bulk Scan works, but without server sessions, once-only adds, recovery of
  readings or the photo lifecycle. That state is safe (it is tested) and is not "Scanner 2.0 released".
- Migrations 0060 and 0061 are applied **nowhere**: read on staging and production on 2026-12-03.
- A staging environment for the phone test does not exist yet as a whole: the staging database exists, the two
  migrations and the shielded Preview on it are the owner's steps (the governed workflow needs the database
  password on the owner's machine; Vercel settings were not readable from here).
- New in A.2: a compact bottle-photo invitation right under the wine on every review; no message over the
  completion screen's buttons; a focused field never under the fixed bar (found by the first WebKit run of the
  scanner suite); one database round trip less when the scanner opens.

## 2. Final scope

Scanner 2.0 as described in `REPORT.md` and `REPORT-A1.md`, plus section 5 below. Not started: Smart Scan, Wine
Menu Scan, Wine Shelf Scan, Cellar Recognition, anything of Mega Sprint B.

## 3. Owner decisions

| Decision                                         | State                                                                                              |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------------- |
| At most five unasked AI profiles per batch       | Implemented, automatically tested (`AUTO_ENRICH_MAX`)                                              |
| Wines beyond five can get a profile later        | Implemented, tested: one tap on the completion screen; the button on the wine's page, at any time  |
| No automatic price lookup for batch wines        | Implemented. Single scans do not look prices up by themselves either; the wine's page offers it    |
| Idempotency keys kept 30 days, with cleanup      | Implemented, tested in SQL: the nightly purge deletes keys older than 30 days. The job itself runs |
|                                                  | only where pg_cron is installed: **not verified** on a hosted database                             |
| Exact rack spot on individual scan reviews       | Implemented, automatically tested (16 placement tests)                                             |
| Tab bar at 95%                                   | Implemented                                                                                        |
| Bulk Scan open to all                            | Implemented: `CELLR_BULK_SCAN` unset means open. **Not activated or changed anywhere**             |
| Premium infrastructure present, commercially off | Implemented, tested (the gate closes when set to `premium`); not activated                         |
| Introductory allowances off                      | Implemented: `CELLR_BULK_SCAN_INTRO_BATCHES` unset                                                 |
| No automatic paid 2D generation                  | Nothing in this pull request starts a generation                                                   |
| No automatic deletion of raw photos              | The retention setting exists and is off (`private.bottle_photo_settings`, no period set)           |
| Migration 0060 edited before deployment          | Acceptable: never applied to a hosted or persistent database (`RELEASE.md` §7). Frozen from now on |

No lasting difference between a wine added by Single Scan and one added in a batch: the same record, the same
profile (written unasked for the first five of a batch, on request after), the same price and photo functions.

## 4. Migration conflict resolution

`RELEASE.md` §8. In short: #130, #131 and #132 are applied nowhere, form a stack on other feature branches, and do
not depend on this work. #130's migration has the version of an applied migration and must be renumbered whatever
happens. **Recommended: merge #182 first; the three get versions after 0061 on their own branches when they are
taken up.** Nothing on those branches was touched.

## 5. Final UX changes (implemented, automatically tested in Chromium and WebKit)

- **Photo invitation.** One block of about 100 px: the framed bottle, "Make your bottle visible in CELLR", the
  points where they apply, "Optional. One photo creates its digital CELLR bottle.", **Add photos**, and an X to skip
  in one tap. New wine: between the heading and the form. Wine found: inside the wine's card, under its name. Same
  block in a batch review, above "Confirm & next". The sheet behind it is the existing one (framing guide, quality
  checks, consent, up to three). Photos are still sent only after the bottle is added. Not shown for a wine that has
  a picture or that the person already sent photos of.
- **Completion screen.** The "added" and "photos sent" messages no longer appear over its buttons; the screen says
  the same itself.
- **Fields and the fixed bar.** A field that takes the focus is moved clear of the "Add" bar.
- **Not built:** a photo reminder on the completion screen. It needs the per-wine status and the whole send-and-retry
  path on that screen; judged more complexity than a reminder is worth before real use shows it is missed.
- Known and left: on a 667 px-high phone the invitation for a wine **found** starts below the first screen (the
  wine's card fills it); for a new wine it is on the first screen at every size tested.

Pictures: `shots/after/` (review-new-top, review-found-top, bulk-review-top, photo-invite-card, and the rest,
light and dark). Recording: `shots/after/bulk-flow-iphone-13-light.webm`. Design quality is the author's view only:
**the owner has not seen or accepted it.**

## 6. Independent review

A third reviewer read the whole difference with `main`, with weight on everything after the second review.
No critical or high finding.

| Finding                                                                       | Severity | State                                             |
| ----------------------------------------------------------------------------- | -------- | ------------------------------------------------- |
| Keeping photos unmounted the open sheet; focus fell to the top of the page    | Medium   | Fixed                                             |
| Last-screen decision read a possibly replaced batch                           | Low      | Fixed                                             |
| Invitation (and kept photos) hidden while searching for another wine          | Low      | Fixed                                             |
| Unused drawing left behind                                                    | Low      | Fixed                                             |
| `photosContributed` in the server summary can miss the last photo (telemetry) | Low      | Open; the screen itself is right                  |
| Layout moves ~100 px when the invitation arrives for a found wine             | Low      | Open; device checklist item 6                     |
| A second tab still writing can put a batch back after sign-out in the first   | Low      | Open; keyed to the account, expires in 7 days     |
| One empty session survives a switch of the gate from open to premium          | Low      | Open; bounded, and the gate is not being switched |
| A comment in 0060 says "refused" where the function answers `mismatch`        | Low      | Open; the migration is not touched again          |

Earlier open low findings (`REPORT-A1.md` §12, §14) are unchanged. Not reviewed by this reviewer: the bottle-photo
routes' storage paths, the queue's merge arithmetic, the SQL tests (all covered by the first two reviews and by
tests).

## 7. Final CI evidence

The exact head commit and the results of the full run on it are in the pull request's description, because a
document cannot name the commit that contains it. Pull-request CI does not run the browser tests; the full run
(24 jobs) is started by hand on the head.

Local, on the final code:

- `format:check`, `lint`, `typecheck`, unit tests, register tests: pass.
- Chromium, phone and desktop, scanner and photo specs: see the pull request for the last count. One failure in one
  run (model-call counter 4 instead of 3) passed 8 of 8 on repetition: the counter is shared between tests that
  run side by side (`REPORT-A1.md` §9).
- **WebKit, for the first time**: the seven scanner specs at iPhone 13 size, 68 tests. All pass except three, each
  traced to the test set-up:
  - two expect the photo to be stored on the device. Playwright's WebKit context is a private one, and a private
    WebKit cannot store files in IndexedDB (shown with a ten-line probe: a private context fails, a persistent one
    stores). The app's behaviour there is the documented private-window one.
  - one holds back a model answer with `route.fetch`, which under WebKit never returned for this upload. Cause not
    established.
- What the WebKit run needed: a small proxy that removes `upgrade-insecure-requests` for localhost, and the service
  worker blocked (Playwright's WebKit does not let tests intercept requests under one). So it says **nothing about
  the service worker, the camera, permissions, the keyboard, or iOS itself**. It is WebKit on Linux, not Safari.
  Physical Safari acceptance remains required before the production migrations.
- The WebKit run is not part of CI (it needs WebKit's system libraries installed); it is run by hand:
  `pnpm exec playwright test -c playwright.webkit-scanner.config.ts` from `apps/web`.

## 8. Staging

| Fact                                                         | State                                              |
| ------------------------------------------------------------ | -------------------------------------------------- |
| Staging database exists, identifies itself as staging        | Verified read-only                                 |
| Its migration history equals production's and `main`'s       | Verified read-only (ends at 0055)                  |
| Baseline row counts and objects                              | Recorded, `RELEASE.md` §7                          |
| Migrations 0060 and 0061 on staging                          | **Not applied.** Owner's step, `RELEASE.md` §9     |
| Shielded Preview on staging (address, variables, allow-list) | **Does not exist / not verified.** Owner's step    |
| A Bulk session answering a session id on staging             | **Not shown**, follows from the two above          |
| Vercel project settings                                      | **Not readable** from here until access is granted |

Why the agent did not apply the migrations: the only allowed route is the Supabase CLI with the database password
(`docs/MIGRATIONS.md` §2). The management connection could run SQL, but it would record other version numbers and
bypass the audit; that is exactly what the rule forbids. No paid infrastructure was created.

## 9. Physical-device acceptance

**Nothing was performed.** No iPhone, no Android phone, no real camera, no real label reading. The list of twenty
is ready; it needs section 8 first to mean anything for the server side. Android: if no phone is at hand, proposed
is to release on the iPhone acceptance and do Android within a week.

## 10–12. Production

Deployment: **none** (the last production deployment is `main` before this work). Migrations: **none**.
Verification: **none**. Steps and gates: `RELEASE.md` §10.

## 13. Settings

| Setting                              | Production now | After the release       |
| ------------------------------------ | -------------- | ----------------------- |
| `CELLR_BULK_SCAN`                    | unset          | unset (open). No change |
| `CELLR_BULK_SCAN_INTRO_BATCHES`      | unset          | unset                   |
| `CELLR_SCAN_ALLOWANCE_FREE/_PREMIUM` | unset          | unset (defaults)        |
| Raw-photo retention                  | —              | off                     |

"Unset" for production is what the code assumes and the documentation says; the values in Vercel were **not
verified**.

## 14. Known limitations

- Everything in section 9.
- Hosted-only behaviour never seen: the purge job under pg_cron, advisory locks behind the connection pooler,
  Storage clean-up after withdrawal.
- The intermittent later shutter (about half a second, one visit in ten, in emulation only): cause still not
  established. The scanner page no longer asks the database for the plan when Bulk is open, which removes one
  round trip from every visit; whether that was the cause is **not shown**. Device checklist item 1 looks for it.
- No new performance measurement was made after the invitation change; it adds no request and no library, and the
  status request it shows was already made.
- Open low findings of section 6.

## 15. Rollback

`RELEASE.md` §11. In one line: promote the previous production deployment in Vercel; leave the migrations.

## 16. Remaining owner actions, in order

1. Decide: merge #182 (knowing it deploys to production in fallback) — or first staging and the phone test on a
   Preview, then merge. Both are sound; the second keeps production untouched until the phone test is done.
2. Staging: apply 0060 and 0061 (`RELEASE.md` §9) and set up the shielded Preview. Tell the agent: it verifies
   read-only.
3. Run the phone checklist; send back what fails.
4. Approve the production migrations; after them, the short production checklist.
5. Grant read access to the Vercel project if the agent is to verify deployments and settings.
6. Only after accepting the result in production: Mega Sprint B.
