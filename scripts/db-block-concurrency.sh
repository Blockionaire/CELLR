#!/usr/bin/env bash
# Blocking a person, migration 0086, under real concurrency: a block and something that starts between the same two
# people at the same moment, in separate sessions that commit for real. Whatever the order, nothing is left between
# them once both are done.
#
#   1. The block first, held open: a friend request meanwhile waits for it, then answers not_found.
#   2. The request first, held open: the block waits for it, then removes it.
#   3. The same two orders for a recommendation between friends.
#   4. 20 rounds of a block and a request at once, in no order: never a block and a friendship together.
# Uses a throwaway Postgres like scripts/db-test.sh; never point it anywhere else.   bash scripts/db-block-concurrency.sh
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
# shellcheck source=lib/temp-cluster.sh
source "$ROOT/scripts/lib/temp-cluster.sh"
# shellcheck source=lib/session-order.sh
source "$ROOT/scripts/lib/session-order.sh"
SESSION_ACTOR=as_server
OUT="$(mktemp -d)"
cleanup() { stop_temp_cluster; rm -rf "$OUT"; }
trap cleanup EXIT
fail() { echo "✗ $1"; exit 1; }

su() { psql "$PGURL" -X -qtA -v ON_ERROR_STOP=1 -c "$1"; }
second() { PGAPPNAME=cellr_second psql "$PGURL" -X -qtA -c "begin; select test.as_service(); $1; commit;" 2>&1 | grep -v '^$' || true; }
between() { su "select (select count(*) from public.friendships) || ' ' || (select count(*) from public.wine_recommendations) || ' ' || (select count(*) from private.user_blocks)"; }
reset_pair() { su "delete from public.friendships; delete from public.wine_recommendations; delete from private.user_blocks; delete from private.rate_events" >/dev/null; }

start_temp_cluster 25487
apply_schema "$ROOT" >/dev/null 2>&1 || fail "the schema did not apply"
psql "$PGURL" -X -q -v ON_ERROR_STOP=1 -f "$ROOT/supabase/tests/_framework.sql" >/dev/null 2>&1
su "select test.mk_users(2)" >/dev/null
su "create function test.as_server(n int) returns void language plpgsql as \$\$ begin perform test.as_service(); end \$\$" >/dev/null
# recommend_wine as the person, for the server's session (a person calls it directly; what it writes is the same)
su "create function test.recommend(a int, b int) returns void language plpgsql security definer as \$\$
    begin insert into public.wine_recommendations (sender, recipient, producer, wine, wine_type) values (test.uid(a), test.uid(b), 'P', 'W', 'red'); end \$\$;
    grant execute on all functions in schema test to public" >/dev/null

BLOCK="select public.block_person(test.uid(1), test.uid(2))"
REQUEST="select public.send_friend_request_as_user(test.uid(2), test.uid(1))"
RECOMMEND="select test.recommend(2, 1)"
FRIENDS="insert into public.friendships (requester, addressee, status, accepted_at) values (test.uid(1), test.uid(2), 'accepted', now())"

# in_order FIRST SECOND: FIRST done but not committed, SECOND started and seen waiting, then both finish.
in_order() {
  gate_close
  held 1 "$1" >"$OUT/first" & local h=$!
  parked "$h"
  second "$2" >"$OUT/second" & local s=$!
  blocked_or_done "$s"
  gate_open
  wait "$h" "$s"
  [ "$BLOCKED" = 1 ] || fail "$1, then $2: the second did not wait for the first"
}

in_order "$BLOCK" "$REQUEST"
[ "$(cat "$OUT/second")" = not_found ] || fail "a request during a block answered: $(cat "$OUT/second")"
[ "$(between)" = "0 0 1" ] || fail "a request during a block left: $(between)"
reset_pair
in_order "$REQUEST" "$BLOCK"
[ "$(cat "$OUT/first")" = sent ] && [ "$(cat "$OUT/second")" = blocked ] || fail "a block during a request: $(cat "$OUT/first") $(cat "$OUT/second")"
[ "$(between)" = "0 0 1" ] || fail "a block during a request left: $(between)"
echo "• a block and a friend request, in either order: the later one waits, and no request is left"

reset_pair; su "$FRIENDS" >/dev/null
in_order "$BLOCK" "$RECOMMEND"
grep -q not_found "$OUT/second" || fail "a recommendation during a block answered: $(cat "$OUT/second")"
[ "$(between)" = "0 0 1" ] || fail "a recommendation during a block left: $(between)"
reset_pair; su "$FRIENDS" >/dev/null
in_order "$RECOMMEND" "$BLOCK"
[ "$(between)" = "0 0 1" ] || fail "a block during a recommendation left: $(between)"
echo "• a block and a recommendation, in either order: the later one waits, and neither friendship nor recommendation is left"

for i in $(seq 1 20); do
  reset_pair
  second "$BLOCK" >/dev/null & a=$!
  second "$REQUEST" >/dev/null & b=$!
  wait "$a" "$b"
  [ "$(between)" = "0 0 1" ] || fail "round $i, both at once: left $(between)"
done
echo "• 20 rounds at once: never a block and a friendship together"

[ "$(su "select count(*) from pg_stat_database where datname = current_database() and deadlocks > 0")" = 0 ] || fail "a deadlock happened"
echo "• no deadlock anywhere"
