# The cellar without internet

Many cellars have no signal. The iPhone app therefore keeps a copy of what it showed last, and shows that when CELLR
cannot be reached. **Looking only:** whatever changes something is off until there is a connection, and nothing is
kept to be sent later.

## What is stored

| What                                   | From                                                                                                         | Bound                                                      |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------- |
| Who and which household                | `GET /me`: the person's id, name and language; of the active household its id, name, currency, role and size | One person, one household                                  |
| The bottle list                        | `GET /cellar`                                                                                                | Whole                                                      |
| The places, and what sits in each spot | `GET /racks` (the list, the racks, the map and the 3D view)                                                  | Whole                                                      |
| The pages of wines that were opened    | `GET /cellar/:id`, and its stored profile and value, extras, sources and ratings                             | The 300 opened last, and only wines still in the list      |
| Label and bottle pictures already seen | The picture view's own disk cache, small sizes                                                               | 150 MB; iOS's picture cache drops one a week after it came |

Of a wine whose page was never opened, the page shows what the list and the places know: the wine, when to drink it, how
many there are and where they are.

**Never stored:** tokens, the e-mail address, the profile photo, the choices about the AI, Home, history, the
wishlist, ratings, the taste profile, Insights, and anything of friends or other households.

At most 8 MB; the pages opened longest ago go first. A copy older than 30 days is not shown and is thrown away.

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

Every page then says that it is a saved copy and from when.

## When it goes

| When                                                                      | How                                                                                                                                                                   |
| ------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sign-out, a deleted account, another person signs in, the session is over | It is on the one list of what a wipe clears (`wipe.ts`): the key first, then the file. A wipe that was cut off is finished at the next start, before anything is read |
| Another household becomes active, or the person was removed from this one | The first answer of `GET /me` that says so deletes it, pictures included                                                                                              |
| Older than 30 days, damaged, an older format, or not this person's        | Deleted when it is read, without a word                                                                                                                               |
| A page made from it crashes                                               | Deleted; "Try again" starts without it                                                                                                                                |

## Keeping it fresh

It is written from answers the app gets anyway, a few seconds after they change and when the app goes to the background.
On top of that the app asks for the list and the places once when they are older than a day, or older than the last change
made on this phone. That is at most a few small reads a day per phone.

A wine's page is held against the places when it is kept: a bottle that moved or left since is shown where it is now.

## Changing something

While the phone has no connection, or a copy is shown and the server has not answered yet:

- every button that writes is off and says "Needs a connection";
- the one API client refuses to send anything but a read, so nothing leaves by a door that was missed;
- nothing is queued. Signing out always works.
