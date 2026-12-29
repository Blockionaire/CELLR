# Scanning: modes, the batch workspace and the camera

## Two modes (and one that is planned)

| Mode             | What it does                                                                               | AI readings |
| ---------------- | ------------------------------------------------------------------------------------------ | ----------- |
| Single (default) | One label photo, reviewed; how many bottles of it is said on the review (starts at one).   | 1           |
| Bulk             | Up to 20 photos, one per wine (camera or several library photos), each read once.          | 1 per photo |
| Smart            | Planned (Mega Sprint B). A mode of the domain with its own entitlement; not on the screen. | n/a         |

"Same wine" was a third mode until Scanner 2.0. It only made the quantity start at 2; the quantity is on every review,
so the mode is gone. Its analytics value `same` is no longer sent; `single` and `batch` are unchanged (Bulk is `batch`
in code, analytics and tests).

The scanner opens on the camera in Single: the mode switch sits beside the title and never stands between the person
and the shutter. Switching mode never discards a batch, and no photo is sent by switching.

Whether a household may use Bulk Scan is decided by the server (`docs/sprints/scanner-2/ENTITLEMENTS-AND-COSTS.md`).
By default everyone may, as before. Where a deployment restricts it, the Bulk switch shows a small lock and explains
itself; the server refuses the batch whatever the screen does.

## One review screen

Every scan, in every mode, is checked on one screen (`features/scan/scan-review.tsx`): the photo, the wine (the
match, candidates, or the fields for a new wine), and the bottles (vintage, how many, where, price) with one "Add"
button, which stays in reach at the foot of the screen while the form is scrolled. However many bottles are added,
the label was read once. The wine can be changed there (another candidate, your own wines, a new wine) without losing what was typed
about the bottles. A new wine is created only when "Add" is tapped, once; an existing wine is never edited from a
scan. With several candidates none is chosen for you.

Each field of the review says where it comes from (the label, CELLR's verified catalogue, your own wine, an earlier
confirmation, an external source to check, or unknown); a vintage the label does not show stays empty. A label that
contradicts the wine found is shown beside it, and that wine is then not chosen for you.

On the review, an optional invitation asks for 1 to 3 whole-bottle photos (front, back, one more) for the 2D bottle
library. Photos are kept on the device and sent only after the bottles are added, with your yes. It is not shown for
a wine with a picture or one you sent photos of. It sits directly under the wine it is about. In a single scan it is
a card, made once per scan flow; in Bulk Scan it is one quiet line on each wine that can use a picture, and "not now"
stops it for the rest of the batch. Each photo keeps its place (front, back, extra), the same file is not taken twice,
and a contribution that is still waiting can be withdrawn from the wine's page (with migration 0061). See
`docs/sprints/scanner-2/PHOTOGRAPHY-LIFECYCLE.md` and `docs/sprints/unified-scan/ART-LIFECYCLE.md`.

## Recognition cache (identical photos)

In every mode, a photo that is byte-for-byte identical (after processing) to one this household already
**confirmed** is answered from that confirmation without a vision call. It does not spend the scan budget or add
an `ai_usage` row. The answer is still a suggestion in the usual review ("You confirmed this exact photo
before"), so the person confirms it as always.

Readings nobody confirmed are never remembered. Corrections and removals change the answer at once. Other
households never benefit. Another photo of the same bottle is not recognised this way.

Details and the plans for different-photo recognition: `docs/RECOGNITION-ROADMAP.md`.

## Bulk Scan: capture, workspace, review, completion

**Capture.** The camera stays open between photos. Each photo drops into a small tray over the viewfinder's foot (a
mark says whether it is being read, ready, to check or not read), a counter shows how many of 20, and "Review" opens
the workspace. A photo in the tray can be opened to take it out or take it again. Photos are read in the background,
two at a time, while the person goes on.

**Workspace** (`features/scan/bulk-workspace.tsx`). Every photo with its thumbnail, the wine and vintage read, and
where it stands, in five groups: to review, reviewed, being read, added, left out. Four numbers sum it up.

- A confident reading (one wine found, a vintage or NV, nothing hard to read, a label that does not contradict the
  wine: `canApproveInline`, the same rule as the review's) can be approved on its row with one tap, with the number of
  bottles beside it. That is "reviewed, not yet added". Nothing is ever approved for the person.
- Everything else is opened and checked on the review.
- "Add N reviewed bottles" asks once where they go and adds the approved photos one after another. An add that fails
  leaves that photo approved, with the reason on its row; the others go on.
- Two photos that read as the same wine are flagged. Merging them (the later one becomes more bottles of the earlier)
  is offered and happens only after an explicit yes; it can be undone until the wine is added.
- **Bottles are conserved.** A photo's number is always its own; what a row shows and adds is its own plus those of
  the photos merged into it (`bottlesOf`). Merging and un-merging change no number, so nothing can appear or vanish,
  whatever was edited in between. A row cannot be stepped below the bottles that belong to its merged photos, a merge
  that would exceed what one add takes is refused, and when a row with merged photos is skipped, removed or read
  again, those photos come back as rows of their own.

**Review.** The same one-screen review as a single scan, with "Confirm & next": the bottles are added and the next
photo that still needs the person opens by itself. The batch's destination (the first place chosen in it) is offered
for each next photo; an exact rack spot is only ever one the person picked, and a taken spot is refused, never
swapped.

**Completion.** Wines and bottles added, where they went, bottles without a place, photos left out or not read,
bottle photos sent, and "Start a new batch" (which keeps the destination).

### The queue (`features/scan/queue.ts`)

- At most two readings at once; at most 20 photos per batch. (The iPhone app reads one at a time and holds 150, in several
  of these batches: `docs/mobile/KEPT-BATCH.md`.)
- Each reading carries a run number: a removed photo never comes back, a late answer never overwrites a retry.
- Retries are explicit and per photo ("Try again" after a network failure, "Read again (1 scan)" after an unread
  answer). Nothing is retried by itself.
- When the household scan limit (`limit`) or the platform AI budget (`budget`) stops a reading, the photos not yet
  sent are paused, uncharged, until the person resumes.
- The same photo added twice (same bytes) is held with a warning and not read unless the person says so.
- A photo read earlier is matched again against the current wines when it is opened, so a wine created from photo 2
  is found for photo 3 instead of being created twice.
- Nothing is added without the person confirming it; failed, skipped and merged photos never create bottles, and a
  photo can only be finished once (double taps are ignored).
- Every photo has one idempotency key for its add (`addKey`), sent with `POST /bottles`: an add whose answer was lost
  can be sent again and gives the first result instead of the bottles twice.

### A batch survives the app (`features/scan/session-store.ts`, `use-series.ts`)

The batch is kept on the device (IndexedDB), per account and household: the photos' answers and what was decided
about them, and the photo itself only until it has been read. After a refresh, a navigation or the app being closed,
the scanner says an unfinished batch is waiting and the workspace picks it up as it was.

- A restored batch never starts a paid reading by itself: photos that were not read yet come back paused, and the
  person resumes them.
- A photo whose file is no longer on the device (storage cleared) is said so and can only be left out or taken again.
- The record is deleted when a new batch is started or the batch is discarded, and by itself after 7 days.
- Whatever was touched last, a batch is forgotten 14 days after it was started (the server keeps add keys 30 days, so
  a batch can never outlive the keys that make its adds safe to repeat).
- Where IndexedDB is not available (some private windows), scanning works as before and the batch is simply not kept.
- **One tab at a time.** The tab that opened the batch first holds it (Web Locks; a short lease in IndexedDB where
  those are missing). Another tab shows the batch, says it is open elsewhere and changes nothing until "Use it here"
  takes it over; the first tab then finishes what is on its way, saves and steps back. Every save carries a revision,
  and a save on top of a newer record is refused, never a silent overwrite.
- **A reading is not paid twice where that can be helped.** A reading on its way when the scanner is left (another
  screen of the app) still arrives and is kept. After a real interruption (the app closed, a reload) the batch asks its
  server session once, for free, which photos were answered meanwhile and which adds went through, and takes those
  over; "Try again" and "Read them now" ask the same first. What the server never answered stays paused. Still paid a
  second time: a reading resumed before the server had answered it (looked for again at 4, 12, 30 and 60 seconds), an
  answer over 16 kB, and a batch without a server session.
- Offline: taking photos goes on, readings fail with "no connection" and are tried again when asked.

On the server a batch is a session, which bounds it (30 distinct photos: the 20 the screen holds and 10 retakes; 3
readings each), carries the usage of the batch, and keeps each reading's answer while the batch is open so it can be
recovered. See `docs/sprints/scanner-2/ENTITLEMENTS-AND-COSTS.md`.

**AI profiles of a batch's wines** (`features/scan/enrichment.ts`, `docs/sprints/scanner-2/ENRICHMENT.md`). A single
scan's wine gets its profile written at once. A batch's wines get theirs through a small queue on the last screen:
first, for every wine, a free check that takes over a profile that exists or a shared one that applies (no model
call, nothing counted); then the missing ones, one at a time. Up to five are written unasked; more wait for one tap
that says they are AI calls. It stops by itself on the hourly limit, without a connection, and where AI is off, and
never pays for a profile it could have reused. Its state is kept on the device (ids and states only) and it is driven
by the app: a wine whose profile was not written before the app was closed is offered it on its own page, as any
wine without one.

## Camera permission: what CELLR controls, and what the browser does

CELLR now:

- asks for the camera only when the person wants the live camera (the "Use the camera" button), or by itself
  when the browser already reports the permission as granted, or the person chose the live camera earlier in
  the same visit (session storage);
- never starts the camera for choosing photos from the library;
- keeps one camera stream for the whole scan screen: moving from the viewfinder to a review and back does not
  ask again. While reviewing, the picture is paused (tracks disabled) and released after 90 seconds;
- releases the camera at once when the app goes to the background or the scan screen is left, and asks for it
  again on return only if it was in use;
- keeps the phone's own camera (file input) as the fallback whenever there is no live picture.

Up to the browser (CELLR cannot change this):

- whether a permission prompt is shown at all, and how long a grant lasts. iOS Safari and Home Screen apps
  (standalone PWAs) may forget the grant when the app is closed or after a while, so a prompt can appear again
  on a new launch even though CELLR asks only once per visit;
- the "Allow / Don't allow" choice itself. CELLR never bypasses the prompt and cannot grant permission
  permanently; a blocked camera is changed in the browser or system settings.
