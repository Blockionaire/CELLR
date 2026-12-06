# Bottle photography: from the camera to the 2D picture

What happens to a photo of a whole bottle that someone offers to CELLR, from the moment it is taken until it is
deleted. First written for Scanner 2.0; rewritten for the hardening sprint (A.1), which added migration
`20261211000061_bottle_photo_roles.sql`: stored roles, content hashes, withdrawal, a sweep for files without a row,
and a retention **proposal** that is switched off.

The life of the finished picture (the illustration: who sees it, how it is reused, replaced and removed) is in
`docs/sprints/unified-scan/ART-LIFECYCLE.md` and is not repeated here.

## Owner decisions

Nothing below happens by merging or by applying the migration. Each is a separate decision.

1. **Apply migration `20261211000061`** (by `docs/MIGRATIONS.md` §2). It is additive: four nullable columns, three
   indexes, one small settings table, eight new or replaced functions, and one backfill of a new nullable column
   (`account_points.submission_id`).
   Until it is applied the app works as before: no roles or hashes are stored, nothing can be withdrawn (the link is
   not shown), and the duplicate check is the one inside a single upload only. Section 15.
2. **Retention of raw photos: yes or no, and how long.** Proposed: **90 days** after a rejection, **180 days** after
   the picture made from the photos was published. Shipped value: none (keep, as today). Activating takes three
   deliberate steps, listed in section 13. Deleting cannot be undone.
3. **Run the file sweep** (`scripts/bottle-photo-maintenance.mjs`), first as a dry run, and decide whether and how
   often it is run by hand. It is not scheduled, and it has **not been run against real Supabase Storage** (section 14).
4. **Should a person be able to remove raw photos that were already used for a published picture, or that were
   rejected?** Today withdrawal covers contributions that are still waiting (pending or approved). Used and rejected
   ones go with the account, or with the retention periods of decision 2. Widening withdrawal is a product and
   privacy decision (it touches points that a rejection deliberately leaves in place).
5. **The privacy line under the consent** still says "They are deleted with your account." Once migration 0061 is in
   production it can also say that photos can be withdrawn while they wait; it was not changed now, because the
   sentence would be untrue on a database without the migration.
6. **Where the invitation sits on the scan's review** (section 1): a move for the lead, proposed there.

How to read the "verified" notes: _tested_ names the test that covers a statement; _read_ means the code or migration
was read for this document; _not verified_ means neither. Nothing here was checked against a running production
system, a real phone, real Supabase Storage, or hosted pg_cron (no job is added). Section 16 lists it all in one place.

## 1. The invitation

`ScanPhotoInvite` (`apps/web/src/features/scan/photo-invite.tsx`) is drawn on the scan's review once a wine is chosen.
It is an offer, never a step: the bottles are added whatever is done with it.

It is shown when

- the wine will be created with the bottles (a new wine has no picture and no contributions), or
- an existing wine has no published picture and the person's status for it is `eligible`, with no points in the
  ledger for it.

It is not shown when no wine is chosen yet; the scan found a published picture, or the status is `published`; the
person has an active contribution (`submitted`); they were already rewarded for it; their earlier photos were rejected
(the wine's page asks again; a scan does not); the status is still being read or could not be read; or this scan flow
already answered it (`open` is false: the scan screen decides that). Photos already kept keep the invitation on
screen whatever `open` says, so they can be changed or let go.

Two shapes, one behaviour (`variant`):

- `card`: the drawing of a framed bottle arriving on the cellar's shelf; a small line "Optional"; the title, with
  "+10 points" when the status says they are still to be earned (never for a wine that does not exist yet); two
  sentences; the three places as small outlines with "The front is enough. A photo of the back and an extra view are
  welcome."; "Take bottle photos" and "Maybe later".
- `compact`: one row for a review that comes round many times (the items of a bulk scan): a small bottle outline,
  one line (with the reward when it is still to be earned), "Add photos", a small ✕.

Skipping is one tap in both and makes no request.

**Where it sits.** Today the scan's review (`scan-review.tsx`) renders it through the form's `beforeSubmit`: after
every field of a long form, directly above the "Add" bar that is fixed over the tab bar. On a phone that is one and
a half to two screens below where the review opens, so most people never see it. Proposed to the lead: render it
directly under the wine card (`data-testid="scan-review-wine"`), before the form; `card` for a single scan, `compact`
inside a batch, as now. Nothing in the component depends on its position.

_Verified:_ the rules, both variants, the "Optional" line, the three places and the reward: tested in
`features/scan/photo-invite.test.tsx` (drawn without a browser). The flow: `e2e/scan-photo-invite.spec.ts`, not run
in this sprint.

## 2. Capture

The sheet (`PhotoPicker` in `apps/web/src/features/cellar/bottle-photo.tsx`, shared by the scan, the wine's page,
Home's invitation and the "added" screen) has:

- **A framing guide**: a bottle outline standing whole inside viewfinder corners, with three short tips.
- **Three named places**: Front, Back, Extra view. The front comes first and is the only one needed; the others open
  once there is a front. Three is the most.
- **Two actions** under the line that says which place is next: **"Take a photo"**, which opens the phone's camera
  directly, and **"Choose from library"**. Both open the same single file input for `image/*`; "Take a photo" sets
  `capture="environment"` on it for that one opening and it is taken off again when a file arrives. So the sheet still
  holds exactly one `input[type="file"]`, without `capture` whenever it is looked at. "Take a photo" is shown where
  the pointer is a finger (`pointer: coarse`); a computer shows only "Choose from library".

There is no live viewfinder for bottle photos: the guide is a drawing, and the checks run after the photo is taken.

_Verified:_ one input, both actions and their labels in both languages: tested (`photo-invite.test.tsx`). That a
phone really opens its camera for "Take a photo", and that changing `capture` just before opening is honoured by iOS
Safari and Android Chrome: **not verified** (no device in this environment). If a browser ignores it, the action
opens the ordinary chooser, which still offers the camera.

## 3. Checks on the device

Unchanged in this sprint. `features/scan/photo-quality.ts` looks at each chosen photo once, on the device; nothing
leaves the device for it. What it finds is **advice** under the photo and never disables a button.

**One hard rule: too small.** A photo that would be under the server's smallest size once made ready for sending is
not taken (shorter side under 400 px after `preparePhoto` reduces the longest side to 1600 px). The same rule is
applied to the exact prepared size just before upload (`TooSmallPhotoError`).

| Advice                          | How it is found                                                                            | What it cannot see, or gets wrong                                                  |
| ------------------------------- | ------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------- |
| Too small (refused, not advice) | the shorter side of the photo as it is sent is under 400 px                                | Exact: the same arithmetic as the server's rule.                                   |
| Held sideways                   | wider than tall by more than 10%                                                           | Does not know whether the bottle is lying down or the phone was.                   |
| Dark                            | the average grey value is low **and** 90% of the frame is below a mid grey                 | Misses a dark bottle before a bright window.                                       |
| Washed out                      | half of the middle of the frame is pure white, or the whole frame is pale                  | Can be wrong for a large, correctly white label.                                   |
| Top / bottom cut off            | along that edge, the two ends are plain and alike and the middle is clearly different      | Silent with a busy background or a bottle off to one side.                         |
| Blurry                          | the variance of a Laplacian over the middle half is low in itself **and** for its contrast | Only clear blur; the picture looked at is about an eighth of a phone photo's size. |

The thresholds were set on synthetic pictures (`photo-quality.test.ts`), **not tuned on real bottle photos**. None of
the checks knows what a bottle is. A person at CELLR still looks at every contribution.

## 4. Roles: stored, not inferred

`bottle_photo_images.role` is `front`, `back` or `extra`, as the sender placed the photo. `position` (1 to 3, the order
of arrival) is kept as it always was.

- The app sends one `role` form field per photo, in the same order as the photos (`rolesOf`), front first.
- The route (`POST /api/v1/bottle-photos`), the service and the database function each check them: one role per
  photo, each at most once, exactly one front. Anything else is refused (`VALIDATION`; `bad_roles` in the database).
  A unique index (`bottle_photo_images_role_once`) makes "at most one of each" hold for any writer.
- **A role is never guessed.** A client that sends no roles (the app deployed before this sprint) is served exactly as
  before, and its photos get `role = null`. Roles for some photos only are refused.
- Photos sent before the migration keep `role = null`. The admin's page names such a photo "Photo 1, 2, 3" with the
  note "no role stored (by position)"; a photo with a role is named Front, Back or Extra view.

So a front and an extra view without a back are told apart on the server: position 2 says `extra`.

_Verified:_ tested in `supabase/tests/99_bottle_photo_roles.test.sql` (roles for some, no front, a role twice, an
unknown role, front + extra stored as such, a caller without roles), `packages/domain` (`parsePhotoRoles`),
`server/bottle-library/service.test.ts` and `features/cellar/bottle-photo.test.tsx` (`rolesOf`). The e2e case that
reads the roles back from the database is written and not run.

## 5. The same photo twice

**On the device** (unchanged): before a file is placed, a fingerprint of its exact bytes is compared with the photos
already in the contribution; the same file again is refused, with the place that holds it. That fingerprint is never
sent.

**On the server** (new): the service takes the SHA-256 of each photo's **cleaned** bytes, the bytes that are stored
after the metadata is stripped, and the database keeps it in `bottle_photo_images.content_sha256`.

| Case                                                                             | What happens                                                                                                                                                                                   |
| -------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The same bytes twice in one contribution                                         | Refused by the service before anything is stored, and again by the database (`duplicate_photo`). Two uploads that differ only in their stripped metadata count as the same.                    |
| The same person, the same wine, the very bytes of their own **rejected** photo   | Refused (`photo_rejected_before`), with: "You sent exactly this photo of this wine before, and we couldn't use it then. A new photo is very welcome." The stored files of the try are removed. |
| The same bytes from **another person**, or from the same person for another wine | Accepted like any photo. The sender is told nothing. The admin's page says "The same file is in N other contribution(s)" beside that photo, with a link to the earliest.                       |

The count for the admin is worked out when the page is read (`admin_bottle_photo`), by the partial index
`bottle_photo_images_sha_idx`; nothing is stored about it, so it is always current.

**Privacy.** A hash of a private photo is private data. It lives in `bottle_photo_images`, which no signed-in person
can read at all (row-level security on, no policy, every right revoked), next to the path of the file it describes.
No function returns it: not to the sender, not to the admin page. It goes when its row goes: with a withdrawal, the
retention purge, or the account.

What it does not do: it recognises the same **bytes**. Two photos of the same bottle, or one photo saved again by
another app, are different. A hash is passed to the database by the server; someone calling the database function
directly could pass any 64 hex characters for a file of their own, which only weakens the check for their own
photos.

_Verified:_ tested in `99_bottle_photo_roles.test.sql` (every row of the table, that the hash is in nothing the admin
function returns, that no signed-in person can select it) and `service.test.ts` (hash of the cleaned bytes; refusal
before storing).

## 6. Consent, and when photos are sent

- **Consent** is one explicit tick per contribution. Without it the button stays disabled, the route refuses, the
  service refuses, and the database function refuses (`consent_required`). The time is stored as
  `consent_granted_at`.
- **On the scan's review nothing is sent.** The chosen photos stay on the device and are sent by `useSendKeptPhotos`
  only after the bottles are saved, to the vintage that was just added. A scan that is abandoned sends nothing.
- **Before upload** each photo is re-encoded on the device (at most 1600 px, JPEG), which drops the location and
  camera details of the original.
- `POST /api/v1/bottle-photos` (multipart: `photo` one to three times, `role` once per photo, `vintageId`,
  `consent=true`). The upload rate limit applies (60 per hour; the database also stops at 20 contributions per person
  per day). The service checks every photo before storing any (`sanitizeJpeg`: a real JPEG, metadata stripped again,
  at most 3 MB, shorter side at least 400 px), refuses a photo twice, stores the files and calls
  `submit_bottle_photos` **as the person**.
- **A failure never touches the bottles.** They are saved before the upload starts.

### Repeats, and an answer that was lost

`submit_bottle_photos` takes a transaction-scoped advisory lock on person + wine identity and raises
`already_contributed` while that person has a pending, approved or used contribution for the identity. So a second
request can never create a second contribution.

When an upload arrives but its answer does not (the connection drops), the app shows "weren't sent" with "Try
again". Trying again now reads the status first: the photos are there, and this page had started an upload for that
vintage, so the result is **"sent"**, with the points that contribution earned (`mine.points` from the status
endpoint). Before this sprint it said "not needed". Photos that were there before this page ever tried still read
"not needed", and no points are claimed when the server cannot say which contribution it was (a database without
migration 0061).

_Verified:_ the decision is tested (`arrivedOutcome` in `photo-invite.test.tsx`); the locking and the refusal in
`99_bottle_photo_status.test.sql` (existing) and `99_bottle_photo_roles.test.sql`. The e2e case that drops the answer
of a recorded upload is written and not run.

## 7. What a contribution is tied to, and whose it is

`public.bottle_photo_submissions`, one row per contribution:

- `user_id`: the sender. **A contribution belongs to the person, not the household.** Other members of the household
  cannot see it, are still asked for their own, and cannot withdraw it.
- `source_vintage_id`, `source_wine_id`, `household_id`: the vintage the bottles were added to, its wine and the
  household that holds the bottle. The function requires a bottle of that vintage (`in_cellar` or `opened`) in one of
  the person's households, so photos can only be attached to a wine the person really holds.
- `canonical_wine_id`: the catalogue wine, when the wine is one; otherwise set by an admin through a verified link.
- `producer_text`, `wine_text`, `wine_type`, `year`: the wine as it was named when sent.
- `photos_purged_at` (new): set when the retention purge removed the raw photos (section 13).

`public.bottle_photo_images`: one row per photo (`position`, `role`, `photo_path`, `width`, `height`,
`content_sha256`), deleted with its contribution.

For contributions, a wine's **identity** is the catalogue wine it is verifiably mapped to, else itself
(`private.bottle_photo_key`). Vintages do not matter: one active contribution per person and identity.

## 8. Storage, who can read, and private to shared

| Thing                                 | Where                                                                      | Who can read it                                                                                                                                                                             |
| ------------------------------------- | -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The photo files                       | bucket `bottle-submissions`, private, JPEG only, at `<user id>/<uuid>.jpg` | Only the service role. There is **no** storage policy on this bucket for signed-in users: not even the sender can read the file back. The admin's photo route reads it after `verifyAdmin`. |
| The contribution row                  | `bottle_photo_submissions`                                                 | The sender, seven columns only (`id`, `user_id`, `source_wine_id`, `source_vintage_id`, `status`, `reward_points`, `created_at`), by row-level security. Everything else: service role.     |
| The photo rows, with roles and hashes | `bottle_photo_images`                                                      | Service role only (row-level security on, no policy, all rights revoked from signed-in users).                                                                                              |
| Where a person stands                 | `bottle_photo_status(wines)`, `bottle_photo_active(wines)`                 | The person, about their own contributions only.                                                                                                                                             |
| The retention setting                 | `private.bottle_photo_settings`                                            | Nobody through the API: not signed-in people, not the service role.                                                                                                                         |

**A sent photo is never shown in the app, to anyone**, and never becomes shared. What becomes visible is the
illustration an admin makes outside the app and publishes: a catalogue wine's to everyone who can see the wine, a
household's own wine's only to that household, and a household wine inherits a catalogue picture only through a
verified link, never a similar name (ART-LIFECYCLE.md). The step from private photo to shared picture is always a
person at CELLR: review, artwork, publish.

_Verified:_ read in 20261105000028 (bucket, table, policy, grants), 20261107000030 (`bottle_photo_images`), and by
searching every migration for policies on `storage.objects`: none names `bottle-submissions`. Tested for the new
columns and functions in `99_bottle_photo_roles.test.sql`: no column privilege for signed-in or anonymous people on
`role`, `content_sha256`, `photos_purged_at` or `account_points.submission_id`; a member of the same household and a
person of another household see no row, no active contribution, and cannot withdraw; the admin, paths, report and
purge functions are service-role only; nobody but the database owner can read or write the settings.

## 9. Points

Ten points for the first contribution of a wine identity by a person, written to `account_points` inside the same
database function, once (`account_points_once`, and the check under the identity lock). More photos, a later
contribution after a rejection, or the other wine of a verified link earn nothing more. A rejection takes nothing
back.

New: the ledger row says which contribution it was paid for (`account_points.submission_id`). That is what lets a
withdrawal take back exactly that row. Rewards from before the migration are linked by a backfill, only where the
pair is unambiguous: same person, the reward time of the contribution equal to the creation time of the ledger row
(both were written by `now()` in one transaction), the same wine where it is still known, and exactly one candidate
on each side.

_Verified:_ the new link and the reversal are tested. The **backfill is not in the test suite** (the test database
starts empty, so it links nothing there). It was run once by hand in this sprint: a throwaway Postgres with every
migration up to 0060, four rewarded contributions made through the old function (two of them in one transaction, so
with identical times), then 0061: all four ledger rows were linked to the contribution of their own wine, none
wrongly, and one of those contributions could then be withdrawn with its ten points going back.

## 10. Review, artwork, publication

1. A contribution arrives as `pending` and appears on `/admin/bottle-photos`.
2. An admin looks at the photos (each named by its role, with the duplicate note where there is one) and marks the
   contribution `approved` or `rejected` (`admin_review_bottle_photo`).
3. An admin makes the illustration **outside the app**, uploads it as a draft on the wine's visual page and publishes
   it (`admin_publish_bottle_art`), ticking the contributions it was made from (they become `used`).

**Nothing generates a picture, and nothing here costs money per photo.** Sending, withdrawing, the sweep and the
purge call no model. `apps/web/src`, `packages` and `scripts` were searched for calls to an image generation service:
none. The step where a paid generation would be started, if it is ever built, is step 3, by an admin, per wine.

## 11. Withdrawal

A person can withdraw their own contribution while it is still waiting: `pending` or `approved`.

- **Where:** on the wine's page, under "Photos received": a quiet "Withdraw my photos". It is shown only when the
  server says this contribution can be withdrawn (`mine.withdrawable` in `GET /api/v1/bottle-photos/status`).
- **Confirmation:** a sheet that says the photos are deleted and no longer used, that the points earned for them go
  back (with the number, when there are any), and that **a bottle picture CELLR has already published is a separate
  thing and stays**. Nothing happens without the second tap.
- **The request:** `DELETE /api/v1/bottle-photos/<submission id>`.
- **In the database** (`withdraw_bottle_photos`, as the person, one transaction): the same person-and-wine lock as
  sending, then the row lock; the contribution must be theirs and pending or approved; the ledger row paid for it is
  deleted; the contribution and its photo rows are deleted. It returns the file paths.
- **Then the files:** the service removes them with the service role, only ever under the person's own folder. If
  that fails the withdrawal has still happened: no row names the files, nobody can open them, the failure is logged
  (a count, never a path), and the sweep of section 14 removes them.

Refused, with nothing changed:

| Case                                                   | Answer                                                                                    |
| ------------------------------------------------------ | ----------------------------------------------------------------------------------------- |
| Not theirs, or no such contribution                    | `NOT_FOUND`, the same for both, so nothing is learned about other people's contributions. |
| `used`: a picture was published from it; or `rejected` | `CONFLICT`, "can't be withdrawn any more".                                                |
| It earned points, and no ledger row is linked to it    | `CONFLICT`, "write to us". Points are never left behind and never guessed at (section 9). |
| The database has no migration 0061                     | `CONFLICT`, "isn't available yet"; the link is not shown in the first place.              |

**Points.** If the contribution earned the ten points, they go back, and the wine reads `eligible` again: new photos
earn them once more, once. If it earned nothing (a second try after a rejection), nothing goes back and the points of
the earlier, rejected contribution stay, as a rejection leaves them.

**What withdrawal does not touch:** a published illustration (`wine_bottle_art`), ever. A contribution that was used
for one cannot be withdrawn in the app.

**A gap, for the owner to decide:** an `approved` contribution can still be withdrawn, and an admin may already have
made a draft illustration from its photos outside the app. The draft is not removed by the withdrawal. Publishing it
with the withdrawn contribution named as its source is refused by the database; publishing it without that source
would put a picture live that was made from photos their sender took back. Until this is decided (for example:
withdrawal only while `pending`, or a withdrawal that also discards drafts made from it), an admin should not publish
a draft whose source contribution is gone. Found by the independent review, not tested.

_Verified:_ tested in `99_bottle_photo_roles.test.sql` (owner only; household member and other household refused;
anonymous refused; points back exactly; re-contribution earns once; approved allowed; rejected and used refused; a
reward without a linked row refused; a published picture untouched), `service.test.ts` (database first, then the
files; a failed file removal is logged without paths) and `bottle-photo.test.tsx` (when the link is shown, the
confirmation's words, Dutch). The whole flow in a browser: e2e written, not run. File removal against real Storage:
**not verified**.

## 12. Deletion

- **On the device:** photos chosen but not kept are released when the sheet closes; photos kept are released when
  they are sent, let go, or the review is left. They were never uploaded.
- **A refused or failed upload:** the service removes the files it stored for that request.
- **Withdrawal:** section 11.
- **Deleting the account:** `purgeBottlePhotos` removes every file the rows name, then everything else directly in
  the person's own folder (`sweepPhotoFolder`), then the user is deleted and the rows go with it (`on delete
cascade`): contributions, photo rows with their roles and hashes, and the ledger.
- **Removing a bottle, leaving a household:** the contribution stays (it belongs to the person).
- **A wine being merged or deleted** (`merge_wines`, the fold of a provisional wine, a household purge): the
  contribution stays; `source_wine_id`, `source_vintage_id` or `household_id` become empty (`on delete set null`) and
  the names stored with it remain, so the admin can still read what it was. See "Known gaps" 2 for what that does to
  the status.
- The illustration made from the photos is a separate asset with its own life (ART-LIFECYCLE.md); it is not deleted
  when the photos are.

_Verified:_ account deletion is tested in the database (`99_bottle_photo_roles.test.sql`: contributions, photo rows,
hashes and ledger gone) and with a stand-in bucket (`server/privileged/bottle-library.test.ts`). The wine merge is
read, not tested.

## 13. Retention of raw photos: a proposal, switched off

**Today, and after this sprint as shipped:** a contribution's raw photos are kept until the person withdraws a
waiting contribution or deletes their account. There is no expiry.

**Proposed:** remove the raw photos, and their hashes, once they have served.

| Kind                                              | Counted from                            | Proposed | Why                                                                                                       |
| ------------------------------------------------- | --------------------------------------- | -------- | --------------------------------------------------------------------------------------------------------- |
| Rejected contributions                            | the review                              | 90 days  | Long enough to answer "why was mine rejected?" and for an admin to change their mind ("Back to pending"). |
| Contributions whose picture is published (`used`) | the later of publication and the review | 180 days | Long enough to redo an illustration from the originals if it has to be replaced.                          |

What a purge removes: the photo files, the photo rows and their hashes. What stays: the contribution's record (who,
which wine, status, review note, points, which picture it was used for) with `photos_purged_at` set; the admin's page
then says the raw photos were removed. Nothing changes for the sender: the status and the points are the same. A
picture that is not published any more (taken off, or removed) is not counted, so its photos stay. After a purge the
"very bytes of a rejected photo" check of section 5 forgets those bytes.

**Where the setting lives, and why there.** `private.bottle_photo_settings`: one row, two periods in days,
`NULL` = keep, at least 7 (no value can mean "at once"). It follows `private.cellar_settings` (migration 0043). A
database setting was chosen over an environment variable because the database function that removes rows reads the
period itself: no caller, script or deployment can hand it a shorter one, and a hosted variable set by mistake cannot
delete anything. The service role cannot write the table, so the maintenance script cannot switch retention on.

**Activating takes all of these, in this order:**

1. The owner decides the periods (and whether the privacy text should mention them).
2. A new migration sets them, for example
   `update private.bottle_photo_settings set rejected_retention_days = 90, published_retention_days = 180, set_at = now();`
   reviewed and applied by `docs/MIGRATIONS.md` §2. This alone removes nothing.
3. A dry run of the script, to read how many contributions and photos are due:
   `node scripts/bottle-photo-maintenance.mjs` (or, before step 2, `--preview 90,180` to see what would be due).
4. The same with `--apply --confirm <project ref>`. Only this removes anything, and it cannot be undone (Storage
   files are not in the database backups; `docs/BACKUP-RECOVERY.md`).

No cron job is added. Scheduling it later is its own decision (a pg_cron job cannot remove Storage files; it would
need a server route or a scheduled run of the script).

_Verified:_ tested in `99_bottle_photo_roles.test.sql`: shipped with both periods null; nothing is due and the purge
removes nothing while they are null, whatever the age; the service role cannot set a period; a period under 7 days
cannot be stored; a preview counts without changing anything; with a period set, only what is past it goes, the
record stays, a second run finds nothing, an unpublished picture's photos are not due, the published picture is
untouched. The script's own logic: `server/bottle-library/maintenance.test.ts`, with a stand-in bucket and database.
**Not verified:** the script against a real project.

## 14. Files without a row, and the maintenance script

A photo is stored before its row is written. If the server process dies in between, the file stays in
`bottle-submissions/<user id>/` with no row; so does a file whose removal failed after a withdrawal or a purge. Nobody
but the service role can read such a file. Account deletion removes them; until this sprint nothing did while the
account lived.

`scripts/bottle-photo-maintenance.mjs` (logic in `apps/web/src/lib/bottle-photo-maintenance.ts`), run by hand:

- lists each person's folder, asks the database which files that person's rows still name
  (`bottle_photo_paths_of`), and removes a file only when **no row names it and it is older than the grace period**
  (24 hours by default, never under 1 hour);
- is a **dry run unless `--apply --confirm <project ref>`** is given; the dry run reports folders, files, files
  without a row (old and young) and removes nothing;
- fails closed: a folder is skipped when the database cannot say which files it names or the folder cannot be
  listed; a file without a creation time, in a deeper folder, or outside a person's folder is never touched; just
  before removing, the named files are read once more and anything that gained a row is kept;
- runs the retention purge first (which does nothing while no period is set), so that files it could not remove are
  picked up by the sweep once they are old enough;
- reads the service-role key from the environment (`CELLR_MAINT_SUPABASE_URL`, `CELLR_MAINT_SERVICE_KEY`), never from
  an argument.

_Verified:_ `maintenance.test.ts` (18 tests) with a **stand-in bucket and a stand-in database**. The script was
started here without a project (it refuses), against an unreachable address (it reports and exits 1), and with
`--apply` without `--confirm` (it refuses). **Real Supabase Storage was not exercised**: not the listing (its paging,
that folders come back without an id, that files carry `created_at`), not the removal call. Run the dry run against a
test project and compare its counts with the bucket before the first `--apply`.

## 15. With and without migration 0061

| Deployed app | Database | What happens                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ------------ | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| old          | new      | The old app sends no roles: accepted, `role = null`. The server (old) sends no hash: `content_sha256 = null`. Everything else as before.                                                                                                                                                                                                                                                                                                                                                                  |
| new          | old      | The new server passes `role` and `sha256` inside each photo of `p_photos`; the old function reads only `path`, `width`, `height` and ignores the rest. Photos are recorded by position. The same photo twice in one upload is still refused (by the service). `bottle_photo_active` is missing: the status carries no `mine`, so withdrawing is not offered; a direct `DELETE` answers "isn't available yet". The admin function returns no roles or duplicate counts: the page shows photos by position. |
| new          | new      | Everything in this document.                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |

`submit_bottle_photos` keeps its signature (`uuid, jsonb, boolean`), so there is no extra-argument case to fall back
from: the new information travels as optional keys of the photos. Missing functions are recognised the way
`server/scans/repository.ts` does (`PGRST202`, `42883`).

_Verified:_ "old client, new database" is tested in the database (a call without roles or hashes) and in the service.
"New app, old database": the repository's handling of a missing function is read, the service's behaviour for it is
tested with a stand-in repository (`active: null`, `withdraw: "missing"`); **no test ran the new app against a
database without the migration**.

## 16. What is verified, and how

**By test, run in this sprint**

- Database (`pnpm db:test`, Postgres 16 with the Supabase shim, 65 checks in `99_bottle_photo_roles.test.sql`): roles,
  hashes, the three duplicate cases, grants and row-level security of every new column and function, ownership of
  withdrawal, points reversal, retention off as shipped and what a period would do, account deletion.
- Unit (`vitest`): `server/bottle-library/service.test.ts`, `maintenance.test.ts`, `features/scan/photo-invite.test.tsx`,
  `features/cellar/bottle-photo.test.tsx`, `packages/domain/src/bottle-library.test.ts`.

**By hand, once (not repeatable from the test suite)**

- The backfill of `account_points.submission_id` on a database that already held rewarded contributions (section 9).
- The maintenance script's refusals: no project given, `--apply` without `--confirm`, an unreachable address.

**By reading only**

- That no storage policy lets a signed-in person into `bottle-submissions`.
- What a wine merge does to a contribution.
- That nothing calls an image generation service.

**Not verified at all**

- Real Supabase Storage: storing, removing, listing, the sweep and the purge of files.
- The end-to-end cases (`e2e/scan-photo-invite.spec.ts`): the existing ones were not re-run, and four new ones
  (roles read back, a lost answer, withdrawing, "not yours") were written and never run.
- A real phone: that "Take a photo" opens the camera; how the sheet looks with two actions.
- Hosted pg_cron: nothing is scheduled, so there is nothing to verify.
- Concurrency under real load: a withdrawal racing a review or a publication is argued from the locks
  (both sides lock the row), not tested with two connections.
- Production: nothing was read from or written to it.

## Known gaps

1. **Used and rejected contributions cannot be withdrawn in the app** (owner decision 4). Their raw photos stay until
   the account goes, or until retention is switched on.
2. **A wine merge loosens a contribution from its wine.** When the household's own wine a contribution was sent for
   is merged away, the contribution keeps its text but not its wine; the surviving wine reads `eligible` for that
   person, they can contribute again, and a reward recorded for the vanished wine is no longer counted for the
   surviving one, so the ten points can be earned a second time. The contribution can still be withdrawn by its id,
   but no page shows the link. This is from before this sprint and was not changed.
3. **Duplicates are exact bytes only** (section 5). Near-duplicates need a perceptual hash, which is not built.
4. **The duplicate count is only on the contribution's own page**, not in the admin's list.
5. **The quality checks are uncalibrated** on real photos and deliberately weak (section 3).
6. **No live viewfinder** for bottle photos (section 2).
7. **A rejected contribution is not re-invited from a scan** (only on the wine's page), by the existing
   `contributionView` rule.
8. **Files left by a failed removal wait for a run of the script**, which nobody is scheduled to do (decision 3).
