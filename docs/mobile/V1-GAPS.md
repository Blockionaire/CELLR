# Version 1: what the iPhone app still lacks

**Status:** read from the code on `origin/main` at `98027217`, 2026-12-24, feature by feature, and brought
up to #351 and #363 (`d4a4de83`). It approves nothing: "needed for v1" is a recommendation. A pull request that is not merged
counts as **open**, whatever it already does.

**Scope:** what the web can do and whether the app can. Not here: how it looks ([WEB-LOOK.md](WEB-LOOK.md)), and the
store's own forms and release gates ([STORE-SUBMISSION.md](STORE-SUBMISSION.md) §7 and §9).

**In short:** nothing in the app's own features blocks version 1 any more. What is left is the owner's: accounts,
decisions, forms, and trying the app on a phone.

**State** is one of: **done** (in the code on `main`, with the pull request that finished it, where one did so since the
first version of this list), **open** (something is missing; the cell says what), **later** (decided or advised: not in
version 1). Where a feature has something open, **needed for v1** says who needs it: **Apple** (review can refuse the app
without it), **user** (an ordinary person who only has the app gets stuck or misled), **no** (it can wait).

**Size:** S is hours, M about a day, L several days, of building; review and the device test come on top.

Paths are short: `app/` is `apps/mobile-expo/src/`. The numbers in brackets are those of the first version of this list,
because code comments point to them.

## Feature by feature

"Done" is about the code. No feature has a recorded run on a phone in this repository; see "What needs a phone".

| Web feature                                                                                    | State | What was done, or what exactly is missing                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | Needed for v1 |
| ---------------------------------------------------------------------------------------------- | ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- |
| **Sign in** with an e-mail code or a PIN (`app/app/sign-in.tsx`)                               | done  | "Send the code again", with 30 seconds between two (13, #340); the offer to set a PIN, once after the first sign-in on a phone                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | —             |
| **Onboarding**: name, household or invite code, delete the account (`app/features/onboarding`) | done  | The app also asks "I am 18 or older" and offers a currency                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | —             |
| **Home** (`app/features/home`)                                                                 | done  | Open: "Help me choose" (the Sommelier, later), and the invitation to photograph a bottle                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | no            |
| **What do we drink with dinner** (no web counterpart; the old Wijnkelder app's)                | done  | Pick a dish on Home, get the best bottles of your own cellar with the reason, the ripeness and the place. Worked out on the phone: no AI, no cost. Open: the old app's five occasions                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | —             |
| **Cellar**: search, filters, sorting, favourites, history (`app/features/cellar`)              | done  | List and grid, as on the web (#341). Ripeness and favourites as chips on the list with live counts, sorting by worth, the value of what is shown, and searching by grape, appellation and own notes (as in the old app). Three tiles at the top: the wishlist, my taste and Insights. As on the web: a search bar that sticks and frosts, a swipe of a row to favourite it, wines gliding on a search, filter or order (up to 60). The cellar as racks and in 3D is in the view switch. A plus in every view adds wines. An empty rack spot takes a bottle. Open: ways in to the wishlist and ratings, which are on Profile, not here (10)                                                           | no            |
| **A wine's page**: facts, drinking window, bottles, purchase, gifts and occasions              | done  | "Add more" for the same wine and vintage (15, #340). "Where is it?" opens the place with the bottle lit, as racks or in 3D (9). Move from here, one bottle or several, and take several out together (6, 8)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | no            |
| **Correct a wine or a bottle's vintage, merge doubles**                                        | done  | #312                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | —             |
| **Label photos** on the wine's page, front and back                                            | done  | Open: marking where the label is, which only serves the web's 3D bottle                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | no            |
| **Open a bottle, take one out, undo, history**                                                 | done  | #312, #326                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | —             |
| **Tasting notes and stars** (`app/features/cellar/tasting-sheet.tsx`)                          | done  | Stars in tenths, by sliding, as on the web (#349); a bottle above them that fills with the rating (#366)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | —             |
| **The AI's wine profile and value**, on a tap and with consent                                 | done  | Two people asking together pay once (migration 0087, #343). Open: a profile by itself after an add or for a whole batch, as the web does (16); the app waits for a tap on the wine's page                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | no            |
| **Own value, sources, ratings from outside**                                                   | done  | A value says what it rests on, from which day it is and how sure it is (`value-trust.ts`); a total says whose values it adds up. Open: the day of an own value and the look-up days behind a total, which no answer of the server holds; what other people wrote about a wine (behind a server flag on the web too)                                                                                                                                                                                                                                                                                                                                                                                  | no            |
| **Scan one label**: read, review, count, price, date, place (`app/features/add`)               | done  | A wine that is not bought goes to the wishlist in one tap, with Undo; a photo that was not read (no connection, a limit, a server error) is filled in by hand under it. An external source's records that may be the wine are offered under a new wine, with the source credited. Open: a back label during the scan (on the wine's page it works), records of external sources in the review's search of one's own wines, as the web shows them (22)                                                                                                                                                                                                                                                | no            |
| **Bulk Scan** (`app/scan/batch.ts`)                                                            | done  | Every photo is confirmed and every bottle gets its own place (#350). An unfinished batch is kept on the phone, asked about at the next start, and warned about before a household is left. It holds 150 photos (17). A photo that failed, was lost or waits can be filled in by hand. Open: to the wishlist from a batch                                                                                                                                                                                                                                                                                                                                                                             | no            |
| **Add by hand**, from the catalogue or a new wine                                              | done  | A new place can be made halfway, in a sheet, with the wine and the details kept. A search without a result in the cellar's list or at an empty spot takes its words along                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | —             |
| **Places**: list, map, new, change, delete, move, bottles without a place                      | done  | Changing a place's kind and size (14, #340); the web's look of the rack (#341); dragging a bottle to another spot, and swapping two (7, #363). A free spot that is tapped takes a bottle                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | no            |
| **Wishlist, my ratings, taste profile, Insights**                                              | done  | #313. Insights has the old app's figures and says what each leaves out: litres, average price, price bands, the bottles worth most and that cost most, spending per year, pace and how long the cellar lasts, vintages. A wine on the wishlist opens as a full wine card, and the list can be searched, sorted and grouped. After adding a wine that is on it the app asks whether the wish goes or stays, and a wine's page has "Want again". My taste shows which bottles in the cellar suit it and why, favourite producers, what is almost a favourite, what stands out and the best value, and opens a favourite's wines in the cellar; a wish that suits it says so. Not on the web's page yet | —             |
| **Profile**: name, photo, language, PIN, AI consent, feedback, download my data                | done  | The photo: #312. Whether my confirmed wines help CELLR's shared wine list, in the web's words, while the server collects; the note about it under the viewfinder and when adding by hand                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | —             |
| **Household**: name, currency, members, invite, leave, delete, switch, join                    | done  | Name and currency: #325                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | —             |
| **Delete the account**, also during onboarding                                                 | done  | The person's own label photos go, also in households they share, and so do the notes only they wrote (migration 0085, #343). A rare gap, a profile photo put on while the deletion runs, is #347 (open, migration 0089)                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | —             |
| **Report** another member's tasting or label photo                                             | done  | A written tasting goes to the report queue with a reason (migration 0086, #343); a label photo, and a tasting without a note, go through feedback, with ids only. See the note below                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | —             |
| **Friends**, sharing, recommendations, blocking a person                                       | later | Built (#343, #346) and off in production builds (`eas.json`); on in the preview build, so the first TestFlight build shows it. Decided: a later version                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | no            |
| **Reminders** for a kept bottle                                                                | open  | Home shows them. A push needs a server part for iPhones; the server knows browsers only                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | no            |
| **Theme choice** (12)                                                                          | open  | The app follows the iPhone. A choice in the design plan                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | no            |
| **Import from Wijnkelder** (`app/features/import`)                                             | done  | From Profile, or an empty cellar (#351); off without a connection. Open: one file coming over only once, and the wishlist and own values (#404, draft, migration 0091)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | no            |
| **Sommelier, Tonight, purchase check**                                                         | later | Decided: version 1.1 ([NATIVE-APP-PLAN.md](NATIVE-APP-PLAN.md) D2)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | no            |
| **Points, bottle photos for the library, record pages**                                        | later | Partly behind server flags                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | no            |
| **The cellar without internet** (`app/offline`, #408)                                          | done  | More than the web: the whole cellar from an encrypted copy on the phone, to look at only: the list, the places, every wine's page and its label picture, fetched quietly while the app is open, and Profile says how far it is; a wine's saved page shows after 0.3 seconds without an answer, also before the iPhone notices, and says so after 2 ([SAVED-CELLAR.md](SAVED-CELLAR.md)). Open: changing something without a connection, to be sent later                                                                                                                                                                                                                                             |
| **Rack builder, 3D cellar, Smart Cellar**                                                      | later | Behind server flags                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | no            |

**Report and guideline 1.2.** With friends off, people see only what members of their own household added, and joining
one takes an invite code. Report, removing a member and leaving are there. Blocking a person exists only in the friends
area, and notes and photos in a household are not filtered, on purpose ([SOCIAL-SAFETY.md](../SOCIAL-SAFETY.md) §3).
Whether a reviewer asks for more in a household app is a judgement, not something the code settles.

## What can still be built without the owner

| #   | What                                                                                                                         | For | Size |
| --- | ---------------------------------------------------------------------------------------------------------------------------- | --- | ---- |
| 20  | **Expo SDK 59** once it is stable: Expo Go then stops opening this app ([NATIVE-APP-PLAN.md](NATIVE-APP-PLAN.md) §5, step 3) | —   | M    |

Everything else is a **no** above and can follow version 1: profiles after an add or a batch (16, M),
external sources in the search from a scan's review (22, S: a record chosen there starts a new wine, with its credit;
the records the scan itself found are offered since register 1.136.0).

The moving cellar list, for later (none blocks): a second swipe does nothing while the heart of the first is still being
saved, which lasts until the cellar is read again, so it may feel dead on a slow connection; in a cellar of up to 60 wines a
card among the first nine rises in again when it comes back (a filter off, grid to list, back from 3D); the same wine's
heart changed on the list and on its page at once, with the answers in reverse order and the reading after both failing,
leaves the older one until the next read; and the bar may keep its glass when a filter shortens the page under it, which on
the plain page behind it hardly shows.

Worth, for later: an own value on a vintage held only in two odd sizes (say a half and a magnum) counts for neither, and
the value over time counts an older look-up in the household's currency, also when today's is in another.

The import from Wijnkelder, for later (from the review of migration 0091, 2026-12-25; none of them loses or doubles a
bottle):

- A wine of the shared catalogue that comes in as the household's own, because one of its years is refused or the import is
  over its 150 new years (`server/cellar/import-years.ts`), while the household already has bottles of the catalogue's
  one: the wine is then there twice. Nothing is lost, and merging the two puts it right. The page after the import says
  how many came in that way, on the web and in the app; it does not name them, and a repeat after a lost answer does not
  say it, because it is not kept with the import.
- Two wines merged while an import that had just found one of them is under way: the import is refused whole, and trying
  again works. What the person reads then is the general "That is still in use, so it can't be removed yet", which is
  about something else (`apps/web/src/server/db/errors.ts`, 23503). It should say that something changed meanwhile and
  to try again.
- After a lost answer the website sends the same request again, which is safe. It does not first ask what became of it
  (`GET /api/v1/import/wijnkelder?key=`), as the app does, so the person has to press the button to find out.

Wishes that are not web gaps: the short introduction before the first sign-in is built (`app/features/intro`): your cellar
in your pocket, scan a label, know when to open it. Its words still need the owner's agreement, and it has to be seen on
a phone.

Done since the first version of this list: 1 (take a bottle out, #312 and #326), 2 (several bottles from one scan, #322),
3 (rename the household and its currency, #325), 4 (correct a vintage, #312), 7 (swap two bottles, #363),
11 (profile photo, #312), 13 (send the code again), 14 (a place's kind and size), 15 (add more from the wine's page), 18
(the privacy policy and support page speak of the iPhone app) and 19 (version `1.0.0`), the last five in #340; 21 (the
privacy manifest names the file picker's reason, 3B52.1); and 6 (move from the wine's page), 8 (several bottles at once) and
9 ("Where is it?"), together.

Home moves as on the web, and a little more: "Something else" slides the words in and sets the next bottle down on its
foot, the first bottle fades in once, the shelves stop at each bottle, and tonight's bottle leans very slightly as the
page scrolls (`app/features/home/tonight.tsx`). To look at on a phone; tests cover the rules, not the feel.

The Cellar's racks view is the website's, with each place seen straight from the front (`app/features/cellar/cellar-racks.tsx`,
`app/features/places/floor-plan.tsx`, drawn by `front-model.ts`): each place as a card that opens to the rack, cabinet,
shelving, fridge or wall mount in its own materials, with the round end of each bottle lying in it (glass, a capsule in
the wine's colours, a cage on sparkling, wax on fortified, a half bottle for dessert) and the CELLR mark pressed into
the capsule where a spot is 28 points or more; an empty spot is a hollow or a shelf's cradle. The old tilt and its
switch are gone (the owner, 28 December: it only showed a grid of squares). "Ready now" or a kind of wine (each chip
with its colour beside the word) dims the rest to 22% and rings what it lights in gold. A tap opens the wine, a hold
moves the bottle, and the place itself is one tap further. One SVG per place, no GL. Under Reduce Motion the rings come
at once; with VoiceOver each plan is one button that opens the place. To look at on a phone: the mark on a small
capsule, and a 30 by 30 place.

"Where is it?", moving and several bottles at once, from a wine's page (`app/features/cellar/where-screen.tsx`,
`many-bottles.tsx`, `app/features/places/move-many.ts`). Open in it, none blocking:

- **The server has no call for several bottles at once**: each is a request of its own. When the app is killed halfway, the
  ones that went stay where they went, with no message and no Undo; the cellar shows where each is.
- **Undo of a move is the app's own**: it reads the places and moves back only what still lies where the move put it.
  Someone who moves such a bottle in the second between that reading and the request is overruled, as with every ordinary
  move (below).
- **A take-out that was not heard of** is kept on the wine's page, for as long as that page is open. Left before it was tried
  again, History says what became of the bottle.
- How the last look (racks or 3D) is remembered is as the Cellar's own view: until the app closes, then racks again.

An empty spot that is tapped, in the racks view, in 3D (a see-through bottle) and on a place's own page, takes one of the bottles without a place, or a
new one added by hand (`app/features/places/fill-spot-sheet.tsx`). Open in it, none blocking:

- **A move of a bottle that has a place does not say where the phone last saw it** (the move screen, a drag), so one that
  someone else moved a moment before is taken from there. Placing a bottle without a place does say so
  (`from: "unplaced"`): someone else's place for it stays, with a 409. A server from before that reads past it.
- The scanner does not carry the spot along; the website does.
- With a server or a saved copy from before `GET /racks` named each bottle's size, it comes from the cellar's list and,
  for a vintage in several sizes, from that wine's page: ten pages at most, the rest says "Size not known". To be removed
  once no such answer is left.

Also done: one scan that is not saved goes on after the app was closed, as a batch does
([KEPT-BATCH.md](KEPT-BATCH.md), "One scan"), and a link to a place that starts the app opens that place, over the list of
places, also when sign-in comes first (`app/features/places/place-link.ts`). Open in them, neither blocking: what was read
of a label while the app was closed cannot be asked back for a single scan, so it is read again only after a confirmation
(R-NAT-6); and add by hand still lives in memory only. The steps on a phone: [PHONE-TESTS.md](PHONE-TESTS.md), tests 2
and 5.

Also done: the scanner has the web's own viewfinder, for one label and for Bulk, instead of iOS's camera (#381). No
iPhone has shown it yet: the steps are in the app's README, "Device test: The viewfinder".

Open in it: iOS can stop the camera while the app stays active (a video call in picture-in-picture, an overheated phone).
`expo-camera` 58.0.15 neither tells JavaScript nor checks that the camera runs before it takes a photo; iOS may then end
the app. JavaScript cannot close this. An own build could, with a small patch of the package's iOS code: refuse a photo
while `session.isRunning` is false, and report the capture session's interruption and its end, so that the viewfinder
starts a new view. Not patched: Expo Go would not have it, and the device test first shows how iOS takes it.

**The 3D cellar** is the website's 3D view of a place made without the Rack Builder (`apps/web/src/features/cellar/three`):
each kind of furniture in its own look, the bottle taken out wearing its real label, and an empty place standing as its
own empty furniture that says so, with "Place a bottle" (`app/features/places/rack3d`). That is every place the app
makes and, while the Rack Builder is behind its server flag, every place there is.

Later, once the Rack Builder is live: a place built from a template (`storage3d/families.ts` and `parts.ts` on the
web, shown when `CELLR_SMART_CELLAR_3D` is on) looks the same in the app. The template's furniture moves to
`@cellr/domain` so the website and the app draw it from one source, the website unchanged; the app reads a place's
template from the smart-cellar requests when they are open; and its renderer learns what templates have that plain
places lack: rods, angled boards, and bottles lying sideways on wall pegs. Until then such a place shows in the app as
its kind, rows and columns.

The first two of those are in: the wine coolers. Where `GET /smart-cellar/storage` answers, a place built on the
website as a single, dual-zone or undercounter cooler is drawn as one in Racks (`app/features/places/front-model.ts`:
a head and a display, an insulated bar between zones, the light in each zone, a glass door or a solid one standing
open, a foot, built in under a worktop) and in 3D (`rack3d/scene-model.ts`), in the colour chosen on the website,
with each zone's set temperature in words under the plan. And making a place offers the builder's classic rack and its
three coolers with a live preview (`place-design.ts`, `place-preview.tsx`): shelves, positions, zones and set
temperatures within the template's own limits, saved as the place and then its design
(`PUT /smart-cellar/storage/:id/layout`) where `GET /smart-cellar` says designs are saved, and made plain, said
before saving, where it does not or that could not be checked (with a way to check again). Its look (material, colour, light, door) is the template's default for now: the
website changes it. Which cooler it is, its shelves, its zones and what they are set to are changed after it was made too,
from "Manage place" (`zones-edit.ts`, `zones-screen.tsx`): the Rack Builder's rules and warnings, saved against the version
they were read in.

A new wine cooler can also be filled in by brand and model (`fridge-picker.tsx`): a fixed list of 30 fridges of six
brands in the domain package (`packages/domain/src/fridge-models.ts`), taken as facts from the makers' own product pages
and manuals, each with its address and the day it was read. One shelf in the app is one row of bottles in the maker's
loading plan, so a shelf with two layers is two; where a row is narrower than the widest, the form says which and by how
much. Everything can be changed and undone before it is saved, and "My fridge isn't listed" leads back to the form as it
was. A model whose bottles per shelf the maker does not state is not in the list; how to add one is in the file's own
comment, and `fridge-models.test.ts` checks that the rows add up to the stated number of bottles. Still to come: the same
picker in the website's Rack Builder, which can use the same list.

The bottle's flight from a card to the wine page and back (`ui/flight.tsx`, `ui/flight-model.ts`), for later (none
leaves a bottle behind; each ends within the flight's own limits):

- A card that moved while its page was open (the list re-sorted, a filter changed, a card removed by another device) is
  flown back to where it was when it was tapped. The way back is known only from that moment: the page underneath is
  not drawn while it is covered, so it cannot be measured again.
- Reduce Motion switched on while a picture is in the air: that flight finishes; the next one does not start.
- The picture flies over everything, also over the cellar list's sticky search bar and its filter pills, which a card
  passes under while it is scrolled. The web's morph does the same; a clip to the list's own area would need that
  area measured too.
- The band behind the clock on the wine page is drawn in the page's light, but the short fade under it starts from the
  light's colour in the middle of the screen. At the sides, where the light is dimmer, the fade is a shade lighter than
  the page. A fade in the light's own shape needs a mask, which React Native's views do not offer.

**Opening a bottle as the old Wijnkelder app did, and its fuller tasting note: a proposal, after the queue 0088 to 0092.**
The open sheet now asks how many and how it was (stars and a note), and the wine page has minus and plus by the count
with "same again". What the old app also had needs this, and nothing of it is built yet:

- **The day it was opened: no migration.** `bottles.opened_at` may be written by a member and backdated already (the
  trigger in 0004 only fills it when empty), and `tastings.tasted_at` exists. Only the API: `open` takes an optional
  `openedOn` (a local date, not in the future), the cellar service writes `opened_at` from it and the tasting saved
  with it takes the same day. Restoring clears `opened_at` already.
- **The occasion it was opened for.** One per bottle, not per person: `bottles.opened_occasion text`, at most 120
  characters as `bottle_extras.occasion_title` (which is what a bottle is _kept_ for, not what it was opened for),
  granted for update, cleared by restore. When the bottle was kept for an occasion, the sheet offers that one.
- **Smell and taste apart, and "buy again".** Per person, on `tastings`: `nose text` and `palate text` (each at most
  2000 characters, as `note`, which stays as the overall note) and `buy_again boolean` (null: not said). The
  `tastings_has_content` check is dropped and added again to count them, the insert and update grants name them,
  `SaveTastingSchema` and `TastingView` carry them, and the web's rate sheet shows them as the app's does.

One migration, `tasting_details`, numbered after the last of the queue, with `pnpm db:types:check` and the register in
the same pull request. Old tastings keep their note as it is: nothing is split or guessed.

**Minus, plus and opening several: for later** (from the review of #406):

- Undo of a plus takes the bottle out as "removed", because the server has no delete for a bottle: it stays in
  History with a way back, and counts in neither spending nor pace.
- Undo of several bottles where one fails: each that fails gets its own Notice in the page, but nothing says how
  many did go back; when the page is left meanwhile, a failure is not seen there (History has the way back).
- The app killed halfway through opening several: the bottles opened so far stay opened, with no message and no
  rating saved.
- The open sheet with its stepper, stars and note at the largest text size, and the Dutch lines' lengths, need the
  phone.

**Migrations 0085, 0086 and 0087** (deleting an account completely, reports and blocking, one payment per question to the
AI) are applied on staging and production since 2026-12-24.

## What needs a phone

The scripts are in `apps/mobile-expo/README.md`, one per part: the first proof (Phase 0), Places, the cellar, Home and
onboarding, adding a bottle, several bottles in a row, Profile and account, wishlist with ratings, taste and Insights,
bringing the old app's cellar over, and AI consent. The one for Friends waits with Friends. The repository records no
full run of any of them. [PHONE-TESTS.md](PHONE-TESTS.md) is the short version: per test what to do and what should happen,
for what only a phone can show, with what is known and not fixed.

| What                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Why tests cannot show it                                                |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| The ten scripts, in Expo Go or on the first build                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Camera, VoiceOver, large type, lost connections and two members at once |
| The vibration of the stars and other touches (#349), the thin symbols and floating buttons (#359), dragging a bottle (#363), the bottle that fills with the rating (#366), the tab bar's glass, gliding pill and raised Scan button, the light on dark pages, and folding parts (#378), the launch that goes on from the splash screen, the message pill and the bottle that settles (#383), the PIN's keys and shake, placing the profile photo with two fingers (#393), the glass that fills while the app waits and the first row that shows its swipe | They are felt and seen, not computed                                    |
| A signed build: cold start, a reinstall that is signed out, the icon in its three states, permission texts in both languages                                                                                                                                                                                                                                                                                                                                                                                                                              | Expo Go is another app with its own icon and permissions                |

## What only the owner can do

| What                                                                                                                                                                                                                                                                                                                          | Why it is needed                                                                                                                     | For         |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ | ----------- |
| Confirm the **name** and the **bundle identifier**. Both are open again: `CELLR` is a working value and the identifier a placeholder, both in `src/config/app-name.json`, no build starts before the identifier is decided ([FIRST-BUILD.md](FIRST-BUILD.md)), and nothing is registered under the name until it is confirmed | The app record needs both, and an identifier can never change after the first upload                                                 | Apple       |
| The primary language, the app record, the EAS project, the condition on the publishable key (OD-017), and approval of **each build**                                                                                                                                                                                          | Nothing has been proven on a signed build yet                                                                                        | Apple       |
| **Open sign-up** at the public release. Decided on 2026-12-24 (D1); the day itself follows [OPEN-SIGNUP.md](../OPEN-SIGNUP.md). The texts then change with one setting (`CELLR_SIGNUP_TEXTS`, #356). Before it: the protections in #361 (draft, migration 0092)                                                               | Until then someone who finds the app in the store and is not on the guest list cannot get in, and review can refuse an app like that | Apple, user |
| Fill in **who runs CELLR**: `CELLR_LEGAL_NAME` and `CELLR_CONTACT_EMAIL` in production, and have the legal texts checked                                                                                                                                                                                                      | Until both are set, the privacy, terms and support pages call themselves a draft                                                     | Apple       |
| Decide **who reads reports** (`/admin/reports`) and how soon                                                                                                                                                                                                                                                                  | Guideline 1.2 asks for a timely answer; nobody is alerted                                                                            | Apple       |
| The **reviewer's account**: a PIN, a filled household, a second member with a tasting and a label photo (else the reviewer cannot see Report), and no AI consent given yet, so that the reviewer sees the question                                                                                                            | Guideline 2.1                                                                                                                        | Apple       |
| Enter the store's forms: privacy, age rating, trader status, content rights, countries, screenshots                                                                                                                                                                                                                           | [STORE-SUBMISSION.md](STORE-SUBMISSION.md) §3, §4, §6 and §7                                                                         | Apple       |

## Open pull requests that touch this list

| Pull request | What it brings                                                     | Waits for              |
| ------------ | ------------------------------------------------------------------ | ---------------------- |
| #404 (draft) | One backup comes over once; the wishlist and own values too        | Review, migration 0091 |
| #347 (draft) | Reports about deleted people go; a profile photo during a deletion | Migrations 0088, 0089  |
| #361 (draft) | Protections for an open sign-up                                    | Review, migration 0092 |
| #353 (draft) | A better price look-up                                             | Review, migration 0090 |
| #335         | The design pass, prepared (documents only)                         | Review                 |

None of these is needed for the first TestFlight build. #361 belongs before the day sign-up opens.

## Known limits that are not web gaps

Low risks of the app in the architecture register that can stay for version 1: a sign-out the server never heard of is
not sent again (R-NAT-4), an add interrupted by closing the app is not resumed (R-NAT-5), and a scan whose answer was
lost can count twice, after a question (R-NAT-6).

## How this was checked

By reading the web's screens and requests next to the app's, on the commit above. Neither the web nor the app was run
for this, and nothing hosted was looked at: which server flags, migrations and variables production has is not shown
here.
