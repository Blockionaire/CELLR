/**
 * The server and the shared checks speak English. The sentences a person can run into are listed here once, so a
 * screen (web or app) can show them in the person's language (`errors.known.*`). A sentence that is not listed is still
 * shown as the server wrote it; `apps/web/src/lib/known-messages.test.ts` keeps this list in step with the code.
 */
export const KNOWN_MESSAGES = {
  // Checks shared with the server (packages/domain).
  "Enter the whole code from your email.": "otpCode",
  "Enter 6 digits.": "sixDigits",
  "Choose a PIN that is harder to guess.": "weakPin",
  "Use a 2-letter country code.": "countryCode",
  "Who makes it?": "producer",
  "What is it called?": "wineName",
  "Give it a name.": "giveName",
  "Give yourself a name.": "displayName",
  "A place needs a shelf and a position.": "shelfAndPosition",
  "Nothing to update.": "nothingToUpdate",
  "No two dots in a row.": "doubleDot",
  "Choose a friend.": "chooseFriend",
  "Use a 3-letter currency code, like EUR.": "currency",
  "Give your household a name.": "householdName",
  "Invite codes have 12 letters and numbers.": "inviteCode",
  "Say what the occasion is.": "occasion",
  "Ask a question.": "askQuestion",
  "Say something about it: give it stars, a word or a note.": "tastingEmpty",
  "Links, web or e-mail addresses are not allowed. If you meant an abbreviation, put a space after the full stop.":
    "reviewNoLinks",
  "This kind of place has no temperature zones.": "placeNoZones",
  "This kind of place has fewer temperature zones.": "placeFewerZones",
  "The zones must cover every shelf once, from top to bottom.": "zonesCoverShelves",
  "That colour does not come in this material.": "colourNotInMaterial",
  "This kind of place does not come like that.": "lookNotOffered",
  "Change your choice about the AI on its own.": "aiConsentAlone",
  // Answers from the server.
  "These bottles were already added, and they are no longer in the cellar.": "addedAndGone",
  "This setting is not available yet.": "settingNotYet",
  "The text about the AI has changed. Read it again and choose.": "aiConsentChanged",
  "Your choice about the AI changed in the meantime. Look at it again and choose.":
    "aiConsentMoved",
  "Your choice about the AI can't be saved yet.": "aiConsentNotYet",
  "You are signed in as someone else now. Look at your choice about the AI again.":
    "aiConsentOtherPerson",
  "Ratings go in tenths of a star.": "ratingTenths",
  "Links, web or e-mail addresses are not allowed, and a review is at most 1500 characters. If you meant an abbreviation, put a space after the full stop.":
    "reviewInvalid",
  "Give it stars first, then share it.": "reviewNoScore",
  "This wine can't be reviewed publicly yet: CELLR doesn't know it as a catalogue wine.":
    "reviewNoIdentity",
  "A moderator has looked at your review of this wine, so it can't be changed.": "reviewModerated",
  "New accounts can share and report reviews after a day, once their e-mail address is confirmed.":
    "reviewTooNew",
  "Choose one of your friends.": "chooseOneFriend",
  "Some of these words can offend people. Choose others.": "offensiveWords",
  "Create or join a household first.": "householdFirst",
  "Only the household's owner can delete a place.": "ownerDeletePlace",
  "Only the household's owner can do that.": "ownerOnly",
  "Open the bottle first, then tell us how it was.": "openFirst",
  "Pick a different wine to merge with.": "mergeSame",
  "This file was brought over into this cellar before. Look at that first, then choose.":
    "importedBefore",
  "This import was started for another file. Choose your file again.": "importOtherFile",
  "That already exists.": "exists",
  "You already sent photos of this wine. Thank you!": "alreadyContributed",
  "That bottle can't be put back.": "cantPutBack",
  "That bottle has already been opened.": "alreadyOpened",
  "That bottle is no longer in the cellar.": "notInCellar",
  "That is still in use, so it can't be removed yet.": "inUse",
  "That name is taken. Try another one.": "nameTaken",
  "That photo is too large. Try a smaller one.": "photoTooLarge",
  "That recommendation is no longer there.": "recommendationGone",
  "That request is no longer there.": "requestGone",
  "That request is too large.": "tooLarge",
  "That spot doesn't exist in this place.": "spotMissing",
  "That spot doesn't exist in this rack.": "spotMissing",
  "That spot was just taken. Pick another.": "spotTaken",
  "A bottle can't trade places with itself.": "swapSelf",
  "One of these bottles is no longer in the cellar or has no place. Nothing was changed.":
    "swapGone",
  "One of these bottles was just moved by someone else. Nothing was changed.": "swapStale",
  "That wine comes from the shared catalogue, so it can't be edited.": "catalogueWine",
  "One of those grapes is not known here yet, so nothing was changed.": "grapeUnknown",
  "A wine keeps at most 20 grapes. Take one out first.": "tooManyGrapes",
  "That vintage is still to come. Check the year.": "vintageToCome",
  "That wine is already on your wishlist.": "onWishlist",
  "There are still bottles in it. Move them out first.": "stillBottles",
  "There are still bottles in the part you're removing. Move them first.": "stillBottlesPart",
  "Type your email address exactly to confirm.": "confirmEmail",
  "We couldn't find that bottle.": "bottleMissing",
  "We couldn't find that photo.": "photoMissing",
  "We couldn't find that place.": "placeMissing",
  "We couldn't find that wine.": "wineMissing",
  "We couldn't finish deleting your account. Try again.": "deleteAccountFailed",
  "Deleting your account isn't finished yet: part of it is done. Try again to finish it.":
    "deleteAccountUnfinished",
  "Your account is being deleted, so nothing can be added to it right now. Finish deleting it, or try again in 15 minutes.":
    "accountDeleting",
  "That household is being deleted, so it can't be joined.": "householdClosing",
  "Both wines are on your wishlist for the same year, and their notes are not the same. Give both wishes the same note, or clear the note on this wine's wish, then merge again.":
    "wishNotesDiffer",
  "Someone changed the wishlist at the same moment, so nothing was merged. Try again.":
    "mergeRaced",
  "The members of this household changed at the same moment, so nothing was merged. Try again.":
    "mergeMembersChanged",
  "Someone else was changing this wine at the same moment, so nothing was merged. Try again.":
    "mergeWineChanged",
  "One person sent bottle photos twice for what would be one wine, and only one set can stay. Withdraw one on the CELLR website (or ask the sender), then merge again. If both were already used, keep both wines.":
    "mergePhotosTwice",
  "CELLR reviewed bottle photos of this wine as another wine. Merge it with that wine, or keep both. If they were rejected, only CELLR can change this.":
    "mergePhotoOtherWine",
  "Someone else published a review of this wine, and merging would delete it. Ask them to delete it first. Until then both wines stay, even if they left your household.":
    "mergeReviewOfOther",
  "A price or profile of this wine is being looked up. Try merging again in a few minutes.":
    "mergeLookupRunning",
  "The household changed.": "householdChanged",
  "We couldn't save that.": "saveFailed",
  "You already have a place with that name.": "placeExists",
  "You already have a wine with that name from this producer.": "wineExists",
  "You already have this wine under that producer. Move the bottles there instead.": "makerWine",
  "The name and the producer can't be changed together. Save the new name first, then change the producer.":
    "makerNameFirst",
  "The new producer was saved, but not all of the other changes. Save again to finish.":
    "makerSaved",
  "Someone else changed the producer in the meantime. Open the wine again to see it.":
    "makerChanged",
  "This wine's profile or price is being looked up right now, so the producer was not changed. Try again in a few minutes.":
    "makerBusy",
  "There is a published review of this wine, so its producer can't be changed. The review has to be taken back first.":
    "makerReviewed",
  "That is the same producer, spelled another way. Only another producer can be filled in here.":
    "makerSpelling",
  "The producer can't be corrected here yet.": "makerNotYet",
  "This wine was changed at the same moment, so nothing was done. Try again.": "wineChanged",
  "You are not friends (any more).": "notFriends",
  "You have already rated this bottle.": "alreadyRated",
  "You're the last owner. Delete the household instead, or hand it over first.": "lastOwner",
  "No price with a trustworthy source was found.": "noPrice",
  "This is already being looked up. Look again in a minute.": "beingAsked",
  "You've reached today's AI limit for this. It works again tomorrow morning.": "aiShareDay",
  "You've reached this month's AI limit for this. It works again on the 1st of next month.":
    "aiShareMonth",
  "This month's price look-ups are used up. There are new ones next month.": "pricesMonthDone",
  "The AI has no room left for now. Try again tomorrow.": "aiNoRoom",
  "The import came out uneven, so it was taken back.": "importUneven",
  "A lot has been brought into this cellar today. You can bring over more tomorrow.":
    "importsToday",
  "Not allowed.": "notAllowed",
  "Tick the box to let CELLR use your photo.": "consentRequired",
  "Sending photos isn't available right now.": "photosUnavailable",
  "Bottle photos need one front photo, and at most one back and one extra view.":
    "bottlePhotoRoles",
  "That photo is too small to work from. Try a sharper one of the whole bottle.":
    "bottlePhotoSmall",
  // Smart Cellar, sprint 1C: a place with a template, the layout API and export version 2
  "This place was set up in a newer version of CELLR. Update the app to change its size or kind.":
    "placeNewerVersion",
  "This place is set up as a particular kind of storage, and its kind comes with that.":
    "placeKindFixed",
  "That size doesn't fit how this place is set up.": "placeSizeNotTemplate",
  "This place was just changed by someone else. Try again.": "placeChangedMeanwhile",
  "Someone else was changing this place. Try again.": "placeBusy",
  "More than one bottle per position isn't switched on yet.": "depthOff",
  "Changing a layout isn't switched on here yet.": "layoutWritesOff",
  "This place was changed since you opened it. Reload it to see the latest version.": "layoutStale",
  "Only a new name can be saved against a version of a place.": "renameOnly",
  "That bottle was moved by someone else. Nothing was changed.": "placementStale",
  "CELLR doesn't know how that place is arranged, so it can't put a bottle there.":
    "placementUnknown",
  "Another bottle is in front of that spot.": "placementBehind",
  "That compartment is full.": "compartmentFull",
  "This bottle lies behind another one. It can be moved once moving at depth is switched on.":
    "placementAmbiguous",
  "Moving bottles here isn't switched on yet.": "placementClosed",
  "Two bottles in one compartment can't trade places: a compartment has no order.":
    "sameCompartment",
  "That export version isn't available.": "exportVersionUnavailable",
  "Notifications are already on for ten devices. Turn them off on one of them first.":
    "pushDeviceLimit",
} as const;

/** Sentences with a part that changes, or a family of sentences that all mean the same to the person. */
const KNOWN_PATTERNS = [
  // Setup steps the owner of the app still has to take; the person can only wait.
  [/one more database step/, "notReady"],
  [/(isn't|aren't|is not|are not) (switched on|configured|set up)/, "notSwitchedOn"],
  [/^You are the only owner of .+, which still has other people in it/, "onlyOwnerOf"],
  [/^That is more than we can bring in at once/, "importTooBig"],
  // What a kind of place supports (packages/domain, storage-config): the numbers differ per template.
  [/^This kind of place takes \d+ to \d+ here\.$/, "placeSizeLimit"],
  [/^This kind of place holds at most \d+ bottles\.$/, "placeTooManyBottles"],
] as const;

export type KnownKey =
  (typeof KNOWN_MESSAGES)[keyof typeof KNOWN_MESSAGES] | (typeof KNOWN_PATTERNS)[number][1];

/** The `errors.known.*` key for an English sentence, or null when it isn't one we know. */
export function knownMessage(text: string | null | undefined): KnownKey | null {
  if (!text) return null;
  const exact = (KNOWN_MESSAGES as Record<string, KnownKey>)[text];
  if (exact) return exact;
  for (const [pattern, key] of KNOWN_PATTERNS) if (pattern.test(text)) return key;
  return null;
}

/** All keys, for the test that checks every one has a translation. */
export const KNOWN_KEYS: KnownKey[] = [
  ...new Set([...Object.values(KNOWN_MESSAGES), ...KNOWN_PATTERNS.map(([, key]) => key)]),
];
