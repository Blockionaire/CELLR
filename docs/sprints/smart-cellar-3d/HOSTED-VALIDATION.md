# Hosted validation of Shared Racks: template

> Template. Fill in the results after a run; never add a project ref, URL, key, user id or e-mail address (the
> repository is public). Results are counts, durations, sizes, hashes of synthetic content and PASS/FAIL only.

The Shared Racks branch, validated on a **real, throwaway Supabase project** with **synthetic data only**: what the
local stack and the permission suite cannot prove about the hosted platform (its roles, Storage guard, pooler,
pg_cron, Auth and Storage APIs, `pg_dump` of a hosted database), and the recovery procedure of
`docs/BACKUP-RECOVERY.md` §7 (privacy replay §7.6, Storage restore `--only-rows-at-target`) run against it.

It lives only on the branch `claude/hosted-validation-bqvck4` and is never merged. It touches no production or staging
project, no Vercel setting, and no paid service.

## What runs where

| Piece                                                        | Where                                                          |
| ------------------------------------------------------------ | -------------------------------------------------------------- |
| `.github/workflows/hosted-validation.yml`                    | GitHub Actions, on `push` to `claude/hosted-validation-bqvck4` |
| `scripts/hosted-validation/run.sh <step>`                    | every step, all output masked (`lib.sh` `hv_mask`)             |
| `scripts/hosted-validation/preview-export.mjs`               | by the owner, against a Vercel preview of the branch           |
| the OLD project of the restore scenario, the Storage "vault" | on the runner: a Postgres cluster and a local Supabase stack   |

## Before the first run (owner)

1. Create a new, empty Supabase project for this only (free tier). Do not reuse any other project.
2. Create the GitHub Environment `validation-tmp` (Settings → Environments) with these secrets:

   | Secret                        | Value                                                                      |
   | ----------------------------- | -------------------------------------------------------------------------- |
   | `VALIDATION_DB_URL`           | the throwaway project's **session pooler** URI, with its password          |
   | `VALIDATION_SERVICE_ROLE_KEY` | its service role key                                                       |
   | `VALIDATION_SUPABASE_URL`     | its `https://…supabase.co` API URL                                         |
   | `VALIDATION_USER_PASSWORD`    | optional: a password for the synthetic users (needed for the preview test) |
   | `VALIDATION_PUBLISHABLE_KEY`  | optional: the project's publishable key (users then sign in with it)       |

3. Push the branch (or an empty commit on it). The workflow runs once per push; runs never overlap.

## The guard (step 1, before anything is installed)

- The project ref of the API URL and of the database URL are hashed (sha256); the run stops if either is one of the
  protected projects (production, staging, one more: only their hashes are in `lib.sh`), or if the two differ.
- `public.__validation_tmp_marker`: created **only** on a fresh, empty project (no `public.bottles`, no migration
  history). App tables without the marker stop the run. Every later step checks the marker again.
- Inside GitHub Actions a loopback target is refused (the local rehearsal sets `HV_ALLOW_LOOPBACK=1`).

## Steps and what each proves

| Step           | Proves                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `guard`        | the target is the throwaway project (above)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `pg-tools`     | runner set-up only: `pg_dump`/`pg_restore` of the server's major version                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `migrate`      | route A (`supabase db push`) applies every migration in order and records each in `supabase_migrations.schema_migrations` (= the repository's files, 0066 included; a second dry run has nothing to push); the permission suite (`scripts/db-test.sh`, `DB_TEST_MODE=supabase`) passes on the hosted database; which test, if any, needs a privilege hosted lacks                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `privileges`   | the connected role (not a superuser, BYPASSRLS, CREATEDB); CELLR's triggers on `auth.users`, Storage's delete guard on `storage.objects`; `storage.allow_delete_query` works for one transaction (synthetic row, rolled back); `session_replication_role` settable; pg_cron and `shared-racks-retention` at `29 * * * *`, active; `set role` to the API roles and back, not to the platform superuser; the Shared Racks functions' grants as `00_hygiene` expects                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `seed`         | synthetic users `validation-N@example.test` through the Auth admin API; households, bottles, photos and avatars in Storage; a pilot rack of three members and a scenario rack; ≥ 80,000 history lines naming pilot member 1, inserted in bulk; the pilot ids written to the marker table only (never printed)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `export-db`    | the paged history export through the data API as the member (JWT from sign-in): lines, pages, p50/p95/max page latency, total duration; its integrity hash = the database's own (`export-hash.sql`); the `export_history_page` budget: 1,000 pages an hour, the next one refused (54000 `rate_limited`), for that person only                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `restore`      | BACKUP-RECOVERY §7 on hosted, mirroring `scripts/db-restore-privacy-replay.sh` with hosted as the RESTORED project: (a) restore point (pg_dump + Storage backup); (b) after it, through the RPCs and Auth admin: account deletion, photo/avatar deletion and a replaced label picture, departures (left, removed, left and rejoined), an executed erasure, a refused erasure, an access request whose extension expired, a withdrawn consent; (c) hosted snapshotted into the OLD database; (d) hosted reset to (a); (e) replay dry run, `--apply`, second dry run (zeros but the request left to the operator); (f) Storage restore `--only-rows-at-target`: dry run, then `--execute --fill-missing`; (g) nothing deleted came back (15 counts), kept data and export hash unchanged; (h) the replay twice; (i) killed in the middle of `--apply`, nothing stays, run again: the same end state; (j) without the old project the replay refuses and changes nothing |
| `replay-suite` | the repository's own `scripts/db-restore-privacy-replay.sh` (`REPLAY_TEST_MODE=supabase`), unchanged, on hosted (last: it leaves its synthetic people; SKIP on a rerun)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `report`       | one PASS/FAIL table (log and job summary); fails on any FAIL or any step that did not run                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |

`RESIDUAL` marks a known, documented residual risk (BACKUP-RECOVERY §7.6): a withdrawn photo contribution's row
(`bottle_photo_submissions`) is not replayed; its file is not restored.

## The preview test (owner, after the workflow)

Deploy a Vercel preview of the branch against the throwaway project (its URL and publishable key), with
`CELLR_SHARED_RACKS=1` and `CELLR_SMART_CELLAR=read`. Then, from any shell that reaches the preview:

```bash
PREVIEW_URL=… SUPABASE_URL=… SUPABASE_PUBLISHABLE_KEY=… HV_USER_PASSWORD=… \
VERCEL_PROTECTION_BYPASS=… PREVIEW_EXPECTED="<lines> <sha256 from export-db>" \
node scripts/hosted-validation/preview-export.mjs
```

It streams `GET /api/v1/export?version=2` as pilot member 1 (status, bytes, lines, TTFB, duration, integrity hash
against the database's), cuts a download after `PREVIEW_ABORT_BYTES` and retries (refused within 70 s, complete
after), and runs `PREVIEW_PARALLEL` exports at once over the three members (at most one served per member, the rest
429). About three minutes; prints no URL, token, id or address.

## Local rehearsal

Every step also runs against a local Supabase stack started with migrations and seed off (an empty "project"):

```bash
HV_ALLOW_LOOPBACK=1 HV_API_URL=http://127.0.0.1:54321 HV_DB_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres \
HV_SERVICE_KEY=<the local stack's secret key> bash scripts/hosted-validation/run.sh <step>
```

## Results (fill in)

| Run | Date | Commit | Duration | Overall |
| --- | ---- | ------ | -------- | ------- |
|     |      |        |          |         |

| Step         | Result | Key numbers                                                     |
| ------------ | ------ | --------------------------------------------------------------- |
| guard        |        |                                                                 |
| migrate      |        | migrations applied: · suite: passed / failed / errors · seconds |
| privileges   |        | rolsuper / bypassrls / createdb · cron job · grants             |
| seed         |        | users · history lines · files · seconds                         |
| export-db    |        | lines · pages · p50 / p95 / max ms · total s · hash match       |
| restore      |        | dry-run counts · 15 counts · files restored · seconds           |
| replay-suite |        |                                                                 |
| preview      |        | bytes · lines · TTFB · duration · hash match · 429s             |

## Teardown (owner)

1. Delete the throwaway Supabase project (Project settings → General → Delete project).
2. Delete the GitHub Environment `validation-tmp` with its secrets.
3. Delete the Vercel preview's environment variables that point at the throwaway project.
4. Delete the branch `claude/hosted-validation-bqvck4` once the results are recorded.
