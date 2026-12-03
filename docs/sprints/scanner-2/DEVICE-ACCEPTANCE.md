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
- Neither database has migrations 0060 and 0061 (read again on 2026-12-03: both histories end at 0055, like `main`; `RELEASE.md` §7).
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

**Cost.** A real phone photographs real labels, so every photo read is one paid label reading on the Preview's own
model key (about 20 to 60 readings for the whole list, plus up to five wine profiles per batch). Nothing in the list
needs more than that; no picture is generated. The automated tests used a programmed model and cost nothing. Running
this list is the owner's authorisation of that spend; the key's hard limit is the ceiling.

**There is no staging address yet.** It exists once step 1 is done; it is the branch's Preview address of that
shielded deployment. Until then the only address is the pull request's ordinary Preview, in fallback.

How to tell you are not in the fallback: after the first Bulk photo, the network panel shows `POST …/scan-sessions`
answered with a session id (not `session: null`), and every `POST …/scans` of the batch carries `sessionId`.

## 1. Checklist (iPhone)

Safari first, then the same from the Home Screen where a line says so. Tick, or note what happened. **None of these
has been performed by anyone yet.**

1. **Opening the scanner, camera readiness**
   - [ ] From Cellar, tap Scan: the shutter is there at once. Do it ten times; note any visit that is visibly slower.
   - [ ] The framing brackets and the tray never cover the label you aim at (also under a notch).
2. **Camera permission in Safari**
   - [ ] No prompt until "Use the camera" is tapped. Allow: the picture appears.
   - [ ] Another app and back: the camera returns by itself, no second prompt.
   - [ ] Camera denied in Settings: the screen says so and the shutter opens the phone's own camera.
3. **From the Home Screen**
   - [ ] Add to Home Screen, open, repeat 1 and 2. Note whether iOS asks again after the app was closed.
4. **Single scan**
   - [ ] One label: the review opens, the wine is right, "Add 1 bottle" is in reach without scrolling.
   - [ ] Scroll to the end: "Try another photo" can be tapped; nothing hides under the bar or the tab bar.
5. **Several identical bottles from one reading**
   - [ ] Quantity 3: "Add 3 bottles". Three bottles in the cellar, one `POST …/scans`.
6. **Photographing the bottle for the 2D library**
   - [ ] A wine without a picture: the invitation is right under the wine's name, on the first screen, clearly
         optional. For a wine you already own it sits inside the wine's card.
   - [ ] "Add photos": the guide shows how to frame; "Take a photo" opens the camera, "Choose from library" the
         library (if the chooser opens instead, note phone and browser: a known uncertainty).
   - [ ] One front photo is enough; add a back and an extra one. A blurred or dark photo gets advice and can still
         be kept; the same file twice is refused.
   - [ ] On the wine's page afterwards: "Photos received"; "Withdraw my photos" removes them (needs 0061).
7. **Skipping photography**
   - [ ] The X on the invitation is one tap and it is gone; the bottle is added either way.
   - [ ] A wine with a picture, or one you sent photos of, is not asked again.
8. **Bulk Scan of several different wines**
   - [ ] Five photos in a row: each tap answers at once (flash), the camera never freezes or asks again.
   - [ ] "Review": the numbers add up. Approve confident rows, "Add N reviewed bottles", choose the place.
   - [ ] The invitation shows in each review before "Confirm & next"; skipping it once stops it for the batch.
9. **A full batch of 20**
   - [ ] 20 photos without leaving the camera; the counter ends at 20/20; the shutter is then off and says why.
   - [ ] The list scrolls smoothly with 20 rows; the phone stays cool. Note the model if not.
10. **Correcting an uncertain reading**
    - [ ] Open a "check" row: change the wine or the vintage, add. A failed photo: "Try again" or remove it.
11. **Merging and unmerging**
    - [ ] Two photos of one wine: "Merge?" asks first; after yes the row shows the sum. Undo: both rows are back
          with their own numbers.
12. **Exact placement in the 3D cellar**
    - [ ] From an empty rack spot ("add a bottle here") → Scan: the bottle lands on exactly that spot; with
          quantity 3 the next two take the following free spots, and the last screen says so.
    - [ ] In a batch review choose an exact spot for one wine, go back without adding, open another photo: it has
          no spot chosen.
    - [ ] A spot filled by someone else meanwhile: you are told; nothing is placed elsewhere unasked.
    - [ ] More bottles than room: the rest are "not placed yet". Open the 3D cellar: every bottle is where it said.
13. **Confirm & next**
    - [ ] Goes straight to the next photo; "Skip" leaves one out; after the last one the completion screen opens
          with no message covering its buttons.
14. **Interrupting and restoring a batch**
    - [ ] Mid-batch, photos still being read: swipe the app away. Reopen: "An unfinished batch is waiting".
          Continue: rows as you left them, nothing added twice, no second reading of photos already read.
    - [ ] Lock the phone for a minute: the same. A second tab on the batch: one says it is open elsewhere.
    - [ ] A private window: scanning works; a reload loses the batch (expected).
15. **Losing the network**
    - [ ] Airplane mode: the screen says offline; photos are kept and fail with "no connection". Back online:
          nothing is sent by itself; "Try again" reads them. Add during a drop, retry: one set of bottles.
16. **Keyboard and the fixed bar**
    - [ ] Tap the price field: the bar does not cover the field you type in, and returns when the keyboard closes.
17. **AI profiles**
    - [ ] After a batch: wines that had a profile show it at once; up to five new ones are written unasked; for the
          rest the completion screen offers them in one tap.
    - [ ] A wine left without one: its page has the button to write the profile, and to look up a price.
18. **Completion and the count**
    - [ ] The last screen's numbers (bottles, wines, placed, skipped, photos sent) equal what you did; the cellar's
          total rose by exactly the bottles added.
19. **Light, dark, motion**
    - [ ] Both modes, indoors and outdoors: readable, burgundy and gold as intended. With "Reduce Motion" nothing
          slides and nothing is lost.
20. **Speed, simplicity, quality**
    - [ ] One-handed on a large phone: shutter, "Review", "Add", approve and "Confirm & next" in thumb reach.
    - [ ] Your own judgement: is it quick, obvious, and does it look like CELLR should?

## 2. Android (Chrome)

The same twenty, with these differences: the permission prompt is Chrome's (2); "Install app" instead of Add to
Home Screen (3); a tap on the shutter also gives a short vibration (8); the back gesture must leave a review to the
batch and never lose it (13, 14). **If no Android phone is at hand, this stays an open acceptance item**: proposed
decision is to release on the iPhone acceptance alone, since the automated tests run in Chromium (Chrome's engine),
and to do the Android pass within the first week.

## 3. After the production release (owner)

Short, on the real account, after `RELEASE.md` §10 step 6. It adds real bottles: use bottles you are adding anyway.

- [ ] Scan opens; one single scan adds one bottle.
- [ ] One Bulk batch of two or three photos: the network panel shows a session id on `POST …/scan-sessions`.
- [ ] Close and reopen mid-batch: it is offered again.
- [ ] One bottle photo sent, then withdrawn on the wine's page.
- [ ] The 3D cellar shows the new bottles where they were placed.
- [ ] System › Health: no new red line, `cron.scan-sessions-purge` present.

## 4. What to send back

For anything that fails: phone and OS version, browser or Home Screen, the item's number, and a screenshot or
recording. For timing, the network panel's waterfall of that step helps most. Feedback that is taste rather than
fault is collected for one small polish change after acceptance, not fixed piecemeal.
