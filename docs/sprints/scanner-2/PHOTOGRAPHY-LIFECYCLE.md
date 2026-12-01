# Bottle photography: from the camera to the 2D picture

What happens to a photo of a whole bottle that someone offers to CELLR, from the moment it is taken until it is
deleted. Written for Scanner 2.0. This sprint changed only what happens **on the device** (the invitation, the three
places, the checks, the refusal of a file chosen twice); the server, the database and the admin pages are as they
were, and are described here after reading them. **No migration was written.**

The life of the finished picture (the illustration: who sees it, how it is reused, replaced and removed) is in
`docs/sprints/unified-scan/ART-LIFECYCLE.md` and is not repeated here.

How to read the "verified" notes: _read_ means the code or migration was read for this document; _tested_ names the
test that covers it. Nothing here was checked against a running production system.

## 1. The invitation

`ScanPhotoInvite` (`apps/web/src/features/scan/photo-invite.tsx`) is drawn on the scan's review once a wine is
chosen. It is an offer, never a step: the bottles are added whatever is done with it.

It is shown when

- the wine will be created with the bottles (a new wine has no picture and no contributions), or
- an existing wine has no published picture and the person's status for it is `eligible`, with no points in the
  ledger for it.

It is not shown when

- no wine is chosen yet;
- the scan found a published picture (`hasArt`), or the status is `published`;
- the person has an active contribution for the wine (`submitted`);
- the person was already rewarded for it (points above zero);
- their earlier photos were rejected (the wine's page asks again; a scan does not);
- the status is still being read, or could not be read;
- this scan flow already answered it (`open` is false: the scan screen decides that).

The status comes from `GET /api/v1/bottle-photos/status` (`public.bottle_photo_status`, migration 20261110000033) and
the rule from `contributionView(...).invite` in `packages/domain`. Photos already kept keep the invitation on screen
whatever `open` says, so they can be changed or let go.

Two shapes, one behaviour (`variant`):

- `card` (default): the drawing of a framed bottle arriving on the cellar's shelf, the title, two sentences, "Take
  bottle photos" and "Maybe later".
- `compact`: one row (a small bottle outline, one line, "Add photos", a small ✕) for a review that comes round many
  times, such as the items of a bulk scan. It opens the same sheet; it never opens anything by itself.

Skipping is one tap in both and does nothing but report the step `later` to whoever renders the invitation; that
component decides whether to ask again (`open`). No request is made for it.

_Verified:_ read; the rules above are tested without a browser in `features/scan/photo-invite.test.tsx` (every row of
the "not shown" column, both variants) and in the flow in `e2e/scan-photo-invite.spec.ts`.

## 2. Capture

The sheet (`PhotoPicker` in `apps/web/src/features/cellar/bottle-photo.tsx`, shared by the scan, the wine's page,
Home's invitation and the "added" screen) has:

- **A framing guide**: a bottle outline standing whole inside viewfinder corners, with three short tips (the whole
  bottle with room above and below; good light; a plain background).
- **Three named places**: Front, Back, Extra view. The front comes first and is the only one needed; the back and the
  extra view open once there is a front. A photo goes to the place that is next, or to the empty place the person
  tapped. Three is the most.
- **One button** per turn ("Take or choose the front photo"). It is a file input for `image/*` without `capture`, so a
  phone offers both its camera and its photo library, and a computer its files. There is no live viewfinder here, so
  the guide is a drawing beside the button, not an overlay on the camera.

### Order is role

The server stores a contribution's photos by position only: `bottle_photo_images.position` (1 to 3, unique per
contribution), in the order the files arrive in the upload. There is no column for a role, and the admin's page shows
"photo 1, 2, 3". So the app makes the order mean the role (`features/scan/photo-slots.ts`):

- photos are always kept and sent in the order front, back, extra, however they were chosen;
- a contribution without a front cannot be kept or sent;
- so **position 1 is always the front**. Position 2 is the back when there is one. When the person gave a front and an
  extra view but no back, the extra view is position 2: that one case cannot be told from a back on the server (see
  "Known gaps").

Contributions sent before this sprint have no such guarantee: their order is the order the person happened to pick.

_Verified:_ read (`submit_bottle_photos` in 20261110000033 numbers the photos in array order; `route.ts` passes the
`photo` form fields in order). Tested: `photo-slots.test.ts`; the e2e case "three named places" reads the positions
back from the database (unrun at the time of writing).

## 3. Checks on the device

`features/scan/photo-quality.ts` looks at each chosen photo once, when it is chosen, one photo at a time. The photo is drawn onto two canvases of at most 256 px (the whole frame, and its middle half
for sharpness) and a few passes are made over the grey values. Nothing leaves the device for it. Where a canvas or a
decoder is missing, or the browser scrambles canvas read-back (a strict anti-fingerprinting setting, detected with a
known black square), there is simply no advice.

What it finds is **advice** under the photo ("This one looks a bit blurry. Retake?"), announced to screen readers, with
the line "you can keep the photo as it is". Advice never disables a button and never removes a photo.

**One hard rule: too small.** A photo that would be under the server's smallest size once made ready for sending is
not taken into the contribution, with a sentence that says why. The server would refuse it and the whole contribution
with it, and in the scan flow that happens after the bottles are added, when "Try again" cannot help. What counts is
the size **after** `preparePhoto` (longest side reduced to 1600 px, never enlarged): the shorter side must be at least
400 px. So a picture is refused when it is simply small, or more elongated than 4 to 1. A phone camera's photo never
is: at 4:3, 16:9 or 21:9 its shorter side is 1200, 900 or 686 px when sent (`photo-quality.test.ts` checks the usual
shapes from VGA to 108 MP). The same rule is applied once more to the exact prepared size just before upload
(`TooSmallPhotoError` in `useSendBottlePhoto`), for where the picker could not look at the photo.

| Advice                          | How it is found                                                                                                                | What it cannot see, or gets wrong                                                                                                                                                   |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Too small (refused, not advice) | the shorter side of the photo as it is sent is under 400 px (`tooSmallToSend`)                                                 | Exact: arithmetic on the size, the same as the server's rule.                                                                                                                       |
| Held sideways                   | wider than tall by more than 10%                                                                                               | Exact about the shape; it does not know whether the bottle is lying down or the phone was.                                                                                          |
| Dark                            | the average grey value is low **and** 90% of the frame is below a mid grey                                                     | Misses a dark bottle before a bright window. Wrong for a photo that is meant to be dark.                                                                                            |
| Washed out                      | half of the middle of the frame is pure white, or the whole frame is pale                                                      | Misses a blown-out label on a bottle held off-centre. Can be wrong for a large, correctly white label.                                                                              |
| Top / bottom cut off            | along that edge, the two ends are plain and alike and the middle is clearly different: something centred runs out of the frame | Says nothing with a busy or uneven background, a bottle as light as the wall, a bottle off to one side or filling the frame. Can be wrong for a lamp, reflection or shadow there.   |
| Blurry                          | the variance of a Laplacian over the middle half is low in itself **and** low for the contrast the picture has                 | Only clear blur (a shake, a missed focus): the picture looked at is about an eighth of a phone photo's size, so mild softness is invisible. Says nothing about dark or flat photos. |

The thresholds were set on synthetic pictures (`photo-quality.test.ts`: a dark rectangle with a label on a plain
wall), **not tuned on real bottle photos**. Every check is built to stay silent when unsure. None of them knows what
a bottle is: a sharp, well-lit, complete photo of a cat gets no advice. A person at CELLR still looks at every
contribution.

## 4. The same file twice

Before a file is placed, a fingerprint of its exact bytes is taken (SHA-256; a weaker hash where the browser has no
`crypto.subtle`) and compared with the photos already in the contribution. The same file again is refused, with the
place that holds it ("That is the same photo as your front photo. Choose a different one."). The fingerprint is not
sent or stored.

This recognises the same **file**. It does not recognise two photos of the same bottle, or one photo saved again by
another app (different bytes).

_Verified:_ tested in `photo-slots.test.ts`; e2e case "the same file chosen twice" (unrun).

## 5. Consent, and when photos are sent

- **Consent** is one explicit tick per contribution ("Yes, CELLR may use these photos…"). Without it the button stays
  disabled, the route refuses (`BottlePhotoFieldsSchema`, then the service), and the database function refuses
  (`consent_required`). The time is stored as `consent_granted_at`.
- **On the scan's review nothing is sent.** The chosen photos stay on the device as `File` objects with local preview
  addresses. They are sent by `useSendKeptPhotos` only after the bottles are saved, to the vintage that was just
  added (`AddBottlesResult.vintageId`). A scan that is abandoned, or a wine that is never confirmed, sends nothing and
  attaches nothing.
- Just before sending, the status is read again: a wine that turned out to have a picture, or photos already sent,
  gets nothing ("not needed").
- **Before upload** each photo is re-encoded on the device (`lib/photo.ts` `preparePhoto`): at most 1600 px on its
  longest side, JPEG, which drops the location and camera details of the original.
- `POST /api/v1/bottle-photos` (multipart: `photo` one to three times, `vintageId`, `consent=true`). The route applies
  the upload rate limit (60 per hour; the database function also stops at 20 contributions per person per day); the service checks every photo before storing any (`sanitizeJpeg`: a real JPEG,
  metadata stripped again, at most 3 MB, shorter side at least 400 px); then stores the files and calls
  `submit_bottle_photos` **as the person**.
- **A failure never touches the bottles.** They are saved before the upload starts. A failed send shows "Your bottle
  photos weren't sent. The bottle is added." with "Try again"; the photos stay on the device for that.

### Repeats and retries

`submit_bottle_photos` (20261110000033) takes a transaction-scoped advisory lock on person + wine identity and raises
`already_contributed` while that person has a pending, approved or used contribution for the identity. The server maps
it to `CONFLICT` (`server/db/errors.ts`), and the service removes the files it had just stored for the refused request.

So a retry after a lost response cannot create a second contribution: either the status read before sending already
says `submitted` (nothing is sent), or the second request is refused with `CONFLICT`, which the app treats as "already
there" and not as a failure. Two requests at once wait for each other on the lock; one is refused. After a
**rejection** a new contribution is accepted (by design).

_Verified:_ read. Existing e2e (`sprint-t.spec.ts`, `scan-photo-invite.spec.ts` "an upload that fails…") covers the
refusal and the retry; not re-run for this document.

## 6. What a contribution is tied to

`public.bottle_photo_submissions` (20261105000028), one row per contribution:

- `user_id`: the sender. The contribution belongs to the **person**, not the household.
- `source_vintage_id`, `source_wine_id`: the vintage the bottles were added to and its wine; `household_id`: the
  household that holds the bottle. The function requires a bottle of that vintage (`in_cellar` or `opened`) in one of
  the person's households, so photos can only be attached to a wine the person really confirmed and holds.
- `canonical_wine_id`: the catalogue wine, when the wine is one; otherwise set by an admin through a verified link.
- `producer_text`, `wine_text`, `wine_type`, `year`: the wine as it was named when sent, so the admin can still read it
  if the household's own wine is later merged or deleted (`on delete set null` on the wine and vintage).

`public.bottle_photo_images`: one row per photo (`position`, `photo_path`, `width`, `height`), deleted with its
contribution.

For contributions, a wine's **identity** is the catalogue wine it is verifiably mapped to, else itself
(`private.bottle_photo_key`). Vintages do not matter: one active contribution per person and identity.

## 7. Storage and who can read

| Thing                 | Where                                                                      | Who can read it                                                                                                                                                                                                                       |
| --------------------- | -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The photo files       | bucket `bottle-submissions`, private, JPEG only, at `<user id>/<uuid>.jpg` | Only the service role. There is **no** storage policy on this bucket for signed-in users: not even the sender can read the file back. The admin's photo route reads it with the service role after `verifyAdmin`.                     |
| The contribution row  | `bottle_photo_submissions`                                                 | The sender, a few columns only (`id`, `user_id`, `source_wine_id`, `source_vintage_id`, `status`, `reward_points`, `created_at`), by row-level security. Everything else: service role. Other members of the household cannot see it. |
| The photo rows        | `bottle_photo_images`                                                      | Service role only (row-level security on, no policy, all rights revoked from signed-in users).                                                                                                                                        |
| Where a person stands | `bottle_photo_status(wines)`                                               | The person, about their own contributions only; nobody else's are revealed.                                                                                                                                                           |

A sent photo is never shown in the app, to anyone. What becomes visible is the illustration an admin makes and
publishes, and a private wine's illustration only to its household (ART-LIFECYCLE.md).

_Verified:_ read in 20261105000028 (bucket, table, policy, grants), 20261107000030 (`bottle_photo_images`) and by
searching every migration for policies on `storage.objects`: none names `bottle-submissions`.

## 8. Points

Ten points for the first contribution of a wine identity by a person, written to `account_points` inside the same
database function, once (`account_points_once`, and the check under the identity lock). More photos, a later
contribution after a rejection, or the other wine of a verified link earn nothing more. A rejection takes nothing
back. Advice from the on-device checks has no effect on points.

## 9. Review, artwork, publication

1. A contribution arrives as `pending` and appears on `/admin/bottle-photos` (`app/admin/bottle-photos/*`).
2. An admin looks at the photos and marks the contribution `approved` or `rejected`
   (`admin_review_bottle_photo`), linking a household's wine to a catalogue wine where that is verified.
3. An admin makes the illustration **outside the app** and uploads it as a draft on the wine's visual page
   (`addBottleArt` → `admin_add_bottle_art`), then publishes it (`admin_publish_bottle_art`), ticking the
   contributions it was made from (they become `used`).

**Nothing generates a picture automatically.** Sending photos calls no image model, and neither does any admin action:
the upload route, `server/bottle-library/*` and `server/privileged/bottle-library.ts` contain no call to an image
generation service (searched for; none found in `apps/web/src` or `packages`). The step where a paid generation
would be started, if it is ever built, is step 3, by an admin, per wine.

## 10. Retention and deletion

- **On the device:** photos chosen but not kept are released when the sheet closes; photos kept are released when
  they are sent, let go ("Don't send") or the review is left. Closing the app before the bottles are added loses
  them: they were never uploaded.
- **A refused or failed upload:** the service removes the files it stored for that request.
- **On the server:** a contribution and its files are kept until the sender's account is deleted. There is no
  expiry, also not for rejected contributions, and no way for a person to withdraw one in the app.
- **Deleting the account:** `purgeBottlePhotos` removes every file the rows name (`bottle_photo_paths_of`), then
  everything else directly in the person's own folder `bottle-submissions/<user id>/` (`sweepPhotoFolder`: files no
  row names, left by a request that died between storing and recording). Then the user is deleted and the rows go
  with it (`on delete cascade`). The sweep is best effort: a listing or removal that fails is logged and does not
  stop the deletion.
- **Removing a bottle, leaving a household, a wine being merged or deleted:** the contribution stays (it belongs to
  the person); its links to the wine, vintage or household become empty and the names stored with it remain.
- The illustration made from the photos is a separate asset with its own life (ART-LIFECYCLE.md); it is not deleted
  when the photos are.

## 11. Ready for a 2D generation workflow

What a later, admin-started generation step can rely on, for contributions sent from this sprint on:

- **A confirmed identity:** every contribution names a vintage of a wine the person saved bottles of, and the
  catalogue wine where there is one.
- **Role by order:** photo 1 is the front of the whole bottle; the back and an extra view follow when given.
- **No repeated file** within a contribution, and at most one active contribution per person and wine.
- **Clean inputs:** JPEG, metadata stripped twice (device and server), at most 1600 px, at least 400 px on the short
  side, at most 3 MB each.
- **Consent recorded** per contribution, for exactly this use.

What it cannot rely on: that the photos are good. The checks are advice; the admin's review is the gate.

## Known gaps

1. **No role column.** Position 2 is ambiguous when a contribution has a front and an extra view but no back, and
   older contributions have no role order at all. Closing it needs a migration (not written): a
   `role text check (role in ('front','back','extra'))` on `bottle_photo_images` (nullable for old rows), an optional
   `role` in the elements of `p_photos` in `submit_bottle_photos`, a `role` form field per photo on the route, and
   the role in `admin_bottle_photo`'s `photos`. The app already knows each photo's role.
2. **No duplicate detection on the server.** Within a contribution the function refuses a repeated _path_, not
   repeated bytes; the device check is the only one. The same file can be sent again after a rejection, or by another
   person. A `content_sha256` column on `bottle_photo_images`, computed by the service from the sanitised bytes, would
   allow both to be seen (a migration; not written).
3. **Orphan files after a crash, until the account goes.** Files are stored before the row is written. If the server
   process dies between the two, the files stay in `bottle-submissions/<user id>/` with no row. Account deletion now
   removes them (section 10); nothing sweeps them while the account lives, and nobody but the service role can read
   them meanwhile.
4. **A retry after a lost response says "not needed"**, not "sent", because the app cannot tell its own earlier
   request from an older contribution. Nothing is lost; the points were written; the message is merely modest.
5. **No retention limit and no withdrawal** for sent photos, including rejected ones (section 10).
6. **The quality checks are uncalibrated** on real photos and deliberately weak (section 3). Mild blur, a bottle that
   is not centred and anything on a busy background pass without advice.
7. **Too-small photos are stopped on the device only where the photo can be opened there.** Where it cannot (no
   canvas), the size is still checked on the prepared photo before upload; in the scan flow that is after the bottles
   are added, and the message then says the photo is too small instead of offering a retry that works.
8. **No live viewfinder** for bottle photos: the framing guide is a drawing, and the checks run after the photo is
   taken, not while aiming.
9. **A rejected contribution is not re-invited from a scan** (only on the wine's page), by the existing
   `contributionView` rule.
