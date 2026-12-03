# Mega Sprint A.1 — Scanner 2.0: final hardening, report

> **Continued in [`REPORT-A2.md`](REPORT-A2.md)** (Mega Sprint A.2, release readiness): the environments as read on
> 2026-12-03, the final photo invitation, the third review, the first WebKit run, and the release gates.

Continues [`REPORT.md`](REPORT.md) (Mega Sprint A) on the same pull request (#182). Where the two disagree, this one
is the later word. Everything stated as verified was run in a cloud container: desktop Chromium emulating phone and
desktop sizes, the local no-Docker stack, a programmed model. **Nothing was run on a physical phone, in Safari or
WebKit, against staging or production, or with a real model call.** Smart Scan was not started.

Companion documents: [`RELEASE.md`](RELEASE.md) (runbook), [`DEVICE-ACCEPTANCE.md`](DEVICE-ACCEPTANCE.md) (phone
checklist), [`ENRICHMENT.md`](ENRICHMENT.md), [`PHOTOGRAPHY-LIFECYCLE.md`](PHOTOGRAPHY-LIFECYCLE.md),
[`ENTITLEMENTS-AND-COSTS.md`](ENTITLEMENTS-AND-COSTS.md), and `docs/SCANNING.md`.

## 1. Recommendation

|                        | Verdict                     | Why                                                                                                                                                                                                                                                |
| ---------------------- | --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Merge of #182**      | **GO**, on two conditions   | All checks are green on the final head, including the full e2e and 3D suites run by hand (section 9). Conditions: (1) the owner reads sections 11 and 12; (2) the merge order with #130–#132 is settled first (`RELEASE.md`, "Filenames, order").  |
| **Production rollout** | **NO-GO until three steps** | (1) physical-device acceptance on iOS Safari and Android Chrome against a deployment whose database has migrations 0060 and 0061; (2) both migrations applied on staging and verified by `RELEASE.md` §3; (3) the owner's decisions of section 11. |

Merging without the migrations is safe by design: the app then behaves as before the sprint (batches kept on the
device, adds without a key, no stored readings, no roles or withdrawal). That fallback is covered by unit tests, not
by a deployed environment.

## 2. Closure register: Sprint A's open points

| Open after Sprint A (REPORT §9–13)                               | Now                                                                                                                                                                                                   |
| ---------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Secret scan failed on the pull request                           | A made-up UUID in a test, flagged as a key. No credential. Replaced by an obviously fake value; the old commit's fingerprint is in `.gitleaksignore` (repository practice). The check is not weakened |
| E2E "skipped" on the pull request                                | By design (`ci.yml`: not on pull requests). Run by hand on this branch: all shards green (section 9)                                                                                                  |
| §13.2 Two tabs overwrite each other                              | **Closed.** One writer per batch (Web Locks, lease fallback), the other tab only looks and can take over                                                                                              |
| §13.3 A reading answered after the screen was left is paid twice | **Closed.** The server keeps the answer for the session; the device collects it without a model call                                                                                                  |
| §13.5 Batch wines get no AI profile                              | **Closed**, with a start policy that is the owner's (section 11)                                                                                                                                      |
| §13.6 Un-merge can leave a bottle too many                       | **Closed.** New quantity model; conservation proven by property tests                                                                                                                                 |
| §13.8 Expired session leaves the device record                   | Unchanged in mechanism; the record now also has an absolute cap of 14 days                                                                                                                            |
| §13.9 Photo roles, duplicates by content, retention              | Roles and content hashes stored, duplicates refused server-side, withdrawal built; retention **proposed and switched off**                                                                            |
| §9 Performance "271 vs 424 ms, not investigated"                 | Investigated: noise of single runs (section 7)                                                                                                                                                        |
| §10 3D suite, WebKit, whole suite not run                        | Full e2e and 3D suites: green in CI by hand. **WebKit: still not run** (section 9)                                                                                                                    |
| §13.4 A removed photo still counts toward the session's 30       | Unchanged (deliberate: it bounds cost)                                                                                                                                                                |
| §13.1 Free households can scan one by one                        | Unchanged (a commercial decision)                                                                                                                                                                     |
| §13.10 One pull request                                          | Unchanged, and larger (section 12)                                                                                                                                                                    |

## 3. Agents

File ownership was fixed per agent; the lead owned `scan-screen.tsx`, integration and every verdict. An agent's
report was treated as a claim: each one's tests were rerun by the lead on the integrated tree.

| Agent                               | Delivered                                                                                                           | Lead's check                                                                         |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| Inventory, idempotency, concurrency | Quantity model, `add_bottles_once` with advisory locks, `POST /bottles/lookup`, DB concurrency script               | Reran unit, DB and concurrency tests; wired every call site                          |
| Persistence, recovery, AI economics | Single writer, revisions, stored readings, recovery, 14-day cap                                                     | Reran; wired notices and take-over                                                   |
| AI profile enrichment               | Queue, store, free reuse route, `BulkProfiles`, `ENRICHMENT.md`                                                     | Reran; placed it on the completion screen; added the sign-out purge                  |
| Bottle photography                  | Migration 0061, withdrawal, maintenance script, lifecycle doc                                                       | Reran; moved a file to satisfy the server-only rule; added a missing server sentence |
| UI/UX, motion, performance          | Workspace, capture, completion pass. **Stopped once on a usage limit having changed nothing**; resumed and finished | Read the diff; regenerated screenshots                                               |
| QA                                  | Six new specs (80 tests on two projects), findings D-1, F-1, F-2, F-3. An earlier QA agent died on a usage limit    | Fixed all four findings; reran the complete set after the fixes (section 9)          |
| Independent final review (twice)    | First: 13 findings, one medium (A1). Second, on the changes since: 6 findings, none high (section 14)               | Fixed A1, A2, A3, A5, G1, B1 (doc). A4, C1–C3, B2, B3 remain (section 12)            |

## 4. Inventory integrity

- **Model.** A photo's `quantity` is its own bottles; a row shows own plus merged (`bottlesOf`). Merged photos are
  frozen and come back as rows of their own when their target is skipped, removed or read again. The stepper cannot go
  below merged + 1. Device snapshots of the old shape are migrated (version 2).
- **Six defects fixed**: the un-merge leak; merged photos lost on skip, on remove and on retry of the target; a
  `CONFLICT` for the same key racing for one exact spot; a deadlock between two keyed adds (advisory locks, fixed
  order).
- **Once-only adds.** The key lives 30 days on the server, longer than the device record can (14). A lost answer is
  found again on restore (`/bottles/lookup`) or replayed by the add itself; if the person changed the row in between,
  the first add stands, is said, and photos merged since are released.
- **Proof.** Property tests over random action sequences (the batch's bottles are conserved); `pnpm db:test:add-once`
  (parallel sessions against real Postgres, now a CI step); e2e: two simultaneous adds to one spot, four rounds,
  exactly one 201 and one 409.

## 5. Durability, cross-tab, recovery

- One writer per batch and scope. The other tab says so (in the workspace and at the camera), has the batch's controls off (a photo taken there is refused and said),
  and can take over with one tap; a review open at the moment of take-over is closed.
- Saves carry a revision; an older tab cannot overwrite a newer record.
- A reading the server answered but the page never received is collected on the next visit: no model call, no
  `ai_usage` row (asserted in e2e).
- Offline: readings fail at once and are never sent later by themselves.
- The device record is cleared on sign-out, admin sign-out and account deletion, together with the profile queue.

Not verified: Web Locks and BroadcastChannel in Safari; the lease fallback in any real browser without Web Locks;
behaviour when the operating system kills the tab mid-save.

## 6. AI profiles and bottle photography

**Profiles** (`ENRICHMENT.md`). After a batch, each distinct vintage is first checked for a profile that exists (the
household's own or the shared one): free. What is missing is written one at a time, never blocking the completion
screen, with pending / available / failed shown per wine. No new server infrastructure: the queue runs in the page
and survives a reload without paying twice. No price lookup for batch wines.

**Photography** (`PHOTOGRAPHY-LIFECYCLE.md`). Front / back / extra are stored as roles; the cleaned bytes' hash
refuses the same photo twice and a photo rejected before for the same wine; a person can withdraw a waiting
contribution (rows, files and points go). The invitation sits directly under the wine on the review. Nothing
generates a 2D picture by itself: that stays an admin action outside this flow. Retention and the orphan sweep exist
as a report and a script that deletes only with an explicit confirmation; neither is scheduled or switched on.

## 7. Performance

Method: `main` (be7ffc5) and this branch built side by side, served against one local stack, measured in turns
(three rounds each), desktop Chromium emulating a 390 × 844 phone with a fake camera. n = 36 per version for the
single-scan steps, n = 9 for the batch of 20. **These are emulation figures on a container: they compare the two
builds, they do not predict a phone.**

| Step                                            | main median | main p95 | branch median | branch p95 |
| ----------------------------------------------- | ----------- | -------- | ------------- | ---------- |
| Navigation → shutter visible                    | 416 ms      | 438 ms   | 428 ms        | 912 ms     |
| Navigation → camera picture live                | 450 ms      | 501 ms   | 496 ms        | 919 ms     |
| Photo chosen → review shown                     | 867 ms      | 887 ms   | 868 ms        | 901 ms     |
| "Add" → confirmation                            | 1372 ms     | 1403 ms  | 1391 ms       | 1420 ms    |
| 20 photos chosen → all read                     | 10.6 s      | 11.7 s   | 7.0 s         | 7.5 s      |
| JS heap growth over a batch of 20               | 4.9 MB      | 5.2 MB   | 2.0 MB        | 2.0 MB     |
| Longest main-thread task during the batch       | 50 ms       | 58 ms    | 50 ms         | 79 ms      |
| JavaScript for `/scan` (encoded, 36 → 38 files) | 1.53 MB     |          | 1.67 MB       |            |
| Upload per label photo (test photos of ~28 kB)  | 33.5 kB     | 37.5 kB  | 32.6 kB       | 36.9 kB    |

Reading:

- **The "271 vs 424 ms" of Sprint A was noise between two single runs.** The medians are within 12 ms of each other.
- **One thing is not explained.** On this branch about one navigation in ten (7 of 72 over two measurement series)
  showed the shutter roughly 500 ms later; `main` showed none. A separate probe of 40 navigations on the branch did not
  reproduce it (400–485 ms throughout), and no timer in the scanner's start-up matches. The cause is not established.
  It is on the device checklist as "open the scanner ten times".
- The batch of 20 reads faster here (7.0 s against 10.6 s). The model is a local fake that answers at once, so this
  is the client's own overhead, not what a person waits for with a real model.
- The page ships about 137 kB more JavaScript (workspace, recovery, profiles).
- The capture flash and the vibration now fire before the frame is encoded. The attempt to time "tap → flash" did not
  produce data, so this is stated from the code, not measured.
- Upload size on a phone depends on the camera's frames and was not measured; nor were battery and heat.

## 8. 3D cellar and placement

Two gaps were found by QA and closed:

- **F-1.** In a batch, an exact rack spot could not be chosen per photo. Every scan review now offers "Choose an exact
  spot" for a rack with room.
- **F-2.** A batch started from a rack spot ignored that spot on "Add reviewed". The first reviewed photo's first
  bottle now goes there, the sheet says so, and a spot taken meanwhile leaves that one photo unadded with its reason.

Verified in `e2e/scanner2-placement.spec.ts` against the database: single scan from a spot (one, three, more than
fit), two places and two exact spots in one batch, no doubled or reused spots, a taken spot refused whole, retry on
another spot with the same key adding once. As built, and stated in the tests: "next free spot" is the first free
from the top of the rack, not the spot after the chosen one; the completion screen of a batch has no "back to 3D"
link (the single scan has one).

## 9. Tests

On the final product code (`b6a55b7`; the only later change outside documentation is one wait in
`scan-provenance.spec.ts`):

| Check                                                                                                                                  | Result                                                                                                                     |
| -------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `pnpm format:check`, `lint`, `typecheck`, `test`                                                                                       | pass (2380 web unit tests, 13 skipped; rerun by the lead)                                                                  |
| `pnpm db:test`, `db:test:add-once`, `db:types:check`, inventory check, e2e suites check                                                | pass (2034 database tests; run by the QA agent on the merged tree)                                                         |
| Register tests (`vitest run src/server/system`)                                                                                        | 27 passed                                                                                                                  |
| Local e2e, phone **and** desktop: all scanner specs, placement, add-to-spot, quick add, racks, rack fill, photos, sprint K (412 tests) | 396 passed, 13 skipped, 3 failed; see below                                                                                |
| CI on the pull request (secret scan, format, lint, types, unit, database, bundle)                                                      | all green, secret scan included                                                                                            |
| CI by hand (`workflow_dispatch`): the whole e2e suite in 7 shards, the 3D suite in 7 shards, real database, backup                     | **all 24 jobs green on `b6a55b7`** (run 46960560418): secret scan, 7 e2e shards, 7 3D shards, both database suites, backup |

After the second review's fixes the scanner, placement, photo-invite and provenance specs were run again locally on
both projects: 246 tests, 234 passed, 11 skipped, 1 failed (the provenance audit below; fixed and rerun 30 of 30).

The intermittent failures, explained (code read by the lead and, separately, by the independent reviewer):

- **`quick-add.spec.ts:686`** (3D Quick Add, keyboard: the second Escape does not leave placing). Failed on both
  projects in one full local run and once in six reruns; green in CI. After the first Escape the sheet is unmounted
  in the same render that returns to "placing", and the window's key listener for the second Escape is attached in an
  effect just after that render. The test presses Escape the moment the sheet is hidden, which can fall in between; a
  busy 3D main thread widens the gap. A person cannot press twice within one frame. The code is not touched by this
  pull request. Not changed here (existing test of another feature); a follow-up should make the test retry the key.
  Confidence in this cause: moderate, not proven by a run.
- **`scan-sessions-api.spec.ts:247`** (a refused scan saw one model call instead of none, once; 6 of 6 reruns pass).
  The fake model counts calls per image size, globally and for the whole run, and each spec file draws its sizes from
  overlapping random ranges, so another spec's photo can have the same size. The product refuses before any model
  code runs, and in the failing run "nothing kept" held, which a real call for this request could not produce. A test
  collision; confidence high. Follow-up: one shared size generator.
- **`scanner2.spec.ts:924`** (sign-out) failed in CI twice with `waitForURL … ERR_ABORTED`: signing out replaces a
  navigation under way, which that call reports as aborted although the page arrives. The wait now checks the
  address; the storage assertions are unchanged. Green since.
- **`scan-provenance.spec.ts`** (three audits) measured colours during the review's entrance fade, which this pull
  request added. The audits are now polled until clean (the pattern the scanner specs already use); what is asserted
  is unchanged: no violation once the screen stands still.

New in A.1: six specs, 41 tests, run on both projects — placement (16), recovery and cross-tab (6), quantities (6),
profiles (4), bottle photos (6), security (3) — plus property tests for the queue and the database concurrency
script.

**WebKit: the scanner was not run under it.** CI has no WebKit job. In the container WebKit was made to start (system
libraries installed for the session only), and the repository's one WebKit spec (`home-hero.spec.ts`, 12 tests) passed
on this branch. The scanner specs could not be run: Playwright's Linux WebKit applies the app's
`upgrade-insecure-requests` to `http://localhost`, so pages load without their scripts unless every spec opts into a
workaround that only `home-hero` has; an attempt to apply it from outside did not get a single scanner test past
sign-in and was stopped. This is a limit of the test set-up, not a finding about the product. Safari behaviour is
therefore entirely on the device checklist.

Accessibility: axe audits run inside the scanner specs (review, workspace, completion), 44 px targets and keyboard
reach are asserted; reduced motion is honoured by `motion-safe` classes and asserted for the entrance animations. Not
checked: a screen reader on a device.

## 10. Costs and Premium

`CELLR_BULK_SCAN` is unset (open to everyone); Premium is not activated; no price, plan or quota exists.

**Estimates**, from the code's price table, not measurements (`ENTITLEMENTS-AND-COSTS.md` §9–12):

| What                                        | Estimate                                            |
| ------------------------------------------- | --------------------------------------------------- |
| One label reading                           | about USD 0.0006                                    |
| One AI profile, written                     | USD 0.011–0.023; reused: 0                          |
| A batch of 20, all profiles new and written | about USD 0.45, of which at most about 0.11 unasked |
| A reading recovered instead of read again   | 0 (was: one reading)                                |

**Measured**: nothing. No paid call was made in either sprint. Real use is recorded per call in `public.ai_usage`
once deployed.

Server-side checks tested: the plan gate on a Premium-only server (a made-up or borrowed session is refused, nothing
read or kept), the session's photo and reading bounds, the hourly allowance stopping the profile queue. The plan is
checked when a batch starts, not per photo; a downgrade in the middle of a batch was not tested.

## 11. Decisions for the owner

Made without approval in this sprint, each one reversible in one place:

1. **Up to 5 AI profiles are written unasked after a batch** (`AUTO_ENRICH_MAX`); more need one tap. `0` always asks.
2. **No automatic price lookup for batch wines.**
3. **Idempotency keys are kept 30 days**; the device record at most 14.
4. **An exact-spot choice on every scan review**, and the start spot honoured by "Add reviewed" (section 8).
5. **Migration 0060 was edited in place** during A.1. It is applied nowhere but local stacks, so nothing immutable
   was touched; from the moment it is applied anywhere it is frozen.
6. Carried over from Sprint A: tab bar opacity 90% → 95% (contrast), toasts lifted above the fixed bar.

Not decided, shipped switched off: Bulk for Premium only, intro batches, allowances per plan, retention of raw
photos (proposed 90 / 180 days), the orphan sweep, widening withdrawal to used or rejected contributions, the wording
of the consent line (`RELEASE.md` §5, `PHOTOGRAPHY-LIFECYCLE.md` "Owner decisions").

## 12. Unverified, unresolved, incomplete

**Unverified**

- Any physical device, Safari, WebKit, a real camera, the on-screen keyboard, haptics.
- Hosted Supabase: both migrations, pg_cron for the session purge, advisory locks behind the connection pooler,
  Storage `list` / `remove` for the purge sweep and the maintenance script.
- Which database the pull request's Vercel preview uses. The Vercel team could not be read from here (403). By
  `docs/SETUP.md` the preview shares production's database, which has neither migration: **the preview runs in
  fallback mode and validates none of the new server behaviour.** It was not used as evidence.
- Real model output, real costs, real photo quality thresholds.

**Unresolved (all low, from the final review)**

- A4: a photo whose fingerprint is being computed at the instant a recovery swaps the queue is dropped silently.
- C1: a tab with a reading in flight can write the device record again just after sign-out (own data, purged later).
- C2: a lease can be held up to 12 s by a tab that stopped waiting.
- C3: one malformed stored answer voids the whole recovery; those photos are then read (and paid) again.
- B2: role and hash are caller-supplied on a direct RPC call; the duplicate check holds through the app only.
- B3: no rate limit on `/bottles/lookup`, `/scan-sessions/:id/items` and `PATCH …/insight` (free, read-mostly).
- A contribution withdrawn after an admin made a draft from it outside the app: an owner decision, documented.

**Incomplete against the brief**

- WebKit and device runs (above).
- "Short recordings": one recording of the bulk flow (`shots/after/bulk-flow-iphone-13-light.webm`), no more.
- Upload sizes and battery were not measured on a device; memory only as a JS heap delta in desktop Chromium.
- The pull request is one large change (about 240 files). Splitting it after integration was judged riskier than
  reviewing it whole.
- Open pull requests #130, #131 and #132 carry migrations numbered 0055–0057, which collide with `main`'s history;
  they must be renumbered before or after this merge (`RELEASE.md`).

## 13. Design, motion and mobile experience: final assessment

From the 84 pictures of the final build (five sizes, light and dark) and the recording; not from a phone.

**Holds up**

- The entry is the camera: title and a two-way switch on one line, the shutter in the thumb zone, nothing to choose
  first. Bulk adds a tray, a counter and "Review" inside the viewfinder without moving the shutter.
- The workspace reads top-down: four numbers, then rows with one action each ("Check", or a tick with a stepper), the
  rest behind a menu, one primary button fixed at the foot.
- The review keeps "Add" / "Confirm & next" fixed above the tab bar from the first moment.
- The completion screen is the one place that celebrates (burgundy panel, gold tick), then plain lines.
- Dark mode is a design of its own, not an inversion; contrast and 44 px targets are asserted.
- Motion is short and functional (flash on capture, thumbnails arriving, the count ticking, one entrance per screen)
  and is off under reduced motion.

**Weaker, said plainly**

- **The bottle-photo invitation for a new wine is below the first screen**: it follows the wine's form (producer,
  name, colour, country, region). For a wine that is recognised it sits right under the compact wine card. See
  section 15, question 2.
- On the completion screen the last toast of the batch can cover "See my cellar" for a few seconds.
- The review of a new wine is long; the fixed bar hides that, it does not shorten it.
- With the live camera off, the bulk capture screen is a large empty panel with one button.
- "Premium" is carried by typography, colour and restraint; there is little that is distinctive in the workspace
  rows themselves. Whether that meets the ambition is the owner's call, on a phone.

Not judged: frame rate, the feel of the flash and haptics, the keyboard with the fixed bar, one-handed reach.

## 14. Review findings: what is actually resolved

**First independent review** (everything up to `c9ef0ec`)

| Finding                                                      | Severity | State                                            |
| ------------------------------------------------------------ | -------- | ------------------------------------------------ |
| A1 replayed add ignores photos merged since                  | medium   | **Fixed**, e2e in `scanner2-quantities.spec.ts`  |
| A2 a review open in a tab that becomes a reader stays usable | low-med  | **Fixed**, e2e in `scanner2-recovery.spec.ts`    |
| A3 finish could land on a replaced queue                     | low      | **Fixed** (live queue)                           |
| A5 a recovered add without bottles counted as wish list      | low      | **Fixed** (wording)                              |
| G1 migration comment about retention                         | low      | **Fixed**                                        |
| B1 withdrawal after an admin made a draft outside the app    | low-med  | **Documented** as an owner decision, not changed |
| A4, C1, C2, C3, B2, B3                                       | low      | **Open**, section 12                             |

**QA findings**

| Finding                                                | State                              |
| ------------------------------------------------------ | ---------------------------------- |
| F-1 no exact spot per photo in a batch                 | **Fixed**, e2e                     |
| F-2 "Add reviewed" ignored the start spot              | **Fixed**, e2e                     |
| D-1 "Add photos" enabled in a tab that only looks      | **Fixed**, e2e                     |
| F-3 no notice at the camera in a tab that only looks   | **Fixed**, e2e                     |
| No "back to 3D" after a batch started from the 3D view | **Open** (not in the brief; noted) |

**Second independent review** (changes since `c9ef0ec`)

| Finding                                                                                        | Severity | State                                                                                    |
| ---------------------------------------------------------------------------------------------- | -------- | ---------------------------------------------------------------------------------------- |
| 1 A spot chosen on one photo's review leaked to the next review and to "Add reviewed"          | medium   | **Fixed**: a chosen spot belongs to its review; new e2e in `scanner2-placement.spec.ts`  |
| 2 A failed first add let later photos land on the start spot; a taken spot was asked for again | med-low  | **Fixed**: taken → not asked again; other failure → the next bottle added takes it       |
| 3 Choosing a spot did not pin its place (a later quantity change could drop it)                | low-med  | **Fixed**                                                                                |
| 4 A reader's tray sheet offered "Take again" with a false message; shutter not disabled        | low      | Sheet **fixed**; the shutter still takes a photo that is then refused and said: **open** |
| 5 This report claimed green CI before the results were in, and miscounted                      | medium   | **Fixed**: results are in section 9                                                      |
| 6 A wait in `scan-provenance.spec.ts` did not wait for the fade it named                       | low      | **Fixed** (polled audit)                                                                 |

The fixes for the second review were not reviewed a third time by an independent agent; they were checked by the
lead's tests only (section 9).

## 15. Five questions, answered

1. **AI profiles in Bulk Scan.** Handled: free reuse first, one paid call per distinct vintage, none for a wine that
   has a profile, at most 5 unasked, the hourly limit stops it and says so, a reload or leaving pays nothing twice
   (`scanner2-profiles.spec.ts`, both projects). Limits: it runs in the page, so leaving stops it (the wine's page
   offers the rest); no real model was called; the start policy is the owner's.
2. **The 2D bottle-photo invitation.** Attractive and easy: an illustrated card, "one photo is enough", two buttons,
   skipping costs nothing, never shown for an illustrated or already contributed wine. **Prominent only for
   recognised wines**, where it is directly under the wine. For a new wine it is under the form, below the first
   screen; in a batch the fixed "Confirm & next" makes it easy to pass without seeing it. Verdict: sufficient as an
   optional step, **not** maximal for data acquisition. A compact line above the form for new wines would fix it; not
   built, because it is new design work outside "finish and harden".
3. **Physical placement in the Bulk flow.** Works in emulation: default place, exact spot per photo, start spot,
   several places, taken spots refused whole, unplaced, quantity changes, simultaneous adds
   (`scanner2-placement.spec.ts`, 16 tests, against the database; 3D suite green in CI). The second review found a
   leak of a chosen spot to another wine; fixed and tested. Open: no "back to 3D" link after a batch.
4. **Quantities through merge, change and undo.** Correct: property tests over random sequences, six e2e tests
   against the database, the replay case included. No known defect.
5. **Resume, several tabs, network loss.** No double bottles (keys, replay, lookup on restore; e2e with dropped
   answers) and no second paid reading for an answer the server already has (asserted on `ai_usage`). Known small
   leaks, each at most one reading: a malformed stored answer voids a recovery (C3); a retake counts as a new photo.
   Unverified: Safari's locks, a tab killed by the phone mid-save.
