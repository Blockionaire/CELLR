# Shared Racks — release plan for the closed pilot

Status 2026-12-10: **ready for the owner's GOs, not started.** #131 (foundation, migration
`20261216000066_shared_racks.sql`, at `608e481f`) and #143 (screens, at `517e89af`) are reviewed and hardened,
including privacy, retention, the handling of privacy requests and the privacy replay after a restore (independent
review runs 10–13); the full CI on `517e89af` is 23/23 green (§5). The pilot runs **without** the Privacy Recovery
Ledger (§2a). Nothing of Shared Racks is merged, applied, deployed or switched on.
Every numbered step below that touches production is a separate owner GO. This file holds no production identifier,
URL or setting value (the repository is public); user ids for the pilot and admin lists are entered by the owner in
Vercel, never here.

Decisions and design: [`ADR-010-shared-racks.md`](./ADR-010-shared-racks.md) (§12 the owner's decisions of
2026-12-06, §15 privacy and retention). Results: [`SHARED-RACKS-REPORT.md`](./SHARED-RACKS-REPORT.md). Notice:
[`SHARED-RACKS-PRIVACY.md`](./SHARED-RACKS-PRIVACY.md). Legal assessment, per data category, request runbook and the
points that need a lawyer: [`SHARED-RACKS-PRIVACY-ASSESSMENT.md`](./SHARED-RACKS-PRIVACY-ASSESSMENT.md).

## 1. What the pilot is

Three people from three households, each a private person using their own account and keeping their own bottles in
one physical rack (about 60 bottles). Not an organisation's rack and not run by an employer for its staff (assessment
§3: organisation accounts are out of scope until the roles are validated). Shared Racks opens **only** for the user
ids listed in `CELLR_SHARED_RACKS_PILOT_USER_IDS`, and only on the authorized production release
(`lib/shared-racks-gate.ts`). For everyone else production stays exactly as it is: every Shared Racks route and the
page `/shared-racks/privacy` answer 404, no screen renders, requests or downloads anything of it.

## 2. Preconditions (all must hold before step 1 of §3)

| #   | Precondition                                                                                                                                      | State 2026-12-07                                                                                       |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| P1  | Release 2 (#130, compare-and-swap) merged and deployed                                                                                            | owner GO given, waits for the recorded close of X-Wines Phase D (`docs/sprints/ratings/ACTIVATION.md`) |
| P2  | Migrations in number order on production: 0064 (#198, scanner) → 0065 (#130), then 0066 in step 3. Production and staging end at 0063 today       | 0064 waits for #198 (conflict with `main`, scanner workstream); 0065 waits for its own owner GO        |
| P3  | The owner's decisions and the lawyer's validation of the points marked **[CONFIRM]** in the assessment (§6, §7): bases, periods, roles, DPIA      | open; the code implements the proposals, so a change of period is a forward-fix migration              |
| P4  | The notice published where testers receive CELLR's privacy statement (`docs/BETA-OPERATIONS.md` §6), with the controller identity and the address | open (text ready in nl/en; the in-app layers are built and refer to that statement)                    |
| P5  | #131 and #143 green on their final commits: required checks, the whole end-to-end suite, independent review                                       | see §5                                                                                                 |
| P6  | A recent production backup confirmed by the owner (as for every migration, `docs/MIGRATIONS.md` §2)                                               | at the time of step 3                                                                                  |
| P7  | The pilot's three members have read the notice (shown in the app before creating and before accepting) and know whom to ask about their data      | at step 5                                                                                              |
| P8  | The people allowed to handle privacy requests are on the admin allowlist (`CELLR_ADMIN_USER_IDS`) and have read assessment §4                     | at step 4                                                                                              |

## 2a. The Privacy Recovery Ledger is not part of the pilot

The app-wide Privacy Recovery Ledger (migration 0067, flag `CELLR_PRIVACY_LEDGER`, branch
`claude/privacy-recovery-ledger-bqvck4`, no pull request yet) is a separate workstream. **The pilot does not wait for
it** (owner decision). During the pilot the flag stays unset, and a restore follows §7 below with the Shared Racks
replay only. Two rules hold whatever its timing:

- **0067 is never applied before 0066** (`docs/MIGRATIONS.md`). Should it happen anyway, 0066 creates the ledger's
  capture triggers on `private.shared_rack_members` and `private.shared_rack_privacy_requests` itself when the ledger
  is installed (`608e481f`, tested by `supabase/tests/99_shared_racks_ledger_trigger.test.sql`).
- **The ledger is switched on only after #131 is on `main` and the Shared Racks follow-up exists**: replay support for
  the ledger's kinds `rack_stay` and `request` (the ledger branch's
  `docs/sprints/privacy-recovery-ledger/HANDOFF-SHARED-RACKS.md`). Switched on before it, the first rack departure
  makes every ledger restore refuse (`unsupported_kind`).

## 3. Steps (each a separate owner GO)

1. **Merge #131, then #143** (bases retargeted to `main` as their bases merge). Production changes nothing: the gate
   has no pilot list, so it is closed for everybody; the code reads "not set up" until 0066 exists. Check after each
   merge: `main`'s CI, the production deployment READY, no runtime errors.
2. **Apply 0066 on staging** by `docs/MIGRATIONS.md` §2 (dry run shows exactly 0066). Read-only after: the seven
   `private` tables, the functions with their grants (no `anon`; the `admin_*` functions to `service_role` only),
   `pnpm db:types:check`, `compare.sh` against the repository, the shared-racks catalogue audit (no `private` schema
   exposed by the data API, every new function `security definer` with a pinned `search_path`), and the retention job:
   `select jobname, schedule, active from cron.job where jobname = 'shared-racks-retention';` one row, schedule
   `29 * * * *` (hourly), active. The
   migration only warns if it cannot schedule the job, so this check is the proof. Run
   `select private.shared_rack_retention();` once: every count 0.
3. **Apply 0066 on production**, same procedure, after P6. It is additive and atomic (measured: about 0.08 s on 300,000
   bottles; it holds a short lock on `bottles` and `auth.users` for its triggers and keys, rewrites and scans nothing).
   It changes no existing row. Read-only checks as in step 2, plus the baseline counts and checksums of bottles,
   places and zones unchanged, and System › Health showing the job and the privacy section (all zeros).
4. **Open the pilot.** In Vercel, Production scope only: `CELLR_SHARED_RACKS=1` and
   `CELLR_SHARED_RACKS_PILOT_USER_IDS` = the three pilot accounts' ids (comma-separated, at most 50; any malformed
   entry closes it for everyone). Redeploy production (variables apply to new deployments only). Verify: a pilot
   account sees "Shared racks" in the 3D cellar and `/shared-racks/privacy`; a non-pilot account gets 404 on
   `/api/v1/shared-racks` and on that page, and sees nothing new.
5. **Pilot acceptance** on the pilot members' phones (§4), then the watch (§6).
6. **End of pilot**: a report and the owner's separate GO for any wider release, which needs the [CONFIRM] points
   closed, a re-screening of the DPIA, and a reviewed code change of `lib/shared-racks-gate.ts` (today production opens
   only through the pilot list).

## 4. Pilot acceptance (three people, three households, real phones)

1. Ann starts a rack: the short privacy notice is shown before creating (what others see, how long, leaving, the
   link to the full text), without a consent box; the name field says not to put personal data in it.
2. Ann invites Bob and Cas by their handle. Bob and Cas see the same notice before accepting. Bob accepts, Cas
   declines; Ann cannot invite Cas again for a week (Cas sees nothing in that week).
3. Ann and Bob each place their own bottles; both see the same rack with the right owners; the owner filter works.
4. Bob moves Ann's bottle; the history names Bob as the one who moved it and Ann as the owner.
5. Bob tries to take out Ann's bottle: not offered. Ann (owner of the rack) takes out Bob's bottle after confirming;
   Bob's bottle is still Bob's, unplaced at home, and the history says so.
6. Ann opens one of her bottles at home: it leaves the rack; the history says Ann opened it.
7. Cas is invited again after the week and joins: Cas sees the rack's current bottles and owners, but no history and
   no "who placed it when" from before joining.
8. In Bob's own cellar, his bottle in the rack shows "In shared rack … · shelf r, spot c"; moving it home asks first.
9. Export (Account → export, version 2) contains the person's own shared-rack data (memberships, bottles, lines,
   invitations, requests) and no one else's.
10. Bob opens "Leave": the dialog says leaving is irreversible for the history and offers the export first. Bob
    leaves: Ann's history no longer names Bob anywhere; Bob's bottle that still stands reads "Bob (left)"; Bob's
    bottles in his own cellar, notes and photos are unchanged.
11. A privacy request, end to end, with a pilot member's consent and their account: an admin opens System › Privacy,
    enters the handle, registers an access request, records the identity check, grants it; the person downloads their
    own full export (every line, streamed; one export at a time: a second one started while the first runs is refused
    with "too many requests"), within the 30 days after the grant; the admin closes it. System › Health counts the
    legal hold while the request is granted and not closed, calls a granted request still not closed after 32 days
    overdue, and shows the people held without a break for more than 60 days. An extension after the answer date
    is refused ("too late"). The page never shows the person's data.
12. Everything on an iPhone in the installed app, and once with VoiceOver (notice, leave dialog, privacy page).

The 12-month reminder for bottles in an archived rack and the 24-month purge cannot be accepted in a pilot of weeks;
they are proven by the database suite and the browser spec (backdated).

## 5. Evidence before the GOs

| Check                                                                                                         | Result                                                                                                                                                                                                                                                                                                           |
| ------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Full GitHub CI on the final commit of #143 (`517e89af`, which contains #131's `608e481f`)**                 | **23/23 green**: format, lint, types and unit tests, both database jobs (including _Database · real Supabase stack_), backup and recovery, every end-to-end shard (3D and the rest) and the whole app against the local stack. #131 on `608e481f`: required checks green (its end-to-end jobs did not run there) |
| Database suite (RLS, functions, triggers, red team, privacy, legal hold and its bound)                        | 2,775 passed, 0 failed (review run 13, foundation and UI branch); in CI on `517e89af` again                                                                                                                                                                                                                      |
| The export: every line, no hang                                                                               | Version 2 streams the whole history (no limit of lines, nothing truncated). The 20-minute hang of the export-pages test on the real Supabase stack is fixed in 0066 (`plan_cache_mode = force_custom_plan` on `private.shared_rack_history_page`): CI green                                                      |
| The export's direct page budget                                                                               | `public.my_shared_rack_history` counts every call against 1000 pages an hour per person (`private.consume_rate_limit`, bucket `export_history_page`), refused before anything is read; a 61-page export passes unchanged                                                                                         |
| Privacy replay after a restore (`scripts/db-restore-privacy-replay.sh`)                                       | passed on a throwaway cluster and as `postgres` on the real Supabase stack (CI): nothing deleted after the restore point comes back, files and photos included                                                                                                                                                   |
| Concurrency (incl. leave vs retention, purge vs restore, erasure vs account deletion, replay after unlinking) | passed                                                                                                                                                                                                                                                                                                           |
| Dump/restore round trip, and the rollback in 0066's header (back to the schema before 0066, then 0066 again)  | 90 constraints and indexes identical; rollback exact                                                                                                                                                                                                                                                             |
| Migration on volume (300,000 bottles, 2,000 users): atomic, run time, locks, backward compatibility           | review run 10: atomic, 0.08 s, no rewrite, main's suite passes with 0066 applied                                                                                                                                                                                                                                 |
| Independent reviews (runs 2, 7–13)                                                                            | run 10: 2 blockers, 5 majors, all fixed; run 11: 1 major and 8 minors, fixed (one accepted); run 12: the restore blocker, fixed by the replay; run 13: 1 major (deleted files back after a restore) and minors, fixed (one accepted). Report §15–§18                                                             |

## 6. Watch during the pilot (two weeks proposed)

Daily, read-only:

- Vercel runtime errors on `/api/v1/shared-racks/*` and `/admin/system/privacy`.
- System › Health: the `shared-racks-retention` job ran within its interval (hourly; the section says "late" after
  three hours without a run) and did not fail; the privacy section's overdue counts are all 0; no privacy request
  past due; no granted request still open after 32 days ("Granted, not closed"); the legal holds in force match the
  requests being handled, and the oldest hold is not older than its bound (an open request: its answer date + 7
  days; a granted access or portability request: 30 days, then the retention closes it as expired).
- Database invariants: no two placements on one whole spot; every placement's bottle `in_cellar` with `location_id`
  null; the replay of every line **with a placement id** equals the occupancy (lines without one are finished stays
  that a departure or the ageing unlinked); every placement's household has someone who can take it home.
- Feedback from the three members.

**Stop rule:** any sign that someone outside a rack saw its contents; any history line naming someone who left; any
wrong owner; any bottle that cannot be taken home; any change to a person's own cellar data; any private-cellar flow
broken for a pilot member; the retention job failing, or late (no run for three hours), on two days running; a
privacy request past due; a granted request not closed after 32 days; any runtime error that repeats.

## 7. Rollback and forward fix

- **Close the pilot at once:** unset `CELLR_SHARED_RACKS` (or `CELLR_SHARED_RACKS_PILOT_USER_IDS`) on Production and
  redeploy: every route and the privacy page 404 for everyone; data and history stay, nothing is lost. The retention
  job keeps running, which is what the notice promises.
- **The app:** Vercel Instant Rollback / Promote to Production of the previous deployment.
- **The retention job misbehaves:** `select cron.unschedule('shared-racks-retention');` (owner GO; it only deletes
  and forgets, so stopping it loses nothing), then a forward fix.
- **The migration** is not rolled back in a hurry (additive; `docs/BETA-OPERATIONS.md` §5). Once applied, 0066 is
  immutable: every fix, including a changed retention period, is a new migration. The rollback in its header is
  tested but drops every shared rack with its history; it is for a production that never opened the pilot, or after
  the owner decides to discard the pilot's data. Bottles in a rack stay their owners' rows; with the gate closed each
  household still sees them in its own cellar.
- **After a database restore** (`docs/BACKUP-RECOVERY.md` §7 and §7.6), into a new project, in this order:
  1. the database (§7 step 3), while the old project still exists;
  2. the privacy replay: `bash scripts/restore-privacy-replay.sh` with `REPLAY_OLD_DB_URL` and
     `REPLAY_RESTORED_DB_URL` (a dry run, counts only), then the same with `--apply`; a second dry run must show
     zeros. It runs the retention first and last, and replays deleted accounts, decided requests, departures and
     deleted files and photos;
  3. **only then** Storage: `pnpm storage-backup restore … --only-rows-at-target`, then the same with
     `--execute --fill-missing --only-rows-at-target`, until VERIFIED. Run before the replay, or without that option,
     it brings deleted files back;
  4. what the register refused to take again, by hand in System › Privacy; tell the people whose departure could not
     be replayed;
  5. only then switch the app to the new project.

  When the old project cannot be read, nothing records what people did after the restore point (the ledger of §2a is
  off during the pilot): only the correspondence and the people themselves can say.
