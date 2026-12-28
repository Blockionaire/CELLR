# A Bulk Scan batch that outlives the app

Photographing a cellar takes a while, and iOS may close an app at any moment. A batch scan is therefore to be kept on the
iPhone until it is added, ended or too old.

**Not used yet.** This describes the store: its format, its encryption and when it goes. Nothing writes to it until the
scanner does (V1-GAPS point 17). Until then a batch still lives in memory only, and the batch screen says so. Only the
wipe is wired up already.

## What is stored

| File          | What                                                                                                                                                                                                                                                                            |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `batch`       | When it was started and last written, the server's scan session, the last photo number, why it stopped, and how many photos and bottles are still to do                                                                                                                         |
| `<key>.photo` | One photo's record: its key (also the key its bottles are added with), the session it was sent in, what the server read, the wine, year, number, price, date and place chosen, whether it was confirmed or counted with another, what was sent to add it, and what came of that |
| `<key>.full`  | The label photo (1600 px), until it cannot be read again                                                                                                                                                                                                                        |
| `<key>.small` | The small copy (480 px), for the list                                                                                                                                                                                                                                           |

One batch at a time, of one person in one household. A change writes one small file, next to the old one and then moved
over it: a kill halfway leaves the old one whole. A photo's record is written after its pictures and deleted before
them. What a kill leaves without a record goes when the batch is opened. A damaged record costs that one photo.

## Where, and how it is protected

In the app's own Documents, folder `BulkScan`. Not in `Library/Caches`, where the saved copy of the cellar lies: iOS
empties that when the phone is full, and a photo that was not read yet is nowhere else.

Every file is encrypted (AES-256-GCM, by iOS's own CryptoKit through `expo-crypto`). The key is in the iPhone's Keychain,
readable only while the phone is unlocked and never carried to another phone. Every batch gets a new key. While a batch is
open its key is also in the app's memory, so that it can be written when the phone is locked.

**Documents goes into iCloud and computer back-ups**, and `expo-file-system` cannot leave a file out of them. So a back-up
can hold these files, also for a while after the batch was deleted from the phone. They cannot be read there, nor on a
phone the back-up is put on: the key is not in it. Such files without their key are deleted when they are found.

## When it goes

| When                                                                  | How                                                                                                           |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Sign-out, a deleted account, the session is over, a fresh install     | On the one list of what a wipe clears (`wipe.ts`): the key first, then the files, also at a start with nobody |
| Another person, another household, or none any more                   | Deleted when it is looked for; they are told nothing of it                                                    |
| Not touched for 7 days, or started 14 days ago                        | Deleted when it is looked for, and said                                                                       |
| The phone's clock is more than a day before the last write (put back) | The same: its age cannot be known any more                                                                    |
| The batch's own file is damaged                                       | The same                                                                                                      |

The 7 and 14 days are the web's. They are there because the server knows the key of an add for 30 days: an add that is sent
again later than that would add its bottles twice.

When the Keychain or the disk does not answer, nothing is known, and nothing is deleted.

## Versions of the app

There is one version number, in the Keychain item and in every record.

- **A newer version's batch is neither opened, nor deleted, nor written over.** Only a wipe ends it, or another person or
  household: whose it is stays readable in every version.
- **What this version does not know is kept.** A name in a record that is not one of ours is written again as it was, also
  inside what the server read and the new wine's fields, and so is a picture of another side of the bottle. A later
  version can add to a photo that way without a new version number.
- The number goes up only for a change an older app would read wrongly. A newer app that opens an older batch then writes
  the number in the Keychain item first, and its records after that.
- A field added to a photo in the app (`scan/batch-item.ts`) does not compile until `scan/batch-format.ts` says how it is
  kept.

A value that cannot be right is replaced by the careful one: not chosen, not confirmed, perhaps added, perhaps read.
