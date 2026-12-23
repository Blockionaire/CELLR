#!/usr/bin/env bash
# Account deletion, migration 0085, under real concurrency: separate database sessions, committing for real.
#
#   1. Someone joins the household that only the person deleting their account is in, at the moment it is claimed:
#      a. the join is under way first (it holds its invite): the claim waits for it, then sees two people and claims
#         nothing; the household, its photos and its new member stay;
#      b. the claim is first: the join is refused, and the household stays theirs alone, to be deleted.
#   2. A label photo of theirs being added at the moment of the last check: the check waits for that write, then counts
#      the photo, and is not ready; a photo added after the check is refused.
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
su "select test.mk_users(3)" >/dev/null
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
grep -q "household_closing" "$OUT/join" || { cat "$OUT/join"; fail "1b: a join after the claim was not refused"; }
[ "$(su "select count(*) from public.household_members where household_id = '$H'")" = 1 ] || fail "1b: someone joined a claimed household"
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
echo "all account deletion races hold"
