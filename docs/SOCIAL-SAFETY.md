# Safety between people: blocking, reporting, and a word filter

App Store guideline 1.2 asks four things of an app in which people see each other's content: a filter for objectionable
material, a way to report it with a timely response, a way to block a person, and published contact details. This page
says how CELLR does the first three and why; the contact details are on the support page. Friends stay switched off in
the iPhone app until its screens use this. Database: `20270105000086_social_safety.sql` (release: `MIGRATIONS.md` §2g).

## 1. Blocking

`GET` and `POST /api/v1/blocks`, `DELETE /api/v1/blocks/{userId}`. On the web and in the iPhone
app: on a friend's page, on a received request or recommendation, and a list of blocked people on the friends page. The
app also has it on a person found by search and under each note a friend shares.

While either of two people blocks the other, for both:

- searching by account name or friend code finds nobody, and a friend request gets the answer of an account that does
  not exist;
- no friendship and no recommendation can be written. Triggers on the two tables refuse it, whichever code tries;
- published reviews of the one are left out of the list the other reads. Counts and scores stay the same for everyone:
  they are numbers about the wine.

Blocking ends the friendship, an open request, the shared picks and the recommendations between the two, both ways, in
one transaction. No push notice follows, because a notice is only sent for a row that exists. A block and a request,
a recommendation or a choice of what to share at the same moment wait for one lock per pair, so none slips past the
other. A wine someone already saved from a
recommendation to their own wishlist stays: it is their list. Unblocking brings nothing back; a friendship starts with
a new request. Deleting an account deletes its blocks, in both directions.

**The blocked person is not told,** and the app gives no different answer anywhere that says so. What remains: they can
notice that a friend is gone from their list, as when the friend had just ended the friendship. Someone who tries to
take an account name they know can still see that it is taken (§4).

Someone who is already blocked cannot block back: the answer is that of an account that does not exist, and nothing is
stored. Only when the other's block is less than a minute old does the second one count too. The two crossed then, and
both blocks stand, so lifting one leaves the other. Members of one household can always block each other.

### People in one household

**A block does not touch a household.** Its members keep seeing the shared cellar, each other's names and what each of
them wrote there. A cellar is shared property: hiding bottles or notes from one member would make its stock and history
wrong for the other. Being in a household is a choice of its own, with its own way out: the owner can remove a member
and anyone can leave. Between two members a block does what it does between others: no friendship, no recommendations,
no published reviews. The block dialog says this.

An invite code is not checked against blocks: the owner decides whom to give it to.

## 2. Reporting

`POST /api/v1/reports` with `{ kind, id, reason, detail? }`. The reporter is always the session's person.

| Kind             | What `id` is                  | Who can report it                                                 |
| ---------------- | ----------------------------- | ----------------------------------------------------------------- |
| `person`         | the account                   | anyone but themselves                                             |
| `recommendation` | one received from a friend    | its recipient                                                     |
| `review`         | a published review            | anyone but its writer, while the community is open                |
| `note`           | a tasting with a written note | a friend it is shared with, or a member of the household it is in |

Reasons: offensive, harassment, impersonation, spam, other, with an optional text of at most 500 characters. A person
can report 20 times a day and has one open report about the same thing: a second one is answered as received and not
stored. A report about an account that does not exist is also answered as received and not stored, so that a report
cannot be used to find out whether an account still exists.

**What is kept** (`private.content_reports`): who reported, whose name or words it is about, the kind and id, the
reason and text, and a copy of what the reporter saw: the names, the text, and for a wine its name and year. Never a
photo, price or place. The copy is needed because the writer can change or delete the original.

A reported review also goes to the community's own queue (`/admin/reviews`), where three reports hide a review until a
moderator decides. That queue keeps **a second copy** of the report in `public.community_review_reports`: who reported,
the reason and the first 300 characters of their text. The older `POST /api/v1/reviews/{id}/report` keeps working and feeds that queue only.

### Handling

`/admin/reports`, next to Feedback: new reports first, the longest waiting on top, with how many different people
reported the same person. An admin marks a report handled, with a note, or reopens it. Only the server can read or
change reports, and only for a verified admin.

What an admin can do about it:

- a published review: hide or remove it on `/admin/reviews`;
- a person: ban or delete the account in the Supabase dashboard. There is no button for it in the admin area.

**Nobody is alerted about a new report.** While friends or the community are open, someone must look at the page every
day; Apple expects action within 24 hours.

### Retention (proposal: for the owner to confirm)

**Six months after a report was handled, and never longer than twelve months after it was made.** Six months is long
enough to recognise someone who does it again and to answer a complaint about a decision, and no longer. Twelve
months is a safety net for a report nobody handled. The daily job `content-reports-purge` deletes them from
`private.content_reports`, provided it is scheduled: where pg_cron is missing or refuses, migration 0086 only warns,
and nothing is deleted.

**These periods do not cover the second copy of a reported review** (above). No job clears the community's own queue:
a row there stays, also after a moderator decided, until the review or the reporter's account is deleted. While the
community is closed no review can be reported, so no such copy is made. Once it opens, these periods, which the privacy
page promises too, would no longer hold for every report. §4 says what must change before that.

- The reporter deletes their account: the report stays, without their id. It still has to be judged.
- The reported person deletes their account: the report and the copy are deleted. There is nobody left to act on.

Backups keep deleted rows for as long as a backup is kept (`BACKUP-RECOVERY.md`). Restoring one can bring back a block
that was lifted, or lose one made since.

### Adding a kind: household content

The iPhone app reports a household member's written tasting here, as `note`. A label photo, and a tasting with stars or
words only, have no kind yet: the app sends those through the feedback route, with the reason and the ids. The website's
Report on a wine's page sends every tasting and label photo of another member that way, with the ids only.

**Those reports are feedback, not reports,** also in how long they stay, and the privacy page says so: they are on
`/admin/feedback`, the periods above do not hold for them, and they go when the account of the person who sent them is
deleted, or within about a day after the account of the person they are about is deleted (migration 0088), whichever comes
first.

- **The whole row goes, not only the reported person's id.** The photo or tasting it is about is deleted with the
  account, so there is nothing left to judge. The reporter's own words are about this person and can name them, which no
  database can tell. And the reports queue does the same. The price: what those words say about a third person goes too.
- **Which rows:** only the exact form the apps write (`private.feedback_report_author`): the category, the place
  `report: photo` or `report: tasting`, and the fixed first lines with the kind, the item's id and `author: <id>`. An id
  in anyone's own words does not count, so nobody can make another person's feedback go. Both apps test their form
  against the database's; **change it in all three places,** and keep the old form recognised.
- **When:** once that person has no account any more (no row in `auth.users`), by the daily job `content-reports-purge`,
  all of them in one run except a report another request holds locked at that moment, which is skipped (never waited
  for) and goes in the next run; also for a report sent later and for an account deleted in the dashboard. Not during the deletion:
  it can still fail until the sign-in is gone, and someone who keeps their account must not have lost the reports about
  them. **Without that job these reports stay for good**, so it is a stop condition of the release
  (`MIGRATIONS.md` §2i).

To move them here:

1. a new migration that adds the value to `content_reports_kind` and a branch to `submit_content_report`. The branch
   answers three questions: whose words are these, may this reporter see them now, and what is copied;
2. the value in `CONTENT_REPORT_KINDS` (`packages/domain/src/safety.ts`) and its label on `/admin/reports`;
3. the app sends `{ kind, id, reason, detail }` to `/api/v1/reports` in place of the feedback: `sendReport` in
   `apps/mobile-expo/src/features/report/report.ts` is the one place that decides. The website's is `reportFeedback` in
   `apps/web/src/features/report/report.ts`; a written tasting could go to `/api/v1/reports` as `note` today.

## 3. The word filter

`private.text_is_objectionable(text, p_name)` is the only copy of the list: Dutch and English, no service and no
dependency. Triggers call it, so it holds for every way of writing. The server turns the refusal into a sentence.

| Field                                 | Filter | Why                                                                                                                                                                                      |
| ------------------------------------- | ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Account name, display name            | strict | Strangers meet them (search, requests, reviews). Slurs, and coarse words that are no name                                                                                                |
| Text with a recommendation            | mild   | Only slurs and calls to self-harm. It goes to one friend, and coarse words are also wines (Fat Bastard, Bitch, Vin de Merde)                                                             |
| Published review                      | mild   | The same, for the same wines. Reports and moderators do the rest                                                                                                                         |
| Private tasting note, seen by friends | none   | **A filter does more harm than good here.** It is someone's own diary, written before or without sharing it. Refusing to save it loses their words. A friend can report it or block them |
| Names of households, cellars, places  | none   | Seen only by the people who chose to share them                                                                                                                                          |

It looks at new and changed text only. A name someone already has is never refused, so nobody is locked out of their
profile.

**It matches whole words.** For names only, a few combinations that no name contains are matched inside a longer word.
So "Aykut Türk" written as `aykutturk`, "Scunthorpe" and "cateringhomo" pass. An accented letter counts as a letter of its own. The text is read twice: as written, and with the
digits and signs people use for letters (`5` for `s`).

**When in doubt, a text is allowed.** A refusal hits someone who did nothing wrong; a hurtful name that slips through can
be reported and blocked. Left out on purpose:

- words that are also surnames or first names: dick, cock, kut, lul, nazi, hoer, slet, fuck, fucks, fucker, wanker,
  porn, hitler, kike. In a name they are refused only as part of something clearly abusive, such as "fuck you" or
  "vuile hoer";
- wines, food, places and ordinary words: neger, mongool, flikker, bastard, shit, merde, coon, spic, penis, slut, and
  kanker by itself (the illness);
- in a text, not in a name: faggot (a bundle of wood, and a dish) and "kill yourself" without "go" ("you would kill
  yourself for another glass").

**What it does not catch:** letters spaced out, look-alike letters from another alphabet, other languages, and anything
hurtful said in ordinary words. That is what reporting and blocking are for. The list should stay short: each word added
needs a check against surnames and wine names, and a new migration.

**Signing up never fails because of a name.** The name a sign-in brings is copied into the new profile. If the filter
would refuse it, or cannot read it, the profile starts without a name.

## 4. Known limits

**Must be done before the community opens** (condition of C7 in `docs/sprints/ratings/ACTIVATION.md`):

- **The second copy of a reported review gets an end.** A new migration (0086 itself does not change) either no longer
  hands the reporter's text to the community's queue, or gives both queues the same periods. With a test that expired
  reports go from both.
- **The purge really runs.** After 0086 is deployed, check on that database that the job `content-reports-purge` is
  scheduled and active, and that a run succeeded (`docs/MIGRATIONS.md` §2g has the query).

To decide before the community opens:

- **Counts include a blocked person's review.** The list leaves it out, the number and the scores do not. Someone who
  compares the two can tell that a review is hidden from them.
- **"That name is taken."** A blocked person who tries to claim the blocker's account name learns that the account still
  exists, though searching for it finds nobody.
- **A published review does not say which account wrote it,** so its writer cannot be blocked from it.

And, whatever happens to the community:

- After A blocks B, the recommendations between them are gone, so B can no longer report one; reporting the person still
  works. The dialog, on the web and in the app, lets someone report first.
- The iPhone app has all of this in its friends area, which is off in the App Store build until the owner switches it
  on (`docs/mobile/STORE-SUBMISSION.md`, gate 28).

## 5. A recommendation arrives once

An app that gets no answer cannot know whether a recommendation arrived. `POST /api/v1/recommendations` therefore takes
an optional `key`, a random id the app makes for one submission. Sent again with the same key, each friend who already has
it gets nothing new and no second notice, and it counts as sent. Whoever missed it still gets it. For this
`private.recommendation_sends` keeps, for 7 days, the sender, the recipient, the key and the recommendation's id: no text
and no wine. A block between the two, or deleting either account, deletes the row. Without a key everything is as before.
