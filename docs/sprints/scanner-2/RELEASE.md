# Scanner 2.0 — release runbook

Steps for the owner. The agent merged nothing, deployed nothing, applied no migration to staging or production and
changed no setting. Names only: no value, address, project ref or key is written here. The rules for every database
change are in [`docs/MIGRATIONS.md`](../../MIGRATIONS.md); this runbook only orders them for this release.

## 1. What is in the release

| Part                 | What it needs                                                                                                   | Without it                                                                                  |
| -------------------- | --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| The app              | Nothing: no new setting is required                                                                             | —                                                                                           |
| Migration 0060       | `20261210000060_scan_sessions.sql`                                                                              | Batches run on the device only; adds are not keyed; nothing is recovered from the server    |
| Migration 0061       | `20261211000061_bottle_photo_roles.sql`, after 0060                                                             | Bottle photos are sent and shown as before: no stored roles, no content hash, no withdrawal |
| Settings (all unset) | `CELLR_BULK_SCAN`, `CELLR_BULK_SCAN_INTRO_BATCHES`, `CELLR_SCAN_ALLOWANCE_FREE`, `CELLR_SCAN_ALLOWANCE_PREMIUM` | Bulk Scan open to everyone, 40 readings an hour per person, as today                        |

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
- If #131 or #132 merge first, nothing changes here. If this merges first, their versions (0056, 0057) are **older**
  than 0060 and the Supabase CLI will refuse them without `--include-all`, which `docs/MIGRATIONS.md` forbids: those
  branches then need new, later version numbers. **Decide the merge order of #130–#132 and this pull request before
  merging any of them**; the cheapest is to merge those three first.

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
