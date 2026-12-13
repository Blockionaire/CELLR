# Scanner 2.0 — release runbook

Steps for the owner. The agent merged nothing, deployed nothing, applied no migration to staging or production and
changed no setting. Names only: no value, address, project ref or key is written here. The rules for every database
change are in [`docs/MIGRATIONS.md`](../../MIGRATIONS.md); this runbook only orders them for this release.

## 1. What is in the release

| Part                 | What it needs                                                                                                   | Without it                                                                                                                                 |
| -------------------- | --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| The app              | Nothing: no new setting is required                                                                             | —                                                                                                                                          |
| Migration 0060       | `20261210000060_scan_sessions.sql`                                                                              | Batches run on the device only; adds are not keyed; nothing is recovered from the server                                                   |
| Migration 0061       | `20261211000061_bottle_photo_roles.sql`, after 0060                                                             | Bottle photos are sent and shown as before: no stored roles, no content hash, no withdrawal                                                |
| Settings (all unset) | `CELLR_BULK_SCAN`, `CELLR_BULK_SCAN_INTRO_BATCHES`, `CELLR_SCAN_ALLOWANCE_FREE`, `CELLR_SCAN_ALLOWANCE_PREMIUM` | Bulk Scan open to everyone, 40 readings an hour per person, as today (200 since the rate limit improvement, ENTITLEMENTS-AND-COSTS.md §13) |

Both migrations are additive: no table or column that exists is changed or dropped, no row is rewritten except one
backfill (0061 links earlier point rows to the contribution that earned them, where that is unambiguous).

### Filenames, order, other branches

- Versions `20261210000060` and `20261211000061` are later than everything on `main` (latest: `20261203000055`) and
  later than what the open pull requests add (`…0055` in #130, which collides with `main`'s own 0055 and is that
  branch's to resolve, `…0056` in #131, `…0057` in #132). Nothing here depends on those, and they do not depend on
  this.
- 0061 must come after 0060 only by version order; it does not use anything 0060 creates.
- **0060 was edited in place during the sprint.** That is allowed only because it is applied nowhere (staging's and
  production's history end at 0055, read on 2026-12-02). From the moment it is applied to any environment it is
  immutable like every other migration; `scripts/check-migration-immutability.sh` enforces that once it is on `main`.
- The other pull requests and the order of merging: section 8.

## 2. Order

1. **Merge** (after review and green checks). Nothing else happens by merging.
2. **Deploy the app** as usual. Check: Scan opens; a single scan adds a bottle; Bulk works (device only). This state is
   safe to stay in for as long as wanted.
3. **Staging first**, by `docs/MIGRATIONS.md` §2: dry run, then apply 0060 and 0061. Run the checks of §3 below
   against staging. The physical-device acceptance ([`DEVICE-ACCEPTANCE.md`](DEVICE-ACCEPTANCE.md)) belongs here, on a
   shielded Preview pointed at staging.
4. **Production**, only on the owner's decision, by the same §2: backup first, dry run, apply, verify.
5. **Settings stay unset.** Restricting Bulk Scan to Premium, an intro allowance, other allowances, retention of raw
   bottle photos and the start policy of AI profiles are separate decisions (§5).

## 3. Verification after the migrations

Read-only unless it says otherwise.

| Check                                                                                                            | Expected                                                                                    |
| ---------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `supabase migration list`                                                                                        | 0060 and 0061 recorded; "Remote database is up to date"                                     |
| `select jobname, schedule, active from cron.job where jobname = 'scan-sessions-purge';`                          | one row, `17 3 * * *`, active (unverified on hosted Supabase until this is run)             |
| System › Health                                                                                                  | `cron.scan-sessions-purge` healthy after its first run; before that, "not run yet"          |
| In the app: start a Bulk batch, take two photos                                                                  | network panel: `POST …/scan-sessions` returns a session; each `…/scans` carries `sessionId` |
| `select status, photo_count, readings, model_calls from private.scan_sessions order by created_at desc limit 1;` | the batch just made, counted                                                                |
| Reload mid-batch                                                                                                 | the batch comes back; `GET …/scan-sessions/<id>/items` is called; no second reading         |
| Add the same wine twice quickly (double tap)                                                                     | one set of bottles; `private.bottle_add_requests` has one row for it                        |
| Send bottle photos for a wine, then "Withdraw my photos" on its page                                             | rows and files gone, points taken back                                                      |
| `select * from private.bottle_photo_settings;`                                                                   | both periods NULL (retention off)                                                           |
| `compare.sh` of `docs/MIGRATIONS.md` §3                                                                          | `RESULT: equivalent`                                                                        |

## 4. Rollback

- **The app:** redeploy the previous deployment. It ignores everything these migrations added.
- **Settings:** unset them; the defaults are today's behaviour.
- **0061:** leave it in place. Its columns are nullable and unused by the previous app; the replaced functions keep
  their signatures and serve the previous app as before. Dropping it would lose stored roles and hashes for nothing.
- **0060:** leave it in place for the same reason. Only if it must go: its header lists the exact statements
  (unschedule the job, drop the functions, then the four private tables). That drops batch history, plans and add
  keys and no bottle. Roll the app back first. Never by hand outside the migration workflow: a rollback is a new
  migration.
- **Nothing here is irreversible for a person's data**: no bottle, wine, photo or point is changed by applying or by
  rolling back, except that withdrawing a contribution (a person's own action) removes that contribution for good.

## 5. Decisions that are the owner's, none taken

| Decision                                  | Shipped as                      | To change it                                                                                                    |
| ----------------------------------------- | ------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Bulk Scan for Premium only                | open to everyone                | `CELLR_BULK_SCAN=premium`, **after** 0060 is applied; grant Premium with `scan_plan_set` (service role)         |
| Intro batches for free households         | 0                               | `CELLR_BULK_SCAN_INTRO_BATCHES`                                                                                 |
| Readings per hour, per plan               | 40 for both                     | `CELLR_SCAN_ALLOWANCE_FREE`, `CELLR_SCAN_ALLOWANCE_PREMIUM`                                                     |
| AI profiles written unasked after a batch | up to 5 per batch, then one tap | the constant `AUTO_ENRICH_MAX` (`features/scan/enrichment.ts`); see `ENRICHMENT.md`                             |
| Retention of raw bottle photos            | off (kept)                      | a new migration setting the periods, a dry run, then the maintenance script by hand; `PHOTOGRAPHY-LIFECYCLE.md` |
| The orphan-file sweep                     | not scheduled                   | run `scripts/bottle-photo-maintenance.mjs` by hand (dry run first)                                              |
| Prices, plans, quotas                     | nothing exists                  | not part of this release                                                                                        |

## 6. Not verified, to be confirmed during the release

- pg_cron scheduling of `scan-sessions-purge` on hosted Supabase.
- The advisory lock in `add_bottles_once` behind the hosted connection pooler.
- Storage `list` / `remove` of the account purge sweep and of the maintenance script against real Supabase Storage.
- Everything in [`DEVICE-ACCEPTANCE.md`](DEVICE-ACCEPTANCE.md).

## 7. State of the environments (read-only, 2026-12-03)

Read through the Supabase management connection; nothing was written.

| Fact                                                                                    | Staging                        | Production       |
| --------------------------------------------------------------------------------------- | ------------------------------ | ---------------- |
| `catalog_target_identity()`                                                             | `staging`                      | `production`     |
| Migration history                                                                       | 0001–0047, 0050–0055 (53 rows) | the same 53 rows |
| `private.scan_sessions`, `private.bottle_add_requests`, `private.bottle_photo_settings` | none exists                    | none exists      |
| `bottle_photo_submissions.photos_purged_at` (0061)                                      | absent                         | absent           |
| Database branches                                                                       | none                           | none             |
| pg_cron                                                                                 | installed, three purge jobs    | not read         |

**Therefore migrations 0060 and 0061 have never been applied to a hosted or persistent environment, in any version.**
The only databases that ever ran an earlier text of 0060 are throw-away local stacks and CI containers. Editing 0060
in place before its first release broke no immutability rule; from its first application it is frozen.

Staging before the release (for comparison afterwards): 201 households, 10 300 wines, 200 bottles, 0 bottle-photo
contributions, 0 point rows, 0 AI usage rows, 0 stored files, 74 tables and 229 functions in `public` and `private`,
seven private buckets, one allow-listed tester, Postgres 17.12.

Not readable from here: the Vercel project (deployments, variables). The connection is not authorised for the team
that owns it; the owner can grant that with one consent link. Until then, which database a Preview uses is unverified.

**Merging to `main` deploys to production by itself** (the last production deployments follow `main`'s merge commits
within minutes). Merging this pull request therefore puts the new scanner's app code live at once, running in its
fallback (no sessions, unkeyed adds) until the migrations are applied.

## 8. Other open pull requests and the order of merging

| Pull request | Migration it adds                                | State against `main`                                                                            |
| ------------ | ------------------------------------------------ | ----------------------------------------------------------------------------------------------- |
| #130         | `20261203000055_smart_cellar_layout_cas.sql`     | **Same version as the applied `…0055_catalog_search_performance`.** Cannot be released as it is |
| #131         | `20261204000056_shared_racks.sql`                | Free number, but older than 0060                                                                |
| #132         | `20261205000057_smart_cellar_depth_additive.sql` | Free number, but older than 0060                                                                |

- None of the three is applied anywhere. Each targets another feature branch, not `main` (a stack: #134 ← #130,
  #135 ← #131, #143 ← #132), and all were last updated on 2026-11-25.
- None depends on Scanner 2.0 and Scanner 2.0 depends on none of them. They touch shared files (register, inventory,
  messages, database types, `ci.yml`, `docs/MIGRATIONS.md`; #132 also `server/cellar/service.ts` and `repository.ts`)
  and will need a merge of `main` whenever they are taken up.
- The Supabase CLI refuses a migration older than the newest recorded one, and `docs/MIGRATIONS.md` forbids
  `--include-all`. So whatever is released second must carry the later version numbers.

**Alternatives**

1. **Scanner 2.0 first (recommended).** #182 is finished, reviewed and green; the stack is three weeks old, two of
   its three pull requests are drafts, and #130 has to be renumbered in any case. When the stack is taken up, its
   three migrations are renamed to versions after 0061 (for example 0062, 0063, 0064, in their own order) on their
   own branches. Nothing in them is applied, so renaming is allowed. No change to #182.
2. **The stack first.** #130 is renumbered to 0056-or-later, the stack is merged and released (three production
   migrations, shared racks and depth storage reviewed and accepted), and only then #182. Scanner 2.0 keeps its
   numbers. This delays the scanner by the whole of that work.

Nothing was merged, closed, rebased or renumbered on those branches.

## 9. Staging: the exact steps (owner)

The agent cannot do this: the one workflow of `docs/MIGRATIONS.md` §2 runs the Supabase CLI with the database
password, on the owner's machine. Applying through any other route would record other version numbers and is not
done.

From a checkout of the pull request's head (it holds exactly two pending migrations):

```bash
git fetch origin && git checkout <the head commit named in the pull request>
```

```bash
pnpm exec supabase link --project-ref <staging's project ref>
```

```bash
pnpm exec supabase migration list --linked
```

Every version on both sides, except 0060 and 0061 (local only).

```bash
pnpm exec supabase db push --linked --dry-run --skip-vault
```

It must list `20261210000060_scan_sessions.sql` and `20261211000061_bottle_photo_roles.sql` and nothing else.
Anything else: stop.

```bash
pnpm exec supabase db push --linked --skip-vault
```

Then section 3, and tell the agent: it re-reads history, objects, grants, the cron job, the settings table and the
row counts of section 7 through the read-only connection and reports the differences.

For the phone test the app must also talk to staging: a shielded Preview by
[`sommelier-3-mega/STAGING_PREVIEW.md`](../sommelier-3-mega/STAGING_PREVIEW.md) (branch-scoped variables, allow-list,
a model key of its own with a hard limit). That is Vercel and Supabase configuration, also the owner's.

## 10. Production: gates and steps

| #   | Step                                                                                                    | Gate                                                              |
| --- | ------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| 1   | Merge #182                                                                                              | **Owner's explicit approval.** Deploys to production by itself    |
| 2   | Check the deployment: commit = the merge commit, Scan opens, a single scan adds a bottle, Bulk works    | —                                                                 |
| 3   | Backup readiness: the latest automatic backup exists and its time is noted                              | —                                                                 |
| 4   | From merged `main`: `link` to production, `migration list`, `db push --dry-run` (exactly 0060 and 0061) | Staging verified; device acceptance done or waived by the owner   |
| 5   | `db push --linked --skip-vault`                                                                         | **Owner's explicit approval**                                     |
| 6   | Section 3 against production, read-only; `compare.sh` = `equivalent`                                    | —                                                                 |
| 7   | A smoke test that writes (one Bulk batch of two photos, on the owner's own account)                     | **Owner's approval**: it creates data and two paid label readings |
| 8   | Settings: none. `CELLR_BULK_SCAN` stays unset                                                           | —                                                                 |

## 11. Rollback, in full

- **Known-good deployment**: production as it is before the merge, built from `main` at `be7ffc5`. In Vercel:
  Deployments → that deployment → "Promote to Production" (or "Instant Rollback"). Takes effect in seconds.
- **The migrations stay.** Both are additive; the previous app does not read what they add, and the two functions
  0061 replaces keep their signatures. Rolling the app back with the migrations applied is a tested combination in
  the other direction too (new app, no migrations).
- **A mitigation short of rollback**: none of the new server paths can be switched off by a setting, except Bulk
  Scan as a whole (`CELLR_BULK_SCAN=premium` closes it for everyone who has no Premium plan: today, everyone).
- **Batches in flight at a rollback**: they live on the person's device. The previous app has no Bulk workspace of
  this shape and ignores the stored record; it is cleared after 7 days idle or on sign-out. Bottles already added
  are ordinary bottles. Keys recorded in `private.bottle_add_requests` are harmless and purged after 30 days.
- **Roll back when**: bottles are added twice or not at all; a taken spot is overwritten; adds or scans answer 5xx
  for more than a few minutes; one household sees another's batch or photo (also: report it, it is a security
  incident); the scanner does not open on iOS.
- **After a rollback**: Scan opens and a single scan adds one bottle; `select count(*) from public.bottles` moves by
  exactly what was added; System › Health has no new red line.
- **Never**: reversing a migration by hand, deleting rows to "clean up", or `migration repair`.

## 12. What to watch after the release

| Signal                   | Where                                                                                                                                      |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Scan and add errors      | Vercel → Logs, filter `/api/v1/scans`, `/api/v1/bottles`, `/api/v1/scan-sessions`, status ≥ 500                                            |
| Session creation failing | log events `scan_session_start`, `scan_session_not_recorded`; `select status, count(*) from private.scan_sessions group by 1`              |
| Recognition latency      | Vercel → Logs, duration of `POST /api/v1/scans`; `ai_usage.latency_ms` for task `label_extraction`                                         |
| Duplicate requests       | `select count(*) from private.bottle_add_requests where created_at > now() - interval '1 day'` against bottles added in that day           |
| AI usage and cost        | `select task, status, count(*), sum(cost_usd_micro) from public.ai_usage where at > now() - interval '1 day' group by 1, 2`; Admin → costs |
| Storage failures         | log event `bottle_photo_withdraw_files_left`; Vercel logs for `/api/v1/bottle-photos`                                                      |
| Cron health              | System › Health, line `cron.scan-sessions-purge`; `select * from cron.job_run_details order by start_time desc limit 5`                    |
| Inventory correctness    | the owner's own batch: the completion screen's numbers against the cellar; `doubled spots` query of `scanner2-kit.ts`                      |
| Everything else          | System › Health                                                                                                                            |

Column names in the queries above are from the migrations; run them read-only.
