# Handoff: the Privacy Recovery Ledger for Shared Racks

For the Shared Racks stack (#131, migration `20261216000066_shared_racks.sql`), as a **separate follow-up pull
request after #131**. This branch changes no Shared Racks file; the one change on the Shared Racks side, the trigger
block below, was made there (`608e481f`). ADR:
[`ADR-001-privacy-recovery-ledger.md`](ADR-001-privacy-recovery-ledger.md).

## What the ledger brings (migration 0067, once merged)

- The kinds `rack_stay` (fields `rack_id, user_id, joined_at`) and `request` (field `id`) exist in
  `packages/domain/src/privacy-ledger.ts` (`PRL_KINDS`, `PRL_FIELDS`). No server code writes them yet.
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
3. **Shared Racks' own script** `scripts/restore-privacy-replay.sh` (on both Shared Racks branches, not on this one):
   keep it as the old-database diff for its own tables, or call `privacy-ledger plan --old` from it. Either way the
   ledger tool's `certify` is the last step: the release gate opens only on `certify` (the combined order is below).
4. **Storage:** racks have no files of their own today; if they get any, add the bucket to `PRL_PERSONAL_BUCKETS`.
5. **Tests:** extend `scripts/privacy-ledger/test/replay.it.test.ts` with a leave, a removal, a leave-and-rejoin
   (kept), a granted request and an expired one (not applied); `supabase/tests/99_privacy_ledger.test.sql` with the
   trigger cases; then `bash scripts/db-privacy-ledger-replay.sh`.
6. **Register:** edges from the Shared Racks service to `svc-privacy-ledger` (the guard import), the trigger evidence.

## Order

#131 (0066) → this follow-up → only then `CELLR_PRIVACY_LEDGER=on` in Production with Shared Racks live. Depth (#132)
is 0068 and independent of this.

## Merge reconciliation with the Shared Racks branches

Checked on 2026-12-10 against `origin/claude/sc3d-shared-racks-ui-bqvck4` (`517e89af`, which contains the foundation's
`608e481f`) with a trial merge (`git merge-tree`); nothing was merged. Whichever lands second resolves these by hand.

**`docs/BACKUP-RECOVERY.md` collides in three places** (both sides are based on the same `main`):

| Where                               | This branch                                                          | Shared Racks                                                                                                            | Resolve as                                                                                                                                                                                              |
| ----------------------------------- | -------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| End of §6.4, and the §6.5 table     | §6.4.1 (35 days for every copy, go-live inventory); a ledger row     | "Maximum age" (35 days for a dump, `[CONFIRM: owner]`); a Shared racks row; `shared-racks-retention` in the pg_cron row | §6.4.1 covers the 35 days (keep Shared Racks' reason: its notice promises it); the table takes both rows, and the pg_cron row names the jobs of both (`shared-racks-retention`, `privacy-ledger-purge`) |
| §7 steps 4–5                        | 4a ledger replay, 4b Storage with `--exclude-list`, 4c `certify`     | Storage only after the replay, with `--only-rows-at-target`                                                             | The combined order below                                                                                                                                                                                |
| §7.6 (whole) and the §8 tests table | "Privacy Recovery Ledger: replay after a restore"; the ledger's rows | "Privacy after a restore" (`scripts/restore-privacy-replay.sh`); its replay row; its Storage test count (76; here 77)   | Both procedures, as steps of the order below. Drop Shared Racks' paragraphs that call the ledger "in design" and say there is no ledger table in the database. Recount the Storage tests                |

The top-of-file updates and Shared Racks' other edits (§5, §6.1–§6.4) merge without a conflict. The same trial merge
also conflicts in `apps/web/src/proxy.ts` and the register (`registry.ts`, `inventory.generated.json`: regenerate, do
not hand-merge). `scripts/storage-backup/cli.ts` and `src/restore.ts` merge cleanly and then accept both
`--only-rows-at-target` (Shared Racks only) and `--exclude-list` (this branch only); no test runs them together yet.

**The one combined restore order** (ledger on; database already restored into a new project by §7 step 3; the same
`REPLAY_RESTORED_DB_URL` and `REPLAY_OLD_DB_URL` for both tools):

1. **Hold:** `pnpm privacy-ledger hold`. The app answers 503 for that database until step 5.
2. **Ledger replay:** `pnpm privacy-ledger verify` (`RESULT: VERIFIED`, no missing keys), then
   `plan --restore-point <ISO> [--old]`; on `held_actions`, `held` and
   `resolve --action <id> --decision apply|skip --operator <label>`; then `apply --restore-point <ISO> [--old]`
   (`RESULT: APPLIED`, still held).
3. **Shared Racks replay** (only while the old project can be read): `bash scripts/restore-privacy-replay.sh` (dry run,
   counts), then `--apply` (`--allow-large-plan` only after checking a large plan); a second dry run shows zeros. It
   does not set `cellr.privacy_replay`, so its deletions land in the restored database's outbox; step 5 closes them.
4. **Storage**, never before steps 2 and 3: the exclusion list, then the restore with both options (a dry run; then
   the same with `--execute --fill-missing`, until VERIFIED):

   ```bash
   pnpm privacy-ledger exclusions --manifest <backup>/manifest.json --out <private folder>/exclude.jsonl
   pnpm storage-backup restore <backup> --url https://<new-ref>.supabase.co --project-ref <new-ref> --only-rows-at-target --exclude-list <private folder>/exclude.jsonl
   ```

5. **Certify:** `pnpm privacy-ledger certify --restore-point <ISO> [--old]`, `RESULT: CERTIFIED`. Only then switch the
   app (§7 step 5).

Before the Shared Racks follow-up exists, step 2 refuses as soon as the ledger holds a `rack_stay` or `request` action
(`unsupported_kind`), which is why the ledger stays off until then. With the ledger off (the Shared Racks pilot), the
order is Shared Racks' own: its replay, then Storage with `--only-rows-at-target`.
