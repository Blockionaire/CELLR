# Version 1: what the iPhone app still lacks

**Status:** read from the code on `origin/main` at `4a1f251c`, 2026-12-24, feature by feature. It approves nothing:
"needed for v1" is a recommendation. A pull request that is not merged counts as **open**, whatever it already does.

**Scope:** what the web can do and whether the app can. Not here: how it looks
([WEB-LOOK.md](WEB-LOOK.md)), and the store's own forms and release gates ([STORE-SUBMISSION.md](STORE-SUBMISSION.md)
§7 and §9).

**Needed for v1** is one of: **Apple** (review can refuse the app without it), **user** (an ordinary person who only has
the app gets stuck or misled), **no** (it can wait).

**Size:** S is hours, M about a day, L several days, of building; review and the device test come on top.

Paths are short: `web/` is `apps/web/src/features/`, `app/` is `apps/mobile-expo/src/`. Numbers in the last tables
continue those of the first version of this list, because code comments point to them.

## Feature by feature

| Web feature                                                                                    | In the app | What exactly is missing                                                                                                                                                                                          | Needed for v1              |
| ---------------------------------------------------------------------------------------------- | ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------- |
| **Sign in** with an e-mail code or a PIN (`app/app/sign-in.tsx`)                               | partly     | "Send the code again" (13). The offer to set a PIN right after signing in: it is only under Profile > Security                                                                                                   | user (13)                  |
| **Onboarding**: name, household or invite code, delete the account (`app/features/onboarding`) | yes        | The app also asks "I am 18 or older" and offers a currency                                                                                                                                                       | —                          |
| **Home** (`app/features/home`)                                                                 | yes        | "Help me choose" (the Sommelier), friends' news (#314, open), the invitation to photograph a bottle                                                                                                              | no                         |
| **Cellar**: search, filters, sorting, favourites, history (`app/features/cellar`)              | yes        | The 3D view. Ways in to the wishlist, ratings and Insights are on Profile and Home, not here (10)                                                                                                                | no                         |
| **A wine's page**: facts, drinking window, bottles, purchase, gifts and occasions              | partly     | Move a bottle from here (6), several bottles at once (8), "Where is it?" on the map (9), add another bottle of this wine (15)                                                                                    | user (15); no (6, 8, 9)    |
| **Correct a wine or a bottle's vintage, merge doubles**                                        | yes        | —                                                                                                                                                                                                                | —                          |
| **Label photos** on the wine's page, front and back                                            | yes        | Marking where the label is, which only serves the web's 3D bottle                                                                                                                                                | no                         |
| **Open a bottle, take one out, undo, history**                                                 | yes        | —                                                                                                                                                                                                                | —                          |
| **Tasting notes and stars** (`app/features/cellar/tasting-sheet.tsx`)                          | yes        | The app gives whole and half stars, the web tenths. A score from the web stays as it is until it is changed                                                                                                      | no                         |
| **The AI's wine profile and value**, on a tap and with consent                                 | yes        | Paying once when two people ask together: the server's half is #321, open. The web also writes a profile by itself after an add and offers it for a whole batch; the app waits for a tap on the wine's page (16) | user (#321, cost); no (16) |
| **Own value, sources, ratings from outside**                                                   | yes        | What other people wrote about a wine (behind a server flag on the web too)                                                                                                                                       | no                         |
| **Scan one label**: read, review, count, price, date, place (`app/features/add`)               | partly     | Searching one's own wines when the suggestions are wrong (5), saving to the wishlist instead (10), a back label during the scan (on the wine's page it works)                                                    | no                         |
| **Bulk Scan** (`app/scan/batch.ts`)                                                            | partly     | An unfinished batch is gone when the app closes, and the screen says so; the web keeps it for days (17)                                                                                                          | no                         |
| **Add by hand**, from the catalogue or a new wine                                              | yes        | Making a new place halfway: with no places yet the scanner has a button for it, adding by hand only says so                                                                                                      | no                         |
| **Places**: list, map, new, rename, delete, move, bottles without a place                      | partly     | Changing a place's size or kind (14), swapping two bottles (7), adding a bottle on a free spot that is tapped                                                                                                    | user (14); no (the rest)   |
| **Wishlist, my ratings, taste profile, Insights** (#313)                                       | yes        | —                                                                                                                                                                                                                | —                          |
| **Profile**: name, photo, language, PIN, AI consent, feedback, download my data                | yes        | —                                                                                                                                                                                                                | —                          |
| **Household**: name, currency, members, invite, leave, delete, switch, join                    | yes        | —                                                                                                                                                                                                                | —                          |
| **Delete the account**, also during onboarding                                                 | partly     | The person's own photos and notes stay in households they share. #319 (open, migration 0085) removes the photos, and the notes only that person wrote from then on                                               | **Apple** (5.1.1(v))       |
| **Report** another member's tasting or label photo                                             | yes        | It goes through feedback, with ids only. A route of its own, a reason and blocking a person: #318 (server, migration 0086) and #329 (app), both open                                                             | Apple, see the note below  |
| **Friends**, sharing, recommendations                                                          | no         | #314, open, on top of #318, and off in production builds                                                                                                                                                         | no                         |
| **Reminders** for a kept bottle                                                                | partly     | Home shows them. A push needs a server part for iPhones; the server knows browsers only                                                                                                                          | no                         |
| **Theme choice** (12)                                                                          | no         | The app follows the iPhone. A choice in the design plan                                                                                                                                                          | no                         |
| **Sommelier, Tonight, purchase check**                                                         | no         | Decided: version 1.1 ([NATIVE-APP-PLAN.md](NATIVE-APP-PLAN.md) D2)                                                                                                                                               | no                         |
| **Import from Wijnkelder**                                                                     | no         | Stays on the web                                                                                                                                                                                                 | no                         |
| **Points, bottle photos for the library, catalogue contribution, record pages**                | no         | Later; partly behind server flags                                                                                                                                                                                | no                         |
| **Rack builder, 3D cellar, Smart Cellar**                                                      | no         | Behind server flags                                                                                                                                                                                              | no                         |

**Report and guideline 1.2.** With friends off, people see only what members of their own household added, and joining
one takes an invite code. Report, removing a member and leaving are there; blocking and a word filter are not. Whether
a reviewer asks for them in a household app is a judgement, not something the code settles. #318 and #329 answer it
completely, so having them in before review is the safe choice; they are a condition for switching friends on.

## What can still be built without the owner

In this order. None needs a migration, a new route or an account.

| #   | What                                                                                                                                                                                                                                                                                       | For   | Size |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----- | ---- |
| 14  | **Change a place's size and kind.** The app sends only a new name (`app/api/places.ts`); the server takes `rows`, `cols` and `kind` already (`PATCH /storage/:id`). Now a mistyped number of shelves means emptying the place, deleting it (the household's owner only) and starting again | user  | S    |
| 13  | **Send the sign-in code again**, with the web's 30 seconds between two. Now the way is back to the e-mail address, which nothing on the screen says                                                                                                                                        | user  | S    |
| 15  | **Add another bottle from the wine's page**, with the wine and vintage filled in, as the web's `/cellar/add?wine=…`. Adding by hand takes a wish already; it would take a wine too. Now a wine with none left says so and leads nowhere                                                    | user  | S    |
| 18  | **The privacy policy and support page, for the app**: they speak of a browser, cookies and "which browser you use", and say nothing about what the iPhone keeps (the session in the Keychain, a photo until it is saved or thrown away). Texts in both languages; the owner approves them  | Apple | S    |
| 19  | **The app's version**: `0.1.0` in `apps/mobile-expo/app.config.ts` is what the store would show. `1.0.0` for the release candidate                                                                                                                                                         | Apple | S    |
| 20  | **Expo SDK 59** once it is stable: Expo Go then stops opening this app ([NATIVE-APP-PLAN.md](NATIVE-APP-PLAN.md) §5, step 3)                                                                                                                                                               | —     | M    |

After version 1, all **no** above: search one's own wines from a scan (5, M), move from the wine's page (6, S), swap two
bottles (7, M), several bottles at once (8, M), "Where is it?" (9, S), scan to wishlist and shortcuts from the cellar
(10, S), profiles after an add or a batch (16, M), a batch that survives closing the app (17, L).

Built since the first version of this list: 1 (take a bottle out, #312 and #326), 2 (several bottles from one scan,
#322), 3 (rename the household and its currency, #325), 4 (correct a vintage, #312), 11 (profile photo, #312).

## What only the owner can do

| What                                                                                                                                                                                                                                                                                      | Why it is needed                                                                                                    | For         |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- | ----------- |
| Apply migrations **0085** (#319), **0086** (#318) and **0087** (#321), in that order, on staging and then production, each by its runbook in `docs/MIGRATIONS.md`, and approve the merges. 0087 does not need the other two, but one applied after 0087 must first be renumbered above it | Deleting an account completely; blocking and reports; one payment per question to the AI                            | Apple, cost |
| Decide **open sign-up or invite-only** for the public release (D1). The guest list is data (`private.allowed_signups`; empty means open), no build is needed. The terms and the support page say "invite-only" and must change with it                                                    | Someone who finds the app in the store and is not on the list cannot get in. Review can refuse an app like that too | Apple, user |
| Fill in **who runs CELLR**: `CELLR_LEGAL_NAME` and `CELLR_CONTACT_EMAIL` in production, and have the legal texts checked                                                                                                                                                                  | Until both are set, the privacy, terms and support pages call themselves a draft                                    | Apple       |
| Decide **who reads reports** and how soon                                                                                                                                                                                                                                                 | Guideline 1.2 asks for a timely answer; nobody is alerted                                                           | Apple       |
| Bundle identifier, app record, EAS project, the condition on the publishable key (OD-017), and approval of **each build**                                                                                                                                                                 | Nothing has been proven on a signed build yet                                                                       | Apple       |
| **Run the device scripts** in `apps/mobile-expo/README.md`. The repository records no run of the eight feature scripts there                                                                                                                                                              | Camera, VoiceOver, large type, lost connections and two members at once cannot be shown by tests                    | user        |
| The **reviewer's account**: a PIN, a filled household, a second member with a tasting and a label photo (else the reviewer cannot see Report), and no AI consent given yet, so that the reviewer sees the question                                                                        | Guideline 2.1                                                                                                       | Apple       |
| Enter the store's forms: privacy, age rating, trader status, content rights, countries, screenshots                                                                                                                                                                                       | [STORE-SUBMISSION.md](STORE-SUBMISSION.md) §3, §4, §6 and §7                                                        | Apple       |

## Open pull requests this list counts as open

| Pull request | What it brings                                                                          | Waits for      |
| ------------ | --------------------------------------------------------------------------------------- | -------------- |
| #319         | Deleting an account also removes the person's photos and own notes in shared households | Migration 0085 |
| #318         | Block, report, a small word filter; on the web's friends pages and the server           | Migration 0086 |
| #321         | The AI is paid once per household and wine                                              | Migration 0087 |
| #314         | Friends in the app, off in production builds                                            | #318           |
| #329         | Block and report in the app                                                             | #314           |

#334, Report on the web's wine page, was merged while this list was made.

## Known limits that are not web gaps

Low risks of the app in the architecture register that can stay for version 1: a sign-out the server never heard of is
not sent again (R-NAT-4), an add interrupted by closing the app is not resumed (R-NAT-5), and a scan whose answer was
lost can count twice, after a question (R-NAT-6).

## How this was checked

By reading the web's screens and requests next to the app's, on the commit above. Neither the web nor the app was run
for this, and nothing hosted was looked at: which server flags, migrations and variables production has is not shown
here.
