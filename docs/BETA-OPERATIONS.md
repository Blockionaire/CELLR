# CELLR private beta — operations playbook

Internal. How to run the first private beta: who to invite, what to watch, how to triage, and when to stop or
expand. The tester-facing material is `docs/BETA-TESTER-GUIDE.md` (Dutch). The pre-flight list is
`docs/BETA-CHECKLIST.md`. Metric definitions are in `docs/METRICS.md`.

## 1. Cohort and timing

- **First cohort: 5–8 trusted testers.** People who will tell you plainly what is wrong, ideally mixed:
  someone with a real cellar, someone who barely drinks wine, at least two iPhone home-screen users, and
  one pair who share a household.
- **Observation period: about one week** before inviting anyone else. Check `/admin` and the feedback inbox
  daily for the first three days, then every other day.
- **Adding a tester:** put their email (lower case) on the sign-up allowlist in the Supabase SQL editor:
  `insert into private.allowed_signups (entry) values ('name@example.com');`. Then send them the invitation
  text from the tester guide yourself. CELLR sends no invitations.

## 2. What to look at

All of this is already in the read-only admin dashboard; nothing new is collected for the beta.

| Where               | What                                                                                 | Read it as                                                                                                  |
| ------------------- | ------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------- |
| `/admin` (Overview) | Registered, onboarded, activated (onboarded + one bottle added), DAU/WAU             | With 5–8 people these are counts, not trends. Who signed up but never added a bottle? Ask them why.         |
| `/admin/users`      | Per person: last activity, households, bottles added                                 | Spot testers who stalled. Never treat an absence of events as "not used": Do Not Track hides client events. |
| `/admin/product`    | Sign-ups, active people, bottles added and opened per day; feature adoption          | Tonight and 3D come from first-party events and are a lower bound (DNT/GPC skip them).                      |
| `/admin/ai`         | Estimated AI spend today / this week / this month, per task and model; budget status | Estimates, not invoices. Compare with the OpenAI dashboard once in the week.                                |
| `/admin/feedback`   | Beta feedback, newest first, counts per category                                     | The main qualitative signal. Turn real problems into GitHub issues by hand, with a P-label.                 |

**AI extraction success is not recognition accuracy.** The `/admin` "AI extraction" rate only says the model
returned a well-formed answer; whether it named the right wine is not stored. Judge recognition from tester
feedback and from watching someone scan.

There are no retention, engagement, error-rate or satisfaction figures for this beta beyond what the
dashboard shows. With a handful of testers, talk to them instead of computing rates.

## 3. Triage: P0, P1, P2

| Priority | Examples                                                                                                                                                                                                        | Response                                                               |
| -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| **P0**   | A person sees another household's or person's data (cellar, photos, ratings, taste, feedback); unauthorised access; bottles lost or corrupted; AI spend not stopping at the budget; most testers cannot sign in | Stop inviting. Fix (or roll back) the same day. Tell affected testers. |
| **P1**   | A core journey is broken for a tester: signing in or onboarding, scanning (any mode), adding a bottle, opening or rating one                                                                                    | Fix before the next invitation round.                                  |
| **P2**   | Visual polish, copy inconsistencies, a confusing but workable step, slow but working screens                                                                                                                    | Collect; fix in batches.                                               |

When in doubt between two levels, pick the higher one until you understand it.

## 4. Go / no-go

**Go: invite the next group** (for example 10–15 more) only when all of these hold:

- no open P0, and no open P1 that more than one tester hit;
- `docs/BETA-CHECKLIST.md` sections 0, A and B passed on the hosted environment and at least one real
  iPhone since the last deployment;
- most of the first cohort got from the invitation to a first bottle without your help;
- AI spend for the week is inside the daily and monthly budget, and the OpenAI hard limit is set.

**No-go / pause invitations** when any P0 is open, sign-in fails for more than one person, or AI spend hits
the budget unexpectedly. Existing testers may keep using the app unless the P0 is a privacy issue: then
consider rolling back.

## 5. Deploying and rolling back

- **Deploy** by merging a reviewed PR to `main`; Vercel builds production from it. Check the Preview of the
  PR first on a phone.
- **Database migrations first**, with the one workflow in `docs/MIGRATIONS.md` §2 (Supabase CLI: `migration list`,
  `db push --dry-run`, `db push`, then the read-only `compare.sh` check), before (or right after) merging the code that
  uses them. CELLR keeps working without the newest step (the affected feature says so or is hidden), so the order is
  forgiving. Never paste a migration into the SQL Editor, and never run `db push` on a database without a checked
  migration history (`docs/MIGRATIONS.md` §5). Production has one; which migrations it holds, and which are
  pending, is recorded in `docs/MIGRATIONS.md`. Every new database change is a new, forward-only migration. A migration on
  `main` is never edited; CI refuses it.
- **A migration does not switch a feature on.** `CELLR_FEATURES` (Wine Intelligence), `CELLR_SMART_CELLAR` and 3D
  depth placement (`private.cellar_settings`, off) are separate owner decisions. What each release opened:
  `docs/MIGRATIONS.md`, the notices at the top.
- **Rollback** of the app: Vercel → Deployments → the previous production deployment → _Instant Rollback_
  (or _Promote to Production_). This does not touch the database.
- **Migrations are not rolled back** in a hurry. They are additive; leave a new table in place and roll back
  the code instead. Never drop tables with tester data during the beta.
- After any rollback or hotfix, re-run checklist section B on a phone.

## 6. Feedback is not analytics

Beta feedback is an explicit message a tester chooses to send. It is stored separately from product
analytics (`beta_feedback`, not `analytics_events`):

- only the sender can add it, as themselves (their id comes from the session, never from the request);
- nobody can read it through the app, including the sender and other members of their household;
- it is shown only in `/admin/feedback`, through a service-role-only database function, after the admin
  check (`CELLR_ADMIN_USER_IDS`), and without names or ids;
- it holds only the category, the text, an optional place in the app and an optional coarse device line the
  tester saw before sending. No IP address, full user agent, URL, logs, photos or cellar data;
- it has its own rate limit (10 an hour per person), makes no AI calls, and is deleted with the account.

Do Not Track and Global Privacy Control are respected by the first-party events as before; feedback is not
affected because it is never sent in the background.

## 7. Catalogue learning

Off by default. Switch it on only after the privacy text testers receive mentions it, and after deciding opt-out
or opt-in (docs/CATALOG.md), and after checking that the `catalog-scan-reads-purge` pg_cron job exists (the query
is in docs/CATALOG.md, "Scan readings"). During the beta, review `/admin/catalog` weekly:

- **ready-for-review candidates:** check a public source and approve;
- **conflicts:** correct, merge or reject.

The admin never sees which household confirmed what. Nothing is published without your approval.

## 8. Backups

Supabase keeps daily database backups for 7 days (Pro); they do **not** contain the photos in Storage. Before a risky
change (a migration, a bulk admin action) and at least weekly during the beta, the owner runs the Storage backup and
checks it: `docs/BACKUP-RECOVERY.md` §9 (GO/NO-GO list, commands for Windows). Restores are tested into an isolated
project only, never into production (§5, §7).

**State:** the first production Storage backup was **not** run for milestone 1: the owner deliberately deferred it
(B1.2) on 2026-11-30, R-BAK-1 in [`sprints/ratings/ACTIVATION.md`](sprints/ratings/ACTIVATION.md). The follow-up and
its record are issue #161. Until a backup has run and verified, the photos have no backup at all; migrations do not
touch Storage files.

## 9. A request to remove an older bottle note (by hand, before an account deletion)

Deleting an account removes the notes a person alone wrote since migration 0085 recorded who writes a note
(`bottles.notes_by`, `wishlist_items.note_by`). Notes written before it have no author and stay
(`docs/MIGRATIONS.md` §2f). A wish's note can be removed by anyone in the app or on the web; a bottle's note cannot.
So the deletion screens and the privacy policy tell people to ask us through "Share feedback" (or the contact
address in the privacy policy) **before** they delete their account. Feedback is deleted with the account, so handle
such a request while the account still exists. It is manual work for the owner, in the production project's SQL
editor. No term is promised.

**The rule: only that person's own words, never another's.** When in doubt, the note stays, and you tell them so.

1. **Who asks.** Find the message in `/admin/feedback`. That page does not show who sent it; look it up by its text
   and time: `select id, user_id, created_at from public.beta_feedback where message like '%<a few words of it>%';`.
   A request by e-mail: find the account by that address
   (`select id from auth.users where lower(email) = lower('<address>');`) and ask the person to confirm from that
   address.
2. **Which notes.** Ask the person to name each bottle (wine, vintage, household) and say that the note is their own
   words alone. Find it, read-only:
   `select b.id, b.household_id, b.notes, b.notes_by from public.bottles b join public.household_members m on m.household_id = b.household_id and m.user_id = '<user id>' join public.wine_vintages v on v.id = b.vintage_id join public.wines w on w.id = v.wine_id where w.name ilike '%<wine>%' and b.notes is not null;`.
   Remove a note only if all of these hold:
   - it is on a bottle of a household the person is in now (the join above);
   - `notes_by` is null (a note with an author is the deletion's own work, or someone else's);
   - the person confirmed in writing that it is their own words alone;
   - if anyone else is in that household now, it holds none of their words: ask the person to check it with them. If
     you cannot be sure, leave it.
3. **Remove the text only**, one bottle at a time, keeping when the bottle last changed. Paste the note exactly as the
   person confirmed it: someone may have added to it since, and a note whose writer is unknown keeps no trace of that
   (`notes_by` stays null). The person must also still be in the household at this moment:

   ```sql
   begin;
   select set_config('cellr.keep_updated_at', 'on', true);
   update public.bottles b set notes = null
    where b.id = '<bottle id>' and b.household_id = '<household id>' and b.notes_by is null
      and b.notes = $note$<the exact text the person confirmed>$note$
      and exists (select 1 from public.household_members m
                   where m.household_id = b.household_id and m.user_id = '<user id>');
   -- exactly 1 row; anything else: rollback;
   commit;
   ```

   If the note itself contains `$note$`, use another word between the dollar signs, on both sides.

   0 rows: the note, its author or the membership changed since. Never loosen the conditions: look at the note again
   (step 2) and ask the person to confirm it anew.

4. **Tell them it is done**, by e-mail to the account's address, so that they can then delete their account.
5. **Keep nothing.** No note text, id or address in a GitHub issue, the repository or any other note: the repository is
   public. Write nothing down beyond "an older note removed on request" with the date.
