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
>      [`sommelier-v1/RELEASE.md`](sprints/sommelier-v1/RELEASE.md). It ran on 2026-11-18.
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
> | Storage files backup                       | **Not done** for milestone 1: the owner deliberately deferred B1.2–B1.5 on 2026-11-30 (R-BAK-1 decision in [`sprints/ratings/ACTIVATION.md`](sprints/ratings/ACTIVATION.md)); follow-up in issue #161, procedure in [`BACKUP-RECOVERY.md`](BACKUP-RECOVERY.md) §9. Until a verified Storage backup exists the photos are covered by nothing: database backups hold their rows, not the files                                                                                                                                                                                                                                                  |
> | 3D depth placement                         | **Off:** `private.cellar_settings.depth_placement = false` (0043's default). Switching it on takes a new migration, the gated index drop below, and the screens for it, each by owner decision (`smart-cellar-3d/SPRINT-1B-REPORT.md` §9 item 7)                                                                                                                                                                                                                                                                                                                                                                                              |
> | Old unique index on bottles                | **Kept:** `public.bottles_slot_unique` still exists, next to 0043's `bottles_slot_index_unique`. Dropping it is `supabase/gated-migrations/smart_cellar_drop_legacy_slot_index.sql`: only with the owner's separate, explicit approval, as its own PR (the README there). Never by hand                                                                                                                                                                                                                                                                                                                                                       |
> | Feature switches                           | **The migrations switched nothing on.** Wine Intelligence stays behind `CELLR_FEATURES`; Smart Cellar API writes stay closed on Production by code (`CELLR_SMART_CELLAR`, `lib/smart-cellar-gate.ts`); no external source is shown (`search_scope` off, no provider registered). What 0037–0042 and 0046 make live without a switch: below                                                                                                                                                                                                                                                                                                    |
> | Production smoke test                      | **To be confirmed by the owner:** the smoke tests of both runbooks (`RELEASE_RUNBOOK_0042.md` V5, `sommelier-v1/RELEASE.md` step 7).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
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
>   were active on 2026-11-18, and the new job's first run succeeded;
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

**Done:** 0088 is applied on staging and production, and its pull request (#390) is merged. What follows is how.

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
  its maximum price, as before; only its note is guarded. The merge dialog does not say so. (0096, §2q: the wish that stays
  gets that price when it has none.)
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
  price look-up for that wine and year is a new paid look-up. A fix: move or keep them in the merge. (Done in 0096, §2q.)
- **`removeAccountAvatar` (`server/account/content.ts`) has no time budget**, unlike the steps around it. A slow
  Storage can make one request of the deletion run long; the next try carries on. A fix: give it the same budget.

**0084** (the postponed Sommelier) needs a version above `20270108000089`, and above `20270109000090` once 0090 (§2k) is applied.

## 2k. Release 0090 (what a price lookup without a price leaves behind): after 0089, in any order with the app

One pull request ("feat/price-lookup-misses") with one file, `20270109000090_price_lookup_outcomes.sql`, applied with the
owner's go. It only adds: `public.valuation_misses` (a household's last lookup of a vintage found no price: when, a
fingerprint of what was asked, and what other vintages cost with their pages), `private.price_lookup_counts` (counts per
day, without a wine, a person or a household), and two functions for the service role only (`record_valuation_miss`,
`count_price_lookup`). No existing table, function or right changes.

**The order with the app is free.** Without 0090 the new server works as before it: a lookup that finds no price is told, not kept, and
may be tried again at once; nothing is counted. **One thing needs 0090 first:** the button that looks up the prices of many
wines (#410). Without it nobody knows what the household just looked up and would pay for it again, so the server does not
offer the button, also when `AI_PRICES_HOUSEHOLD_MONTHLY_USD` is set. The server that is live today ignores what 0090 adds. 0090 itself needs
0087 (it uses that step's check of the person and the vintage). **A database that fails is something else than a missing
step:** then no lookup is started. The claim of 0087, the person's hourly allowance and the platform's budget hold in
every case.

**Version order.** 0088 (#390, §2i) and 0089 (#347, §2j) are done: applied on staging and production, and merged. 0090 uses
nothing of 0089, but goes after it: `db push` refuses a version older than the newest applied one.

**Before you start.** The pull request is approved; a recent production backup is checked (`BACKUP-RECOVERY.md`). On each
target `pnpm exec supabase migration list --linked` shows `20270108000089` (0089) as the last version applied remotely.
**Anything else: stop**, and compare with §5.

**The branch contains 0088 and 0089 from `main`.** Look before any push to a database: `ls supabase/migrations` shows both
files before `20270109000090`, and the checks, `pnpm db:types:check` among them, are green on the head. Push from a checkout
of exactly that head. Without those files the history of the database and the checkout
differ, `db push` stops, and `pnpm db:types:check` compares with types that miss their tables and functions. **Never
answer that with `migration repair`.**

**Apply it, staging first, then production,** as in §2: `migration list`, `db push --linked --dry-run --skip-vault`
(exactly `20270109000090_price_lookup_outcomes.sql`), `db push --linked --skip-vault`, then `migration list` again and
`pnpm db:types:check`. Then, read-only:

```sql
select p.proname,
       has_function_privilege('service_role', p.oid, 'execute')  as server,
       has_function_privilege('authenticated', p.oid, 'execute') as signed_in,
       has_function_privilege('anon', p.oid, 'execute')          as visitor
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname in ('record_valuation_miss', 'count_price_lookup');
-- two rows, each t, f, f

select has_table_privilege('authenticated', 'public.valuation_misses', 'select')         as member_reads,  -- t (RLS: own)
       has_table_privilege('authenticated', 'public.valuation_misses', 'insert')         as member_writes, -- f
       has_table_privilege('anon', 'public.valuation_misses', 'select')                  as visitor_reads, -- f
       has_table_privilege('service_role', 'private.price_lookup_counts', 'select')      as server_counts; -- f
```

**A wine that must be looked up again before its two weeks are over:** correct the wine if it was wrong; that is another
question, which a person may ask at once with the button (nothing asks it by itself in those two weeks). A better search raises `VALUATION_VERSION` in the server, which ends every wait.

**Rolling back: the app only.** The server from before ignores both tables. Removing them is a later forward migration, once
no deployment uses them. Emptying `valuation_misses` is harmless (every wait ends), but each new try is paid for.

**If it aborts.** `db push` applies the file with its history row in one transaction: nothing of 0090 is applied. With
`canceling statement due to lock timeout` `households` or `wine_vintages` was busy (the foreign keys of the new table).
Rerun at a quieter moment.

## 2l. Release 0091 (a Wijnkelder backup comes over once): after 0088–0090 and before 0092, migration first by preference

One pull request (#404) and four steps, each with the owner's go for that step.
`20270110000091_wijnkelder_import_once.sql` only adds: one private table (`private.wijnkelder_imports`, no client role, not even the service role), three private
helpers, and two functions for a signed-in person on their own household (`import_wijnkelder_once`, which runs with that
person's own rights and row-level security, and `wijnkelder_import_lookup`). No existing table, function, policy or right
changes, so the server that is live before the release keeps working against it unchanged.

What it does: an import is one transaction with a claimed key. The same request again gets the first answer; the same file
into the same household is refused until the person was shown the earlier import and chose to add it once more; an import
that is cut off leaves nothing and holds nothing. At most 20 imports into one household in 24 hours. Kept per import: a
SHA-256 of a fixed part of the file (its bottles, notes and history), eight counts, who and when. Nothing of the backup
itself. It goes with the household. When the person who imported deletes their account only "who" goes (it becomes null),
so a household that stays still knows the file.

**One pull request.** #404 holds all of it: the import that comes over once, the wishlist and the own values, and the wines
looked up in groups. It replaces #357 and #364, which were its first two parts: neither is merged, and neither head is what
goes out. It stays a draft until the owner has agreed to 0091.

**It does not fail closed.** Without the functions the new server imports as the old one did, and the website and the
iPhone app say and do what they did (risk R-IMP-1). So a merge before the migration breaks nothing; it only protects
nobody yet.

**The wishlist and own values** of the old app are written by the same function, so they come over only once 0091 is
applied. Until then the server leaves them behind and the review says so. Someone who brought a cellar over before that
step can add the wishlist by hand; bringing the file over again would add the bottles a second time.

**Known limit: an own value counts for every bottle of its vintage.** CELLR keeps one per wine and year, whatever the
size. From the file it is only taken when all bottles of that vintage in it had the same one, and never over a value that
is there. But bottles of that vintage that stood in the cellar before the import and had no own value get it too, also
when they are of another size: a value of a normal bottle then counts for an earlier magnum. The person can change it on
the wine's page. Accepted for this release.

**A catalogue wine that becomes the household's own.** A year that cannot be added to the shared catalogue (refused, or
over the 150 one import adds) makes that wine the household's own copy. The page after the import says how many, on the
website and in the app; the review before it cannot, because a dry run looks no wine up. It is not kept with the import: a
repeat that gets the first answer again does not say it.

**Version order.** `db push` refuses a version older than the newest applied one, so the numbers are the order. 0088 (§2i)
and 0089 (§2j) are applied on staging and production, and merged. Next is 0090 (§2k, #353), then #410, which has no
migration, then **0091** with #404, and only then 0092 (#361, whose section comes with that pull request). 0091 needs
nothing of 0088–0090, and 0092 nothing of 0091. Should 0090 be dropped or have to wait, it takes a version above the newest
applied one before it ships; 0092 waits for 0091, or 0091 takes a version above it.

**Before you start: the exact commit, before any database gets anything.**

1. #404 is approved, 0090 is applied **and** #353 and #410 are merged, and #404 holds `main` as it is after that (it
   already holds the heads of both; `main` is merged in once more when it has anything else). Its head from then on
   (`gh pr view 404 --json headRefOid`) is the one commit that goes out, in every step below: write its full SHA down.
   `git cat-file -e <that SHA>:apps/web/src/server/cellar/catalogue-groups.ts` says nothing: it is there. An error means
   that this is the head of #357 or #364, which lack part of the import: stop.
2. Every check on **that** commit is green, both database jobs included, and so is a full CI run started by hand on it
   (`gh workflow run ci.yml --ref <branch>`; the browser tests do not run on pull requests).
3. The migration is the file that was reviewed, byte for byte.
   `git rev-parse <that SHA>:supabase/migrations/20270110000091_wijnkelder_import_once.sql` gives
   `5fe2afa9f04b74676515ebabbdf86c9c2bf0a1fe`. Anything else: stop, it needs a new review.
4. A recent production backup is checked (`BACKUP-RECOVERY.md`).
5. On each target `pnpm exec supabase migration list --linked` shows `20270109000090` (0090) as the last version applied
   remotely, and 0092 not applied. **Anything else: stop**, and compare with §5.

**Step 1. Apply 0091 to staging only,** as in §2, from a clean checkout of that commit: `supabase/migrations` must hold
0088, 0089 and 0090. Without those files `db push` stops with "Remote migration versions not found in local migrations
directory"; do not repair the history for that, merge `main` and start again at "Before you start". Then:
`migration list`, `db push --linked --dry-run --skip-vault` (exactly `20270110000091_wijnkelder_import_once.sql`),
`db push --linked --skip-vault`, then `migration list` again and `pnpm db:types:check`. Then, read-only:

```sql
select n.nspname || '.' || p.proname as function, p.prosecdef as definer,
       has_function_privilege('authenticated', p.oid, 'execute') as signed_in,
       has_function_privilege('anon', p.oid, 'execute')          as visitor,
       has_function_privilege('service_role', p.oid, 'execute')  as server,
       (select split_part(c, '=', 2) from unnest(p.proconfig) c where c like 'statement_timeout=%') as own_time
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where p.proname in ('import_wijnkelder_once', 'wijnkelder_import_lookup', 'wijnkelder_import_claim',
                    'wijnkelder_import_said', 'wijnkelder_import_store') order by 1;

select relrowsecurity as rls,
       has_table_privilege('authenticated', oid, 'select,insert,update,delete') as signed_in,
       has_table_privilege('anon', oid, 'select,insert,update,delete')          as visitor,
       has_table_privilege('service_role', oid, 'select,insert,update,delete')  as server
from pg_class where oid = 'private.wijnkelder_imports'::regclass;
```

The first gives exactly these five rows, the second `t, f, f, f`:

| function                          | definer | signed_in | visitor | server | own_time |
| --------------------------------- | ------- | --------- | ------- | ------ | -------- |
| `private.wijnkelder_import_claim` | t       | t         | f       | f      |          |
| `private.wijnkelder_import_said`  | t       | f         | f       | f      |          |
| `private.wijnkelder_import_store` | t       | t         | f       | f      |          |
| `public.import_wijnkelder_once`   | f       | t         | f       | f      | 45s      |
| `public.wijnkelder_import_lookup` | t       | t         | f       | f      |          |

The private ones run for a signed-in person only through the public ones: the `private` schema is not in the API.

**Step 2. The largest import, on staging, with invented data, before production has anything of it.** The function sets
a time-out of 45 seconds for itself. **That is a setting, not a deadline anyone has seen at work on the hosted project.**
What CI shows on the real Supabase stack (`scripts/real-stack-smoke.mjs`) is that the function's own setting counts there
instead of the role's: with the role cut to 1 second, an import that waits about 3 seconds still comes in. No test runs
into the 45 seconds. The largest plan also goes in through the API there. How long an import takes on the hosted project,
and what its gateway allows, is only seen here, so two things are written down apart from each other: the **setting** (45
seconds, `own_time` in step 1) and the **measured time of this run** (3, 5 and 6 below).

1. Make both files, outside the checkout, or delete them afterwards. `apps/web/src/server/cellar/invented-backup.test.ts`
   holds the numbers below to them.
   - `node scripts/invented-wijnkelder-backup.mjs > invented-backup.json`
   - `node scripts/invented-wijnkelder-backup.mjs --largest > invented-largest.json`: as much as one file may hold.
2. Open the Vercel Preview of #404 at the commit written down: a Preview runs on staging
   (`review-environment/PREVIEW-ISOLATION.md`). Sign in as a test account made for this, with a household of its own and
   nobody else in it.

   Before the first import, what the database thinks is in the two wine tables, read-only in staging's SQL editor:

   ```sql
   select c.relname, c.reltuples, c.relpages, s.last_autovacuum, s.last_autoanalyze, s.last_analyze,
          case c.relname when 'wines' then (select count(*) from public.wines)
                         else (select count(*) from public.wine_vintages) end as rows_now
   from pg_class c join pg_stat_user_tables s on s.relid = c.oid
   where c.oid in ('public.wines'::regclass, 'public.wine_vintages'::regclass) order by 1;
   ```

   Write it down. **`reltuples` 0 with `relpages` above 0, while `rows_now` is not 0**: the database plans as if the table
   were empty, which made the largest import take 15 seconds instead of 4 on CI. Then run
   `analyze public.wines, public.wine_vintages;` and look again. It changes no data, only what the planner knows, and
   ordinary use does not wait for it. Anything else: go on (-1 is "never counted": the planner then goes by the table's
   size).

3. Profile → Bring your cellar over → `invented-backup.json`. The review says 4000 bottles in the cellar, 1000 opened, 500
   wines, 5 racks, 500 ratings, 100 wishes and 500 own values, and that 46 bottles shared a spot and 8 have none yet.
   Confirm. It must end in "Your cellar is here", within 60 seconds (the route's own limit). Write down how long it took.
   **No answer, a lost connection or a time-out does not say that it failed:** the import may have been finished just
   before the answer was lost. So first press the button again on the same page, without choosing the file again. That
   sends the same key: when it was in, the page says so and nothing is added; when it was not, it comes in now. For
   when the page is gone: have the browser's network panel open before you confirm, and write down the `idempotencyKey`
   of the request as soon as the button is pressed. Then look, read-only in staging's SQL editor, with the test account's
   address and that key filled in:

   ```sql
   select i.household_id, i.key, i.created_at, i.counts
   from private.wijnkelder_imports i
   join public.household_members m on m.household_id = i.household_id
   join auth.users u on u.id = m.user_id
   where u.email = '…' and i.key = '…';
   ```

   One row with its counts: it is in, all of it. **No row means "not known yet", not "not imported":** the request may still
   be looking up wines, waiting, or writing, and nothing of that is seen from outside before it is finished. Wait
   until two minutes after the button was pressed and look again: the route may take 60 seconds, and the call with its own 45
   can start late in them. Without the key, leave the last condition out: that gives every import of this household, and
   `created_at` and the counts tell which one it is. Choosing the file again is safe at any moment, also while the first
   request still runs: imports into one household take their turn, and a file that is in is shown first and not added
   without the tick of 4. An error that the page does show: keep the message, press the button again once in the same way, and **do not go
   on to step 3** before it is understood. A cellar with only a part of the file: stop, that must not be possible.

4. The doubles check. Choose the same file again: the review says when it came over and asks for a tick. Do not tick. The
   cellar still holds 4000 bottles and 5 racks. If the file could be added without that question: stop, as for an error.
5. `invented-largest.json`, in a second test account with a household of its own. The review says 4000 bottles in the
   cellar, 1000 opened, 2500 wines, 200 racks, 10,000 ratings, 2500 wishes and 4000 own values, and nothing about spots.
   Confirm, and write down how long it took. Its 2500 wines in 5000 vintages are found or made before the import itself, in groups of
   fifty (`server/cellar/catalogue-groups.ts`; CI prints how long that takes next to its own database), in the same 60
   seconds. Should a try run out of time, press the button again on the same page, as in 3 (six tries an hour): it was in after
   all, or it left wines without bottles and no bottle at all, and each try finds the wines the one before it made. Write
   down every try. Not
   in after three tries: a real file is far smaller, so it does not stop the release by itself, but it is reported to the
   owner with the times before step 3.
   A year the catalogue does not list: in the first account, bring over a file with one bottle of a wine that is in
   staging's catalogue, of a year it does not have
   (`{"app":"wijnkelder","flessen":[{"id":"1","producent":"…","naam":"…","kleur":"rood","land":"…","jaargang":1999,"aantal":1}]}`).
   It must come in, as a bottle of the catalogue's wine, and the page after it must say nothing about a copy of your own.
   That it "comes in" does not prove that: a copy of the household's
   own would come in as well. So look, read-only in staging's SQL editor, with the wine's name and the test account's
   address filled in:

   ```sql
   select w.id, w.name, v.year, v.created_at,
          (select count(*) from public.bottles b join public.household_members m on m.household_id = b.household_id
             join auth.users u on u.id = m.user_id where b.vintage_id = v.id and u.email = '…') as bottles_of_the_test
   from public.wine_vintages v join public.wines w on w.id = v.wine_id
   where w.owner_household_id is null and w.name = '…' and v.year = 1999;
   ```

   One row, made just now, with 1 bottle of the test account. No row, or 0 bottles: the household got a copy of its own;
   stop, as for an error. Run it before the import too: no row then, or the year was there already and another one is
   needed. The year it added to the catalogue stays.

6. How long the call itself took, read-only in staging's SQL editor, in milliseconds:

   ```sql
   select calls, round(max_exec_time) as longest_ms
   from extensions.pg_stat_statements
   where query ilike '%import_wijnkelder_once%' and query ilike '%pgrst%' and query not ilike '%pg_stat_statements%'
   order by max_exec_time desc limit 3;

   select unnest(rolconfig) as signed_in_role from pg_roles where rolname = 'authenticated';
   ```

   Write down `longest_ms` as the measured time of this run, next to the whole times of 3 and 5, and not as "within 45
   seconds": it only counts calls that finished. What it says:

   - **Over 15,000:** reported to the owner before step 3, with what the query of 2 says then. On CI the check is 15 seconds,
     with the largest import the app allows; 10 to 21 were seen before the test ran `analyze` after filling the two wine
     tables. CI also prints how long the whole largest file takes there, as the route does it, next to the route's 60
     seconds (`catalogue-groups.stack.test.ts`).
   - **Over 8000, and the import came in:** the signed-in role's own limit of 8 seconds (the second query:
     `statement_timeout=8s`) did not stop this call on the hosted project. It took this long, and that is all it shows: not
     that a call may take 45 seconds there.
   - **Under 8000:** whether the hosted project lets a call go past the role's 8 seconds is not known, and the largest file
     does not need it.
   - **Stopped with "canceling statement due to statement timeout"** at about 8 seconds: the function's setting does not
     count there; stop, and do not go on to step 3. Stopped at any other moment, also by the gateway: write down after how
     many seconds and with what message, and stop as well.

   With the time before it, the call must stay under the route's 60 seconds.

7. Remove it. Delete both test accounts in the app (Profile → Delete account). Each household goes with it, with the
   bottles, places, wines, wishes, own values and the record of the import. Then, read-only, both must be 0:

```sql
select (select count(*) from public.wines where name like 'Invented Cuvée %') as wines,
       (select count(*) from public.producers where name like 'Invented Estate %') as producers;
```

The catalogue year that the one-bottle file added stays, on purpose: **do not delete it, or any other wine or year of the
shared catalogue, by hand.** It is a year of an existing wine and does no harm. Another household may have used it by then,
and deleting a year takes their tastings, valuations and own values of it along without asking.

Nothing of step 2 is done on production. Only when all of it went as written: step 3.

**Step 3. Apply 0091 to production.** First once more: the checkout is still the commit written down, its checks are green,
and its blob is the one above. When `main` has moved on since, merge it, and go through "Before you start" again with the
new commit; the staging step is done again only when the import's own code changed with it. Then the same commands and the
same two read-only checks as in step 1. Then the query of step 2.2 in production's SQL editor, before anyone brings a cellar
over: it only reads. When it says that a table is empty (as in step 2.2) while it is not, ask the owner, and run that
`analyze` only with their OK; without it an import still works, only slower. Once staging has the file it no longer changes: what step 2 finds wrong in it is
put right by a new migration, reviewed, and step 2 is done again with it before either goes to production.

**Step 4. Merge #404,** at that same commit (Vercel deploys it once), and close #357 and #364 without merging them.

**Rolling back: the app only.** The server from before ignores the functions and works against 0091 unchanged (and can add
twice again), so the migration stays. Removing it is a later forward migration, after no deployment uses it.

**If step 1 or 3 aborts.** `db push` applies the file with its history row in one transaction: nothing of 0091 is applied. With
`canceling statement due to lock timeout` `households` or `auth.users` was busy: 0091's only locks on existing tables are
on those two, for the foreign keys of the new table, and it waits at most 5 seconds for them. Rerun at a quieter moment.

## 2m. Release 0092 (protections for an open sign-up): after 0088-0091; the migration and a run of its job first, then the app

**What it does.** `20270111000092_open_signup_guards.sql` adds five private tables (`private.sign_in_uses` and
`private.sign_in_salts`: counts and salts; `private.sign_in_clean_up`: one row once the clean-up has run;
`private.ai_spend_deleted`: one amount per UTC day and AI task, for the running UTC month;
`private.ai_settled`: which holds were settled, for a week, and paid calls that had no hold), one nullable
column with an index (`ai_budget_holds.user_id`), a trigger on `ai_usage`, five functions for the service role only
(`sign_in_budget`, `ai_budget_hold_for`, `ai_usage_settle`, `admin_sign_up_watch`, `sign_in_purge`), four in `private`, and an hourly
pg_cron job (`sign-in-counts-purge`). It **replaces two functions** with the same name, arguments, kind of answer and rights:

- `ai_budget_hold` (0017), the budget for everybody. It also counts what deleted accounts had used, and reads everything it
  counts in one statement, so a call that is being settled at that moment is never missed. A hold in a person's name now
  stays after its month until its call is recorded, so nobody gets their start twice; the ones from before 0092 have no name
  and go as before;
- `admin_budget_status` (0018), the same total on `/admin`.

No row is changed. What accounts deleted before 0092 had used is gone and does not come back: in the month it is applied the
total can still be too low by that much.

**The server from before** keeps working on both sides of it: it never calls the new functions, and the replaced ones answer
as before, more completely. It goes on writing a call's usage and removing its hold in two steps, dated when the call ends;
until step 3 a call that runs over midnight can therefore still count for the next day, as it always could.

**The order: the migration, then a run of its clean-up job, and only then the app, on each database.** The new server
asks the database to count every sign-in code. Only the hourly job deletes those counts and their salts, and the privacy
policy says "about a day". So the job is proved first, on staging and on production, and the pull request is merged after
that. (The new server does run without 0092: it then counts nothing, and applies no limit per person. That is for a
rollback, not an order to choose.)

**On production, steps 1 to 3 are done on one day.** The trigger works from step 1 on: from then on an amount stays behind
when somebody deletes their account, and the privacy policy that says so is live only after step 3. So begin when there is
time to finish, and set `LEGAL_TEXT_DATE` (`apps/web/src/features/legal/body.ts`) to that day in the pull request before it
is merged. If step 3 cannot follow the same day, nothing breaks, but say so to the owner.

**Previews that already have the new code** use staging and call the new functions from the moment step 1 is done there. They
record nothing too early: the database counts no code, makes no salt and refuses nobody until `sign_in_purge` has completed
once on it (`private.sign_in_clean_up`); `/admin` says so until then. The job's first run does that by itself. **Never call `sign_in_purge` by hand on a
hosted database to go faster:** counting would begin without a job that is known to run. This is a safety net and does not
replace the gate of step 2, which also proves the schedule and that the newest run succeeded.

**Order of the versions.** 0088-0091 are done: applied on staging and production, and merged. `db push` refuses a version
older than the newest applied one, so anything that still has to come after 0092 gets a new, later version (§1). 0092
depends on nothing in them. Never `--include-all`.

**Before you start.** The owner has said yes to applying this file; the pull request is approved, its checks are green and
it has no conflict with `main`; a recent production backup is checked (`BACKUP-RECOVERY.md`). `pnpm exec supabase migration
list --linked` shows, on each target, `20270110000091` (0091) as the last version applied remotely.
**Anything else: stop**, and compare with §5.

**The branch contains 0088 to 0091 from `main`.** Look before any push to a database: `ls supabase/migrations` shows the
files of 0088, 0089, 0090 and 0091 before `20270111000092`, and the checks, `pnpm db:types:check` among them, are green on
the head. After another merge of `main`: look again, and wait for green checks on that head. Push from a checkout of exactly that head. Without those files the history of the
database and the checkout differ, `db push` stops, and `pnpm db:types:check` compares with types that miss their tables and
functions. **Never answer that with `migration repair`.**

**Before step 1, on each database, as the role that applies it:** both must be `t`. The migration checks the same and
refuses to be applied without them; asked first, it is no surprise.

```sql
select has_table_privilege('auth.users', 'select') as reads_accounts,
       has_table_privilege('auth.users', 'update') as may_lock_account;
```

**Step 1. Apply it, staging first, then production,** as in §2: `migration list`, `db push --linked --dry-run
--skip-vault` (exactly `20270111000092_open_signup_guards.sql`), `db push --linked --skip-vault`, `migration list` again
and `pnpm db:types:check`. Then, read-only:

```sql
-- five rows, all true
select relname, relrowsecurity from pg_class
 where oid in ('private.sign_in_uses'::regclass, 'private.sign_in_salts'::regclass,
               'private.sign_in_clean_up'::regclass, 'private.ai_spend_deleted'::regclass,
               'private.ai_settled'::regclass);
-- before the job's first run: 0, 0, 0 (nothing is recorded yet)
select (select count(*) from private.sign_in_clean_up) as clean_up_ran,
       (select count(*) from private.sign_in_uses) as counts, (select count(*) from private.sign_in_salts) as salts;
-- seven rows, each t, f, f
select p.proname, has_function_privilege('service_role', p.oid, 'execute')  as server,
       has_function_privilege('authenticated', p.oid, 'execute') as signed_in,
       has_function_privilege('anon', p.oid, 'execute')          as visitor
  from pg_proc p where p.pronamespace = 'public'::regnamespace
   and p.proname in ('sign_in_budget', 'ai_budget_hold_for', 'ai_usage_settle', 'admin_sign_up_watch', 'sign_in_purge',
                     'ai_budget_hold', 'admin_budget_status');
-- one row: ai_usage_deleted, O (on)
select tgname, tgenabled from pg_trigger where tgrelid = 'public.ai_usage'::regclass and not tgisinternal;
```

**Then settle one real call: not optional.** On staging after step 1, with the preview of this pull request; on production
after step 3. **`AI_BUDGET_DAILY_USD` or `AI_BUDGET_MONTHLY_USD` has to be set where the call is made** (Preview for staging,
Production), before that deployment was built: without a limit no hold is taken, so nothing is settled and the check below says
nothing. When a call cannot be settled its hold stays, so within a short time the holds **fill the day's total and stop
the AI for everybody**. Scan one label that was not scanned before (a known photo is answered without a call), wait until the
answer is there, and ask:

```sql
-- at least 1, at least 1, 0, 0
select (select count(*) from private.ai_settled s where s.settled_at > now() - interval '15 minutes' and s.task is null) as settled,
       (select count(*) from public.ai_usage u where u.at > now() - interval '15 minutes') as recorded,
       (select count(*) from public.ai_budget_holds h where h.at > now() - interval '15 minutes') as still_held,
       (select count(*) from private.ai_settled s where s.task is not null) as without_hold;
```

`still_held` can be more than 0 while somebody's call runs: ask again after a minute. And the server's log has no
`ai_usage_not_recorded` and no `ai_usage_without_hold` since. **Anything else on staging: stop, no step 3. On production:
roll the app back at once** (the server from before settles in its own way on this database), and look for the cause. What was
held meanwhile keeps counting for that day. With the owner's go the holds of that time can be removed. **First wait a minute
after the app was rolled back:** a call that is still running takes up to that long, and one whose hold is removed under it
ends up in `without_hold`. Look at them first, and remove exactly those, by their `id`:

```sql
select id, at, task, estimate_usd_micro from public.ai_budget_holds
 where at > '<when the app was deployed>' and at < now() - interval '2 minutes' order by at;
delete from public.ai_budget_holds where id in ('<id>', '<id>') and at < now() - interval '2 minutes';
```

**Step 2. The gate: the clean-up job has run, on both databases. If not: STOP. The app is not deployed.** The migration only
warns when it cannot schedule the job, and still counts as applied. **On each of the two databases,** read-only, after the
first 12 minutes past the hour since step 1:

```sql
-- exactly one row: '12 * * * *', active = true, command 'select public.sign_in_purge()'
select jobid, username, schedule, active, command, database from cron.job where jobname = 'sign-in-counts-purge';
-- its last runs, newest first, each with the command and database it ran (a job whose command was corrected keeps its history)
select d.runid, d.status, d.start_time, d.command, d.database, d.return_message
  from cron.job_run_details d join cron.job j using (jobid)
 where j.jobname = 'sign-in-counts-purge' order by d.runid desc limit 3;
-- the gate, t or f: one job, active, and its newest run succeeded, not more than about an hour ago, with this command here
select (select count(*) = 1 and bool_and(j.active and j.schedule = '12 * * * *'
                                         and j.command = 'select public.sign_in_purge()' and j.database = current_database())
          from cron.job j where j.jobname = 'sign-in-counts-purge')
   and coalesce((
    select d.status = 'succeeded' and d.start_time > now() - interval '70 minutes'
           and d.command = 'select public.sign_in_purge()' and d.database = current_database()
      from cron.job_run_details d join cron.job j using (jobid)
     where j.jobname = 'sign-in-counts-purge' order by d.runid desc limit 1), false) as ready;
```

Only `t` passes. A success matched by the job alone is not enough: a run from before its command was corrected, or in another
database, says nothing about the job as it is now. "Newest" is the highest `runid`: a run without a start time sorts first
under `start_time desc`.

**When the job is missing, there twice, inactive or failing.** With the owner's go for that database:

- `relation "cron.job" does not exist`: pg_cron is off. Turn it on (Supabase dashboard, Database › Extensions, or
  `create extension if not exists pg_cron;`), then schedule the job as below;
- no row, or another schedule or command: schedule it. Not active: switch it on. **Do both as the role that owns the existing job**
  (`username` in the first query; see who you are with `select current_user;`): a job's name is unique per role, so
  `cron.schedule` replaces it only for its own role, and as another role it adds a second one. With no row yet, use the role the
  migrations are applied with (`postgres`):

  ```sql
  select cron.schedule('sign-in-counts-purge', '12 * * * *', 'select public.sign_in_purge()');
  select cron.alter_job(jobid, active := true) from cron.job where jobname = 'sign-in-counts-purge';
  ```

- two rows: keep the one that is right and remove the other by its `jobid`, as the role that owns that one. Never by name:

  ```sql
  select cron.unschedule(<jobid of the extra one>);
  ```

- no run yet: wait until 12 minutes past the hour, and look again;
- the newest run `failed`: read `return_message`, and fix the cause first.

**After any repair here** (the job scheduled, switched on, its schedule, command or database changed, a second one removed,
the cause of a failure fixed): wait for a run of the job as it now is, and go on only when the gate answers `t` for that run,
its `start_time` after the repair. An older success under the same `jobid` does not count.

If pg_cron cannot be used on a database at all, the app is not deployed and sign-up does not open: another hourly schedule
comes first, in a pull request of its own.

**Step 3. Merge the pull request** (Vercel deploys it), with the gate `t` on both databases within the last hour. First settle
one real call, as after step 1. Then look:
`/admin` shows "Sign-up and spending" with numbers. Ask for a code on the web: the number of codes goes up by one. Six codes
for one address, 30 seconds apart, within one quarter of the clock: **start just after a quarter** (:00, :15, :30, :45),
because the count begins again at the next one. The sixth is refused with a sentence that says how long to wait. An hour later System › Health shows the job as `succeeded`, and the gate still answers `t`.

**Step 4. The limits per person** are off until `AI_BUDGET_PERSON_DAILY_USD` or `AI_BUDGET_PERSON_MONTHLY_USD` is set in Vercel
(`SETUP.md`) and the app is redeployed; `AI_BUDGET_PERSON_START_USD` sets what a person uses first. The owner decides the
amounts. What somebody used before 0092 counts towards their start. The month for price look-ups
(`AI_PRICES_HOUSEHOLD_MONTHLY_USD`, §2k) stays as it is and holds beside them (`METRICS.md`, "A household's price look-ups").

**On the day sign-up opens** the gate is asked once more, on both databases (`OPEN-SIGNUP.md` §2).

**Rolling the app back** is safe and needs no step; the migration stays, and the job goes on. **Too strict after all?** The
numbers for codes are in `sign_in_budget`: a later migration replaces it. At once, without one: `delete from
private.sign_in_uses;` gives everybody a fresh start.

**If step 1 aborts.** The file goes in one transaction with its history row: nothing of it is applied. With `canceling
statement due to lock timeout` `ai_budget_holds`, `ai_usage` or `auth.users` was busy: rerun at a quieter moment.

**What the 5 seconds of `lock_timeout` bound, and what not.** They bound how long **one statement waits** to get a lock: then
the file stops and nothing of it stays. They do not bound:

- the sum of it: each statement that takes a lock can wait up to 5 seconds, one after the other;
- how long a lock is **held**: once taken, until the whole file is done. From then on nobody can read or write
  `ai_budget_holds` (its new column), nobody can write `ai_usage` (its trigger; reading goes on), and nobody can be added or
  changed in `auth.users` (the reference to it; a sign-in waits). While the file itself waits for such a lock, requests that
  come after it wait behind it;
- how long a statement **runs**. `ai_usage` gets no new column and no index, so its size does not matter. The one index on a
  table that exists is on `ai_budget_holds`, which has a row for each open call and few more.

**"AI calls never settled" on `/admin`.** A call that was cut off, or whose usage could not be written after two tries. What
it cost is not known here. Leaving it is safe: it counts for no day or month after its own, and lowers that person's start by
what was held. A few need nothing. When the number grows, first look for `ai_usage_not_recorded` in the server's log and mend
the cause. To look at them, read-only and without a name:

```sql
select id, at, task, estimate_usd_micro from public.ai_budget_holds
 where user_id is not null and at < now() - interval '1 day' order by at;
```

Compare the time and the task with the usage page at OpenAI. A call is there, or it cannot be told: leave the hold. Certainly
no call was made: with the owner's go it can be removed, which gives that person this part of their start back:

```sql
delete from public.ai_budget_holds where id = '<id>' and at < now() - interval '1 day';
```

**"AI spent outside the limits" on `/admin`.** A call that was paid for, and when it was settled its hold was not there and had
not been settled before: it was cleared, or removed by hand, while the call ran. When it began is then only claimed, so it
counts for no day, no month and no person; the amount is kept until somebody looks. It should be 0. More: look for
`ai_usage_without_hold` in the server's log, and who removed holds. Read-only: `select * from private.ai_settled where task is
not null order by settled_at;`. Once explained, and with the owner's go, such a row can be deleted by its `hold_id`. **Nothing
else deletes it:** the hourly clean-up leaves these rows alone, however old. A row holds a hold's id, a moment, a task and an
amount, and no person.

**A call is settled once, for seven days.** The mark that a hold was settled is kept for a week. The server tries at most
twice, directly after each other, so it never meets the end of that. Settling the same hold by hand after more than a week
would not be recognised: it would come in as a paid call without a hold, in the list above, and still count for no day.

**A hold whose id never arrived.** The database makes the id and answers with it. When exactly that answer is lost, the room
is taken, the server does not know the id and goes on as when the budget cannot be checked; its usage is then written without
a hold, and the hold stays: that call counts twice for its day and month, and in that person's start. It is rare, and at worst
too careful; it shows as "AI calls never settled". A later migration can let the server make the id, so that it can ask or
settle by it in every case. That needs another argument on `ai_budget_hold_for` and `ai_budget_hold`, so it is not part of this one.

**The limits do not hold when they cannot be checked.** If the database cannot answer, the five AI tasks go on without asking
(`METRICS.md`, "Platform AI budget"), on purpose. So the monthly limit at OpenAI itself stays necessary, also after this release
(`OPEN-SIGNUP.md` §2).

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
applied after 0092 (`migration list` shows `20270111000092` applied). The file is immutable now, like every
applied migration. The order, each step with the owner's go:

1. the checks below, on staging and on production, all read-only;
2. 0093 on staging, its checks, then on production, its checks (step A). Nothing is deleted;
3. right after that, the pull request with 0093 and this runbook merged, so that `main` and production agree. It holds
   no privacy text: the purge is installed switched off, and nothing changes for anyone yet;
4. the counts compared, then the purge switched on, staging first (step B);
5. on production, runs of the job measured: succeeded, no failure counted, the check job passing, and the first
   backlog gone (step C);
6. the switch-on text merged, a pull request of its own (the privacy line that says unfinished accounts are deleted):
   only then does it go live (step D).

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
-- The SCIM gate. No rows: every foreign key of Auth's own tables to auth.users deletes with it, so a delete takes what
-- Auth's would. One known exception is accepted, and only exactly this one: Supabase Auth ships the key
-- scim_users_user_id_fkey on its SCIM table auth.scim_users, FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE
-- SET NULL (confdeltype 'n'). CELLR does not use SCIM, so the count below must be 0. Any other key that does not
-- cascade, or this one in another form: STOP
select c.conrelid::regclass as auth_table, c.conname, c.confdeltype from pg_constraint c
  join pg_class t on t.oid = c.conrelid join pg_namespace n on n.oid = t.relnamespace
 where c.contype = 'f' and c.confrelid = 'auth.users'::regclass and n.nspname = 'auth' and c.confdeltype <> 'c'
   and not (c.conrelid::regclass::text = 'auth.scim_users' and c.conname = 'scim_users_user_id_fkey'
            and c.confdeltype = 'n');
-- 0: no SCIM user at all, so the accepted key never meets a row (run it where auth.scim_users exists; where it does
-- not, the query above has nothing to accept)
select count(*) from auth.scim_users;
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
-- 7. the SCIM gate again, as in the checks before step A: the first query no rows, the count 0
select c.conrelid::regclass as auth_table, c.conname, c.confdeltype from pg_constraint c
  join pg_class t on t.oid = c.conrelid join pg_namespace n on n.oid = t.relnamespace
 where c.contype = 'f' and c.confrelid = 'auth.users'::regclass and n.nspname = 'auth' and c.confdeltype <> 'c'
   and not (c.conrelid::regclass::text = 'auth.scim_users' and c.conname = 'scim_users_user_id_fkey'
            and c.confdeltype = 'n');
select count(*) from auth.scim_users;
rollback;
```

**Compare:**

- the report's `would_go` and every kept reason equal the runbook query's rows, one for one;
- the report's total (`would_go` plus the sum of `kept`) equals count 3;
- `would_go` is at most the upper bound (4), and equals `would_go` of 5;
- in 5, `refresh_token`, `mfa_factor`, `household_member` and `made_or_mailed_within_7_days` are all 0;
- the use counts (6) did not drop since before step A, other than by people deleting their own account or leaving a
  household in the app;
- the SCIM gate (7): no rows, and no SCIM user.

Any difference, a sign in 5 above 0, a row or a SCIM user in 7, or an unexplained reason (the STOP list above): STOP;
the purge stays off.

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

**Step D. Merge the switch-on text** (its own pull request, stacked on the one with 0093; Vercel deploys it), only
when the gate of step C answers `t` on production: the privacy page's new line goes live and is true from then on. Its
"last changed" date is the date of the text in `features/legal/body.ts`: set it to the day of the merge if that is
later. Until then the privacy page does not mention unfinished accounts, and none are deleted.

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
- **A condition, not a known point: before anyone turns on SCIM or SSO, a forward migration that keeps such accounts.**
  The rule keeps an account Auth marks as single sign-on, but nothing in it reads `auth.scim_users`, and Auth's key
  from there sets the row's user to null when its account is deleted. The SCIM gate (checks before step A, and step B)
  stops the purge from being switched on while any SCIM user exists.
- Sign-up closed to an address between the job's last look at an account and its delete: the account goes. Accepted
  as a product ruling (no table lock for it): an unfinished account holds nothing, and closing sign-up is about new
  people not coming in.
- A file in Storage whose path names the person in a folder of another form, or whose owner is someone else, is not
  seen. Every upload of the apps lies in a folder named after the person or their household, and an unfinished
  account cannot upload anything: it never had a session. (The profile photo window of 0089, an upload during an
  account deletion, cannot open here for the same reason, and any entry on the clean-up list keeps the account.)

## 2o. Release 0094 (more grapes): the migration first, then the app

**What it does.** `20270113000094_more_grapes.sql` adds 352 grapes to `public.grapes`, the reference table that a wine's
grapes point at. Rows only: no table, function, policy or right changes, and no existing row. The same rows are in the seed,
which only fills a new database, and the names are in `packages/domain/src/grapes.ts`; a test keeps the three equal. Where
the names come from, and under which licence: `docs/sprints/wine-intelligence-mega/SOURCE_RIGHTS_REGISTER.md` §3a.

**It stops by itself,** with nothing added, and says why:

- a new name (or another name of a new grape) already means a different grape in the table;
- one of these grapes is there already with another colour or other names;
- the id counter of the table is behind its rows;
- another writer keeps the table for more than 5 s;
- afterwards not every one of the 352 is there as written, or the number of rows is not what it should be.

Then a person looks at what it names; the migration is not changed to get past it. While it runs nobody else can write to
`public.grapes`. Reading goes on, and so does saving a wine with its grapes.

**Order.** After 0093, by its version (`db push` refuses an older version than the newest one applied). It needs nothing
of the earlier ones but the table itself (0003). Three steps, in this order:

1. **#448 is live first** ("Saving a wine never loses its grapes"). Before it, an edit with a grape that is not in the table
   could take a wine's grapes away.
2. **The migration.**
3. **The merge of this pull request (#439).** The form says "saved" for every grape in the code's list; without the rows an
   edit with a new grape is refused, and a new wine is saved without it. The other way round nothing happens: the server
   that is live does not know the new names yet and says so, as it does now.

**Before you start.** The pull request is approved by both database reviewers, and the owner agreed. Read-only, on each
target; write the answers down:

```sql
-- a. how many grapes there are now: 160, the seed's
select count(*) from public.grapes;
-- b. names that mean two of them already: must be 0
select count(*) from (
  select 1 from public.grapes g cross join lateral unnest(g.name || g.aliases) as n (name)
  group by private.normalize_text(n.name) having count(distinct g.id) > 1) as twice;
-- c. grapes of 0094 that are there already: must be 0 (one of its first, one of its last and the best known)
select count(*) from public.grapes where name in ('Abouriou', 'Marselan', 'Saperavi', 'Zierfandler');
-- d. the id counter is not behind the rows: must be true (the migration stops otherwise)
select (select case when is_called then last_value else last_value - 1 end from public.grapes_id_seq)
       >= (select coalesce(max(id), 0) from public.grapes) as counter_ok;
```

If a is not 160, b or c is not 0, or d is not true: stop, and find out why first. (The seed's old list has 161 lines and
makes 160 rows: Semillon is in it twice.)

**Apply,** staging first, then production, each with the owner's go, from a checkout of the pull request's head that has
`main` with every applied version in it: `migration list`, `db push --linked --dry-run --skip-vault` (exactly
`20270113000094_more_grapes.sql`), `db push --linked --skip-vault`, `migration list` again.

**Check.** Query a again: **512**, exactly 352 more than before. Any other number: stop, do not merge, do not go on to
production, and find out why. Query b again: 0. Query d again: true. Then merge.

**Back out.** Merge the revert of the code first. The rows do no harm and can stay. Taking them out is a new migration, and
only for grapes that no wine has (`public.wine_grapes` refuses the others).

## 2p. Release 0095 (the RLS helper closed to client roles, a photo limit per household, old rate events deleted): migration and app in any order

One pull request ("feat/storage-limit-and-rls-helper") with one file, `20270114000095_photo_storage_use_and_rls_helper.sql`,
applied only with the go of both database reviewers and the owner. Three additive steps, each one that can run again:

1. `revoke execute on function public.rls_auto_enable() from public, anon, authenticated`, guarded: a database without
   the function (plain Postgres) skips it. The function is Supabase's own helper behind the `ensure_rls` event trigger,
   which turns RLS on for every new table in `public`; it is **not dropped**. An event trigger runs its function
   without an EXECUTE check, so new tables keep getting RLS (the test sets the hosted starting rights itself and proves
   both).
2. `public.household_photo_use(uuid)`: bytes and files of one household's label photos, read-only, service role only,
   empty `search_path`, `row_security = off`. It counts **every object of `bottle-images` in the household's folder**
   (`<household>/…`), not the paths in `bottle_images`: those rows can be changed or deleted by a member, and a failed
   clean-up leaves files no row names. The folder goes into the query as a literal prefix, which Storage's index for
   prefix searches on the object name serves as a range: it reads that household's objects, never the bucket. With row
   security in the way it raises instead of counting 0. The server waits 2.5 s for it; slower, or an error, is logged
   (`photo_storage_unreadable`) and the photo goes through. A soft limit: nothing is reserved, so uploads at the same
   moment can end a household a few photos over.
3. `public.rate_events_purge()` and the daily job `rate-events-purge` (03:27 UTC): rate events older than 48 hours go,
   10 000 at a time along `rate_events_at_idx` (0080), at most 500 000 a run (the rest the next day), passing over
   rows another transaction holds. **All batches of a run are one transaction**: the deleted events stay locked until
   it ends, and a counting call that deletes the same person's old events of the same limit can wait for it. No limit
   looks back further than a day (the SQL test pins it). Service role only; the job runs as the owner.

**The order with the app is free.** The server of this release asks `household_photo_use` before it keeps a photo;
without 0095 the answer is "missing" and every photo goes through, as before (the hourly upload limit holds in both
cases). The server live today never calls the new functions. System › Health shows `cron.rate-events-purge` as
failed (`not_scheduled`) while 0095 is not applied, and as unknown (`no_runs_recorded`) from the migration until the
job's first run: neither is readiness.

**Version order.** 0094 (`20270113000094_more_grapes.sql`, its own pull request and runbook) goes first: `db push`
refuses a version older than the newest applied one. If 0094 is not applied yet, stop, and apply it by its own runbook
first.

**Before you start, read-only on each target** (SQL Editor, which runs as the migration role).
`pnpm exec supabase migration list --linked` shows 0094 as the last version applied remotely. A recent backup is
checked (`BACKUP-RECOVERY.md`). Then:

```sql
-- the helper and its trigger as the platform made them (expected: one row each; anon_may is t before 0095)
select p.oid::regprocedure, pg_get_userbyid(p.proowner) as owner,
       has_function_privilege('anon', p.oid, 'execute') as anon_may
  from pg_proc p where p.oid = to_regprocedure('public.rls_auto_enable()');
select evtname, evtevent, evtenabled from pg_event_trigger where evtfoid = to_regprocedure('public.rls_auto_enable()');
-- the role that will own household_photo_use passes row security (expected t; f: stop, it would raise on every count)
select rolname, rolbypassrls from pg_roles where rolname = current_user;
-- Storage has an index a name prefix can use (expected: a row with "(name text_pattern_ops)", Storage's
-- name_prefix_search, or one that starts with "(name COLLATE "C"" or "(bucket_id, name COLLATE "C""; none: stop)
select indexname, indexdef from pg_indexes where schemaname = 'storage' and tablename = 'objects';
-- ...and that index can serve a folder as a range. Read-only, in a transaction that is rolled back. The count WITHOUT
-- the bucket condition, so that no other index can stand in: good = the NAME range is in the "Index Cond"
-- (name ~>=~ … AND name ~<~ …, or name >= … AND name < …). Stop when the name appears only under "Filter".
-- (Where only a (bucket_id, name COLLATE "C") index exists, this count cannot use it; judge that one by the index
-- list above and the second plan below.)
begin read only;
set local enable_seqscan = off;
explain select count(*) from storage.objects o
 where o.name like '00000000-0000-0000-0000-000000000000/%';
-- The function's own query, for the record. While the bucket is small the planner may pick another index here
-- (the (bucket_id, name) one, with only bucket_id in its condition): every index costs about the same on few rows, so
-- that is a fine choice and not a reason to stop. With many objects it takes the name range.
explain select count(*) from storage.objects o
 where o.name like '00000000-0000-0000-0000-000000000000/%' and o.bucket_id = 'bottle-images';
rollback;
-- how many households are near (80%) or over the limit of 1 GiB already: counts only, no household
select count(*) filter (where bytes >= 0.8 * 1073741824) as near_or_over,
       count(*) filter (where bytes >= 1073741824)       as over
  from (select split_part(o.name, '/', 1) as household,
               sum(case when o.metadata->>'size' ~ '^[0-9]{1,15}$' then (o.metadata->>'size')::bigint else 0 end) as bytes
          from storage.objects o where o.bucket_id = 'bottle-images' group by 1) t;
-- how many rate events the first run will look at (it deletes at most 500 000; the rest goes on the next days)
select count(*) filter (where at < now() - interval '48 hours') as to_go, count(*) as total from private.rate_events;
-- pg_cron is there, and no job of this name yet
select count(*) from cron.job where jobname = 'rate-events-purge';
```

A household over the limit is refused new photos from the moment the server of this release runs with 0095 (it can
still add wines without one): tell the owner the count of `over` before applying.

**Apply it, staging first, then production,** as in §2: `migration list`, `db push --linked --dry-run --skip-vault`
(exactly `20270114000095_photo_storage_use_and_rls_helper.sql`), `db push --linked --skip-vault`, then `migration list`
again and `pnpm db:types:check`. Then, read-only:

```sql
select p.proname,
       has_function_privilege('service_role', p.oid, 'execute')  as server,
       has_function_privilege('authenticated', p.oid, 'execute') as signed_in,
       has_function_privilege('anon', p.oid, 'execute')          as visitor,
       p.proconfig
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public' and p.proname in ('household_photo_use', 'rate_events_purge');
-- two rows, each t, f, f; household_photo_use with search_path="" and row_security=off
select has_function_privilege('anon', 'public.rls_auto_enable()', 'execute')          as anon_may,   -- f
       has_function_privilege('authenticated', 'public.rls_auto_enable()', 'execute') as signed_in; -- f
select evtname, evtenabled from pg_event_trigger where evtfoid = 'public.rls_auto_enable()'::regprocedure; -- as before
select jobname, schedule, active, command from cron.job where jobname = 'rate-events-purge';
-- rate-events-purge | 27 3 * * * | t | select public.rate_events_purge()
```

**After the first run** (the job's own, at 03:27 UTC; nothing needs to run by hand). pg_cron's `return_message` says
only `1 row`, not what was deleted: count instead.

```sql
select status, start_time, end_time from cron.job_run_details d join cron.job j using (jobid)
 where j.jobname = 'rate-events-purge' order by d.runid desc limit 3;   -- succeeded
select count(*) filter (where at < now() - interval '48 hours') as still_old, count(*) as total
  from private.rate_events;                                             -- still_old: 0, or what a run of 500 000 left
```

If a run by hand is wanted after all (for example to see its answer), run it in the SQL Editor, as the migration role,
which owns the function: `select public.rate_events_purge();` answers `{"deleted": n, "more": false|true}`. It is one
transaction: on a very large first backlog, at a quiet moment.

**Rolling back.** The app needs nothing back: without the functions the server lets every photo through. The rollback
in the migration's header removes the job and the two functions; the revoke is not rolled back (granting EXECUTE to
client roles again has no use). Deleted rate events are not needed by any limit (none looks back further than a day).

**If it aborts.** `db push` applies the file with its history row in one transaction: nothing of 0095 is applied. With
`canceling statement due to lock timeout` (5 s) something held a lock on one of the functions: rerun at a quieter
moment. A warning that pg_cron is not available leaves the function without its job: schedule it by hand
(`select cron.schedule('rate-events-purge', '27 3 * * *', 'select public.rate_events_purge()');`).

## 2q. Release 0096 (merging two wines keeps what is known about the wine that goes): after 0089, in any order with the app

**Applied to staging and production on 2026-12-29,** after both reviews and the owner's yes.

One file, `20270115000096_merge_keeps_data.sql`, applied with the owner's go after two reviews. It replaces one function,
`merge_wines`, with 0089's text and the parts marked `0096`: same signature, answer and grants, 0089's refusals and four
more (below). No table, column, trigger, policy or right changes, and applying it changes no row. It cannot bring back what earlier merges lost.

**What it does.** A merge deletes the wine that goes, and everything that still pointed at it went along. The header of the
file lists every table that points at a wine or a vintage. In short:

| What                                                                                                                                                                        | In a merge                                                                                                                                              |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Bottles (with photos and occasions), tastings, stars, where the data came from                                                                                              | moved, as before                                                                                                                                        |
| Years, wishes                                                                                                                                                               | combined, as before; two wishes for one year with different notes are refused                                                                           |
| **Grapes** and their shares                                                                                                                                                 | **were lost.** Now: a wine of the household without grapes gets them; one that has grapes keeps its own, never a mix                                    |
| **Prices looked up** (`vintage_valuations`)                                                                                                                                 | **were lost.** Now: all kept, one history for each year, each with its own date, pages and bottle size                                                  |
| **The own value and the wine profile** (`vintage_insights`)                                                                                                                 | **one was lost** when the wine that stays had only the other. Now each fills what is empty; where both have one, the one of the wine that stays is kept |
| **Alcohol** of a year, **the highest price** of a wish, **reminders** already sent, **bottle photos** sent in                                                               | **were lost** (a photo lost its wine). Now kept, never over what the wine that stays has                                                                |
| The wait after a price that was not found (`valuation_misses`)                                                                                                              | goes, on purpose (below)                                                                                                                                |
| A verified catalogue link and catalogue evidence, other names, a picture published for that wine, a published review, the wine's own history, claims of a request under way | go, on purpose: they are about that wine under its own name, or last minutes                                                                            |
| Points earned with a photo                                                                                                                                                  | stay with the person; the ledger is never rewritten and keeps naming the wine that is gone                                                              |

A database test compares that list with the database's own foreign keys, so a new table that points at a wine fails until
somebody decided what a merge does with it.

**What it refuses since 0096.** Nothing is changed, and the screen says why and what the person can do:

- `merge_photos_twice`: one wine would hold two active photo contributions (waiting, approved or used) of one person. Only
  the newest can be seen and withdrawn (0061), so an older one still waiting would be out of its sender's reach. What counts is
  the identity: the wine itself, or the catalogue wine it is verified to be, so a photo of a third wine, also in another
  household, can be the second one. The sender withdraws one, and the merge goes on. When both were used neither can be
  withdrawn, and both wines stay. That refusal is then permanent. It does no harm, as neither photo waits for anything any
  more, and a later migration can narrow it.
- `merge_photo_other_wine`: a photo already reviewed would come under a catalogue wine that its review, or a verified link or
  unlink of either wine, contradicts. Publishing accepts a photo of the wine itself (0085), so it could end up as the picture
  of a wine it is not. A photo nobody reviewed yet is left to its reviewer. A rejected or used photo cannot be withdrawn, so
  this one lasts until CELLR changes the review, which the text says.
- `merge_review_of_other`: another member's published review would be deleted. The caller's own still gives way, said before.
  It lasts as long as that review does: also when its author has left the household, and when two members each have one,
  neither of them can merge until the other's is gone. The text says so.
- `merge_lookup_running`: a price or profile of the wine that goes is being looked up and paid for (0087). It ends by itself
  within five minutes.

**The shared catalogue is never filled from a household.** When the wine that stays is a catalogue wine without grapes or
alcohol, those of the household's wine go: one household may not write what every household reads.

**The year that is held back.** After a price lookup that found nothing, CELLR waits 14 days before the next one for that
year, because each lookup costs money (0090). A merge ends that wait. The wait belongs to the question that was asked, with
the producer and name of the wine that goes in it. Under the name of the wine that stays it is another question, and the
server does not wait for it, so moving the row would change nothing except when both wines have exactly the same names. It
stays as 0090 decided. The most it can cost is one lookup, and only when a person asks for it.

**Not filled in.** An empty region, appellation, classification, country or bottle style of the wine that stays is not
taken from the wine that goes. They describe one wine together: half of one beside half of the other can be wrong (a region
in another country). The person can enter them on the wine that stays.

**Someone else changing the same wines at that moment.** The merge takes the years and then the grapes before the wines
themselves (0089 took only the wines and their wishes). A correction of a year, its alcohol or the grapes holds just that
row: without this the merge read the old value and deleted the new one with the wine, or moved what was known about 2015 to
a year that had just become 2016.

| Rows                                    | Lock                | Why                                                                                                                               |
| --------------------------------------- | ------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| The household                           | `for key share`     | first, as in 0089                                                                                                                 |
| Years and grapes of the wine that goes  | `for update`        | they are deleted; nobody may hold on to them                                                                                      |
| Years and grapes of the wine that stays | `for no key update` | only kept from being edited; rows that point at them (a bottle, a photo, a price) are added meanwhile as always                   |
| Years and grapes of a catalogue wine    | none beforehand     | the merge writes neither. A year it puts bottles on is taken `for key share`, so one being corrected at that moment is waited for |
| Both wines, in the order of their ids   | `for update`        | as in 0089; after it the years and grapes are taken once more, for what was added while the merge waited                          |

Before the years the merge takes, in this order: the locks that sending and withdrawing a photo take per person and wine
identity (of every member, and of whoever sent a photo of the wine that goes; for both wines), that wine's own pictures, its
photos, the catalogue links of both wines, and its tastings. That is the order in which a picture is published (picture, then
photo), a photo is reviewed (photo, link, wine) and a review is published (tasting, then the wine it is about). Everything
refused is checked once, after all of these and both wines are held. If the wine that stays was linked to another catalogue
wine in between, the merge is undone (40001 `merge_photos_changed`) and trying again works.

Years first is also the order in which a bottle, a tasting, a value or a price is added (year, then wine), so one of those
and a merge wait for each other in turn. One for the wine that goes that comes during a merge waits, and is refused because
its wine is gone.

**Apply 0096 before the app's release if possible.** Nothing breaks in the other order: the old server and apps call the same
function and get the same answer, and one of the four new refusals as a general error. The new ones
add one sentence before a merge ("If you set your own value on both wines for the same year, the one on … stays and the
other goes."), which is true for 0089's function too, and what this choice would lose: grapes or alcohol, and published
reviews (`GET /wines/:id/merge?into=`, read only). Those are 0096's losses. Until 0096 is applied the old function also
loses the grapes and alcohol that a household's own empty wine would now get, and another member's published review (the new
screen counts only the person's own), without the screen saying so.

**Before you start.** Two reviews and the owner's yes; the checks are green on the head; a recent production backup is
checked (`BACKUP-RECOVERY.md`). `pnpm exec supabase migration list --linked` shows **0095 as the last version applied remotely**, with
`20270115000096` the only one that is local and not remote. The dry run below must name **exactly one file**. Anything else:
**stop** (`db push` would send an earlier release along). The file is the one that was reviewed: its blob is the hash the
two reviews and the owner's yes name.

```bash
git fetch origin
git hash-object supabase/migrations/20270115000096_merge_keeps_data.sql                # this is what is sent
git rev-parse origin/main:supabase/migrations/20270115000096_merge_keeps_data.sql      # the same, once it is merged
git rev-parse <PR head>:supabase/migrations/20270115000096_merge_keeps_data.sql        # before that: the reviewed commit
```

Another hash means another text: stop, and have that one reviewed. Then, read-only, on each target:

```sql
-- the function is exactly 0089's: true. False: somebody changed it since; stop, this release would undo that change
-- (without carriage returns, which a file applied from Windows may have)
select md5(replace(prosrc, E'\r', '')) = 'f3748e1c0470358a1a797472865e4382' as is_0089
from pg_proc where oid = 'public.merge_wines(uuid, uuid)'::regprocedure;

-- write these numbers down
select (select count(*) from public.wines) as wines, (select count(*) from public.wine_grapes) as grapes,
       (select count(*) from public.vintage_valuations) as prices, (select count(*) from public.vintage_insights) as insights,
       (select count(*) from public.wishlist_items) as wishes, (select count(*) from public.drink_notices) as reminders,
       (select count(*) from public.bottle_photo_submissions) as photos;
```

**Apply it, staging first, then production,** as in §2: `migration list`, `db push --linked --dry-run --skip-vault` (exactly
`20270115000096_merge_keeps_data.sql`), `db push --linked --skip-vault`, then `migration list` again and
`pnpm db:types:check` (no difference: the signature is the same). Then, read-only:

```sql
select md5(replace(p.prosrc, E'\r', '')) = 'e15617ce304eb43208b0aed083f38ce0'         as is_0096,    -- t
       p.prosecdef and p.proconfig = array['search_path=""']                           as settings,   -- t
       has_function_privilege('authenticated', p.oid, 'execute')                       as signed_in,  -- f
       has_function_privilege('anon', p.oid, 'execute')                                as visitor,    -- f
       has_function_privilege('service_role', 'public.merge_wines_as_user(uuid, uuid, uuid)', 'execute') as server -- t
from pg_proc p where p.oid = 'public.merge_wines(uuid, uuid)'::regprocedure;
```

and the numbers again: the same as before, apart from what people did in between.

**On staging, with a test account,** before production: enter a wine with grapes, a year and your own value; enter it again
under another name with the same year and no grapes; merge the first into the second. The second has the grapes and the
value.

**Rolling back** is a new migration with 0089's text of the function. It takes nothing back: what was kept stays kept.

**If it aborts.** `db push` applies the file with its history row in one transaction: nothing of 0096 is applied. Rerun it.

**Known and accepted.**

- A price lookup whose claim ran out (five minutes) and that still answers after the merge is lost: its wine is gone.
- A reviewer can still bring two photos of one person under one catalogue wine, by linking a wine or by approving a rejected
  photo, during a merge or without one. The merge looks at what is there when it holds its rows.
- A photo that was used for the picture of the wine that goes stays "used" when that picture goes with the wine, as before: its
  sender cannot withdraw it, and it counts as their photo of the wine that stays.
- Sending a photo of the wine that goes while it is being merged waits, and then fails because that wine is gone. Nothing is
  kept of it, and the person can send it for the wine that stays.
- The person's own published review gives way when its tasting moves to another wine (0052); they can publish it again there.
  The merge screen says so before it is confirmed, with the number.
- A grape that is being added to the wine that stays at that very moment, written but not yet checked against its wine, is
  invisible to the merge. It then stands beside the grapes that were copied, and can be taken off by hand. (On the wine that
  goes, that same write is refused.) A fix is to save a wine's grapes as one statement that takes the wine first.
- A write that takes the wine first and one of its years later can meet a merge head-on: bottles of two years of the wine that
  goes added in one go (an import, a scan session). The database aborts one side whole
  (40P01). A merge then says "Someone else was changing this wine at the same moment", and trying either again works. Case x
  of `scripts/db-avatar-and-merge-concurrency.sh` tries it. A photo sent in no longer can (cases y to ac), unless something
  writes its row without the function (case w).
- Someone whose photo of the wine that goes was rejected can earn its points once more by sending a photo of the wine that
  stays: the ledger still names the wine that is gone. A photo that waits, was approved or was used blocks that, as before.
- A merge can meet a member's account deletion on one more kind of row (reminders). As in §2j, the database then aborts one
  side whole (40P01), and trying again works.
- There is no undo of a merge, and the screens say so.

## 2r. Release 0098 (storage for checked wine profiles that everyone with the same wine may use): nothing calls it yet

**Applied to staging and production on 2026-12-29,** after both reviews and the owner's yes.

**What it does.** `20270117000098_checked_wine_profiles.sql` only adds:

- `private.checked_wine_profiles`: one row per exact wine, with the English and the Dutch profile, the versions of the rules
  that made them, a revision and a withdrawal;
- `private.checked_profile_claims`: who is making one right now, as fingerprints and a token, for five minutes;
- `bottle_images.label_reading`: what the server read on that label, for the check only. It has to wait somewhere: the
  person confirms the wine in a request after the scan's, and the profile is made after that one has answered, or later
  still, on a tap. What the phone sends back as "read" is the phone's word;
- `vintage_insights.checked_profile_id` and `checked_wine`: which shared profile a household uses, and a fingerprint of its
  own wine as it was then;
- seven functions for the service role: `record_label_reading`, `use_checked_wine_profile` (the exact lookup),
  `household_checked_wine_profile`, `claim_…`, `release_…` and `publish_checked_wine_profile`, and
  `admin_withdraw_checked_wine_profile`.

No existing function, policy or right changes. People get no right to the tables, the functions or to write the columns;
their own household can read the columns, as it reads the rest of those rows. **No server calls any of it, so applying it
changes nothing for anybody**, and it does not need to be applied before there is a server that does.

**What keeps its promises.**

| Promise                           | Kept by                                                                                                                                                                                                                                                                                                                                                                    |
| --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Exactly the same wine             | A unique key over the whole identity; the bottle's producer, name, type, country, place, year and size are compared again                                                                                                                                                                                                                                                  |
| Nothing personal                  | A fixed list of keys at each level, and no household, person, photo or scan in either private table. Nothing lists or searches profiles                                                                                                                                                                                                                                    |
| One payment                       | The claim: per exact wine, language and version of the identity rules one token is valid at a time. Of any number of requests at once one gets it, and whoever comes later is told that it is there. A refused publication gives it back. The exceptions are listed below                                                                                                  |
| A withdrawal is final             | It empties both languages of every version of the identity rules in one step, and is checked at every read, claim and publication, whatever the version. A publication and a withdrawal of one wine take one lock, so neither slips in between. Only the by-hand step below ends it, and then the profile is made anew                                                     |
| Only with permission              | Sharing takes a bottle the person added, a photo they took and consent `wine` in exactly the wording the server names. `publish_…` looks after its last wait for a person or a wine, and holds the membership and the consent until it is done: withdrawing the consent or leaving comes before it and is found, or waits and comes after                                  |
| A deleted account leaves nothing  | The reading goes with the photo (0085); nobody whose deletion runs can share. A household takes its links and fingerprints along. A profile that was shared stays: it says nothing about them                                                                                                                                                                              |
| An edited or merged wine loses it | `checked_wine` no longer fits. It is taken in the same look as the comparison with the identity, so a correction in between never gets the profile of the wine it was. `merge_wines` (0089, and 0096) does not carry the link to the other wine, which is right: the next exact lookup finds what fits, without paying. `merge_wines` is not replaced here, so 0096 stands |

**When one wine is paid for more than once.** The claim holds one payment per identity, language and version of the rules, for as
long as it is valid. So there is another payment:

- when the claim ran out before the publication (300 seconds): the next one gets a claim of its own;
- for the second language, once;
- when the identity rules or the profile rules have a new version, once per version and language;
- when `publish_…` refused, for whoever asks next;
- after a withdrawal was ended by hand;
- when there is no evidence from outside (see below): each household that has such a wine pays for its own profile.

**Which wines are shared (decided by the owner).** A wine is shared after one scan, and only when our own dataset or a public
website knows that exact wine. Everything else, such as a label somebody printed for a wedding or a wine nobody knows, stays
private in each household that has it, however many households scan it. `publish_checked_wine_profile` stores and shares
nothing unless `p_known_outside` is `true`. Otherwise it answers `private`: no row, no fingerprint, the reading of the label
is emptied and the claim is given back. The household keeps its own profile.

**How the server decides `p_known_outside`.** The database cannot check it, so this is a condition for the server's code (a later
pull request, with tests). The server computes it itself, from evidence it holds itself. It is `true` only with one of these:

- an exact match in the dataset on producer and wine name, and on the vintage where that matters. A near match is none;
- a page the server fetched itself, whose text names both the producer and the whole wine name as it stands in the identity. A
  producer's page about its "Reserva" is no evidence for a label that reads "Reserva voor Opa".

It never comes from the model's own `sources` list or anything else the model says, and never from the request. What households
typed or scanned is no evidence either, not even when several did. In doubt it is `false`. When the server knows that it has no
evidence, it need not publish at all: it gives the claim back (`release_…`) and empties the reading of the label itself
(`record_label_reading` with null), because giving the claim back leaves the reading where it is, and so does a refusal. The
same goes for a claim that answers `private`: the server empties the reading there too.

**What the database cannot check**, and the server must: that the size was read or chosen and is not a default, the colour
and the release, that the place is the whole one ("Rioja" for a "Rioja Alavesa" passes), and that the profile passed
`checkSharedProfile`. The database refuses more than it has to in two cases, and such a wine stays private: a name or
producer that it normalises differently from the domain (a few letters outside Latin), and a place that the domain keeps
under another spelling than the household has ("Californië", "Westkaap", "Lower Austria", "IGP Oc"). A wine without a country
is a third. None of these is an error: the lookup answers `none` and the claim `private`, without a claim. The same answers
come for a bottle that really is another wine; the database cannot tell the two apart. The claim answers `private` too when the
bottle or its photo is somebody else's, the person gave no permission in that wording, or its front photo has no reading.
An identity or a reading that is too long is refused as `invalid_identity` or `invalid_reading`, before any table is asked.

**Conditions for the first server that calls it.**

- The text of a label never reaches the research prompt: not as an instruction, and not as a fact to repeat. The prompt gets
  the confirmed fields only, and those as data.
- The identity it sends holds the domain's own match strings (`CheckedWineIdentity.match`), never the shown ones or a
  normalisation of its own. `apps/web/src/server/insights/checked-identity-sql.test.ts` and the database's test share one
  list of wines that says which.
- When the claim answers `private` it may have a profile researched for this household only, and it never publishes that one.
- It decides `p_known_outside` as above.
- A wine that `publish_…` refused is not asked for again by itself: the claim is free at once. An error is something else (a
  deadlock, a timeout, or `55P03` when the person is leaving the household at that moment): nothing changed and the claim
  stands, so it may publish once more with the same token.
- Its research has a time limit well under the 300 seconds of a claim, with room left for the check and the publication. After
  that the claim is somebody else's, and the wine is paid for twice.
- It calls these functions with a statement timeout. `55P03`, `40P01` and a timeout mean "try again with the same token", never
  "drop the paid profile".
- It holds its `ai_spend_claims` row (0087) until after the publication. A merge (0096) refuses while that claim runs, so
  the two cannot deadlock as long as the claim has not expired; after that, the rule above covers it.
- A second language for the same bottle takes a new scan: a publication empties the reading, and without one the claim answers
  `private` (or `ready`, when that language is there already).
- And those of `RECOGNITION-ROADMAP.md` (B), such as a measured label reader or a second scan.

**When the identity rules get a new version.**

- A household keeps reading a profile made under the older version, through the link it has. When the new version ships because
  the old one took two wines for one, raise the profile rules with it, or delete the old rows that are not withdrawn
  (`withdrawn_at is null`). Never delete the withdrawn ones: they are the withdrawal, and without them the wine can be shared
  again. A later migration can also give the read a lowest version.
- A version that changes the normalised words themselves gives the wine another `wine_key`. Withdrawals do not follow by
  themselves: that version needs a migration that carries them along.

**Known limit.** A household with a bottle and a magnum of one vintage gets no shared profile for it: a profile belongs to one
size, and the household has one place for both. Its own profile counts.

**Version order.** `db push` refuses a version older than the newest applied one, and 0094 to 0097 are numbers of open work.
So 0098 goes after them. A number that is given up is taken out of the check below in the same pull request.

**Before you start.** The pull request is approved; a recent production backup is checked (`BACKUP-RECOVERY.md`). On each
target `pnpm exec supabase migration list --linked` shows 0094, 0095, 0096 and 0097 and every older file of the
checkout as applied, and nothing newer. **Anything else: stop**, and compare with §5. Read-only, on each target:

```sql
select (select count(*) from supabase_migrations.schema_migrations
         where right(version, 6) in ('000094', '000095', '000096', '000097')) as before_it,
       (select max(version) from supabase_migrations.schema_migrations) as newest,
       to_regclass('private.checked_wine_profiles') is null and to_regclass('private.checked_profile_claims') is null as new,
       (select count(*) from public.bottle_images) as photos,
       (select count(*) from public.vintage_insights) as insights;
```

`before_it` is 4, `newest` ends in `000097` and `new` is `t`. Keep the counts: they are the same afterwards.

**Measure the lock on staging first.** The step takes `bottle_images` and `vintage_insights` for itself, from its first change of
them until it is finished: scans, photos and the pages of a wine wait. `lock_timeout` bounds only how long the step waits to
get them, not how long it keeps them. That time grows with the rows, because the checks on the new columns read both
tables once. On staging, before applying, as the database owner in `psql`, with nothing kept:

```text
begin;
\i supabase/migrations/20270117000098_checked_wine_profiles.sql
select clock_timestamp() - now() as at_most;
rollback;
```

`at_most` is longer than the lock, never shorter. Compare the counts of photos and insights above with production's, and
multiply when production has more. **More than 2 seconds for production: stop** and ask the owner. Then apply it in a quiet
hour, with nobody scanning, on production too.

**Step 1. Apply 0098, staging first, then production,** from a checkout of the pull request's head, as in §2:
`migration list`, `db push --linked --dry-run --skip-vault` (exactly `20270117000098_checked_wine_profiles.sql`),
`db push --linked --skip-vault`, then `migration list` again and `pnpm db:types:check`. Then, read-only:

```sql
select p.proname,
       has_function_privilege('service_role', p.oid, 'execute')  as server,
       has_function_privilege('authenticated', p.oid, 'execute') as signed_in,
       has_function_privilege('anon', p.oid, 'execute')          as visitor
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and (p.proname like '%checked_wine_profile' or p.proname = 'record_label_reading');
```

gives seven rows, each `t, f, f`.

```sql
select (select count(*) from private.checked_wine_profiles) as profiles,
       (select count(*) from private.checked_profile_claims) as claims,
       (select count(*) from public.bottle_images where label_reading is not null) as readings,
       (select count(*) from public.vintage_insights where checked_wine is not null) as links,
       has_table_privilege('authenticated', 'private.checked_wine_profiles', 'select') as readable,
       has_column_privilege('authenticated', 'public.bottle_images', 'label_reading', 'update') as writable;
```

gives `0, 0, 0, 0, f, f`, and the counts from before are the same.

```sql
select count(*) from information_schema.columns
where table_schema = 'public' and table_name = 'vintage_insights' and column_name = 'checked_identity';
```

gives `0`: an earlier draft of this step had that column, and it must not be the one that was applied.

**Step 2. Merge.** Nothing changes for anybody. Switching it on is a later change of the server, with its own approval.

**Taking a profile back, once it is used.** `select public.admin_withdraw_checked_wine_profile('<id>', '<reason>', '<administrator>')`
as the service role; the reason is one word such as `wrong_wine` or `personal_label`, never a story: it goes to
`catalog_audit`. The normalised producer and name stay in the row, or the next scan would share it again. **Note each
withdrawal outside the database** the moment it is made, with the private backup records and never in the repository; a restore
forgets it otherwise:

```sql
select to_jsonb(c) - array['id', 'identity_key', 'wine_key', 'profile_en', 'profile_nl', 'revision', 'created_at', 'updated_at']
from private.checked_wine_profiles c
where c.wine_key = (select o.wine_key from private.checked_wine_profiles o where o.id = '<id>');
```

A wine has a row for each version of the identity rules it was shared under. The withdrawal and the note are of all of them.

**Ending a withdrawal, by hand.** Only when it was a mistake, or when the normalised words themselves are somebody's name and
must go. The owner runs, and accepts that the wine may be shared again with a profile that is made anew:

```sql
delete from private.checked_wine_profiles                                                   -- 1 row per version
 where wine_key = (select o.wine_key from private.checked_wine_profiles o where o.id = '<id>') and withdrawn_at is not null;
insert into public.catalog_audit (action, detail) values ('allow_checked_profile', jsonb_build_object('profile', '<id>'));
```

**After a restore from a backup.** The backup does not know the withdrawals made after it: their texts are back, or the wine is
free to be shared again. Before any traffic reaches the restored database, make them again with the notes since the backup
(all notes will do too), as one JSON array. If the old database can still be read, take them from there: the first query
above, with `where c.withdrawn_at is not null`. As the database owner, both statements in one transaction. The second makes a
withdrawal under one version of the identity rules one under every version, also when the note names only one:

```sql
begin;
insert into private.checked_wine_profiles as c
       (identity_rules, producer, name, country_code, place, wine_type, colour, vintage, volume_ml, release, withdrawn_at)
select w.identity_rules, w.producer, w.name, w.country_code, w.place, w.wine_type, w.colour, w.vintage, w.volume_ml, w.release, w.withdrawn_at
  from jsonb_to_recordset('<the array>'::jsonb) as w(identity_rules int, producer text, name text, country_code text, place text,
       wine_type public.wine_type, colour text, vintage text, volume_ml int, release text, withdrawn_at timestamptz)
on conflict (identity_key) do update
   set withdrawn_at = coalesce(c.withdrawn_at, excluded.withdrawn_at), profile_en = null, profile_nl = null,
       revision = c.revision + 1, updated_at = clock_timestamp();
update private.checked_wine_profiles c
   set withdrawn_at = w.withdrawn_at, profile_en = null, profile_nl = null, revision = c.revision + 1, updated_at = clock_timestamp()
  from (select x.wine_key, min(x.withdrawn_at) as withdrawn_at from private.checked_wine_profiles x
         where x.withdrawn_at is not null group by x.wine_key) w
 where c.wine_key = w.wine_key and c.withdrawn_at is null;
commit;
```

The first gives as many rows as the array has. It may all be run twice. If a note is missing, the server's switch for
shared profiles stays off until the owner has decided.

**Rolling back.** Nothing calls it, so it can stay. Removing it is a later forward migration (the functions, the columns, then the two tables), and only when no deployment uses it; the columns and tables are empty until then.

**If step 1 aborts.** `db push` applies the file with its history row in one transaction: nothing of 0098 is applied. With
`canceling statement due to lock timeout` `bottle_images` or `vintage_insights` was busy: each gets
nullable columns, and the check on them reads the table once. Rerun at a quieter moment, and do not raise the limit.

## 2s. Release 0097 (a failed scan never counts): any order with the app, after 0094, 0095 and 0096 (§2o in the comment of the file)

**Applied to staging and production on 2026-12-29,** after both reviews and the owner's yes.

One pull request ("feat/fair-scans", B9) with one file, `20270116000097_scan_reservations.sql`, applied only with the
owner's go and after two strict reviews of the migration. It only adds two functions for the service role:
`reserve_app_rate_limit` (counts one scan exactly as `consume_app_rate_limit` does, under the same per-person lock, and
answers the event's id, or null when the budget is spent) and `release_app_rate_limit` (gives one such event back:
only the person's own, only `app:scans`, only one of the last 120 seconds, only once, and at most 20 per person in
any hour, remembered as events of the bucket `scan_giveback` in `private.rate_events`). No table, budget or right
changes; the only rows it writes are those events, and only when the server calls it. How the app uses them: [`SCAN-COUNTING.md`](SCAN-COUNTING.md).

**The order with the app is free.** The server that is live today never calls the two functions. The new server works
without them: when `reserve_app_rate_limit` is missing (`PGRST202`, or a `42883` that names it) it counts each scan up front with
`consume_app_rate_limit`, exactly as before, so it is never more open. Only with 0097 does a failed scan give its place
back.

**Version order: 0094, 0095, 0096, then 0097.** 0094, 0095 and 0096 (the wine-merge fix) go first: `db push` refuses
a version older than the newest one applied without `--include-all`, so 0097 applied before any of them would block
it. If one of them is not applied on a target yet, apply it there first (its own runbook), or wait.

**Before you start.** The pull request is approved, with two strict reviews of the migration and the owner's go. On
each target `pnpm exec supabase migration list --linked` shows 0096 (the wine-merge fix) as the last version applied
remotely. **Anything else: stop**, and compare with §5. The branch contains 0094, 0095 and 0096 from `main` (merge
`main` in once they are merged): `ls supabase/migrations` shows them before `20270116000097`, and the checks,
`pnpm db:types:check` among them, are green on the head. Push from a checkout of exactly that head. **Never answer a
differing history with `migration repair`.** Then, read-only, that neither function exists yet (a function of the same
name would make the push abort) and that no give-back was ever counted:

```sql
select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname in ('reserve_app_rate_limit', 'release_app_rate_limit');
-- no rows; anything else: stop

select count(*) from private.rate_events where bucket = 'scan_giveback';
-- 0; anything else: stop
```

**Apply it, staging first, then production,** as in §2: `migration list`, `db push --linked --dry-run --skip-vault`
(exactly `20270116000097_scan_reservations.sql`), `db push --linked --skip-vault`, then `migration list` again and
`pnpm db:types:check`. Then, read-only:

```sql
select p.proname,
       has_function_privilege('service_role', p.oid, 'execute')  as server,
       has_function_privilege('authenticated', p.oid, 'execute') as signed_in,
       has_function_privilege('anon', p.oid, 'execute')          as visitor,
       p.prosecdef                                               as definer,
       p.proconfig = array['search_path=""']                     as empty_path,
       position('scan_giveback' in p.prosrc) > 0                 as counts_give_backs
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname in ('reserve_app_rate_limit', 'release_app_rate_limit');
-- two rows: release_app_rate_limit t, f, f, t, t, t; reserve_app_rate_limit t, f, f, t, t, f

select bucket, budget, window_seconds from private.app_rate_limits() order by bucket;
-- the same rows as before the push: 0097 changes no budget
```

Do not call the functions on production to try them: a reservation is a counted scan of a real person. The database
test (`supabase/tests/99_scan_reservations.test.sql`) and the concurrency script
(`scripts/db-scan-reservation-concurrency.sh`) show their behaviour in CI.

**Rolling back: the app only.** A server without the B9 code never calls the functions; with them gone it counts up
front again. Dropping them is a later forward migration, once no deployment calls them.

**If it aborts.** `db push` applies the file with its history row in one transaction: nothing of 0097 is applied. The
file takes no table lock; a failure is most likely a function of the same name that already exists. STOP, compare with
§5 and report; do not work around it.

## 2t. Release 0099 (a small version of the library's bottle pictures): after 0098, in any order with the server; the app build last

**Applied to staging and production on 2026-12-29,** after both reviews and the owner's yes. Step B (the button) comes once the server of this release is live.

**What it does.** `20270118000099_bottle_art_small.sql` only adds: one empty column (`wine_bottle_art.small_path`, with a
unique index), and the file type WebP in the private bucket `bottle-art`. Two checks keep a file one picture's: a small
version is called `<wine id>/<picture id>-small.webp` and nothing else, and no picture itself may end in `-small.webp`.
The second one looks at the pictures that are there: the server has only ever written `.png` and `.jpg`. Two functions are replaced so that the second file follows the first: `private.may_read_bottle_art` (whoever
may read the picture now may read its small version, nobody else) and `private.queue_bottle_art_file` (a deleted picture
puts both files on the list the server clears). No row, file, policy or size limit changes.

**The order with the server is free.** Without 0099 the server answers a question for the small version with the picture
itself, an upload keeps only the picture and logs `bottle_art_small_not_kept`, and the button says that the migration is
missing. The server from before ignores what 0099 adds.

**Before you start.** The pull request is approved; a recent production backup is checked (`BACKUP-RECOVERY.md`). On each
target `pnpm exec supabase migration list --linked` shows 0098 as the last version applied remotely. **Anything else:
stop**, and compare with §5. Push from a checkout of exactly the approved head, with its checks green. Then, read-only, on
each target:

```sql
select count(*) as already_there from information_schema.columns
 where table_schema = 'public' and table_name = 'wine_bottle_art' and column_name = 'small_path'; -- 0
select count(*) as in_the_way from public.wine_bottle_art where path like '%-small.webp';         -- 0
select public, file_size_limit, allowed_mime_types from storage.buckets where id = 'bottle-art';
-- f, a limit (write it down), and exactly {image/png,image/jpeg}: 0099 replaces this list, so another type would be lost
```

**Anything else: stop.**

**Step A. Apply it, staging first, then production,** as in §2: `migration list`, `db push --linked --dry-run --skip-vault`
(exactly `20270118000099_bottle_art_small.sql`), `db push --linked --skip-vault`, then `migration list` again and
`pnpm db:types:check`. Then, read-only:

```sql
select has_column_privilege('authenticated', 'public.wine_bottle_art', 'small_path', 'select') as member_reads,  -- t (RLS)
       has_column_privilege('authenticated', 'public.wine_bottle_art', 'small_path', 'update') as member_writes, -- f
       has_column_privilege('anon', 'public.wine_bottle_art', 'small_path', 'select')          as visitor_reads, -- f
       has_function_privilege('anon', 'private.may_read_bottle_art(text)', 'execute')          as visitor_asks;  -- f

select public, file_size_limit, allowed_mime_types from storage.buckets where id = 'bottle-art';
-- f, the limit of before, {image/png,image/jpeg,image/webp}

select conname, convalidated, pg_get_constraintdef(oid) from pg_constraint
 where conrelid = 'public.wine_bottle_art'::regclass
   and conname in ('wine_bottle_art_check', 'wine_bottle_art_small_check', 'wine_bottle_art_original_check') order by 1;
-- three rows, each t: path in its wine's folder (as before); path not ending in -small.webp;
-- small_path = wine_id || '/' || id || '-small.webp'

select i.indisunique, i.indisvalid, pg_get_indexdef(i.indexrelid) from pg_index i
 where i.indexrelid = 'public.wine_bottle_art_small_path_key'::regclass; -- t, t, on (small_path)

select p.proname, p.prosecdef, p.proconfig, md5(replace(p.prosrc, chr(13), '')) from pg_proc p
 where p.oid in ('private.may_read_bottle_art(text)'::regprocedure, 'private.queue_bottle_art_file()'::regprocedure) order by 1;
-- may_read_bottle_art,   t, {search_path=""}, 2027f73f934bec7ee8180b2847da4a41
-- queue_bottle_art_file, t, {search_path=""}, a8557bf343ab36d4260333494b86f923

select tgenabled, pg_get_triggerdef(oid) from pg_trigger
 where tgrelid = 'public.wine_bottle_art'::regclass and tgname = 'wine_bottle_art_file_gone';
-- O, AFTER DELETE ... FOR EACH ROW EXECUTE FUNCTION private.queue_bottle_art_file()
```

**Step B. Make the small versions of the pictures that are there,** once the server of this release is live. **On staging
first, once:** press the button on a deployment that runs on staging, and see that it says at least one was made (upload a
picture there first when there is none). CI proves that sharp's Linux binary is among the files of the two functions and
starts (`apps/web/scripts/sharp-trace-check.mjs`), not that it does on Vercel itself. Then on production: on
`/admin/bottle-photos`, "Small versions", press the button until it says that was the end of the list. It takes at most 20
at a time, changes no picture, and can be pressed again at any moment. A picture that could not be made is counted and is
shown as it is. A file that was stored just before the function was stopped is written over by the next press; only when
its picture is removed before that, the small file stays behind: private, under 150 kB, and shown nowhere.

**Step C. Only then the first app build that asks for small versions.** A phone that was answered with the original keeps it.

**Rolling back: the server only.** The server from before reads the picture itself. The small files stay behind it, are
cleared with their picture, and harm nothing. Removing the column is a later forward migration.

**If it aborts.** `db push` applies the file with its history row in one transaction: nothing of 0099 is applied. With
`canceling statement due to lock timeout` `wine_bottle_art` was busy; rerun at a quieter moment. With `violates check
constraint "wine_bottle_art_original_check"` a picture has a name the server never gave: stop, and look at that row.

## 2u. Release 0100 (a household corrects who made its own wine): after 0099, migration first, then the server, the app build last

One file, `20270119000100_correct_wine_producer.sql`, applied with the owner's go after two reviews. It adds one function for
the server's service role, `correct_wine_producer`, and replaces one trigger function, `private.wines_guard_identity`, with
0030's text and one more narrow way through it. No table, column, policy or right changes, and applying it changes no row.

**Why.** Somebody who entered "Gewurztraminer" as the producer could not correct it anywhere: only an admin could. Renaming
the producer is no answer. A producer is a row that other wines hang under too: all of the household's wines by that maker,
or, for a producer of the shared catalogue, everybody's. So the one wine is hung under another producer, which the server
finds or makes as it does when a wine is added.

| What                                                                                                                                   | At a correction                                                                                         |
| -------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| The wine's id and address, bottles and places, tastings, wishes, stars, photos, grapes, years, alcohol, region, other names, reminders | stay                                                                                                    |
| The household's **own value**                                                                                                          | stays                                                                                                   |
| The **AI profile**, the **prices looked up**, "no price was found" and its wait                                                        | go: they are about the maker that was wrong. Nothing is looked up again by itself; a person asks for it |
| The admin's verified link to a catalogue wine, or the remembered "it is not that one"                                                  | goes. An admin can link the wine again                                                                  |
| Catalogue evidence                                                                                                                     | goes, by the trigger of 0024                                                                            |
| The credit of an outside record                                                                                                        | unlinked and kept as history when that record names another maker; stays when it names the new one      |
| The producer that was wrong                                                                                                            | stays, also when no wine is left under it: it is offered to nobody else and harms nothing               |

**What it answers.** `corrected`, or a refusal with nothing changed: `not_found` (no such wine for this person), `shared` (a
catalogue wine), `stale` (somebody else changed the maker), `conflict` (the household or the shared catalogue has this wine
under the right maker: the person wants to merge the two, and the answer names the other), `busy` (a price or profile of it
is being paid for, which ends within five minutes, 0087), `reviewed` (a member's published review rests on a tasting of it;
the author takes it back first, since a review names the wine to strangers and its words are its author's).

**Reviews that are hidden or removed.** A moderator can put a hidden review back as long as it hangs on a tasting. It is about
the wine as it was named, so on a corrected wine it would come back under the wrong maker. A correction therefore
detaches every review of that wine that is not published, as 0052 does when a tasting moves to another wine: its text, its
reason and the moderator's decision stay in the table, and it cannot be published again. A review being published for the
first time, hidden or put back at that very moment is waited for first. One being published again from another tasting can
meet the correction head-on instead (below).

**Beside 0094 to 0099, which are installed on staging and on production.** It uses nothing of them, so the same file also
works on a database built without them, such as a restored older copy:

- **0096 not installed** (the merge is 0089's): a merge and a correction of the same wine can meet head-on, because 0089 takes
  the wine before its years. The database then undoes one of the two whole (40P01) and trying again works.
  **0096 installed:** both take the link, the tastings, the years and then the wine, so one waits for the other.
- **0098 not installed:** there is no link to a profile shared by everyone, so nothing can be left.
  **0098 installed:** the link stands in the household's row of `vintage_insights` (`checked_profile_id` and
  `checked_wine`, the fingerprint of the wine it was compared with). The correction deletes that whole row and makes a new
  one with only the own value, so the link goes, and the household no longer counts as one that has that exact wine. The function names none of
  those columns, so it is the same text on both databases. If a profile is being shared at that very moment, 0098 keeps the
  fingerprint of the wine as it was when it was compared, producer included: a link written after the correction does
  not fit the wine any more and does not count. The shared profile itself, which other households may use, is not touched.

**The order with the server.** Nothing breaks either way. The new server asks the database whether the function is there and
only then tells the website and the app that the producer can be corrected; the old server never calls it. An app from
before sends no producer, and works as it did. A new app with an old server is never told that it can, so it shows no field.

**Before you start.** Two reviews and the owner's yes; the checks are green on the head; a recent production backup is
checked (`BACKUP-RECOVERY.md`). `pnpm exec supabase migration list --linked` shows **0099 as the last version applied
remotely**, with `20270119000100` the only one that is local and not remote. The dry run below must name **exactly one
file**. Anything else: **stop**. The file is the one that was reviewed:

```bash
git fetch origin
git hash-object supabase/migrations/20270119000100_correct_wine_producer.sql                # this is what is sent
git rev-parse <PR head>:supabase/migrations/20270119000100_correct_wine_producer.sql        # the reviewed commit: the same
```

Then, read-only, on each target:

```sql
-- the guard is exactly 0030's: true. False: somebody changed it since; stop, this release would undo that change
-- (without carriage returns, which a file applied from Windows may have)
select md5(replace(prosrc, E'\r', '')) = 'fd97eab74af12c41e43a6ec1c0088758' as is_0030
from pg_proc where oid = 'private.wines_guard_identity()'::regprocedure;

-- write these numbers down
select (select count(*) from public.wines) as wines, (select count(*) from public.producers) as producers,
       (select count(*) from public.vintage_insights) as insights, (select count(*) from public.vintage_valuations) as prices,
       (select count(*) from public.wine_links) as links;
```

**Apply it, staging first, then production,** as in §2: `migration list`, `db push --linked --dry-run --skip-vault` (exactly
`20270119000100_correct_wine_producer.sql`), `db push --linked --skip-vault`, then `migration list` again and
`pnpm db:types:check`. Then, read-only:

```sql
select p.proname,
       md5(replace(p.prosrc, E'\r', '')) = case p.proname when 'wines_guard_identity' then '6b6aa230c2eeb7c3516ddc66d668c7a6'
                                             else '2526cfa74eda4d8131a33ef801b4a661' end as is_0100,
       p.prosecdef                                               as definer,
       has_function_privilege('service_role', p.oid, 'execute')  as server,
       has_function_privilege('authenticated', p.oid, 'execute') as signed_in,
       has_function_privilege('anon', p.oid, 'execute')          as visitor
from pg_proc p
where p.oid in ('public.correct_wine_producer(uuid, uuid, uuid, uuid)'::regprocedure, 'private.wines_guard_identity()'::regprocedure)
order by p.proname;
-- correct_wine_producer: t, t, t, f, f. wines_guard_identity: is_0100 t, definer f (its rights are those of any trigger function)

select tgenabled from pg_trigger where tgrelid = 'public.wines'::regclass and tgname = 'wines_immutable';  -- O: the guard is on
```

and the numbers again: the same as before, apart from what people did in between.

**Stop rules.** Stop, and apply nothing further, when a check above gives another answer; when staging's test below differs
from what it says; or when, after production, a producer changes that nobody corrected. The switch to stop corrections is
to close the function to the server:
`revoke execute on function public.correct_wine_producer(uuid, uuid, uuid, uuid) from service_role;` (undo it with the
matching `grant`). From that moment every correction is refused with nothing changed ("The producer can't be corrected here
yet"). The field itself goes a little later: a running server asks again whether the function is open after five minutes, or
at once after such a refusal, and a page that is already open keeps its field until it is loaded again. Opened again,
the field is back within a minute. It is a change to a database, so it needs the owner's go like any other.

**On staging, with a test account,** before production: enter a wine with the producer "Gewurztraminer", a year, a bottle
and your own value; enter a second one with the same producer. Correct the producer of the first to an invented maker. The
first has that maker, its bottle and your own value, and no profile or price; the second still says "Gewurztraminer". Try it
on a wine of the shared catalogue: there is no field for it.

**Rolling back.** The server of before does not call the function. A new migration can drop it and put 0030's guard back.
Corrections already made stay, and what was cleared was only ever looked up: it is asked for again.

**If it aborts.** `db push` applies the file with its history row in one transaction: nothing of 0100 is applied. Rerun it.

**Known and accepted.**

- A server from before 0100 reads the wine before it takes the claim of a paid lookup. A correction in the fraction of a
  second between the two lets it look up the old maker once more. The new server reads the wine again once it has the claim.
- A review being published at the very moment of a correction can be about the record that the wine named just before. Its
  author can take it back, and publishing it again judges the wine anew.
- `publish_community_review` (0062) locks the author's existing review first and the tasting afterwards, the opposite of the
  correction. An author who publishes their review again from another tasting of the same wine and year during a correction
  can therefore meet it head-on. The database undoes one of the two whole after about a second (40P01). Nothing is lost: the
  review stays published once, the wine keeps its maker, and trying again works.
- A moderator who puts a hidden review back while a correction holds it waits, and is then refused by the rule that a published
  review has a tasting (23514), not by the function's own message (22023). The admin's screen says the same for both: not
  saved, its tasting may be gone.
- A published review stops the correction for as long as it stands, also when its author has left the household. No bottle or
  tasting is touched by that, and the bottles can still be moved to the right wine if nobody else's review rests on it.
- A correction frees the wait for a new price, since it is another question. Every lookup still counts towards the person's
  hourly allowance and the budgets.
- Another spelling of the same name ("TRIMBACH", "Trimbach") is the same producer for CELLR, so it cannot be corrected with
  this.
- A bottle photo that a reviewer already approved for a catalogue wine stays approved: the reviewer looked at the photo. A
  photo that still waits keeps the producer's name as it was when it was sent (`producer_text`), so the reviewer reads the
  wrong maker beside it and goes by the label.
- An admin who links the wine to a catalogue wine at that very moment: started first, the link is waited for and goes with
  the correction; started second, it waits and stands, although the admin saw the old maker. Unlinking it is one step in the
  admin's screen. In the same way a label being confirmed at that moment can leave one catalogue vote for the old maker. It
  decides nothing without an admin, and goes at the next change of the wine.
- A correction and the deletion of the account or household it belongs to can meet head-on. The database then undoes one
  of them whole. The correction says to try again; the deletion says that it did not finish, and trying again goes on
  with what is left.
- A producer that the server made for a correction that the database then refused stays, with no wine under it. Only that
  household can see it, it shows nowhere as a wine, and the next try or the next bottle of that maker uses it. Removing it
  would need a second write that can itself meet a wine being added there.
- Producer and name are never changed in one edit: they are two writes, and the name could be refused after the correction
  took the old profile and prices away. The server refuses such an edit before it writes anything and asks for the new name
  first. The other fields (country, region, appellation, grapes) are saved after the correction. When that fails, the person
  reads that the new producer was saved and the rest was not, and saving once more finishes it.
- No line is written in the admin's audit log. That log is for what an admin changes in the catalogue and in other people's
  wines; a household's edits of its own wine are not logged either (its name, region or grapes).
- The database does not compare other names (aliases), as the admin's reassignment does. The server compares the wine's name
  with the other names of catalogue wines before it asks, as when a wine is added. What slips through leaves two wines in one
  cellar, which the person can merge. Two wines of one household with the same maker, name and kind stay impossible.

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
