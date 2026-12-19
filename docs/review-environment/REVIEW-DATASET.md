# The review cellars (synthetic data on the staging project)

Five made-up households on the staging database, for looking at CELLR as a person with a cellar would: on a preview
that points at staging, on a phone, without touching anyone's real cellar. They are written by one tool, are the same
on every run, and can be put back as they were at any time.

Where a preview gets its database from, and how previews are kept away from production, is the other half of the
review environment: [`PREVIEW-ISOLATION.md`](PREVIEW-ISOLATION.md). This page is only about the data.

Everything in the review cellars is invented: producers, wines, prices, values, notes, scores and drinking windows
([`review-scenarios.ts`](../../scripts/catalog-tools/review-scenarios.ts)). Regions and appellations are real places,
so the text reads like wine. Nothing comes from production, from a person's cellar, from the catalogue or from the
internet, and no photo is stored.

## The cellars

Each is a household named `Review · …`. A reviewer is an owner of all five and switches between them in the app
(Profile, the household switcher). Nobody's active household is changed by seeding: your own cellar stays where you
left it.

| #   | Household                       | What it is for                                                                                                                                                                                                                                                                                                                                                                                                                     |
| --- | ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | `Review · Lege kelder`          | Nothing in it: every empty state, and the first steps of filling a cellar.                                                                                                                                                                                                                                                                                                                                                         |
| 2   | `Review · Kleine kelder`        | A beginner: one rack, 6 wines, 14 bottles, two wines with a reliable window, one bottle opened and rated, one bottle without a place.                                                                                                                                                                                                                                                                                              |
| 3   | `Review · Gevulde kelder`       | A collector: four pieces of furniture (walnut rack, dual-zone cooler, glass cabinet, metal wall rack), 26 wines of all seven types and 92 bottles, a stored profile with a reliable window in every phase (young, developing, at its best, drink soon, past), bottles opened and rated, two reservations, values, a wishlist.                                                                                                      |
| 4   | `Review · Zonder drinkvensters` | A cellar the app knows little about: 10 wines, 33 bottles, no stored profile, so no reliable window. Home asks its question instead of proposing a bottle; every drink stage is the estimate from the table of styles.                                                                                                                                                                                                             |
| 5   | `Review · Randgevallen`         | What a layout has to survive: the longest names the database takes (120 and 160 characters) and one-letter names, one unbroken 50-letter word, quotes and accents, a wine without country, region, vintage or price, 187 ml to 3 l bottles, €0 to €12,500, 1961 to this year's harvest, a vertical of seven vintages, 48 bottles of one wine, a full place, an empty one, a one-bottle one, a wall of 240, a 2,000-character note. |

Years and days are counted from the moment of seeding: a wine "ten years old" is ten years old whenever the cellars
are seeded, and a window "at its best" is at its best on that day and for a year after (tested for every month).
Seed again after a year, or whenever the phases should be fresh.

Not in the review cellars today, on purpose (see _Adding a scenario_): a very large cellar for scale, every kind of 3D
furniture, Shared Racks, kept Sommelier conversations, label photos. A brand-new account's onboarding is not a cellar:
it is what any person sees who signs in on staging for the first time, before they have a household.

## Seeding, resetting, removing

**Nothing runs by itself.** Merging the code seeds nothing. A run on staging is started by hand and is the owner's
decision each time.

All three run from the manual workflow **Staging catalogue (manual)**
([`staging-catalog.yml`](../../.github/workflows/staging-catalog.yml)): _Actions → Staging catalogue (manual) → Run
workflow_, branch `main`, the mode below, and the staging project ref typed as confirmation. Every run waits for the
owner's approval in the `cellr-staging` environment. The safeguards of that workflow apply unchanged
([`STAGING_WORKFLOW.md`](../sprints/sprint-004c/STAGING_WORKFLOW.md)): reviewed `main` only, staging's credentials
only, production refused by its ref and by what the database says it is.

| Mode            | What it does                                                                                                                                                                     |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `review-seed`   | Brings the five households to exactly what the code says: deletes them with all they hold and writes them again, in one transaction. **This is also the reset.** About a second. |
| `review-check`  | Read-only, in one snapshot. Says per cellar whether it is there and whether it is still as seeded, row for row (`changed since the seed` is normal after a review session).      |
| `review-remove` | Deletes the five households and all they hold. Nothing else.                                                                                                                     |

**Resetting after a review.** Run `review-seed` again. Everything a reviewer added, opened, moved or renamed in a
review cellar is gone and every seeded row is back **with the same id**, so a link to a review wine or a comment that
quotes one still opens the same wine. A reviewer who was looking at a review cellar is still in it afterwards.

**Who gets the cellars.** Everyone on staging's sign-up allow-list who has an account (signed in at least once).
To name the reviewers instead, add the secret `REVIEW_MEMBER_EMAILS` to the `cellr-staging` GitHub environment
(addresses separated by commas); the allow-list is then not used. A named address without an account is counted in
the log and skipped; run `review-seed` again after that person has signed in. If the allow-list is empty (sign-up
open to anyone) and nobody is named, the seed refuses: it will not hand the cellars to everyone. The length of the
list and who is on it are read in one statement, so a list emptied at that moment cannot slip through. Test addresses of
the load set (`…​.test`) are never reviewers. No address is ever printed: logs and the run's artifact hold counts.

**What a run leaves behind.** A line of counts in the log and `review-seed.json` / `review-check.json` in the run's
artifact (counts per table and per scenario, and for a changed cellar the names of the tables that changed).

## What it can and cannot touch

- **Only the review namespace.** Review households have ids of one fixed shape (`eeeeeeee-0000-4000-8000-…`) that
  neither the app nor the load set (the 202 synthetic households of the catalogue tests) can produce. The tool deletes
  and writes households with those ids and what belongs to them, nothing else.
- **Only its own households.** Before anything is deleted, every household found in the namespace must be one the
  tool made (made by nobody; the app always records who made a household). Otherwise every mode refuses.
- **Nothing outside may hang from it.** A reviewer is also a member of their own household, and nothing in the schema
  stops them from valuing, tasting or keeping a bottle of a review wine there. Deleting the review vintage would delete
  or empty that row. So before anything is deleted, every foreign key of the database that points at a table holding
  review rows (read from the database's own catalogue at run time, so a key a later migration adds is included: about
  75 today) is asked whether a row outside the namespace uses it, whatever the key does on delete. Any such row stops
  seed and remove, naming the key; nothing is changed. A row of no household counts as part of a review record when it
  would be deleted with it and points at nothing of another household (a vintage of a review wine, a favourite, a link
  from a review wine to the catalogue); see [`review-fence.ts`](../../scripts/catalog-tools/review-fence.ts).
- **Nothing new meanwhile.** First of all, the review rows those keys point at are locked until the commit, review
  households first. A row that would point at one waits for the commit, so no new crossing can appear between the
  check and the delete, and nothing can be added to a review household while it is written. The locks are taken
  round after round until a round finds no new row: a row someone was writing while its table was locked (a new
  vintage of a review wine) is committed by the time the row it hangs from is locked, and the next round locks it
  too. So are the profiles of the reviewers and of everyone in or looking at a review cellar.
- **Proof before the commit.** Inside the transaction, every row outside the namespace of every table the tool writes,
  the profiles and the accounts is fingerprinted, row by row (an md5 of each row's content, so a changed or swapped row
  is seen, not only one more or less), before and after. Everyone who was looking at a review cellar must be in it
  again, and nobody else in one. If anything differs, the transaction is undone. A person changing a bottle in their
  own staging household in that very second makes a run fail this way; run it again.
- **Never production.** The tool connects through the same gate as every catalogue tool: a local database, or an
  approved staging project that itself says it is staging. A database without that mark is production and is refused.
- **No schema change, no setting, no secret.** It writes rows through the tables' own triggers and checks, so a row
  the app could not have written is refused by the database. It makes no account and no storage object.
- **The stored profiles are final.** They carry the current profile version and are marked as researched, so the app
  never sends a review wine to a model to write its profile again: opening one costs nothing. (In the cellar without
  windows, asking for a profile is the app's normal paid call, on staging's own key and budget.)

Known limits: a file a reviewer uploads in a review cellar (a label photo) is deleted from the database by a reset,
but its object stays in staging's storage. Friends, recommendations and other things between people are not seeded.
The fingerprints cover the tables the tool writes, the profiles and the accounts; a change a trigger made in another
table would not be seen there (none does today: the rehearsal compares the rest row by row). What a reviewer's own
activity left IN a review household follows the database's own rules on a reset or a removal: lines of AI usage and
analytics, and a photo sent for the catalogue, carry the review household and stay with that link emptied
(`on delete set null`). What it left outside and pointing in stops the run instead, naming the key: a community
review published from a review tasting is one (it belongs to no household); the author deletes it in the app (a
moderated one is then detached), and the run goes through. The check compares every value the seed writes; a column
the database fills itself (a normalised name, the moment of the last change) is not compared.

## How it is tested

- `pnpm --filter @cellr/catalog-tools test` (`review-scenarios.test.ts`, in CI's unit tests): every scenario against
  the app's own rules. Places parse as layouts the Rack Builder could have saved; profiles parse as the app's own and
  are final; every promised phase holds for a year in whatever month it is seeded; text fits the columns; ids are
  stable; no address, link or person is in any row; the workflow offers the modes behind the guard.
- `bash scripts/db-review-seed.sh` (CI job _Database_): the real tool against throwaway databases built like staging,
  with the load set of 202 households, on the full schema and on the schema before migration 0065 (a project not yet
  given the newest migrations). Refusals, seeding, row-level security (a reviewer sees the cellars, nobody else
  does), a review session and the reset (every row back with the same id; a changed price is seen by the check), a
  valuation of a review vintage in the reviewer's own household (seed and remove refuse; also when it is written while
  a seed runs, not committed yet when the seed starts), a foreign household in the namespace, removal; after every
  step the rest of the database is compared row by row with how it started.
- `review-fence.test.ts` (CI's unit tests): which keys are asked, which rows of no household go with a review record,
  the locks, and the statements, on a small catalogue of the same shape.
- By hand: `REVIEW_CELLARS=1 pnpm exec playwright test review-cellars --project=desktop --workers=1` in `apps/web`
  seeds the local stack with the same tool and opens every cellar in the real app on a phone-sized screen
  (`e2e/review-cellars.spec.ts`): Home proposes a bottle where there is a reliable window and asks its question where
  there is none, no page is wider than the screen, and every screen is photographed.

## Adding a scenario

1. In [`review-scenarios.ts`](../../scripts/catalog-tools/review-scenarios.ts), add one object to
   `REVIEW_SCENARIOS` with the **next free number**. The number is the household's id: never renumber or reuse one.
2. Describe places, wines, vintages and bottles in the scenario's own terms ([`review-model.ts`](../../scripts/catalog-tools/review-model.ts)):
   ages and windows relative to the seeding year, bottles per lot, a place by its key. Give a vintage a `window` to
   make its drinking window reliable, and a `phase` to have the tests hold you to it.
3. Add the pair `number:key` to the list in `review-scenarios.test.ts`, run the tests and
   `bash scripts/db-review-seed.sh`.
4. After the merge, run `review-seed` on staging.

### Backlog

Not built, on the owner's instruction (2026-12-13): the scenarios below wait until the current UI review needs them.

A scenario needs no new table to be written when it is made of what the tool already writes (households, places and
zones, producers, wines, vintages, bottles and their extras, tastings, profiles, valuations, wishlist, favourites).
What is on the backlog and how it fits:

| Later scenario                 | What it takes                                                                                                                                         |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Large cellar (scale)           | A scenario whose wines come from a loop (as `bigCellarBackup` in `apps/web/e2e/redesign-fixtures.ts` does); nothing else.                             |
| Every kind of 3D furniture     | A scenario with a place per template (the list of `scripts/demo/seed.mjs`). Templates with more than one bottle per cell need the depth switch first. |
| Shared Racks                   | Its migrations on staging first; then a new table in `review-rows.ts` and a second household to share with.                                           |
| AI Sommelier and wine insights | Kept conversations are a new table in `review-rows.ts`; live answers need no data, only staging's own model key and budget.                           |
| Label photos                   | Storage objects, which the workflow cannot write (it has the database only): a separate step with staging's storage credentials.                      |
