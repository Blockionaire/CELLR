# Scanner 2.0 — acceptance on a real phone

For the owner. Nothing in this sprint was tried on a physical device: every test ran in a desktop Chromium
drawing phone-sized pages against a local stack with a programmed model. This is the list of what only a
phone can show, and what must be in place before the list means anything.

## 0. Before you start: which environment

**The Preview that Vercel builds for the pull request is not a valid place for this test as it stands.**

- Its address is the branch's stable Preview address shown in the Vercel comment on the pull request.
- By `docs/SETUP.md` the Supabase variables are set for Production and Preview together. Unless a branch value
  overrides them, that Preview talks to the **production** database. Which database it actually uses could not be
  read from here (the Vercel project's variables were not accessible to the agent): **check it first**, in the
  browser's network panel (which Supabase host the requests go to).
- Neither database has migrations 0060 and 0061 (read on 2026-12-02: staging's history ends at 0055, like `main`).
  Without them the app runs in its fallback: a batch is kept on the device only, no server session, adds without a
  key, bottle photos without stored roles or withdrawal. **A test in that state says nothing about sessions,
  once-only adds, recovery of readings, or the photo lifecycle.** The Bulk Scan screens themselves do work in it.

What it takes to test the new server side, as steps for the owner (the agent changed no configuration, applied no
migration and created no deployment):

1. A shielded Preview on the **staging** project, exactly by
   [`sommelier-3-mega/STAGING_PREVIEW.md`](../sommelier-3-mega/STAGING_PREVIEW.md) (branch-scoped variables, allow-list
   of testers, a model key of its own with a hard spend limit, the isolation proof of its section D).
2. On staging, by `docs/MIGRATIONS.md` §2: apply `20261210000060_scan_sessions.sql`, then
   `20261211000061_bottle_photo_roles.sql`. Check: `supabase migration list` shows both; the purge job
   `scan-sessions-purge` is scheduled.
3. Leave `CELLR_BULK_SCAN` unset (open). To see the Premium gate once, set it to `premium` on that branch only, after
   step 2, and unset it again.
4. A test account: sign in with an allow-listed address, create a household, add one storage place with a rack
   (for example 4 × 6) and, for the 3D checks, a place with a template.
5. Have 20 real bottles (or labels) at hand, at least two of the same wine and one you already own in the test cellar.

How to tell you are not in the fallback: after the first Bulk photo, the network panel shows `POST …/scan-sessions`
answered with a session id (not `session: null`), and every `POST …/scans` of the batch carries `sessionId`.

## 1. Checklist

Each line: do it, look, tick or note. iPhone first (Safari, then installed to the Home Screen), then one Android phone.

### Camera and permissions

- [ ] First visit to Scan: no camera prompt until "Use the camera" is tapped. Allow: the picture appears.
- [ ] Take three photos in a row in Bulk: the camera is not asked for again, the picture never freezes.
- [ ] Switch to another app and back: the camera comes back by itself, without a second prompt.
- [ ] Deny the camera in settings: the screen says so, and the shutter opens the phone's own camera.
- [ ] Home Screen app: the same four checks. Note whether iOS asks again after the app was closed.
- [ ] Open the scanner ten times in a row (from Cellar, tap Scan): the shutter is there at once every time. Note any
      visit where it takes noticeably longer (an unexplained delay of about half a second was seen in emulation,
      roughly one visit in ten).
- [ ] The framing brackets and the tray never cover the label you are aiming at (also on a phone with a notch).

### Single scan and quantity

- [ ] One label: the review opens, the wine is right, "Add 1 bottle" is in reach without scrolling.
- [ ] Set the quantity to 3: "Add 3 bottles". Three bottles in the cellar, one reading in the network panel.
- [ ] Tap the price field: the keyboard opens and the fixed "Add" bar does not cover the field you are typing in.
- [ ] Scroll to the very end: "Try another photo" can be tapped; nothing is hidden under the bar or the tab bar.

### A complete batch of 20

- [ ] Take 20 photos without leaving the camera. Each tap answers at once (flash; a tick on Android). Note any lag.
- [ ] The tray follows the newest photo; the counter ends at 20/20; the shutter is then disabled and says why.
- [ ] "Review": the four numbers add up to 20. Approve the confident ones on their rows, set one to 2 bottles.
- [ ] Two photos of the same wine: "Merge?" asks first; after yes the row shows the sum. Undo it: both rows are back
      with their own numbers.
- [ ] "Add N reviewed bottles": choose the place, confirm. The rows move to "Added"; the count in the cellar matches.
- [ ] Open the rest one by one: "Confirm & next" goes straight on. Skip one. The last screen's numbers are right.
- [ ] The phone stays cool and the list scrolls smoothly with 20 rows. Note the phone model if it does not.

### Closing, reopening, losing the network

- [ ] Mid-batch, with photos still being read: close the app (swipe it away). Reopen: "An unfinished batch is
      waiting". Continue: the rows are as you left them; photos that were being read are either read (recovered from
      the server, no second reading in the network panel) or wait for "Read them now". Nothing was added twice.
- [ ] Lock the phone for a minute mid-batch and unlock: the same.
- [ ] Airplane mode: the screen says you are offline; photos taken now are kept and fail with "no connection". Back
      online: nothing is sent by itself; "Try again" reads them.
- [ ] Open the same batch in a second tab: one of the two says the batch is open elsewhere and does not write.
- [ ] A private window: scanning works; a reload loses the batch (expected: the device keeps nothing there).

### Bottle photography

- [ ] After a wine without a picture is recognised: the invitation is right under the wine, clearly optional.
- [ ] "Take a photo" opens the camera, "Choose from library" the library (if "Take a photo" opens the chooser
      instead, note the phone and browser: that is a known uncertainty).
- [ ] One front photo is enough to send; add a back and an extra one; the three places are named.
- [ ] A deliberately blurred or dark photo gets advice and can still be kept; the same file twice is refused.
- [ ] Skip is one tap; the bottles are added either way; a wine with a picture, or one you sent photos of, is not asked.
- [ ] In Bulk the invitation is one quiet row per wine; "not now" stops it for the rest of the batch.
- [ ] On the wine's page: "Photos received", and "Withdraw my photos" removes them (needs migration 0061).

### Individual placement and the 3D cellar

- [ ] From an empty spot in a rack ("add a bottle here") → Scan: the bottle lands on exactly that spot.
- [ ] The same with a quantity of 3: the first on the spot, the next on the following free spots, said on the last
      screen.
- [ ] In a batch review, choose a place and an exact spot for one wine; another wine into another place.
- [ ] Choose an exact spot on one photo, go back to the batch without adding, open another photo: it has no spot
      chosen, and "Add reviewed" does not mention one.
- [ ] Choose a spot, have someone else (or a second device) fill it, then add: you are told the spot was taken and
      nothing is placed elsewhere without you choosing.
- [ ] More bottles than the place has room: the rest are "not placed yet", and the last screen says how many.
- [ ] Open the 3D cellar: every bottle is where the screens said.

### Look and motion

- [ ] Light and dark mode, indoors and outdoors: everything readable, the burgundy and gold as intended.
- [ ] One-handed on a large phone: shutter, "Review", "Add", approve and "Confirm & next" are all in thumb reach.
- [ ] Transitions feel quick and never in the way; with "Reduce Motion" switched on nothing slides, nothing is lost.

## 2. What to send back

For anything that fails: the phone and OS version, browser or Home Screen, the step, and a screenshot or screen
recording. For timing complaints, the network panel's waterfall of that step helps most.
