# TST flake fixes — root causes and fixes, 2026-12-18

Follow-up to [the TST baseline](tst-baseline-2026-12-18.md): every test that passed only on its retry in the thirteen runs measured there, and the four WebKit scanner findings, taken to a root cause. Branch `tst/flake-fixes` on top of `tst/phase1-baseline` (`f57ccba0`), one commit per test (two for the invitation, 2.9). Test code and the local stack only: no product code, timeout, retry count or assertion was changed, and no test is skipped. Where the cause is in the product it is described for its owner in section 3 and the test waits for what a person would wait for.

Sources: the Playwright traces in the artifacts of the runs named below (action log, DOM snapshots and network entries of the failed first attempt), the job logs, the code, and three small local probes with Playwright 1.64 (Chromium 156, WebKit 27.2) that are not part of the repository. No hosted project, deployment, account or user data was read. Line numbers of tests are those of the baseline (`f57ccba0`).

## 1. Summary

| #   | Test (baseline line)                                                                      | Root cause                                                                                          | Kind                   | Result                                  |
| --- | ----------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- | ---------------------- | --------------------------------------- |
| 1   | `[phone] storage-gallery.spec.ts:238` glass door                                          | The test needs 27 s (median) of its 30 s; a slow runner takes about 36 s                            | Test at its limit      | Fixed: one picture, a test per bottle   |
| 2   | `[phone] scan-sessions-api.spec.ts:348` server-side cap                                   | Two specs made the same "unique" photo size; the fake model counts per size                         | Test isolation         | Fixed: sizes handed out by the stack    |
| 3   | `[desktop] drink.spec.ts:116` filter                                                      | A press made while React waits for a view transition to start is dropped                            | Product, hit by a race | Test waits; hand-off 3.1                |
| 4   | `[desktop] filters.spec.ts:254` sort                                                      | The same                                                                                            | Product, hit by a race | Test waits; hand-off 3.1                |
| 5   | `[phone] scan.spec.ts:512` batch                                                          | The audit measured a toast while it faded out                                                       | Test race              | Fixed: audit once the screen is at rest |
| 6   | `[desktop] home-hero.spec.ts:158` photo slot                                              | A sheet reopened before its `close` event arrived is shut again by that event                       | Product, hit by a race | Test waits; hand-off 3.2                |
| 7   | `[phone] admin-mobile.spec.ts:124` header and tab bar                                     | A tap made while the menu was sliding up landed on the link below                                   | Test race              | Fixed: tap once the menu stands still   |
| 8   | WebKit `scanner2.spec.ts:821` paused photo, `:924` sign-out                               | Playwright's WebKit context is a private window: no files in IndexedDB                              | Test set-up            | Fixed: a persistent context in WebKit   |
| 9   | WebKit `scanner2-recovery.spec.ts:225` reading taken over                                 | Under WebKit an intercepted upload is re-sent by `route.fetch()` without its files: 422, not a hang | Test set-up            | Not changed; hand-off 3.3               |
| 10  | WebKit `scanner2-photos.spec.ts:328` invitation                                           | Measured while the invitation was still on its way up (its own entrance, not the review's)          | Test race              | Fixed in two steps; margin: 3.5         |
| 11  | WebKit `scanner2-profiles.spec.ts:320` leaving and coming back (new, not in the baseline) | Leaving cancels the profile request; the screen then refreshes a page that is going away            | Product, WebKit only   | Not changed; hand-off 3.4               |

## 2. Per test

### 2.1 `storage-gallery.spec.ts:238` — a glass door does not get in the way of choosing a bottle

One picture of a full cooler, three bottles taken out through the glass and put back in turn, in one 30 s test.

- Traces of the three failed first attempts (runs 49367063492, 49817041816, 50295380176; 3D shard 2, phone): 9.8 to 11.3 s from `goto` to the first frame and the shader warm-up, then 7.5 to 9 s for each bottle (tap, the bottle comes forward, Escape, back to `idle`): about 36 s in all. The time ran out during the third bottle's way back, which is the "`returning`" the baseline saw. Nothing stalls: every step completes, slowly.
- The same test in a quick run (50311573229): 18.6 s, of which 6 s for the picture and about 4 s per bottle.
- So the test is at its limit by construction, as its neighbour at `:129` was before it was given 60 s. A longer timeout was not an option here.

Fix (`2d60c316`): the picture is opened once in `beforeAll` (which has its own 30 s) on a page with the project's own options, and each bottle is its own test in a serial group: 4 to 9 s of 30 s each. The picture, the three bottles (first, middle, last) and the three assertions per bottle are the same. If one fails, the group is run again from the start in a new worker, as a retry of the old test did. The file has two tests more per project (the count in `docs/sprints/smart-cellar-3d/README.md` line 135, "34 tests", is two short of this now; that file is not this workstream's).

### 2.2 `scan-sessions-api.spec.ts:348` — a scan without a session is exactly what it was

The test scans one photo and expects the fake model to have been asked once about it; it counted two.

The fake model (`scripts/local-stack/mock-supabase.mjs`) knows a photo by its size and keeps its answers and its list of calls for as long as the stack lives. Twelve spec files and one helper each made "unique" sizes with a formula of their own: a base, the worker index, a counter and the clock modulo a prime (or a random part).

Isolation is the cause, as far as the artifacts can prove it:

- The failed attempt's photo was 517 × 587 (the `evaluate` argument in the trace). In `scan-sessions-api` that is worker 0, third size of the worker, clock modulo 89 = 80; the trace's wall clock at that call contains such a millisecond.
- The log of core shard 2 gives the order on that worker: `scan-resolver.spec.ts:145` (ended 19.6 s before), then three tests of `scan-sessions-api`. `scan-resolver`'s formula (`440 + 43w + 3c + clock % 83`, `580 + 7c + 17w`) gives its first photo on worker 0 the height 587 and a width of 443 to 525, and that test scans its photo once.
- No other generator in that shard reaches a height of 587 before the failure. The other test's width is not recorded anywhere, so the last step (that it was 517, one chance in 83) is inferred, not read.

Two more ways the old sizes could meet, seen in the code: a worker's counter starts again when the worker is replaced after a failure, and `sprint-q` and `sprint-s` had no counter at all (two photos in one millisecond class were one size).

Fix (`c2328280`): uniqueness is decided where it is remembered. The stack hands out a serial number per kind of photo (`POST /__test/openai/size`) and never the same one twice; `e2e/photo-size.ts` turns it into a size inside the block of its kind (label, batch, small, kit, lettered, feedback). The blocks do not overlap, no spec's fixed size lies inside one, each stays in the range its specs used before, and running out of a block is an error, never a wrap-around. All twelve specs and `scanner2-kit.ts` use it. No assertion changed.

### 2.3 `drink.spec.ts:116` and `filters.spec.ts:254` — a press that is not heard

Both tests press two things in the filter sheet in quick succession, and the second press had no effect:

| Run         | Test          | First press             | Second press, how much later | What was seen                                                        |
| ----------- | ------------- | ----------------------- | ---------------------------- | -------------------------------------------------------------------- |
| 50311573229 | `drink:116`   | chip "Ready now" (off)  | chip "Drink soon", 103 ms    | "Drink soon" never chosen; the list kept all five wines              |
| 49275795517 | `drink:116`   | chip of the step before | next chip, same pattern      | The list kept all five wines where one was expected                  |
| 49278812173 | `filters:254` | sort chip "Wine name"   | "Show 5 wines", 73 ms        | The sheet stayed open and covered "Filter"; the test ran out of time |

In each trace Playwright reports the second click as done, with no retry, and the DOM snapshots around it still show the page as it was before the first press.

The mechanism, read in the code:

- `features/cellar/cellar-screen.tsx:211-218` puts every filter and sort change in `startTransition`, and each card is in a `<ViewTransition>` (`:516`), so the commit of such a change starts a view transition.
- React switches its event handling off in the before-mutation phase of a commit and on again at the end of the mutation phase. Without a view transition these follow each other at once. With one, React hands the mutation phase to `document.startViewTransition`, and the browser calls it only after it has captured the old page: a frame at best, 100 ms and more on a busy runner. Read in `react-dom` 19.3.0 as installed (`cjs/react-dom-client.development.js`: events off at line 14898, the hand-over at 19589-19604, events on again at 19780, and `dispatchEvent` doing nothing while they are off at 26139). The App Router runs the build of React that Next bundles, which was not read line by line.
- A press that arrives in that gap reaches the page and is ignored by React: no handler, no error.

That it is React and not the browser or Playwright was checked with a probe (plain page, `document.startViewTransition`, 25 timings: a second click 0 to 700 ms after the first, or right after it with the transition starting 20 to 240 ms later and holding rendering for up to 500 ms): no click was lost. A click either arrived before the transition began or Playwright held it until the transition had finished.

Fix in the tests (`21782cd6`, `a238ff7d`): `choose()` in `e2e/helpers.ts` presses a chip and waits until the chip shows the choice (`aria-pressed`). That is the moment the mutation phase has run, so events are on again, and it is what a person sees before pressing the next thing. `drink:116` uses it for its seven chips, `filters:254` for its three. No timeout, and the assertions on the list are unchanged. The product side: section 3.1.

### 2.4 `scan.spec.ts:512` — a batch of different wines

The audit at the end of the test reported one `color-contrast` violation in run 49284345775.

- The violating node is the text of a toast (`.pointer-events-auto.py-2\.5.pl-5:nth-child(1) > span`, the toast of `ui/toast.tsx`).
- The DOM snapshots around the audit: two "Added 1 bottle…" toasts, one 1.6 s later, none 0.1 s after that. The audit ran 80 ms after the press on the summary button, in the stretch in which the last toast faded out (its opacity animates to 0).
- A half-transparent text over the page has less contrast than the same text at rest; at rest the toast passed in every other audit of this spec.

So: an audit of a moving screen, not a contrast fault. Fix (`da9066b8`): before the audit the test waits until the summary stands still (`settled`) and until no message is left on the screen (`messagesGone` in `e2e/helpers.ts`; a plain message leaves by itself after 3.5 s). The audit and its rules are the same. What this does not do: audit the toast itself at rest; no test does that on purpose today (a gap, for RED).

### 2.5 `home-hero.spec.ts:158` — the photo slot opens the sheet by keyboard too

The test closes the photo sheet with its Close button, waits until it is hidden, then focuses the slot and presses Enter; the sheet was not visible afterwards (run 49842450470).

The trace: the sheet was hidden at one moment, Enter came 17 ms later, the sheet's state went back to open (`data-closing` cleared 41 ms after it was hidden), and the dialog was closed again at once, with no console error. `ui/sheet.tsx` closes the native dialog in an effect (`el.close()`, lines 71-72), which queues the dialog's `close` event; its handler (lines 118-120) calls `onClose()` whenever the sheet is open. Opened again before the queued event is delivered, the sheet takes the first closing's event for a new one. Section 3.2.

Fix in the test (`baae3d9d`): `heardClosing()` in `e2e/helpers.ts` listens for the dialog's `close` event, and the test waits for it before it opens the sheet again. Everything the test checked is still checked.

### 2.6 `admin-mobile.spec.ts:124` — the header and tab bar reach every page

After a tap on "Wine Master Database" in the menu the page was `/admin/bottle-photos` (run 49275795517).

The trace: the menu had been closed with Escape and was opened again 40 ms later; Playwright found the link "stable" 90 ms after the menu opened, while the sheet's entrance (`sheet-in`, 32 px upward in 260 ms, `globals.css:400-423`) was still running, and by the time the tap was made the list had moved up: the point belonged to the next link, "Bottle photos". The app did what the tap asked.

Fix (`db33e9bc`): every time the test opens the menu it waits until the menu is visible and its animations have finished (`settled`), then taps. It also waits for the previous closing to be heard before opening the menu again (`heardClosing`): that is the pattern of 2.5, 40 ms apart here, and although it is not what failed in this run it would have failed the same way.

### 2.7 WebKit `scanner2.spec.ts:821` and `:924` — a photo kept on the device

Both tests expect one photo of the batch in IndexedDB and found `{ items: 2, photos: 0 }`, on both attempts, with no console error (the store does not throw; the app then behaves as documented for a private window).

Checked again with a probe on WebKit 27.2 (Playwright build 2370): in Playwright's ordinary context, putting a `File` into an object store ends in a transaction error; in a context with a profile on disk the same code stores it. This is what `docs/sprints/scanner-2/REPORT-A2.md` §7 reported.

Fix (`e5f7e995`): `e2e/device-files.ts` extends `test` with an option, `test.use({ deviceFiles: true })`. In WebKit such a test gets a persistent context on a new, empty profile folder that is removed afterwards, with the project's own options (the phone's size, the proxy, the blocked service worker); in Chromium nothing changes. Only these two tests ask for it, so the other 66 WebKit tests run as before. A test still starts with nothing and leaves nothing.

One thing to keep in mind: a persistent WebKit launch takes an unknown command-line argument for an address to open ("Initial load failed"). The WebKit project sets its own `launchOptions` (the proxy only), so the main config's `--no-sandbox` does not reach it; if that changes, these two tests will say so.

### 2.8 WebKit `scanner2-recovery.spec.ts:225` — not changed

The baseline wrote that `route.fetch` "never returned". It did return: in the trace of run 50311573229 the request the test re-sent with `route.fetch()` was answered **422 in 239 ms**, so the test's counter of good answers stayed 0 and its 30 s poll ran out. The re-sent body (990 bytes) has its two file parts, `photo` and `thumb`, present and empty. The page's own first upload, passed on with `route.continue()`, got 200. So under WebKit Playwright does not hand the files of an intercepted multipart upload to `route.fetch()`. The app is not involved, and a product fault in recovery is neither shown nor excluded by this test in WebKit. It would also need a device that keeps files (2.7). Section 3.3.

### 2.9 WebKit `scanner2-photos.spec.ts:328` — the invitation above the Add bar

First attempt in run 50311573229: the invitation's lower edge at 520.79 px, the top of the fixed Add bar at 516 px. The retry passed.

Confirmed: a measurement of something that is still moving, not a fault of the layout at rest. It took two steps to get there, and the first was not enough.

Two things move when the review appears:

- its parts arrive with `.reveal` (`globals.css:441-444`: 10 px upward over 460 ms, each part 50 ms after the one before), CSS animations the browser runs;
- the invitation has an entrance of its own (`features/scan/photo-invite.tsx:180-187`): a `motion.section` that starts transparent and 8 px low and comes up on a spring (`spring.glide`, `ui/motion.ts:12`). The library (`motion` 14.1.0) hands only the fade to the browser; it steps the move itself, frame by frame, beginning with the first frame the browser draws after the element is there, and writes `transform: none` when it is done (`motion-dom`, `render/html/utils/build-transform.mjs`).

The first fix (`66f9dce9`) waited for the review's CSS animations (`settled`) and then measured. It passed its first attempt in run 50513004371 and failed it in run 50516259250: lower edge 516.47 px against 516. The trace of that attempt:

- `settled` took 837 ms, and in that time WebKit drew nothing (the screencast has no frame from 2.2 s before `settled` began until 47 ms after it returned). The CSS animations ended by the clock; the spring had not begun, because no frame had been drawn.
- The DOM snapshots have the invitation at `translateY(8px)` up to the end of `settled`, at `translateY(4.098711px)` when its box was asked for and at `translateY(2.468572px)` in the next one.
- The measured lower edge, 516.4686 px, is 514 px plus that last offset to the fifth decimal. So the invitation comes to rest with its lower edge at 514 px, 2 px above the bar, and what failed the assertion was the 2.47 px it still had to go. The baseline's 520.79 px is the same resting place, 6.79 px from it.

Fix (`66f9dce9`, then `272e883c`): the test waits until the review stands still (`settled`) and until the invitation has arrived (`arrived()` in `e2e/helpers.ts`: its computed `opacity` is 1 and its `transform` is `none`, the state the library leaves it in), then measures. The four assertions on the place of the invitation are the same, and nothing was given more time. This is the race `docs/sprints/redesign-2/RISK-REGISTER.md` R29 names for Chromium. What the numbers say about the layout itself: section 3.5.

### 2.10 New in WebKit: `scanner2-profiles.spec.ts:320` — not changed

Not one of the tests above. "Leaving while a profile is being written and coming back" passed its first attempt in the baseline's one WebKit run and failed it in two of the three WebKit runs of this branch (section 5), passing on the retry both times. This change touches the test only through its photo sizes; whether that moved its timing is not known, and the cause below is in code this change does not touch.

`page.goto("/profile")` ended with WebKit's "Frame load interrupted" (in a later run: "interrupted by another navigation to /scan"). The trace of run 50513004371, in order:

- the second wine's profile is being written: `POST /api/v1/cellar/<id>/insight`, held 4 s by the fake model, as the test wants;
- the test leaves with a full page load; 12 ms later WebKit cancels that request ("Load request cancelled"), while the page's own scripts still run;
- 21 ms after the navigation starts the console has "Failed to fetch RSC payload for …/scan. Falling back to browser navigation. TypeError: Load failed";
- 60 ms after the navigation starts the page asks for the document `/scan`, which takes the place of `/profile`. The test then stands on `/scan`.

Read in the code: the cancelled request ends the profile queue's run as a failure (`features/scan/use-enrichment.ts:83-92`, `outcomeOfError`); a run in which at least one profile was written, here the first wine's, ends by telling the screen (`features/scan/enrichment.ts:391-394`, `onSettled`), and the screen answers with `router.refresh()` (`use-enrichment.ts:182`). That refresh is asked of a page that is already leaving, so it fails, and the framework's router answers a failed refresh by loading the current address in full. In Chromium the page is gone before any of this can run. A fault in the product that only WebKit shows: section 3.4.

## 3. For the owners of the product

Nothing in the product was changed. These are described so that the owner can decide.

### 3.1 The cellar list: a press right after a filter or sort choice can be lost

- **Where.** `apps/web/src/features/cellar/cellar-screen.tsx:211-218` (`setFilters`, `setSort` in `startTransition`) with the `<ViewTransition>` around each card (`:516`); the presses that get lost are those of `cellar-filters.tsx`: the chips (`:166`, `:189-197` and the groups below) and "Show N wines" (`:270`). It holds for any press anywhere in the page during the gap, not only in the sheet.
- **Repro.** `/cellar` with a few wines, open "Filter", press two chips, or a sort chip and "Show N wines", within about a tenth of a second (two `click()` calls in a row in a test, or a slowed-down processor). The second press does nothing: no change, no error.
- **Cause.** Section 2.3: React ignores events between its before-mutation phase and the moment the browser lets a view transition's update run.
- **How much it matters.** A person rarely presses twice within a frame or two; on a slow phone the gap is longer, and "choose a sort, press Show" is exactly the quick pair. Low to medium.
- **Options.** Show the chip's own state at once and move only the list in the transition (the list reads a deferred copy of the filters); or no view transition while the sheet is open; or accept it. Whichever is chosen, `choose()` in the tests can stay: it waits for what is shown.

### 3.2 The sheet: opened again within a moment of closing, it closes again

- **Where.** `apps/web/src/ui/sheet.tsx:64-74` (the effect that calls `el.close()`) and `:118-120` (`onClose={() => { if (open) onClose(); }}`).
- **Repro.** Close a sheet and set its `open` to true again before the dialog's queued `close` event is delivered (17 ms and 40 ms in the two traces; by hand it needs a key held ready). The sheet opens and shuts.
- **Cause.** The handler cannot tell the event of its own `el.close()` from a close the browser made.
- **How much it matters.** Low: every sheet of the app goes through this component, but the window is a few milliseconds.
- **Option.** Let the handler act only when the dialog really is closed (`!dialog.current.open`), or mark the component's own `close()`.

### 3.3 SCN: the WebKit recovery test needs another way to lose an answer

`scanner2-recovery.spec.ts:225` cannot work in WebKit as written (2.8). Ways that keep its meaning (the server answered, the page never heard): hold the answer back in the WebKit proxy (`e2e/webkit-csp-proxy.mjs`) instead of in `page.route`; or let the request through and make the fake model answer after a delay during which the test reloads the page; or build the multipart body again in the test for `route.fetch()`. It also needs `deviceFiles` (2.7). Until then the test says nothing about recovery in WebKit, and the WebKit job stays red on it.

### 3.4 SCN: in WebKit, leaving the batch's last screen by a full page load can end on `/scan` again

- **Where.** `apps/web/src/features/scan/use-enrichment.ts:182` (`onWritten(kept, () => router.refresh())`), called from `apps/web/src/features/scan/enrichment.ts:391-394` at the end of every run of the profile queue that wrote or reused at least one profile, also when the run ended because its request was cut off.
- **Repro.** WebKit (the WebKit scanner job; Safari was not tried). Add a batch of two wines, wait until the first profile is there and the second is being written, then load another page in full: an address, a bookmark, a link from outside, or `page.goto("/profile")` as `scanner2-profiles.spec.ts:320` does. The first attempt of that test ended on `/scan` in two of the three WebKit runs of this branch. A tap on the tab bar is a navigation inside the app and is not affected.
- **Cause.** Section 2.10: the navigation cancels the profile request, the queue's run ends, the screen asks the router to refresh a page that is leaving, the refresh fails, and the router's answer to that is a full load of the current address, which replaces the one the person asked for. The last step is the framework's; asking for a refresh at that moment is the app's.
- **How much it matters.** Low to medium: nothing is lost or paid twice (the test's retry shows the profile is found afterwards), but the person is taken back to the scanner once. Whether Safari on a phone behaves as Playwright's WebKit does here is not known.
- **Options.** Do not refresh when the run ended on a failed request (only when the queue is done), or not once the page is being left (`pagehide`); either keeps the refresh for the case it is there for.
- **The test** is left as it is: it does what a person can do, and what it meets is the product's. It passes on its retry, so the WebKit job counts it as retried until this is decided.

### 3.5 SCN: the invitation clears the Add bar by 2 px

Not a fault, a margin (2.9). On the review of a new wine, in WebKit at the phone project's size, the invitation comes to rest with its lower edge at 514 px and the fixed Add bar begins at 516 px. `scanner2-photos.spec.ts` asserts "on the first screen above Add" as `≤`, so it holds with 2 px to spare: one more line of text above the invitation, or a larger text size, puts it under the bar and fails the test for a real reason. While it arrives (the 8 px of its entrance, fading in) its lower edge is under the bar's top for a part of a second; the test does not measure it then, and whether that moment matters is not something these runs say.

## 4. Checks

Local (Windows 11, Node 22.24, no Docker, so no local stack and no local end-to-end run):

| Check                                                            | Result                                                                                                  |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Prettier on the 28 touched files (line endings left as they are) | pass                                                                                                    |
| ESLint on the touched files                                      | pass                                                                                                    |
| `tsc --noEmit` in `apps/web`                                     | pass                                                                                                    |
| Register tests (`vitest run src/server/system`)                  | 27 of 27 with a longer local timeout; 2 time out at the default 5 s on this machine, as in the baseline |
| `pnpm architecture:inventory`                                    | no change                                                                                               |
| `pnpm architecture:impact`                                       | "No structural change against `origin/main`"                                                            |
| Whole-repository `format:check` and `pnpm test` on this machine  | not repeated: they fail here for the reasons of the baseline (§4); the pull request's Linux job decides |

The register (`registry.ts`) is not changed: the change adds test helpers and one route of the test-only local stack, no component, table, route, job, host, environment variable or dependency.

## 5. Results in CI

Three runs of the `CI` workflow started by hand on this branch (`workflow_dispatch`; `features: off`, `profile: approved`, `webkit_scanner: true`), the three that were allowed, none re-run. Runs A and B are on `66f9dce9`, before the second step of 2.9; run C is on `272e883c`, with it. The numbers come from each job's `retry-report.json`.

| Run | Id          | Head       | Chromium, 14 shards | WebKit scanner job                    | End-to-end job minutes (core / 3D / WebKit) |
| --- | ----------- | ---------- | ------------------- | ------------------------------------- | ------------------------------------------- |
| A   | 50513004371 | `66f9dce9` | all green           | red: 2.8 failed; 2.10 retried         | 113 / 83 / 12                               |
| B   | 50516259250 | `66f9dce9` | all green           | red: 2.8 failed; 2.9 and 2.10 retried | 114 / 92 / 11                               |
| C   | 50520241388 | `272e883c` | all green           | red: 2.8 failed; nothing retried      | 117 / 92 / 12                               |

The workflow's result is "failure" in all three because of the WebKit job, which is a job of its own that nothing waits for; every other job passed, the end-to-end result included.

### 5.1 Totals

|                                 | Run A                       | Run B                       | Run C                       |
| ------------------------------- | --------------------------- | --------------------------- | --------------------------- |
| Chromium: tests                 | 1,798 (1,396 core + 402 3D) | 1,798 (1,396 core + 402 3D) | 1,798 (1,396 core + 402 3D) |
| Chromium: passed first time     | 1,568                       | 1,568                       | 1,568                       |
| Chromium: passed only on retry  | 0                           | 0                           | 0                           |
| Chromium: failed                | 0                           | 0                           | 0                           |
| Chromium: skipped               | 230                         | 230                         | 230                         |
| WebKit: tests                   | 68                          | 68                          | 68                          |
| WebKit: passed first time       | 66                          | 65                          | 67                          |
| WebKit: passed only on retry    | 1                           | 2                           | 0                           |
| WebKit: failed on both attempts | 1                           | 1                           | 1                           |

For comparison, the baseline: a retry somewhere in 8 of the 13 Chromium runs measured there, and in its one WebKit run 64 passed first time, 1 on retry and 3 failed. The four tests more than the baseline's 1,794 are the glass door's (2.1). Three runs without a retry do not prove that none is left: the rarest of these tests failed once in thirteen runs.

### 5.2 First attempt of each test, per run

"pass" and "FAIL" are the first attempt, with its duration; what the retry did is in brackets.

| #   | Test                                         | Project | Run A                      | Run B                      | Run C                      |
| --- | -------------------------------------------- | ------- | -------------------------- | -------------------------- | -------------------------- |
| 1   | glass door: the first bottle                 | phone   | pass 7.0 s                 | pass 3.9 s                 | pass 5.2 s                 |
| 1   | glass door: the first bottle                 | desktop | pass 4.5 s                 | pass 4.1 s                 | pass 4.0 s                 |
| 1   | glass door: the bottle in the middle         | phone   | pass 4.7 s                 | pass 2.8 s                 | pass 3.3 s                 |
| 1   | glass door: the bottle in the middle         | desktop | pass 1.8 s                 | pass 1.8 s                 | pass 2.3 s                 |
| 1   | glass door: the last bottle                  | phone   | pass 4.1 s                 | pass 2.6 s                 | pass 2.2 s                 |
| 1   | glass door: the last bottle                  | desktop | pass 2.7 s                 | pass 2.3 s                 | pass 2.0 s                 |
| 2   | `scan-sessions-api` a scan without a session | phone   | pass 2.9 s                 | pass 3.7 s                 | pass 2.9 s                 |
| 2   | `scan-sessions-api` a scan without a session | desktop | pass 3.5 s                 | pass 3.6 s                 | pass 5.0 s                 |
| 3   | `drink` filter and sort                      | phone   | pass 11.6 s                | pass 9.8 s                 | pass 10.8 s                |
| 3   | `drink` filter and sort                      | desktop | pass 20.7 s                | pass 15.5 s                | pass 17.4 s                |
| 4   | `filters` sorting                            | phone   | pass 8.7 s                 | pass 6.2 s                 | pass 9.4 s                 |
| 4   | `filters` sorting                            | desktop | pass 11.7 s                | pass 8.5 s                 | pass 8.7 s                 |
| 5   | `scan` batch of different wines              | phone   | pass 15.0 s                | pass 21.1 s                | pass 15.1 s                |
| 5   | `scan` batch of different wines              | desktop | pass 19.0 s                | pass 20.4 s                | pass 22.7 s                |
| 6   | `home-hero` photo slot                       | phone   | pass 10.1 s                | pass 6.2 s                 | pass 8.9 s                 |
| 6   | `home-hero` photo slot                       | desktop | pass 8.6 s                 | pass 7.5 s                 | pass 8.4 s                 |
| 7   | `admin-mobile` header and tab bar            | phone   | pass 11.1 s                | pass 7.9 s                 | pass 9.8 s                 |
| 7   | `admin-mobile` header and tab bar            | desktop | skipped (phone only)       | skipped (phone only)       | skipped (phone only)       |
| 8   | `scanner2` paused photo                      | phone   | pass 10.6 s                | pass 12.4 s                | pass 11.0 s                |
| 8   | `scanner2` paused photo                      | desktop | pass 12.3 s                | pass 11.5 s                | pass 12.6 s                |
| 8   | `scanner2` paused photo                      | WebKit  | pass 14.7 s                | pass 13.9 s                | pass 15.5 s                |
| 8   | `scanner2` sign-out                          | phone   | pass 6.9 s                 | pass 9.9 s                 | pass 9.3 s                 |
| 8   | `scanner2` sign-out                          | desktop | pass 7.3 s                 | pass 8.4 s                 | pass 10.1 s                |
| 8   | `scanner2` sign-out                          | WebKit  | pass 13.1 s                | pass 12.1 s                | pass 12.8 s                |
| 9   | `scanner2-recovery` reading taken over       | phone   | pass 9.8 s                 | pass 14.4 s                | pass 12.5 s                |
| 9   | `scanner2-recovery` reading taken over       | desktop | pass 10.7 s                | pass 15.2 s                | pass 13.2 s                |
| 9   | `scanner2-recovery` reading taken over       | WebKit  | FAIL 40.2 s (retry failed) | FAIL 39.5 s (retry failed) | FAIL 39.6 s (retry failed) |
| 10  | `scanner2-photos` invitation                 | phone   | pass 4.9 s                 | pass 7.1 s                 | pass 5.1 s                 |
| 10  | `scanner2-photos` invitation                 | desktop | pass 5.3 s                 | pass 6.5 s                 | pass 6.7 s                 |
| 10  | `scanner2-photos` invitation                 | WebKit  | pass 9.9 s                 | FAIL 8.5 s (retry passed)  | pass 10.5 s                |
| 11  | `scanner2-profiles` leaving and coming back  | phone   | pass 15.0 s                | pass 20.0 s                | pass 17.6 s                |
| 11  | `scanner2-profiles` leaving and coming back  | desktop | pass 17.3 s                | pass 17.2 s                | pass 22.6 s                |
| 11  | `scanner2-profiles` leaving and coming back  | WebKit  | FAIL 19.5 s (retry passed) | FAIL 19.8 s (retry passed) | pass 24.7 s                |

What this does and does not show:

- Tests 1 to 8: first-time passes in every run and project. The glass door's three tests take 2 to 7 s each where the one test took 27 s (median) of 30 s.
- Test 9 fails as section 2.8 says it must until SCN changes it (3.3); it is the only reason the WebKit job is red in run C.
- Test 10: the second step has one WebKit run behind it (C). The first step passed one run and failed the next, so one pass is not proof; the trace of run B is (2.9).
- Test 11 is the product's (3.4): two of three first attempts in WebKit ended on `/scan`.

### 5.3 WebKit scanner job, per spec

Passed first time / passed only on retry / failed on both attempts.

| Spec                          | Tests | Run A      | Run B      | Run C      |
| ----------------------------- | ----- | ---------- | ---------- | ---------- |
| `scanner2-photos.spec.ts`     | 6     | 6 / 0 / 0  | 5 / 1 / 0  | 6 / 0 / 0  |
| `scanner2-placement.spec.ts`  | 16    | 16 / 0 / 0 | 16 / 0 / 0 | 16 / 0 / 0 |
| `scanner2-profiles.spec.ts`   | 4     | 3 / 1 / 0  | 3 / 1 / 0  | 4 / 0 / 0  |
| `scanner2-quantities.spec.ts` | 6     | 6 / 0 / 0  | 6 / 0 / 0  | 6 / 0 / 0  |
| `scanner2-recovery.spec.ts`   | 6     | 5 / 0 / 1  | 5 / 0 / 1  | 5 / 0 / 1  |
| `scanner2-security.spec.ts`   | 3     | 3 / 0 / 0  | 3 / 0 / 0  | 3 / 0 / 0  |
| `scanner2.spec.ts`            | 27    | 27 / 0 / 0 | 27 / 0 / 0 | 27 / 0 / 0 |

### 5.4 The pull request's own checks

Format, lint, types and unit tests, the architecture register, the database jobs, the secret scan and the rest passed on `66f9dce9` (run 50512992533) and again inside run C on `272e883c`. End-to-end jobs do not run on a pull request; the three runs above are that evidence.
