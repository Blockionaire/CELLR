# Version 1: what the iPhone app still lacks

**Status:** list for the owner to decide on, 2026-12-23, read from `origin/main` at `7a4ee842` and the open pull requests
named below. Nothing here is built, and it approves nothing. "Needed for v1" is a recommendation.

**Scope:** what the web has and the app does not, without AI. Left out: the Sommelier, friends, Bulk Scan and the design
pass ([WEB-LOOK.md](WEB-LOOK.md)). The release gates are in [STORE-SUBMISSION.md](STORE-SUBMISSION.md) §7.

**Size**, as in WEB-LOOK: S is hours, M is about a day, L is several days. None of these needs a new route or
migration, unless the row says so.

Paths are short: `web/` is `apps/web/src/features/`, `app/` is `apps/mobile-expo/src/`.

## Recommended for version 1

| #   | Web feature                                                                                                                                                                                           | What the app has                                                                                                                                                                         | Why                                                                                                                                                                                     | Size |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- |
| 1   | **Take a bottle out without opening it**: a mistake, a broken bottle or a gift (`web/cellar/open-bottle-sheet.tsx`, `web/cellar/bulk-bottles.tsx`; `PATCH /bottles/:id { action: "remove", reason }`) | Built in #312: in the open sheet, as on the web, with Undo                                                                                                                               | A bottle added by mistake can only be marked as opened. It then stands in History as drunk and Home asks how it was                                                                     | S    |
| 2   | **Several bottles from one scan**, with the place, price and date on the same screen (`web/scan/scan-review.tsx`, `web/cellar/bottle-details.tsx`)                                                    | A scan always saves one bottle, without price or date (`addBottle` sends `quantity: 1`, `app/api/bottles.ts`). Adding by hand has all of these                                           | Buying six of one wine is ordinary, and the store description promises it: "Check the details, say how many bottles, and save" (STORE-SUBMISSION §2). Build it, or change that sentence | M    |
| 3   | **Rename the household and choose its currency**, owner only (`web/account/household-settings.tsx`; `PATCH /households/:id`)                                                                          | Members, invite, leave and delete, but neither of these (`app/features/account/household-screen.tsx`). A new household always gets the default, EUR (`app/features/onboarding/steps.ts`) | The app is for EU stores, and not every EU country uses the euro. Someone who only has the app cannot change it                                                                         | S    |
| 4   | **Correct one bottle's vintage** (`web/cellar/edit-sheet.tsx`; `action: "setYear"`)                                                                                                                   | Built in #312: a sheet of its own on the wine's page                                                                                                                                     | A misread year gives a wrong drinking window. With row 1 there is a way round it, remove and add again, so this can slip if time is short                                               | S    |

Together about two days of building, before review and a device test. Rows 1 and 4 touch the wine's page, which #312 and #316 also
change, and row 2 the scanner, which #309 changes: start after those are merged.

## Can wait until after version 1

| #   | Web feature                                                                                                                         | What the app has                                                                                       | Why it can wait                                                           | Size |
| --- | ----------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------- | ---- |
| 5   | **Search my own wines** when a scan suggests the wrong one (`web/scan/scan-review.tsx`)                                             | The suggestions, or a new wine                                                                         | Adding by hand has the search. The photo is then not kept with the bottle | M    |
| 6   | **Move a bottle from the wine's page** (`web/cellar/vintage-screen.tsx`)                                                            | Moving starts from a place's map or list, or from the bottles without a place (`app/features/places/`) | It works, with a detour. The move screen exists, so this is a button      | S    |
| 7   | **Swap two bottles** (`web/cellar/move-bottle-sheet.tsx`; `action: "swap"`)                                                         | Not there                                                                                              | Two or three moves by way of a free spot do the same                      | M    |
| 8   | **Several bottles at once**: move, give away, take out (`web/cellar/bulk-bottles.tsx`)                                              | One at a time                                                                                          | Convenience for large cellars                                             | M    |
| 9   | **"Where is it?"**: the wine's bottles ringed on the map of each place (`web/cellar/where-sheet.tsx`)                               | The place and spot in words, and the maps under Places                                                 | The answer is there, in words                                             | S    |
| 10  | **Save a scanned wine to the wishlist**; ways in to the wishlist, ratings and Insights from the cellar (`web/scan/scan-review.tsx`) | Once #313 is merged: all four from Profile, ratings and Insights also from Home                        | Shortcuts only                                                            | S    |
| 11  | **Set or replace the profile photo** (`web/account/avatar.tsx`; `PUT /me/avatar`)                                                   | Built in #312: taken or chosen, replaced and removed                                                   | It came along with #312                                                   | S    |
| 12  | **Theme choice** (`web/account/profile-view.tsx`)                                                                                   | Follows the iPhone                                                                                     | Owner's decision, G14 in WEB-LOOK                                         | M    |

**A Tonight without AI** is not a gap. The web's `/tonight` is the Sommelier's chat (`web/tonight/tonight-screen.tsx`),
and the app's Home already suggests a bottle for tonight. The server does have `POST /tonight`: a dish and an occasion
in, up to three bottles with reasons out, by arithmetic only (`packages/domain/src/tonight.ts`). No web screen uses it.
As a new feature it would be an M, mostly for words the web does not have. It could be the free side of Tonight in
version 1.1, next to the Sommelier.

## Not in version 1, as already decided or closed off

| Web feature                                                            | Why                                                                                          |
| ---------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Reminders by push                                                      | The server only knows browser push; the iPhone needs a server part. Home shows the reminders |
| Import from Wijnkelder                                                 | Stays on the web (NATIVE-APP-PLAN §1)                                                        |
| Points, sharing bottle photos with the library, catalogue contribution | Later in the plan                                                                            |
| Catalogue record pages and community reviews                           | Behind server flags, and they bring moderation duties                                        |
| Rack builder, 3D cellar, Smart Cellar                                  | Behind server flags                                                                          |
| Usage analytics                                                        | Not in version 1, to keep the privacy label small                                            |

## Already in review

| Pull request | Closes                                                                                                                                                                                                   |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| #309         | A write that reaches another household after a switch on another device                                                                                                                                  |
| #312         | Purchase, gifts and occasions, one bottle's vintage (row 4), taking a bottle out (row 1), label photos, merging, sources and ratings on the wine's page; the profile photo (row 11); downloading my data |
| #313         | Wishlist, my ratings, taste profile, Insights                                                                                                                                                            |
| #315         | Deleting an account from onboarding; reporting another member's content                                                                                                                                  |
| this one     | Item 2: how many bottles after a scan, with the place, price and date (feat/mobile-bulk-scan, together with Bulk Scan)                                                                                   |

#314 (friends) and #316 (the AI profile and value) are outside this list.

## Known limits that are not web gaps

Two low risks in the architecture register concern the app only and can stay for version 1: a sign-out the server never
heard of is not sent again (R-NAT-4), and an add interrupted by closing the app is not resumed (R-NAT-5).

## How this was checked

By comparing the web's screens and `/api/v1` routes with the app's screens and the requests it makes, and by reading the
open pull requests. Neither the web nor the app was run for this.
