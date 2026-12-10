#!/usr/bin/env bash
# PRIVACY REPLAY AFTER A RESTORE (docs/BACKUP-RECOVERY.md §7.6). A restore goes into a NEW project (§7 step 3); the
# OLD project still exists until the app is switched (§7 step 5). Everything people did after the restore point is in
# the old project and not in the restored one, including what removed their data: an account deleted, a shared rack
# left, a person removed from a rack, a privacy request decided or closed. This compares the two and plans, for the
# RESTORED project only:
#   1. accounts that the old project no longer has      → deleted again, as the app deletes an account: the household
#      they were alone in, then the sign-in (whose foreign keys and triggers take the rest, as in the app's path:
#      server/account/service.ts; their stored files are step 4);
#   2. privacy requests decided or closed in the old project, or registered there after the restore point → taken
#      through the same steps again (register, verify, extend, decide, close: the register's own functions, never by
#      hand), in the order they were received;
#   3. (rack, person) active in the restored project and not in the old one → the person is removed from that rack
#      again (private.shared_rack_remove_person: the rack forgets them, as a departure does); and a person who left
#      and joined again after the restore point (active in both, joined later in the old one) is removed and made a
#      member again as the old project has them, so the lines of the stay they left forget them there too;
#   4. stored files and photos the old project no longer has (deleted with an account, or by the person: a photo, a
#      label picture, an avatar) → their rows deleted in the restored project too, BEFORE the Storage restore of
#      §7 step 4, which then brings back the files of the rows that are left only (`--only-rows-at-target`), so a
#      deleted file does not come back: (a) every stored file's row (storage.objects) that the old project no longer
#      has, by bucket and name; (b) every bottle photo row (public.bottle_images) it no longer has, a bottle that
#      still shows one in the restored project showing none (front_image_id / back_image_id cleared, nothing else of
#      the bottle); (c) a picture of a photo or an avatar that names a file the old project no longer has: cleared, as
#      the app clears it (bottle_images.web_path / texture_path, profiles.avatar_path); (d) a photo contribution to the
#      bottle library (public.bottle_photo_submissions) of a person who stays that the old project no longer has: the
#      person withdrew it (public.withdraw_bottle_photos, the only way such a row goes while its account stays) →
#      deleted again as the withdrawal deletes it (the points it earned, then the row; its photo rows go with it);
#   0./5. a run of the shared-rack retention before (what is past its age goes first, as the old project's hourly runs
#      took it, before a replayed request could hold it) and one after, which sweeps what the steps left due.
# What it does not replay is everything else after the restore point (a bottle moved, a name changed, a photo
# uploaded): that is what the restore is for, and it is back as it was at the restore point.
#
#   REPLAY_OLD_DB_URL=… REPLAY_RESTORED_DB_URL=… bash scripts/restore-privacy-replay.sh             (dry run: counts)
#   REPLAY_OLD_DB_URL=… REPLAY_RESTORED_DB_URL=… bash scripts/restore-privacy-replay.sh --apply     (one transaction)
#
# - The connection strings come from those two environment variables only, never from the repository; take them from
#   the two projects' settings (the database owner's connection), and unset them afterwards.
# - The OLD project is only read: in ONE session, inside `begin transaction ... read only` (repeatable read, so every
#   table is read at the same moment), which the server enforces whatever the connection's settings; it does not rely
#   on connection options, which a pooler may drop. The DRY RUN writes nothing anywhere: it plans in a
#   transaction on the restored project that is rolled back. --apply plans and applies in ONE transaction there, then
#   plans again and must find nothing left to do; anything that fails undoes all of it.
# - It prints COUNTS ONLY: never an id, a name or an address. Everything psql says passes through mask(): ids,
#   e-mail addresses, connection strings, host names and IP addresses, quoted identifiers and values, and the DETAIL
#   of an error (`Key (…)=(…)`, `Failing row contains …`) are masked. The ids it needs from the old project are kept in
#   a private temporary folder for the run and deleted when it ends.
# - It needs no superuser: it runs as the database owner of a hosted project (`postgres`, not a superuser there). The
#   stored files' rows are deleted with `storage.allow_delete_query`, the setting Storage's own guard reads
#   (storage.protect_delete), for that statement's transaction only; nothing is switched off.
# - A plan larger than a privacy replay should be (more accounts or departures than people would delete or leave in
#   the days between a backup and an incident; for files and photos: more than 2,500 files or 1,000 photo rows)
#   usually means the incident itself removed them: then look first.
#   --apply refuses such a plan unless --allow-large-plan is given.
set -euo pipefail

# No id, name, address or host leaves this script: everything psql says is masked. (Sourced, it defines mask() only:
# scripts/db-restore-privacy-replay.sh tests it.)
mask() {
  sed -E \
    -e 's#(postgres(ql)?|https?)://[^[:space:]"]*#<connection>#g' \
    -e 's/(host|hostaddr|user|dbname|password)=[^[:space:]]*/\1=<masked>/g' \
    -e 's/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/<id>/g' \
    -e 's/[^[:space:]@"()]+@[^[:space:]@"()]+/<address>/g' \
    -e 's/"[^"]*"/"<masked>"/g' \
    -e 's/Key \(.*/Key (<masked>)/' \
    -e 's/(DETAIL|HINT):.*/\1:  <masked>/' \
    -e 's/Failing row contains.*/Failing row contains (<masked>)/' \
    -e 's/[0-9]{1,3}(\.[0-9]{1,3}){3}/<ip>/g' \
    -e 's/([0-9a-fA-F]{1,4}:){2,7}[0-9a-fA-F]{1,4}|([0-9a-fA-F]{1,4}:)*[0-9a-fA-F]{0,4}::[0-9a-fA-F:]*/<ip>/g' \
    -e 's/[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+\.[A-Za-z]{2,}/<host>/g' \
    -e 's/postgres\.[A-Za-z0-9]+/postgres.<masked>/g'
}
(return 0 2>/dev/null) && return 0

APPLY=0
LARGE=0
for arg in "$@"; do
  case "$arg" in
    --apply) APPLY=1 ;;
    --allow-large-plan) LARGE=1 ;;
    *) echo "usage: bash scripts/restore-privacy-replay.sh [--apply] [--allow-large-plan]" >&2; exit 2 ;;
  esac
done

: "${REPLAY_OLD_DB_URL:?set REPLAY_OLD_DB_URL to the database connection string of the OLD project}"
: "${REPLAY_RESTORED_DB_URL:?set REPLAY_RESTORED_DB_URL to the database connection string of the RESTORED project}"
[ "$REPLAY_OLD_DB_URL" != "$REPLAY_RESTORED_DB_URL" ] || { echo "the old and the restored project are the same: refused" >&2; exit 2; }

WORK="$(umask 077 && mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

# ---- THE SOURCE: what happened after the restore point --------------------------------------------------------------
# The plan reads ONLY these seven files of the run, never the source itself: users.csv, households.csv (ids),
# objects.csv (bucket, name), images.csv (ids), submissions.csv (ids), members.csv and requests.csv (the columns
# below). The one source is
# the old project (read_old_project). When it is gone, the Privacy Recovery Ledger's replay (scripts/privacy-ledger,
# run before this one) carries out the same departures and grants on its own (BACKUP-RECOVERY §7.6.1).
#
# The old project: one session, one read-only transaction, one moment. (`read only` is the transaction's own mode,
# enforced by the server: any write in it fails; the check below makes the session prove it before anything is read.)
read_old_project() {
cat >"$WORK/old.sql" <<SQL
\\set ON_ERROR_STOP 1
begin transaction isolation level repeatable read read only;
do \$ro\$ begin
  if current_setting('transaction_read_only') <> 'on' then raise exception 'the old project is not read read-only'; end if;
end \$ro\$;
\\copy (select id from auth.users) to '$WORK/users.csv' csv
\\copy (select id from public.households) to '$WORK/households.csv' csv
\\copy (select bucket_id, name from storage.objects) to '$WORK/objects.csv' csv
\\copy (select id from public.bottle_images) to '$WORK/images.csv' csv
\\copy (select id from public.bottle_photo_submissions) to '$WORK/submissions.csv' csv
\\copy (select rack_id, user_id, status, role, joined_at from private.shared_rack_members) to '$WORK/members.csv' csv
\\copy (select id, user_id, rack_id, kind, status, received_at, opened_by, identity_verified_at, verified_by, extended_to, extension_reason, due_at, decided_at, decided_by, closed_at, closed_by from private.shared_rack_privacy_requests) to '$WORK/requests.csv' csv
rollback;
SQL
out="$(psql "$REPLAY_OLD_DB_URL" -X -q -At -v ON_ERROR_STOP=1 -f "$WORK/old.sql" 2>&1 | mask)" \
  || { echo "the old project could not be read:"; echo "$out"; exit 1; }
}
read_old_project

# ---- The plan, and with --apply its application, on the restored project ---------------------------------------------
cat >"$WORK/replay.sql" <<SQL
\\set ON_ERROR_STOP 1
\\pset footer off
begin;
set local client_min_messages = warning;
-- a recovery never writes new privacy records (owner condition): the Privacy Recovery Ledger's capture triggers
-- (migration 0067) ignore this transaction, as they ignore the ledger's own replay
set local cellr.privacy_replay = 'on';
create temp table old_users (id uuid primary key);
create temp table old_households (id uuid primary key);
create temp table old_objects (bucket_id text, name text, primary key (bucket_id, name));
create temp table old_images (id uuid primary key);
create temp table old_submissions (id uuid primary key);
create temp table old_members (rack_id uuid, user_id uuid, status text, role text, joined_at timestamptz);
create temp table old_requests (id uuid primary key, user_id uuid, rack_id uuid, kind text, status text,
  received_at timestamptz, opened_by uuid, identity_verified_at timestamptz, verified_by uuid, extended_to timestamptz,
  extension_reason text, due_at timestamptz, decided_at timestamptz, decided_by uuid, closed_at timestamptz,
  closed_by uuid);
\\copy old_users from '$WORK/users.csv' csv
\\copy old_households from '$WORK/households.csv' csv
\\copy old_objects from '$WORK/objects.csv' csv
\\copy old_images from '$WORK/images.csv' csv
\\copy old_submissions from '$WORK/submissions.csv' csv
\\copy old_members from '$WORK/members.csv' csv
\\copy old_requests from '$WORK/requests.csv' csv

create temp table plan (step text primary key, n bigint not null);
create function pg_temp.plan() returns void language plpgsql as \$f\$
begin
  drop table if exists plan_accounts, plan_households, plan_objects, plan_images, plan_pictures, plan_submissions,
    plan_requests, plan_departures, plan_rejoins;
  create temp table plan_accounts as
    select u.id from auth.users u where not exists (select 1 from old_users o where o.id = u.id);
  -- a household goes with the account when everyone in it is an account that goes, and the old project no longer has it
  create temp table plan_households as
    select h.id from public.households h
     where not exists (select 1 from old_households o where o.id = h.id)
       and exists (select 1 from public.household_members m join plan_accounts a on a.id = m.user_id where m.household_id = h.id)
       and not exists (select 1 from public.household_members m where m.household_id = h.id
                        and m.user_id not in (select id from plan_accounts));
  -- a stored file's row goes when the old project no longer has that file (by bucket and name): deleted with an
  -- account or by the person. The Storage restore (§7 step 4, --only-rows-at-target) then does not bring it back.
  create temp table plan_objects as
    select o.id from storage.objects o
     where not exists (select 1 from old_objects x where x.bucket_id = o.bucket_id and x.name = o.name);
  -- a bottle photo's row goes when the old project no longer has it (one of a household that goes is counted here too)
  create temp table plan_images as
    select i.id from public.bottle_images i where not exists (select 1 from old_images x where x.id = i.id);
  -- a photo that stays, or a profile, whose picture names a file the old project no longer has: cleared, as the app
  -- clears it (a label picture taken off, an avatar removed)
  create temp table plan_pictures as
    select 'image' as kind, i.id from public.bottle_images i
     where i.id not in (select id from plan_images)
       and ((i.web_path is not null
             and not exists (select 1 from old_objects x where x.bucket_id = 'bottle-images' and x.name = i.web_path))
            or (i.texture_path is not null
                and not exists (select 1 from old_objects x where x.bucket_id = 'bottle-images' and x.name = i.texture_path)))
    union all
    select 'profile', p.id from public.profiles p
     where p.avatar_path is not null and p.id not in (select id from plan_accounts)
       and not exists (select 1 from old_objects x where x.bucket_id = 'user-avatars' and x.name = p.avatar_path);
  -- a photo contribution the old project no longer has, of a person who stays: withdrawn (the account deletion of 1a
  -- takes a deleted person's own with it)
  create temp table plan_submissions as
    select s.id from public.bottle_photo_submissions s
     where not exists (select 1 from old_submissions x where x.id = s.id)
       and s.user_id not in (select id from plan_accounts);
  -- a request the old project took further than the restored one has it (or registered after the restore point), of
  -- a person who is in the restored project and stays
  -- (one registered after the restore point is here under a new id: it is found by person, right, rack and receipt)
  create temp table plan_requests as
    select o.*, r.id as now_id
      from old_requests o
      left join lateral (
        select x.* from private.shared_rack_privacy_requests x
         where x.id = o.id
            or (x.user_id = o.user_id and x.kind = o.kind and x.received_at = o.received_at
                and x.rack_id is not distinct from o.rack_id)
         order by (x.id = o.id) desc limit 1) r on true
     where o.user_id in (select u.id from auth.users u) and o.user_id not in (select id from plan_accounts)
       and (r.id is null or r.status is distinct from o.status
            or (o.identity_verified_at is not null and r.identity_verified_at is null)
            or (o.extended_to is not null and r.extended_to is null and o.status = 'open'));
  create temp table plan_departures as
    select m.rack_id, m.user_id from private.shared_rack_members m
     where m.status = 'active' and m.user_id not in (select id from plan_accounts)
       and not exists (select 1 from old_members o where o.rack_id = m.rack_id and o.user_id = m.user_id and o.status = 'active');
  create temp table plan_rejoins as
    select m.rack_id, m.user_id, o.role, o.joined_at from private.shared_rack_members m
      join old_members o on o.rack_id = m.rack_id and o.user_id = m.user_id and o.status = 'active'
     where m.status = 'active' and o.joined_at > m.joined_at;
  delete from plan;
  insert into plan values
    ('1a accounts to delete again', (select count(*) from plan_accounts)),
    ('1b households that go with them', (select count(*) from plan_households)),
    ('2 privacy requests to take further', (select count(*) from plan_requests)),
    ('3a rack departures to replay', (select count(*) from plan_departures)),
    ('3b left and joined again after the restore point', (select count(*) from plan_rejoins)),
    ('4a stored files (rows) the old project no longer has', (select count(*) from plan_objects)),
    ('4b bottle photos (rows) the old project no longer has', (select count(*) from plan_images)),
    ('4c pictures that name a file the old project no longer has', (select count(*) from plan_pictures)),
    ('4d photo contributions (rows) the old project no longer has', (select count(*) from plan_submissions));
end \$f\$;

do \$plan\$ begin perform pg_temp.plan(); end \$plan\$;
\\echo '-- the plan (counts only)'
select step || ': ' || n from plan order by step;
select (select n from plan where step = '1a accounts to delete again') > 25
    or (select n from plan where step = '3a rack departures to replay') > 250
    or (select n from plan where step = '4a stored files (rows) the old project no longer has') > 2500
    or (select n from plan where step = '4b bottle photos (rows) the old project no longer has') > 1000 as large \\gset
SQL

if [ "$APPLY" = 0 ]; then
  cat >>"$WORK/replay.sql" <<'SQL'
\if :large
\echo '-- LARGER THAN A PRIVACY REPLAY SHOULD BE: check that the incident itself did not remove these (--allow-large-plan)'
\endif
\echo '-- dry run: nothing was changed'
rollback;
SQL
else
  [ "$LARGE" = 1 ] && echo "\\set large false" >>"$WORK/replay.sql"
  cat >>"$WORK/replay.sql" <<'SQL'
\if :large
\echo '-- REFUSED: larger than a privacy replay should be; check that the incident itself did not remove these, then run again with --allow-large-plan'
rollback;
\quit
\endif
-- what is applied, as counts (the ledger's restore step below records them)
create temp table replay_counts as select split_part(step, ' ', 1) as k, n from plan;
-- 0. one run of the retention first: what is past its age goes as the hourly runs of the old project took it,
--    before a request replayed below could hold it again
select private.shared_rack_retention() is not null as retention_ran \gset
-- 4a. the stored files' rows first (the old project has no such file; the account deletion below would otherwise meet
--     them). Storage refuses deleting its rows by SQL unless storage.allow_delete_query is on (storage.protect_delete:
--     outside a restore that would leave the bytes behind). Here no byte is there yet: the Storage restore of §7 step 4
--     comes after this, and brings back the files of the rows that are left only (--only-rows-at-target). On for this
--     one statement, in this transaction only; no superuser, nothing switched off.
set local storage.allow_delete_query = 'true';
delete from storage.objects where id in (select id from plan_objects);
set local storage.allow_delete_query = 'false';
-- 1. accounts, as the app deletes one: the household they were alone in (its bottles and photos with it), then the
--    sign-in
delete from public.households where id in (select id from plan_households);
delete from auth.users where id in (select id from plan_accounts);
-- 4b. the bottle photos the old project no longer has: a bottle that still shows one shows none (only that pointer of
--     the bottle is cleared: never its household, its wine, its place or anything else), then the photo's row
update public.bottles set front_image_id = null where front_image_id in (select id from plan_images);
update public.bottles set back_image_id = null where back_image_id in (select id from plan_images);
delete from public.bottle_images where id in (select id from plan_images);
-- 4c. a picture that names a file the old project no longer has: cleared, as the app clears it
update public.bottle_images i
   set web_path = case when exists (select 1 from old_objects x where x.bucket_id = 'bottle-images' and x.name = i.web_path)
                       then i.web_path end,
       texture_path = case when exists (select 1 from old_objects x where x.bucket_id = 'bottle-images' and x.name = i.texture_path)
                           then i.texture_path end
 where i.id in (select id from plan_pictures where kind = 'image');
update public.profiles p set avatar_path = null where p.id in (select id from plan_pictures where kind = 'profile');
-- 4d. a withdrawn photo contribution, as public.withdraw_bottle_photos deletes it: the points it earned, then the row
--     (its photo rows go with it; its files' rows are 4a)
delete from public.account_points a
 where a.submission_id in (select id from plan_submissions) and a.reason = 'bottle_photo';
delete from public.bottle_photo_submissions where id in (select id from plan_submissions);
-- 2. the requests, through the register's own functions, in the order they were received
create temp table replay_manual (id uuid);
do $f$
declare o record; v uuid; q private.shared_rack_privacy_requests;
begin
  for o in select * from plan_requests order by received_at, id loop
    begin
      v := o.now_id;
      if v is null then
        v := private.shared_rack_request_open(o.user_id, o.kind, o.rack_id, o.received_at, o.opened_by);
      end if;
      select * into q from private.shared_rack_privacy_requests where id = v;
      if o.status = 'open' and o.extended_to is not null and q.extended_to is null then
        perform private.shared_rack_request_extend(v, o.extension_reason,
          case when o.extended_to > o.due_at + interval '1 month' then 2 else 1 end);
      end if;
      if o.identity_verified_at is not null and q.identity_verified_at is null then
        perform private.shared_rack_request_verify(v, o.verified_by);
      end if;
      if o.status in ('granted', 'refused', 'closed') and q.status = 'open' then
        perform private.shared_rack_request_decide(v, o.status <> 'refused', o.decided_by);
      end if;
      -- (a request the system closed when its hold expired has no closer: the replay closes it in the name of the
      -- admin who decided it, as answered)
      if o.status = 'closed' then
        perform private.shared_rack_request_close(v, coalesce(o.closed_by, o.decided_by));
      end if;
      -- (what the register would not take again is left for the operator: a decision it refuses, or an extension
      -- that is past the request's date by now, which the register answers 'too_late': the deadline then stays the
      -- one of the receipt, and the hold with it)
      select * into q from private.shared_rack_privacy_requests where id = v;
      if q.status is distinct from o.status
         or (o.status = 'open' and o.extended_to is not null and q.extended_to is null)
         or (o.identity_verified_at is not null and q.identity_verified_at is null) then
        insert into replay_manual values (o.id);
      end if;
    exception when others then
      insert into replay_manual values (o.id);   -- undone for this request alone; counted below
    end;
  end loop;
end $f$;
-- 3. the departures; and who left and joined again: removed (the rack forgets the stay they left), then a member
--    again as the old project has them (the lines of their new stay are after the restore point: lost with the rest)
select count(*) as removed from (
  select private.shared_rack_remove_person(d.user_id, d.rack_id) from plan_departures d order by d.rack_id, d.user_id) s \gset
-- (the membership ends as a leave ends it, behind the rack's lock and without archiving anything, and the rack
-- forgets them; then it is theirs again from the day they came back)
do $f$
declare d record;
begin
  for d in select * from plan_rejoins order by rack_id, user_id loop
    perform 1 from private.shared_racks r where r.id = d.rack_id for no key update;
    perform private.shared_rack_end_membership(d.rack_id, d.user_id, 'left', null);
    update private.shared_rack_members m
       set status = 'active', role = d.role, joined_at = d.joined_at, ended_at = null, ended_by = null, invited_by = null
     where m.rack_id = d.rack_id and m.user_id = d.user_id;
  end loop;
end $f$;
-- 5. one run of the retention
select private.shared_rack_retention() is not null as retention_ran \gset
\echo '-- applied:'
select 'requests the register refused to take further (do them by hand from the correspondence): ' || count(*) from replay_manual;
-- and planned again: nothing may be left (the requests left by hand aside)
do $plan$ begin perform pg_temp.plan(); end $plan$;
\echo '-- left after the replay (must all be 0, but for the requests done by hand):'
select step || ': ' || n from plan order by step;
select (select count(*) from plan where n > 0 and step not like '2 %') > 0
    or exists (select 1 from plan_requests p where p.id not in (select id from replay_manual)) as leftover \gset
\if :leftover
\echo '-- REFUSED: the replay did not leave the restored project as planned; nothing was changed'
rollback;
\quit
\endif
-- THE LEDGER'S RESTORE STEP (docs/BACKUP-RECOVERY.md §7.6): where the restored project is held for a ledger restore,
-- this replay is recorded as the step sr_replay, with its counts, in this same transaction; its certify refuses
-- without it. Only when it changed something, or when none is recorded since the ledger's apply: a second run that
-- finds nothing to do does not make the Storage step after it stale.
create temp table replay_step (note text);
do $f$
declare st record; v_start bigint; v_total bigint;
begin
  if to_regclass('private.privacy_ledger_state') is null then
    insert into replay_step values ('not recorded: no Privacy Recovery Ledger in this project'); return;
  end if;
  select held, restore_point into st from private.privacy_ledger_state;
  if not coalesce(st.held, false) or st.restore_point is null then
    insert into replay_step values ('not recorded: the restored project is not held for a ledger restore (privacy-ledger hold --restore-point --project-ref)');
    return;
  end if;
  select coalesce(max(id), 0) into v_start from private.privacy_ledger_audit
   where event = 'held' and restore_point = st.restore_point;
  select coalesce(sum(n), 0) into v_total from replay_counts;
  -- (after the newest ledger_apply of this restore: a replay recorded before it no longer counts)
  select greatest(v_start, coalesce(max(id), 0)) into v_start from private.privacy_ledger_audit
   where id > v_start and step = 'ledger_apply' and restore_point = st.restore_point;
  if v_total = 0 and exists (select 1 from private.privacy_ledger_audit
                              where id > v_start and step = 'sr_replay' and restore_point = st.restore_point) then
    insert into replay_step values ('already recorded for this restore (nothing changed)'); return;
  end if;
  insert into private.privacy_ledger_audit (event, reason, step, restore_point, counts, objects_digest)
  select 'step_done', 'restore', 'sr_replay', st.restore_point,
         jsonb_object_agg(k, n) || jsonb_build_object('total', v_total), private.privacy_ledger_objects_digest()
    from replay_counts;
  insert into replay_step values ('recorded: sr_replay');
end $f$;
select 'ledger restore step: ' || note from replay_step;
commit;
\echo '-- committed'
SQL
fi

[ "$APPLY" = 1 ] && echo "applying to the restored project (one transaction)" || echo "dry run (nothing is changed)"
out="$(psql "$REPLAY_RESTORED_DB_URL" -X -q -At -v ON_ERROR_STOP=1 -f "$WORK/replay.sql" 2>&1 | mask)" || { echo "$out"; exit 1; }
echo "$out"
! grep -q -- '-- REFUSED' <<<"$out" || exit 1
