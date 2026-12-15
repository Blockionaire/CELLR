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
12. **HV-1, hosted validation (2026-12-15): a withdrawn photo contribution's row comes back after a restore.** The
    replay does not cover `bottle_photo_submissions`; after a restore its row names a file that is not restored (no
    bytes return, the app shows no picture). Known residual risk (`docs/BACKUP-RECOVERY.md` §7.6), confirmed on a
    hosted project. Proposed assessment: low; a catalog record an admin handles, not a person's request to be
    forgotten; the operator checks the moderation queue after a recovery. **Owner assessment before the definitive
    release: open.**
13. **HV-2, hosted validation: the export page budget's refusal is HTTP 500 at the data API.** SQLSTATE 54000 reaches
    a direct PostgREST client as 500 (PostgREST's mapping of that code). The app maps 54000 to `rate_limited`, so a
    person using CELLR sees the right message; only a client calling the data API directly sees 500 and may retry.
    Proposed assessment: low, no change under the scope freeze; a later migration could raise PostgREST's own
    `PT429` instead. **Owner assessment before the definitive release: open.**
14. **HV-3, hosted validation: 0064 and 0067/0068 were not part of it.** The release order is 0064, 0065, 0066, 0067,
    0068; the hosted validation ran to 0066. 0064 (#198) touches rate-limit visibility only; the ledger (0067) is
    validated separately against AWS. Proposed assessment: acceptable, provided staging gets 0064 first and 0065 to
    0068 after it, as agreed between the workstreams. **Owner assessment before the definitive release: open.**
    Results and evidence: `HOSTED-VALIDATION-RESULTS.md`.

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

## 9. The screens (second run, branch `claude/sc3d-shared-racks-ui-bqvck4`)

Everything is in `apps/web/src/features/shared-racks/` and in the message namespace `sharedRacks` (English and Dutch,
the same keys). The screens add nothing to the contract of §3 and no function to §4: they call the routes as they are.

### 9.1 Where it is, and how it is mounted

- **In the cellar's 3D view** (`features/cellar/smart-cellar-3d.tsx`, mounted where the Smart Cellar renderer gate
  is open). The page passes one more server-decided boolean, `sharedRacks` (`getSharedRacksAccess(ctx.userId).open`, for the signed-in person), through
  `CellarScreen`. Shared racks therefore need both gates: `CELLR_SMART_CELLAR_3D` and `CELLR_SHARED_RACKS`.
- **`features/shared-racks/lazy.tsx` and `lazy-cellar.tsx`** are the only files other screens import: `next/dynamic`
  stubs, no logic, no words. `lazy.tsx` (the gate and where a bottle stands) is imported by screens on many pages
  and reaches only `in-shared-rack.tsx`; `lazy-cellar.tsx` (the chips, the rack's screen, the sheets, the note under
  the racks) only by the cellar's own screens. Kept apart since the merge with Redesign 2.0's P3 (only the
  translations a page needs go to the browser), so that a wine card does not bring the rack's 3D stage and its
  sentences to every page that shows one. The real code is a chunk of its own, fetched when a stub is rendered, and a stub is rendered only where
  `sharedRacks` is true. Gate closed: nothing rendered, no request, no chunk (browser test, §9.4).
- **Additions in files outside `features/shared-racks`** (insertions only; no existing line changed, except where a
  one-line JSX call had to become multi-line to take a prop):

| File                                  | What was added                                                                                                                                                                                                                                                                                       |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `app/(app)/cellar/page.tsx`           | the import of `getSharedRacksAccess` and the prop `sharedRacks={getSharedRacksAccess().open}`                                                                                                                                                                                                        |
| `features/cellar/cellar-screen.tsx`   | the prop `sharedRacks` (default false, documented) and passing it to `SmartCellar3D` and `RacksView` (those two calls)                                                                                                                                                                               |
| `features/cellar/smart-cellar-3d.tsx` | 56 inserted lines, none changed: the import of the stubs; the prop; one `useState` (which shared rack is on screen); an early return rendering `SharedRackScreen`; one line in the empty-cellar return; the chips inside the row of places; a row for a cellar with one place; the footer at the end |
| `features/cellar/racks-view.tsx`      | the prop `sharedRacks`, the import of the stub, and `SharedRackUnplacedNote` under "not placed yet"                                                                                                                                                                                                  |
| `playwright.config.ts`                | one pattern in `THREE_D_SPECS` (`shared-racks-3d*.spec.ts`)                                                                                                                                                                                                                                          |

### 9.2 The flows

1. **In the row of places.** My shared racks are chips in the same row as my own places: an icon, the name and the
   member count, and for a screen reader "Shared rack <name>, n members". With one place of my own (the cellar shows
   no row then) a row appears only when there is a shared rack to show; with no place of my own, the shared racks and
   the way in stand above the cellar's own invitation to build one.
2. **The rack** is drawn by the existing storage view (`InspectableStorage`) from `resolveSharedRack(rack)`, bottles
   keyed by placement id, labels drawn from the names. A bottle's panel says the wine, the vintage, **whose it is**
   (or "no longer in this rack; the bottle is still theirs"), who put it there and when, and offers Move, Take out
   and "History of this bottle".
3. **Owner filter**: chips "Everyone · n", "Mine · n", one per person. Local to the screen. In the flat grid a bottle
   that is left out is dimmed and says so; in 3D it is not drawn. It never moves, and while a spot is being chosen
   every bottle is shown (a spot is free only when nobody's bottle is on it).
4. **Add my bottle**: "Add my bottle" → the free spots are offered (3D placeholders, or the grid's free cells) → a
   sheet lists MY bottles (without a place first, then those in a place of my own, searchable above six) → `place`.
5. **Move**: a bottle → Move → a free spot. Sent with the spot the bottle was seen on.
6. **Take out**: a sheet says first what it is: not drinking; for someone else's bottle that it stays theirs and the
   history says who took it; for my own that it is in my cellar afterwards without a place. After my own: "Open this
   wine" (the wine's page, where drinking and rating are) or "Give it a place in my cellar" (the racks view).
7. **A refused change** (a spot just taken, a bottle moved or taken out meanwhile): the server's sentence plus "The
   rack was read again", and the rack as it is now. Nothing is retried. Someone removed meanwhile is told so at their
   next action and sees nothing of the rack any more.
8. **People**: what each role may do, the members, make owner / make member, remove (the confirmation says the
   bottles stay theirs and stay where they stand), invite by exact account name or friend code (the existing
   search), open invitations with "Take back", and leaving: the last owner is told why they cannot **before** any
   request (no Leave button is offered).
9. **Invitations for me**: a chip in the row of places and a badge on "Shared racks" under the cellar; the sheet
   says who invites me to which rack and what accepting shares. After accepting, the rack is on screen.
10. **History**: newest first, localised times, "load older", filters by owner and by who did it, and one bottle's
    history from its panel. Owner and actor are both named when they differ ("Bob moved Ann’s …").
11. **Settings** (owners): rename, layout (the catalogue's templates that hold one bottle per spot, rows, columns),
    saved against the rack's revision: a save against an older version is refused and said, and the fields take the
    rack as it is. Archive and restore, with what they mean said first.
12. **My own cellar**: under "not placed yet" (racks view) and under the 3D cellar, bottles of mine that stand in a
    shared rack are named as such, with the rack and spot while I am a member, and "It’s no longer there" (withdraw)
    always.
13. **Without 3D** (no WebGL, a lost context, or by choice "Show as a list"): the flat grid of shelves and spots does
    all of the above: every spot is a button that says in words what it is.

### 9.3 Decisions and limits

- **Create and layout use a small form of their own** (`sheets.tsx`), over the domain's own validation
  (`SharedRackCreateSchema`, `SharedRackLayoutSchema`, the template catalogue and its limits). The Rack Builder is a
  page built around one household place and its save route; reusing it would have meant editing it. Handoff to the
  builder's owner if a shared rack should be designed there: it would need a target other than a household place.
  **The look is the template's default** (or the rack's own, kept while the template stays): no look chooser here.
- **The chips in the row of places are 44 px high**, like the place chips they sit next to (the place strip of the
  3D polish). Every other control of these screens is at least 44 px too (browser test at 375 × 667).
- **The invitation badge is on the 3D view only.** Someone who never opens the 3D view does not see an invitation.
- **The lazy stubs** (`lazy.tsx` and `lazy-cellar.tsx`, about forty lines of `dynamic()` calls) are part of the 3D cellar's chunk. They
  contain no logic and no text of the feature.
- **No push notice** for an invitation or a taken-out bottle; no undo for a move (a second move does it, and the
  history keeps both).
- **Opening a rack from the racks view** is not offered (the rack lives in the 3D view); the note there names the
  rack and the spot and offers the withdrawal.
- **Dutch**: every string of these screens is translated; the server's refusals come through the existing
  `errors.known` translations.
- **Needs a physical device**: touch targets and scrolling of the row of places on a real small phone, the 3D
  picture's speed with sixty bottles on a mid-range phone, VoiceOver and TalkBack reading the grid's spot names,
  and the sheet's drag-to-close over the long people sheet.

### 9.4 After the security review: what the screens changed, and what waits

- **Who is named (S1).** A change made in the owner's own cellar by someone of that household who is not in the
  rack reaches the screens without an actor. The history says it as "Someone of Ann's household opened …" (six
  sentences, both languages; `logic.ts` `eventLine`, unit tested), never with a name the server did not give.
- **The history starts unfiltered at every opening.** The browser run found that "History of this bottle" kept a
  person filter chosen earlier in the full history, and so showed half of the bottle's story. Fixed in `sheets.tsx`.
- **A bottle that stands in a shared rack, offered "without a place" (S2).** A bottle of mine in a shared rack has
  no place in my own cellar, so every list of bottles without a place contains it. It is now said where it stands
  ("In shared rack Cellar club · shelf 2, spot 3", or "In a shared rack" when I am no longer a member), and giving
  it a place at home asks first: "… takes it out of the shared rack: its spot there becomes free, and the people of
  that rack see that it went home." Yes does exactly what the screen would have done (the database ends the stay
  in the shared rack, `bottle_relocated` in its history); No changes nothing. A bottle that stands in no shared
  rack goes through without a question. The parts are in `features/shared-racks/in-shared-rack.tsx` (reached only
  through `lazy.tsx`); the facts come from `GET /shared-racks/bottles`. With shared racks closed nothing of this is
  rendered, downloaded or asked (browser test on both closed servers, including a placement).

  | Where (files of other workstreams; delimited insertions marked "Shared racks (ADR-010)") | What was inserted                                                                                                                                                                   |
  | ---------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | `features/cellar/placement/placement-panel.tsx`                                          | one optional prop `unplacedExtras { note, ask }`: the note under a candidate without a place, and the question before any such bottle is written                                    |
  | `features/cellar/quick-add/quick-add-ui.tsx`                                             | one optional prop `unplacedNote`, shown under "Choose a bottle without a spot" and its count ("1 of them stands in a shared rack …")                                                |
  | `features/cellar/smart-cellar-3d.tsx`                                                    | builds both and passes them to the two placement panels and the Quick Add sheet (the legacy place's Quick Add uses the same ones); the badge in the list of bottles without a place |
  | `features/cellar/racks-view.tsx`, `rack-sheets.tsx`                                      | the question in the one function that gives a bottle a spot; the badge in the sheet of a tapped spot; the note (§9.2) also in the empty state                                       |

  **The rest of the cellar** (a bottle's own page, its Move, moving several at once, the old 3D view, the wine
  card, the edit and "where is it" sheets) followed in the third run: §9.6. S2 is complete on the screens. The
  unplaced chips of the racks view still carry no badge of their own (the note right above them names those
  bottles).

- **Not built for these parts**: a component test (the repository has no rendering test setup for client
  components; what they hold is a map lookup and the pass-through, both exercised in the browser test).
- **After the stack was merged in**: the shared rack's chips are 44 px high like the place strip's, and the shared
  rack's stage shows the 3D view's aim hint ("Zoomed in. Tap the spot again to choose it.") while a spot is chosen.

### 9.5 Tests of the screens

Run on this branch on 2026-11-25, after the whole stack was merged in (the foundation with the review fixes, the
3D polish, Sprint 7.2's completion, the layout compare-and-swap), against throwaway databases and the local stack
only. Browser runs: one production build, CI's headless shell, the projects `desktop` and `phone`, three servers
(not switched on; switched on but an unmarked production build; a Vercel preview).

| What                                                                         | Result                                                                                                                                                                                                                                                                                                                            |
| ---------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm format:check`, `pnpm lint`, `pnpm typecheck`                           | clean (lint: 0 errors, the 1 warning that is on the base)                                                                                                                                                                                                                                                                         |
| `pnpm test`                                                                  | domain 78 files, 1631 tests; web 121 files passed and 2 skipped, 1766 tests passed and 13 skipped; scripts pass. See the note on a timing test below                                                                                                                                                                              |
| `pnpm db:types:check`, `bash scripts/db-test.sh`                             | up to date; 1962 passed, 0 failed, 0 errors                                                                                                                                                                                                                                                                                       |
| `pnpm architecture:inventory`, `vitest run src/server/system`                | no change to commit; 27 passed                                                                                                                                                                                                                                                                                                    |
| `node apps/web/scripts/e2e-suites-check.mjs`                                 | 1478 tests = 396 (3d) + 1082 (core), none in both, none left out                                                                                                                                                                                                                                                                  |
| `e2e/shared-racks.spec.ts`, both projects                                    | 14 passed (7 on each): the three-household story, the layout conflict, 375 × 667, gate closed on both closed servers, the bottle in a shared rack offered for a place at home, the gate-open check                                                                                                                                |
| `e2e/shared-racks-3d.spec.ts` (3D suite), both projects                      | 2 passed                                                                                                                                                                                                                                                                                                                          |
| `e2e/shared-racks-api.spec.ts` (desktop only by design)                      | 12 passed                                                                                                                                                                                                                                                                                                                         |
| `e2e/quick-add.spec.ts`, both projects (the cellar's own flow, gate open)    | 61 passed, 5 skipped by the spec itself                                                                                                                                                                                                                                                                                           |
| `e2e/smart-cellar-3d.spec.ts`, both projects (the closed-gate download test) | 41 passed, 2 skipped by the spec itself, 1 failed on `phone` (`:466`, changing place while a bottle is out: the stage was not back within 5 s during the 19-minute run); run alone three times afterwards it passed 3 of 3. It is a known load-sensitive test of the 3D view, being fixed in its own workstream; not touched here |

`pnpm test` as one command failed once on this machine while other browser runs were going on (load average about
12): `sommelier-check.review.test.ts`, a test that measures time, not a test of this work. The domain suite and the
web suite each pass when run on their own (the numbers above).

What the browser runs found, and what was done about each:

- **"History of this bottle" inherited a person filter** from an earlier look at the whole history: fixed (§9.4).
- **A person without a place of their own saw no note** about their bottle in a shared rack in the racks view (that
  view has a separate empty state): the note is shown there too.
- **In 3D, "Move" clicked with a mouse right after the keyboard list had the focus could miss**: the list is shown
  only while it has the focus and folds away when the focus leaves it, which moves the page under a pressed mouse
  button. The spec now does what such a person does (Enter on the button). The fold itself is unchanged and is the
  same pattern the private 3D view uses; a physical-device check should include it.
- **Two sheets in quick succession**: a sheet says it is closed a moment after Escape (its way out is animated),
  and the rack's screen then closed whichever sheet was open by then, so a sheet opened right after another one
  closed again. Fixed: each sheet closes only itself (`rack-stage.tsx`).
- **The spec assumed which of two identical bottles a person picks first**; it now reads that back.

Not run: the whole browser suite (only the specs above), the WebKit project, the restore rehearsal (needs Docker),
anything on a real device, and anything against a hosted project.

### 9.6 Third run: the rest of S2, focus, and forgetting a rack

Three review items, closed on this branch on 2026-11-25.

**S2 everywhere a bottle of mine is offered or moved without a place.** The screens that say "Not placed yet" for
one bottle now say what is true ("In shared rack Club rack · shelf 2, spot 3"; for several, "2 in a shared rack",
or the screen's own words plus " · 1 in a shared rack"), and every flow that gives such a bottle a place at home
asks first, with the question of §9.4 (for several bottles at once: "2 of these bottles stand in a shared rack …").
Yes does exactly what the screen did before; No changes nothing (and gives the focus back to the spot that was
chosen); a bottle in no shared rack goes through with no question. After any change to a bottle my shared bottles
are read again (`useRefreshCellar`), so a bottle that went home is not asked about from an old answer.

- **How a screen deep inside a page knows the gate**: `features/shared-racks/gate.tsx`, a context set by the page
  from `getSharedRacksAccess().open` (the cellar page and the wine's page). Left out, it is closed. Every part below
  reads it and, closed, renders exactly what the screen rendered before; nothing is fetched, asked or downloaded
  (browser test on both closed servers, now including a wine's page and its Move).
- **The parts** (all in `features/shared-racks/`, reached through `lazy.tsx`): `SharedPlaceOr` (the words; the
  screen's own words stay until the answer is in, so nothing blinks), `SharedPlaceTexts` (the same as plain text,
  for a `<select>`), `SharedPlaceCount` (now also for given bottles), `SharedPlaceAskSheet` (now also for several
  bottles). Three new keys, in both languages: `inRack.several`, `inRack.confirmWhatSeveral`,
  `inRack.confirmSeveral`.

| File (delimited insertions marked "Shared racks (ADR-010)")          | What was inserted                                                                                                                |
| -------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `app/(app)/cellar/page.tsx`, `app/(app)/cellar/[vintageId]/page.tsx` | `SharedRacksGate` around the screen, from `getSharedRacksAccess().open`                                                          |
| `features/cellar/bottle-bits.tsx`                                    | `BottleSpot` (the wine's page, the Move and Open sheets): "Not placed yet" through `SharedPlaceOr` when the bottle's id is known |
| `features/cellar/vintage-screen.tsx`                                 | the "Where" tile (every bottle without a place) and the heading of the group without a place, through `SharedPlaceOr`            |
| `features/cellar/move-bottle-sheet.tsx`                              | the question before a bottle without a place gets a spot (covers the wine's page and the old 3D view's Move)                     |
| `features/cellar/bulk-bottles.tsx`                                   | the question before several bottles, some without a place, are moved                                                             |
| `features/cellar/bottle-showcase-panel.tsx`                          | the old 3D view's panel: "this bottle" and the places line, through `SharedPlaceOr`                                              |
| `features/cellar/edit-sheet.tsx`                                     | the names in "which bottle" (`SharedPlaceTexts`)                                                                                 |
| `features/cellar/where-sheet.tsx`                                    | under "n bottles have no place yet": how many of them stand in a shared rack                                                     |
| `features/cellar/wine-card.tsx`                                      | "No place yet" through `SharedPlaceOr` by the wine (it reads my racks for that wine's bottles without a place)                   |
| `features/cellar/hooks.ts`                                           | `useRefreshCellar` also reads my shared bottles again (the key named literally; a unit test pins it)                             |

Not changed, on purpose: `bottle-details.tsx` (it places only NEW bottles, which stand in no shared rack) and
`cellar-3d-view.tsx` / `three/**` (the old 3D view moves through `move-bottle-sheet.tsx`; its scene confirms
nothing itself).

**Focus (S-B2).** The specs now check it: opening each sheet (shared racks, people, invitations, add, the rack's
and one bottle's history, take out, settings, the question before a bottle goes home) puts the focus in it;
closing it with Escape puts it back on the control that opened it; where that control went away with what it did,
the focus is still on the screen; on the no-access path the focus is on the alert. What the checks found, fixed in
`rack-stage.tsx`: after a new rack or an accepted invitation the sheet's button was gone and the focus fell to the
page (now: the rack's name); a free spot that became a bottle took the focus with it (now: that bottle's button);
a taken-out bottle took the panel's button with it (now: the rack's name); the no-access alert takes the focus when
it was lost. The question sheet gives the focus back itself (it is taken away rather than closed).

**Forgetting a rack (review nit).** When the server says a rack is gone for me, or I leave it,
`forgetSharedRack()` removes every query under that rack's key from the cache at once and reads my list again; the
screen stops asking for the rack first. Unit test in `hooks.test.ts`.

Tests of the third run (2026-11-25, this branch at `cb0746c`; local stack and throwaway databases only; one
production build; CI's headless shell; `--trace off`; projects `phone` and `desktop`):

| What                                                                                                                                         | Result                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| -------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm format:check`, `pnpm lint`, `pnpm typecheck`                                                                                           | clean (lint: 0 errors, the 1 warning that is on the base)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `pnpm test`                                                                                                                                  | domain 86 files, 2007 tests; web 123 files passed and 2 skipped, 1828 tests passed and 13 skipped; scripts 10 + 2 + 4 + 5 files (146 + 83 + 44 + 75 tests); all passed in one run                                                                                                                                                                                                                                                                                                                                                                              |
| `pnpm architecture:inventory`, `vitest run src/server/system`                                                                                | one new import edge (`app/(app)/ → features/shared-racks/`, inside `app-pwa`); the `app-pwa → svc-shared-racks` edge says where my bottles are said and asked about, with code evidence; version 1.13.2; 27 passed                                                                                                                                                                                                                                                                                                                                             |
| `node apps/web/scripts/e2e-suites-check.mjs`                                                                                                 | 1496 tests = 398 (3d) + 1098 (core), none in both, none left out                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `playwright test shared-racks shared-racks-3d shared-racks-api smart-cellar-3d racks detail cellar3d three-view`, both projects, one command | 170 tests: 153 passed, 17 skipped by the specs themselves (12 of `shared-racks-api` on `phone`, by design; 2 `smart-cellar-3d-old-db`; 2 `smart-cellar-3d`; 1 `cellar3d-precision`), 0 failed. `shared-racks.spec.ts` 8 per project (with the new wine's page test and the focus checks), `shared-racks-3d` 1, `shared-racks-api` 12 (desktop), `smart-cellar-3d` 22, `racks` 6, `detail` 9, `glance-details` 3, `cellar3d` 8, `cellar3d-precision` 6, `cellar3d-premium` 4, `three-view` 5, `smart-cellar-3d-old-db` 1 (counts per project, skipped included) |

What the browser runs found on the way: the focus fell to the page after a new rack was created (fixed above);
the wine's page test first counted a fourth, hidden copy of the line and found the question's sheet inside the
Move sheet as a second dialog (both were the test's locators, made exact). Not run in this run: the database
suite (no migration and no database function changed), the WebKit project, the rest of the browser suite, a real
device, anything hosted.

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

## 11. Owner decisions of 2026-12-06 in the screens

The foundation's changes (§10) are merged into this branch; on top of them the screens:

- **Take out** is offered on a bottle only where the server would allow it (`offersTakeOut` in `logic.ts`, from the
  domain's `canTakeOutSharedRackBottle`): one's own bottle to every member, anyone's to an owner of the rack; never
  where the server does not write. It still opens the confirming sheet first; for a bottle whose owner's account was
  deleted the sheet says so ("It was a former member's bottle … It stays their household's"). A refused request is
  shown in the server's own words (403, translated). Moving is unchanged.
- **A person without an account** is "a former member" / "een oud-lid" (`personName`): in every line of history, on
  the bottle (its owner fact, its accessible name, the list), in the take-out toast. A sentence that starts with it
  starts with a capital (`sentenceCase`). The line about a deleted account names nobody ("A member is gone: their
  account was deleted." / "Een lid is weg: het account is verwijderd.").
- **History** says at the top that it shows what happened since one joined. A bottle that stood there before one
  joined says "Before you joined" for who placed it and when (review S-1); lines are keyed and paged by their ids
  (review N-1).
- **The role texts** in People say who may take out what.
- **The gate** is asked for the signed-in person on both pages (`getSharedRacksAccess(ctx.userId).open`), as the
  API asks it, so a pilot list opens the screens and the API for exactly the same people.

Files outside `features/shared-racks` touched in this run: `app/(app)/cellar/page.tsx` and
`app/(app)/cellar/[vintageId]/page.tsx` (the user id passed to the gate; the wine's page now also reads the
request's cached page context), `messages/{en,nl}.json` (keys in `sharedRacks` only: `formerMember`,
`stage.ownerGone`, `takeOut.theirsGone`, `activity.sinceJoined`; changed wording of `people.roleOwner`,
`people.roleMember`, `events.member_removed_account`), `e2e/shared-racks.spec.ts`, the register (1.23.2) and its
inventory, ADR-010 §13.

**Tests of this run on this branch** (2026-12-06, after merging the foundation; local stack and throwaway databases):

| What                                                                                                                                                        | Result                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `pnpm format:check`, `pnpm lint`, `pnpm typecheck`                                                                                                          | clean (lint: the two existing warnings in `playwright.webkit*.config.ts`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `pnpm test`                                                                                                                                                 | all passed: domain 2510; web 2767 (13 skipped, as before; `features/shared-racks` 23, with `offersTakeOut`, `personName`, `sentenceCase`); the scripts' packages 75 + 316 + 91 + 134                                                                                                                                                                                                                                                                                                                                                             |
| `bash scripts/db-test.sh`, `pnpm db:types:check`                                                                                                            | 2421 passed, 0 failed; up to date                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `pnpm architecture:inventory -- --check`, `vitest run src/server/system`                                                                                    | up to date; 27 passed                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `pnpm build`, then `e2e shared-racks shared-racks-3d shared-racks-api smart-cellar-3d quick-add --trace off`, both projects (one build, under the e2e lock) | 136 passed, 26 skipped (by the specs' own conditions: the API spec is desktop-only, the perf spec needs its own switch, and a few 3D cases are per device), 2 failed: the new "former member" test, on both projects, both times from the test's own setup (a household's last owner cannot delete their account; then a cellar with no bottle shows no row of places). Fixed in the spec; that test then passed on both projects on the same build (2 passed). The filter also ran `smart-cellar-3d-old-db` and `perf-quick-add` (names match). |

Not run here: the rest of the browser suite, the WebKit project, a real device, the restore rehearsal, anything
hosted. No environment variable was set anywhere.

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

## 13. Final hardening in the screens, and the last runs (UI branch)

The foundation's §12 is merged in. In the screens: a bottle that stood there before one joined says "Before you
joined" for who placed it and when; the history is keyed and paged by line ids; the household path of scope B is
proved in a browser (a rack archived because its last manager's account went; someone of the bottle's household who
was never in the rack takes it home from the Racks view of their own cellar). The database, the server and the
domain on this branch are byte for byte the foundation's.

**Results on this branch** (2026-12-06; local stack and throwaway databases only):

| What                                                                                                                                            | Result                                                                                                                                                                                |
| ----------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test`                                                                                 | clean (the two known lint warnings); domain 2510, web 2770 (13 skipped), scripts 75 + 316 + 91 + 134 passed                                                                           |
| `bash scripts/db-test.sh`, `pnpm db:types:check`                                                                                                | 2461 passed, 0 failed; up to date                                                                                                                                                     |
| `pnpm architecture:inventory -- --check`, `vitest run src/server/system`                                                                        | up to date; 27 passed (register 1.23.4)                                                                                                                                               |
| one `pnpm build`, then `e2e shared-racks shared-racks-3d shared-racks-api smart-cellar-3d quick-add account.spec.ts --trace off`, both projects | 166 passed, 28 skipped (the specs' own conditions: the API spec is desktop only, the perf spec needs its switch, a few 3D cases per device), 0 failed (13.1 min, CI's headless shell) |

The concurrency, roundtrip and upgrade scripts were run on the foundation (§12); the SQL and scripts here are the same
files.

## 14. Privacy, retention and anonymisation (owner GO and amendment, 2026-12-06)

> **Superseded wording** (review run 13, minor 6): this section records the round of 2026-12-06 in the words of
> that day. Where it says "anonymisation" or "anonymised" of a departure or of lines past 36 months, read
> **"no longer named; pseudonymous"**: only a rack purged whole is anonymous (review run 12, M-1, §17 below; ADR-010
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
- **Retention** `private.shared_rack_retention()`, pg_cron job `shared-racks-retention` (daily at first, hourly since review run 11, §16; skipped with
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

### 14.1 In the screens (UI branch)

- **Before taking part**: the short layer of the notice (`SharedRackPrivacyBrief`: who sees what, what stays private,
  forgetting on departure, 36 months, the rights; "information, not consent"; nothing to tick) in the new-rack form and
  above the invitations, before Accept, with the way to the full text.
- **The full text** (NL/EN, `sharedRacks.privacy.page`) on `/shared-racks/privacy`. The page checks the gate itself
  (`notFound()`), and the proxy answers a signed-in person the gate is closed to with a real 404 before anything
  streams (`refuseSharedRacksPage`, as for the admin pages). Its sections are listed once
  (`privacy-notice.ts`); a test holds both languages to exactly those keys.
- **The rack's name**: the create and rename fields say "no personal details: other members see it".
- **Leaving** says the rack forgets who you were, that coming back restores nothing, and to export first.
- **History**: an operator's removal (`reason: request`) and the archiving it causes (`last_owner_removed`) have their
  own sentences; a later line about a former member's bottle reads "someone of a former member's household".
- **Reminder** (A4): my bottles in a rack archived for over 12 months, in my own cellar's note (per rack I can see,
  and one line for racks I am not in) and on the archived rack itself; computed when read, nothing is sent.

**Results on this branch** (2026-12-06; local stack and throwaway databases only):

| What                                                                                                               | Result                                                                                                               |
| ------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------- |
| `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test`                                                    | clean (the two known lint warnings); domain 2515, web 2775 (13 skipped), scripts 75 + 316 + 91 + 134 passed          |
| `bash scripts/db-test.sh`, `pnpm db:types:check`                                                                   | 2646 passed, 0 failed, 0 errors; up to date                                                                          |
| `pnpm architecture:inventory`, `vitest run src/server/system`                                                      | no structural change; 27 passed (register 1.23.6)                                                                    |
| one `pnpm build`, then `e2e shared-racks shared-racks-3d shared-racks-api account.spec --trace off`, both projects | 62 passed, 16 skipped (the specs' own conditions: the API spec is desktop only, a few 3D cases per device), 0 failed |

## 15. Review run 10: legal hold, departure clearing and System › Privacy (2026-12-07)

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

### 15.1 In the screens (UI branch)

- **Leaving** says first, in bold, that it cannot be undone, and offers "Download my export first" (version 2, the
  export that still holds the rack's lines; `useExportData(2)`), in English and Dutch.
- **The notice** (both layers, NL/EN) follows `SHARED-RACKS-PRIVACY.md`: "currently", the controller by reference to
  the general privacy statement, pseudonymised while a bottle stands and no longer named once it left (corrected in
  review run 13: "anonymised" there was wrong, it stays pseudonymous; §17), the legal hold, what
  a removed person can still get, account deletion as one's own erasure, a month extendable by two, the counts against
  abuse, the backups, the export's invitations and the lifted limit, the restriction to the minute.
- **History**: an operator's removal is now an ordinary departure (`member_left`) and reads as "left"; the sentences
  for `reason: request` and `last_owner_removed` (§14.1) are gone.

**Results on this branch** (2026-12-07; local stack and throwaway databases only):

| What                                                                                                                             | Result                                                                                               |
| -------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test`                                                                  | clean (the two known lint warnings); domain 2518, web 2785 (13 skipped), scripts 75 + 316 + 91 + 134 |
| `bash scripts/db-test.sh`, `pnpm db:types:check`                                                                                 | 2702 passed, 0 failed, 0 errors; up to date                                                          |
| concurrency, roundtrip (with the rollback), upgrade                                                                              | passed                                                                                               |
| `pnpm architecture:inventory`, `vitest run src/server/system`                                                                    | regenerated; 27 passed (register 1.23.7)                                                             |
| one `pnpm build`, then `e2e shared-racks shared-racks-3d shared-racks-api account.spec admin-privacy --trace off`, both projects | 64 passed, 18 skipped (the specs' own conditions), 0 failed                                          |

## 16. Review run 11: the hold's bound, hourly retention and the masked person's moments (2026-12-07)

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

### 16.1 In the screens (UI branch)

- **The notice** (`/shared-racks/privacy`, NL/EN) states the hold's bound (a new paragraph under "How long", and the
  leaving paragraph: at most a week past the answer date, 30 days after a grant, masked meanwhile, cleared within the
  hour), the export's 8000 lines for 30 days after a grant, a restricted person's moments, and that a standing
  bottle's lines stay tied to its stay (m-H).
- **The pilot plan** (`SHARED-RACKS-PILOT.md`, kept as the lead wrote it) checks the hourly schedule, watches the holds
  and the granted requests not closed, and stops on a retention that is late on two days running.

**Results on this branch** (2026-12-07; local stack and throwaway databases only):

| What                                                                                                                             | Result                                                                                               |
| -------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test`                                                                  | clean (the two known lint warnings); domain 2518, web 2787 (13 skipped), scripts 75 + 316 + 91 + 134 |
| `bash scripts/db-test.sh`, `pnpm db:types:check`                                                                                 | 2737 passed, 0 failed, 0 errors; up to date                                                          |
| concurrency, roundtrip (with the rollback), upgrade                                                                              | passed                                                                                               |
| `pnpm architecture:inventory`, `architecture:impact`, `vitest run src/server/system`                                             | regenerated; passed (register 1.23.8)                                                                |
| E's `attacks-r11.sql` + `attacks-r11b.sql`                                                                                       | 22 passed, 4 failed: the four "HOLD bound" checks, by design (§16)                                   |
| one `pnpm build`, then `e2e shared-racks shared-racks-3d shared-racks-api account.spec admin-privacy --trace off`, both projects | 64 passed, 18 skipped (the specs' own conditions), 0 failed                                          |

## 17. Round 3 and review run 12: the export without a limit, the hold's scope, disaster recovery (2026-12-07)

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
`attacks-r11.sql`: three "HOLD bound" checks fail by design, as in §16 (the fourth, the old counts, now passes: no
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

### 17.1 In the screens (UI branch)

- **The notice** (`/shared-racks/privacy`, NL/EN, both layers) follows M-1 and the hold's scope: leaving means the rack
  no longer names you (not "forgets"), the members may remember, and what remains is pseudonymous to CELLR while your
  own cellar record of that bottle exists; only a rack that goes entirely is anonymous. Only an access or portability
  request keeps anything, and only your own data; a rectification, erasure, objection or restriction keeps nothing.
  The export holds every line, one export at a time and a few an hour; who cannot sign in asks us. The leave dialog's
  warning (`people.leaveForget`) says the same.
- **The pilot plan** (`SHARED-RACKS-PILOT.md` step 11): the full export within the 30 days, one at a time, the
  continuous-hold count and the refused late extension.

**Results on this branch** (2026-12-07; local stack and throwaway databases only):

| What                                                                                                                                | Result                                                                                                                                                                                                                                                                                                                                                             |
| ----------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test`                                                                     | clean (the two known lint warnings); domain 2518, web 2796 (13 skipped), scripts 75 + 316 + 91 + 134                                                                                                                                                                                                                                                               |
| `bash scripts/db-test.sh`, `pnpm db:types:check`                                                                                    | 2769 passed, 0 failed, 0 errors; up to date                                                                                                                                                                                                                                                                                                                        |
| concurrency, privacy replay after a restore                                                                                         | passed (step 7b untied 58 lines whole and caught the partial untie; 7c 15 lines)                                                                                                                                                                                                                                                                                   |
| `pnpm architecture:inventory`, `vitest run src/server/system`                                                                       | regenerated; passed (register 1.23.9)                                                                                                                                                                                                                                                                                                                              |
| one `pnpm build`, then `e2e shared-racks shared-racks-3d shared-racks-api account admin-privacy smart-cellar-api --trace off`       | 89 passed, 43 skipped (the specs' own conditions), 0 failed (with the two exports at once: one 200, one 429)                                                                                                                                                                                                                                                       |
| `e2e admin-mobile`                                                                                                                  | NOT green: "the phone pages pass the accessibility checks" fails on the colour contrast of the phone menu's group headings, also on the round-2 base (`4b5e77b4`, 3 of 3) where nothing of this round is; "Architecture" timed out now and then in the full spec (an Escape that did not close the sheet), and passed 4 of 4 alone on both the base and this round |
| on the foundation branch: one `pnpm build`, then `e2e shared-racks-api account admin-privacy smart-cellar-api` (and `admin-mobile`) | 76 passed, 1 failed (`admin-mobile` "Architecture", as above), 55 skipped: no failure in the four                                                                                                                                                                                                                                                                  |

## 18. The hang on the real Supabase stack, and review run 13 (2026-12-07)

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
- **Minor 6:** the round of 2026-12-06 (§14) is marked as superseded wording; its line about a standing bottle is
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

### 18.1 In the screens (UI branch)

- **The notice** (`/shared-racks/privacy`, both layers, NL/EN), **the leave dialog** (`people.leaveForget`), the
  hold's paragraph and **the restriction** (`rights.6`) say that in a rack of two or three members the others can
  often tell who it was anyway.
- **The export** still reads the history through `public.my_shared_rack_history` with the person's own session, as a
  POST (the data API's default for a call), which the now volatile, budgeted function needs.

**Results on this branch** (2026-12-07; local stack and throwaway databases only):

| What                                                                                                                      | Result                                                                                               |
| ------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test`                                                           | clean (the two known lint warnings); domain 2518, web 2796 (13 skipped), scripts 76 + 316 + 91 + 134 |
| `bash scripts/db-test.sh`, `pnpm db:types:check`                                                                          | 2775 passed, 0 failed, 0 errors; up to date                                                          |
| the CI job _Database · real Supabase stack_, locally: `supabase start`, `db-test` (supabase), smoke, replay as `postgres` | 2776 passed in 35 s; smoke all passed; the replay passed                                             |
| concurrency, privacy replay after a restore (throwaway cluster)                                                           | passed; passed                                                                                       |
| `pnpm architecture:inventory`, `vitest run src/server/system`                                                             | regenerated; passed (register 1.23.11)                                                               |
| one `pnpm build`, then `e2e admin-mobile -g accessibility --project=phone --repeat-each=5`                                | 5 passed                                                                                             |
| `e2e shared-racks-api smart-cellar-api account admin-privacy shared-racks`                                                | 87 passed, 43 skipped (the skips are the specs' own conditions, as before)                           |

## 19. Hosted validation (2026-12-15)

The validation the owner required before any pilot ran on a throwaway hosted Supabase project and a real Vercel
preview, with 80,002 history lines, and passed: migrations and the permission suite (2,776 passed), roles and grants,
the paged and the streamed export (integrity equal to the database's), the export budgets, the restore, the privacy
replay and the Storage restore. The owner accepted the results on 2026-12-15. Record, run ids, cost and deviations:
`HOSTED-VALIDATION-RESULTS.md`; the deviations are §7 items 12 to 14.
