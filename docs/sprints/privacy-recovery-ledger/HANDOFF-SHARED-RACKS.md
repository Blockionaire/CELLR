# Handoff: the Privacy Recovery Ledger for Shared Racks

For the Shared Racks stack (#131, migration `20261216000066_shared_racks.sql`), as a **separate follow-up pull
request after #131**. Nothing here was changed in the Shared Racks worktrees or branches. ADR:
[`ADR-001-privacy-recovery-ledger.md`](ADR-001-privacy-recovery-ledger.md).

## What main already has (migration 0067)

- The kinds `rack_stay` (fields `rack_id, user_id, joined_at`) and `request` (field `id`) exist in
  `packages/domain/src/privacy-ledger.ts` (`PRL_KINDS`, `PRL_FIELDS`). Nothing on main writes them.
- 0067 creates the capture triggers **only when the tables exist** (`to_regclass`), so with 0066 applied first:
  - `private.shared_rack_members`: after delete, or an update of `status` from `active` to anything else, an outbox
    row `rack_stay` with `[rack_id, user_id, joined_at]` (the old row's `joined_at`, canonical UTC microseconds).
    Checked read-only against 0066 on the foundation branch (`fa2e92ed`): those columns and `status in ('active',
'left', 'removed')` exist.
  - `private.shared_rack_privacy_requests`: after an update of `status` into `granted` or `closed`, an outbox row
    `request` with `[id]`. **Decide:** `closed` also covers `closed_reason = 'expired'`, which is not an executed
    decision. Narrow the trigger to executed decisions in a new migration if that is wrong.
- The relay turns such rows into **backstop** actions (origin `backstop`, counted as unledgered) until the server code
  writes their intent first.
- The restore tool refuses any applicable action of these kinds (`unsupported_kind`, `scripts/privacy-ledger/src/
assess.ts`, `REPLAYABLE_KINDS`). **Consequence:** with 0066 applied and the ledger switched on, the first rack leave
  makes every restore fail closed until this follow-up lands. Either land it before switching the ledger on, or accept
  that a restore in between needs the old database's Shared Racks replay plus an operator decision.

## Triggers: a hard rule on order

**0067 is never applied before 0066** (docs/MIGRATIONS.md). Should it happen anyway, 0066 creates both capture
triggers itself, idempotently, whenever the ledger is installed: since review run 15 this block ends
`20261216000066_shared_racks.sql` on the foundation branch, with `supabase/tests/99_shared_racks_ledger_trigger.test.sql`
(asserts only where the ledger is installed). Checked in both orders: one trigger per table, `srUncaptured` false. A
later migration that recreates these tables repeats the block verbatim (the trigger name `a_privacy_ledger_capture`
makes it fire before every other AFTER trigger of the table):

```sql
do $$
begin
  if to_regprocedure('private.privacy_ledger_capture()') is not null then
    if not exists (select 1 from pg_trigger where tgrelid = 'private.shared_rack_members'::regclass
                    and tgname = 'a_privacy_ledger_capture') then
      create trigger a_privacy_ledger_capture after delete or update of status on private.shared_rack_members
        for each row execute function private.privacy_ledger_capture('rack_stay');
    end if;
    if not exists (select 1 from pg_trigger where tgrelid = 'private.shared_rack_privacy_requests'::regclass
                    and tgname = 'a_privacy_ledger_capture') then
      create trigger a_privacy_ledger_capture after update of status on private.shared_rack_privacy_requests
        for each row execute function private.privacy_ledger_capture('request');
    end if;
  end if;
end $$;
```

Until then `privacy_ledger_status()` reports `srUncaptured = true` and Health fails (`sr_uncaptured`), so a missing
trigger is never silent. Test it in `supabase/tests/99_privacy_ledger.test.sql` (the B-3 case there already checks
the status both ways).

## What the follow-up must do

1. **Server hooks** (same pattern as `server/households/service.ts` `removeMember`): pass `guard` into the Shared Racks
   services from `server/services.ts` and wrap:
   - leave and removal: `{ kind: "rack_stay", fields: [rackId, userId, joinedAt], auth: "user" | "admin" }`,
     `joinedAt` as read from the member row (`canonicalTimestamp` normalises it);
   - a leave followed by a rejoin: the rejoin is not a privacy action; the old stay's `joined_at` is what is hashed,
     so the replay never touches the new stay;
   - executed privacy decisions (`app/admin/system/privacy/actions.ts` and the request service):
     `{ kind: "request", fields: [requestId], auth: "admin", outcome: … }` before the decision is carried out. An
     unconfirmed admin decision is held at restore until an operator resolves it (`privacy-ledger resolve`).
2. **Replay** in `scripts/privacy-ledger/src/replay.ts`:
   - `findTargets`: read `private.shared_rack_members` (`rack_id, user_id, joined_at`) and
     `private.shared_rack_privacy_requests` (`id`) and match them like the other kinds;
   - `applySql`: carry out what Shared Racks' own leave / removal / decision functions do (do not re-implement their
     history rules: call the same SQL functions where they are pure, with `cellr.privacy_replay = 'on'` set);
   - `happenedInOld` and `unexplainedInOld` for both kinds, so `--old` compares them too;
   - add both kinds to `REPLAYABLE_KINDS`.
3. **Shared Racks' own script** `scripts/restore-privacy-replay.sh` (only on `claude/sc3d-shared-racks-foundation-
bqvck4`): keep it as the old-database diff for its own tables, or call `privacy-ledger plan --old` from it. Run the
   ledger tool's `apply` and `certify` as the last steps either way: the release gate opens only on `certify`.
4. **Storage:** racks have no files of their own today; if they get any, add the bucket to `PRL_PERSONAL_BUCKETS`.
5. **Tests:** extend `scripts/privacy-ledger/test/replay.it.test.ts` with a leave, a removal, a leave-and-rejoin
   (kept), a granted request and an expired one (not applied); `supabase/tests/99_privacy_ledger.test.sql` with the
   trigger cases; then `bash scripts/db-privacy-ledger-replay.sh`.
6. **Register:** edges from the Shared Racks service to `svc-privacy-ledger` (the guard import), the trigger evidence.

## Order

#131 (0066) → this follow-up → only then `CELLR_PRIVACY_LEDGER=on` in Production with Shared Racks live. Depth (#132)
is 0068 and independent of this.
