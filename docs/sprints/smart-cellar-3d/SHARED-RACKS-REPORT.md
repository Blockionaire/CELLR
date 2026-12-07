# Shared Racks foundation — report

Branch `claude/sc3d-shared-racks-foundation-bqvck4` (base `71aa349`). Decision record:
[ADR-010](ADR-010-shared-racks.md). This run delivers the schema, the API, ownership and authorisation, and their
tests. **No product screen. Nothing is applied to or opened on production.**

**Owner decisions of 2026-12-06** are built in on this branch (§10 below; ADR-010 §12 and §15): taking out someone
else's bottle only by its owner or a rack owner; names of a deleted account cleared from the history, the lines kept;
history from one's own joining onwards; label photos not shared; a closed production pilot for named people, closed
by default. Migration 0066 was changed in place for it (it is applied nowhere).

## 1. What was built

| Part             | Where                                                                                      | What it is                                                                                                                                                                      |
| ---------------- | ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Database         | `supabase/migrations/20261216000066_shared_racks.sql`                                      | Five tables in `private` (RLS on, no policy, no grant), 21 functions in `public` (the only way in), 12 private helpers and trigger functions, two triggers on `public.bottles`. |
| Permission suite | `supabase/tests/99_shared_racks.test.sql`                                                  | Every permission boundary, as the API's roles (counts in §5).                                                                                                                   |
| Concurrency      | `scripts/db-shared-racks-concurrency.sh` (`pnpm db:test:shared-racks`, CI job `database`)  | Real sessions of people from different households; the history is replayed to the occupancy after every step.                                                                   |
| Domain           | `packages/domain/src/shared-racks.ts`                                                      | Views, zod schemas, the permission matrix and lifecycle rules as pure functions, the event vocabulary, a replay of a history.                                                   |
| Server           | `apps/web/src/server/shared-racks/` (`types`, `repository`, `service`)                     | One database function per repository method, as the signed-in person; the service turns answers into views and refusals.                                                        |
| Routes           | `apps/web/src/app/api/v1/shared-racks/**` (16 route files, 23 handlers)                    | §3.                                                                                                                                                                             |
| Gate             | `apps/web/src/lib/shared-racks-gate.ts`, `getSharedRacksAccess(userId)` in `server/env.ts` | `CELLR_SHARED_RACKS=1`: `next dev` and Vercel previews for everyone (writes only to a database known not to be production); on production only the closed pilot (§10).          |
| End to end       | `apps/web/e2e/shared-racks-api.spec.ts` (core suite)                                       | Through the app to the real PostgREST and Postgres of the local stack.                                                                                                          |

Shared files touched, each only by adding: `packages/domain/src/index.ts` (one export), `apps/web/src/server/env.ts`
(one function), `apps/web/src/server/services.ts` (one service), `apps/web/src/lib/known-messages.ts` and
`apps/web/messages/{en,nl}.json` (23 keys `errors.known.sharedRack*`: the test of that file requires every sentence
the server can send to be there), `apps/web/playwright.config.ts` (one setting on two test servers),
`package.json` (one script), `.github/workflows/ci.yml` (one step), `database.types.ts` (generated), the architecture
register and inventory, `docs/MIGRATIONS.md` and `docs/BACKUP-RECOVERY.md` (one row each). The second run (owner
decisions) added: one key `errors.known.sharedRackTakeOutNotYours` (and its sentence in `known-messages.ts`), the
user id passed to the gate in `server/services.ts`, one variable on the production-build test server in
`playwright.config.ts`, two rows in `docs/SETUP.md` (`CELLR_SHARED_RACKS`, `CELLR_SHARED_RACKS_PILOT_USER_IDS`).

## 2. The model in short

- A shared rack is its own entity; members are **people**, not households; roles `owner` | `member`.
- A bottle in it stays a `public.bottles` row of its owner's household with no private place. Where it stands is one
  row of `private.shared_rack_placements`: unique per whole spot `(rack, row, col, index)` and per bottle.
- Owner in the rack = the member who placed it (`auth.uid()`), who must be in the bottle's household. Never an
  argument; a trigger refuses any change of a placement's owner, bottle or rack.
- Every change writes `private.shared_rack_events` (append-only: no privilege for anyone, and a trigger that refuses
  update, delete and truncate; account deletion clears the reference, the name stays).
- The owner's private flows (a private place, opened, gifted, removed, deleted) end the placement in the same
  transaction, attributed. Taking a bottle out through the rack never touches the bottle's record.
- Locks: every write takes the rack row `FOR NO KEY UPDATE`, then the caller's member row `FOR SHARE` requiring
  `active`. All writes to one rack are serial; a removal and a change cannot interleave.

## 3. The API contract

Base `/api/v1`. All routes need a session (401 otherwise) and the usual same-origin rule for cookie sessions.
**Gate closed (for this person): 404 on every route. Open without writes: every changing route 403.** History is
answered only from the caller's own (latest) joining onwards, on every filter and page. Errors are the usual body
`{ error: { code, message, retryable } }`. `spot` is `{ row, col, index }` (index defaults to 1). Ids are UUIDs; a
path id that is not one is 404.

| Method and path                                        | Body / query                                         | Success                                                              | Refusals (besides 404 for a rack the caller is not in)                                                                                                                                                                   |
| ------------------------------------------------------ | ---------------------------------------------------- | -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /shared-racks`                                    | `?archived=1`                                        | 200 `{ version, writes, depthPlacement, racks: SharedRackView[] }`   |                                                                                                                                                                                                                          |
| `POST /shared-racks`                                   | `{ name, structure, appearance }`                    | 201 `SharedRackView`                                                 | 422 not in the catalogue, zones; 409 depth off, too many racks; 429                                                                                                                                                      |
| `GET /shared-racks/:id`                                |                                                      | 200 `SharedRackView`                                                 |                                                                                                                                                                                                                          |
| `PATCH /shared-racks/:id`                              | `{ name }`                                           | 200 `SharedRackView`                                                 | 403 not an owner; 409 archived; 422                                                                                                                                                                                      |
| `DELETE /shared-racks/:id`                             |                                                      | 200 `SharedRackView` (archived; never deleted)                       | 403                                                                                                                                                                                                                      |
| `POST /shared-racks/:id/restore`                       |                                                      | 200 `SharedRackView`                                                 | 403                                                                                                                                                                                                                      |
| `PUT /shared-racks/:id/layout`                         | `{ structure, appearance }`, `If-Match: "rev"`       | 200 `SharedRackView`                                                 | 403; 422; 409 stale revision, a bottle would lose its spot, depth off, archived                                                                                                                                          |
| `GET /shared-racks/:id/members`                        |                                                      | 200 `{ members: SharedRackMemberView[] }`                            |                                                                                                                                                                                                                          |
| `PATCH /shared-racks/:id/members/:userId`              | `{ role: "owner" \| "member" }`                      | 200 `{ userId, role }`                                               | 403; 404 not a member; 409 last owner                                                                                                                                                                                    |
| `DELETE /shared-racks/:id/members/:userId`             |                                                      | 204                                                                  | 403; 404 not a member; 422 yourself (use leave)                                                                                                                                                                          |
| `POST /shared-racks/:id/leave`                         |                                                      | 204                                                                  | 409 last owner                                                                                                                                                                                                           |
| `GET /shared-racks/:id/invitations`                    |                                                      | 200 `{ invitations: SharedRackInvitationView[] }`                    | 403 not an owner                                                                                                                                                                                                         |
| `POST /shared-racks/:id/invitations`                   | `{ userId }`                                         | 201 `{ invitationId, outcome: "invited" \| "already_invited" }`      | 403; 422 yourself; 404 nobody by that id; 409 already a member, declined in the last 7 days (this rack, or this inviter for any rack), three open invitations to that person already, full, too many open, archived; 429 |
| `GET /shared-racks/invitations`                        |                                                      | 200 `{ invitations: MySharedRackInvitationView[] }` (mine, open)     |                                                                                                                                                                                                                          |
| `POST /shared-racks/invitations/:id`                   | `{ accept }`                                         | 200 `{ outcome: "accepted" \| "declined", rackId }`                  | 404 not mine; 409 expired, cancelled, declined, full, in 20 racks already, rack archived, declining what was accepted                                                                                                    |
| `DELETE /shared-racks/invitations/:id`                 |                                                      | 204 (an owner cancels)                                               | 404 not in that rack; 403 not an owner; 409 no longer open                                                                                                                                                               |
| `GET /shared-racks/:id/bottles`                        | `?owner=<userId>`                                    | 200 `{ rack, bottles: SharedRackBottleView[] }`                      | 422 owner not an id                                                                                                                                                                                                      |
| `POST /shared-racks/:id/bottles`                       | `{ bottleId, to: spot }` (strict)                    | 201 `{ placementId, outcome: "placed" \| "already_there", to }`      | 404 not my bottle; 422 unknown field, not a spot of the rack; 409 taken (retryable), not in the cellar, already in a rack, archived                                                                                      |
| `POST /shared-racks/:id/bottles/:placementId/move`     | `{ from: spot, to: spot }` (strict)                  | 200 `{ placementId, outcome: "moved" \| "already_there", from, to }` | 409 stale, gone, taken (retryable), archived; 422 not a spot of the rack                                                                                                                                                 |
| `POST /shared-racks/:id/bottles/:placementId/take-out` | `{ from: spot }` (strict)                            | 200 `{ placementId, outcome: "taken_out" }`                          | 403 a plain member and someone else's bottle ("Only the bottle's owner or an owner of this rack can take it out."); 409 stale, gone                                                                                      |
| `GET /shared-racks/:id/events`                         | `?before&limit(1..100)&owner&actor&placement&bottle` | 200 `{ events: SharedRackEventView[], nextBefore }` newest first     | 422 a bad query (`before` is a line's id). `bottle` answers only for a bottle of my own household. Only lines from my own latest joining onwards                                                                         |
| `GET /shared-racks/bottles`                            |                                                      | 200 `{ bottles: MySharedRackBottleView[] }` (my households' bottles) |                                                                                                                                                                                                                          |
| `DELETE /shared-racks/bottles/:bottleId`               |                                                      | 204 (the owner's side: withdraw, with or without access to the rack) | 404 not my bottle; 409 not in a rack                                                                                                                                                                                     |

Finding someone to invite is the existing `GET /api/v1/friends/search?q=<@name or friend code>` (exact match, rate
limited); its `person.userId` goes into `POST …/invitations`. Being friends is not needed.

The types are in `packages/domain/src/shared-racks.ts`. For the UI and the 3D view:

- `SharedRackView` has the fields of a place (`kind`, `templateId`, `rows`, `cols`, `cellCapacity`, `slotSemantics`,
  `appearance`, `indexMeaning`, `arrangementKnown`, `fallbacks`, `revision`) plus `role`, `archived`, counts and
  `permissions` (`sharedRackPermissions`). `resolveSharedRack(view)` gives the `ResolvedStorage` the existing renderer
  draws from.
- `SharedRackBottleView`: `placementId` (the handle for every member), `bottleId` (**only** for the bottle's own
  household, else null), `row`/`col`/`index`, `owner { userId, name, isMember }`, `mine`, `placedBy`, `placedAt`
  (both, and `movedAt`, null when that happened before my own latest joining),
  `movedAt`, `producer`, `wineName`, `year`, `type`, `region`, `countryCode`, `formatMl`. No photo (`image`): the
  label is drawn from the names.
- `SharedRackEventView`: `id` (the line's name and the paging cursor; no number), `type`, `occurredAt`, `actor`, `owner`, `subject`, `placementId`, `bottleId` (own
  bottles only), `wine` snapshot, `from`, `to`, `detail`.
- A database without migration 0066 answers every route 404 with "Shared racks aren't set up on this server yet."

## 4. Database functions and who may call them

Every function is `SECURITY DEFINER`, `search_path = ''`, executable by `authenticated` only (not `anon`, not
`service_role`), and takes the person from `auth.uid()`.

| Function                                                                                 | Authorisation                                                                                                                                                                                      |
| ---------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `shared_racks(p_rack, p_include_archived)`                                               | rows only for racks the caller is an active member of                                                                                                                                              |
| `shared_rack_members(p_rack)`                                                            | active member                                                                                                                                                                                      |
| `shared_rack_bottles(p_rack, p_owner)`                                                   | active member; only bottles with a placement in this rack; named columns only                                                                                                                      |
| `shared_rack_events(p_rack, p_before, p_limit, p_owner, p_actor, p_placement, p_bottle)` | active member, lines from their current membership's `joined_at` on; `bottle_id` only on the caller's own bottles; `p_bottle` filters only for a bottle of the caller's own household              |
| `shared_rack_invitations(p_rack)`                                                        | active **owner**                                                                                                                                                                                   |
| `my_shared_rack_invitations()`                                                           | the invited person; open, not expired, rack not archived                                                                                                                                           |
| `my_shared_rack_bottles()`                                                               | bottles of the caller's households; rack and spot only while an active member                                                                                                                      |
| `shared_rack_create(…)`                                                                  | any signed-in person; 10 per hour, 20 racks per person                                                                                                                                             |
| `shared_rack_rename`, `shared_rack_save_layout`, `shared_rack_set_archived`              | active owner (member: `forbidden`; anyone else: `not_found`)                                                                                                                                       |
| `shared_rack_invite(p_rack, p_user)`                                                     | active owner; 30 per hour; caps on members and open invitations; a week of quiet after a decline (per rack, and per inviter over all racks); at most 3 open invitations from one person to another |
| `shared_rack_respond_invitation(p_invitation, p_accept)`                                 | only the invited person, only while pending (and, to accept: not expired, the rack not full, the person in fewer than 20 racks)                                                                    |
| `shared_rack_cancel_invitation(p_invitation)`                                            | active owner of that invitation's rack                                                                                                                                                             |
| `shared_rack_set_member_role`, `shared_rack_remove_member`                               | active owner; never leaves a rack without an owner; removing oneself is refused                                                                                                                    |
| `shared_rack_leave(p_rack)`                                                              | active member; the last owner is refused                                                                                                                                                           |
| `shared_rack_place(p_rack, p_bottle, p_row, p_col, p_index)`                             | active member **and** member of the bottle's household; the owner is the caller                                                                                                                    |
| `shared_rack_move(…)`                                                                    | active member; any bottle of the rack; conditional on the spot the caller saw                                                                                                                      |
| `shared_rack_take_out(…)`                                                                | active member: their own bottle; an owner: any bottle (`forbidden` otherwise); conditional on the spot the caller saw                                                                              |
| `shared_rack_withdraw_bottle(p_bottle)`                                                  | member of the bottle's household; rack membership not needed; named as actor only when in the rack                                                                                                 |

Every write except `create` and `invite` (which have their own budgets) spends from a budget of 1200 writes per
person per hour (`shared_rack_write`).

## 5. Test results

Run on this branch on 2026-11-24, against throwaway databases and the local stack only.

| What                                                                                               | Result                                                                                                                                                                                               |
| -------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `bash scripts/db-test.sh` (all migrations, the whole permission suite)                             | 1918 passed, 0 failed, 0 errors; of these `99_shared_racks.test.sql` 197, the independent `99_shared_racks_redteam.test.sql` 40 and `00_hygiene.test.sql` 21                                         |
| `bash scripts/db-shared-racks-concurrency.sh`                                                      | passed (after the review fixes too); it now also holds a rack call open over a bottle that is opened at home: the opening waited about 0.6 s and went through, the history in order                  |
| `bash scripts/db-placement-concurrency.sh`, `bash scripts/db-smart-cellar-upgrade.sh`              | passed: the existing placement races and the upgrade rehearsal are unchanged by the new triggers                                                                                                     |
| `bash scripts/db-shared-racks-roundtrip.sh`                                                        | 65 constraints and indexes of the shared-rack tables read the same after `pg_dump` and a restore (CI's backup rehearsal had found one that did not: the name check, written with BETWEEN; rewritten) |
| `pnpm db:types:check`                                                                              | `database.types.ts is up to date`                                                                                                                                                                    |
| `bash scripts/check-migration-immutability.sh 71aa349`                                             | OK (1 new migration file, none on the base changed)                                                                                                                                                  |
| `pnpm --filter @cellr/domain test`                                                                 | 74 files, 1527 tests passed (`shared-racks.test.ts`: 24)                                                                                                                                             |
| `pnpm --filter @cellr/web test`                                                                    | 114 files passed, 2 skipped; 1669 tests passed, 13 skipped (gate 7, repository 19, service 34, register 27)                                                                                          |
| `pnpm format:check`, `pnpm lint`, `pnpm typecheck`                                                 | clean (lint: one warning in `playwright.webkit.config.ts`, a file this work does not touch)                                                                                                          |
| `pnpm --filter @cellr/web e2e shared-racks-api --project=desktop --trace off` (after `pnpm build`) | 12 passed (19.0 s)                                                                                                                                                                                   |
| `node apps/web/scripts/e2e-suites-check.mjs`                                                       | 1410 tests = 350 (3d) + 1060 (core), none in both; the new spec is in the core suite                                                                                                                 |
| `pnpm architecture:inventory -- --check`, `vitest run src/server/system`                           | up to date; 27 passed                                                                                                                                                                                |

Not run here: the whole end-to-end suite (only the new spec), the restore rehearsal (needs Docker), anything
against a hosted database.

In one parallel run of `pnpm test`, while a build and the database scripts were running on the same four cores, one
existing test (`packages/domain/src/storage-compat.test.ts`, "every kind and every size the database allows") ran
into its 5 s limit. Run on its own the package passes, as above. It is not a test of this work.

The numbers above are from 2026-11-24 after the review fixes of ADR-010 §14, run on the foundation branch. The API
end-to-end spec was run again on the branch of the screens, which contains this branch whole.

## 6. What a real concurrency test found

`scripts/db-shared-racks-concurrency.sh` found a deadlock in the first design: the rack lock was `FOR UPDATE`, and a
line of history written from an owner's own cellar (opening a bottle) takes `FOR KEY SHARE` on the rack row through
the foreign key of `shared_rack_events.rack_id`. A move held the rack and waited for the placement; the opening held
the placement and waited for the rack. The rack lock is now `FOR NO KEY UPDATE`, which is exactly what lets a key
share through; the script ran clean three times in a row afterwards and is a step of CI's `database` job.

## 7. Known gaps and risks

1. **No screens**, no push notices, no swap of two bottles in one step, no temperature zones for a shared rack, no
   label photos across households (the 3D label is drawn from the names).
2. **Depth**: the whole-spot key and the shared depth switch are in place and tested with the switch turned on inside
   a rolled-back transaction, but the service refuses any index above 1 while `DEPTH_PLACEMENT_ENABLED` is false, and
   for a rack more than one deep it relies on `placementProblem` with the occupants read just before (the database
   then only checks bounds and uniqueness, not "behind a taken front"). When depth is released this needs the same
   care the private cellar gets (handoff to the depth workstream). With the switch OFF the database itself refuses
   any index above 1 in a rack that is already deep (`depth_not_enabled` from place and move, tested), while moving
   a bottle out of the back and taking it out keep working.
3. **Account deletion racing a write that names the same person** can deadlock (the deletion holds the account row
   and wants the member or rack row; the write holds those and needs a key share on the account row). Postgres ends
   one of the two after its deadlock timeout; either can be retried; nothing is left half done. Not reproduced in a
   test.
4. **The last owner deleting their account archives the rack** (built, tested at database level; the owner decided to
   keep it, 2026-12-06). The account screen does not warn about it; `server/account/service.ts` was not changed.
5. **A person who leaves the household that holds their bottle** stays named as the owner of the placement; the
   household's remaining members can still end it from their cellar, and any rack member can record taking it out.
6. **Export (review N3), not changed, on purpose for now.** A bottle that stands in a shared rack is exported as a
   bottle without a place (its `place` is empty, which is true of the household's own cellar), and the export does
   not add "in shared rack <name>, shelf r, spot c". Why not now: the export (`server/export`,
   `packages/domain/src/export.ts` and `export-v2.ts`) has two versioned, documented formats whose columns are a
   contract with whoever re-imports them; adding a field means a format decision (a new column in version 2, or a
   version 3) that belongs with that module, and the fact itself is available to the owner today through
   `GET /api/v1/shared-racks/bottles` (own bottles only: rack name and spot while a member). What a later change
   needs: one optional column `sharedRack` on the owner's own bottle rows, filled from `my_shared_rack_bottles()`;
   nothing cross-household. Rack history is not part of a personal export. Nothing of another household can leak
   into an export (it reads household tables under the unchanged policies).
7. **A household co-member who is not in the rack** and changes the bottle at home is NOT named in the rack's
   history (review S1, fixed): the line has no actor and says it was done by the owner's household.
8. **History visibility**: since the owner's decision (2026-12-06) a member sees the history from their own latest
   joining onwards. The rack as it stands (bottles, members) is shown in full: those are physical facts.
9. **`shared_rack_events` grows for ever** by design; the write budget bounds it per person. No retention job.
10. **A database without the migration** is answered "not set up" by code that is unit-tested; it was not exercised
    end to end (that needs the functions hidden from PostgREST while other specs run).
11. **The restore rehearsal** (`scripts/db-backup/rehearse-restore.sh`, needs Docker) was not run here; it runs in CI.
    The fingerprint of a restored database includes the new objects automatically.

## 8. Release, activation and rollback

1. **Merge** changes nothing for anyone: the gate is closed everywhere but `next dev` and previews, and only where
   `CELLR_SHARED_RACKS=1` is set.
2. **The migration** is applied only by `docs/MIGRATIONS.md` §2, on the owner's decision. It is additive; on a
   database with data it adds empty tables and two triggers that return at once for every existing bottle. Until it
   is applied, an open deployment answers "not set up".
3. **A preview** that should use it: `CELLR_SHARED_RACKS=1` and a database that has the migration and is declared as
   the test database (`CELLR_SMART_CELLAR_WRITE_DATABASE`, the existing rule). A preview on the production database
   never writes.
4. **Production** (owner decision 2026-12-06): a closed pilot first, then a separate owner GO. The pilot is
   `CELLR_SHARED_RACKS=1` plus `CELLR_SHARED_RACKS_PILOT_USER_IDS` (the pilot users' ids) on the authorized production
   release (`CELLR_SMART_CELLAR_PRODUCTION_DATABASE`), plus the migration by `docs/MIGRATIONS.md` §2, all by the
   owner. Unset (as merged), production is closed for everybody. Opening it for everyone is a further reviewed change
   of `lib/shared-racks-gate.ts`.
5. **Rollback** is unsetting `CELLR_SHARED_RACKS` (the pilot included; removing one id closes it for that person):
   every route is 404 again and the data stays. The private flows
   keep ending placements correctly while the gate is closed (that is the database's work, not the API's).

## 10. Owner decisions of 2026-12-06 (foundation)

The decisions and what each changed are in ADR-010 §12; privacy and retention in ADR-010 §15. In short, on this
branch:

| Decision                               | What changed                                                                                                                                                                                                                                                                                                                                                                            |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Taking out someone else's bottle    | `shared_rack_take_out`: a plain member and someone else's bottle answers `forbidden`, writes nothing (a non-member still `not_found`). Domain `takeOutOthers` + `canTakeOutSharedRackBottle`; service 403 with its own sentence. Never touches the bottle row (pinned again). Moves unchanged.                                                                                          |
| 2. Last owner deletes their account    | Kept (archive); verified.                                                                                                                                                                                                                                                                                                                                                               |
| 3. Names after account deletion        | The append-only trigger's one exception clears a deleted account's references AND the names next to them, nothing else; check constraints forbid a name without its existing account (history and placements); no name copied into membership rows; `member_joined` no longer names the inviter; a deleted owner's open invitations for the rack are cancelled.                         |
| 4. Label photos                        | Not shared; pinned on the functions' signatures (SQL), with real label photos (red team D2) and through the API.                                                                                                                                                                                                                                                                        |
| 5. Inviting                            | Owners only; pinned (SQL, domain).                                                                                                                                                                                                                                                                                                                                                      |
| 6. History from one's joining          | `shared_rack_events` reads only from the caller's current `joined_at` (every filter, the cursor, the placement lookup); `gone` only inside that window; `joined_at` = `clock_timestamp()` when accepting. Owners too.                                                                                                                                                                   |
| 7. Limits                              | Kept; stated in ADR-010 §12 and pinned in `shared-racks.test.ts`.                                                                                                                                                                                                                                                                                                                       |
| 8. Inviting without friendship         | Kept.                                                                                                                                                                                                                                                                                                                                                                                   |
| 9. Production: closed pilot, then a GO | `lib/shared-racks-gate.ts`: on the authorized production release, with `CELLR_SHARED_RACKS=1`, open only for the signed-in people in `CELLR_SHARED_RACKS_PILOT_USER_IDS` (admin-list rules: strict ids, max 50, any malformed entry = nobody, no wildcard), decided per request from `ctx.userId`. Unset = closed for all. Registered in the architecture register and `docs/SETUP.md`. |

**Test results of this run** (2026-12-06, on this branch, throwaway databases and the local stack only):

| What                                                                                               | Result                                                                                                                                                                                                                                      |
| -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `bash scripts/db-test.sh`                                                                          | 2421 passed, 0 failed, 0 errors; of these `99_shared_racks.test.sql` 229 and `99_shared_racks_redteam.test.sql` 62 (counted per file on a throwaway cluster)                                                                                |
| `bash scripts/db-shared-racks-concurrency.sh`                                                      | passed, with the new step 2b (a manager's taking-out against their demotion, 20 rounds: 13 first, 7 refused `forbidden`, nothing written) and `forbidden` as a clean answer of the hammer (360 requests: 68 placed, 62 moved, 24 taken out) |
| `bash scripts/db-shared-racks-roundtrip.sh`                                                        | 68 constraints and indexes read the same after a dump and a restore (the four new check constraints included)                                                                                                                               |
| `bash scripts/db-smart-cellar-upgrade.sh`                                                          | passed                                                                                                                                                                                                                                      |
| `pnpm db:types`, `pnpm db:types:check`                                                             | up to date (the public functions' signatures did not change)                                                                                                                                                                                |
| `pnpm format:check`, `pnpm lint`, `pnpm typecheck`                                                 | clean (lint: the two existing warnings in `playwright.webkit*.config.ts`, files this work does not touch)                                                                                                                                   |
| `pnpm test`                                                                                        | all passed: domain 2510, web 2743 (13 skipped, as before), the scripts' packages 75 + 316 + 91 + 134                                                                                                                                        |
| `pnpm architecture:inventory`, `vitest run src/server/system`                                      | regenerated (one env var, one import); 27 passed                                                                                                                                                                                            |
| `pnpm --filter @cellr/web e2e shared-racks-api --project=desktop --trace off` (after `pnpm build`) | 14 passed. The first run had 2 failures in the new assertions themselves (an expected order, a SQL parameter type in the test), fixed in the spec; the rerun on the same build passed                                                       |

Not run on this branch: the screens' specs (on the UI branch), the whole e2e suite, the restore rehearsal (needs
Docker), anything against a hosted database. No environment variable was set anywhere.

**Remaining gaps after this run** (besides §7): the export does not include shared-rack data and there is no
self-service erasure of one's name while keeping the account (ADR-010 §15); the privacy information for users does
not describe shared racks yet; the pilot can only be opened on the authorized production release, which no local or
CI server is, so the "listed person on the release" path is proven by the gate's unit tests, not end to end.

## 12. Review fixes and final hardening (2026-12-06)

**Review (S-1, N-1..N-3).** Who placed a bottle and when, when it was last moved, when others joined, when the rack
was made or changed, and answered invitations are history: shown only from the caller's own latest joining. Lines
are named by a random `id` (also the paging cursor); the global `seq` is never shown; the rack's `revision` is a
random token. ADR-010 §6, §7, §15.

**A. Nothing before one's joining, read by read.** Also `my_shared_rack_bottles` (no placing time from before, no
order by time), the owners' invitation answers (a decline the caller could not know is not told: the invitation is
made and held until the person's week of quiet is over; cancelling an invitation answered before their joining is
`not_found`). The table of every read is in ADR-010 §15; tests: SQL §10b, §10c, the API spec.

**B. No bottle is ever stuck.** Proved for every lifecycle (SQL §16, §16b with an invariant over every placement; API
"no bottle is ever stuck"): the last manager's account goes and their household lives on (the household withdraws;
the rack, archived with nobody in it, stays archived: nobody can restore it); the household is deleted (its bottles go,
each placement ends with a line); remaining members of an archived rack take out their own and may leave; a rack
with nobody in it: every placement is still ended by its bottle's household. No change was needed for that; the
documentation is in ADR-010 §7.

**C. Privacy.** (1) Export version 2 carries `sharedRacks` (memberships, own bottles in a rack, the lines about the
person in their own time) where Shared Racks is open for them; version 1 unchanged; a database without the migration
gives no section (`public.my_shared_rack_export()`, `server/export`, register edge svc-export → data-shared-racks).
(2) Leaving or being removed cancels every open invitation by or for that person in that rack and clears who invited
them; the membership ends at clock time, after its own line. Erasure of the name on leaving is an owner decision. (3)
Retention: a proposal for the owner, nothing destructive built. (4) `SHARED-RACKS-PRIVACY.md`: the notice text in
Dutch and English, and the owner's legal decisions as questions.

**D.** The compare-and-swap base (main at 8d08305) is merged in; no conflicts.

**Results on this branch** (2026-12-06; throwaway databases only):

| What                                                                                           | Result                                                                                                                         |
| ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `bash scripts/db-test.sh`                                                                      | 2461 passed, 0 failed, 0 errors (`99_shared_racks` 268, red team 63, counted per file)                                         |
| `db-shared-racks-concurrency.sh`, `db-shared-racks-roundtrip.sh`, `db-smart-cellar-upgrade.sh` | passed; 70 constraints and indexes identical after dump and restore                                                            |
| `pnpm db:types:check`                                                                          | up to date                                                                                                                     |
| `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test`                                | clean (the two known lint warnings in untouched files); domain 2510, web 2747 (13 skipped), scripts 75 + 316 + 91 + 134 passed |
| `pnpm architecture:inventory`, `vitest run src/server/system`                                  | regenerated; 27 passed (register 1.23.3)                                                                                       |
| Browser and API specs                                                                          | run on the UI branch, which contains this branch whole (report §11)                                                            |

**Final attack review (run 8).** The export carries every line about the person (also from an earlier stay), at most
the newest 5000 with `historyTruncated`; an invitation that a later owner sends to someone who said no before their
joining is made and held for the week of quiet instead of refused (`not_now` is gone); leaving also clears who sent
the invitations that are no longer open. Tests: SQL §10c, §15, §19 (the reviewer's rejoin case, truncation), the API
spec (held invitation, export across a rejoin).

## 13. Privacy, retention and anonymisation (owner GO and amendment, 2026-12-06)

> **Superseded wording** (review run 13, minor 6): this section records the round of 2026-12-06 in the words of
> that day. Where it says "anonymisation" or "anonymised" of a departure or of lines past 36 months, read
> **"no longer named; pseudonymous"**: only a rack purged whole is anonymous (review run 12, M-1, §16 below; ADR-010
> §15.2).

Built in migration 0066 itself (applied nowhere); ADR-010 §15 is rewritten for it, the notice is
`SHARED-RACKS-PRIVACY.md` (short layer and full text, NL/EN, with a table of where the code makes each sentence true),
and the legal assessment is the new `SHARED-RACKS-PRIVACY-ASSESSMENT.md` (per-category table, balancing test with
art. 21, DPIA screening, roles, the runbook for requests, residual identifiers; open points marked
**[CONFIRM: owner]** / **[CONFIRM: lawyer]**).

- **Departure anonymisation.** Leaving or being removed clears the person from every line of that rack in the same
  transaction; no later line names them (`shared_rack_named`, race-free with `FOR SHARE`); coming back restores
  nothing. A standing bottle keeps its owner until it comes out. `shared_racks.created_by` is gone (the
  `rack_created` line says who made it, and forgets them like every line).
- **Retention** `private.shared_rack_retention()`, pg_cron job `shared-racks-retention` (daily at first, hourly since review run 11, §15; skipped with
  a warning without pg_cron): invitations 30 days after the answer or the expiry, ended memberships 12 months, history
  anonymised after 36 months in every rack, archived racks SETTLED (`settled_at`: the last bottle out) and deleted 24
  months later, closed or refused privacy requests 24 months, run counts 90 days. Bounded, idempotent, counts only.
- **Archived racks** stay readable and let bottles out; place and move answer `archived` and the table refuses an
  insert. A bottle still in a rack archived for 12 months gives a computed reminder (`archived_long`); no push (a
  later option).
- **Privacy requests**: `private.shared_rack_privacy_requests` (no free text), private functions to open, decide and
  close (idempotent); access and portability (the operator export without limit), rectification (resync of name
  snapshots), erasure and objection (anonymise up to a cutoff; an upheld objection also stops new lines naming them),
  restriction (masked in the reads for others). None ends a membership. Each exception of the append-only trigger
  proves itself from the register, the membership, the account or the line's age.
- **Operator view**: `public.admin_shared_racks_privacy()` (service role), a section of System › Health (counts only,
  strict schema); the job is in the health catalogue.

**Results on the foundation branch** (throwaway databases only):

| What                                                                                  | Result                                                                                                                                                                                                                                                                     |
| ------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `bash scripts/db-test.sh`                                                             | 2646 passed, 0 failed, 0 errors (shared racks: main + red team 429, privacy 87)                                                                                                                                                                                            |
| `db-shared-racks-concurrency.sh`                                                      | passed, with step 3b (leaving) and the new step 3c (an objection granted against the person, an owner and an opening at home)                                                                                                                                              |
| `db-shared-racks-roundtrip.sh`, `db-smart-cellar-upgrade.sh`                          | passed; 82 constraints and indexes identical after dump and restore                                                                                                                                                                                                        |
| `pnpm db:types:check`                                                                 | up to date                                                                                                                                                                                                                                                                 |
| `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test`                       | clean (the two known lint warnings in untouched files); domain 2515, web 2747 (13 skipped), scripts 75 + 316 + 91 + 134                                                                                                                                                    |
| `pnpm architecture:inventory`, `vitest run src/server/system`                         | regenerated; passed (register 1.23.5)                                                                                                                                                                                                                                      |
| one `pnpm build`, then `e2e shared-racks-api account.spec --trace off`, both projects | 38 passed, 16 skipped (the API spec is desktop only), 0 failed. Two expectations of the API spec follow the departure rule: a bottle a removed member takes back is withdrawn without naming them, and the export after leaving and coming back holds the second stay only |

The screens' specs are on the UI branch, which contains this branch whole.

## 14. Review run 10: legal hold, departure clearing and System › Privacy (2026-12-07)

The owner accepted departure anonymisation on conditions (export before leaving, a clear warning that leaving is
irreversible, the person's own data untouched, what stays identifiable stays in scope of access, pending requests not
frustrated, no extra identification register). 0066 stays one migration and was edited in place; 0064, 0065 and 0067
are untouched. ADR-010 §15, the notice, the assessment and `docs/BACKUP-RECOVERY.md` (§6.4 maximum age, §7.6 privacy
after a restore) are updated.

- **Legal hold (B-1).** An access, portability or rectification request that is open or granted holds the person's
  data (`private.shared_rack_held`): leaving still ends the membership, but nothing is cleared, and the retention
  neither deletes nor ages their rows (rate-limit counts included). Closing or refusing the request applies what was
  held in the same transaction; a sweep (step s, hourly since review run 11, at most 500 person-rack pairs) clears whatever remains.
- **What a departure clears (B-2).** The person's shared-rack rate-limit counts; the ended member row keeps only the
  day (UTC) and no `ended_by` / `invited_by`; accepted invitations to them are deleted, `invited_by` cleared in every
  state (a decline's week of quiet excepted); the bottle id on lines where they were the owner; the placement id of a
  finished stay whose owner is forgotten (`private.shared_rack_unlink`). The departure line is written after the
  membership ended, so it never names them. A standing bottle stays linked and reads "X (left)": pseudonymised while it
  stands, and once it left and the links are cleared no longer named, but still pseudonymous to CELLR while the
  household's own bottle record exists (corrected in review run 13; only a purged rack is anonymous). The replay follows only linked lines; concurrency step 7b
  proves an unlinked stay replays and a half-unlinked one is caught.
- **Ageing (M-2).** A finished stay whose newest line is older than 36 months is unlinked; a standing placement keeps
  its aged lines (operational). Shared-rack counts older than 24 hours are pruned.
- **Restriction (M-1).** Masked lines show the minute; the owner of a standing bottle stays visible (operational).
- **Invitations list (M-3).** Names an inviter only while they are an active member.
- **Register and System › Privacy (M-4).** `private.shared_rack_requests_guard`: insert only as open with the due date
  computed; immutable identity columns; open → granted | refused → (granted) closed, stamped with the admin; identity
  verified once; one extension of at most two months with a reason; the cutoff once at a grant; deletion only when the
  account is gone or 24 months after closing; no truncate. New columns `decided_by`, `closed_by`,
  `identity_verified_at`, `extended_to`, `extension_reason`. Seven `public.admin_shared_rack_*` wrappers (service role
  only) feed `/admin/system/privacy` (allowlist + admin session in every page and action): the admin types a handle or
  id and sees only unfinished requests, never data. A granted access or portability request lifts the 5000-line limit
  of the person's own export until it is closed. The SQL editor is break-glass only.
- **Backups (M-5).** The notice states 7 days for the provider's backups and at most 35 days for off-site dumps
  [CONFIRM: owner]; BACKUP-RECOVERY §7.6 runs the retention after a restore, re-applies decisions from the
  correspondence and tells people whose departure could not be replayed. No ledger table.
- **Minors.** `forget_person` acts only for a granted erasure or objection (m-1); ADR §15.4 says the proof guards
  against mistakes, not against an operator with SQL (m-2); the rollback header lists every object and is tested by
  the roundtrip script (m-3); an operator's removal reads as "left" (m-5); notice and assessment wording, including a
  table of technical measures with their tests against legal points (m-6); `cutoff` and `extendedTo` in the TS export
  mapping, and the invitations to and from the person (m-7).

**Findings outside this change.** `private.rate_events` buckets of other features are pruned only when the same person
uses the same bucket again (0002, `consume_rate_limit`): a bucket never used again stays until the account goes.

**Results on the foundation branch** (throwaway databases only):

| What                                                                                 | Result                                                                                                                                                  |
| ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `bash scripts/db-test.sh`                                                            | 2702 passed, 0 failed, 0 errors (shared racks: main 319, privacy 90, hold 53, red team 110)                                                             |
| `db-shared-racks-concurrency.sh`                                                     | passed, with the new step 7b (a former member's finished stay untied whole, the standing bottle tied, the replay exact; a half-untied stay caught)      |
| `db-shared-racks-roundtrip.sh`                                                       | passed: 84 constraints and indexes identical after dump and restore; the rollback in 0066's header leaves the schema as before 0066, and 0066 reapplies |
| `db-smart-cellar-upgrade.sh`, `pnpm db:types:check`                                  | passed; up to date                                                                                                                                      |
| `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test`                      | clean (the two known lint warnings in untouched files); domain 2518, web 2757 (13 skipped), scripts 75 + 316 + 91 + 134                                 |
| `pnpm architecture:inventory`, `architecture:impact`, `vitest run src/server/system` | regenerated; the impact names the seven `admin_shared_rack_*` functions; 27 passed (register 1.23.6)                                                    |
| one `pnpm build`, then `e2e admin-privacy shared-racks-api account.spec --trace off` | 40 passed, 18 skipped (the admin and API specs are desktop only), 0 failed                                                                              |

## 15. Review run 11: the hold's bound, hourly retention and the masked person's moments (2026-12-07)

No blockers; one major (M-A) and eight minors. 0066 stays one migration, edited in place; 0064, 0065 and 0067 are
untouched. ADR-010 §15.2–15.7, the notice (en and nl), the assessment (§0, §4, §5, §6, §7), `docs/BACKUP-RECOVERY.md`
and `docs/MIGRATIONS.md` are updated.

- **The hold is bounded (M-A a).** One function, `private.shared_rack_hold_ends`: an open access, portability or
  rectification request holds until its answer date (the extension counts) + 7 days, then lapses (the request stays
  open and past due); a granted access or portability request holds 30 days after its decision, the same window in
  which the person's export is lifted (to 8000 lines); a granted rectification holds nothing (the resync answered it,
  and the grant applies what was held at once). The retention's new step (h) closes a granted access or portability
  request past its bound as `expired`, by nobody (`closed_by` null, `closed_reason` 'expired', counted in
  `requests_closed`); the register's guard allows exactly that, proved from the row, and only then. Every period holds
  at most plus the bound.
- **Visible (M-A b).** `admin_shared_racks_privacy().requests.holds` (active, oldest in days) and `grantedOverdue`
  (granted, not closed 32 days after the decision; an attention item), `lastRun.requestsClosed`; shown in System ›
  Health. Counts only; the strict domain schema follows.
- **Masked while held (M-A c).** A former member under a hold is read by the remaining members as masked, like a
  restriction (`private.shared_rack_masked_users`); their own export keeps every line.
- **A masked person's moments (m-A).** The member list gives no joining moment for them (and sorts by name); their
  bottles' placed and moved moments and their invitations' moments are given to the day (UTC); the inviter's name of an
  invitation by a masked person is not given.
- **The register (m-B, m-D).** A decision or a closing needs an admin; a grant needs a verified identity, for every
  kind (each right acts on, or shows, someone's data on their word; a refusal needs none). New `opened_by` (never
  changes) and `verified_by` (only with the verification). The private functions answer `admin_required` and
  `not_verified` on the break-glass path; the guard refuses the same by hand. Four eyes is recorded, not enforced (an
  owner decision).
- **Trust boundary (m-C).** ADR §15.4: the wrappers trust the service role; the app's allowlist and admin session are
  the authorisation. No database allowlist.
- **Export size (m-E).** The lifted export is capped at 8000 lines (measured 340–400 bytes a line compact, 550–610
  indented; 60,000 lines measured 13 MB, beyond one response of about 4.5 MB). The route writes indented JSON up to 3
  MB and compact JSON above (`server/export/body.ts`). More than 8000 lines: the break-glass path in the runbook.
- **Cookie (m-F).** The person cookie of System › Privacy is `secure` from the build (`isProductionBuild`), not from a
  request header.
- **m-G** accepted; **m-H**: the notice says that a standing bottle's lines stay tied to its stay.
- **Hourly (scale).** `'29 * * * *'`; at most 120,000 lines a day per step, 12,000 person-rack pairs, 2,400 racks (ADR
  §15.3). The view calls the retention late after three hours, the health catalogue after three of its intervals.

**Deviations.** E's "HOLD bound" checks of `attacks-r11.sql` (lines older than 36 months, the settled rack, the ended
membership, the old counts) still fail BY DESIGN: their request is granted at the moment of the run, so its 30-day
bound has not passed and the hold keeps everything; `99_shared_racks_privacy_bound.test.sql` §4 runs the same 37
months with the request's clock moved too, and converges. `attacks-r10.sql` calls the private request functions
without an admin and grants without a verified identity, which m-B now refuses; with those calls given an admin and a
verification, only its documented placement-link limits fail (a standing bottle keeps its lines linked, ADR §15.7) and
one exact comparison that does not know the new `requests_closed` count.

**Results on the foundation branch** (throwaway databases only):

| What                                                                                 | Result                                                                                                                      |
| ------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------- |
| `bash scripts/db-test.sh`                                                            | 2737 passed, 0 failed, 0 errors (shared racks: main 319, privacy 90, bound 35, hold 53, red team 110)                       |
| `db-shared-racks-concurrency.sh`                                                     | passed (step 3c now registers, verifies, decides and closes with an admin)                                                  |
| `db-shared-racks-roundtrip.sh`                                                       | passed: 87 constraints and indexes identical after dump and restore; the rollback in 0066's header is exact, 0066 reapplies |
| `db-smart-cellar-upgrade.sh`, `pnpm db:types:check`                                  | passed; up to date                                                                                                          |
| `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test`                      | clean (the two known lint warnings in untouched files); domain 2518, web 2759 (13 skipped), scripts 75 + 316 + 91 + 134     |
| `pnpm architecture:inventory`, `architecture:impact`, `vitest run src/server/system` | regenerated; the schedule `29 * * * *` and the new import of `server/export/` are in it; passed (register 1.23.7)           |
| one `pnpm build`, then `e2e admin-privacy shared-racks-api account.spec --trace off` | 40 passed, 18 skipped (the admin and API specs are desktop only), 0 failed                                                  |
| E's `attacks-r11.sql` + `attacks-r11b.sql`                                           | 22 passed, 4 failed: the four "HOLD bound" checks, by design (above)                                                        |

## 16. Round 3 and review run 12: the export without a limit, the hold's scope, disaster recovery (2026-12-07)

Owner decisions of 2026-12-07 and E's review run 12. 0066 stays one migration, edited in place; 0064, 0065 and 0067
are untouched. ADR-010 §15.2–15.7, the notice (en and nl, both layers), the assessment (§0, §4, §5, §6, §7),
`docs/BACKUP-RECOVERY.md` §7.6 and §8, and `docs/MIGRATIONS.md` are updated.

**Disaster recovery: there was a BLOCKER, and the smallest fix is built.** A restore of an older dump brought back
every departure, deleted account and privacy decision taken after the restore point, and the retention cannot undo
those (it sees periods, not steps); §7.6 asked the operator to re-apply them "from the correspondence", which misses
every departure and account deletion done in the app. Fix (a), built: `scripts/restore-privacy-replay.sh` compares the
old project (read only) with the restored one and replays, on the restored one only: deleted accounts (as the app
deletes one), privacy requests taken further (through the register's own functions), departures, and people who left
and came back; with a run of the retention before and after. Dry run by default, counts only (never an id, a name or
an address), connection strings from two environment variables, `--apply` in one transaction that re-plans and
refuses when anything is left, a guard against a plan too large to be a privacy replay. What the register will not
take again (an extension whose date has passed by now) is left for the operator, never forced. Tested by
`scripts/db-restore-privacy-replay.sh` on two throwaway databases (CI step "Privacy replay after a restore"),
including that nothing past its age is left after the restore of an older dump. Fix (b), a suppression list for when
the old project cannot be read at all, is NOT built: it is an owner decision, described with its privacy properties in
BACKUP-RECOVERY §7.6.

- **The export has no limit of lines.** `public.my_shared_rack_history(p_after, p_limit)` pages the person's history
  in SQL (keyset on the line's id, at most 1000 a page, through the private `shared_rack_history_page` over the three
  per-person indexes; a cursor that is not the caller's own line is refused); `my_shared_rack_export()` gives the
  head. The route streams version 2 (`server/export/stream.ts`, a pull-based `ReadableStream`): memory stays at one
  page (60,000 lines, 19.4 MB of body, and 240,000 lines, 77.8 MB, both about 0.25 MB of heap at the peak, measured
  with a forced collector). The hosting's 4.5 MB body limit does not apply to streamed responses (its documentation of
  function limits); the 60-second maximum duration does. One export at a time per person (`export_stream`, 1 per 70
  seconds, longer than a stream can run) and 4 an hour (`export_stream_hour`), before the general 10 an hour; atomic
  (sliding window under an advisory lock). `historyTruncated`, the 5000 and the 8000 and "a grant lifts the limit"
  are gone; the 30-day bound of a granted request stays (the time to download). Version 1 is unchanged.
  `server/export/body.ts` is removed.
- **DSAR runbook.** An access or portability request is answered with the person's own full export; the break-glass
  `private.shared_rack_export` only when they cannot sign in (assessment §4).
- **The hold's scope (M-2).** A hold keeps only its own person's data, and only what their export contains. Held or
  not, a departure clears at once who put a bottle there, who ended or invited a membership, an open invitation they
  sent, their rate-limit counts and the tie of a finished stay (`shared_rack_unlink` has no hold check: a held actor
  does not keep another person's stay tied, M-2(a)); the retention prunes a held person's counts too, and its purge of
  a rack no longer keeps who ended or invited a held person's membership. Rectification holds nothing, open or granted
  (M-2(b)). An extension after the answer date is refused by `request_extend` (`too_late`) and by the register's guard
  (M-2(c)), so an overdue request cannot hold again.
- **Received at (minor 3).** The guard, `request_open`, the admin wrapper and the portal refuse a receipt in the future
  or more than three months back. Three months and not a day: the portal registers the day a request was received,
  which can be days before it is typed in, and three months is the longest a deadline can run (one month plus two);
  an older receipt is a typing mistake.
- **Chains of holds (minor 1).** `requests.holds.continuous`: the people held without a break for more than 60 days
  and the longest stretch in days (each request's hold as an interval; overlapping and touching ones joined per
  person); System › Health shows both. A late grant still gives the person 30 days from the grant: the delay is the
  operator's, not theirs.
- **Capacity (minor 4).** ADR §15.3 now has E's measurements (17–35 s a run, about 205,000 lines, on 1.2 million lines
  with 16 writers: p99 591 ms against 430 ms, no lock waits) and says that the sweep and the purge work on whole
  persons and racks, so a run is not bounded by `p_batch`. The "120,000 lines a day per step" is withdrawn. Not
  refactored.
- **Pseudonymous, not anonymous (M-1).** Every place that claimed anonymisation where links remain now says: the rack
  no longer names you; pseudonymous to CELLR while your own cellar record of that bottle exists; the members may
  remember. Only a purged rack is called anonymous. No product change.
- **CI failure of concurrency step 7b (urgent).** Root cause: a flaw in the TEST, not in the unlink. The control
  untied one line of a stay by hand and then restored it by its spot (`to_row`, `to_col`), which also re-tied earlier
  stays on that spot that the departure had rightly untied, so the replay saw a bottle placed on a spot still taken.
  Whether that happened depended on which spots the random hammer had used, hence flaky. Fixed: the control unties
  and restores exactly one line by its order number and asserts one row each way. The unlink itself is one UPDATE
  statement over whole stays (all or nothing), and a finished stay can get no new line (its placement row is gone and
  ids are never reused), so it cannot be half untied. New step 7c: 6 sessions hammering while two members leave and
  rejoin 6 times each and the retention runs 12 times in parallel; the replay still matches the occupancy, every stay
  is whole, no finished stay of a forgotten owner is left tied, never a deadlock. Five runs of the whole script, all
  passed (step 7b untied 78, 64, 57, 54 and 67 lines whole and caught the partial untie each time; step 7c untied 13,
  11, 16, 24 and 15 lines).

**Deviations from E's files.** `attacks-r12.sql`: "R12 B open rectification holds" fails by design (a rectification
holds nothing now, E's own M-2(b)); "CHAIN ~150 days" fails because the file ages only the previous request, so its
data spans about 37 days, which the metric reports correctly (our own chain test, three grants 25 days apart, reads
75); "M invitations: inviter hidden, day only" also counts Ann's invitations to members who are active, which have
nothing to mask. Its export-cap section was replaced, as the cap is gone, by a check that a page never exceeds 1000.
`attacks-r12b.sql`: the one failure is the re-link by `bottles.opened_at`, `opened_by` and the year: that is M-1,
documented as pseudonymous, with no data change (owner decision: no product change). `attacks-r12c.sql`: all pass.
`attacks-r11.sql`: three "HOLD bound" checks fail by design, as in §15 (the fourth, the old counts, now passes: no
hold keeps the counts).

**Results on the foundation branch** (throwaway databases only):

| What                                                                            | Result                                                                                                                                  |
| ------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `bash scripts/db-test.sh`                                                       | 2769 passed, 0 failed, 0 errors (shared racks: main 321, export pages 10, privacy 90, bound 54, hold 54, red team 110)                  |
| `db-shared-racks-concurrency.sh`, five times                                    | passed five times (7b and 7c as above)                                                                                                  |
| `db-restore-privacy-replay.sh`                                                  | passed: the six counts, no id, address or name; nothing deleted comes back, nothing past its age is left; the late extension left alone |
| `db-shared-racks-roundtrip.sh`                                                  | passed: 90 constraints and indexes identical after dump and restore; the rollback in 0066's header is exact, 0066 reapplies             |
| `db-smart-cellar-upgrade.sh`, `pnpm db:types:check`                             | passed; up to date                                                                                                                      |
| `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test`                 | clean (the two known lint warnings in untouched files); domain 2518, web 2768 (13 skipped), scripts 75 + 316 + 91 + 134                 |
| `architecture:inventory`, `architecture:impact`, `vitest run src/server/system` | regenerated; passed (register 1.23.8)                                                                                                   |
| E's `attacks-r11.sql` + `r11b`; `r12`; `r12b`; `r12c`                           | 23/3, 43/3, 16/1, 19/0 (passed/failed): every failure as described above                                                                |

## 17. The hang on the real Supabase stack, and review run 13 (2026-12-07)

**The CI blocker: `99_shared_racks_export_pages.test.sql` hung on the real Supabase stack** (job _Database · real
Supabase stack_, cancelled at its 20 minutes twice). Root cause, reproduced, not assumed: the suite's earlier files
roll back, and leave dead tuples behind; while this file's 80,000 inserted lines were not yet committed, autovacuum ran
on `private.shared_rack_events` and recorded `reltuples = 0, relpages = 1579`. PL/pgSQL keeps a generic plan for a
query from its sixth call on; with those statistics the generic plan of `private.shared_rack_history_page` read the
whole table for every page. On Postgres 16 with the same statistics forced: pages 1–5 about 16 ms, page 6 onward
about 1.8 s each; on the local Supabase stack (Postgres 17, JIT on) the whole suite was killed after 9 min 46 s, the
query still in that function. A production problem, not a test problem (a hosted table can get the same statistics),
so it is fixed in 0066: the function is planned for every page with its own values
(`plan_cache_mode = force_custom_plan`), and the page is read as a join of its line numbers to the lines. Measured:

| Where                                                    | Before                   | After                                                                    |
| -------------------------------------------------------- | ------------------------ | ------------------------------------------------------------------------ |
| CI, real Supabase stack                                  | over 18 min, cancelled   | to be seen on the next CI run                                            |
| Local Supabase stack (the CI image), whole suite         | killed after 9 min 46 s  | 2772 passed in 33 s; this file 12.9 s, autovacuum seen running during it |
| Postgres 16 throwaway cluster, this file                 | 4.3–5 s                  | 4.4–5.7 s (61 pages)                                                     |
| Postgres 16, statistics forced to the CI state, 61 pages | 1.8 s a page from page 6 | 17 ms a page, 983 ms in all                                              |

**Review run 13.**

- **MA-1 (disaster recovery): deleted files came back after a restore.** The replay deleted only the rows of a deleted
  account's files, and §7 step 4 then uploaded every file of the Storage backup without a row, so files and photos
  deleted after the restore point (an account's, or one photo) came back, and bottle photo rows came back with the
  database. Fixed both ways: the replay now deletes every stored file's row the old project no longer has (4a), every
  bottle photo row it no longer has, a bottle that still shows one showing none (4b), and clears a picture that names a
  file that is gone (4c: `web_path` / `texture_path`, an avatar); and the Storage restore has
  `--only-rows-at-target`, which restores only the files whose row the target has, creates no bucket, and is now the
  §7 step 4 command. §7.6 said ordinary deletions were "not replayed … lost": wrong, they came back; corrected, with
  the residual risks (procedure order, pictures in catalog tables, what the incident deleted) and their owner.
- **The replay as the hosted role.** No `session_replication_role` any more: the stored files' rows are deleted with
  `storage.allow_delete_query`, the setting Storage's own guard (`storage.protect_delete`) reads. The old project is
  read in one session inside `begin transaction … read only` (repeatable read), which the server enforces, instead of
  `PGOPTIONS`, which a pooler may drop. The test now also runs on the real Supabase stack as `postgres`, which is no
  superuser there (`REPLAY_TEST_MODE=supabase`, a new step in the CI job): passed. Its source is one function
  (`read_old_project`) that fills six files; the app-wide Privacy Recovery Ledger (approved, in design elsewhere) can
  be a second source of the same files.
- **Minor 2: the mask.** Connection strings, `host=`/`user=` values, host names, IP addresses, quoted names and values,
  `Key (…)=(…)`, `Failing row contains …` and the whole DETAIL of an error are masked; tested with a fake host (an
  `.invalid` name, nothing leaves the machine) and with a set of recorded error lines.
- **Minor 1: small racks.** The notice (both layers, English and Dutch), the leave dialog and the restriction text say
  that in a rack of two or three members the others can often tell who it was anyway. ADR and assessment agree.
- **Minor 5: the hold kept a bottle's id.** The export says which wine, never which bottle row, so a hold no longer
  keeps it: a departure under a hold clears it from the lines of the person's bottles while their reference stays,
  and the history's guard allows that once the line's owner is no longer an active member of the rack (proved from
  the members table). The retention's sweep and its purge follow the same rule.
- **Minor 6:** the round of 2026-12-06 (§13) is marked as superseded wording; its line about a standing bottle is
  corrected.
- **Minor 3, re-opened by the owner: the direct call of `my_shared_rack_history`.** Measured (4 cores, 60,000 lines):
  one 1000-line page 11–15 ms, 275–800 buffers, 287 kB of JSON; one person drove 342 pages a second with four parallel
  calls and kept every core busy. Material, so every call now counts against 1000 pages an hour per person
  (`private.consume_rate_limit`, bucket `export_history_page`), refused beyond it before anything is read; the
  function is volatile, so a read-only GET cannot run it. After: the 61-page export passes unchanged, a flood is
  served 1000 pages and then refused at 0.12 ms a call, another person is not affected. Why this option and not a
  timeout or a revoke: ADR-010 §15.5.
- **Minor 4 (accepted):** a failure mid-stream leaves a file that does not parse; documented in ADR-010 §15.5.
- **The phone menu's accessibility check** measured the sheet while it faded in (260 ms) and failed on colour
  contrast (on the base branch too). The test now waits until every animation that ends has ended, then runs the same
  audit: 5 of 5 passed on the phone project.

**Results on the foundation branch** (throwaway databases and the local Supabase stack only):

| What                                                                                      | Result                                                                                                                 |
| ----------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `bash scripts/db-test.sh`                                                                 | 2775 passed, 0 failed, 0 errors (shared racks: main 321, export pages 15, privacy 90, bound 55, hold 54, red team 110) |
| the CI job _Database · real Supabase stack_, locally: `db-test` (supabase), smoke, replay | 2772 passed in 33 s (before the budget's tests); smoke all passed; the replay as `postgres` passed                     |
| `db-restore-privacy-replay.sh` (throwaway cluster)                                        | passed: eight counts, nothing deleted comes back (files and photos included), masked errors                            |
| `db-shared-racks-concurrency.sh`, three times; `db-shared-racks-roundtrip.sh`             | passed; passed                                                                                                         |
| `pnpm db:types:check`                                                                     | up to date                                                                                                             |
| `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test`                           | clean (the two known lint warnings); domain 2518, web 2768 (13 skipped), scripts 76 + 316 + 91 + 134                   |
| `architecture:inventory`, `architecture:impact`, `vitest run src/server/system`           | regenerated (unchanged); passed (register 1.23.10)                                                                     |
| `e2e admin-mobile -g accessibility --project=phone --repeat-each=5`                       | 5 passed                                                                                                               |
