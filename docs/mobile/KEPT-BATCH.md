# A Bulk Scan batch that outlives the app

Photographing a cellar takes a while, and iOS may close an app at any moment. A batch scan is therefore kept on the iPhone
until it is added, ended or too old.

## How it goes on

The batch on screen lives in memory, and every change of it is written to the phone: a new photo at once, anything else
within half a second, and all of it when the app leaves the foreground (`scan/batch-kept.ts`).

**At the next start the app asks**, in a sheet over the tabs: "Continue your batch of 87 bottles?", with continue, delete,
or not now (`features/add/kept-question.tsx`). Once per start for each person, also when another household becomes active
meanwhile, and not over another sheet or the keyboard. It asks again when the batch that was open turns out to be of another
household now. "Continue" lets the scanner open that one batch once, within a minute (`scan/batch-start.ts`, in memory
only); a link to the scanner opens nothing by itself, and is asked there. Bulk Scan asks the same before a new batch is begun; whoever opened the scanner first is asked only there. It
also works without a connection, when the saved copy names the same household. Opening the batch sends nothing by itself:

- **No photo is read twice.** Right before a photo is sent, its record says so. When that cannot be written (the phone is
  full), the photo is first taken off the phone; when that fails too, or the phone holds its only copy, it is not sent and
  the batch says why. So a photo that waits was never sent, and waits for a tap. One that was being read is a lost answer:
  the server is asked for it, for free.
- **No bottle is added twice.** Every photo has its key from the start, and the server adds once for a key. After opening,
  the server is asked which keys have their bottles in (`POST /bottles/lookup`), and those photos show as added. What an add
  sends is written before it goes, so that a try whose answer was lost goes out again as it was.
- **The photos still waiting are asked about too, and none is read before the answer is there.** A phone put back from its
  own older back-up has the batch as it was that day, and may have finished it since. When the server refuses to say (a
  limit, for one), the screen says that it could not be checked, and not that CELLR was unreachable.
- **When the phone cannot keep it**, the batch goes on in memory, and a line of its own says that closing the app would
  lose it. A photo there was no room for is tried again with the next new photo or after half a minute.

The full photos stay sealed: one is decrypted in memory when it is sent. **A photo that waits lies on the phone once**: its
working file goes as soon as it is sealed. So on a phone that became full, a photo that waits is not sent until there is
room for its note, as the sealed one is the only copy. The small copies are put in the app's temporary folder for the list,
which every wipe and every start empties.

## 150 photos

A batch holds 150 photos (`BATCH_LIMIT`, `scan/batch-item.ts`); a batch of the server's holds 20. The app fills one after
another: the photo after the twentieth starts the next. Nothing on the server changed for this.

- **An answer that was lost is asked from the batch its photo was sent in.** Starting a batch ends the one before it, and
  the server does not keep an answer that comes in after that. So the next one is not started while the answer to a photo of
  this one may still come: at most a minute and a half, counted from when it was lost on a clock that changing the phone's
  own does not touch. The answers of a batch that is over go with the server's daily
  clean-up. A photo whose answer was lost then stays lost: it is not read again, and its bottle is added by hand.
- **A batch that is full by the server's own count** (photos left out before the app was closed count there too) is
  answered before anything is read, and is replaced once for that photo, after the same wait.
- **The counts at the end** (`complete`) are those of the whole batch. They are said once, to the last of the server's
  batches: the ones before it are over by then.
- **The list compares a new wine with the household's wines once**, and with each wine the batch makes once, not again at
  every change (`nearOf`, measured in `scan/batch-near.test.ts`).
- **Memory and pictures.** Up to 30 photos the list is in one piece. A longer one is in parts of twenty, one open and the
  others a line each that says what is in it (`features/add/batch-parts.ts`). The tray over the camera shows the last 30.
  One full photo at a time is in memory.

### When the phone locks

While photos are read or bottles added the screen stays on (`scan/batch-awake.ts`, `expo-keep-awake`), and no longer than that. When the
person locks the phone or leaves the app, iOS may cut off the photo on its way, and reading stops. Back in the app it
goes on by itself (`away` and `back` in `scan/batch.ts`): the server is first asked for the answer that was cut off, for
free, and only when it answers are the others read. A photo that never arrived waits for a tap. Without a connection, or
when it stopped for another reason (a limit, consent), nothing goes on by itself.

### Without a connection

A cellar often has no signal. Photos can be taken as always; none is sent, and all of them wait (`stop` "unreached"). Once
the iPhone says that there is a connection again, reading goes on by itself, while the app is
open and after any bottles being added. When CELLR could not be reached though the iPhone never said that there was no connection (the server is
down), it goes on with one tap.

### When the server refuses the next of its batches

The app then says that no more photos of this batch can be read now. What was read can be checked and added, the others
stay, and "Go on" tries again.

**`CELLR_BULK_SCAN=premium` may not be switched on before one batch of the app counts once.** Under that policy every
start by a household without Premium takes one of its few free batches (`CELLR_BULK_SCAN_INTRO_BATCHES`, migration 0060),
and a batch of 150 photos starts up to eight. Such a household would run out halfway through its first batch. The policy is
`open` now, and nothing is counted. What the server needs first, in words: a start that says it goes on with a batch the
household already began, which is checked (the same person and household, begun not long ago, no more than eight in all)
and not counted again. An app that does not say it is counted as today. This is register risk `R-SCN-2`.

### When a limit stops it

| What stops it                     | What the person reads                                         | When it can go on                  |
| --------------------------------- | ------------------------------------------------------------- | ---------------------------------- |
| The household's readings per hour | The limit, and the time                                       | At that time                       |
| This person's AI for the day      | That it is used up for today, and works again tomorrow        | The next UTC day                   |
| This person's AI for the month    | That it is used up for this month, and works again on the 1st | The next UTC month                 |
| Everybody's AI                    | That it is paused, and to try later                           | Unknown: said as over the next day |

A reading that a limit refused costs nothing. What was read can be checked and added at once, and the screen says so, with
how long the others wait on the phone. Once the time has passed (`stopOver`) the screen says that it works again, and the
button names how many photos it reads. When the app was closed meanwhile, it asks at the start, as always. Nothing goes on
by itself, nothing is read twice, and what was added stays added.

The batch goes 7 days after it was last used and 14 after it began. A month's limit can last longer than that; the screen
says so, and to add those bottles by hand if it does.

`scan/batch-continues.test.ts` closes the app at every single step of a batch, and again at every step of going on.

## What is stored

| File          | What                                                                                                                                                                                                                                                                            |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `batch`       | When it was started and last written, the server's scan session, the last photo number, why it stopped, and how many photos and bottles are still to do                                                                                                                         |
| `<key>.photo` | One photo's record: its key (also the key its bottles are added with), the session it was sent in, what the server read, the wine, year, number, price, date and place chosen, whether it was confirmed or counted with another, what was sent to add it, and what came of that |
| `<key>.full`  | The label photo (1600 px), until it cannot be read again                                                                                                                                                                                                                        |
| `<key>.small` | The small copy (480 px), for the list                                                                                                                                                                                                                                           |

One batch at a time, of one person in one household. A change writes one small file. A photo's record is written after its
pictures and deleted before them. What a kill leaves without a record goes when the batch is opened. A damaged record
costs that one photo. A batch file that is damaged or gone is made again from the photos' records.

**A kill never costs a file** (`scan/batch-disk.ts`). iOS, through `expo-file-system`, moves a file over another by
deleting that one first. So a new one is written as `<name>.half`, called `<name>.next` once it is whole, and only then is
the old one deleted and the new one given its name. A `.next` without its old one is put in place when it is found; a
`.half` is deleted unread. The saved copy of the cellar does not do this: there a kill at that moment costs one file, which
is fetched again.

In the Keychain, per environment: the key, whose batch it is (person and household) and when it began. That is written
once, and says the same in every version of the app.

**The note.** When a batch of this person had to go (too old, the clock, damaged, no key), a note takes the place of that
Keychain item: their id and the reason, nothing of the batch. It is one step, so a kill never deletes a batch without its
reason. The app says it at the start and in the scanner, and the note goes when the person taps OK: not before, so an app
closed in between says it again. A new batch does not take the note's place: begun before that tap, it is not kept, and
says so. In the app's screens that cannot happen, as the note stands where the viewfinder would. It is never said to anyone
else, and a wipe takes it as well.

## Where, and how it is protected

In the app's own Documents, folder `BulkScan`. Not in `Library/Caches`, where the saved copy of the cellar lies: iOS
empties that when the phone is full, and a photo that was not read yet is nowhere else.

Every file is encrypted (AES-256-GCM, by iOS's own CryptoKit through `expo-crypto`). The key is in the iPhone's Keychain,
readable only while the phone is unlocked and never carried to another phone. Every batch gets a new key. While a batch is
open its key is also in the app's memory, so that it can be written when the phone is locked.

**Documents goes into iCloud and computer back-ups**, and `expo-file-system` cannot leave a file out of them. So a back-up
can hold these files, also for a while after the batch was deleted from the phone. They cannot be read there, nor on a
phone the back-up is put on: the key is not in it. **So a batch does not move to a new phone with a back-up: it is gone
there.** Such files are deleted when they are found, and Bulk Scan says so, in words that are true for whoever uses that
phone.

## When it goes

| When                                                                  | How                                                                                                           |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Sign-out, a deleted account, the session is over, a fresh install     | On the one list of what a wipe clears (`wipe.ts`): the key first, then the files, also at a start with nobody |
| Another person                                                        | Deleted when it is looked for; they are told nothing of it                                                    |
| Another household of theirs, or none any more                         | See below                                                                                                     |
| Not touched for 7 days, or started 14 days ago                        | Deleted when it is looked for, and said; not while it is open (below)                                         |
| The phone's clock is more than a day before the last write (put back) | The same: its age cannot be known any more                                                                    |
| Nothing of it can be read any more                                    | The same                                                                                                      |
| Its files are there without their key: a back-up put on another phone | The same. Whose it was cannot be told, so nor is that said                                                    |

The 7 and 14 days are the web's. They are there because the server knows the key of an add for 30 days: an add that is sent
again later than that would add its bottles twice.

It is looked for at every start of the app, so that it goes in time.

**A batch that is open never goes by its age or the clock**: the sealed photos that wait are the only copies there are. Past
its 14 days, or with the clock put back, it stays on the phone and can be finished, and the screen says that closing the
app would lose it. The next start then deletes it, and says so.

**A household is left in this app**: another one is made active, started or joined, or the batch's own is left or deleted.
The app warns first, with how many bottles are still to be added (`features/account/leaving-batch.ts`); before a household is
deleted it also says that the bottles already added go with it. When the person goes on and the server has done it, exactly
the batch they were told of is deleted: not one begun in that household since. When it failed, when they cancel, or when the
same household turns out to be active (an invite code of one's own), the batch is still there. Closed in the
moment between, it is a batch of another household, as below.

**Another household became active elsewhere** (on the web, or removed from it by someone else). The batch is never opened or
shown there. The app says at the start and in Bulk Scan that there is one, with how many
photos and bottles are left in it, and deletes it when the person says so; back in its own household it goes on. The
person can also start a new batch past it: until the other one is gone, the new one is not kept, and the screen says that.
With nothing left to do in it, it goes without a word. While it is not known which household is active, nothing is said of
it and nothing is done to it: "not known yet" and "none" are different answers in the code.

When the Keychain or the disk does not answer, nothing is known, and nothing is deleted.

## One scan

A single scan that is not saved yet is kept the same way, by the same code: to the store it is a batch of one photo
(`scan/kept-scan.ts`), in a folder of its own (`SingleScan`) and with a Keychain item of its own. So it can be there beside
a batch. What is stored, how it is protected, the 7 and 14 days, the note, a newer version's and every wipe are as above.
The differences:

- **At the next start** the app asks "You were adding a bottle", after the question about a batch, if there is one: one
  question at a time. The single scanner asks it too, where the viewfinder would be. Going on puts the photo, the reading,
  the corrections, the number, price, date and place, and the key back on the review.
- **No second reading by itself.** A photo that was not sent yet waits for a tap. One that was being read is a lost answer,
  and here the server cannot be asked for it: a single scan is in none of its batches (register risk `R-NAT-6`). So the app
  says that it was closed before the label was read, and reads again only after the person confirmed that it can count twice.
  **Fill in the wine myself** costs nothing.
- **No second bottle.** A save that was tried is asked about by its key (`POST /bottles/lookup`) as soon as the scan is
  opened. Went it through, the screen says that it was added. Is there no answer, it is asked again before the next try sends
  anything; and that try has the same key. Were the bottles removed since, that is said, and nothing is added.
- **It goes** when it is saved, put on the wishlist, or thrown away; closing the scanner throws it away as it always did,
  unless a save may have gone through or the wine was filled in by hand.
- **Another household is active:** nothing is said of it there. It waits, and is offered again in its own household. A new
  scan in the other one takes its place. When a save of it had been tried, so that its bottle may be in the cellar, that is
  noted first (a Keychain item of its own: the person's id and the household's) and said once, back in its own household.
  When the note cannot be written, the scan stays and the new one is not kept yet. Leaving or deleting its household in the app deletes it, without a warning of its
  own: it is one bottle that was not in the cellar.
- **What the review checks is asked again.** That a label or a vintage that was hard to read was looked at is not kept: the
  check list is worked out from the reading and the form, so after a restart those lines ask again. A producer that was left
  empty, because what was read is a grape, is still empty, and the wine cannot be saved without one.
- **It is never in the way.** Without room on the phone, or with a newer version's scan there, the new scan works and is
  only not kept; no line says so.
- Its working files stay in the temporary folder while it is open, as the photo is on the screen.

`scan/kept-scan.test.ts` closes the app at every single change on the phone.

## Versions of the app

There is one version number, in the Keychain item and in every record.

- **A newer version's batch is neither opened, nor deleted, nor written over.** Only a wipe, another person, or 14 days
  since it began ends it, or its person once they were told that it is of another household: whose it is and when it began
  stay readable in every version.
- **What this version does not know is kept.** A name in a record that is not one of ours is written again as it was, also
  inside what the server read, the new wine's fields, the place, what was sent to add it, where its bottles went and why
  the batch stopped, and so is a picture of another side of the bottle. A later version can add to a photo that way without
  a new version number. This version keeps such names but does not use them: an add that is sent again holds only what this
  version knows, and its key keeps it from adding twice.
- **A new field in what the server answers** (`ScanResult`, `WineSummary`, `AddBottlesResult` in `packages/domain`) is
  optional, or the version number goes up. One that is not optional does not compile until `scan/batch-format.ts` checks it.
  A kept reading without it then counts as a lost answer, which the server gives again for free; it is never read by the AI
  a second time.
- The number goes up only for a change an older app would read wrongly. A newer app that opens an older batch then writes
  the number in the Keychain item first, and its records after that.
- A field added to a photo in the app (`scan/batch-item.ts`) does not compile until `scan/batch-format.ts` says how it is
  kept.

A value that cannot be right is replaced by the careful one: not chosen, not confirmed, perhaps added, perhaps read.
