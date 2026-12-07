#!/usr/bin/env bash
# PRIVACY REPLAY AFTER A RESTORE (docs/BACKUP-RECOVERY.md §7.6). A restore goes into a NEW project (§7 step 3); the
# OLD project still exists until the app is switched (§7 step 5). Everything people did after the restore point is in
# the old project and not in the restored one, including what removed their data: an account deleted, a shared rack
# left, a person removed from a rack, a privacy request decided or closed. This compares the two and plans, for the
# RESTORED project only:
#   1. accounts that the old project no longer has      → deleted again, as the app deletes an account: the household
#      they were alone in, its stored files' rows (only those the old project no longer has either), then the sign-in
#      (whose foreign keys and triggers take the rest, as in the app's path: server/account/service.ts);
#   2. privacy requests decided or closed in the old project, or registered there after the restore point → taken
#      through the same steps again (register, verify, extend, decide, close: the register's own functions, never by
#      hand), in the order they were received;
#   3. (rack, person) active in the restored project and not in the old one → the person is removed from that rack
#      again (private.shared_rack_remove_person: the rack forgets them, as a departure does); and a person who left
#      and joined again after the restore point (active in both, joined later in the old one) is removed and made a
#      member again as the old project has them, so the lines of the stay they left forget them there too;
#   0./4. a run of the shared-rack retention before (what is past its age goes first, as the old project's hourly runs
#      took it, before a replayed request could hold it) and one after, which sweeps what the steps left due.
# What it does not replay is everything else after the restore point: that is what the restore is for.
#
#   REPLAY_OLD_DB_URL=… REPLAY_RESTORED_DB_URL=… bash scripts/restore-privacy-replay.sh             (dry run: counts)
#   REPLAY_OLD_DB_URL=… REPLAY_RESTORED_DB_URL=… bash scripts/restore-privacy-replay.sh --apply     (one transaction)
#
# - The connection strings come from those two environment variables only, never from the repository; take them from
#   the two projects' settings (the database owner's connection), and unset them afterwards.
# - The OLD project is only read, in read-only transactions. The DRY RUN writes nothing anywhere: it plans in a
#   transaction on the restored project that is rolled back. --apply plans and applies in ONE transaction there, then
#   plans again and must find nothing left to do; anything that fails undoes all of it.
# - It prints COUNTS ONLY: never an id, a name or an address (its error messages are masked too). The ids it needs
#   from the old project are kept in a private temporary folder for the run and deleted when it ends.
# - A plan larger than a privacy replay should be (more accounts or departures than people would delete or leave in
#   the days between a backup and an incident) usually means the incident itself removed them: then look first.
#   --apply refuses such a plan unless --allow-large-plan is given.
set -euo pipefail

APPLY=0
LARGE=0
for arg in "$@"; do
  case "$arg" in
    --apply) APPLY=1 ;;
    --allow-large-plan) LARGE=1 ;;
    *) echo "usage: bash scripts/restore-privacy-replay.sh [--apply] [--allow-large-plan]" >&2; exit 2 ;;
  esac
done
: "${REPLAY_OLD_DB_URL:?set REPLAY_OLD_DB_URL to the OLD project's database connection string}"
: "${REPLAY_RESTORED_DB_URL:?set REPLAY_RESTORED_DB_URL to the RESTORED project's database connection string}"
[ "$REPLAY_OLD_DB_URL" != "$REPLAY_RESTORED_DB_URL" ] || { echo "the old and the restored project are the same: refused" >&2; exit 2; }

WORK="$(umask 077 && mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
# no id, name or address leaves this script: every uuid and e-mail address in what psql says is masked
mask() { sed -E 's/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/<id>/g; s/[^[:space:]@]+@[^[:space:]@]+/<address>/g'; }
old() { PGOPTIONS="-c default_transaction_read_only=on" psql "$REPLAY_OLD_DB_URL" -X -q -At -v ON_ERROR_STOP=1 "$@" 2>&1 | mask; }

# ---- What the old project knows now (read only) ----------------------------------------------------------------------
old -c "\\copy (select id from auth.users) to '$WORK/users.csv' csv"
old -c "\\copy (select id from public.households) to '$WORK/households.csv' csv"
old -c "\\copy (select id from storage.objects) to '$WORK/objects.csv' csv"
old -c "\\copy (select rack_id, user_id, status, role, joined_at from private.shared_rack_members) to '$WORK/members.csv' csv"
old -c "\\copy (select id, user_id, rack_id, kind, status, received_at, opened_by, identity_verified_at, verified_by, extended_to, extension_reason, due_at, decided_at, decided_by, closed_at, closed_by from private.shared_rack_privacy_requests) to '$WORK/requests.csv' csv"

# ---- The plan, and with --apply its application, on the restored project ---------------------------------------------
cat >"$WORK/replay.sql" <<SQL
\\set ON_ERROR_STOP 1
\\pset footer off
begin;
create temp table old_users (id uuid primary key);
create temp table old_households (id uuid primary key);
create temp table old_objects (id uuid primary key);
create temp table old_members (rack_id uuid, user_id uuid, status text, role text, joined_at timestamptz);
create temp table old_requests (id uuid primary key, user_id uuid, rack_id uuid, kind text, status text,
  received_at timestamptz, opened_by uuid, identity_verified_at timestamptz, verified_by uuid, extended_to timestamptz,
  extension_reason text, due_at timestamptz, decided_at timestamptz, decided_by uuid, closed_at timestamptz,
  closed_by uuid);
\\copy old_users from '$WORK/users.csv' csv
\\copy old_households from '$WORK/households.csv' csv
\\copy old_objects from '$WORK/objects.csv' csv
\\copy old_members from '$WORK/members.csv' csv
\\copy old_requests from '$WORK/requests.csv' csv

create temp table plan (step text primary key, n bigint not null);
create function pg_temp.plan() returns void language plpgsql as \$f\$
begin
  drop table if exists plan_accounts, plan_households, plan_objects, plan_requests, plan_departures, plan_rejoins;
  create temp table plan_accounts as
    select u.id from auth.users u where not exists (select 1 from old_users o where o.id = u.id);
  -- a household goes with the account when everyone in it is an account that goes, and the old project no longer has it
  create temp table plan_households as
    select h.id from public.households h
     where not exists (select 1 from old_households o where o.id = h.id)
       and exists (select 1 from public.household_members m join plan_accounts a on a.id = m.user_id where m.household_id = h.id)
       and not exists (select 1 from public.household_members m where m.household_id = h.id
                        and m.user_id not in (select id from plan_accounts));
  -- a stored file's row goes when the old project no longer has it AND it is the account's or such a household's
  create temp table plan_objects as
    select o.id from storage.objects o
     where not exists (select 1 from old_objects x where x.id = o.id)
       and (o.owner in (select id from plan_accounts)
            or string_to_array(o.name, '/') && (select coalesce(array_agg(id::text), '{}')
                                                  from (select id from plan_accounts union select id from plan_households) g));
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
    ('1c stored files (rows) that go with them', (select count(*) from plan_objects)),
    ('2 privacy requests to take further', (select count(*) from plan_requests)),
    ('3a rack departures to replay', (select count(*) from plan_departures)),
    ('3b left and joined again after the restore point', (select count(*) from plan_rejoins));
end \$f\$;

do \$plan\$ begin perform pg_temp.plan(); end \$plan\$;
\\echo '-- the plan (counts only)'
select step || ': ' || n from plan order by step;
select (select n from plan where step = '1a accounts to delete again') > 25
    or (select n from plan where step = '3a rack departures to replay') > 250 as large \\gset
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
-- 0. one run of the retention first: what is past its age goes as the hourly runs of the old project took it,
--    before a request replayed below could hold it again
select private.shared_rack_retention() is not null as retention_ran \gset
-- 1. accounts, as the app deletes one: the household they were alone in, its files' rows, then the sign-in
delete from public.households where id in (select id from plan_households);
-- (the platform may refuse deleting a stored file's row directly; it is the restore's own way of loading data, §6.6,
-- for these rows only, before the Storage restore of §7 step 4 brings any file back for them)
set local session_replication_role = replica;
delete from storage.objects where id in (select id from plan_objects);
set local session_replication_role = origin;
delete from auth.users where id in (select id from plan_accounts);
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
-- 4. one run of the retention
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
commit;
\echo '-- committed'
SQL
fi

[ "$APPLY" = 1 ] && echo "applying to the restored project (one transaction)" || echo "dry run (nothing is changed)"
out="$(psql "$REPLAY_RESTORED_DB_URL" -X -q -At -v ON_ERROR_STOP=1 -f "$WORK/replay.sql" 2>&1 | mask)" || { echo "$out"; exit 1; }
echo "$out"
! grep -q -- '-- REFUSED' <<<"$out" || exit 1
