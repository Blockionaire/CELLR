#!/usr/bin/env bash
# Account deletion, migration 0085, under real concurrency: separate database sessions, committing for real.
#
#   1. Someone joins the household that only the person deleting their account is in, at the moment it is claimed:
#      a. the join is under way first (it holds its invite): the claim waits for it, then sees two people and claims
#         nothing; the household, its photos and its new member stay;
#      b. the claim is first: the join is answered as an unknown code (and still counted against its rate limit), and
#         the household stays theirs alone, to be deleted.
#   2. A label photo of theirs being added at the moment of the last check: the check waits for that write, then counts
#      the photo, and is not ready; a photo added after the check is refused.
#   3. Two people of one household deleting their accounts at the same moment, each with photos on bottles the other
#      wrote notes on, many rounds: no deadlock, no error, and each one's photos and notes are gone, nothing else.
#   4. One person's deletion run twice at the same moment (a second tap, a retry while the first still runs): both
#      finish without an error, and the result is the same as once.
# Uses a throwaway Postgres like scripts/db-test.sh; never point it anywhere else.
#   bash scripts/db-account-deletion-concurrency.sh
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
# shellcheck source=lib/temp-cluster.sh
source "$ROOT/scripts/lib/temp-cluster.sh"
# shellcheck source=lib/session-order.sh
source "$ROOT/scripts/lib/session-order.sh"
OUT="$(mktemp -d)"
cleanup() { stop_temp_cluster; rm -rf "$OUT"; }
trap cleanup EXIT
fail() { echo "✗ $1"; exit 1; }
ok() { echo "✓ $1"; }

su() { psql "$PGURL" -X -qtA -v ON_ERROR_STOP=1 -c "$1"; }
U1="test.uid(1)"

start_temp_cluster 25487
apply_schema "$ROOT" >/dev/null 2>&1 || fail "the schema did not apply"
psql "$PGURL" -X -q -v ON_ERROR_STOP=1 -f "$ROOT/supabase/tests/_framework.sql" >/dev/null 2>&1
su "select test.mk_users(6)" >/dev/null
# the server, for held(): one transaction as the service role
su "create function test.as_server(n int) returns void language plpgsql as \$\$ begin perform test.as_service(); end \$\$" >/dev/null

# A household only user 1 is in, with one photo, and an invite: its code comes back.
alone_household() {
  psql "$PGURL" -X -qtA -v ON_ERROR_STOP=1 -c "
    begin;
    select test.as_user(1);
    create temporary table made on commit drop as select public.create_household('$1') as id;
    insert into public.bottle_images (household_id, side, original_path)
      select id, 'front', id || '/u1/' || md5(random()::text) || '.jpg' from made;
    create temporary table code on commit drop as select public.create_invite(id) as c from made;
    select (select id from made) || ' ' || (select c from code);
    commit;" | tail -n 1
}
step() { psql "$PGURL" -X -qtA -c "begin; select test.as_service(); select public.account_deletion_step($U1, 50); commit;" 2>&1 | grep -v '^$' || true; }

# ---- 1a. the join under way first ------------------------------------------------------------------------------------
read -r H CODE <<<"$(alone_household "Race A")"
[ -n "$H" ] && [ -n "$CODE" ] || fail "1a: no household"
gate_close
held 2 "select public.join_household('$CODE')" "select 1" >/dev/null &
JOIN=$!
parked "$JOIN"
PGAPPNAME=cellr_second step >/dev/null &
STEP=$!
blocked_or_done "$STEP"
[ "$BLOCKED" = 1 ] || fail "1a: the claim did not wait for the join under way"
gate_open
wait "$JOIN"; wait "$STEP"
[ "$(su "select count(*) from public.household_members where household_id = '$H'")" = 2 ] || fail "1a: the join was lost"
[ "$(su "select count(*) from private.household_closures where household_id = '$H'")" = 0 ] || fail "1a: a shared household was claimed"
for i in $(seq 1 40); do
  r="$(step)"; case "$r" in *'"done": true'*) break ;; esac
done
[ "$(su "select count(*) from public.households where id = '$H'")" = 1 ] || fail "1a: the household someone joined was deleted"
ok "1a: a join under way is waited for and seen: the household it joined is not claimed, and stays"
# user 1's own photo in it went, as in any shared household; the new member's household is intact otherwise
[ "$(su "select count(*) from public.bottle_images where household_id = '$H' and created_by = $U1")" = 0 ] \
  || fail "1a: user 1's photo stayed in the household they now share"
su "delete from private.account_deletions" >/dev/null

# ---- 1b. the claim first ------------------------------------------------------------------------------------------
read -r H CODE <<<"$(alone_household "Race B")"
gate_close
SESSION_ACTOR=as_server held 0 "select public.account_deletion_step($U1, 50)" "select 1" >/dev/null &
CLAIM=$!
parked "$CLAIM"
PGAPPNAME=cellr_second psql "$PGURL" -X -qtA -c "begin; select test.as_user(3); select public.join_household('$CODE'); commit;" >"$OUT/join" 2>&1 &
JOIN=$!
blocked_or_done "$JOIN"
gate_open
wait "$CLAIM"; wait "$JOIN" || true
grep -qi "error" "$OUT/join" && { cat "$OUT/join"; fail "1b: the join raised instead of answering as an unknown code"; }
[ "$(su "select count(*) from public.household_members where household_id = '$H'")" = 1 ] || fail "1b: someone joined a claimed household"
[ "$(su "select count(*) from private.rate_events where user_id = test.uid(3) and bucket = 'join_household'")" -ge 1 ] \
  || fail "1b: the refused join was not counted against its rate limit"
for i in $(seq 1 40); do
  r="$(step)"; case "$r" in *'"done": true'*) break ;; esac
done
[ "$(su "select count(*) from public.households where id = '$H'")" = 0 ] || fail "1b: the claimed household was not deleted"
ok "1b: after the claim nobody joins, and the household goes"

# ---- 2. a photo added during the last check ------------------------------------------------------------------------
H="$(su "select household_id from public.household_members where user_id = test.uid(2) limit 1")"
[ -n "$H" ] || fail "2: no household of user 2's"
su "update private.account_deletions set seen_at = clock_timestamp() - interval '20 minutes' where user_id = $U1" >/dev/null
# user 1 shares user 2's household from 1a; a write of theirs, its check passed (the deletion looked given up), held open
gate_close
held 1 "insert into public.bottle_images (household_id, side, original_path) values ('$H', 'back', '$H/u1/late.jpg')" "select 1" >/dev/null &
WRITE=$!
parked "$WRITE"
PGAPPNAME=cellr_second psql "$PGURL" -X -qtA -c "begin; select test.as_service(); select public.account_deletion_ready($U1)::text; commit;" >"$OUT/ready" 2>&1 &
READY=$!
blocked_or_done "$READY"
[ "$BLOCKED" = 1 ] || fail "2: the last check did not wait for the write under way"
gate_open
wait "$WRITE"; wait "$READY"
grep -q '"ready": false' "$OUT/ready" && grep -q '"photos": 1' "$OUT/ready" \
  || { cat "$OUT/ready"; fail "2: the photo written during the check was not counted"; }
out="$(psql "$PGURL" -X -qtA -c "begin; select test.as_user(1); insert into public.bottle_images (household_id, side, original_path) values ('$H', 'back', '$H/u1/later.jpg'); commit;" 2>&1 || true)"
case "$out" in *account_deleting*) ;; *) fail "2: a photo after the check was not refused: $out" ;; esac
ok "2: the last check waits for a write under way and counts it; a write after it is refused"

# ---- 3. two people deleting at the same moment ------------------------------------------------------------------------
# steps_until_done U FILE: one person's deletion steps, in small batches, each its own transaction, until done
steps_until_done() {
  local i r
  for i in $(seq 1 400); do
    r="$(psql "$PGURL" -X -qtA -c "begin; select test.as_service(); select public.account_deletion_step(test.uid($1), 3); commit;" 2>&1)"
    case "$r" in *ERROR*) echo "$r" >>"$2"; return 0 ;; *'"done": true'*) return 0 ;; esac
  done
  echo "not done after 400 steps" >>"$2"
}
for round in $(seq 1 8); do
  H="$(psql "$PGURL" -X -qtA -v ON_ERROR_STOP=1 -c "
    begin;
    select test.as_user(4);
    create temporary table made on commit drop as select public.create_household('Both $round') as id;
    create temporary table code on commit drop as select public.create_invite(id) as c from made;
    select test.as_user(5);
    select public.join_household((select c from code));
    select test.su();
    select (select id from made);
    commit;" | tail -n 1)"
  [ -n "$H" ] || fail "3: no household"
  # producer, wine and vintage of the household; 12 bottles, each with a photo of one and a note of the other
  su "
    with p as (insert into public.producers (name, country_code, owner_household_id) values ('Both $round', 'FR', '$H') returning id),
         w as (insert into public.wines (producer_id, name, wine_type, country_code, owner_household_id)
               select id, 'Both $round', 'red', 'FR', '$H' from p returning id)
    insert into public.wine_vintages (wine_id, year) select id, 2019 from w" >/dev/null
  psql "$PGURL" -X -qtA -v ON_ERROR_STOP=1 -c "
    begin;
    select test.as_user(4);
    insert into public.bottle_images (household_id, side, original_path)
      select '$H', 'front', '$H/u4/' || g || '.jpg' from generate_series(1, 6) g;
    select test.as_user(5);
    insert into public.bottle_images (household_id, side, original_path)
      select '$H', 'front', '$H/u5/' || g || '.jpg' from generate_series(1, 6) g;
    select test.su();
    insert into public.bottles (household_id, vintage_id, front_image_id)
      select '$H', v.id, i.id from public.bottle_images i, public.wine_vintages v join public.wines w on w.id = v.wine_id
       where i.household_id = '$H' and w.owner_household_id = '$H';
    commit;" >/dev/null 2>"$OUT/seed3" || { cat "$OUT/seed3"; fail "3: the household was not filled"; }
  # each writes a note on the bottles wearing the other's photo
  psql "$PGURL" -X -qtA -v ON_ERROR_STOP=1 -c "
    begin;
    select test.as_user(4);
    update public.bottles b set notes = 'four on five' from public.bottle_images i
     where i.id = b.front_image_id and i.created_by = test.uid(5) and b.household_id = '$H';
    select test.as_user(5);
    update public.bottles b set notes = 'five on four' from public.bottle_images i
     where i.id = b.front_image_id and i.created_by = test.uid(4) and b.household_id = '$H';
    commit;" >/dev/null
  : >"$OUT/race3"
  steps_until_done 4 "$OUT/race3" &
  A=$!
  steps_until_done 5 "$OUT/race3" &
  B=$!
  wait "$A"; wait "$B"
  [ -s "$OUT/race3" ] && { cat "$OUT/race3"; fail "3: round $round: a deletion failed"; }
  left="$(su "select count(*) from public.bottle_images where household_id = '$H'")
$(su "select count(*) from public.bottles where household_id = '$H' and notes is not null")
$(su "select count(*) from public.bottles where household_id = '$H'")"
  [ "$left" = "0
0
12" ] || fail "3: round $round: photos, notes, bottles left: $(echo $left)"
  # a new round as new: no lease running, nothing listed, and the hourly limit on new households not in the way
  su "delete from private.account_deletions where user_id in (test.uid(4), test.uid(5)); delete from private.storage_deletions;
      delete from private.rate_events where user_id in (test.uid(4), test.uid(5))" >/dev/null
done
ok "3: two people deleting at once, 8 rounds over each other's bottles: no deadlock, no error, each one's photos and notes gone, every bottle there"

# ---- 4. one person's deletion twice at once ----------------------------------------------------------------------------
su "delete from private.account_deletions where user_id = $U1" >/dev/null
read -r H CODE <<<"$(alone_household "Twice")"
[ -n "$H" ] || fail "4: no household"
psql "$PGURL" -X -qtA -v ON_ERROR_STOP=1 -c "
  begin; select test.as_user(1);
  insert into public.bottle_images (household_id, side, original_path)
    select '$H', 'back', '$H/u1/twice-' || g || '.jpg' from generate_series(1, 40) g;
  commit;" >/dev/null
: >"$OUT/race4"
steps_until_done 1 "$OUT/race4" &
A=$!
steps_until_done 1 "$OUT/race4" &
B=$!
wait "$A"; wait "$B"
[ -s "$OUT/race4" ] && { cat "$OUT/race4"; fail "4: a deletion run twice at once failed"; }
[ "$(su "select count(*) from public.households where id = '$H'")" = 0 ] || fail "4: the household was not deleted"
[ "$(su "select count(*) from private.storage_deletions where path like '$H/%'")" = 41 ] \
  || fail "4: the household's files were not each listed once ($(su "select count(*) from private.storage_deletions where path like '$H/%'"))"
ok "4: one deletion run twice at once: both finish, the household goes, each of its 41 files listed once"
echo "all account deletion races hold"
