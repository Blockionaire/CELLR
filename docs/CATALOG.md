# The shared wine catalogue

CELLR has two kinds of wine:

- **Catalogue (canonical) wines.** Curated by the owner, identical for every household, and read-only for people.
  Only these can reuse shared wine profiles (Sprint H).
- **A household's own (provisional) wines.** Created when someone adds a wine the catalogue does not have. They
  are private to that household and never shared, promoted or relinked automatically.

This page explains how to fill the catalogue safely and what CELLR does with it.

## What already existed (before Sprint I)

| Part                                                                                                               | State before Sprint I                                                                                                                           |
| ------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Tables `producers`, `wines`, `wine_vintages`, `wine_aliases`, `wine_sources` with `status` canonical / provisional | Existed, with RLS: canonical rows readable by everyone, writable only with the service role                                                     |
| Uniqueness                                                                                                         | One canonical producer per (name, country); one canonical wine per (producer, name, colour); one vintage per (wine, year), non-vintage included |
| Wine lists (`/wines`), scan matching (`matchLabel`)                                                                | Already included catalogue wines, but did not know which ones they were                                                                         |
| Typing a wine by hand (`findOrCreateProducer`)                                                                     | Picked whichever producer of that name the database returned first: canonical or private, at random                                             |
| A bottle of a catalogue wine in a year without a vintage row                                                       | **Failed**: people may not write catalogue vintages                                                                                             |
| Shared profiles (Sprint H)                                                                                         | Worked for catalogue wines; the catalogue was empty                                                                                             |

## What Sprint I adds

### Filling the catalogue

`public.catalog_import(entries, apply)`:

- **Access:** service role and the Supabase SQL editor only.
- **Dry run by default.** Nothing is kept unless you pass `true`.
- **Idempotent.** Importing the same list twice adds nothing.
- **Never overwrites.** A different region, appellation, classification or country for an existing wine is
  reported as a conflict. Only empty details are filled in.
- **Provenance required.** Every wine needs at least one `https` source.
- **Ambiguity is reported, not guessed:**
  - the same producer name in another country;
  - an alias that names another wine of the producer (a reserve is not the standard wine);
  - a new wine named like another wine's alias;
  - the same wine twice in one file.
- **Unfilled template entries are refused.** Any entry still containing a `"TODO:` value is never imported.
- **Per entry, all or nothing.** One bad entry never blocks the rest.

### Finding catalogue wines on a scanned label

`matchLabel`, deterministic, with no AI call:

- **Exact identity** is: the producer's name, the wine's name or a verified alias (ignoring case, accents and
  punctuation), and no contradiction in colour or country.
- **Only an exact identity is ever "found".** Then it is found even next to a close sibling ("Cuvée Alpha" next to
  "Cuvée Alpha Réserve").
- **A similar name is offered as a choice.** So are two candidates, or the household's own wine that fits equally
  well.
- **The year read from the label is never changed** by the match.
- **The person still confirms**, in all three scan modes.

### Typing a wine by hand

`createWine`, for a producer, wine name and colour typed exactly:

1. The household's own wine of that name comes first. It is never silently swapped.
2. Otherwise exactly one catalogue wine with that identity is used, so no private duplicate is made.
3. Otherwise (a similar name, a different colour or country, two candidates) a private wine is made, as before.

The producer for a new private wine is chosen explicitly, in this order:

1. the household's own producer in the same country;
2. the catalogue producer in the same country;
3. a new private producer.

### A year the catalogue does not list yet

`public.catalog_vintage(wine, year)`:

- Called by the server when someone adds bottles of a catalogue wine they chose, or confirms an import from Wijnkelder
  with a catalogue wine in it (never for its review; at most 150 years an import). Where a year is refused
  or over that, that wine comes in as the household's own instead (`server/cellar/import-years.ts`).
- It adds only the `(wine, year)` row, only for a canonical wine, only for 1800 to next year (or the non-vintage).
- It is safe to run twice at once.
- People still cannot write the catalogue in any other way.

### Measuring

`/admin/ai` → **Wine catalogue** shows:

- the number of producers, wines, aliases and vintages;
- the share of new bottles on catalogue wines;
- how many private wines were created.

The **Shared wine profiles** section on the same page shows the research calls the catalogue saved.

## Populating the first 20–50 wines

### 1. Choose the wines

Start with wines testers actually have, for example your own cellar. Each entry is **one exact wine**:

- The second wine, the reserve and the white are separate entries.
- Vintages are listed per wine. Add only years you have seen evidence for.

### 2. Gather a source for each wine

Use a public page that names **this exact wine**, for example:

- the producer's own website (best);
- an official appellation or classification register;
- the importer's product page.

The import needs at least one source per wine. Two are better when the name is easy to confuse. Do not use a
search result, an AI answer or a shop listing you cannot open again.

Record facts only: names, colour, origin and years. Do not copy texts or photos.

### 3. Fill in the template

Copy `docs/catalog/catalog-template.json` and replace every `TODO:` value; remove lines you do not need. The
producer name is written as the producer writes it.

- `producer_country` and `country` use the same 2-letter codes as the app (FR, IT, ES, DE, PT, AT, US, …).
- `vintages` holds years, plus `null` for a non-vintage wine.
- `aliases` holds other names of **this** wine only, as printed on labels, for example "Pavillon Rouge" for
  "Pavillon Rouge du Château Margaux".

Have someone else read the list, or at least look at it the next day.

### 4. Dry run in Supabase

Open the Supabase **SQL Editor** and run:

```sql
select jsonb_pretty(public.catalog_import($catalog$
  [ … paste the JSON list here … ]
$catalog$::jsonb));
```

The report lists every entry as `created`, `updated`, `unchanged`, `conflict` or `invalid`, with the reason.
Nothing has been written yet (`"applied": false`). Fix every `invalid` and `conflict` entry in the file and run
the dry run again until the report is what you expect.

### 5. Apply

Run the same statement with `, true` after the closing `::jsonb`:

```sql
select jsonb_pretty(public.catalog_import($catalog$ [ … ] $catalog$::jsonb, true));
```

Keep the JSON file, for example in a private folder or a reviewed PR. It is the record of what you imported, and
running it again is harmless.

### 6. Check

- `/admin/ai` → Wine catalogue shows the new counts.
- In the app, add one of the wines by hand: the wine you get should be the catalogue one. The household's own
  same-named wine still wins if it has one.

## Correcting a mistake

The import never changes an existing identity. A wrong entry is corrected by hand in the SQL editor:

- **A wrong alias:**
  `delete from public.wine_aliases where alias = '…' and wine_id = (select id from public.wines where name = '…' and status = 'canonical');`
- **A wrong detail** (region, appellation, classification):
  `update public.wines set region = '…' where id = '…' and status = 'canonical';`
- **A wine or a year that should not be in the catalogue:** leave it and ask. **Never delete a shared wine or a shared
  year by hand, also not when no household has bottles of it.** The database only refuses when there are bottles:
  everybody's tastings, valuations and own values of it would go along without a word. Households' bottles are never
  relinked automatically either.

## Catalogue learning (Sprint J): confirmed wines become candidates

When households add wines the catalogue does not have, CELLR can group those confirmations into **candidates**.
The owner reviews them at `/admin/catalog` and publishes the good ones. Nothing is published automatically.

### It is off until you switch it on

Today CELLR tells people, on the scan screen, that nothing but the label photo is shared. Collecting confirmations
is a new use of household data, so it ships **off**: `catalog_learning.mode = 'off'`, and nothing is recorded.

**Before switching it on:**

1. **Decide the legal basis**, with whoever advises you on the GDPR. This document does not decide it.
   - **Opt-out** (`opt_out`): everyone counts unless they said no. Usually argued as legitimate interest. It
     processes minimal, pseudonymous identity facts, with a clear notice and an easy "no".
   - **Opt-in** (`opt_in`): only people who said yes count. Consent is the safer choice if in doubt.
2. **Update the privacy information you give testers** (invitation, tester guide) with the text below. The privacy page
   has a section on it ("The shared wine list", `legal.privacy.wineList`): it lists what the tables below keep, so a
   change there changes that text too.
3. **Switch it on** at `/admin/catalog` → Collection. You can switch it back off at any time. Already collected
   evidence stays until people or households are deleted, or people say no.

**What people see once it is on:**

- **On the scan screen:** a line under "nothing else is shared": "When you add the wine, its name, colour and
  origin, and whether you kept or corrected what the scan suggested, may help CELLR's shared wine list (never the photo
  or your cellar). You can turn this off in Profile."
- **At the last step of adding by hand:** the same, without the scan. When the person's choice cannot be read, both say
  that it could not be checked.
- **In Profile → "Help improve the shared wine list":** what is and is never shared, and a Help / Stop helping
  button. Saying no deletes what that person contributed, straight away.
- **In the iPhone app:** the same, in the same words: the two lines and the part in Profile. Wines
  added in the app count like those added on the website.

Normal use is unchanged: nobody submits, approves or waits for anything.

### What creates a signal (and what it proves)

**What creates a signal.** A signal is recorded only when a person **adds bottles** of a household's own wine, in
the scan or the manual flow. The database function `catalog_record_confirmation` checks that:

- learning is on and this person may count;
- the wine belongs to the caller's own household, so nobody can vote with another household's wine;
- the bottles really exist.

Nothing is recorded:

- from an unconfirmed AI reading;
- for a catalogue wine;
- for imported wines;
- when the wine is already in the catalogue under that identity.

**Two strengths:**

- **Label (scan):** the vision model read **this** photo as this producer and cuvée (and colour), the photo is
  on the bottles of that year, and that reading was noted for the same person and not used before. An old or
  unrelated photo, a photo read as another wine, an expired reading or a replayed call is only **typed**. This is
  the only kind that counts towards review.
- **Typed (manual):** shown apart. It never counts as an independent label confirmation.

**What a confirmation proves:** the household says "this bottle is this producer, this cuvée, this colour, this
year". It does **not** prove the AI's other facts. Several households agreeing with the same AI reading are not
independent proof either. That is why **a verified public source is always required** to publish.

### How households are counted

| Situation                                                | Counted as                                             |
| -------------------------------------------------------- | ------------------------------------------------------ |
| Many bottles, scans, retries or members of one household | **one** household (counted per household, not per row) |
| Another vintage                                          | the same candidate, its own year row                   |
| A person in two households                               | **one**: households linked by a person count once      |

Evidence is kept **per person** (`unique (candidate, household, year, person)`), so each person's choice holds:
if one member says no, only their rows go, and the household still counts through a member who still helps.

A confirmation **stops counting** when:

- the household removes the bottles as a mistake;
- the household renames or recolours its wine, or changes its producer;
- the person says no (only that person's rows);
- the household or the account is deleted (that household's, or that person's, rows are deleted).

### Grouping

A candidate is exactly: the normalised producer, the normalised wine name, the colour and the country. Nothing is
merged on similarity, so these are always separate candidates:

- a reserve and the standard wine;
- a second wine and the grand vin;
- different colours;
- different countries.

The same producer and name in another colour or country is flagged as a **conflict**. So are households
disagreeing on the appellation, and a wine the catalogue already has.

### States and thresholds (`packages/domain/src/catalog-learning.ts`, `CATALOG_REVIEW`)

| State        | When                                                                                                   |
| ------------ | ------------------------------------------------------------------------------------------------------ |
| collecting   | fewer than **2** independent households confirmed it from a label                                      |
| review_ready | **2** or more independent households confirmed it from a label (high priority from **5**)              |
| conflict     | a rival colour or country, disagreeing appellations, or already in the catalogue                       |
| approved     | published by you                                                                                       |
| rejected     | rejected by you. New evidence for it stays with it, so it does not come back as new; you can reopen it |
| merged       | folded into another candidate by you                                                                   |

**Automatic publication is OFF** (`AUTO_PUBLISH_ENABLED = false`): approval is always your explicit action.

The detail page shows an advisory **automation verdict**: it would qualify only with at least 5 label households (the
high-priority mark, deliberately stricter than the review threshold),
no conflict, at least one verified source, and no similarly named sibling. It exists to learn whether automation
would have been right. Enabling it is a later, separate decision; there is no timer or worker.

### What you see, and what you do (`/admin/catalog`)

**What you see:**

- **The list:** counts per state, the catalogue size, shared profiles, and filters and sorting.
- **Per candidate:**
  - identity, type and origin, vintages;
  - households (label / typed);
  - state and priority, sources, and the last confirmation.
- **The detail:**
  - how households wrote it, with counts but no names;
  - households per vintage;
  - rivals and appellation disagreement;
  - the catalogue's wines and other candidates of the producer;
  - the automation verdict;
  - the history.

**You never see which household or person confirmed anything.**

**What you do:**

1. **Correct** the proposed identity (producer, name, colour, country, region, appellation, classification,
   aliases).
2. **Add a public source** and tick that you checked it names this exact wine.
3. **Approve and publish**, choosing which confirmed vintages to publish.
4. **Reject** it, with an optional note, or **reopen** it later.
5. **Merge** it into another open candidate of the producer that is truly the same wine. Its name becomes an alias
   suggestion. Where both hold a row for the same person, household and year, the stronger one (label) is kept.

Every action is in the audit, with the admin and the time, never households.

**Publishing** goes through `catalog_import` (Sprint I), with the same rules:

- a verified https source is required;
- an existing canonical producer or wine is reused;
- conflicts are reported, never overwritten;
- it is idempotent: approving twice changes nothing;
- only vintages households confirmed are inserted.

Household wines and bottles are **not relinked**. New additions find the catalogue wine through Sprint I's
matching, and Sprint H's shared profiles then apply.

### Data kept

| Where                       | What                                                                                                                                                                                                           | Who can read it                              |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| `catalog_candidates`        | producer, name, colour, country, region, appellation, classification, aliases, state, review note                                                                                                              | service role only                            |
| `catalog_evidence`          | candidate, household, person, the household's wine, year, scan or typed, how they wrote the name, region and appellation                                                                                       | service role only; never shown per household |
| `catalog_scan_reads`        | at most 24 hours, only for people who may count: photo id, household, person, the producer, name and colour read, and what was suggested (also country, region, vintage; `source`: the AI or the label's text) | service role only                            |
| `catalog_candidate_sources` | public source pages you added                                                                                                                                                                                  | service role only                            |
| `catalog_audit`             | the action, its details (no households), the admin, the time                                                                                                                                                   | service role only                            |

Never stored for learning:

- photos, scan fingerprints, bottles or quantities;
- locations, prices, notes, ratings, profiles or valuations;
- e-mail addresses or names.

**Retention:** evidence lives as long as the household, the person and the household's wine do (deletion
cascades). Candidates hold no personal data and stay as review history.

### Scan readings (`catalog_scan_reads`)

After a scan, the server notes what the vision model read off that photo (`catalog_note_scan_read`, service role
only), so the person's next confirmation can count as a label confirmation. No extra AI call: it is the scan's own
reading.

**Only for a person who may count at that moment.** The server passes the signed-in user from its verified session
(people cannot call the function, so no client can name someone else). The database then checks, before storing
anything, that this person:

- is a member of the photo's household;
- may count under the current mode: nothing while learning is **off**; under **opt-out** everyone except who said
  no; under **opt-in** only who said yes.

**Deleted:**

- the moment it is used for a confirmation (only that person can use it);
- at once when that person says no, or withdraws a yes;
- at once for everybody who no longer counts when you change the mode (all of them when you switch learning off);
- when the photo, the household or the account is deleted;
- after **23 hours**, by a purge that runs on every scan and confirmation **and every 15 minutes on a schedule**,
  so a reading is never kept longer than 24 hours, even when nobody scans.

**The schedule is a `pg_cron` job** (`catalog-scan-reads-purge`, every 15 minutes, calling
`public.catalog_purge_scan_reads()`). The migration creates the extension and the job on Supabase, where `pg_cron`
is available; it needs no other configuration. Check it once after running the migration:

```sql
select jobname, schedule, active from cron.job where jobname = 'catalog-scan-reads-purge';
-- one row: catalog-scan-reads-purge | */15 * * * * | true
select status, start_time from cron.job_run_details
 where jobid = (select jobid from cron.job where jobname = 'catalog-scan-reads-purge')
 order by start_time desc limit 3;   -- after 15 minutes: "succeeded"
```

If the migration printed the warning _"pg_cron is not available"_ (or _"could not schedule"_), the 24-hour limit is
**not** guaranteed: enable `pg_cron` (Supabase → Database → Extensions) and run

```sql
select cron.schedule('catalog-scan-reads-purge', '*/15 * * * *', 'select public.catalog_purge_scan_reads()');
```

Keep learning **off** until the job exists.

## Privacy

The catalogue holds only public wine identity: names, colour, origin, years and public sources. It never holds
anything from households:

- no user or household id, photo, scan fingerprint or bottle;
- no price, note, rating, valuation or cellar location.

Catalogue learning only ever reads what a person confirmed, and only while it is switched on and they did not say
no. Publication is your decision, backed by a public source.

## Not in this sprint

- reusing a profile's stable facts across vintages (next sprint, see `docs/RECOGNITION-ROADMAP.md`);
- automatic publication;
- cross-photo recognition, OCR or barcodes;
- third-party catalogue imports.

These are tracked in GitHub issue #32.

## Correction signals (Sprint Q)

When a scan **proposes** a wine, CELLR notes that proposal next to the scan reading (same table, same 23-hour
lifetime, same rule: only for a person who may count under the mode and their own choice). Two kinds:

- **catalogue proposal**: the reading matched an existing catalogue wine;
- **AI proposal**: nothing matched; the AI's own reading was proposed as a new wine.

A match with the household's own wine, or several possible matches, is not noted.

When the person **saves** (adds bottles with that photo), the database compares the proposal with what they
confirmed, once (`catalog_record_scan_outcome`): **accepted**, **corrected** (fields changed: producer, name, colour,
country, region, year) or **different_wine** (another existing wine picked, or both producer and name changed).
Typing in between never counts, and a photo is answered at most once.

- **Field provenance.** In a catalogue proposal, producer, name, colour, country and region come from the catalogue
  record; the vintage comes from the scan. Only the catalogue fields are compared as catalogue evidence.
- A **catalogue** answer is reviewable evidence about that catalogue wine (`catalog_scan_signals`): the proposed
  identity and the confirmed values of the catalogue fields that changed. No photo, notes, prices or places.
  History is kept, bounded: one acceptance row per person and wine; one row per distinct correction (a repeat only
  refreshes `last_seen_at`), at most five per person and wine. A later scan never overwrites an earlier correction,
  its review status or its note.
- A **scan** answer is a bare signal (which fields changed), with no values, household or wine: a corrected vintage on
  a catalogue wine, and a corrected AI reading when nothing matched. A misread is not evidence against the
  catalogue and never counts towards its corrections.
- Nothing ever changes a catalogue wine. Saying no removes the person's signals; deleting the account or household
  removes them too.

The admin sees them under **Wine catalogue → Corrections**: per catalogue wine the independent households with open
corrections (independent groups: households linked through a person, however long the chain, count as one), the changed fields, identity mismatches apart from detail corrections, acceptances, and a state
(collecting, review needed from 2 households, conflict when households disagree on a value, resolved). Each signal
can be marked reviewed or dismissed with an internal note.

## Wine Master Database (Sprint R): integrity and audit retention

Admins edit master data at `/admin/wines`. The database enforces:

- **One name, one wine per producer.** A wine's name may not be another wine's alias at the same producer, and an
  alias may not be another wine's name or alias there (the rule `catalog_import` applies). This holds for adding or
  replacing aliases, renaming a wine and moving a wine to another producer; the answer is `conflict` and nothing
  changes. Two wines may share a name when their type differs, as in the import.
- **A vintage's year is fixed once anything refers to it** (bottles, tastings, valuations, insights, reminders,
  shared profiles, vintage-specific 2D art or labels, photos sent of it): changing it would silently change what
  those records are about. Its alcohol can always be corrected.
- **A verified link decides.** A photo of a household's own wine can only be approved for the catalogue wine that
  wine is linked to (an explicit unlink means none), and only then counts as a source for that catalogue wine's
  picture. An older review's mapping that contradicts the link is not enough.

`master_audit` keeps what was changed (before, after, reason, time, the acting admin):

- **Household master data goes with the household.** Every row about a household's own wine or producer carries
  that household and is deleted with it, and with the wine or producer itself when that is deleted.
- **The catalogue's history stays**, also when the admin who made a change deletes their account (the actor is then
  cleared). This is intentional: the catalogue is shared, public wine identity.
- The only person in it is the acting admin. It is readable by the service role only and shown on admin pages only;
  it is never exported or shared. Reasons are written by admins: keep them about the wine, never about people.

## External providers and catalogue search (Sprint 004A)

External wine data lives apart from the catalogue, in a staging area: `catalog_providers`, `catalog_import_runs`,
`catalog_external_records` and `catalog_record_links`. Each provider carries its licence, a rights status
(unverified / verified / blocked, with evidence) and a search scope. An import never creates or changes a CELLR wine.
It can only suggest a link to one canonical wine with exactly the same identity, and an admin verifies that link.
`public.catalog_search` searches the household's own wines, the catalogue and enabled provider records for
autocomplete (`GET /api/v1/catalog/search`).

People's search shows provider records only from providers in scope `public` with verified commercial rights.
Pilot evaluation data is never shown to people: only the service-role `catalog_search_pilot` sees it, and only in a
database its owner marked `pilot` or `staging`. Provider rights change only through `admin_catalog_provider_rights`
(logged), never through an import.

No provider is cleared for production: LWIN is blocked and X-Wines is pilot-only. Design, evidence, licensing
assessment, coverage and performance: [`docs/sprints/sprint-004a/REPORT.md`](sprints/sprint-004a/REPORT.md).

### Sprint 004B additions

- **LWIN rows at any documented level** (7, 11, 16 or 18 digits) are read as their LWIN-7 wine; rows of one wine are
  folded (vintages and bottle sizes united), and two rows naming different wines under one LWIN-7 make the file fatal.
  The real LWIN layout is still unverified and LWIN stays blocked.
- **A wine nobody in CELLR has added:** the scan resolver also ranks the provider records people's search already
  returned (`suggestRecordsForReading`), apart from its CELLR candidates and only where no CELLR wine is the exact
  match. A record is never an identity and never makes a scan "found". Public sources only: none today.
- **Tools:** `quality.ts` (data-quality report), `staging-check.ts` (read-only target check), `recognition.ts`
  (scan-chain evaluation on pilot data), `staging-rehearsal.sh` (the whole route on a throwaway Postgres 17).
  Report: [`docs/sprints/sprint-004b/REPORT.md`](sprints/sprint-004b/REPORT.md).
