# Hosted validation of Shared Racks: results (2026-12-15)

The owner required (2026-12-10) that the streamed export be validated on real Vercel, and the restore, roles, grants,
replay and Storage on hosted Supabase, with at least 80,000 history lines, before any pilot. This is the record of that
validation. The procedure and the scripts are in `HOSTED-VALIDATION.md` and `scripts/hosted-validation/` on the branch
`claude/hosted-validation-bqvck4` (never merged; it exists for this validation only).

**Verdict: passed.** The owner accepted the results on 2026-12-15. Three deviations are entered in the risk register
(`SHARED-RACKS-REPORT.md` §7, items 12 to 14) for a separate assessment before the definitive release.

## 1. Set-up

| Piece             | What                                                                                                                                                                                                                    |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Database          | a new, empty, throwaway Supabase project (free tier, Micro compute, eu-central-1, Postgres 17), created 2026-12-10 for this only. Synthetic data only. Separate credentials, in the GitHub Environment `validation-tmp` |
| Code              | the UI branch at `d2abc0c0` (main with migrations to 0063, then 0065 compare-and-swap and 0066 Shared Racks), merged into the validation branch                                                                         |
| Validation branch | run 1 at `e1b01a3f`; run 2 at `706f12df` (one fix to the validation scripts, below)                                                                                                                                     |
| Workflow runs     | GitHub Actions "Hosted validation (throwaway project)": run `49292944693` (stopped at `seed`), run `49297722651` (**all steps passed**, 15 min 45 s)                                                                    |
| Preview           | a Vercel preview of the UI branch at `d2abc0c0` (region fra1), rebuilt with branch-scoped Preview variables pointing at the throwaway project; staging, production and the general Preview variables were not changed   |
| Gate              | the GitHub Environment required the owner's approval of every run; the owner approved both                                                                                                                              |

The workflow's logs are public. Every step's output is masked (`lib.sh` `hv_mask`); the logs of both runs were
checked afterwards: no project reference, key, token, connection string, user id or e-mail address in them.

**Not in this validation:** migration 0064 (#198, rate-limit visibility; it comes first in the release order but was
not on main or on this branch) and 0067/0068 (the privacy ledger and depth). The ledger is validated separately against
AWS (owner decision 2026-12-10).

## 2. Hosted Supabase (run `49297722651`)

| Step         | Result                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| guard        | PASS: not a protected project; the database and the API are the same project; marker table created on the empty project (run 1) and found (run 2)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| migrate      | PASS: `supabase db push` applied 59 migrations in 22 s (run 1); the migration history equals the repository's files; 0066 recorded; a second dry run has nothing to push. The permission suite (`supabase/tests`) on the hosted database: **2,776 passed, 0 failed** (210 s); no test needs a privilege hosted Postgres lacks                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| privileges   | PASS, 15 of 15: the connected role is not a superuser and has BYPASSRLS; CELLR's triggers on `auth.users`; Storage's delete guard; `storage.allow_delete_query` for one transaction; `session_replication_role` settable; pg_cron with `shared-racks-retention` at `29 * * * *`, active; `set role` to the API roles and back, not to the platform superuser; the Shared Racks grants as 0066 sets them (23 people, 8 admin, 35 private functions, 0 wrong); anon executes no function in public or private                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| seed         | PASS: 12 synthetic accounts (Auth admin API), 12 stored files, a pilot rack of three members and a scenario rack of ten, **80,002 history lines** naming pilot member 1 (9.3 s; 58.6 s for the whole seed)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| export-db    | PASS: the paged history export through the data API as the member: 80,002 lines in 81 pages; page latency p50 254 ms, p95 397 ms, max 592 ms; 19.9 s (4,012 lines/s); its integrity hash equals the database's own (sha256 `5faf30a3…`). The page budget: 1,000 pages an hour served, the 1,001st refused and refused again, for that person only (another member is still served)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| restore      | PASS, `docs/BACKUP-RECOVERY.md` §7 and §7.6 on hosted: restore point (88 tables and `storage.objects`, 3.0 MB, 25 s) and its Storage backup VERIFIED; the scenario after it through the app's doors (an account deleted, a photo, an avatar and a label picture removed, departures, an erasure executed, an erasure refused, an extension expired, a consent withdrawn); hosted reset to the restore point (45 s); replay dry run (the eight expected counts, nothing printed that identifies anyone, nothing changed), `--apply` in one transaction (15 s), a second dry run zero; run twice: idempotent; killed in the middle of `--apply`: nothing stays, and run again it reaches the same end state; Storage restore `--only-rows-at-target`: VERIFIED, no deleted file back; 15 "nothing deleted came back" counts all 0; the kept data intact (100,029 rows); pilot member 1's export identical to the restore point's; without the old project the replay refuses every time and changes nothing |
| replay-suite | PASS: the repository's `scripts/db-restore-privacy-replay.sh` on hosted, unchanged: 6 passed, 0 failed (80 s)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |

Run 1 stopped at `seed`: `lib.sh` set the work directory under `RUNNER_TEMP` without exporting it, so the Node steps
wrote to `/tmp/hosted-validation`, which does not exist on a GitHub runner (locally both are `/tmp`, which hid it).
Fixed in `706f12df` (`HV_WORK` exported; `common.mjs` creates the directory). Nothing in the application changed.

## 3. Streamed export through a real Vercel preview

`scripts/hosted-validation/preview-export.mjs`, run on 2026-12-15 against the preview, as the synthetic pilot members:
**8 PASS, 0 FAIL.**

| Test                                       | Result                                                                                                                                            |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. full streamed export as member 1        | HTTP 200, **80,002 lines, 21.0 MB**, time to first byte 1.9 s, complete in 8.0 s (2.5 MiB/s)                                                      |
| 1. integrity                               | the same line count and sha256 as the database (export-db's hash)                                                                                 |
| 2. download cut by the client after 256 KB | aborted after 265,500 bytes                                                                                                                       |
| 2. retry at once                           | 429 `RATE_LIMITED`: one streamed export per 70 s, the aborted one counted                                                                         |
| 2. retry after the window                  | complete, the same lines and hash (7.1 s)                                                                                                         |
| 3. six exports at once over three members  | per member at most one served; member 1 (window still closed) none; members 2 and 3 one each; the other four 429; nothing else failed; 8.3 s wall |
| Vercel runtime                             | no error or warning logged by the deployment in the retained window                                                                               |

**How it ran.** Previews are behind Vercel Deployment Protection, and Vercel's default bot check (no custom firewall
rule exists) admits a real browser only, so a plain HTTP client was refused even with a share link. With the owner's
approval the test ran in headless Chromium through a share link created for this preview: the page did the same
requests as the script (same origin, the member's token), streamed and measured; Node computed the hash exactly as the
script does. No Vercel or firewall setting was changed and no bypass token was created. The synthetic members' password
was set by storing a bcrypt hash computed locally; the password was never printed or sent anywhere else. The timings
were measured from a browser in a cloud environment outside the EU to fra1: a phone in the Netherlands will differ, the
order of magnitude (seconds) holds.

## 4. Cost

| Item                                                | Cost                                           |
| --------------------------------------------------- | ---------------------------------------------- |
| Throwaway Supabase project (Micro, about $0.32/day) | about $1.60 from 2026-12-10 until its deletion |
| GitHub Actions (two runs, 5 and 16 minutes)         | within the existing allowance                  |
| Vercel (one preview build, six exports of 21 MB)    | within the existing plan                       |

No plan upgrade and no other paid service.

## 5. Deviations (entered in the risk register)

| Id   | Deviation                                                                                                                                                                                                                                 | Register                            |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------- |
| HV-1 | After a restore and the replay, the row of a withdrawn photo contribution (`bottle_photo_submissions`) is back, naming a file that is not. Known and documented (`BACKUP-RECOVERY.md` §7.6, residual risks); confirmed on hosted          | `SHARED-RACKS-REPORT.md` §7 item 12 |
| HV-2 | The export page budget's refusal (SQLSTATE 54000) reaches a direct data-API client as HTTP 500, as PostgREST maps that code. The app maps 54000 to `rate_limited` (`server/db/errors.ts`), so a person using CELLR sees the right message | `SHARED-RACKS-REPORT.md` §7 item 13 |
| HV-3 | Migration 0064 (#198) and 0067/0068 were not part of this validation; the release order is 0064, 0065, 0066, 0067, 0068                                                                                                                   | `SHARED-RACKS-REPORT.md` §7 item 14 |

A cosmetic note on the validation tooling only: for "the replay without `REPLAY_OLD_DB_URL`" the restore step's report
did not recognise the refusal's message (`exit 1: ?`); the refusal itself was checked and passed.

## 6. Teardown

| Item                                                                       | Who                   | Status (2026-12-15)                                                                     |
| -------------------------------------------------------------------------- | --------------------- | --------------------------------------------------------------------------------------- |
| the throwaway Supabase project (its database password and keys go with it) | owner (GO 2026-12-15) | see the release overview; no other workstream and not the AWS ledger validation uses it |
| the GitHub Environment `validation-tmp`                                    | owner                 |                                                                                         |
| the six branch-scoped Preview variables of the UI branch                   | owner                 | the general Preview, staging and Production variables stay                              |
| the preview share link                                                     | owner                 | expires by itself after 23 hours                                                        |
| the local password, hash, cookies and test data of the session             | agent                 | removed                                                                                 |
