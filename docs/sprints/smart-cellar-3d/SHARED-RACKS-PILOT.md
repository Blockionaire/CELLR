# Shared Racks — release plan for the closed pilot

Status 2026-12-06: **prepared, not started.** #131 (foundation, migration `20261216000066_shared_racks.sql`) and #143
(screens) are reviewed, hardened and closed everywhere. Nothing of Shared Racks is merged, applied, deployed or
switched on. Every numbered step below that touches production is a separate owner GO. This file holds no
production identifier, URL or setting value (the repository is public); user ids for the pilot list are entered by
the owner in Vercel, never here.

Decisions and design: [`ADR-010-shared-racks.md`](./ADR-010-shared-racks.md) (§12 the owner's decisions of
2026-12-06, §15 privacy). Results: [`SHARED-RACKS-REPORT.md`](./SHARED-RACKS-REPORT.md). Privacy notice and legal
questions: [`SHARED-RACKS-PRIVACY.md`](./SHARED-RACKS-PRIVACY.md).

## 1. What the pilot is

Three people from three households (the owner's office rack, about 60 bottles), each keeping their own bottles.
Shared Racks opens **only** for the user ids listed in `CELLR_SHARED_RACKS_PILOT_USER_IDS`, and only on the
authorized production release (`lib/shared-racks-gate.ts`). For everyone else production stays exactly as it is:
every Shared Racks route answers 404, no screen renders, requests or downloads anything of it.

## 2. Preconditions (all must hold before step 1 of §3)

| #   | Precondition                                                                                                                                                                                                                    | State 2026-12-06                                                                                |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| P1  | Release 2 (#130, compare-and-swap) merged and deployed                                                                                                                                                                          | owner GO given, after the X-Wines Phase D watch closes                                          |
| P2  | Migrations in number order on production: 0064 (#198, scanner) → 0065 (#130)                                                                                                                                                    | 0064 waits for #198 (conflict with `main`, scanner workstream); 0065 waits for its own owner GO |
| P3  | The owner's legal decisions of `SHARED-RACKS-PRIVACY.md` §"Decisions for the owner" (legal basis, retention, anonymising names on leaving, DPIA, controller roles, handling access/erasure requests, publication of the notice) | open                                                                                            |
| P4  | The privacy notice for Shared Racks published where testers receive the privacy text (`docs/BETA-OPERATIONS.md` §6)                                                                                                             | open (text ready in nl/en)                                                                      |
| P5  | #131 and #143 green on their final commits: required checks, the whole end-to-end suite, independent review                                                                                                                     | see §5                                                                                          |
| P6  | A recent production backup confirmed by the owner (as for every migration, `docs/MIGRATIONS.md` §2)                                                                                                                             | at the time of step 3                                                                           |

## 3. Steps (each a separate owner GO)

1. **Merge #131, then #143** (bases retargeted to `main` as their bases merge). Production changes nothing: the gate
   has no pilot list, so it is closed for everybody; the code reads "not set up" until 0066 exists. Check after each
   merge: `main`'s CI, the production deployment READY, no runtime errors.
2. **Apply 0066 on staging** by `docs/MIGRATIONS.md` §2 (dry run shows exactly 0066). Read-only after: the five
   `private` tables, the functions with their grants (no `anon`), `pnpm db:types:check`, `compare.sh` against the
   repository, and the shared-racks catalogue audit (independent review run 2's `audit.sh`, adapted to the real stack:
   no `private` schema exposed by the data API, every new function `security definer` with a pinned `search_path`).
3. **Apply 0066 on production**, same procedure, after P6. It is additive; it changes no existing row (rehearsed on
   a copy with data: bottles, places and zones byte-identical). Read-only checks as in step 2, plus the baseline
   counts and checksums of bottles, places and zones unchanged.
4. **Open the pilot.** In Vercel, Production scope only: `CELLR_SHARED_RACKS=1` and
   `CELLR_SHARED_RACKS_PILOT_USER_IDS` = the three pilot accounts' ids (comma-separated, no spaces needed, at most 50;
   any malformed entry closes it for everyone). Redeploy production (variables apply to new deployments only).
   Verify: a pilot account sees "Shared racks" in the 3D cellar; a non-pilot account gets 404 on
   `/api/v1/shared-racks` and sees nothing new.
5. **Pilot acceptance** on the pilot members' phones (§4), then the watch (§6).
6. **End of pilot**: a report and the owner's separate GO for any wider release, which is a reviewed code change of
   `lib/shared-racks-gate.ts` (today production opens only through the pilot list).

## 4. Pilot acceptance (three people, three households, real phones)

1. Ann creates the office rack (template, size); invites Bob and Cas by their handle.
2. Bob accepts, Cas declines; Ann cannot invite Cas again for a week (Cas sees nothing in that week).
3. Ann and Bob each place their own bottles; both see the same rack with the right owners; the owner filter works.
4. Bob moves Ann's bottle; the history names Bob as the one who moved it and Ann as the owner.
5. Bob tries to take out Ann's bottle: not offered. Ann (owner of the rack) takes out Bob's bottle after confirming;
   Bob's bottle is still Bob's, unplaced at home, and the history says so.
6. Ann opens one of her bottles at home: it leaves the rack; the history says Ann opened it.
7. A new member joining later sees the rack's current bottles and owners, but no history and no "who placed it when"
   from before joining.
8. In Bob's own cellar, his bottle in the rack shows "In shared rack … · shelf r, spot c"; moving it home asks first.
9. Export (Account → export, version 2) contains the person's own shared-rack data and no one else's.
10. Ann removes Bob: Bob's rack screen stops at the next action; Bob's bottles stay his.
11. Everything on an iPhone in the installed app, and once with VoiceOver.

## 5. Evidence before the GOs

| Check                                                                                                                     | Result                                                                                                                                                                                      |
| ------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Database suite (RLS, functions, triggers, red team)                                                                       | 2,470 passed, 0 failed (`99_shared_racks` 277, red team 63)                                                                                                                                 |
| Concurrency (one spot many hands, take-out vs demotion, mutation vs removal, accept vs cancel, hammer with replay)        | passed                                                                                                                                                                                      |
| Dump/restore round trip                                                                                                   | 70 constraints and indexes identical                                                                                                                                                        |
| Browser (`shared-racks`, `shared-racks-3d`, `shared-racks-api`, `smart-cellar-3d`, `quick-add`, `account`), both projects | 166 passed, 0 failed (before the last fix round); on the final commit `shared-racks-api`, `shared-racks`, `account`: 60 passed, 0 failed (implementer and independent reviewer, separately) |
| Independent attack reviews (runs 2, 7, 8, 9)                                                                              | no blocker; every finding fixed                                                                                                                                                             |
| Full GitHub CI incl. every end-to-end shard on the final commit of #143                                                   | see the pull request                                                                                                                                                                        |

## 6. Watch during the pilot (two weeks proposed)

Daily: Vercel runtime errors on `/api/v1/shared-racks/*`; read-only invariants in the database (no two placements on
one whole spot; every placement's bottle `in_cellar` with `location_id` null; every history line's replay equals the
occupancy; every placement's household has someone who can take it home); feedback from the three members.

**Stop rule:** any sign that someone outside a rack saw its contents, any wrong owner, any bottle that cannot be taken
home, any private-cellar flow broken for a pilot member, any runtime error that repeats.

## 7. Rollback

- **Close the pilot at once:** unset `CELLR_SHARED_RACKS` (or `CELLR_SHARED_RACKS_PILOT_USER_IDS`) on Production and
  redeploy: every route 404 for everyone; data and history stay, nothing is lost.
- **The app:** Vercel Instant Rollback / Promote to Production of the previous deployment.
- **The migration** is not rolled back in a hurry (additive; `docs/BETA-OPERATIONS.md` §5). Bottles in a rack stay
  their owners' rows; with the gate closed each household still sees them in its own cellar.
