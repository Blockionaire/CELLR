#!/usr/bin/env bash
# The privacy replay after a restore (scripts/restore-privacy-replay.sh, docs/BACKUP-RECOVERY.md §7.6), on two
# throwaway databases of one throwaway cluster: synthetic people only, nothing outside this machine.
#   1. A database with people, a shared rack and its history, stored files' rows, and data PAST ITS AGE that the
#      retention has not cleared yet (lines past 36 months that still name someone, an ended membership past 12 months).
#   2. A dump of it: the RESTORE POINT.
#   3. In the same database (the OLD project), after the restore point: its retention runs; an account is deleted as
#      the app deletes one; one member leaves, one is removed, one leaves and joins again; an erasure is granted and
#      closed; an access request is registered; another is extended, and by the replay its date has passed (the
#      register refuses the extension then: left for the operator); an ordinary photo is deleted (not a privacy step:
#      it must NOT be replayed).
#   4. The dump is restored into a second database (the RESTORED project): everything of step 3 is undone there.
#   5. The dry run prints counts only (no id, no name), changes nothing; --apply replays, in one transaction.
#   6. NOTHING DELETED COMES BACK: every line, membership, invitation, account, household and file row the restored
#      database still has is in the old one, and says no more than it says there; nothing past its age is left; and a
#      second dry run finds nothing to do.
#   bash scripts/db-restore-privacy-replay.sh
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
# shellcheck source=lib/temp-cluster.sh
source "$ROOT/scripts/lib/temp-cluster.sh"
OUT="$(mktemp -d)"
[ "$(id -u)" = 0 ] && chown postgres "$OUT"
cleanup() { stop_temp_cluster; rm -rf "$OUT"; }
trap cleanup EXIT
fail() { echo "✗ $1"; exit 1; }
PORT=25494
start_temp_cluster $PORT
apply_schema "$ROOT" >/dev/null 2>&1 || fail "the schema did not apply"
"${PSQL[@]}" -X -q -v ON_ERROR_STOP=1 -f "$ROOT/supabase/tests/_framework.sql" >/dev/null
run() { ${AS:-} "$@"; }
OLD_URL="postgresql://postgres@127.0.0.1:$PORT/postgres?sslmode=disable"
NEW_URL="postgresql://postgres@127.0.0.1:$PORT/restored?sslmode=disable"
old() { psql "$OLD_URL" -X -qAt -v ON_ERROR_STOP=1 -c "$1"; }
new() { psql "$NEW_URL" -X -qAt -v ON_ERROR_STOP=1 -c "$1"; }

# ---- 1. Before the restore point -------------------------------------------------------------------------------------
psql "$OLD_URL" -X -q -v ON_ERROR_STOP=1 >/dev/null <<'SQL'
begin;
do $$
declare h uuid[] := '{}'; cp uuid; cw uuid; v uuid; r uuid; r2 uuid; inv uuid; b uuid; pl uuid;
begin
  perform test.mk_users(7);
  for i in 1..7 loop
    perform test.as_user(i);
    h := h || public.create_household('Home ' || i);
    update public.profiles set display_name = (array['Ann', 'Bob', 'Cy', 'Dee', 'Eve', 'Fay', 'Gus'])[i] where id = auth.uid();
  end loop;
  perform test.as_service();
  insert into public.producers (name, status, origin) values ('Replay Estate', 'canonical', 'verified') returning id into cp;
  insert into public.wines (producer_id, name, wine_type, status, origin)
    values (cp, 'Replay Red', 'red', 'canonical', 'verified') returning id into cw;
  insert into public.wine_vintages (wine_id, year) values (cw, 2018) returning id into v;
  perform test.su();
  perform test.as_user(1);
  r := (public.shared_rack_create('Replay rack', 'rack', 'rack_classic', 'depth', 5::smallint, 5::smallint, 1::smallint, null) ->> 'rack_id')::uuid;
  for i in 2..7 loop
    if i = 6 then continue; end if;
    perform test.as_user(1);
    inv := (public.shared_rack_invite(r, test.uid(i)) ->> 'invitation_id')::uuid;
    perform test.as_user(i);
    perform public.shared_rack_respond_invitation(inv, true);
  end loop;
  -- each of Bob, Cy, Dee, Eve and Gus puts a bottle in; Cy also moves hers and takes it out again
  for i in 2..7 loop
    if i = 6 then continue; end if;
    perform test.su();
    insert into public.bottles (household_id, vintage_id) values (h[i], v) returning id into b;
    perform test.as_user(i);
    pl := (public.shared_rack_place(r, b, i::smallint, 1::smallint, 1::smallint) ->> 'placement_id')::uuid;
    if i = 3 then
      perform public.shared_rack_move(r, pl, 3::smallint, 1::smallint, 1::smallint, 3::smallint, 2::smallint, 1::smallint);
      perform public.shared_rack_take_out(r, pl, 3::smallint, 2::smallint, 1::smallint);
    end if;
  end loop;
  -- stored files' rows: one of Eve's household, one of Ann's
  perform test.su();
  insert into storage.buckets (id, name) values ('replay-test', 'replay-test') on conflict do nothing;
  insert into storage.objects (bucket_id, name, owner) values
    ('replay-test', h[5] || '/eve.jpg', test.uid(5)), ('replay-test', h[1] || '/ann.jpg', test.uid(1));
  -- PAST ITS AGE and not yet cleared: a second rack whose history is 37 months old (Ann still named in it) and in
  -- which Fay's membership ended 13 months ago
  perform test.as_user(1);
  r2 := (public.shared_rack_create('Old rack', 'rack', 'rack_classic', 'depth', 3::smallint, 3::smallint, 1::smallint, null) ->> 'rack_id')::uuid;
  inv := (public.shared_rack_invite(r2, test.uid(6)) ->> 'invitation_id')::uuid;
  perform test.as_user(6);
  perform public.shared_rack_respond_invitation(inv, true);
  perform test.su();
  insert into public.bottles (household_id, vintage_id) values (h[1], v) returning id into b;
  perform test.as_user(1);
  pl := (public.shared_rack_place(r2, b, 1::smallint, 1::smallint, 1::smallint) ->> 'placement_id')::uuid;
  perform public.shared_rack_take_out(r2, pl, 1::smallint, 1::smallint, 1::smallint);
  perform test.as_user(6);
  perform public.shared_rack_leave(r2);
  perform test.su();
  set local session_replication_role = replica;
  update private.shared_rack_events set occurred_at = occurred_at - interval '37 months' where rack_id = r2;
  update private.shared_rack_members set ended_at = ended_at - interval '13 months' where rack_id = r2 and status <> 'active';
  update private.shared_rack_invitations set created_at = created_at - interval '13 months',
         responded_at = responded_at - interval '13 months', expires_at = expires_at - interval '13 months' where rack_id = r2;
  set local session_replication_role = origin;
end $$;
commit;
SQL
RACK=$(old "select id from private.shared_racks where name = 'Replay rack'")
[ "$(old "select count(*) from private.shared_rack_events where occurred_at < now() - interval '36 months' and actor_id is not null")" -ge 1 ] \
  || fail "setup: no line past its age names anyone"

# ---- 2. The restore point --------------------------------------------------------------------------------------------
run "$PGBIN/pg_dump" -h "$CLUSTER/sock" -p "$PORT" -U postgres -d postgres -Fc -f "$OUT/restore-point.dump"

# ---- 3. After it, in the old project ---------------------------------------------------------------------------------
psql "$OLD_URL" -X -q -v ON_ERROR_STOP=1 >/dev/null <<SQL
select private.shared_rack_retention();
begin;
do \$\$
declare r uuid := '$RACK'; q uuid; inv uuid; h5 uuid;
begin
  -- Eve deletes her account as the app does it: the household she is alone in (its files first), then the sign-in
  select household_id into h5 from public.household_members where user_id = test.uid(5);
  delete from storage.objects where name like h5 || '/%';
  delete from public.households where id = h5;
  delete from auth.users where id = test.uid(5);
  -- an ordinary photo deleted: not a privacy step
  delete from storage.objects where owner = test.uid(1);
  -- Bob leaves; Dee is removed by the operator; Gus leaves and is asked back
  perform test.as_user(2); perform public.shared_rack_leave(r);
  perform test.su(); perform private.shared_rack_remove_person(test.uid(4), r);
  perform test.as_user(7); perform public.shared_rack_leave(r);
  perform test.as_user(1); inv := (public.shared_rack_invite(r, test.uid(7)) ->> 'invitation_id')::uuid;
  perform test.as_user(7); perform public.shared_rack_respond_invitation(inv, true);
  -- Cy's erasure, granted and closed; Fay's access request, registered and open
  perform test.su();
  q := private.shared_rack_request_open(test.uid(3), 'erasure', null, now(), test.admin_id());
  perform test.decide(q, true);
  perform test.close(q);
  perform private.shared_rack_request_open(test.uid(6), 'access', null, now() - interval '2 days', test.admin_id());
  -- Ann's access request, received 20 days ago and extended in time; by the time of the replay its date has passed
  -- (moved back 15 days by hand), so the register no longer takes the extension: left for the operator, never forced
  q := private.shared_rack_request_open(test.uid(1), 'access', null, now() - interval '20 days', test.admin_id());
  perform private.shared_rack_request_extend(q, 'complexity', 2);
  set local session_replication_role = replica;
  update private.shared_rack_privacy_requests
     set received_at = received_at - interval '15 days', due_at = due_at - interval '15 days',
         extended_to = extended_to - interval '15 days'
   where id = q;
  set local session_replication_role = origin;
end \$\$;
commit;
SQL

# ---- 4. The restore --------------------------------------------------------------------------------------------------
run "$PGBIN/createdb" -h "$CLUSTER/sock" -p "$PORT" -U postgres restored
run "$PGBIN/pg_restore" -h "$CLUSTER/sock" -p "$PORT" -U postgres -d restored --exit-on-error "$OUT/restore-point.dump" \
  >"$OUT/restore.log" 2>&1 || fail "the dump did not restore: $(tail -3 "$OUT/restore.log")"
[ "$(new "select count(*) from auth.users where id = test.uid(5)")" = 1 ] \
  && [ "$(new "select count(*) from private.shared_rack_members where rack_id = '$RACK' and user_id in (test.uid(2), test.uid(4)) and status = 'active'")" = 2 ] \
  && [ "$(new "select count(*) from private.shared_rack_events where rack_id = '$RACK' and test.uid(3) in (actor_id, owner_id, subject_id)")" -ge 1 ] \
  || fail "the restore did not bring back what was deleted after the restore point (the test proves nothing)"
echo "• the restore point brings back a deleted account, two departures, a stay left and an erasure"

# ---- 5. The replay ---------------------------------------------------------------------------------------------------
export REPLAY_OLD_DB_URL="$OLD_URL" REPLAY_RESTORED_DB_URL="$NEW_URL"
dry=$(bash "$ROOT/scripts/restore-privacy-replay.sh") || fail "the dry run failed: $dry"
for want in "1a accounts to delete again: 1" "1b households that go with them: 1" "1c stored files (rows) that go with them: 1" \
            "2 privacy requests to take further: 3" "3a rack departures to replay: 2" "3b left and joined again after the restore point: 1"; do
  grep -qxF "$want" <<<"$dry" || fail "the dry run does not say \"$want\": $dry"
done
! grep -qE '[0-9a-f]{8}-[0-9a-f]{4}-|@|Ann|Bob|Cy|Dee|Eve|Fay|Gus|Replay' <<<"$dry" || fail "the dry run printed an id, an address or a name"
[ "$(new "select count(*) from auth.users where id = test.uid(5)")" = 1 ] || fail "the dry run changed something"
echo "• dry run: six counts, no id, no address, no name, nothing changed:"
sed 's/^/    /' <<<"$dry"
applied=$(bash "$ROOT/scripts/restore-privacy-replay.sh" --apply) || fail "the replay failed: $applied"
grep -qxF -- "-- committed" <<<"$applied" || fail "the replay did not commit: $applied"
! grep -qE '[0-9a-f]{8}-[0-9a-f]{4}-|@|Ann|Bob|Cy|Dee|Eve|Fay|Gus|Replay' <<<"$applied" || fail "the replay printed an id, an address or a name"
sed 's/^/    /' <<<"$applied"
grep -qxF "requests the register refused to take further (do them by hand from the correspondence): 1" <<<"$applied" \
  || fail "the extension past its date was not left for the operator: $applied"

# ---- 6. Nothing deleted comes back -----------------------------------------------------------------------------------
psql "$OLD_URL" -X -q -v ON_ERROR_STOP=1 \
  -c "\\copy (select id, actor_id, actor_name, owner_id, owner_name, subject_id, subject_name, bottle_id, placement_id, occurred_at from private.shared_rack_events) to '$OUT/events.csv' csv" \
  -c "\\copy (select rack_id, user_id, status, joined_at, ended_at, ended_by, invited_by from private.shared_rack_members) to '$OUT/members.csv' csv" \
  -c "\\copy (select id, invited_by from private.shared_rack_invitations) to '$OUT/invitations.csv' csv" \
  -c "\\copy (select id from auth.users) to '$OUT/users.csv' csv" \
  -c "\\copy (select id from public.households) to '$OUT/households.csv' csv" \
  -c "\\copy (select id from storage.objects) to '$OUT/objects.csv' csv" \
  -c "\\copy (select user_id, kind, status from private.shared_rack_privacy_requests) to '$OUT/requests.csv' csv"
v=$(psql "$NEW_URL" -X -qAt -v ON_ERROR_STOP=1 <<SQL
create temp table o_events (id uuid, actor_id uuid, actor_name text, owner_id uuid, owner_name text, subject_id uuid,
  subject_name text, bottle_id uuid, placement_id uuid, occurred_at timestamptz);
create temp table o_members (rack_id uuid, user_id uuid, status text, joined_at timestamptz, ended_at timestamptz, ended_by uuid, invited_by uuid);
create temp table o_invitations (id uuid, invited_by uuid);
create temp table o_users (id uuid); create temp table o_households (id uuid); create temp table o_objects (id uuid);
create temp table o_requests (user_id uuid, kind text, status text);
\\copy o_events from '$OUT/events.csv' csv
\\copy o_members from '$OUT/members.csv' csv
\\copy o_invitations from '$OUT/invitations.csv' csv
\\copy o_users from '$OUT/users.csv' csv
\\copy o_households from '$OUT/households.csv' csv
\\copy o_objects from '$OUT/objects.csv' csv
\\copy o_requests from '$OUT/requests.csv' csv
select concat_ws(' ',
  -- every line the restored database has is in the old one, and names, ties and dates no more than there; a line
  -- the replay itself wrote (that someone left, that an account was deleted) names and ties nobody
  (select count(*) from private.shared_rack_events e where not exists (select 1 from o_events o where o.id = e.id)
     and (e.actor_id is not null or e.owner_id is not null or e.subject_id is not null or e.actor_name is not null
          or e.owner_name is not null or e.subject_name is not null or e.bottle_id is not null)),
  (select count(*) from private.shared_rack_events e join o_events o on o.id = e.id
    where (o.actor_id is null and e.actor_id is not null) or (o.owner_id is null and e.owner_id is not null)
       or (o.subject_id is null and e.subject_id is not null) or (o.actor_name is null and e.actor_name is not null)
       or (o.owner_name is null and e.owner_name is not null) or (o.subject_name is null and e.subject_name is not null)
       or (o.bottle_id is null and e.bottle_id is not null) or (o.placement_id is null and e.placement_id is not null)
       or (o.occurred_at = date_trunc('day', o.occurred_at, 'UTC') and e.occurred_at <> date_trunc('day', e.occurred_at, 'UTC'))),
  -- every membership is in the old one, as active or not as there, and keeps no more of the moments or of who
  (select count(*) from private.shared_rack_members m where not exists (select 1 from o_members o where (o.rack_id, o.user_id) = (m.rack_id, m.user_id))),
  (select count(*) from private.shared_rack_members m join o_members o on (o.rack_id, o.user_id) = (m.rack_id, m.user_id)
    where (m.status = 'active') <> (o.status = 'active')
       or (o.ended_by is null and m.ended_by is not null) or (o.invited_by is null and m.invited_by is not null)
       or (m.status <> 'active' and (m.joined_at <> date_trunc('day', m.joined_at, 'UTC') or m.ended_at <> date_trunc('day', m.ended_at, 'UTC')))),
  (select count(*) from private.shared_rack_invitations i where not exists (select 1 from o_invitations o where o.id = i.id)),
  (select count(*) from private.shared_rack_invitations i join o_invitations o on o.id = i.id where o.invited_by is null and i.invited_by is not null),
  (select count(*) from auth.users u where not exists (select 1 from o_users o where o.id = u.id)),
  (select count(*) from public.households h where not exists (select 1 from o_households o where o.id = h.id)),
  (select count(*) from storage.objects s where s.owner = test.uid(5)),
  -- the requests as in the old one
  (select count(*) from o_requests o where o.user_id in (select id from auth.users)
     and not exists (select 1 from private.shared_rack_privacy_requests q where (q.user_id, q.kind, q.status) = (o.user_id, o.kind, o.status))),
  -- nothing past its age: a line past 36 months names, ties or times nobody; no ended membership past 12 months
  (select count(*) from private.shared_rack_events e where e.occurred_at < now() - interval '36 months'
     and (e.actor_id is not null or e.owner_id is not null or e.subject_id is not null or e.bottle_id is not null
          or e.occurred_at <> date_trunc('day', e.occurred_at, 'UTC'))),
  (select count(*) from private.shared_rack_members m where m.status <> 'active' and m.ended_at < now() - interval '12 months'))
SQL
)
[ "$v" = "0 0 0 0 0 0 0 0 0 0 0 0" ] || fail "something deleted came back, or something past its age is left (counts: $v)"
[ "$(new "select count(*) from storage.objects where owner = test.uid(1)")" = 1 ] \
  || fail "an ordinary photo deletion was replayed: the replay must replay privacy steps only"
[ "$(new "select count(*) from private.shared_rack_members where rack_id = '$RACK' and user_id = test.uid(7) and status = 'active'")" = 1 ] \
  || fail "the person who came back is not a member again"
echo "• applied in one transaction: every line, membership, invitation, account, household and file row left is in the old project and says no more there; nothing past its age is left; an ordinary photo deletion is not replayed"
again=$(bash "$ROOT/scripts/restore-privacy-replay.sh") || fail "the second dry run failed: $again"
[ "$(grep -cE ': 0$' <<<"$again")" = 5 ] && grep -qxF "2 privacy requests to take further: 1" <<<"$again" \
  || fail "a second dry run still finds work beyond the one request left for the operator: $again"
[ "$(new "select count(*) from private.shared_rack_privacy_requests where user_id = test.uid(1) and kind = 'access' and status = 'open' and extended_to is null")" = 1 ] \
  || fail "the late extension was forced through"
echo "• a second dry run finds nothing to do but the one request left for the operator (its extension came too late)"
echo "• the privacy replay after a restore holds"
