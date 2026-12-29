# The cellar without internet

Many cellars have no signal. The iPhone app therefore keeps a copy of the whole cellar, and shows that when CELLR
cannot be reached: every bottle with its page, notes, drinking window, value and place. **Looking only:** whatever changes something is off until there is a connection, and nothing is
kept to be sent later.

## What is stored

| What                                                                                                  | From                                                                                                                                                                               | Bound                                                                                                                                                       |
| ----------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Who and which household                                                                               | `GET /me`: the person's id, name and language; of the active household its id, name, currency, role and size                                                                       | One person, one household                                                                                                                                   |
| The bottle list                                                                                       | `GET /cellar`                                                                                                                                                                      | Whole                                                                                                                                                       |
| The places, and what sits in each spot                                                                | `GET /racks` (the list, the racks, the map and the 3D view)                                                                                                                        | Whole                                                                                                                                                       |
| The pages of all wines in the list                                                                    | `GET /cellar/pages`, or `GET /cellar/:id` and its two companions when a page is opened: the wine, its stored profile and value, and extras (purchase, occasion, who gave a bottle) | Only wines still in the list, at most 16 MB with the list, and see "What someone takes back"                                                                |
| Label pictures of all wines, their bottle pictures from the shared library, and pictures already seen | The picture view's own disk cache; labels in their small size                                                                                                                      | bottle pictures fetched until 60 MB, 150 MB for all; above it bottle pictures go before labels; iOS's picture cache drops one a week after it was put there |

Of a wine whose page is not saved yet, the page says so first, and shows what the list and the places know: the wine, when to drink it, how
many there are and where they are. Profile says how far it is, in one line: "All 214 wines are available without
internet", or "Still saving for use without internet: 40 of 214 wines".

**It holds words of the other members of the household.** A wine's page has everyone's tastings (first name, score, note),
the list has the notes the household wrote about a wine, and the extras say who gave a bottle. Everyone in the household
sees those anyway, so they are kept, and the privacy page says so.

**Never stored:** tokens, the e-mail address, the profile photo, the choices about the AI, Home, history, the
wishlist, my ratings, the taste profile, Insights, and anything of friends or other households. Left out of what is
stored, because no screen needs it without a connection: the user id of who wrote a tasting or added a photo, the name
and address of the web pages a profile or a price was read from, what the AI wrote about what a value rests on (free
text, which can name a shop), and what other sites and people outside the household say about a wine (its sources and
community ratings, which can be withdrawn at any moment). Where links are missing the page does not say that there are
none. Of a price's pages stays what the price says about itself (no bottle size given, an auction, converted, without
tax) and from how many different sites it is, as a number: without those an unsure price would look sure. The same goes for
what other years cost, when a look-up found no price for this one.

### What someone takes back

A note or a tasting that was changed or deleted must not live on in a copy. When the app has a connection:

- as soon as the household says something else about a wine in a newer list than in the one before, the saved page of that
  wine goes: its notes, score, photo, occasion, name or own drinking window. It is kept again when it is opened again. After
  a change made on this phone, a page read after that change stays. What changes by itself does not count, or a new month
  would empty the copy: an estimated window's phase, a worked-out value, where the bottles are. A value the household
  gave a wine itself does count (the list says so since register 1.78.0, `worth.own`; with an older server it is one of
  the things the list does not show);
- as soon as CELLR says that a wine is gone or not theirs, its saved page goes, and it is not shown from the copy again when
  the next answer fails;
- a page that was not fetched again for 7 days goes, with its profile and purchase. That covers what the list does not
  show: what was paid, who gave a bottle, a tasting's own words. The app fetches every page again well before that (see
  "How it is filled"). Only a phone that was without a connection for more than a week has older ones when it is back:
  those get ten minutes to be fetched again first, or the cellar would be empty when that connection is gone a moment
  later. Only time counts in which the app was in front, had a connection and knew who this is, all together since the page
  was a week old and since the app was started. After 14 days a page goes at the first change that is saved, whatever the
  connection was.

The list that is saved has always been compared first, also when it came in while the copy was being made.

Without a connection nobody knows what was taken back, so nothing is deleted for it: there the 30 days are the limit, for
each page by itself. A page can be older than the list it is with (the list came through and the pages did not); one that
was fetched more than 30 days ago is not shown, the wine then stays on what the list knows, and Profile does not count it.
What is on screen already is held against it as well, every half minute: a page goes by itself, and when the list, the
places or `GET /me` is that old, the whole copy goes at once.

### Bounds

At most 16 MB together; the pages fetched longest ago go first, and Profile then says how many wines are there. The list
and the places alone may be at most 8 MB. When they are more, there is no copy, and the screen says so when CELLR cannot be reached: "Your cellar is too large for a saved copy on this iPhone, so
it can only be seen with a connection." A wine's page then says that too, instead of "not saved on this iPhone yet". It is tried again when the cellar holds more or less (wines, bottles, notes), and
once after every start of the app; not at every answer.

A copy of which the list, the places or the answer of `GET /me` are older than 30 days is not shown and is thrown away, with the pictures. **That age rests on the phone's own clock.** A clock put back to
more than a day before the copy was made is noticed, and the copy is thrown away; one put back by less, or put back
while the copy is young, lets it live that much longer. There is no other clock without a connection.

## Where, and how it is protected

In a folder of the app's own `Library/Caches`, which iOS leaves out of iCloud and computer back-ups. iOS may also clear that
folder when the phone is full; the copy is then gone until the next time the app has a connection.

- `list`: who, the list and the places, written and read whole;
- `pages-1`, `pages-2`, …: the wines' pages, about a hundred in each, at most 512 KB. A page is read from its file when
  it is opened. A file is never changed: what goes from it or is added makes a new one;
- `index`: which of those files count, and where in them each wine lies.

A change is written in this order: the new files, the index, then every file the index does not name is deleted, and the
list last. A phone that dies in between has the older list with fewer pages, never the newer list with a page it takes
something back from. A file that is not named is also deleted when the copy is first read after a start: that covers what
such a death left, and the one file an app from before this kept (`<environment>.bin`). That older copy is not converted:
it is thrown away and fetched again.

Every file is encrypted (AES-256-GCM, by iOS's own CryptoKit through `expo-crypto`, which the app already has), and can
only be opened under its own name, for its own person and household. The one key is in the iPhone's Keychain, readable only while the phone is unlocked and never carried to another phone. So the copy can
be read only on this phone, by this app, unlocked. The pictures lie in iOS's own protected storage, as they did before.

## When it is shown

The server is asked first, always. The copy is opened only for the person whose session is on this phone, when:

- `GET /me` cannot be reached, or has not answered after four seconds; or
- the app is open already, and a page that is in the copy cannot be loaded; or
- the app is open already, the iPhone says there is no connection, and a page is opened (or was still loading).

**A wine's page does not wait for the iPhone to notice.** Between the connection going and the iPhone saying so there can be
seconds, and a request sent in them can hang for up to 20. So a wine's page that has nothing 0.3 seconds after it was opened
shows its saved page, with a connection as far as anyone knows. Nothing on it can be changed; the rest of the app goes on
as usual. The request goes on too, and the page's own answer takes the saved page's place and ends this at once: its
profile and extras are fetched again after it, and do not hold it up. Only the two forms that are filled from those, "About
this bottle" and the household's own value, wait for that part itself (`ui/until-fetched.tsx`): they could save old words over
newer ones. When it could not be fetched, their button is off.

With a connection that is mostly over within a second, so for the first 2 seconds the page says nothing of it: no line,
and its buttons look as always. A press in that time is not lost: the button shows that it waits, and does what it does once
the answer is there (`ui/held-press.ts`). Only the last press waits; another press or leaving the page ends it, and so
does an answer that makes it another button, the app leaving the front, or signing out. After 2 seconds the page says that it is a saved one and from when, and its
buttons say that they need a connection. Nothing on the page moves then.

- **CELLR is not reached, or the iPhone says there is no connection:** it becomes the saved copy described here, at once.
- **CELLR refuses the page for now** (too many requests): only this page says that it is a saved one, and it is asked for
  again after half a minute, or when CELLR said it may. The rest of the app can change things as usual.
- **Only the profile or the extras fail:** that part says so. It never makes the app show its saved copy.
- **A newer list came in and was not compared with the one before yet, or something was changed on this phone and no newer
  list was compared since:** no page goes ahead, because it could show what was just changed or taken back. As soon as that is
  known it can.

Closing the page takes it out of memory again: nothing saved is ever left looking like an answer.

A page is read from the phone without waiting for a save that is going on: that can take seconds, and a file of the copy is never changed, only
replaced by another one. Only while a newer list waits to be compared it does wait for its turn.

**A page never goes on loading without a connection.** In the last case the copy is not kept waiting for the request to
fail: over a connection that just went a request can hang, renewing a token keeps trying, and leaving the page stops both
before they fail. An app that was opened with a connection and then lost it could so stay on a wine's loading picture
(until register 1.93.0). Now a saved page is there at once; one that is not saved says
so after 0.4 seconds (with a connection and the saved copy on screen it says nothing of the kind while its request is on its
way: it shows what the list knows, with the button busy, and "not saved" only once the request failed); and while the iPhone says there is no connection any read ends after 5 seconds instead of 20, on every
screen. It is still sent, because iOS can be wrong.

That needs no valid access token: an expired one can only be renewed with a connection, and until Supabase answers
nobody knows more than that this phone is still signed in. Nobody signed in, no copy: the PIN and the e-mail code are both
checked by the server, and signing out has deleted the copy.

iOS is sometimes wrong when it says there is no connection. An answer in CELLR's own words proves that there is one: it
overrules iOS until iOS says something new.

A line over the tab bar (and on the pages over it) then says that it is a saved copy and from when. On a wine's page that same
line says when that page was fetched instead, which can be another moment: one view says one time. There it stands at the
foot, on top of the page's own buttons, so it is never over the bottle and moves nothing when it comes. VoiceOver hears
it once, however many of these lines there are (`ui/line-voice.ts`).

The app has no lock of its own when it opens: the PIN is a way to sign in, checked by the server. So the copy is never
shown before a sign-in, but whoever holds the unlocked phone of someone who is signed in sees it, as they see the app
with a connection.

## When it goes

| When                                                                      | How                                                                                                                                                                                                                                             |
| ------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sign-out, a deleted account, another person signs in, the session is over | It is on the one list of what a wipe clears (`wipe.ts`): the key first, then the whole folder. A wipe that was cut off is finished at the next start, before anything is read                                                                   |
| Another household becomes active, or the person was removed from this one | The first answer of `GET /me` that says so deletes it, pictures included. What was still waiting to be written for the first one is not written, for neither. A phone that never gets a connection cannot know: there the 30 days are the limit |
| CELLR names a household and the phone has no record of whose copy it had  | The pictures go too: nobody knows whose they are. "Not answered yet" is never taken for "no household"                                                                                                                                          |
| CELLR says that a wine on screen is gone or not theirs                    | What the copy had of it leaves the screen at once                                                                                                                                                                                               |
| Older than 30 days, damaged, an older format, or not this person's        | Deleted when it is read, with the pictures, without a word                                                                                                                                                                                      |
| A page made from it crashes                                               | Deleted; "Try again" starts without it                                                                                                                                                                                                          |

## Keeping it fresh

It is written from answers the app gets anyway, ten seconds after they change (three at a start of the app) and when the app goes to the background.
On top of that the app asks for `GET /me`, the list and the places once when they are older than a day, and for the last
two also when they are older than the last change made on this phone.

A wine's page is held against the places when it is shown: a bottle that moved or left since is shown where it is now.

### How it is filled

`offline/filler.ts` fetches the pages of all wines in the list, also of those that were never opened, with the question
below. In this order: a wine that is not there, one that changed or is half there, then the one fetched longest ago. A
price in a newer list that differs from the one before counts as changed: the page stays, and is fetched again soon.

|                                      | On Wi-Fi                                           | On mobile data                              |
| ------------------------------------ | -------------------------------------------------- | ------------------------------------------- |
| Never saved, or changed              | Yes                                                | Yes                                         |
| Fetched again when it is older than  | 4 days                                             | 6 days, just before it would be thrown away |
| Wines in one question                | 50                                                 | 20                                          |
| Label pictures, then bottle pictures | Yes, after the pages; again in the cache at 4 days | No                                          |

What the iPhone does not say counts as mobile data. The app cannot see Low Data Mode or that a Wi-Fi is another phone's
hotspot: `expo-network` does not tell.

**Never in the way.** One question at a time, with a second and a half after each. Only while the app is in front, the
server has said who this is, no request of a screen is under way and no scan or batch of labels is open; it goes on when the
last of those ends, without looking in between. A question under way when
the person asks for something gets one second more and is then stopped. At rest no timer runs.

**How soon.** With a server that takes 4 seconds for an answer, a hundred wines are there 17 seconds after the app was opened on
Wi-Fi and 35 on mobile data (a test holds it to that). The 3D view does not pause it: only requests to CELLR and the camera
do. Looking up missing prices, which can go on for an hour, does not either (since register 1.93.0; before that nothing was
saved while it ran). On a real iPhone it has not been measured.

**It steps back.** After a failure, a refusal for asking too much (429) or an error of the server it waits 1, then 5, then
30 minutes, or as long as the server says; after an answer that took more than 8 seconds, a minute. Wi-Fi that comes
starts afresh, but does not shorten what the server said. A server that does not know the question (404) is not asked again in this start of the app. No wine is
asked for twice within an hour unless it changed.

**It stops at once** at sign-out, when another household becomes active, without a connection and when the app leaves the
screen. What still comes in then is not kept.

**It can start no AI call**: the question only reads what is stored.

What it costs, with pages in which every text is about as long as a real one:

| Wines | Questions the first time (Wi-Fi / mobile data) | Size on the phone | Label pictures (estimated) |
| ----- | ---------------------------------------------- | ----------------- | -------------------------- |
| 100   | 2 / 5                                          | 0.7 MB            | 2 to 4 MB                  |
| 500   | 10 / 25                                        | 3.4 MB            | 10 to 20 MB                |
| 2,000 | 40 / 100                                       | 13.6 MB           | 40 to 60 MB                |

After that the same number of questions every four days on Wi-Fi. A picture is asked for once, one at a time. Its id never gets another content, so one that is on the phone is never asked
for again, also not with an ETag: from four days old it is put in iOS's picture cache again from the phone itself, before iOS
drops it. Bottle pictures are fetched until all are 60 MB together, a missing label also above that, within the 150 MB for all pictures.

**Putting back needs no internet and waits for nothing** but the app being in front: not for pages, not for a rest after a
failure, and it goes on while the copy is on screen. 20 go in one go, 4 next to a scan or a request. The app looks at a
picture again when it is due and at the latest after a day, when it comes back to the screen or has something else to do. So
the pictures last as long as the copy, 30 days, for someone who opens the app at least once in the three days between four and
seven. iOS drops them only when the app goes to the background: after a longer time away they are still there at the next
start, and those that were not put back before the app is left again can go. How iOS does this was not measured on a phone.

**Above 150 MB** the app brings all pictures back to 120 MB itself (`makeRoom`): at a start, after about 10 MB that is new
and when the app comes back to the screen. A picture a screen fetched counts for 1 MB, since it does not say how large it
is; the largest is 4 MB, so at most about 40 MB comes in between two looks. First goes what is not one of this cellar's own, the oldest first (large photos
and pictures of other wines), then the bottle pictures of this cellar. The small label pictures never go. iOS's own bound
drops the oldest whatever they are, down to about half, so it is set higher, at 250 MB, where the app should never come.

**Bottle pictures** of the shared library come after all the label pictures, each once, also when several wines have the
same one. A bottle picture that is only the household's own is not fetched for the copy: the server asks for that not to
be stored. Without a connection a wine whose bottle picture is not on the phone shows its label photo. A picture the list
no longer names is not put in the cache again, so iOS drops it within a week. How large they are together in a real cellar was not measured.

**Bottle pictures are fetched small:** WebP, 640 px on the longest side, at most 150 kB (`GET /bottle-art/[id]?size=small`).
While a picture has no small version the server answers with the original, up to 4 MB, and the phone keeps that one.

**Before launch**, and before the first app build that asks for small versions: migration 0099 is applied and the missing
ones are made with the button on `/admin/bottle-photos` (`docs/MIGRATIONS.md`, "Release 0099").

Comparing two lists and writing the copy are done in stretches of about 8 ms with a pause in between, so that a tap is
not held up. Tests do it for 2,000 wines, for the list
(9 ms at a stretch) and for the pages (9 ms, also when every file has to be made again; reading the index is 20 ms in one
piece), and fail above 50 ms without a pause. That is measured on a
computer. On an iPhone neither this nor reading a large copy at a cold start, which is one piece behind the launch
picture, has been measured.

## Many pages in one answer (the server's side)

`GET /api/v1/cellar/pages?ids=a,b,c` answers the pages of up to 50 wines at once. It is
there so that the app can keep every wine's page without asking three questions per wine. The types are in `packages/domain/src/cellar-pages.ts`.

- `householdId`: whose pages these are, from the one read everything in the answer was asked with. Another household can
  become active after the `x-cellr-household` check: the app does not keep an answer that names another one than it asked for;
- `items`: per wine `page`, `insight` and `extras`, exactly what `/cellar/:id`, `/cellar/:id/insight` and
  `/cellar/:id/extras` answer. They are put together by the same functions, and a test compares the two.
- `missing`: ids that are not there for this person. Gone, never this household's, or no id at all: the answer does not
  say which, and one of them never costs the others.
- `more`: ids that did not fit, in the order asked. An answer has at most 50 wines and stops before 1 MB; the first wine
  always comes, whatever its size, so asking for `more` always gets further.

It reads as the signed-in person, in the active household, behind the same `x-cellr-person` and `x-cellr-household` checks
as every route. It never asks the AI and never writes: it is built without anything it could do that with
(`server/services.ts`). It has no hourly limit of its own; one answer costs about a dozen questions to the database, for one
wine as for fifty. A server from before it answers 404; one that does not say `householdId` is treated the same, and not
asked again in that start of the app.

## Changing something

While the phone has no connection, or a copy is shown:

- every button that writes is off and says "Needs a connection", bringing a Wijnkelder backup over included (choosing the
  file too: it is read by the server); reading one label is off too, while photos for a batch can still be taken: they
  wait on the phone ([KEPT-BATCH.md](KEPT-BATCH.md)) until the person has them read;
- the one API client refuses to send anything but a read, so nothing leaves by a door that was missed;
- nothing is queued. Signing out always works.

It ends when `GET /me` has answered **and everything on screen that came from the copy has been fetched again**. On a weak
signal the small answer gets through and the large one does not: then the line stays, the buttons stay off, and nothing can
be written over newer data of someone else. What is in the copy and on no screen leaves the memory at that moment, and is
fetched when it is opened.

The app asks when the phone says it is connected again, when it comes to the front, every half minute while it is open,
and as soon as a page pulled down is answered. It also asks once, at once, when the copy comes on screen because one page
could not be loaded. When only that page fails, the rest of the app can be changed again as soon as that page is closed.
