# Database migrations: rules, deployment and recovery

This is the one place that says how the database changes. `SETUP.md`, `BETA-OPERATIONS.md` and the checklists point
here. Backups (database and Storage files) and restores are in `BACKUP-RECOVERY.md`.

> ## Current state (2026-11-18): all 46 migrations applied and recorded (0001–0046)
>
> **Update 2026-12-23, afternoon:** 0082 (AI consent, #276) and 0083 (PIN attempts, #281) are applied, staging first,
> then production, from #281's head commit `c90892d9`. **Both went in one push**, which differs from the order in "Migration
> 0082" below (never together): both were reviewed and approved by then, and both are expand only. Each dry run listed
> exactly these two files. Checked afterwards on both databases: RLS on all six new tables, the `private.pin_*` tables
> closed to every API role, the consent tables readable by their owner only through RLS, and every new function callable
> by the service role only. The newest applied version is `20270102000083`: every next migration's version must be later.
> The apps that need them are the merges of #294 (consent enforcement) and #281 (PIN sign-in).
>
> **Update 2026-12-23, morning:** step 1 of §2d is done: 0080 was applied, staging first, from the pull request's head commit
> `f24f4d05`. Each dry run listed exactly 0080; afterwards both databases have the two raised budgets, the index and the
> two functions, callable by the service role only. Step 2, the app, is the merge of that pull request.
>
> **Update 2026-12-21, evening:** §2c is done. #265 (SEC-3) was merged and deployed with no runtime errors; then 0079
> was applied, staging first. Production and staging hold **0001–0063, 0065 and 0070–0079**. Each dry run listed
> exactly 0079; after the push `migration list` shows it on both sides, the types generated from staging match
> `database.types.ts` and on production differ only by the accepted overload, and on both targets `authenticated` can
> no longer delete wine profiles, write their AI columns or insert valuations, while the service role can. A new
> migration's version must be later than `20261229000079`.
>
> **Update 2026-12-21, later:** §2b is done. PR (b) (#258) was merged after 0077 was on production, and both
> deployments were ready with no runtime errors; then step 4 applied 0078, staging first. Production and staging hold
> **0001–0063, 0065 and 0070–0078**. Each dry run listed exactly 0078; after the push `migration list` shows it on
> both sides, the types generated from staging match `database.types.ts`, and on production they differ only by the
> accepted overload. On both targets the closed functions no longer execute for `authenticated`, and on staging a
> search through `catalog_search_as_user` still answers. The sign-in checks of step 3 were not run by hand. A new
> migration's version must be later than `20261228000078`; 0064 (#198) and 0066–0069 must be renumbered above it.
>
> **Update 2026-12-21:** step 2 of §2b is done. Production and staging hold **0001–0063, 0065 and 0070–0077**,
> staging first. Each dry run listed exactly 0076 and 0077; after the push `migration list` shows both on both sides,
> the types generated from staging match `database.types.ts` of the merge of PR (a), and on production they differ
> only by the accepted overload `admin_wine_visuals(text, text, int)`. The seven `*_as_user` functions execute for
> the service role only on both targets. `compare.sh` was not run (no local Postgres on the release machine). Next:
> step 3 (merge PR (b)), then step 4 (0078).
>
> **Update 2026-12-19, evening:** the direct-client release of §2a is done. Production and staging hold **0001–0063,
> 0065 and 0070–0075**, staging first each time. Before step 4 the read-only pre-check returned no rows on either
> target; each dry run listed exactly the expected files. After: `migration list` shows every version on both sides,
> and the types generated from each hosted database match `database.types.ts`, except on production the accepted
> leftover overload `admin_wine_visuals(text, text, int)` of `production-accepted.txt`. `compare.sh` was not run (no
> local Postgres on the release machine). A new migration's version must be later than `20261225000075`; SEC-2
> (§2b) takes 0076–0078.
>
> **Update 2026-12-19:** production and staging still hold **0001–0063** (checked read-only with `migration list`).
> 0064–0069 are applied nowhere hosted. The direct-client release of §2a puts 0065 and 0070–0075 next. 0064 (#198)
> and 0066–0069 must take versions above `20261225000075` before they can ship: `db push` refuses a version older
> than the newest applied one, and `--include-all` is forbidden.
>
> **Update 2026-12-04:** production **and staging** hold **0001–0063**: 0062 (community hardening) and 0063 (scan record
> text) applied by §2 on 2026-12-04, staging first, after the owner checked a recent production backup. Dry run: exactly
> those two. `compare.sh`: production `RESULT: equivalent` (with `production-accepted.txt`); staging 591 object groups
> identical and the nine hosted-platform deviations, each hash checked by the owner against `production-accepted.txt`,
> now pinned in `scripts/migration-audit/staging-accepted.txt` (use that file for staging, §6). Checked read-only
> after: both new functions present with the intended grants, `verify-api-closed.sql` as expected (production 22/23,
> only "no provider public" false; staging 23/23), the community closed, `pnpm db:types:check` clean. A new
> migration's version must be later than `20261213000063`.
>
> **Update 2026-12-03:** production holds 0001–0055 and **0060–0061** (Scanner 2.0, applied by §2 on 2026-12-03;
> [`sprints/scanner-2/CLOSURE.md`](sprints/scanner-2/CLOSURE.md)). A new migration's version must be later than
> `20261211000061`. The state below is as of 2026-11-18.
>
> **Verified read-only on 2026-11-18** (Supabase MCP, `SELECT` only; nothing was written):
>
> - **History:** `supabase_migrations.schema_migrations` holds **exactly the 46 files of `supabase/migrations`**,
>   `20261010000001` … `20261123000046`, under the same names. Nothing after 0046 is recorded. The owner's
>   `supabase migration list` / `db push --dry-run` reports "Remote database is up to date".
> - **Schema:** production equals the repository at 0046, object by object: 473 object groups identical, and the 13
>   accepted deviations of `production-accepted.txt` at their pinned hashes (the file did not change). `compare.sh`:
>   `RESULT: equivalent` (§3).
> - **Two separate releases** took production from 0036 to 0046:
>   1. **0037–0042** (Wine Intelligence), by
>      [`RELEASE_RUNBOOK_0042.md`](sprints/wine-intelligence-mega/RELEASE_RUNBOOK_0042.md). It ran after the check of
>      2026-11-17 (history 0001–0036) and before the read-only check of 2026-11-18 that found 42 versions.
>   2. **0043–0046** (Smart Cellar 3D sprint 1B, Sommelier V1), by
>      [`sommelier-v1/RELEASE.md`](sprints/sommelier-v1/RELEASE.md). It ran on 2026-11-18 at about 20:15 UTC: that is
>      when 0043 wrote `private.cellar_settings`.
> - **Plan and backups:** the organisation is on **Pro**, with **daily physical backups** for 7 days (Supabase →
>   Database → Backups). PITR is not enabled. A restore brings the whole project back to the backup's moment.
>
> **From now on every database change is a new migration, forward-only, through §2.** Nothing is pending: a dry run
> from `main` must say "Remote database is up to date" until a new migration is merged.
>
> - A new migration's version must be later than `20261123000046`. The CLI refuses an older one, and `--include-all`
>   is forbidden.
> - The bootstrap (§4) and the split-release checkouts (`248206a`) are history; never use them again.
>
> **Still open after 0046** (none of it blocks the database; each item is a separate decision):
>
> | Item                                       | State on 2026-11-18                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
> | ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
> | Storage files backup                       | **Not done yet.** The first production Storage backup is planned for **Saturday 21 November 2026**, by [`BACKUP-RECOVERY.md`](BACKUP-RECOVERY.md) §9. Until then the photos are covered by nothing: database backups hold their rows, not the files                                                                                                                                                                                                                                                                                                                                                                                           |
> | 3D depth placement                         | **Off:** `private.cellar_settings.depth_placement = false` (0043's default). Switching it on takes a new migration, the gated index drop below, and the screens for it, each by owner decision (`smart-cellar-3d/SPRINT-1B-REPORT.md` §9 item 7)                                                                                                                                                                                                                                                                                                                                                                                              |
> | Old unique index on bottles                | **Kept:** `public.bottles_slot_unique` still exists, next to 0043's `bottles_slot_index_unique`. Dropping it is `supabase/gated-migrations/smart_cellar_drop_legacy_slot_index.sql`: only with the owner's separate, explicit approval, as its own PR (the README there). Never by hand                                                                                                                                                                                                                                                                                                                                                       |
> | Feature switches                           | **The migrations switched nothing on.** Wine Intelligence stays behind `CELLR_FEATURES`; Smart Cellar API writes stay closed on Production by code (`CELLR_SMART_CELLAR`, `lib/smart-cellar-gate.ts`); no external source is shown (`search_scope` off, 0 providers). What 0037–0042 and 0046 make live without a switch: below                                                                                                                                                                                                                                                                                                               |
> | Production smoke test                      | **To be confirmed by the owner:** the smoke tests of both runbooks (`RELEASE_RUNBOOK_0042.md` V5, `sommelier-v1/RELEASE.md` step 7). Read-only, one kept Sommelier conversation with a rating exists since 20:18 UTC; that shows the path works, it is not the smoke test                                                                                                                                                                                                                                                                                                                                                                     |
> | Migration 0047 (system health)             | **Applied** (in production's history; `migration list` of 2026-12-04 shows it on both sides). Two `private` tables, eight service-role functions and the pg_cron job `health-samples-purge`; live health is an overlay (CLAUDE.md)                                                                                                                                                                                                                                                                                                                                                                                                            |
> | Migration 0060 (scan sessions)             | **Applied 2026-12-03 by §2** ([`sprints/scanner-2/CLOSURE.md`](sprints/scanner-2/CLOSURE.md)). Bulk Scan sessions and plans, once-only adds; inert for batches without the app's switches                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
> | Migration 0061 (bottle photo roles)        | **Applied 2026-12-03 by §2**, after 0060 ([`sprints/scanner-2/CLOSURE.md`](sprints/scanner-2/CLOSURE.md)). A role and a content hash per bottle photo, withdrawal of a contribution                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
> | Migration 0062 (community hardening)       | **Applied 2026-12-04 by §2** (staging, then production; see the update above). Additive: one text rule against links and addresses (`private.review_text_has_link`, service role only, and a table check), a minimum account age of 24 hours for publishing and reporting, a daily publish cap, and the moderation queue rewritten on top of 0053's (to roll the queue back, use 0053's definition, not 0052's). **The community stays closed** until C7 (`sprints/ratings/ACTIVATION.md`). See [`sprints/ratings/DESIGN.md`](sprints/ratings/DESIGN.md) §3                                                                                   |
> | Migration 0063 (scan record text)          | **Applied 2026-12-04 by §2**, after 0062. Additive: `find_records_by_label_text` (signed-in household members only, anon refused; records of sources shown to people only), a nullable `bottle_images.text_record_id`, a `record_hit` value and more counts in `admin_recognition_paths` (service role only). **Inert without `scan_record_text`**, which stays off until C5b. See [`sprints/ratings/C5-OWNER-CHECKLIST.md`](sprints/ratings/C5-OWNER-CHECKLIST.md)                                                                                                                                                                           |
> | End-to-end failures                        | Tracked separately, not caused by these releases: issue #78 (OCR vintage, `sprint-s.spec.ts:104`), issue #79 (`storage-showcase` timeout, storage-gallery flake), issue #77 (shard 8 capacity), issue #76 (simultaneous duplicate question ids)                                                                                                                                                                                                                                                                                                                                                                                               |
> | Migration 0065 (layout CAS)                | **Applied 2026-12-19 by step 2 of §2a** (staging, then production). `20261215000065_smart_cellar_layout_cas.sql`, on `main` (#130). Ships with 0070 in step 2 of §2a. Additive: one new function `public.save_storage_layout_v2` (a layout save that compares the draft's revision under the place's row lock) and two triggers that keep a place's revision moving. Nothing is dropped or replaced; 0045's `save_storage_layout` is unchanged. Until it is applied the app saves layouts exactly as before (its own revision check, then 0045) ([`SPRINT-8-LAYOUT-CAS-REPORT.md`](sprints/smart-cellar-3d/SPRINT-8-LAYOUT-CAS-REPORT.md) §5) |
> | Migration 0070 (direct-client expand)      | **Applied 2026-12-19 by step 2 of §2a** (staging, then production). PR (a) of §2a, applied in step 2 together with 0065, before #250 is merged. Additive: the fixed app budgets and `consume_app_rate_limit` (service role), the push provider check and `push_subscriptions.active`, and the service role's execute on the layout and swap functions. The app live before the release keeps working unchanged                                                                                                                                                                                                                                |
> | Migration 0071 (close budgets, uploads)    | **Applied 2026-12-19 by step 4 of §2a** (staging, then production). Step 4 of §2a (#250), after #250 is deployed. Drops the client-callable `consume_rate_limit`, removes counters of retired app buckets, and drops the members' insert and update policies on processed photos and avatars (read and delete stay)                                                                                                                                                                                                                                                                                                                           |
> | Migration 0072 (close push registrations)  | **Applied 2026-12-19 by step 4 of §2a** (staging, then production). Step 4 of §2a (#250). Only the server registers devices; supported providers only; at most ten active devices per account. Existing registrations are kept: unsupported or surplus ones are marked inactive, never deleted                                                                                                                                                                                                                                                                                                                                                |
> | Migration 0073 (close Smart Cellar writes) | **Applied 2026-12-19 by step 4 of §2a** (staging, then production). Step 4 of §2a (#250). Template, capacity, semantics, appearance, slot index and zone writes and the layout and swap functions become server-only; a templated place cannot be resized from a session                                                                                                                                                                                                                                                                                                                                                                      |
> | Migration 0074 (household catalogue links) | **Applied 2026-12-19 by step 4 of §2a** (staging, then production). Step 4 of §2a (#250). Scans existing references, repairs only through a verified catalogue link and the vintage of the same year, then installs the household-scope triggers. Anything else stops it with a `0074:` message and changes nothing; no row is deleted. Run the read-only pre-check of §2a first                                                                                                                                                                                                                                                              |
> | Migration 0075 (drop catalogue repair)     | **Applied 2026-12-19 by step 4 of §2a** (staging, then production). Step 4 of §2a (#250), last. Drops the one-off repair function of 0074                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
> | Migration 0076 (RLS in-place fixes)        | **Applied 2026-12-21 by step 2 of §2b** (staging, then production). Works with the app that is live: scan outcomes and edited or deleted tastings need a current membership, raw source snapshots are no longer readable (credits come from `wine_origin_notices`), a provenance names only a verified link, recommendations end with the friendship, a friend request spends its budget first, `merge_wines` no longer tells an unknown wine from an unseen one, and a drink reminder is marked known only for a wine in the person's cellars                                                                                                |
> | Migration 0077 (server calls, expand)      | **Applied 2026-12-21 by step 2 of §2b** (staging, then production), with 0076. Additive: service-role calls that act as the verified person (`*_as_user`) for the seven functions 0078 takes away from sessions, and `my_profile()`                                                                                                                                                                                                                                                                                                                                                                                                           |
> | Migration 0078 (server calls, close)       | **Applied 2026-12-21 by step 4 of §2b** (staging, then production), after the app of PR (b) was live. Takes from sessions the eight functions, the event and feedback inserts, the scan and cache measurements and the hidden profile columns; an unknown friend request is an answer that spends the budget                                                                                                                                                                                                                                                                                                                                  |
> | Migration 0079 (SEC-3 review fixes)        | **Applied 2026-12-21 by step 2 of §2c** (staging, then production), after #265 was live. Others' friend codes are no longer returned; wine profiles and valuations are written by the server only, and members no longer delete profiles; a drink reminder is marked known only for a wine still in a cellar                                                                                                                                                                                                                                                                                                                                  |
> | Migration 0080 (rate limit visibility)     | **Applied 2026-12-23 by step 1 of §2d** (staging, then production), before the app of its pull request (which replaces #198) was merged. Expand only: raises the upload budget to 500 and the default scan allowance to 200 an hour in `private.app_rate_limits()`, adds `app_rate_limit_retry_after` and `admin_rate_limit_usage` (both service role only, reads only) and an index on `private.rate_events (at)`. The app live before it keeps working ([`sprints/scanner-2/ENTITLEMENTS-AND-COSTS.md`](sprints/scanner-2/ENTITLEMENTS-AND-COSTS.md) §13)                                                                                   |
>
> Live without any switch since the releases:
>
> - from 0037–0042: Admin → External sources, the research claim for shared wine profiles, the catalogue search API
>   (signed in, rate-limited, under RLS, no external records), and the search index that follows `wines`, `producers`
>   and `wine_aliases` (`RELEASE_RUNBOOK_0042.md` §1);
> - from 0046: the Sommelier keeps conversations for 7 days and takes ratings. The pg_cron job
>   `sommelier-conversations-purge` (hourly at :41) runs next to `catalog-scan-reads-purge` (every 15 minutes); both
>   are active, and the new job's first run (2026-11-18 20:41 UTC) succeeded;
> - from 0043–0045: nothing visible. The Smart Cellar columns, zones and functions are there; the new 3D view is in
>   no product screen yet.
>
> `supabase/gated-migrations/` holds SQL that is deliberately **not** a migration: it drops an index and is not
> authorised. `db push` cannot run it. Do not run it by hand; see the README in that folder.
>
> _History of this notice:_
>
> - _2026-11-14: a STOP notice said §3–§4 were outdated and that production's history and state were unknown. The
>   audit of 2026-11-15 settled both._
> - _2026-11-17: the history held exactly 0001–0036 (bootstrap done) and 0037–0046 were not applied. The next release
>   was to be 0037–0042 alone, from a checkout of `248206a`, with no `db push` from `main` until then._
> - _2026-11-18: both releases done; this notice._

## 1. Rules

1. **A migration on `main` is never edited, removed or renamed.** It may already have run in production. A change,
   a fix or an undo goes into a **new** migration (`supabase/migrations/<yyyymmddhhmmss>_<what>.sql`). CI enforces
   this in **Migration integrity · applied migrations are never changed** (`scripts/check-migration-immutability.sh`).
   A new migration may still be edited freely until its PR is merged.
2. **Additive and forward-only.** No destructive change without a separate, explicit decision. Migrations are not
   rolled back in a hurry; roll back the app instead (`BETA-OPERATIONS.md` §5).
3. **Every migration passes CI before it reaches production:** the permission suite (`pnpm db:test`) on Postgres 16,
   the same suite on a real Supabase stack, and the generated types (`pnpm db:types:check`).
4. **Production changes only through the workflow below.** No SQL Editor paste and no ad-hoc `db push`.

## 2. Deploying a migration (the one workflow)

Prerequisite: the production database has a migration history (`supabase_migrations.schema_migrations`) **that has
been checked against the schema**. Production has it: since 2026-11-18 exactly 0001–0046, checked object by object
(see the notice at the top). Without a correct history `db push` would try to run every migration again, from the
first; see §5.

**Only migrations the release has decided on may be pending in the checkout you push from.** `db push` runs every
pending file in order and cannot stop after a given version. A partial release runs from a checkout holding only the
files up to its last migration, as `RELEASE_RUNBOOK_0042.md` did for 0037–0042 (2026-11-17/18). With nothing
pending on production, a release from `main` lists exactly the migrations merged since the last one.

On a laptop with the repository at the merged `main`, and the database password at hand:

```bash
pnpm exec supabase link --project-ref <project-ref>
```

```bash
pnpm exec supabase migration list --linked
```

Every version must show on both sides (local = remote) except the new migration(s) of this release.

```bash
pnpm exec supabase db push --linked --dry-run --skip-vault
```

It must list exactly the new migration(s) and nothing else. Anything else listed: **stop**, see §5.

```bash
pnpm exec supabase db push --linked --skip-vault
```

`--skip-vault`: without it the CLI first writes the Vault secrets of `supabase/config.toml` (there are none). A
migration release writes nothing but its migrations.

Then check: `migration list` shows every version on both sides, and the schema matches the repository:

```bash
bash scripts/migration-audit/compare.sh --target "$DATABASE_URL" --accept scripts/migration-audit/production-accepted.txt
```

The result must be `equivalent`. `DATABASE_URL` is the session pooler or direct connection string (Supabase →
Connect); the comparison only reads, in a session forced read-only.

Order of a release: the migration first, then merge or deploy the app that needs it. The app leaves a feature off
while its database step is missing.

Never use `db push --include-all` (it would run migrations older than the newest recorded one) or `migration repair`
outside §4 and §5.

## 2a. Release 0070–0075 (direct-client hardening): expand, deploy, close

Two pull requests and four steps, **never one `db push` for all of it**. PR (a), "SEC (a): expand", holds only
`20261220000070_direct_client_expand.sql` with its test and generated types, and no app code. PR #250 holds the
new app and the closing migrations 0071–0075. 0070 adds what the new app needs and breaks nothing for the app
that is live. 0071–0075 close the old client paths, which the live app still uses until the new one is deployed.
0065 (layout compare-and-swap, already on `main`) ships with 0070. Every step needs the owner's go, given for that
step; staging goes first, then production.

**Before you start.**

- PR (a) and #250 are approved. #250 is merged only in step 3.
- A recent production backup is checked (`BACKUP-RECOVERY.md`).
- `SUPABASE_SERVICE_ROLE_KEY` is set on every deployment of the app. The app of #250 requires it.
- On each target, `pnpm exec supabase migration list --linked` shows `20261213000063` as the last version applied
  remotely, or `20261215000065` if 0065 was applied already. **Anything else: stop**, and compare with §5 before
  doing anything.
- Run the read-only pre-check for 0074 on each target (SQL Editor or `psql`, a `SELECT` only). It returns the ids
  of the rows that 0074 would have to repair, and nothing else: no names, notes or other content.

```sql
select 'wines' as in_table, w.id as row_id, w.producer_id as refers_to
  from public.wines w join public.producers p on p.id = w.producer_id
 where p.owner_household_id is not null and p.owner_household_id is distinct from w.owner_household_id
union all
select 'wishlist_items', i.id, i.wine_id
  from public.wishlist_items i join public.wines w on w.id = i.wine_id
 where w.owner_household_id <> i.household_id
union all
select 'bottles', i.id, i.vintage_id
  from public.bottles i join public.wine_vintages v on v.id = i.vintage_id join public.wines w on w.id = v.wine_id
 where w.owner_household_id <> i.household_id
union all
select 'tastings', i.id, i.vintage_id
  from public.tastings i join public.wine_vintages v on v.id = i.vintage_id join public.wines w on w.id = v.wine_id
 where w.owner_household_id <> i.household_id
union all
select 'vintage_insights', i.id, i.vintage_id
  from public.vintage_insights i join public.wine_vintages v on v.id = i.vintage_id join public.wines w on w.id = v.wine_id
 where w.owner_household_id <> i.household_id
union all
select 'vintage_valuations', i.id, i.vintage_id
  from public.vintage_valuations i join public.wine_vintages v on v.id = i.vintage_id join public.wines w on w.id = v.wine_id
 where w.owner_household_id <> i.household_id
order by 1, 2;
```

No rows: 0074 has nothing to repair. Otherwise 0074 repairs a row only through a verified catalogue link and the
vintage of the same year, and stops on anything else. Steps 1–3 can go ahead either way. Settle such rows with the
owner, by their ids, before step 4. Keep the ids with the owner, not in the repository.

**Step 1. Merge PR (a).** Only 0070, its test and the generated types enter `main`. The app does not change. From
then on the migration-integrity check on `main` freezes the file.

**Step 2. Apply 0065 and 0070, staging first, then production.** From a fresh checkout of `main` at the merge of
PR (a), with no other migration merged after it:

```bash
git clone <repository> cellr-release && cd cellr-release   # or: git switch main && git pull --ff-only
pnpm install
pnpm exec supabase link --project-ref <project-ref>
pnpm exec supabase migration list --linked                  # last remote: 0063 (or 0065), as above
pnpm exec supabase db push --linked --dry-run --skip-vault  # exactly 0065 (unless applied) and 0070
pnpm exec supabase db push --linked --skip-vault
```

Then `migration list` shows every version on both sides, and `compare.sh` (§2) reports `equivalent`. Use
`staging-accepted.txt` for staging and `production-accepted.txt` for production. The live app is unaffected:

- 0065 is additive (one function and two triggers). The live app already calls `save_storage_layout_v2` and falls
  back to 0045's save while it is missing.
- 0070 only adds functions, a column with a default, and grants to the service role.

The staging rehearsal, plainly:

- Until preview isolation (#214) is merged and the owner has done its Vercel steps, no deployment of the new app
  runs against staging.
- Until then the rehearsal on staging is the database part only: this step and step 4 on staging, each followed by
  `migration list`, `compare.sh` and the pre-check.
- The SQL suites (`scripts/db-test.sh`) and `scripts/real-stack-smoke.mjs` are not run against a hosted project. The
  smoke reads its URL and keys from a local `supabase status`, and the suites create and roll back test users on a
  seeded local stack. Both ran in CI on these exact trees: the database jobs of PR (a) and of #250.
- Once #214 and its Vercel steps are done, the new app on staging is #250's preview deployment. Check it between
  step 2 and step 3 on staging, with the same checks as step 3.

**Step 3. Merge #250 (merge gate).** Merge #250 only when `migration list --linked` **on production** shows 0070
on both sides. Never merge it before that. If GitHub has not already retargeted #250 to `main` after step 1, do it
first. Vercel then deploys the new app. Check on production that:

- a scan or upload spends a budget (no server error);
- notifications can be switched on;
- a profile photo can be changed;
- where Smart Cellar is open, a layout save works.

Until step 4 the old client paths stay open; nothing else changes. If the new app has to be rolled back in this
window, Vercel's _Instant Rollback_ is safe: 0070 is additive.

**Step 4. Apply 0071–0075, staging first, then production.** From a fresh checkout of `main` at the merge of #250:

```bash
pnpm install
pnpm exec supabase migration list --linked                  # 0065 and 0070 on both sides, nothing remote after 0070
pnpm exec supabase db push --linked --dry-run --skip-vault  # exactly 0071, 0072, 0073, 0074 and 0075
pnpm exec supabase db push --linked --skip-vault
```

Run the pre-check again first, and stop if it returns rows the owner has not settled. After the push, check
`migration list` (every version on both sides), `compare.sh` (`equivalent`) and `pnpm db:types:check`. From here
on the app from before this release no longer works against the database: its budget function is gone, and its
direct uploads, registrations and gated cellar writes are refused. Do not roll the app back past this release; fix
forward.

**If a step aborts.** `db push` applies the files in order, each with its history row in one transaction, and
stops at the first that fails. That file is rolled back and nothing after it runs. Rerun the step once the cause is
fixed; the dry run then lists exactly what is left.

- **Step 2 stops:** 0065 and 0070 are additive. If 0065 went in and 0070 did not, the live app uses 0065 as it
  would anyway. Fix the cause and rerun step 2. Do not merge #250 until 0070 is applied on production.
- **Step 4 stops:** the app deployed in step 3 needs only 0065 and 0070, so it keeps working after any abort,
  Smart Cellar writes included (the service role has execute on the layout and swap functions since 0070).
  - **0074 stops with `0074: … need owner review` or `0074: catalogue repair would combine records`:** nothing in
    0074 was applied and no row changed. 0071–0073 stay applied and 0075 has not run. Settle the reported rows with
    the owner (the pre-check lists their ids), then rerun step 4: the dry run lists 0074 and 0075.
  - **0074 stops with `canceling statement due to lock timeout`:** it waits at most 5 seconds for its table locks.
    Nothing changed; rerun step 4 at a quieter moment.
  - **0071–0073 stop:** they contain no data repair. Read the error, fix the cause, rerun step 4.

**Other pending migrations.** Production and staging hold 0001–0063. 0064 (#198) and 0066–0069 are applied
nowhere hosted. Once 0070 is applied, `db push` refuses any local version older than the newest remote one (only
`--include-all` would run it, and that is forbidden), so each of them must take a version above
`20261225000075` before it can ship.

## 2b. Release 0076–0078 (SEC-2, the rest of the direct-client hardening): expand, deploy, close

The same pattern as §2a: two pull requests and four steps, **never one `db push` for all of it**, each step with the
owner's go for that step, staging first, then production.

- **PR (a), "SEC-2 (a)":** `20261226000076_rls_in_place_fixes.sql` and `20261227000077_server_calls_expand.sql`,
  their tests and the generated types. No app code.
- **PR (b), "SEC-2 (b)":** the app that calls the server-only paths, and `20261228000078_server_calls_close.sql`.

What each step changes for the app that is live at that moment:

- **0076** changes rules the live app already keeps. It edits tastings and marks reminders only in the person's own
  households, lists recommendations through `my_recommendations` (friends only), reads source credits through
  `wine_origin_notices`, and does not call `catalog_record_provenance`. `merge_wines` and
  `send_friend_request` give the same answers, except that an unseen wine is now "not found" like an unknown one.
- **0077** only adds functions.
- **0078** takes from signed-in sessions what only the app of PR (b) no longer uses:
  - `catalog_search`, `catalog_vintage`, `catalog_record_confirmation`, `merge_wines`, `send_friend_request`,
    `submit_bottle_photo(s)` and `withdraw_bottle_photos` become server-only (their `*_as_user` calls);
  - analytics events and beta feedback are inserted by the server only;
  - the scan measurements on `bottle_images` and the shared-profile cache columns on `vintage_insights` are written
    by the server only;
  - a household sees of its members only name, picture, handle, language and active household; a person's own
    friend code and choices come from `my_profile()`.
- **Operator tools.** PR (b) also moves the people's search in `scripts/catalog-tools` (perf and ladder
  `--path public`, acceptance, the pilot, rehearsal and staging checks) to `catalog_search_as_user` as the service
  role. From the merge of PR (b) these need 0077 on their target; until 0078 is applied there, the old tools also work.

**Before you start.** PR (a) and PR (b) are approved; a recent production backup is checked
(`BACKUP-RECOVERY.md`). On each target `pnpm exec supabase migration list --linked` shows `20261225000075` as
the last version applied remotely. **Anything else: stop**, and compare with §5.

**Step 1. Merge PR (a).** Only 0076, 0077, their tests and the generated types enter `main`.

**Step 2. Apply 0076 and 0077, staging first, then production.** From a fresh checkout of `main` at the merge of
PR (a), with no other migration merged after it:

```bash
pnpm install
pnpm exec supabase link --project-ref <project-ref>
pnpm exec supabase migration list --linked                  # last remote: 0075
pnpm exec supabase db push --linked --dry-run --skip-vault  # exactly 0076 and 0077
pnpm exec supabase db push --linked --skip-vault
```

Then `migration list` shows every version on both sides and `compare.sh` (§2) reports `equivalent`, with
`staging-accepted.txt` for staging and `production-accepted.txt` for production.

**Step 3. Merge PR (b) (merge gate)** only when `migration list --linked` **on production** shows 0077 on both sides.
Vercel then deploys the new app. Check on production that a catalogue search answers, a bottle of a catalogue wine
can be added, a friend request can be sent, the friends page shows the friend code, feedback can be sent, and (where
the bottle library is open) a bottle photo can be sent and withdrawn. Until step 4 the old paths stay open; Vercel's
_Instant Rollback_ is safe in this window, because 0076 and 0077 work with the old app too.

**Step 4. Apply 0078, staging first, then production.** From a fresh checkout of `main` at the merge of PR (b):

```bash
pnpm install
pnpm exec supabase link --project-ref <project-ref>
pnpm exec supabase migration list --linked                  # 0076 and 0077 on both sides, nothing remote after 0077
pnpm exec supabase db push --linked --dry-run --skip-vault  # exactly 0078
pnpm exec supabase db push --linked --skip-vault
```

After the push, check `migration list`, `compare.sh` and `pnpm db:types:check`. From here on the app from before
PR (b) no longer works against the database: its search, adds of catalogue wines, merges, friend requests, photo
contributions, feedback, analytics and own-profile reads are refused. Do not roll the app back past PR (b); fix
forward.

**If a step aborts.** `db push` applies each file with its history row in one transaction and stops at the first
that fails; nothing after it runs. 0076–0078 contain no data repair: read the error, fix the cause, rerun the step
(the dry run lists exactly what is left). If 0076 went in and 0077 did not, the live app is unaffected; do not merge
PR (b) until 0077 is applied on production.

**Other pending migrations.** Once 0076 is applied, `db push` refuses any local version older than the newest
remote one, so 0064 (#198) and 0066–0069 must then take versions above the newest SEC-2 migration applied.

## 2c. Release 0079 (SEC-3, the review of SEC-2): deploy, then close

One pull request, "SEC-3", and two steps, each with the owner's go for that step, staging first, then production. It
has the shape of §2b's PR (b) with step 4, and no expand step: the app of the pull request needs nothing new from the
database. It works against 0001–0078 as they are, and `20261229000079_sec3_review_fixes.sql` only takes away from
signed-in sessions what that app no longer uses. So the app goes first and the migration after it, the reverse of the
usual order in §2.

What 0079 changes:

- **Friend codes.** `find_person`, `my_friends` and `my_recommendations` no longer return another person's
  friend code (`find_person` still returns the code it was found by, which the caller typed). One's own code comes
  from `my_profile()` (0077). The app of SEC-3 already passes on no one else's code, whatever the database returns.
- **Wine profiles and valuations** are written by the server only: sessions lose insert and update of `output`,
  `model` and `generated_at` on `vintage_insights`, delete on `vintage_insights` (the app never deletes a profile;
  `merge_wines` still moves one), and every insert on `vintage_valuations`. A member keeps
  reading both and setting the household's own value (`my_value_cents`). The app of SEC-3 writes them with the
  service role, for the person, in a household they are a member of.
- **Drink reminders** can be marked known only for a vintage the person's households still hold a bottle of in a
  cellar (`status = 'in_cellar'`); 0076 also counted bottles that were opened, given away or removed.
- It waits at most 5 seconds for a table lock (`set local lock_timeout`).

**Before you start.** The pull request is approved; a recent production backup is checked (`BACKUP-RECOVERY.md`). On
each target `pnpm exec supabase migration list --linked` shows `20261228000078` as the last version applied
remotely. **Anything else: stop**, and compare with §5.

**Step 1. Merge the pull request.** Vercel then deploys the new app; 0079 is on `main` and applied nowhere. Check on
production that the friends page shows friends and requests with their names and your own friend code, a search by
account name and by friend code finds the person, a wine profile is shown or written (where profiles are on) and a
value is looked up (where value history is on). Until step 2 nothing is closed: Vercel's _Instant Rollback_ is safe in
this window.

**Step 2. Apply 0079, staging first, then production.** From a fresh checkout of `main` at the merge, with no other
migration merged after it:

```bash
pnpm install
pnpm exec supabase link --project-ref <project-ref>
pnpm exec supabase migration list --linked                  # last remote: 0078
pnpm exec supabase db push --linked --dry-run --skip-vault  # exactly 0079
pnpm exec supabase db push --linked --skip-vault
```

After the push, check `migration list` (every version on both sides), `compare.sh` (§2, `equivalent`) and
`pnpm db:types:check` (0079 changes no signature, so the types do not change). From here on the app from before
SEC-3 no longer works against the database: its wine profiles and valuations are refused, and its friends screens need
a friend code for every person. Do not roll the app back past SEC-3; fix forward.

**If step 2 aborts.** `db push` applies the file with its history row in one transaction: nothing of 0079 is applied.
It contains no data repair. With `canceling statement due to lock timeout` a table was busy: rerun step 2 at a
quieter moment. Otherwise read the error, fix the cause, rerun (the dry run lists 0079 again).

**Other pending migrations.** Once 0079 is applied, 0064 (#198) and 0066–0069 must take versions above
`20261229000079`. #198's 0064 is now `20261230000080_rate_limit_visibility.sql` (§2d).

## 2d. Release 0080 (rate limits that fit digitising a cellar): migration first, then the app

One pull request (it replaces #198) and two steps, each with the owner's go for that step, staging first, then
production. 0080 is **expand only**: it works with the app that is live before it, and the app of the pull request
needs it. So the migration goes first and the app after it, the usual order of §2.

What 0080 changes, `20261230000080_rate_limit_visibility.sql`:

- **Two budgets in `private.app_rate_limits()`** (0070) are raised: uploads 60 → 500 an hour, and the default scan
  allowance 40 → 200 an hour. Every other budget and every window stays as it is. The server still passes the scan
  allowance of the person's plan (1–500) to `consume_app_rate_limit`.
- **`public.app_rate_limit_retry_after(p_user, p_bucket, p_scan_limit)`**, service role only, reads only: in how many
  seconds a verified person's next call of one app budget is allowed. It takes the budget and window from
  `private.app_rate_limits()` and accepts the same arguments as `consume_app_rate_limit`, so a caller chooses no
  limit or window.
- **`public.admin_rate_limit_usage(p_window_seconds)`**, service role only, reads only: calls, people and the busiest
  person's count per bucket, without user ids.
- **An index on `private.rate_events (at)`**, a plain `create index` that briefly holds writes to that table.
- No row is changed, nothing is dropped, and no grant to `anon` or `authenticated` is added.

What it means for the app that is live at each moment:

- **0080 applied, old app still live:** the old app keeps working. Its uploads get the budget of 500 at once (it
  passes no upload size; the database decides). Its label readings keep the allowance it passes itself, 40 an hour.
  It does not call the two new functions.
- **New app, after 0080:** readings 200 an hour (it passes 200 unless `CELLR_SCAN_ALLOWANCE_*` says otherwise), uploads
  500, a refusal says when the person can go on, and Admin › AI shows the use of each limit.
- **New app without 0080 (wrong order):** it still works, but uploads stay at 60 while its message names 500, a
  refusal says "within the hour" without a time, and the admin view shows the limits without their use. Do not
  deploy it first.

**Before you start.** The pull request is approved; a recent production backup is checked (`BACKUP-RECOVERY.md`). On
each target `pnpm exec supabase migration list --linked` shows `20261229000079` as the last version applied
remotely. **Anything else: stop**, and compare with §5. 0081 is reserved for another change: if it is applied on a
target before 0080, `db push` refuses 0080 there (`--include-all` is forbidden) and 0080 must be renumbered above it.

**Step 1. Apply 0080, staging first, then production.** The pull request carries the migration and the app, and
merging it deploys the app, so the migration is applied **before the merge**, from the pull request's head commit
that its CI passed on (record that commit in the pull request). From then on the migration file must not change in
the pull request; a change would need a new migration. (If the owner prefers the order of §2a, the migration and its
test can first be merged alone as their own pull request, and this step runs from `main`.)

```bash
pnpm install
pnpm exec supabase link --project-ref <project-ref>
pnpm exec supabase migration list --linked                  # last remote: 0079
pnpm exec supabase db push --linked --dry-run --skip-vault  # exactly 0080
pnpm exec supabase db push --linked --skip-vault
```

After the push, check `migration list` (every version on both sides), `compare.sh` (§2, `equivalent`) and
`pnpm db:types:check` (0080 adds two function signatures; `database.types.ts` of the pull request has them). The live
app is unaffected except for the larger upload budget.

**Step 2. Merge the pull request (merge gate)** only when `migration list --linked` **on production** shows 0080 on
both sides. Vercel then deploys the new app. Check on production that a scan answers, a bottle photo can be sent,
and Admin › AI › Per-person limits shows the limits with their use.

**Rolling back.** The app: Vercel's _Instant Rollback_ is safe at any time after step 1, because the app before this
release works with 0080. The migration is not rolled back in a hurry (§1); if the larger budgets must go, a new
migration sets `private.app_rate_limits()` back (uploads 60, scans 40) and the app's `LIMITS` with it. The two
functions and the index can stay: nothing else uses them.

**If step 1 aborts.** `db push` applies the file with its history row in one transaction: nothing of 0080 is applied.
It contains no data repair. If the index waits on a busy `private.rate_events`, rerun at a quieter moment. Otherwise
read the error, fix the cause, rerun (the dry run lists 0080 again).

## 2d. Migration 0082 (WP3, AI consent): expand only, in the agreed order

One pull request ("feat/ai-consent") with `20270101000082_ai_consent.sql`, its test, the types and the code that
reads and writes it.

**The agreed order of the pending migrations** is 0080 (#273), then **0082**, then 0083 (PIN, #281), then 0084
(Sommelier, #271). Number 0081 is retired and stays unused. `db push` applies every pending file in version order and
cannot stop after one (§2), so 0082 is applied only once 0080 is on the target, and never together with 0083 or 0084.

What 0082 changes: two new tables, `public.ai_consents` and `public.ai_consent_generation`, and two functions,
`public.set_ai_consent` and `public.ai_consent_after_restore`. Nothing existing is altered, and it follows the rules of
§2a–§2c:

- one row per person and purpose (`wine`: wine recognition and wine information; `sommelier`): the consent text
  version, when it was given, when it was withdrawn, and a `revision` that every change moves on;
- the person reads their own rows only; nobody else, household members included, reads them (it is not a column of
  `profiles`, which members read);
- sessions cannot insert, update or delete them, nor call the function: the server records a consent or a withdrawal
  with the service role, for the verified person only, through `set_ai_consent`, dated by the database at the moment
  of the write (a withdrawal never before the consent it ends, so it never fails on the order of two writes). A
  consent is kept only while the row is still at the revision the person saw (0: no row yet) and the database is
  still in the generation they saw it in; a withdrawal is always kept and moves the revision on, so a consent that
  arrives late or twice cannot undo it;
- `ai_consent_generation` holds one random value that every signed-in person may read and no role of the app may
  change. `ai_consent_after_restore()`, which only the database owner may run, replaces it and withdraws every
  consent still given: the step of [BACKUP-RECOVERY.md §7.6](BACKUP-RECOVERY.md) after a restore;
- they go with the account (`on delete cascade`), and creating the table waits at most 5 seconds for its lock.

**Order against the app: either way is safe for this pull request; the migration first is the usual order (§2).**

- **Migration first, app later.** The app that is live never touches the table or the function. Nothing changes for
  anyone.
- **App first, migration later.** `GET /me` reports every purpose as `status: "none"` while the table is missing,
  and `PATCH /me` with `aiConsent` answers 409 ("can't be saved yet") and records nothing. Nothing else changes:
  this pull request refuses no AI call for a missing consent.
- **The enforcement that follows** (the pull request stacked on this one, which refuses every AI call without a
  current consent) must not be deployed before 0082 is applied on the same target: without the table, nobody could
  give consent, and every AI feature would stay on its manual path.

**Rollout of the enforcement, in this order** (each step with the owner's go; staging first, then production):

1. **0082 on the target** (the steps below), then **#276** (this pull request) deployed. Nothing is refused yet.
2. **The enforcement (#294) deployed.** From then on every AI call needs a current consent. The new web asks for it
   (the consent card), and sends `x-cellr-ai-consent: 1` with every request
   (`packages/domain/src/ai-consent.ts`, `AI_CONSENT_CLIENT_HEADER`). What happens to clients from before:
   - **Web tabs that were already open** run the old code until they reload. They do not send the header, so the
     server answers them as they understand: a photo that was not read for lack of consent says `reason: "ai-off"`
     ("fill it in yourself"), and a 403 `CONSENT_REQUIRED` says "Reload the page, or update the app, to choose."
     Their own error rule shows that sentence for a code it does not know. A reload brings the card.
   - **App builds from before** get the same answers: nothing breaks, and the AI features stay on their manual path
     until the build that asks for consent is installed.
3. **The app build that asks for consent** (#298) is released. It must send `x-cellr-ai-consent: 1` with every API
   request: without it, it is answered as an older build (`ai-off`, the reload sentence) and its consent screen
   would never be offered by a refusal. It also sends `x-cellr-person: <userId>` (whose screens a request was put
   together for, `packages/domain/src/client-person.ts`) with every request, as the web does from step 2: a mismatch
   with the session is refused with 409 `PERSON_CHANGED` before anything runs, and without the header the Sommelier
   answers the question alone, without the conversation so far.

Steps 1 and 2 may go in one deployment once 0082 is applied; step 2 never before step 1 on the same target. Step 3
needs step 2 live (an app that sends the header to a server without the enforcement is answered as before: it never
sees a consent refusal there).

**Rolling back once the enforcement is live.** Never roll a target back to a deployment without the enforcement (one
from before #294) while the AI can be reached there: that build sends photos and cellars to the AI without asking
anyone, including people who said no. **An Instant Rollback or Promote brings back the old build with the environment
variables it was built with**, so removing `OPENAI_API_KEY` from the target's settings does not switch the AI off
there. Do one of these two instead:

- **Disable the target's key at the provider first** (OpenAI, that target's key only), then roll back. The old build
  still holds the key, but every AI call with it is refused and the AI features take their manual path.
- **Rebuild the old commit without the key:** remove `OPENAI_API_KEY` from that target's environment (that
  environment only, never Production and Preview together), then make a new deployment of the old commit, so that
  `getLlmProvider` (`apps/web/src/server/ai/index.ts`) has no provider. Never promote the existing old deployment.

Before the rollback, check on the live deployment that the AI is off (first way: a label photo is not read). **Check it
again on the rolled-back deployment**, straight away. Give the target a working key again only once a deployment with
the enforcement is live. Disabling, removing and restoring a key are credential changes: each needs the owner's go. A
rollback that stays on a build with the enforcement (a later fix reverted) needs none of this. 0082 itself is never
rolled back (expand only, §2); an older app build needs nothing either, since the server refuses for it.

**Before you start.** The pull request is approved; a recent backup of the target is checked
(`BACKUP-RECOVERY.md`). On each target `pnpm exec supabase migration list --linked` shows `20261230000080` (0080,
#273) as the last version applied remotely. **Anything else: stop.** 0080 goes first; with 0082 already applied, or
0083/0084 applied before it, compare with §5 before anything else.

**Steps,** each with the owner's go, staging first, then production. From a **prepared checkout**: `main` at the merge
commit of this pull request, with no migration file after 0082 in `supabase/migrations`. If 0083 or 0084 were merged
since, check out that merge commit (detached), not the newest `main`, so that they are not pending:

```bash
git fetch origin && git checkout --detach <merge commit of feat/ai-consent>
ls supabase/migrations | tail -3                            # the last file is 20270101000082_ai_consent.sql
pnpm install
pnpm exec supabase link --project-ref <project-ref>
pnpm exec supabase migration list --linked                  # last remote: 0080; local only: 0082
pnpm exec supabase db push --linked --dry-run --skip-vault  # exactly one file: 20270101000082_ai_consent.sql
pnpm exec supabase db push --linked --skip-vault
```

The dry run must list **exactly** `20270101000082_ai_consent.sql` and nothing else; anything else listed (or nothing):
**stop**. Never use `--include-all`: it would run a migration older than the newest applied one, which this order never
needs.

After the push: `migration list` (every version on both sides), `compare.sh` (§2, `equivalent`) and
`pnpm db:types:check`. Check on the target that a person can give and withdraw consent once a client asks for it, and
that another member cannot read it (the permission suite proves both in CI: `99_ai_consent.test.sql`). Then 0083 and
0084 follow, each by its own runbook.

**Rolling back.** Until the enforcement (#294) is live, the app can be rolled back at any time; the table is inert
without it. After that, only as "Rolling back once the enforcement is live" above says. Removing the table would be a
new migration and a separate decision (§1). Restoring an older backup can bring back a consent that was withdrawn
since: see `BACKUP-RECOVERY.md`, "AI consent after a restore".

**If the step aborts.** `db push` applies the file with its history row in one transaction: nothing of 0082 is
applied. `canceling statement due to lock timeout`: `auth.users` was busy; rerun at a quieter moment.

## 2e. Release 0083 (native PIN sign-in, WP1): expand, then deploy

One pull request (WP1 part A, the server's native PIN sign-in) and two steps, each with the owner's go for that step,
staging first, then production. `20270102000083_pin_attempts.sql` only adds: two tables of counts and salts, a table
of email-code proofs and one of attempts under way (all in `private`, no client role), seven functions for the service
role only, and an hourly pg_cron job (`pin-attempts-purge`). `pin_for_email` and `pin_failed` stay, so the server live before the release
keeps working against it unchanged. The server of the pull request needs it: without it every PIN sign-in, PIN status
and PIN change answers our own error (500), never a session. So the migration goes first, the usual order of §2.

What 0083 changes:

- **A PIN attempt is reserved before it is checked** (`pin_attempt_begin`, a row of its own in
  `private.pin_reservations`) and finished by that reservation, only against the same PIN (`pin_attempt_finish`).
  Finished failures and reservations together never pass five; five finished failures **lock** the PIN (the row stays,
  `failed = 5`) until a new PIN replaces it. A reservation left open counts as a failure after two minutes.
  Per-source and global budgets are spent before the lookup.
- **Setting or changing a PIN** needs a proof of an email code that the server recorded for that session
  (`pin_set`, `pin_change_allowed`, `pin_proof_record`, `pin_step_up_allowed`); only the server of the pull request
  calls them and records proofs. A proof allows one change (`pin_set` uses it up), is compared with the clock after
  its row is locked, and counts only while its session still exists in `auth.sessions`. A session from before the
  deploy has no proof and is asked for a code once more, which is safe. The server from before 0083 still sets a PIN directly until it is replaced: the check holds from step 2.
- **The clean-up** (`pin_purge`) runs every hour at minute 7 (pg_cron): counts a day old, the salts of past days,
  expired proofs, PIN step-up events past their 15 minutes (`private.rate_events`, buckets `pin_step_up_code` and
  `pin_step_up_confirm`), and reservations left open (made failures first). Check after step 1:
  `select jobname, schedule, active from cron.job where jobname = 'pin-attempts-purge';` gives one row, `7 * * * *`,
  active. Without pg_cron the migration warns and nothing is deleted: schedule `select public.pin_purge()` hourly.
- It waits at most 5 seconds for a table lock (`set local lock_timeout`).

**Before you start.** The pull request is approved; a recent production backup is checked (`BACKUP-RECOVERY.md`). On
each target `pnpm exec supabase migration list --linked` shows `20270101000082` (0082, §2d, the agreed order there) as the
last version applied remotely. **Anything else: stop**, and compare with §5.

**Step 1. Apply 0083, staging first, then production,** from a checkout of the pull request's head (or `main` once it is
merged and no migration file after 0083 is in `supabase/migrations`; otherwise check out its merge commit, detached), as in §2: `migration list`, `db push --linked --dry-run --skip-vault` (exactly 0083),
`db push --linked --skip-vault`, then `migration list` again and `pnpm db:types:check`. PIN sign-in keeps working
with the server already live.

**Release condition for step 2, on each target: one scheduled run of the clean-up is seen succeeding.** After step 1,
wait for the next minute 7, then (read-only)
`select d.status, d.start_time from cron.job_run_details d join cron.job j using (jobid) where j.jobname = 'pin-attempts-purge' order by d.start_time desc limit 1;`
must give `succeeded`. No row yet: wait for the next hour. `failed`: **stop**; read `d.return_message`, fix it in a
new migration, and do not deploy until a run succeeds.

**Step 2. Merge the pull request** (Vercel deploys it). Then check: a PIN sign-in on the web; the PIN section in Profile
asks for a code from an older session, and not right after a code sign-in on the web; a wrong code is refused; after a
PIN change, a second change from the same session asks for a code again.

**Rolling the app back** (to the server from before 0083) works against 0083, with one step first. The server from
before does not look at `failed`: it deleted a PIN at its fifth wrong try, while the new server keeps the row and locks
it (`failed = 5`). After a rollback a locked PIN would get one more try. So, on each target, **before** the rollback
is promoted, delete the locked rows, which is what the server from before would have done:

```sql
delete from public.account_pins where failed >= 5;
```

Those people sign in with an e-mail code, as they had to anyway, and may set a new PIN. Nothing else is needed: the
server from before never reads `private.pin_reservations` or `private.pin_proofs`, and its own `pin_for_email` and
`pin_failed` are unchanged by 0083.

**If step 1 aborts.** `db push` applies the file with its history row in one transaction: nothing of 0083 is applied.
With `canceling statement due to lock timeout` `auth.users` was busy: 0083's only locks on existing tables are on
`auth.users`, for the foreign keys of its two new tables (`pin_proofs` and `pin_reservations`). Rerun at a quieter
moment.

## 2f–2h. Releases 0085, 0086 and 0087 go together: all three migrations first, then one merge

**Done.** 0085, 0086 and 0087 were applied on staging and on production on 2026-12-24, and the release (#343) is merged
and live. What follows is the order as it was run.

The pull requests #319 (0085), #318 with the app's #314 and #329 (0086) and #321 (0087) are merged and released as one,
from the branch `release/social-and-deletion`. **Where the sections below speak of a pull request or a merge of their own,
or of which version is applied first, this section goes before them.** Everything else in them holds: what each migration
does, its read-only checks, the checks after the deployment, rolling back.

1. **Before you start.** The release pull request is approved and its checks are green; the last review of 0085 is done;
   a recent production backup is checked (`BACKUP-RECOVERY.md`); `pnpm exec supabase migration list --linked` shows
   `20270102000083` as the last version applied remotely. **Anything else: stop**, and compare with §5.
2. **Staging: apply the three,** from a checkout of the release pull request's head, as in §2: `migration list`,
   `db push --linked --dry-run --skip-vault`, which must show exactly these three, in this order:
   `20270104000085`, `20270105000086`, `20270106000087`. Then `db push --linked --skip-vault`, `migration list` again,
   `pnpm db:types:check`, and the read-only checks of §2f, §2g and §2h. Until this is done, previews of the release
   branch (they run on staging) refuse account deletion and paid profiles and values.
3. **Production: the same, minutes before the merge, not hours,** with the owner's go and the release pull request ready
   to merge (checks green, no conflict). The server that is live until then still deletes an account its old way: from
   a list of households it read first, so someone who joins in between can lose the household they just joined. That is
   so today and none of the three changes it; a short step 3 to step 4 keeps it from lasting longer than it has to. A merge deploys production, and the new server
   refuses every account deletion without 0085 and pays for no profile or value without 0087. The server that is live
   keeps working against all three.
4. **Merge the release pull request,** right after step 3, with the owner's go. Then the checks after the deployment of
   §2f, §2g and §2h, the ones that write on staging only.
5. **Once the new server is live and the old one's last requests have ended** (a few minutes), read-only on production:
   `select count(*) from private.storage_deletions where user_id is null;`. It must be 0. An old request that finished
   deleting a sign-in while the new server was working on the same account can leave files listed that no later request
   takes. **Not 0:** nothing is lost and nothing is shown to anyone, but the files are still in storage: remove them by
   hand with the owner's go, or in a later release.

**If one of the three stops.** Each file is applied in a transaction of its own with its history row, so the ones before
it stay and it and the ones after it are not there. Nothing breaks in between: the live server works against any of
these states. Look up the reason in that migration's section, and run step 2 or 3 again; the dry run then shows only the
ones that are left. **Do not merge until all three are on production.**

**The three against each other** (checked on 2026-12-24): they replace no function in common and none needs an object of
another. What 0086 keeps about a person follows their sign-in by foreign key: blocks both ways, delivery notes and
reports about them go; a report they made stays without their id. 0087 keeps no person at all. So 0085's last check
(`account_deletion_ready`) does not have to know the tables of the other two.

**0088, 0089 and 0084 are not in this release.** 0088 is a release of its own after it (§2i), and 0089 one after 0088
(§2j): if the dry run shows either, this is the wrong checkout. 0084 (the postponed Sommelier) comes after them and needs
a version above `20270108000089`.

## 2f. Release 0085 (deleting an account takes the person's own content too): migration first, then the server

One pull request (App Store guideline 5.1.1(v)) and two steps, each with the owner's go for that step, staging first,
then production. `20270104000085_account_content_deletion.sql` only adds (0084 is the postponed Sommelier, 0086 social
safety; neither is needed here):

- two columns, `bottles.notes_by` and `wishlist_items.note_by` (who alone wrote the current note; `on delete set null`),
  kept by a trigger when the text changes; clients have no grant on them. A note is one person's only while nobody else
  has written in it: changed by someone else (or where its writer is unknown) it has no single author any more and is
  never deleted for anyone; emptied and written anew, it is the new writer's. Existing notes get no author, anywhere,
  and are never deleted for anyone: nothing in the database proves who wrote them (an owner can delete a used invite,
  a member can leave and a note can be edited, so a household that looks as if only its creator was ever in it may
  hold someone else's words). The deletion screens and the privacy text say that such notes stay, that a note on a
  wish can be removed by the person, and that an older note on a bottle is removed on request before the deletion, by
  hand (`docs/BETA-OPERATIONS.md` §9);
- four tables in `private` (no client role, not the service role either): `account_deletions` (a deletion under way,
  a 15-minute lease), `household_closures` (a household claimed because only the person is in it),
  `storage_deletions` (the durable list of label photo files to remove) and `bottle_art_sources` (which contributions a
  published picture was made from, history included, backfilled from `bottle_photo_submissions.art_id`);
- triggers that refuse new content of a person while their deletion runs (`bottle_images`, `bottle_photo_submissions`,
  `household_invites`, `household_members`, and the note triggers), and a join into a household being closed;
- `merge_wines` again, the text of 0076 with two changes: the wishes it copies are locked first, and a copy keeps its
  note's author, except that it takes no note of a person whose account deletion runs (that deletion takes the
  original; the copy holds the deletion's lock, so the last check waits for it);
- `admin_publish_bottle_art` again, the text of 0035 with three changes: the wine's pictures and then the photos named
  are locked (in id order) before they are checked, a photo whose contributor's deletion runs is refused
  (`bad_source`), and every photo named must be updated, else nothing is published;
- a trigger `bottle_images_listed_path`: no row names a file on `private.storage_deletions` again (the server may be
  removing it); and a lock per storage path, so two deletions of rows naming one file at once list it exactly once;
- `join_household` again, the text of 0002 with two changes: a household claimed by a running deletion answers as an
  unknown code (null, so the attempt still counts against its rate limit), and a person whose own deletion runs is
  refused before anything is counted;
- triggers `bottles_updated_kept` and `wishlist_items_updated_kept`: a change the deletion's own functions make to
  someone else's row keeps its `updated_at`, which is when a gifted or removed bottle left. Only the
  database's own functions set the switch for it, and it is ignored for a client role. Without any switch, an update
  whose only change is that references to people (`added_by`, `opened_by`, the note's author) went to null keeps it
  too: what `on delete set null` does when the sign-in is deleted at the end, so other members' bottles and wishes
  do not show the deletion day as the day they last changed. Any other change still moves it;
- four functions for the service role only: `account_deletion_step`, `account_files_take`, `account_files_done` and
  `account_deletion_ready`.

It waits at most 5 seconds for a table lock (`set local lock_timeout`). Its locks on existing tables: `bottles` and
`wishlist_items` (a new column, no backfill), `bottle_images` (four indexes, built in the transaction, so writes
to it wait while they are built), `bottle_photo_submissions`, `household_invites`, `household_members`, `households`,
`wine_bottle_art` and `auth.users` (triggers and foreign keys).

**Why this order.** The server live before the release never calls the new functions and keeps working against 0085:
its writes get a note author from the trigger, and the refusals only apply while a deletion runs, which only the new
server starts. It is not worse than today against the new schema: its own account deletion (households from a list it
read first, without a claim) works as it does now; a join into a household it is deleting is handled as today; no
lease runs, so nothing of anyone's is refused; nothing is on the clean-up list, so no photo is refused; and when it
deletes a sign-in, other members' bottles and wishes keep their `updated_at` (better than today). Requests that are
already running on that server when the new one is deployed can still delete an account its way, without the claim,
until they end; that is today's behaviour, for those minutes. The new server without 0085 refuses every account deletion with the certain `ACCOUNT_NOT_DELETED`
(the functions are missing), so nothing is half done, but nobody can delete an account until step 1. So the migration
goes first, the usual order of §2.

What CI proves before the release, on throwaway databases: the permission suite with
`supabase/tests/99_account_content_deletion.test.sql`; `scripts/db-account-deletion-concurrency.sh` (a join against a
claim, both orders; content written during the last check; two people deleting at once; one deletion run twice at
once; a wish copied while its note's writer deletes, both orders; a picture published while its contributor deletes,
the publishing first, the sign-in deleted between its check and its update, and after the last check; two deletions
of photos naming one file); and `scripts/db-account-deletion-upgrade.sh`: 0085 on a database built with every
migration before it and filled with households of every history (also one whose used invite its owner deleted), where
no note gets an author, every bottle and wish keeps every column, `updated_at` included, and a member's sign-in
deleted afterwards leaves every bottle's and wish's `updated_at` as it was.

**Before you start.** The pull request is approved; a recent production backup is checked (`BACKUP-RECOVERY.md`). On
each target `pnpm exec supabase migration list --linked` shows `20270102000083` (§2e) as the last version applied
remotely. **Anything else: stop**, and compare with §5 (a later version, such as 0086, applied first needs the owner's
decision, never `--include-all` on a guess).

**Step 1. Apply 0085, staging first, then production** (each `db push` commits its migrations on its own), from a checkout of the pull request's head (or `main` once it
is merged and no migration file after 0085 is in `supabase/migrations` (0086, social safety, follows it: they replace no
function in common and are applied together, 0085 first); otherwise check out its merge commit,
detached), as in §2: `migration list`, `db push --linked --dry-run --skip-vault` (exactly 0085),
`db push --linked --skip-vault`, then `migration list` again and `pnpm db:types:check`. Then, read-only:
`select count(*) from private.account_deletions;` gives 0, and
`select count(*) from public.bottles where notes_by is not null;` gives 0 (no existing note got an author; counts
only, nothing of a person is read).

**Step 2. Merge the pull request right after step 1** (Vercel deploys it; until then the old server runs against
0085, as above). Then check on staging only, with test accounts: a person in a
shared household, with a label photo and a note on another member's bottle, deletes their account; the photo and its
files and the note are gone, the bottle stays with the drawn bottle, and the other member's own note on it stays.
An account with many photos may answer "isn't finished yet" once or more; each try makes progress.

**Rolling the app back** (to the server from before 0085) works against 0085 without a step: that server never reads
the new objects. Two things to know. A deletion the new server left unfinished stays as it is: that person's label
photos already deleted stay deleted, and the old server deletes the rest of the account its own way (a household
only they are in is deleted as before). Files the new server listed and had not yet removed stay listed in
`private.storage_deletions` (known, not lost) until the new server runs again. A lease that is still running refuses
that person's new content for at most 15 minutes; to end every lease at once:

```sql
delete from private.account_deletions;
```

**Taking 0085 out** is never an edit of this file (§1): it is a new migration, and in this order: `merge_wines` back
to the text of 0076, `join_household` back to the text of 0002 and `admin_publish_bottle_art` back to the text of 0035
first (they name `note_by`, the closures and the deletion's lock), then the triggers (`bottles_note_author`,
`wishlist_items_note_author`, `bottles_updated_kept`, `wishlist_items_updated_kept`, `bottle_images_while_deleting`,
`bottle_images_listed_path`, `bottle_photo_submissions_while_deleting`,
`household_invites_while_deleting`, `household_members_while_deleting`, `bottle_photo_submissions_art_source`), then
the four public functions, then the private functions and tables, then the two columns and the indexes. Only after
the server from before 0085 is live, and only with `private.storage_deletions` empty (otherwise those files are no
longer known to anyone).

**If step 1 aborts.** `db push` applies the file with its history row in one transaction: nothing of 0085 is applied.
With `canceling statement due to lock timeout` one of the tables above was busy: rerun at a quieter moment.

## 2g. Release 0086 (blocking, reporting and a word filter, App Store guideline 1.2): expand, then deploy

One pull request and two steps, each with the owner's go for that step, staging first, then production.
`20270105000086_social_safety.sql` only adds: three private tables (`private.user_blocks`, `private.content_reports`,
`private.recommendation_sends`), eight functions for the service role only, five triggers and a daily pg_cron job
(`content-reports-purge`). No row is changed. Design, decisions and the retention terms: `SOCIAL-SAFETY.md`.

**Existing functions it replaces,** with the same name, arguments and kind of answer; each now leaves out blocked people:

| Function                         | Last defined in  | What is different                                                                  |
| -------------------------------- | ---------------- | ---------------------------------------------------------------------------------- |
| `public.find_person`             | `20261229000079` | a blocked pair does not find each other                                            |
| `public.send_friend_request`     | `20261228000078` | a blocked pair gets `not_found`; the pair's lock is taken first                    |
| `private.community_reviews_impl` | `20261130000052` | the list leaves out reviews of a blocked pair; the counts and scores stay the same |

It also puts a trigger on writes that existing functions make: `profiles` (also the row made at sign-up),
`friendships`, `wine_recommendations`, `sharing_picks` and `community_reviews`.

**The app works on both sides of it.** The server live before the release never calls the new functions; as long as
nobody is blocked its answers are the same. One difference for that server: a name or text the filter refuses gives
its general "something went wrong" answer until step 2 brings the wording. The server of the pull request works without
0086: the friends page then shows no blocked people, and blocking or reporting answers "not available yet".

**Together with 0085.** 0085 (what a deleted account leaves behind) is written on another branch and goes to the databases
together with this one, 0085 first. The two were checked against each other (above): **0085 must not redefine a function
of the table above**, because 0086 would silently put its own version back. If it does, 0086 starts from 0085's version.
Check too that a deletion clears what 0086 stores: its tables follow `auth.users` by foreign key.

**Order of the versions.** 0084 is reserved for other work. A migration must be later than every applied one (§1): once
0086 is applied, a file still waiting with a lower version gets a new, later one. Do not use `--include-all` to push
it in between.

**Before you start.** The pull request is approved; a recent production backup is checked (`BACKUP-RECOVERY.md`). On
each target `pnpm exec supabase migration list --linked` shows `20270102000083` as the last version applied remotely, or
the version of 0084 or 0085 if that was released first. **Anything else: stop**, and compare with §5.

**Step 1. Apply 0086, staging first, then production,** from a checkout of the pull request's head (or its merge
commit), as in §2: `migration list`, `db push --linked --dry-run --skip-vault` (exactly 0085 and 0086, or 0086 alone if 0085 is in already), `db push --linked
--skip-vault`, then `migration list` again and `pnpm db:types:check` (the types in the pull request were written by
hand; a difference here is fixed in the pull request before step 2). Then check, read-only:

```sql
-- one row, '23 3 * * *', active
select jobname, schedule, active from cron.job where jobname = 'content-reports-purge';
-- three rows, all true
select relname, relrowsecurity from pg_class
 where oid in ('private.user_blocks'::regclass, 'private.content_reports'::regclass, 'private.recommendation_sends'::regclass);
-- no rows: no client role may call any of the eight
select p.proname, r.rolname from pg_proc p cross join (values ('anon'), ('authenticated')) r(rolname)
 where p.pronamespace = 'public'::regnamespace
   and p.proname in ('block_person', 'unblock_person', 'blocked_people', 'submit_content_report', 'admin_content_reports',
                     'admin_set_content_report', 'content_reports_purge', 'recommend_wine_once')
   and has_function_privilege(r.rolname, p.oid, 'execute');
```

Without pg_cron the migration warns and nothing is deleted: schedule `select public.content_reports_purge()` daily.
So the first query is a real check, not a formality: no row means that no report is ever deleted. The job clears
`private.content_reports` and `private.recommendation_sends` only, not the community's own queue (`SOCIAL-SAFETY.md` §2).

**Step 2. Merge the pull request** (Vercel deploys it). Then check with two test accounts on staging: block a friend (the
friendship is gone for both, neither finds the other), unblock, report a person, and see the report on `/admin/reports`.
The day after, the first run of the job shows `succeeded` on System › Health.

**Rolling the app back** is safe and needs no step: blocks keep working in the database, and only the buttons and the
admin page are gone. Reports already made wait until the page is back.

**If step 1 aborts.** `db push` applies the file with its history row in one transaction: nothing of 0086 is applied.
With `canceling statement due to lock timeout` a table was busy: 0086 waits at most 5 seconds for each lock, on
`auth.users` (foreign keys of the new tables) and on `profiles`, `friendships`, `sharing_picks`,
`wine_recommendations` and `community_reviews` (triggers). Rerun at a quieter moment.

## 2h. Release 0087 (one paid AI call at a time per household and wine): migration first, then the app

One pull request ("feat/ai-spend-claim") and two steps, each with the owner's go for that step.
`20270106000087_ai_spend_claim.sql` only adds: one private table (`private.ai_spend_claims`, no client role, not even
the service role directly) and three functions for the service role only (`claim_ai_spend`, `ai_spend_running`,
`release_ai_spend`), with a check of their own in `private`. No existing table, function or right changes, so the
server that is live before the release keeps working against it unchanged.

What the server of the pull request does with it: before it spends the person's allowance and pays for a wine profile or
a value, it takes the claim of that household, vintage and kind. A second request in the meantime waits for the first
one's answer and never pays. **It fails closed: without these functions, or when they fail, no profile and no value is
paid for**. When the functions are missing the person reads that this needs one more database step; when they fail, that it
cannot be looked up now and may be tried again. Everything already stored, shared profiles and the free reuse for a
batch keep working, and so do labels and the sommelier. The older claim between
households (0039, `claim_shared_profile_research`) now fails closed in the same way.

**So the migration goes first, on both databases.** A merge deploys production, and previews (which run on staging) of
every branch that contains the change need it on staging: with the app first, new profiles and values are refused there
until 0087 is applied. Nothing is lost or charged in that time.

**Version order.** `db push` refuses a version older than the newest applied one. 0084, 0085 and 0086 are numbers of open
work; 0087 needs none of them. Once 0087 is applied, whichever of them is not applied yet must be renumbered above
`20270106000087` before it ships. The owner decides which goes first.

**Before you start.** The pull request is approved; a recent production backup is checked (`BACKUP-RECOVERY.md`). On
each target `pnpm exec supabase migration list --linked` shows `20270102000083` (0083) as the last version applied
remotely, or one of 0084–0086 when the owner let that go first. **Anything else: stop**, and compare with §5.

**Step 1. Apply 0087, staging first, then production,** from a checkout of the pull request's head, as in §2:
`migration list`, `db push --linked --dry-run --skip-vault` (exactly `20270106000087_ai_spend_claim.sql`),
`db push --linked --skip-vault`, then `migration list` again and `pnpm db:types:check`. Then, read-only:

```sql
select p.proname,
       has_function_privilege('service_role', p.oid, 'execute')  as server,
       has_function_privilege('authenticated', p.oid, 'execute') as signed_in,
       has_function_privilege('anon', p.oid, 'execute')          as visitor
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname in ('claim_ai_spend', 'ai_spend_running', 'release_ai_spend');
```

gives three rows, each `t, f, f`.

**Step 2. Merge the pull request** (Vercel deploys it). Then check on a wine without a profile: "write it" gives one, and
afterwards `select count(*) from private.ai_spend_claims where expires_at > now();` is 0 when nobody is asking.

**Rolling back: the app only.** The server from before ignores the claim and works against 0087 unchanged (and can pay
twice again), so the migration stays. Do not drop the functions while a server that asks for them is live: it would stop
paying for profiles and values. Removing them is a later forward migration, after no deployment needs them.

**If a wine keeps saying that it is already being looked up:** a request that died holds its claim for at most five
minutes; then the next one takes it over. Nothing has to be cleaned by hand.

**If step 1 aborts.** `db push` applies the file with its history row in one transaction: nothing of 0087 is applied.
With `canceling statement due to lock timeout` `households` or `wine_vintages` was busy: 0087's only locks on existing
tables are on those two, for the foreign keys of the new table. Rerun at a quieter moment.

## 2i. Release 0088 (reports about a deleted person that came in as feedback): a release of its own, after §2f–2h

**Not part of the release of §2f–2h,** which is done: 0085, 0086 and 0087 were applied on staging and production on
2026-12-24, and #343 is live. 0088 comes from its own pull request, from `release/feedback-reports-0088`. The order, each
step with the owner's go for that step:

1. **Before you start.** The pull request is approved, its checks are green and it has no conflict with `main`; a recent
   production backup is checked (`BACKUP-RECOVERY.md`). On each database
   `pnpm exec supabase migration list --linked` shows `20270106000087` as the last version applied remotely.
   **Anything else: stop**, and compare with §5.
2. **The daily job, on both databases, before 0088 is applied on either. If it is not right on one of them: STOP.** The
   job queries of "The daily job" below: `content-reports-purge` is scheduled exactly once, active, and its newest
   run succeeded, not more than about a day ago, with the expected command on that database (the gate). How to set it
   right is there too.
3. **Staging: apply 0088** and run its read-only checks (step A below).
4. **Production: repeat the job queries of step 2 on production first;** if one is not right, STOP. Then apply
   0088 there and run its read-only checks (step A below), minutes before the merge, not hours, with the pull request
   ready to merge (checks green, no conflict).
5. **Merge the pull request** into `main`, right after step 4 (step B below).

**What it does.** `20270107000088_deleted_people_in_feedback_reports.sql` adds one index and two private functions, and replaces
one function with the same name, arguments and kind of answer: `public.content_reports_purge` (last defined in
`20270105000086`), which after its own work also deletes the reports that came in as feedback about people who have no
account any more, and counts them too. It takes all of them in one run except a report that another request holds
locked at that moment: that one is skipped, never waited for (`skip locked`), and goes in the next run. No function of
0085 changes.

**It deletes rows of `beta_feedback` when it is applied:** reports about people who are already gone, once. After that
only the daily job `content-reports-purge` does. Only the exact form the two apps write counts, and only when no
`auth.users` row exists for the person. Why the row goes and not only the id, and why not during the deletion: the head of
the file and `SOCIAL-SAFETY.md` §2.

**The server needs no change:** the one that is live keeps working on both sides of it. What does depend on it are the
texts of the pull request (the privacy page and the deletion screens), which say that these reports go within about a
day. So the migration goes first.

**The daily job (step 2; on production again in step 4).** On each of the two databases, before 0088 is applied there:

- **The daily job is really there and runs. If not: STOP.** Every one of these rows depends on it: without it nothing is
  deleted after the first time, and the texts would promise what does not happen. Read-only:

  ```sql
  -- exactly one row: '23 3 * * *', active = true, command 'select public.content_reports_purge()'
  select jobid, username, schedule, active, command from cron.job where jobname = 'content-reports-purge';
  -- its last runs, newest first, each with the command and database it ran (a job whose command was corrected keeps its history)
  select d.runid, d.status, d.start_time, d.command, d.database from cron.job_run_details d join cron.job j using (jobid)
   where j.jobname = 'content-reports-purge' order by d.runid desc limit 3;
  -- the gate, t or f: the newest run succeeded, not more than about a day ago, and ran this command on this database
  select coalesce((
    select d.status = 'succeeded' and d.start_time > now() - interval '26 hours'
           and d.command = 'select public.content_reports_purge()' and d.database = current_database()
      from cron.job_run_details d join cron.job j using (jobid)
     where j.jobname = 'content-reports-purge' order by d.runid desc limit 1), false) as ready;
  ```

  Only `t` passes. A success matched by the job alone is not enough: a run from before the command was corrected, or
  in another database, says nothing about the job as it is now. "Newest" is the highest `runid`, not the latest
  `start_time`: a run without a start time sorts first under `start_time desc`, and the gate would then answer `f` for
  ever.

- How many reports there are at all, read-only (the most that can go):

  ```sql
  select count(*) from public.beta_feedback where location in ('report: photo', 'report: tasting');
  ```

**When the job is missing, there twice, inactive or failing.** Do not apply 0088 there and do not merge, until the job query
and the gate above are right. With the owner's go for that database:

- `relation "cron.job" does not exist`: pg_cron is off. Turn it on (Supabase dashboard, Database › Extensions, or
  `create extension if not exists pg_cron;`), then schedule the job as below. Migration 0086 only warned about this;
- no row, or another schedule or command: schedule it. Not active: switch it on. **Do both as the role that owns the
  existing job** (`username` in the first query): a job's name is unique per role, so `cron.schedule` replaces the job of
  that name only for its own role, and as another role it adds a second one. See who you are first, read-only; it must be
  that `username`. With no row yet, use the role the migrations are applied with (`postgres`):

  ```sql
  select current_user;
  ```

  Then:

  ```sql
  select cron.schedule('content-reports-purge', '23 3 * * *', 'select public.content_reports_purge()');
  select cron.alter_job(jobid, active := true) from cron.job where jobname = 'content-reports-purge';
  ```

- two rows: keep the one that is right and remove the other by its `jobid` from the first query, as the role that owns
  that one. Never by name. Then the first query shows one row:

  ```sql
  select cron.unschedule(<jobid of the extra one>);
  ```

- no run yet (scheduled today): wait for the first one, at 03:23 UTC, and look again;
- the newest run `failed`: read `return_message` in `cron.job_run_details`, and fix the cause first.

**After any repair here** (the job scheduled, switched on, its schedule or command changed, a second one removed, the
cause of a failure fixed): wait for a run of the job as it now is, at 03:23 UTC, and go on only when the gate answers
`t` for that run, its `start_time` after the repair. An older success does not count.

If pg_cron cannot be used on a database at all, 0088 is not released: another daily schedule comes first, in a pull
request of its own.

**Step A. Apply 0088, staging first, then production minutes before the merge,** with the pull request ready to merge
(checks green, no conflict): from then on the database deletes these reports, and until the merge the live texts still
describe the older, longer time. Nothing breaks in between. Both from a checkout of the pull request's head, as in §2:
`migration list`, `db push --linked --dry-run --skip-vault` (exactly `20270107000088_deleted_people_in_feedback_reports.sql`),
`db push --linked --skip-vault`, then `migration list` again and `pnpm db:types:check` (nothing changes there). Then,
read-only:

```sql
-- 0: no report names someone without an account. If not 0, the next run of the job takes them; look again the day after
select count(*) from public.beta_feedback f
 where private.feedback_report_author(f) is not null
   and not exists (select 1 from auth.users u where u.id = private.feedback_report_author(f));
-- one row: t, f, f
select has_function_privilege('service_role', p.oid, 'execute') as server,
       has_function_privilege('authenticated', p.oid, 'execute') as signed_in,
       has_function_privilege('anon', p.oid, 'execute') as visitor
  from pg_proc p where p.oid = 'public.content_reports_purge()'::regprocedure;
```

The day after, the gate of the stop condition answers `t` for a run after 0088 was applied (or System › Health shows the
newest run succeeded).

**Step B. Merge the pull request** into `main` (Vercel deploys it), right after 0088 is on production. Then check with two test
accounts of one household on staging: one reports the other's label photo on the page of a wine, and the other deletes
their account. The report is gone from `/admin/feedback` after the next run of the job.

**Rolling the app back** needs no step in the database; only the texts are then the older ones, which promise less than
the database does. Rows that were deleted come back from a backup only.

**If step A aborts.** `db push` applies the file with its history row in one transaction: nothing of 0088 is applied.
With `canceling statement due to lock timeout` `beta_feedback` was busy, the only table it locks. Rerun later.

**0084** (the postponed Sommelier) comes after 0089 (§2j).

## 2j. Release 0089 (a profile photo during an account deletion; a merge that would drop a wish's note): a release of its own, after 0088

**After 0088 (§2i), a release of its own.** #390 (0088) is merged into `main`, and `main` is merged into the pull
request of 0089 (#347), whose base is `main`: its difference is 0089 alone. The order, each step with the owner's go for
that step:

1. 0088 is on both databases (§2i): `migration list` shows `20270107000088` applied on staging and on production;
2. #347's checks are green on its newest head;
3. 0089 is applied on staging, then on production minutes before the merge, not hours (step 1 below);
4. #347 is merged into `main` (step 2 below).

**What it does.** `20270108000089_account_avatar_and_wish_merge.sql` closes two gaps that are older than 0085:

- **A profile photo put on a profile while its owner's account is being deleted.** The server used to remove the photo
  the profile named and then delete the sign-in; a second device could put a new photo on the profile in between, and
  its file stayed with nothing pointing to it. Now a trigger on `profiles` refuses a new photo while the deletion runs
  (`account_deleting`, 0085's hold and lease; taking a photo off stays allowed). A new function for the service role,
  `account_avatar_take`, locks the profile (so a new photo under way is waited for), takes the photo off and lists its
  file on 0085's clean-up list (`private.storage_deletions`, whose bucket check now also allows `user-avatars`), in one
  transaction; the server removes the files and crosses them off with `account_avatar_done`. 0085's last check already
  counts every file still listed for the person, so the sign-in goes only when they are gone. No function of 0085
  changes; 0085's file steps name their bucket and do not see these entries.
- **An upload under way when the deletion begins.** The upload to storage happens outside any lock of the database. A
  second device could store a photo, have it refused on the profile because the deletion had begun, and fail to
  remove it; until that failure was written down, the last check could already answer "ready", the sign-in went, and
  the file was known to no list (with no crash needed). Now every fresh upload is **reserved before it is stored**: a
  third function, `avatar_file_reserve`, lists its path on the same clean-up list, for the person, with
  `reserved_until` (a new column of `private.storage_deletions`, null for every other entry) 10 minutes ahead. The
  reservation takes 0085's shared hold and is refused while the deletion runs (`account_deleting`, so nothing is
  stored); the last check takes that hold exclusively, so it waits for a reservation being made and then counts it. It
  is resolved when the photo goes on the profile (a third trigger on `profiles`, `profiles_avatar_assigned`, in that
  transaction) or when the server has removed the file and crosses it off (`account_avatar_done`). The server crosses a
  reservation off only when Storage's answer names that file as deleted: Storage answers the removal of a file that is
  not there without an error, and may still complete a write after the request was dropped (a 502, a lost
  connection), so "nothing removed" proves nothing and the reservation then stays. Until then the
  last check is not ready, and neither `account_avatar_take` nor `avatar_files_listed` hands the path out (another
  device may be putting it on the profile at that moment). **The 10 minutes bound when a reservation may be cleaned,
  not when Storage is finished with the upload:** once they are over, the path is handed out and removed like any
  listed file, a file that is not there counting as removed, whether or not Storage is done with it. They are chosen
  so that the upload has ended by then: the server's request ends within the upload route's `maxDuration` of 60 s (a
  unit test holds it far below the 10 minutes, and another holds the server's 10 minutes equal to 0089's), and a write
  Storage completes after a dropped request is assumed to complete long before 10 minutes. **That is an assumption
  about Storage, not something the database or a test can see.** So a deletion never waits for ever (at most 10
  minutes for an upload that died), and a file no list knows can only come from a write Storage completes more than
  10 minutes after its request.
  When the answer to putting the photo on the profile is lost or uncertain (no answer, a gateway's error, a dropped
  connection; also a database answer that does not prove a rollback: 08xxx, 40003 "completion unknown", a shutdown
  57P0x, 53xxx, 58xxx, XX000, PostgREST's own connection errors PGRST0xx, or any code it does not know),
  the server removes nothing: had the change been committed, it resolved the reservation in the same transaction and
  the photo is the person's; had it not, the reservation stays and the photo goes once its 10 minutes are over, at the
  person's next change of photo or by their deletion. Only an upload that failed, or a change the database answered
  with a refusal it knows (classes 22, 23, 28, 42 and P0; 40001, 40P01, 55P03, 57014; PostgREST's PGRST1xx to
  PGRST3xx: `profileUpdateRefused` in `server/households/avatar.ts`), has its new file removed at once.
- **A profile photo replaced or taken off.** The server cleared or replaced the photo first and removed the old file
  after; when it stopped in between, or two devices replaced the photo at the same moment, no list knew the old file,
  and it stayed after an account deletion. Now a second trigger on `profiles` lists the photo that is gone whenever
  the photo changes (also to none), in the same transaction, for its owner. Only the server's own form
  (`{user}/{uuid}.jpg`) is listed, because the files on the list are removed with the service role. After each change
  of photo the new server removes every file listed for the person that their profile does not name
  (`avatar_files_listed`) and crosses them off (`account_avatar_done`); a file that is already gone counts as removed.
  The deletion's `account_avatar_take` answers whatever is still listed, so the last check waits for it.
- **Merging two wines that are both wished for the same year.** The extra's wish was not copied and went with the extra,
  with its note. `merge_wines` (0085's text, one check added; same signature, grants and settings) now refuses the merge
  (`wish_notes_differ`, a sentence of its own in English and Dutch that names no person and no note) when that note has
  words the wish that stays does not hold. Empty notes and the same words merge as before. A wish added or edited at
  the moment of the merge no longer slips past either: both wines are locked, in the order of their ids, and read and
  checked again (a wine deleted in the meantime is "not found", one that no longer belongs is "not yours"). The
  person's membership of the household is read again once both wines are held, and held until the merge ends (key
  share): someone removed from the household while their merge waited is refused ("not yours"), and a removal after
  that waits for the merge. A removal under way at that very moment is not waited for: the merge is undone
  (`membership_changing`, SQLSTATE 40001, nothing changed; the server answers it with a sentence of its own, "try
  again"). The household's row is held first (key share), so a
  household's deletion and a merge in it wait for each other in one order. A merge is the person's own write: it takes
  0085's hold, so their account deletion's last check waits for a merge under way, and once their deletion runs a
  merge is refused (`account_deleting`). A wish
  being added to either wine is waited for and seen; until the merge ends none can be added and no wish of either
  wine can change. Two merges of the same two wines in opposite directions wait for each other and never deadlock.
  The count of the extra's wishes without a counterpart stays, as a guard: should one still not be copied, the whole
  merge is undone (`merge_wishes_changed`, SQLSTATE 40001, nothing changed), which the server answers with a sentence
  of its own ("try again").
  While a merge runs (a moment), adding a bottle or a wish of either wine waits for it, also in other households when
  the wine that stays is in the shared catalogue; and a merge waits for whatever already holds one of the two wines,
  their vintages or their wishes, until that ends. **Waiting is not all: a deadlock is possible**, and the database
  then aborts one side whole (SQLSTATE 40P01; the person gets the generic failure, with nothing changed by that side):
  - a batch add (0060's `add_bottles_once`) with bottles of both wines: the add holds the higher wine while the merge
    holds the lower one, and each waits for the other. An aborted merge changed nothing and can be tried again; an
    aborted add is undone with its key, so a retry with the same key adds once;
  - (no longer: a household deletion. 0089 holds the household's row before the wines, as the deletion takes it
    before its members and wines, so the two wait for each other, and a merge after the deletion is "not found".)
  - an import (0091, once it is released), which runs up to 45 s: a merge waits up to that long for it, or one side is
    aborted whole in the same way; the import is undone with its key, so a retry with the same key imports once.
  - (known, from before this release, left for later) another member's account deletion: a merge that copies or
    holds a wish or bottle that member added (`added_by`, `note_by`) checks their user row while the deletion's last
    step waits to clear those columns on the rows the merge holds. One of the two is aborted (40P01) and can be tried
    again; an aborted deletion is finished by trying it again, as any of its steps. The merge before 0089 has the
    same case.

**What clears the list for people who keep their account.** The new server, after each change of their photo:
it removes and crosses off everything listed for them that their profile does not name, a reservation once it is
older than 10 minutes included (an upload whose server stopped before it put the photo on the profile, or before it
removed it). Nothing else does: the only
sweep (`lib/bottle-photo-maintenance.ts`, run by hand) is for raw bottle photos. An entry the server could not settle
(storage refused), or that a server from before this release left, stays until the person's next change of photo or
their account's deletion. Its file is by then usually gone already, and removing it again counts as done.

**The server works on both sides of it, and the order above still matters.** Without 0089 the new server takes the
profile photo off as before (it removes the file the profile names), its reservation is answered "not there yet" and
the upload goes ahead unreserved, and an upload it cannot assign nor remove stays as before. A server from before this
release, against 0089, reserves nothing: an upload of its own during a deletion keeps the window described above until
the new server is live (the trigger still refuses that photo on the profile). It has a new photo refused while a
deletion runs, and a merge refused (`wish_notes_differ`) or undone (`merge_wishes_changed`): it knows neither, so the
person gets the generic failure, with nothing changed. A photo it replaces or takes off is listed by the trigger; it removes the file but does
not cross the entry off. That entry is harmless for someone who keeps their account (see above), but an account
deletion handled by such a server cannot finish while one is listed: a new server finishes it at the next try.
Otherwise it works unchanged. 0089 goes before the code for the guarantee, and because
the new merge dialog says that differing notes are to be sorted out first: against a database without 0089 such a merge
drops the wish silently, and the dialog would be untrue.

**Before you start.** The pull request is approved; a recent production backup is checked (`BACKUP-RECOVERY.md`). On each
target `pnpm exec supabase migration list --linked` shows `20270107000088` as the last version applied remotely.
**Anything else: stop**, and compare with §5.

**The bucket check is replaced under a lock.** 0089 drops and adds the check on `private.storage_deletions`; adding it
reads every row of the table, and while it does nobody can read or write that table (0089 waits at most 5 s for the
lock, then stops). The table is small: it holds only files waiting to be removed while an account is deleted. See that
on each target first, read-only:

```sql
-- a few rows and a few kilobytes: go on. Many thousands of rows: find out why first (deletions that did not finish)
select count(*) as entries, pg_size_pretty(pg_total_relation_size('private.storage_deletions')) as size
  from private.storage_deletions;
```

**Step 1. Apply 0089, staging first, then production,** from a checkout of the pull request's head, as in §2:
`migration list`, `db push --linked --dry-run --skip-vault` (exactly `20270108000089_account_avatar_and_wish_merge.sql`),
`db push --linked --skip-vault`, then `migration list` again and `pnpm db:types:check`. Then, read-only:

```sql
-- four rows, each t, f, f
select p.proname,
       has_function_privilege('service_role', p.oid, 'execute')  as server,
       has_function_privilege('authenticated', p.oid, 'execute') as signed_in,
       has_function_privilege('anon', p.oid, 'execute')          as visitor
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in ('account_avatar_take', 'account_avatar_done', 'avatar_file_reserve', 'avatar_files_listed');
-- one row: CHECK ((bucket = ANY (ARRAY['bottle-images'::text, 'user-avatars'::text])))
select pg_get_constraintdef(oid) from pg_constraint where conname = 'storage_deletions_bucket_check';
-- one row: reserved_until, timestamp with time zone, nullable
select column_name, data_type, is_nullable from information_schema.columns
 where table_schema = 'private' and table_name = 'storage_deletions' and column_name = 'reserved_until';
-- three rows: profiles_avatar_assigned, profiles_avatar_replaced, profiles_avatar_while_deleting
select tgname from pg_trigger where tgrelid = 'public.profiles'::regclass
   and tgname in ('profiles_avatar_while_deleting', 'profiles_avatar_replaced', 'profiles_avatar_assigned')
 order by tgname;
-- f: merge_wines is still for the server only
select has_function_privilege('authenticated', 'public.merge_wines(uuid, uuid)', 'execute');
```

On staging, still before the merge, with a test account that has a profile photo: change its photo with the server
from before this release (a preview of `main` as it is). The trigger lists the old file and that server does not cross
it off, so it stays listed; that is expected. Step 2 checks that the new server clears it.

**Step 2. Merge the pull request** into `main` (Vercel deploys it), once 0089 is on production. Then check on
staging, each time **only the test account's own entries**: the paths in its own folder (`<id>` below is its user id,
from Authentication › Users). Never the whole list: other people's entries may be on it, among them failed uploads
waiting for their 10 minutes, and they are no part of this check.

```sql
-- the test account's entries on the clean-up list: each path, and whether it is a reservation still running
select path, reserved_until, reserved_until > now() as reserved_now from private.storage_deletions
 where bucket = 'user-avatars' and path like '<id>/%' order by path;
```

- A test account that has a profile photo: delete the account. Afterwards the query answers no rows for it, and its
  folder in the `user-avatars` bucket is empty.
- Another test account: replace its profile photo, then take it off. Afterwards no rows, and its folder is empty.
- The test account whose photo the old server changed in step 1: change its photo again, now with the new server.
  Afterwards no rows: the entry the old server left is cleared.
- **A successful upload apart from a failed one.** A minute after a test account's upload that succeeded (the photo is
  shown), no row of that account has `reserved_until`: the reservation went with the photo onto the profile. A row
  with `reserved_until` is an upload that failed or whose answer was lost (for one you broke off on purpose, for
  example): expected, nothing to do. It stays until `reserved_until`, and after that the account's next change of photo
  or its deletion removes it; check that with one more change of photo after `reserved_until`: no rows.
- Two test wines of one household that are both on its wishlist for the same year with different notes: merging them
  is refused with the new sentence, and nothing moves; with one of the notes cleared it merges.

**Rolling the app back** needs no step in the database: the server from before works against 0089. One thing waits for
the new server, though: someone whose deletion has a profile photo file listed cannot finish deleting their account
until a new server is back, because the last check counts that file and only the new server removes it. After a
rollback that includes everyone who changes or takes off their photo (the trigger lists the old one, and the server
from before never crosses it off) and then deletes their account, and anyone with a reservation the new server left
(an upload under way at the rollback). Do not drop the new functions while a server that calls
them is live; removing them is a later forward migration.

**If step 1 aborts.** `db push` applies the file with its history row in one transaction: nothing of 0089 is applied.
With `canceling statement due to lock timeout`, `profiles` (the new trigger) or `private.storage_deletions` (the bucket
check) was busy. Rerun later.

**Known and accepted, not changed here.**

- Two requests of one person's deletion that run at the same moment can be handed the same listed files
  (`account_files_take`, and now `account_avatar_take`, do not claim what they hand out; `server/account/content.ts`
  removes and crosses off). Both remove them, which is harmless: a file already gone is no error, and crossing off twice
  changes nothing. It could only do harm if the path were named again by a new row between one request's taking and its
  removal; every upload gets a new random name (and a new photo is refused while the deletion runs), so no flow of the
  apps reuses a path.
- A process that ends between uploading a profile photo and putting it on the profile leaves its reservation: for 10
  minutes the person's account deletion cannot finish (it answers "try again"), then the file is removed by the
  deletion or by the person's next change of photo. Before this release such a file stayed unlisted.
- A deletion that begins while an upload of the person's is reserved waits up to 10 minutes for that upload: its
  server resolves it within seconds as a rule. An upload that died, or one that failed without Storage naming its file
  removed, makes it wait the full 10 minutes (the person is asked to try again).
- A write that Storage completes more than 10 minutes after its request was dropped lands after its reservation was
  handed out and removed: that file is known to no list. Storage is assumed never to do this; nothing here can see it.
- During a deployment, while servers from before and after this release both run: an old server's upload is not
  reserved, so for that moment the window described under "An upload under way" stays open for it. A reservation of
  the new server is counted by the last check, and only the new server takes it: a deletion handled by an old server
  then stays unfinished until a new one handles the next try.
- The unfinished-accounts purge (0093, its own release) was checked against this window: an account that never
  signed in has no session, so it cannot upload, and any entry on the clean-up list for it keeps it (reason `data`);
  the purge also takes 0085's lease and last check before it deletes.
- A listed profile photo file whose owner's sign-in is deleted outside this flow (by hand in Supabase, or by anything
  other than the account deletion of `server/account/content.ts`): its list entry loses its person (`user_id` becomes
  null) and nothing takes it again, so the file stays. As with 0085's bottle photos (R-DEL-1).
- A profile photo path that is not the server's own form (`{user}/{uuid}.jpg`) is not listed, neither by
  `avatar_file_reserve` (it refuses one) nor when it is replaced or taken off. Such a photo is still taken off the
  profile (by a change of photo, or by the deletion's `account_avatar_take`), but its file is not removed and stays
  in the bucket.
  Every upload of the apps has that form.
- An entry listed for someone who keeps their account and never changes their photo again stays until their account
  is deleted (see "What clears the list"). Its file is usually already gone.
- A wish of the extra that is not copied because the other wine is wished for that year too goes with the extra, with
  its maximum price, as before; only its note is guarded. The merge dialog does not say so.
- Deleting a sign-in clears `wines.created_by` (on delete set null) on that person's wines in the order the database
  finds them, while a merge locks its two wines in the order of their ids. When both meet on the same two wines, the
  database aborts one side (40P01): a merge changed nothing and can be tried again, and the deletion finishes at its
  next try.
- Applying 0089 can meet a sign-in deletion under way (it takes the same tables' locks): step 1 then stops at its
  lock timeout with nothing applied. Pick a quiet moment and rerun.

**For a later migration (low, not in this release).**

- **The list can be grown without limit by a hand-made client.** A signed-in person may set their own `avatar_path`
  directly, and every change to another path of the server's form lists the old one. A client that does this in a
  loop adds an entry each time; nothing bounds the entries per person. The files named need not exist. Each entry is
  that person's own, and their deletion answers them all, but the table can grow. A fix: a cap per person, or
  letting only the server set the path.
- **A merge loses the extra wine's saved valuations** (`vintage_valuations` of its vintages go with them). The next
  price look-up for that wine and year is a new paid look-up. A fix: move or keep them in the merge.
- **`removeAccountAvatar` (`server/account/content.ts`) has no time budget**, unlike the steps around it. A slow
  Storage can make one request of the deletion run long; the next try carries on. A fix: give it the same budget.

**0084** (the postponed Sommelier) needs a version above `20270108000089`.

## 2n. Release 0093 (accounts that were never finished are deleted after 7 days): migration first, then the text

**What it does.** `20270112000093_unfinished_accounts_purge.sql` installs a purge of accounts nobody ever finished,
**switched off**, and one pg_cron job, `unfinished-accounts-check` (minute 51), that only reads and fails when the
purge went wrong, so that System health shows it. Asking for a sign-in code makes the account before the code is typed.
The migration deletes nothing: the purge does nothing at all, also when run by hand, until it is switched on, a step
of its own after its counts were compared (step B). It adds two small private tables (the job's place in the list and
its switch, and its run counts: no id, no address) and four private functions. It creates nothing on `auth.users` (no
trigger, no foreign key) and changes no existing table or function. Of the earlier migrations it uses only 0085's lease
and last check, which are on `main` and applied.

**Who is deleted.** An account that was never confirmed, never signed in, was not invited, holds nothing, and whose
last code is more than 7 days old, **whoever made it**, as long as its address may sign up now. Deleting it loses
nothing, and whoever has the address can ask for a new code, which makes a new account. How the account came to be is
not part of the rule. **In doubt it is kept.**
The rule, read from Supabase Auth's own columns, keeps an account (the reason it is counted under in brackets) that:

- has no e-mail address (`no_email`), a confirmed e-mail address or phone (`confirmed`), ever signed in (`signed_in`),
  or has a session (`session`);
- was invited through Supabase Auth (`invited`). Such an invitation stays open until it is accepted. CELLR's own
  household invitations are codes that a member makes; they are addressed to nobody and make no account;
- is anonymous, single sign-on or soft-deleted by Auth (`other_kind`);
- has no time it was made (`no_created_at`): its age cannot be told;
- has an address that may not sign up now (`signup_closed`): sign-up is limited to a list (0007,
  `private.is_signup_allowed`) and the address is not on it, so its owner could not make a new account. It is looked at
  again in every run, and may go once its address may sign up again;
- has any administrative state (`admin_state`): a ban (`banned_until` set, also one that has ended), a role or
  audience other than the ordinary `authenticated` (or none), or super admin;
- has app metadata other than exactly `{"provider": "email", "providers": ["email"]}`, what Auth writes for an e-mail
  sign-up (`app_metadata`): another provider, a provider more, `providers` that is no list, a key more, or none;
- never had a code sent (`no_code_sent`, `confirmation_sent_at` empty);
- has user metadata that our sign-up does not write (`metadata`). Ours writes none. Only what Auth itself puts there
  may be there: `sub` (the account's id), `email` (its address, in any case), and `email_verified` or `phone_verified`
  set to false. A display name, or any other key, keeps the account;
- has a change of address pending (`email_change`), or a phone number or a change of phone (`phone`);
- had a code sent, or anything else Auth records, in the last 7 days (`recent`). Asking for a code again on day 6
  starts the 7 days again. A code is valid at most a day: Auth's e-mail OTP expiry cannot be set above 86400 s;
- has an Apple, Google or any other identity besides Auth's `email` one (`provider`), or no `email` identity at all
  (`no_identity`);
- has no profile (`no_profile`), or a profile that is not the untouched one our trigger made (`profile`): ever updated
  (`updated_at` differs from `created_at`), another language than the default, a display name, or anything in any
  other column (a photo, a household, an account name, a choice, also a column a later migration adds);
- has a file in Storage that it owns or that lies in a folder named after it (`files`);
- has anything else of its own anywhere (`data`): a row in any table outside the auth schema with a foreign key to
  `auth.users` or `public.profiles` (households, bottles, wishes, a friend request to them, consents, counts, and
  whatever a later migration adds). Last, 0085's check (`account_deletion_ready`) must find nothing left.

**An administrator who prepares an account by hand** must confirm it, invite it, or give it a key in its user or app
metadata; then it stays. An account made by hand and left like an unfinished sign-up is deleted like one.

All four functions run with `row_security = off`: a read that row security would filter is then an error (counted as
a failure), never an answer from rows the function could not see. Nothing relies on the role bypassing row security.

**Which accounts a run looks at.** At most 50 deleted a run. A run takes the next 500 candidates by `created_at` after
the time where the run before stopped, and every other candidate with the same `created_at` as the last of those 500,
so a group of accounts made at the same moment is never split; once it reached the end, it starts again at the
oldest. Its place in the list (`private.unfinished_accounts_cursor.after_created`) is a time only, never an account's
id:

- when a run went through all of them, the last time;
- when it stopped at its limit of deletions, the time before the group it stopped in, so that group is looked at
  again whole next time.

So no account is skipped, and every run either deletes its limit or moves on: it never stays in one place. At 50 an
hour, up to 1,200 go a day.

**How it deletes, and why a plain delete in `auth.users` is right here.** The account deletion in the app takes the
person's content out (0085's steps), runs 0085's last check, and then asks Supabase Auth to delete the sign-in. Auth's
admin delete runs one transaction: an audit-log entry, then a plain `DELETE` of the `auth.users` row. The identities,
sessions and one-time tokens go by their foreign keys, and so does everything of ours that belongs to the person
alone: the profile, by `on delete cascade`. An unfinished account has no content to take out, which is the condition.
It also has no file in Storage, which is also the condition. So Storage's refusal to delete a user who owns files
cannot occur, and no file is left without an owner.

What remains of the route is the lease, the last check and the delete. The job does exactly those, per account, in
one sub-transaction of its own (an account that fails, also in the first look, is undone alone and counted):

1. A first look, without any lock.
2. It locks the person's `auth.users` row and their profile row, both without waiting. An account being confirmed or
   signed in right now, or with a row being added that points at it (a friend request to it, for example), is busy
   this run. While both are locked nothing new can point at them; whatever began to before has to finish first, or
   waits until the job ends and then finds them gone.
3. It takes their deletion lock without waiting, and checks every condition again. An account kept or busy here is let
   go at once (its sub-transaction is undone), so Auth never waits for the rest of the run.
4. It takes 0085's lease, so every later write of the person's is refused.
5. It runs 0085's last check.
6. It runs the same `DELETE` that Auth runs.

Only Auth's audit-log entry is not written. Calling Auth's admin API from the database instead would need the service
role's key stored in the database and outgoing HTTP (`pg_net`): a secret and a network path the database does not have
now, for no difference in what is deleted.

**What System health sees.** pg_cron records only whether a job's statement finished, and the purge finishes also
when one account failed. So each run writes its counts to `private.unfinished_accounts_runs`: examined, deleted, kept,
busy, failed, whether it stopped at the accounts it may delete (`at_limit`) or went through the 500 it may look at with
more after them (`at_budget`), when the account that may go and was found first became so (`oldest_may_go`, 7 days
after its last code), and per SQLSTATE how many failed, for example `{"55P03": 1}`. Rows are kept 30 days. Only the
code is kept, never the error's message, which can name a person. `unfinished-accounts-check` answers whether the purge
is switched on, both limits' counts over the last 24 runs, and how many hours ago the oldest account that may go became
so. It fails, with counts and SQLSTATEs only:

- when a run of the last 24 hours had a failure. Not only the newest run: with more than 500 candidates the account
  that fails comes round only every few runs, and a check of the newest run alone would pass in between. So after a
  failure the check stays failed for 24 hours, also when it was mended at once;
- when the purge is switched on and no run was recorded in the last 2 hours (from the switch-on until the first run).
  A run that is cancelled (a statement timeout, for example) or ends in an error is undone whole and writes no counts,
  and pg_cron shows that run of the purge as failed. Run at minute 41 and checked at 51, the newest counts are normally
  10 minutes old; one missed run makes them 70 minutes old, two in a row 130, and then the check fails too;
- when accounts wait too long: the last 24 runs (about a day) all stopped at a limit, either one, and the oldest
  account that may go, found by the newest run, became so more than 24 hours ago. This compares times; the hours are
  rounded only to be shown. Many accounts that stay make every run stop at its 500 without anyone waiting: that alone
  does not fail.

The check job is in the health catalogue (`server/health/catalogue.ts`): a failed or overdue one shows on System ›
Health. The purge job is not, because no migration schedules it; its own failed runs show in pg_cron's history (step
C) and, through its counts, in the check.

**Order.** The content needs nothing of 0088 to 0092. It still comes after them, by its version: `db push` applies
versions in order and does not apply a version older than the newest one applied without `--include-all`. So 0093 is
applied when 0092 is (`migration list` shows `20270111000092` applied). If it must go sooner, it needs a version below
the first one not yet applied, which it can still get: it is applied nowhere. The order, each step with the owner's go:

1. the checks below, on staging and on production, all read-only;
2. 0093 on staging, its checks, then on production, its checks (step A). Nothing is deleted;
3. the counts compared, then the purge switched on, staging first (step B);
4. on production, runs of the job measured: succeeded, no failure counted, the check job passing, and the first
   backlog gone (step C);
5. the pull request merged: the privacy text goes live, and only then (step D).

**Before you start: STOP checks, read-only, on each target.** The pull request is approved, and a recent production
backup has been checked (`BACKUP-RECOVERY.md`). `pnpm exec supabase migration list --linked` shows `20270111000092` as
the last version applied remotely. **Anything else, or any answer below that is not as written: STOP.** No query here
shows an id or an address.

In the Supabase dashboard, Authentication › Sign In / Providers › Email: the e-mail OTP expiry is at most 86400
seconds.

```sql
-- one row, all t: the role that applies migrations (and runs pg_cron's jobs) may lock and delete a sign-in, and read
-- what the rule reads
select has_table_privilege('auth.users', 'delete')       as may_delete,
       has_table_privilege('auth.users', 'update')       as may_lock,
       has_table_privilege('auth.users', 'select')       as reads_users,
       has_table_privilege('auth.identities', 'select')  as reads_identities,
       has_table_privilege('auth.sessions', 'select')    as reads_sessions,
       has_table_privilege('storage.objects', 'select')  as reads_files,
       has_table_privilege('public.profiles', 'select')  as reads_profiles;
-- one row, all f: row security does not filter what this role reads there (t anywhere: STOP; the functions would
-- fail on every account, as they refuse to read what row security would hide)
select row_security_active('auth.users')       as users,
       row_security_active('auth.identities')  as identities,
       row_security_active('auth.sessions')    as sessions,
       row_security_active('storage.objects')  as files,
       row_security_active('public.profiles')  as profiles;
-- 24: every column of auth.users the rule reads is there
select count(*) from pg_attribute
 where attrelid = 'auth.users'::regclass and attnum > 0 and not attisdropped
   and attname in ('email', 'email_confirmed_at', 'phone_confirmed_at', 'confirmed_at', 'last_sign_in_at', 'invited_at',
                   'created_at', 'updated_at', 'confirmation_sent_at', 'recovery_sent_at', 'email_change',
                   'email_change_sent_at', 'reauthentication_sent_at', 'phone', 'phone_change', 'raw_app_meta_data',
                   'raw_user_meta_data', 'is_anonymous', 'is_sso_user', 'deleted_at', 'banned_until', 'role', 'aud',
                   'is_super_admin');
-- no rows: every foreign key of Auth's own tables to auth.users deletes with it, so a delete takes what Auth's would
select c.conrelid::regclass as auth_table, c.confdeltype from pg_constraint c
  join pg_class t on t.oid = c.conrelid join pg_namespace n on n.oid = t.relnamespace
 where c.contype = 'f' and c.confrelid = 'auth.users'::regclass and n.nspname = 'auth' and c.confdeltype <> 'c';
-- write it down: the foreign keys to a person outside Auth's own tables, by what a delete does to them (c cascade,
-- n set null, a no action, r restrict, d set default). Any row of one of these tables keeps the account anyway
-- ('data'); a/r would only make a deletion fail, and be counted
select c.confdeltype, count(*) from pg_constraint c
  join pg_class t on t.oid = c.conrelid join pg_namespace n on n.oid = t.relnamespace
 where c.contype = 'f' and c.confrelid in ('auth.users'::regclass, 'public.profiles'::regclass) and n.nspname <> 'auth'
 group by 1 order by 1;
-- two rows: owner uuid and name text, the columns of Storage's objects the rule reads by name
select attname, format_type(atttypid, atttypmod) from pg_attribute
 where attrelid = 'storage.objects'::regclass and attname in ('owner', 'name') and attnum > 0 and not attisdropped
 order by attname;
-- no rows: every table that points at a person (outside Auth's own) can be read by the role that will run the job
select distinct c.conrelid::regclass as unreadable from pg_constraint c
  join pg_class t on t.oid = c.conrelid join pg_namespace n on n.oid = t.relnamespace
 where c.contype = 'f' and c.confrelid in ('auth.users'::regclass, 'public.profiles'::regclass)
   and n.nspname <> 'auth' and not has_table_privilege(c.conrelid, 'select');
-- write it down: the "use counts", the accounts that ever confirmed or signed in, the households and their members.
-- An unfinished account has none of them, so the job can never lower them (steps B and C compare them again)
select (select count(*) from auth.users where email_confirmed_at is not null or last_sign_in_at is not null) as ever_used,
       (select count(*) from public.households)        as households,
       (select count(*) from public.household_members) as members;
-- write it down: the entries of Auth's own audit log. Whether Auth writes this table depends on a hosted setting; count
-- again after the first run (step C, and "Known and accepted" below)
select count(*) from auth.audit_log_entries;
```

0093 checks the columns, rights and readable tables itself when it is applied, and stops with nothing applied when one
is missing; these queries show it beforehand, read-only.

**How many accounts would go at first, and why each other one stays, by reason** (no id, no address). This is the rule
of 0093 as one read-only query, written apart from the function; the database test keeps the two equal. It reads every
account never confirmed and never signed in, and every table that points at a person, so run it at a quiet moment:

```sql
begin transaction read only;
with fk as (
  select c.conrelid::regclass::text as rel, a.attname as col
    from pg_constraint c
    join pg_class t on t.oid = c.conrelid
    join pg_namespace n on n.oid = t.relnamespace
    cross join lateral unnest(c.conkey, c.confkey) as k(own, ref)
    join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.own
    join pg_attribute fa on fa.attrelid = c.confrelid and fa.attnum = k.ref
   where c.contype = 'f' and c.confrelid in ('auth.users'::regclass, 'public.profiles'::regclass)
     and fa.attname = 'id' and n.nspname <> 'auth'
     and c.conrelid not in ('public.profiles'::regclass, 'private.account_deletions'::regclass)
), reasons as (
  select case
    when coalesce(btrim(u.email), '') = '' then 'no_email'
    when u.phone_confirmed_at is not null or u.confirmed_at is not null then 'confirmed'
    when u.invited_at is not null then 'invited'
    when coalesce(u.is_anonymous, false) or coalesce(u.is_sso_user, false) or u.deleted_at is not null then 'other_kind'
    when u.created_at is null then 'no_created_at'
    when not coalesce(private.is_signup_allowed(u.email), false) then 'signup_closed'
    when u.banned_until is not null or u.role is distinct from 'authenticated' or u.aud is distinct from 'authenticated'
         or coalesce(u.is_super_admin, false)
      then 'admin_state'
    when u.raw_app_meta_data is distinct from '{"provider": "email", "providers": ["email"]}'::jsonb then 'app_metadata'
    when u.confirmation_sent_at is null then 'no_code_sent'
    when jsonb_typeof(coalesce(u.raw_user_meta_data, '{}'::jsonb)) <> 'object'
         or exists (select 1 from jsonb_each(case when jsonb_typeof(u.raw_user_meta_data) = 'object'
                                                  then u.raw_user_meta_data else '{}'::jsonb end) e
                     where not coalesce((e.key = 'sub' and e.value = to_jsonb(u.id::text))
                                        or (e.key = 'email' and lower(e.value #>> '{}') = lower(u.email))
                                        or (e.key in ('email_verified', 'phone_verified') and e.value = 'false'::jsonb),
                                        false))
      then 'metadata'
    when coalesce(u.email_change, '') <> '' or u.email_change_sent_at is not null then 'email_change'
    when coalesce(u.phone, '') <> '' or coalesce(u.phone_change, '') <> '' then 'phone'
    when coalesce(greatest(u.created_at, u.updated_at, u.confirmation_sent_at, u.recovery_sent_at,
                           u.email_change_sent_at, u.reauthentication_sent_at), now()) > now() - interval '7 days'
      then 'recent'
    when exists (select 1 from auth.identities i where i.user_id = u.id and i.provider is distinct from 'email')
      then 'provider'
    when not exists (select 1 from auth.identities i where i.user_id = u.id and i.provider = 'email')
      then 'no_identity'
    when exists (select 1 from auth.sessions s where s.user_id = u.id) then 'session'
    when not exists (select 1 from public.profiles p where p.id = u.id) then 'no_profile'
    when exists (select 1 from public.profiles p cross join lateral to_jsonb(p) pj
                  where p.id = u.id
                    and ((pj -> 'updated_at') is distinct from (pj -> 'created_at')
                         or coalesce(pj ->> 'locale', 'en') <> 'en'
                         or ((pj ->> 'display_name') is not null
                             and (pj ->> 'display_name') is distinct from
                                 nullif(btrim(coalesce(u.raw_user_meta_data ->> 'display_name', '')), ''))
                         or exists (select 1 from jsonb_each(pj - array['id', 'display_name', 'locale', 'friend_code',
                                                                        'created_at', 'updated_at']) e
                                     where e.value <> 'null'::jsonb))) then 'profile'
    when exists (select 1 from storage.objects o
                  where o.owner = u.id or o.name like u.id::text || '/%' or to_jsonb(o) ->> 'owner_id' = u.id::text)
      then 'files'
    when exists (select 1 from fk
                  where (xpath('/row/e/text()', query_to_xml(
                           format('select exists (select 1 from %s x where x.%I = %L) as e', fk.rel, fk.col, u.id),
                           false, true, '')))[1]::text = 'true') then 'data'
    else 'would_go' end as reason
  from auth.users u
  where u.email_confirmed_at is null and u.last_sign_in_at is null)
select reason, count(*) from reasons group by reason order by reason;
rollback;
```

Write every row down. The `would_go` row is the first backlog. **STOP, until the owner has looked, on anything that is
not explained:**

- `would_go` far above what `/admin` led you to expect;
- `no_code_sent` (made by an administrator, or another way than a code): expected 0 or the accounts you know were made
  by hand;
- `admin_state` (a ban, another role or audience, super admin) and `app_metadata` (other app metadata): expected 0, or
  the accounts you know an administrator changed, and the Apple and Google sign-ins that never finished;
- `metadata` (user metadata our sign-up does not write): expected 0 or explained;
- `no_created_at`: Auth always records when it made an account, so expected 0;
- `signup_closed`: 0 while the sign-up list is empty (open sign-up); while it is in use, the unfinished accounts of
  addresses not on it;
- `email_change` and `phone`: CELLR offers neither a change of address before sign-in nor a phone sign-in, so expected
  0;
- `provider` and `no_identity` (an identity that is not the expected one): expected 0, or the Apple and Google
  sign-ins that never finished;
- `profile` (a profile filled in) and `no_profile`: an account that never signed in cannot fill a profile, so expected
  0 or explained;
- any reason not in the list above.

**Step A. Apply 0093, staging first, then production,** from a checkout of the pull request's head, as in §2, **and
only from a head that has `main` with 0088 to 0092 merged in** (`supabase/migrations/` holds every version the target
has applied). From a head without them `db push` stops on a version that is applied remotely and missing locally, and
suggests `migration repair`: **never run `migration repair` for this**; it would make the history say something that is
not true. Merge `main` into the pull request once 0088 to 0092 are released, and start from that head. Then:
`migration list`, `db push --linked --dry-run --skip-vault` (exactly `20270112000093_unfinished_accounts_purge.sql`),
`db push --linked --skip-vault`, then `migration list` again. 0093 bounds itself: a lock it cannot have within 5 s, or
a statement over 60 s, stops it with nothing applied. It also stops by itself, with nothing applied, when a column or
a right from the checks above is missing. It deletes nothing. Then, read-only:

```sql
-- one row: unfinished-accounts-check '51 * * * *', active = t, with the command
-- 'select private.unfinished_accounts_check()'. No unfinished-accounts-purge row: the purge is not scheduled
select jobid, username, jobname, schedule, active, command from cron.job
 where jobname in ('unfinished-accounts-purge', 'unfinished-accounts-check') order by jobname;
-- four rows, each f, f, f: no client role and not the server may run any of it
select p.oid::regprocedure,
       has_function_privilege('anon', p.oid, 'execute')          as visitor,
       has_function_privilege('authenticated', p.oid, 'execute') as signed_in,
       has_function_privilege('service_role', p.oid, 'execute')  as server
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'private'
   and p.proname in ('unfinished_account_reason', 'unfinished_accounts_report', 'unfinished_accounts_purge',
                     'unfinished_accounts_check');
-- no rows: 0093 put no trigger on auth.users, and no foreign key to it
select g.tgname from pg_trigger g join pg_proc p on p.oid = g.tgfoid
 where g.tgrelid = 'auth.users'::regclass and p.proname like 'unfinished%'
union all
select c.conname from pg_constraint c
 where c.contype = 'f' and c.confrelid = 'auth.users'::regclass and c.conrelid::regclass::text like 'private.unfinished%';
-- t: the purge is switched off, with no place in the list: exactly one row of the switch, switched_on and
-- after_created both null. (Never call the purge itself to see this: it locks, and where it is on, it deletes.)
select count(*) = 1 and bool_and(switched_on is null and after_created is null) as off
  from private.unfinished_accounts_cursor;
-- {"runs": 0, "switched_on": false}
select private.unfinished_accounts_check();
-- the counts by reason, now from the function itself
select private.unfinished_accounts_report();
```

**Step B. Compare the counts, then switch the purge on,** staging first, then production, each with the owner's go.
Run all of these in **one transaction that sees one moment**, and write every answer down:

```sql
begin transaction isolation level repeatable read read only;
-- 1. the function's counts
select private.unfinished_accounts_report();
-- 2. here the runbook query above, without its own begin and rollback (written apart from the function)
-- 3. an independent count of everything the rule looks at: the same total as the report's would_go plus all its kept
--    (signed_in is never among them)
select count(*) from auth.users where email_confirmed_at is null and last_sign_in_at is null;
-- 4. an upper bound of would_go: never confirmed, never signed in, not invited, a code sent, and made and last mailed
--    more than 7 days ago
select count(*) from auth.users
 where email_confirmed_at is null and phone_confirmed_at is null and last_sign_in_at is null and invited_at is null
   and confirmation_sent_at < now() - interval '7 days' and created_at < now() - interval '7 days';
-- 5. signs of use that the rule does not read, among the accounts that would go: every column but would_go is 0
with go as (
  select u.* from auth.users u
   where u.email_confirmed_at is null and u.last_sign_in_at is null and private.unfinished_account_reason(u.id) is null)
select count(*) as would_go,
       count(*) filter (where exists (select 1 from auth.refresh_tokens t where t.user_id::text = go.id::text))
         as refresh_token,
       count(*) filter (where exists (select 1 from auth.mfa_factors f where f.user_id = go.id)) as mfa_factor,
       count(*) filter (where exists (select 1 from public.household_members m where m.user_id = go.id))
         as household_member,
       count(*) filter (where greatest(go.created_at, go.confirmation_sent_at, go.recovery_sent_at,
                                       go.email_change_sent_at, go.reauthentication_sent_at)
                              > now() - interval '7 days') as made_or_mailed_within_7_days
  from go;
-- 6. the use counts (as before step A): ever-used accounts, households, members
select (select count(*) from auth.users where email_confirmed_at is not null or last_sign_in_at is not null) as ever_used,
       (select count(*) from public.households)        as households,
       (select count(*) from public.household_members) as members;
rollback;
```

**Compare:**

- the report's `would_go` and every kept reason equal the runbook query's rows, one for one;
- the report's total (`would_go` plus the sum of `kept`) equals count 3;
- `would_go` is at most the upper bound (4), and equals `would_go` of 5;
- in 5, `refresh_token`, `mfa_factor`, `household_member` and `made_or_mailed_within_7_days` are all 0;
- the use counts (6) did not drop since before step A, other than by people deleting their own account or leaving a
  household in the app.

Any difference, a sign in 5 above 0, or an unexplained reason (the STOP list above): STOP; the purge stays off.

Before switching on, two read-only settings, because the run's own statement timeout of 10 minutes applies only when
pg_cron runs its jobs over a connection of their own, on PostgreSQL 13 or later (there each statement of the job's
command has its own timeout, and the session ends with the run). With background workers the run is held to the
default timeout instead; when it hits that, it is undone whole and shows as failed. Anything else: STOP.

```sql
-- 13 or higher
show server_version;
-- off
show cron.use_background_workers;
```

When all agree, switch it on, one statement: it records the switch-on (the check counts its 2 hours from there) and
schedules the purge every hour at minute 41, each run with a statement timeout of 10 minutes of its own (a run lasts
seconds).

```sql
with go as (update private.unfinished_accounts_cursor set switched_on = now() where one returning 1)
select cron.schedule('unfinished-accounts-purge', '41 * * * *',
                     'set statement_timeout = ''10min''; select private.unfinished_accounts_purge()') from go;
```

Then `select jobname, schedule, active, command from cron.job where jobname like 'unfinished-accounts-%';` shows both
jobs, the purge with exactly that command, and `select private.unfinished_accounts_check();` answers
`"switched_on": true`. Switch on just after minute 41, so that the first run is an hour away and the checks of step C
start from a quiet moment.

**The stop rule, from step B on.** Switch the purge off at once (below, "Switching it off"), then tell the owner and
look, when any of these holds:

- failures that repeat (in two runs or more), or any failure with a SQLSTATE other than 55P03 (a lock not had within
  2 s), 40P01 (a deadlock) or 57014 (a statement cancelled). A single failure with one of those three is passing
  contention: **look first** (the counts and the busy accounts of the next run) and tell the owner; switch off only
  when it comes back or the cause is not plain. The check job fails for 24 hours after any failure either way;
- a run of the purge that pg_cron shows as failed (`cron.job_run_details`, below): a cancelled or failed run leaves no
  row of counts, so only pg_cron's history shows it;
- a use count (ever-used accounts, households, members; written down in the checks above) dropped, other than by
  people deleting their own account or leaving a household in the app at that moment;
- `would_go` of `private.unfinished_accounts_report()` differs from `would_go` of the runbook query, run at the same
  moment (accounts whose 7 days end in between aside: run both again).

**Step C. Measured runs, and the backlog.** Before the merge, on production, the gate answers `t`:

```sql
-- t or f: the newest run of both jobs (by run id) succeeded, in the last 2 hours, with their commands on this
-- database; the purge's counts show a run in the last 2 hours and no failure in the last 24; and the backlog is gone
-- (would_go 0; reads every account never confirmed and never signed in, so run it at a quiet moment)
select count(*) = 4 and bool_and(ok) as ready from (
  select coalesce((select d.status = 'succeeded' and d.start_time > now() - interval '2 hours'
                          and d.command = j.command and d.database = current_database()
                     from cron.job_run_details d where d.jobid = j.jobid order by d.runid desc limit 1), false) as ok
    from cron.job j where j.jobname in ('unfinished-accounts-purge', 'unfinished-accounts-check')
  union all
  select coalesce((select sum(x.failed) = 0 and max(x.ran_at) > now() - interval '2 hours'
                     from private.unfinished_accounts_runs x where x.ran_at > now() - interval '24 hours'
                   having count(*) > 0), false)
  union all
  select (private.unfinished_accounts_report() ->> 'would_go')::int = 0) y;
-- the purge's newest runs, counts and SQLSTATEs only
select ran_at, examined, deleted, kept, busy, failed, failed_states, at_limit, at_budget, oldest_may_go
  from private.unfinished_accounts_runs order by id desc limit 5;
-- pg_cron's own history of both jobs (a cancelled or failed run of the purge shows here, and nowhere else)
select j.jobname, d.status, d.start_time, d.end_time from cron.job_run_details d join cron.job j on j.jobid = d.jobid
 where j.jobname like 'unfinished-accounts-%' order by d.runid desc limit 10;
```

The gate's last part is `f` also when an account's 7 days ended since the last run: ask it again after the next run.
With more than 50 in `would_go`, the first runs take an hour each per 50. The owner may run the job by hand, with a go
for that: `select private.unfinished_accounts_purge();`. It answers
`{"examined": n, "deleted": n, "kept": n, "busy": n, "failed": n, "at_limit": …, "at_budget": …, "failed_states": {…},
"oldest_may_go_hours": n}`, or `{"running": true}` when the scheduled run is under way at that moment. **A manual
catch-up is done when `select private.unfinished_accounts_report();` shows `"would_go": 0`**, not when one run deletes
nothing: a run looks at 500 candidates at a time, so a run that deleted nothing may only have looked at accounts that
stay. Look at pg_cron's history too: a run cancelled by a timeout leaves no counts. `failed` above 0: the stop rule
applies (`kept` and `busy` are fine; they are looked at again in a later run). After the first run that deleted
anything:

- the use counts (ever-used accounts, households, members; written down before step A and in step B) did not drop,
  other than by people deleting their own account or leaving a household in the app at that moment; **otherwise the
  stop rule applies**;
- count Auth's audit log again (`select count(*) from auth.audit_log_entries;`, written down before step A). 0 both
  times: Auth does not write it on this target. Above 0: Auth writes it; tell the owner, no need to switch off.

**Step D. Merge the pull request** (Vercel deploys it), only when the gate of step C answers `t` on production: the
privacy page's new line goes live and is true from then on. Its "last changed" date is the date of the text in
`features/legal/body.ts`: set it to the day of the merge if that is later.

**The day after.** On production, read-only:

- the gate above answers `t`, and System › Health shows the check job healthy;
- `select private.unfinished_accounts_report();` shows `would_go` 0, or only the accounts whose 7 days ended since the
  last run;
- the purge's counts of the day: `select sum(deleted), sum(failed), count(*) from private.unfinished_accounts_runs where
ran_at > now() - interval '1 day';` show no failure and about 24 runs, and pg_cron's history shows no failed run;
- the use counts (the query of the checks before step A) did not drop, other than by people deleting their own account
  or leaving a household in the app.

**Switching it off,** with the owner's go, in this order. First clear the switch and its place in the list: from then
on the purge does nothing, also when pg_cron or someone starts it, and keeps no time of any account. A run under way
holds that row, so the statement waits until the run has ended (seconds). Then unschedule it, and read both back:

```sql
update private.unfinished_accounts_cursor set switched_on = null, after_created = null where one;
-- by its id, so that it answers no row instead of an error when the job is absent (an error in a block pasted as one
-- would undo the update above)
select cron.unschedule(jobid) from cron.job where jobname = 'unfinished-accounts-purge';
-- t: one row, switched off, no place in the list
select count(*) = 1 and bool_and(switched_on is null and after_created is null) as off
  from private.unfinished_accounts_cursor;
-- 0: the purge is not scheduled
select count(*) from cron.job where jobname = 'unfinished-accounts-purge';
```

The check job may stay: switched off, it fails only on failures of the last 24 hours. For a full rollback unschedule it
too: `select cron.unschedule(jobid) from cron.job where jobname = 'unfinished-accounts-check';`. Once the privacy page says unfinished accounts go (step
D), it then promises what does not happen, so the text goes back in the same hour, through a pull request. Removing
the functions and the two tables is a later forward migration. An account deleted by the job does not come back; only
a backup has it, and it held nothing but the address. Whoever owned the address can ask for a code again, which makes a
new account. While the sign-up list is not empty, that address must be on it.

**After any restore from a backup** (`BACKUP-RECOVERY.md`), on the restored database, before anything else, read the
switch and pg_cron's jobs:

```sql
select count(*), bool_and(switched_on is null) as off, bool_and(after_created is null) as no_place
  from private.unfinished_accounts_cursor;
select jobname, schedule, active, command from cron.job where jobname like 'unfinished-accounts-%';
```

- **Our logical restore** (`BACKUP-RECOVERY.md` §6.6): `platform-objects.sql` leaves the purge's job out and switches
  the purge off inside the restore's transaction, also for a backup taken while it was on (the backup round trip in CI
  checks exactly that). So `off` and `no_place` are t and there is no purge job. It stays off; switch it on again only
  after step B on the restored data, whose counts are not the ones compared before.
- **A restore that Supabase runs** (a daily backup, PITR, a restore to a new project): we do not control it. The
  database comes back as at the backup's moment, the switch and pg_cron's job included. If the purge was on at that
  moment, **it may run at the next minute 41 before anyone can stop it.** Switch it off as soon as you can (above).
  Then compare, and claim no more than this:
  - the runs written since the restore, with pg_cron's history of them (step C's queries, from the restore's time on):
    how many each deleted, kept and failed. Each account they deleted met the rule on the restored data, as in any run;
    which accounts went is recorded nowhere;
  - the use counts (the query of the checks before step A): the job cannot lower them, as an unfinished account has
    none; compare them with numbers written down before the restore, if there are any.

  Then step B again, before switching it on.

- After either: a switch without a job, or a job while the switch is off: switch it off fully all the same, then step
  B again.

**If step A aborts.** `db push` applies the file with its history row in one transaction: nothing of 0093 is applied.
`auth.users has no column(s) …` or `the role applying this … may not …`: Supabase Auth or its rights differ from what
0093 was tested against. STOP and do not work around it. `canceling statement due to lock timeout` or `… statement
timeout`: something held a table it needs, or the target was slow; rerun at a quiet moment.

**Known and accepted, not changed here.**

- Auth's own audit log (`auth.audit_log_entries`) gets no entry for an account the job deletes; the job's counts are
  the record. Whether Auth writes that table depends on a hosted setting; the runbook counts it before step A and
  after the first run (step C). Nothing here deletes from it.
- Someone who asks for a new code at the very moment of the run. When Auth records the new code before the job's
  second look, the account is `recent` and stays. When Auth holds the account's row at that moment, the account is busy
  and looked at again in a later run, and is then `recent`. When the job holds the row first, Auth waits for it and
  then finds the account gone: the code that was mailed, if any, does not work, and asking again makes a new account.
  Nothing is lost: the account held nothing, which was the condition.
- How an account came to be is not part of the rule. An account an administrator made and never confirmed, invited or
  marked (a key in its user or app metadata), that got a code (made with one, by a sign-up link through the admin API,
  `generateLink`, or because someone asked for a code for its address later) and that holds nothing, is deleted like
  an unfinished sign-up. Nothing is lost; to keep such an account, prepare it as said above.
- An account invited through Supabase Auth that never accepted, one an administrator made without a code ever being
  sent, or one with any administrative state, is never deleted by the job.
- Someone who enters a code at the moment the job deletes their account: the job skips an account whose sign-in Auth
  holds; when Auth comes just after, it waits for the job, then finds no account, and they ask for a code again,
  which makes a new one. Their code was at least 7 days old, and a code is valid at most a day, so it had expired
  anyway.
- A friend request to such an account keeps it for ever (`data`), like any row that points at it.
- A profile updated by a migration (a backfill) counts as touched, and its account is kept. In doubt, kept.
- A display name in user metadata keeps the account (`metadata`). Our sign-up writes none; this replaces the earlier
  ruling that a display name typed at sign-up keeps nothing.
- A run can look at more than 500 candidates: the rest of the group of accounts made at the same moment as its 500th.
  Accounts are made one by one, so such a group is small; a very large one (a bulk import in one transaction) makes
  that run longer, never wrong. If it makes every run hit its 10 minutes, the sign is pg_cron's history showing the
  purge's runs failed with a statement timeout, and then the check failing as stale: switch it off (stop rule), count
  the group (`select created_at, count(*) from auth.users where email_confirmed_at is null and last_sign_in_at is null
group by 1 having count(*) > 500;`), and tell the owner. Getting past it needs the purge switched on for a while
  **without its schedule**, which the owner approves separately, at a quiet moment, in one session:
  `update private.unfinished_accounts_cursor set switched_on = now() where one;`, then
  `set statement_timeout = '60min'; select private.unfinished_accounts_purge(200);`, again until a run answers
  `"at_budget": false` and `"at_limit": false` or its cursor (`after_created`) is past the group's time, then switch it
  off again (above) or, with the owner's go, on with its schedule (step B). A group of accounts that stay comes back
  each time the list starts again at the oldest: then the fix is a new migration, not more runs.
- An account whose address may not sign up now (`signup_closed`) stays as long as sign-up is limited to a list
  without it.
- Sign-up closed to an address between the job's last look at an account and its delete: the account goes. Accepted
  as a product ruling (no table lock for it): an unfinished account holds nothing, and closing sign-up is about new
  people not coming in.
- A file in Storage whose path names the person in a folder of another form, or whose owner is someone else, is not
  seen. Every upload of the apps lies in a folder named after the person or their household, and an unfinished
  account cannot upload anything: it never had a session. (The profile photo window of 0089, an upload during an
  account deletion, cannot open here for the same reason, and any entry on the clean-up list keeps the account.)

## 3. Production inventory (verified read-only, 2026-11-02; re-verified 2026-11-17 and 2026-11-18)

Production (the project listed as protected in `scripts/storage-backup/src/config.ts`) was built up to 0036 by pasting every migration into the
SQL Editor. 0037–0046 were the first migrations it got through `db push`. Its schema was compared with the repository
object by object, read-only, each time:

| Date       | History                     | Compared with        | Result                                                            |
| ---------- | --------------------------- | -------------------- | ----------------------------------------------------------------- |
| 2026-11-02 | none                        | the repository, 0036 | 380 object groups identical, 13 explained deviations, no drift    |
| 2026-11-17 | 0001–0036 (bootstrap, §4)   | the repository, 0036 | the same 380 identical, the 13 deviations at their pinned hashes  |
| 2026-11-18 | **0001–0046**, the 46 files | the repository, 0046 | **473 identical, the same 13 at their pinned hashes: equivalent** |

The comparison covers:

- tables, columns, defaults, identity, RLS flags and grants, column grants;
- constraints, indexes and triggers (also on `auth.users`);
- functions: source, signature, security, `search_path` and grants;
- RLS policies (also on `storage.objects`), storage buckets, enum types, extensions, default privileges and the pg_cron
  job.

Tools: `scripts/migration-audit/` (fingerprint, comparison, per-migration inventory). The fingerprint of 2026-11-02 is
`production-fingerprint-2026-11-02.txt`; the accepted deviations are in `production-accepted.txt`. On 2026-11-18
`fingerprint.sql` was run through the Supabase MCP (one `SELECT`) and its 486 lines compared with
`compare.sh --target-file`, which builds the reference from the 46 migrations.

**Result on 2026-11-18: 473 object groups identical to the repository at 0046, 13 explained deviations, no drift.**
None of the 13 belongs to 0037–0046.

| Migration                 | Production                                                                                                                                                                         |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `0001` foundation         | applied (only host-level differences: default privileges, `extensions` schema grants)                                                                                              |
| `0002`–`0012`             | applied, every object identical                                                                                                                                                    |
| `0013` push reminders     | **never run**; its objects were created by repair `0036` and are identical (tables, policies, grants)                                                                              |
| `0014`–`0019`             | applied, every object identical                                                                                                                                                    |
| `0020` beta feedback      | applied; `admin_beta_feedback` was reformatted on paste (same code, checked token by token)                                                                                        |
| `0021` recognition cache  | applied; `admin_recognition_cache` and `recall_confirmed_scan` were reformatted on paste (same code)                                                                               |
| `0022`–`0023`             | applied, every object identical                                                                                                                                                    |
| `0024` catalogue learning | applied; the pg_cron job `catalog-scan-reads-purge` (every 15 minutes) is present and active                                                                                       |
| `0025`–`0027`             | applied, every object identical                                                                                                                                                    |
| `0028` bottle library     | its **first** version was run, then repair `0032`. Final state identical, except one leftover unused overload `admin_wine_visuals(text, text, int)` (0032 keeps it on purpose)     |
| `0029`–`0031`, `0033`     | applied, every object identical                                                                                                                                                    |
| `0032` repair             | applied; its definitions match                                                                                                                                                     |
| `0034` admin workflow     | its **earlier** version was run, then repair `0035`. Final state identical                                                                                                         |
| `0035`, `0036` repairs    | applied; their definitions match                                                                                                                                                   |
| `0037`–`0042`             | applied by `db push`, the first release with a history (Wine Intelligence, `RELEASE_RUNBOOK_0042.md`); every object identical                                                      |
| `0043`–`0045`             | applied by `db push` on 2026-11-18 (Smart Cellar 3D 1B); every object identical. Depth placement off; `bottles_slot_unique` kept (gated drop not run)                              |
| `0046` sommelier          | applied by `db push` on 2026-11-18 together with 0043–0045; every object identical; the pg_cron job `sommelier-conversations-purge` (hourly at :41) is active; first run succeeded |

Deviations that are not migrations' doing:

- On 2026-11-02, 143 of 149 function bodies were stored with CRLF line ends (pasting); the code is the same.
  Functions that 0037–0046 created or replaced came through `db push` and have none: on 2026-11-18, 141 of 192.
- Hosted Supabase platform objects: the `ensure_rls` event trigger and its function `public.rls_auto_enable`, `anon`
  USAGE on the `extensions` schema, explicit default privileges, and pg_cron installed in `pg_catalog`.

## 4. Bootstrapping production's migration history (DONE: 0001–0036 recorded, verified 2026-11-17)

> **⛔ DONE. DO NOT RUN THE COMMANDS IN THIS SECTION AGAIN.** The bootstrap recorded 0001–0036 (verified 2026-11-17);
> 0037–0046 were then applied properly by `db push`, so production's history holds 0001–0046 (see the notice at the
> top). This section is kept as the record of what was rehearsed and of the order of the steps (backup, read-only
> preflight, record, verify, rollback). Its step 3 and step 5 commands take their list of versions from the files in
> `supabase/migrations`. Run now, step 3 would record every migration merged after 0046 as applied without running it,
> and step 5 would revert **all 46** history rows (and any later one), after which `db push` would try to run
> everything again from 0001.

Recording the 36 migrations as applied **changes only the history table**, never the schema or data. It was rehearsed
end to end on a throwaway database built the way production was (`bash scripts/migration-audit/rehearse-bootstrap.sh`):

- **The production-like build:** CRLF paste, `0013` skipped, the first `0028` and `0034` followed by their repairs.
- **Preflight:** `equivalent`. Before the bootstrap, `db push --dry-run` would run all 36; after it, "Remote database
  is up to date".
- **Schema:** the fingerprint was unchanged throughout.
- **Rollback:** it returned to 0 history rows.

Do it only with the owner's go-ahead, in one sitting, at a quiet moment.

1. **Backup.** Confirm a recent backup in Supabase → Database → Backups. Optionally keep a schema-only dump too:
   `pnpm exec supabase db dump --linked -f prebootstrap-schema.sql` (read-only). A schema-only dump is a reference,
   not a backup, and neither contains the Storage files: see `BACKUP-RECOVERY.md` §6 and §9.
2. **Preflight (read-only).** Each of these must hold, or stop:

   ```bash
   bash scripts/migration-audit/compare.sh --target "$DATABASE_URL" --accept scripts/migration-audit/production-accepted.txt
   ```

   This must print `RESULT: equivalent`.

   ```bash
   psql "$DATABASE_URL" -Atc "select to_regclass('supabase_migrations.schema_migrations')"
   ```

   This must print an empty line (no history table yet). `pnpm exec supabase migration list --linked` must show 36
   local and 0 remote.

3. **Record the history.** ⛔ **OUTDATED, DO NOT RUN:** when this was written the versions were exactly the 36
   files on `main` (0001–0036). That is no longer true, and this command would record every later migration as
   applied without running it:

   ```bash
   pnpm exec supabase migration repair --linked --status applied $(ls supabase/migrations/*.sql | xargs -n1 basename | cut -c1-14)
   ```

   `20261018000013` is included on purpose. Its objects exist, identical, through `0036`, which the preflight
   verified. If the preflight ever fails for an object of `0013`, leave it out and fix that first (§5).

4. **Verify.**
   - `pnpm exec supabase migration list --linked` shows 36 local = 36 remote.
   - `pnpm exec supabase db push --linked --dry-run` says "Remote database is up to date".
   - `compare.sh` (step 2) is still `equivalent`.
5. **Rollback, if anything looks wrong.** Revert exactly the history entries step 3 recorded, and nothing else. The
   schema was never touched, so there is nothing else to undo. This applies only because step 2 verified the starting
   state: no history at all, 0 remote. ⛔ **OUTDATED, DO NOT RUN** (the same list of files as step 3, so it would
   also revert versions that were applied properly afterwards). As written, it reverted the same 36 versions:

   ```bash
   pnpm exec supabase migration repair --linked --status reverted $(ls supabase/migrations/*.sql | xargs -n1 basename | cut -c1-14)
   ```

   Then check: `pnpm exec supabase migration list --linked` shows 36 local and 0 remote again (the starting state),
   and `compare.sh` (step 2) is still `equivalent`. Leave the `supabase_migrations` schema and its (now empty)
   history table in place: the CLI uses them, and an empty history changes nothing. Never drop that schema or any
   other schema as part of a rollback.

From then on, §2 is the only way migrations reach production.

## 5. Recovery: an environment without (or with a wrong) migration history

Signs:

- `migration list` shows local versions missing on the remote side although their objects exist;
- `db push --dry-run` lists migrations that already ran;
- or there is no `supabase_migrations` schema at all.

1. **Never** run `db push` to "catch up", and never mark a migration applied because one of its objects exists.
2. Compare the schema with the repository, read-only:

   ```bash
   bash scripts/migration-audit/compare.sh --target "$DATABASE_URL"
   ```

   No password at hand? Run `scripts/migration-audit/fingerprint.sql` in the SQL Editor, save the `line` column as a
   file, then run `compare.sh --target-file <file>`.

3. Attribute each difference to its migration: `bash scripts/migration-audit/inventory.sh` lists, per migration, the
   object groups it creates or changes.
4. Per migration:
   - **Every object matches:** it may be recorded as applied (`migration repair --status applied <version>`).
   - **An object differs because it was run in an earlier version:** add a repair migration that re-creates the final
     definitions (like `0032`, `0035`, `0036`), apply it through §2, compare again, then record both.
   - **Its objects are missing:** it was never run. Apply it (or a repair that creates its objects) through §2.
   - **A deviation is harmless and intended** (a platform object, a reformatted body you have checked by hand): add
     it to the accept file with the exact hash and the reason. An accepted hash that changes fails again.
5. Finish with §4's verification: `migration list` matching, `db push --dry-run` "up to date", `compare.sh`
   `equivalent`.

## 6. A new environment (staging, a fresh project)

On an **empty** project the CLI builds everything and records the history at the same time:

```bash
pnpm exec supabase link --project-ref <project-ref>
```

```bash
pnpm exec supabase db push --linked --dry-run
```

The dry run must list all migrations; on an empty project nothing has been recorded yet.

```bash
pnpm exec supabase db push --linked --include-seed
```

If the project already has tables, it is not empty: use §5 instead.

**Checking staging against the repository** (after a §2 release on staging, as on 2026-12-04): `compare.sh` with
`--accept scripts/migration-audit/staging-accepted.txt`, not production's file. Staging was built from the migration
files, so it has none of production's four functions reformatted on paste; it differs only by the nine hosted-platform
objects, pinned there at the hashes production has. The result must be `equivalent`.
