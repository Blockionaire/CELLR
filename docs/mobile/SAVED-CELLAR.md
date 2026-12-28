# The cellar without internet

Many cellars have no signal. The iPhone app therefore keeps a copy of what it showed last, and shows that when CELLR
cannot be reached. **Looking only:** whatever changes something is off until there is a connection, and nothing is
kept to be sent later.

## What is stored

| What                                   | From                                                                                                         | Bound                                                                                |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------ |
| Who and which household                | `GET /me`: the person's id, name and language; of the active household its id, name, currency, role and size | One person, one household                                                            |
| The bottle list                        | `GET /cellar`                                                                                                | Whole                                                                                |
| The places, and what sits in each spot | `GET /racks` (the list, the racks, the map and the 3D view)                                                  | Whole                                                                                |
| The pages of wines that were opened    | `GET /cellar/:id`, and its stored profile and value, and extras (purchase, occasion, who gave a bottle)      | The 300 opened last, only wines still in the list, and see "What someone takes back" |
| Label and bottle pictures already seen | The picture view's own disk cache, small sizes                                                               | 150 MB; iOS's picture cache drops one a week after it came                           |

Of a wine whose page was never opened, the page shows what the list and the places know: the wine, when to drink it, how
many there are and where they are.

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
tax) and from how many different sites it is, as a number: without those an unsure price would look sure.

### What someone takes back

A note or a tasting that was changed or deleted must not live on in a copy. When the app has a connection:

- as soon as the household says something else about a wine in a newer list than in the one before, the saved page of that
  wine goes: its notes, score, photo, occasion, name or own drinking window. It is kept again when it is opened again. After
  a change made on this phone, a page read after that change stays. What changes by itself does not count, or a new month
  would empty the copy: an estimated window's phase, a worked-out value, where the bottles are;
- as soon as CELLR says that a wine is gone or not theirs, its saved page goes, and it is not shown from the copy again when
  the next answer fails;
- a page, profile or purchase that was not fetched again for 7 days goes. That covers what the list does not show. One of
  those is a value the household gave a wine itself. The list says since register 1.73.0 whether a worth is their own value
  (`worth.own`), but the app does not compare that yet.

The list that is saved has always been compared first, also when it came in while the copy was being made.

A phone that never gets a connection cannot know: there the 30 days are the limit.

### Bounds

At most 8 MB; the pages opened longest ago go first. When the list and the places alone are more than that, there is no
copy, and the screen says so when CELLR cannot be reached: "Your cellar is too large for a saved copy on this iPhone, so
it can only be seen with a connection." It is tried again when the cellar holds more or less (wines, bottles, notes), and
once after every start of the app; not at every answer.

A copy older than 30 days is not shown and is thrown away. **That age rests on the phone's own clock.** A clock put back to
more than a day before the copy was made is noticed, and the copy is thrown away; one put back by less, or put back
while the copy is young, lets it live that much longer. There is no other clock without a connection.

## Where, and how it is protected

One file in the app's own `Library/Caches`, which iOS leaves out of iCloud and computer back-ups. iOS may also clear that
folder when the phone is full; the copy is then gone until the next time the app has a connection.

The file is encrypted (AES-256-GCM, by iOS's own CryptoKit through `expo-crypto`, which the app already has). Its key is
in the iPhone's Keychain, readable only while the phone is unlocked and never carried to another phone. So the copy can
be read only on this phone, by this app, unlocked. The pictures lie in iOS's own protected storage, as they did before.

## When it is shown

The server is asked first, always. The copy is opened only for the person whose session is on this phone, when:

- `GET /me` cannot be reached, or has not answered after four seconds; or
- the app is open already, and a page that is in the copy cannot be loaded.

That needs no valid access token: an expired one can only be renewed with a connection, and until Supabase answers
nobody knows more than that this phone is still signed in. Nobody signed in, no copy: the PIN and the e-mail code are both
checked by the server, and signing out has deleted the copy.

iOS is sometimes wrong when it says there is no connection. An answer in CELLR's own words proves that there is one: it
overrules iOS until iOS says something new.

A line over the tab bar (and on the pages over it) then says that it is a saved copy and from when; a wine's page says when
that page was fetched.

The app has no lock of its own when it opens: the PIN is a way to sign in, checked by the server. So the copy is never
shown before a sign-in, but whoever holds the unlocked phone of someone who is signed in sees it, as they see the app
with a connection.

## When it goes

| When                                                                      | How                                                                                                                                                                   |
| ------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sign-out, a deleted account, another person signs in, the session is over | It is on the one list of what a wipe clears (`wipe.ts`): the key first, then the file. A wipe that was cut off is finished at the next start, before anything is read |
| Another household becomes active, or the person was removed from this one | The first answer of `GET /me` that says so deletes it, pictures included. A phone that never gets a connection cannot know: there the 30 days are the limit           |
| CELLR names a household and the phone has no record of whose copy it had  | The pictures go too: nobody knows whose they are. "Not answered yet" is never taken for "no household"                                                                |
| CELLR says that a wine on screen is gone or not theirs                    | What the copy had of it leaves the screen at once                                                                                                                     |
| Older than 30 days, damaged, an older format, or not this person's        | Deleted when it is read, without a word                                                                                                                               |
| A page made from it crashes                                               | Deleted; "Try again" starts without it                                                                                                                                |

## Keeping it fresh

It is written from answers the app gets anyway, ten seconds after they change and when the app goes to the background.
On top of that the app asks for the list and the places once when they are older than a day, or older than the last change
made on this phone. That is at most a few small reads a day per phone.

A wine's page is held against the places when it is kept: a bottle that moved or left since is shown where it is now.

Comparing two lists and writing the copy are done in stretches of about 8 ms with a pause in between, so that a tap is
not held up. A test does it for 2,000 bottles (2 MB) and fails above 50 ms without a pause. That is measured on a
computer. On an iPhone neither this nor reading a large copy at a cold start, which is one piece behind the launch
picture, has been measured.

## Many pages in one answer (the server's side)

`GET /api/v1/cellar/pages?ids=a,b,c` answers the pages of up to 50 wines at once. **The app does not use it yet**: it is
there so that the app can keep every wine's page, also of wines that were never opened, without asking three questions
per wine. The types are in `packages/domain/src/cellar-pages.ts`.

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
wine as for fifty. A server from before it answers 404.

## Changing something

While the phone has no connection, or a copy is shown:

- every button that writes is off and says "Needs a connection"; reading one label is off too, while photos for a batch can
  still be taken: they wait in the app's memory, as always, until the person has them read;
- the one API client refuses to send anything but a read, so nothing leaves by a door that was missed;
- nothing is queued. Signing out always works.

It ends when `GET /me` has answered **and everything on screen that came from the copy has been fetched again**. On a weak
signal the small answer gets through and the large one does not: then the line stays, the buttons stay off, and nothing can
be written over newer data of someone else. What is in the copy and on no screen leaves the memory at that moment, and is
fetched when it is opened.

The app asks when the phone says it is connected again, when it comes to the front, every half minute while it is open,
and as soon as a page pulled down is answered. It also asks once, at once, when the copy comes on screen because one page
could not be loaded. When only that page fails, the rest of the app can be changed again as soon as that page is closed.
