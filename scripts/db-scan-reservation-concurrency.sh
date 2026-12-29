#!/usr/bin/env bash
# The hourly scan budget reserved and given back (migration 20270116000097, B9) under real concurrency: separate
# database sessions at the same moment, as the server's service role, committing for real.
#   1. One place left, 30 reservations at once: exactly one gets an event id, the rest null; three events counted.
#   2. 20 give-backs of that one reservation at once: exactly one says true; two events left.
#   3. Reservations and give-backs at the same moment. (a) Five reserved of ten, then five give-backs and five
#      reservations at once: exactly five of each take, five events left. (b) All ten reserved, then four give-backs
#      and sixteen reservations at once: all four give-backs take, at most four reservations, and the events are
#      exactly ten minus four plus the reservations made: never more than the allowance.
#   4. The ceiling of give-backs: 30 reservations given back at once: exactly 20 take, ten places stay counted.
# Uses a throwaway Postgres like scripts/db-test.sh; never point it anywhere else.
#   bash scripts/db-scan-reservation-concurrency.sh
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
# shellcheck source=lib/temp-cluster.sh
source "$ROOT/scripts/lib/temp-cluster.sh"
OUT="$(mktemp -d)"
cleanup() { stop_temp_cluster; rm -rf "$OUT"; }
trap cleanup EXIT
fail() { echo "✗ $1"; exit 1; }
ok() { echo "✓ $1"; }

su() { psql "$PGURL" -X -qtA -v ON_ERROR_STOP=1 -c "$1"; }
# One call of the server (service role), one transaction, like one PostgREST call. Prints the answer; an error goes to
# stderr, and its exit status is the call's (pipefail).
svc() {
  psql "$PGURL" -X -qtA -v ON_ERROR_STOP=1 -c "begin; select test.as_service(); $1; commit;" | sed '/^$/d'
}

# Workers: calls at the same moment, each a process of its own. start <name> <valid answers, a pattern> <query> starts
# one; finish waits for each by its PID and fails when any of them failed or did not give exactly one valid answer.
ID='[0-9]+'
PIDS=() NAMES=() VALID=()
start() {
  svc "$3" >"$OUT/$1" &
  PIDS+=("$!") NAMES+=("$1") VALID+=("$2")
}
finish() {
  local i status answer bad=0
  for i in "${!PIDS[@]}"; do
    status=0
    wait "${PIDS[$i]}" || status=$?
    answer=$(cat "$OUT/${NAMES[$i]}")
    if [ "$status" != 0 ] || ! [[ "$answer" =~ ^(${VALID[$i]})$ ]]; then
      echo "  worker ${NAMES[$i]}: exit status $status, answer '$answer' (expected one of ${VALID[$i]})"
      bad=$((bad + 1))
    fi
  done
  [ "$bad" = 0 ] || fail "$bad of ${#PIDS[@]} workers failed or gave no single valid answer"
  PIDS=() NAMES=() VALID=()
}
# How many workers of one group (the start of their names) gave this answer.
count() { cat "$OUT/$1"* | grep -cxE -- "$2" || true; }

start_temp_cluster 25497
apply_schema "$ROOT" >/dev/null 2>&1 || fail "the schema did not apply"
psql "$PGURL" -X -q -v ON_ERROR_STOP=1 -f "$ROOT/supabase/tests/_framework.sql" >/dev/null 2>&1
su "select test.mk_users(1)" >/dev/null
U=$(su "select test.uid(1)")
events() { su "select count(*) from private.rate_events where user_id = '$U' and bucket = 'app:scans'"; }

# ---- 1 ----------------------------------------------------------------------------------------------------------
reserve_sql() { echo "select coalesce(public.reserve_app_rate_limit('$U', 'scans', $1)::text, 'none')"; }
release_sql() { echo "select public.release_app_rate_limit('$U', $1)"; }
# Sets ids to the event ids of <count> reservations with an allowance of <limit>, one after the other.
reserve_ids() {
  local i id
  ids=()
  for i in $(seq 1 "$1"); do
    id=$(svc "$(reserve_sql "$2")") || fail "setup: reservation $i of $1 failed"
    [[ "$id" =~ ^$ID$ ]] || fail "setup: reservation $i of $1 answered '$id'"
    ids+=("$id")
  done
}

for i in 1 2; do
  svc "select public.consume_app_rate_limit('$U', 'scans', 3)" >/dev/null || fail "setup: counting scan $i failed"
done
[ "$(events)" = 2 ] || fail "setup: $(events) events (expected 2)"
for i in $(seq 1 30); do start "1-$i" "$ID|none" "$(reserve_sql 3)"; done
finish
granted=$(count 1- "$ID")
[ "$granted" = 1 ] || fail "one place left, 30 at once: $granted reservations (expected exactly 1)"
[ "$(count 1- none)" = 29 ] || fail "one place left, 30 at once: $(count 1- none) refused (expected 29)"
[ "$(events)" = 3 ] || fail "after the burst $(events) events are counted (expected 3)"
ok "one place left, 30 reservations at once: exactly one"
E=$(cat "$OUT"/1-* | grep -xE "$ID")

# ---- 2 ----------------------------------------------------------------------------------------------------------
for i in $(seq 1 20); do start "2-$i" 't|f' "$(release_sql "$E")"; done
finish
[ "$(count 2- t)" = 1 ] || fail "20 give-backs at once: $(count 2- t) took (expected exactly 1)"
[ "$(count 2- f)" = 19 ] || fail "20 give-backs at once: $(count 2- f) refused (expected 19)"
[ "$(events)" = 2 ] || fail "after the give-backs $(events) events are counted (expected 2)"
ok "20 give-backs of one reservation at once: exactly one"

# ---- 3 ----------------------------------------------------------------------------------------------------------
givebacks() { su "select count(*) from private.rate_events where user_id = '$U' and bucket = 'scan_giveback'"; }
# (a) five of ten reserved, then five give-backs and five reservations at once: every one of them fits
su "delete from private.rate_events where user_id = '$U'" >/dev/null
reserve_ids 5 10
for i in $(seq 0 4); do start "3a-back-$i" 't|f' "$(release_sql "${ids[$i]}")"; done
for i in $(seq 1 5); do start "3a-res-$i" "$ID|none" "$(reserve_sql 10)"; done
finish
back=$(count 3a-back- t)
made=$(count 3a-res- "$ID")
[ "$back" = 5 ] || fail "(a) five give-backs at once with reservations: $back took (expected 5)"
[ "$made" = 5 ] || fail "(a) five reservations with room for all: $made made (expected 5)"
[ "$(events)" = 5 ] || fail "(a) $(events) events after five back and five more (expected 5)"
ok "mixed (a): five give-backs and five reservations at once, exactly five of each, five events"

# (b) all ten reserved, then four give-backs and sixteen reservations at once
su "delete from private.rate_events where user_id = '$U'" >/dev/null
reserve_ids 10 10
[ "$(events)" = 10 ] || fail "(b) setup: $(events) events (expected 10)"
for i in $(seq 0 3); do start "3b-back-$i" 't|f' "$(release_sql "${ids[$i]}")"; done
for i in $(seq 1 16); do start "3b-res-$i" "$ID|none" "$(reserve_sql 10)"; done
finish
back=$(count 3b-back- t)
made=$(count 3b-res- "$ID")
[ "$back" = 4 ] || fail "(b) four give-backs at once: $back took (expected 4)"
[ "$made" -le 4 ] || fail "(b) $made reservations with four places freed"
[ "$(events)" = $((10 - back + made)) ] || fail "(b) $(events) events (expected $((10 - back + made)))"
[ "$(events)" -le 10 ] || fail "(b) $(events) events with an allowance of 10"
[ "$(givebacks)" = 4 ] || fail "(b) $(givebacks) give-backs remembered (expected 4)"
ok "mixed (b): four give-backs and sixteen reservations at once, $made made, exactly $(events) events, never above 10"

# ---- 4 ----------------------------------------------------------------------------------------------------------
su "delete from private.rate_events where user_id = '$U'" >/dev/null
reserve_ids 30 50
for i in $(seq 0 29); do start "4-$i" 't|f' "$(release_sql "${ids[$i]}")"; done
finish
[ "$(count 4- t)" = 20 ] || fail "30 give-backs at once: $(count 4- t) took (expected exactly 20)"
[ "$(count 4- f)" = 10 ] || fail "30 give-backs at once: $(count 4- f) refused (expected exactly 10)"
[ "$(events)" = 10 ] || fail "after the ceiling $(events) places are counted (expected 10)"
[ "$(givebacks)" = 20 ] || fail "$(givebacks) give-backs remembered (expected 20)"
ok "30 give-backs at once: exactly 20 take (the hour's ceiling), ten places stay counted"
