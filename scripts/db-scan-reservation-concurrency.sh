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
# One call of the server (service role), one transaction, like one PostgREST call. Prints the answer or the error.
svc() {
  psql "$PGURL" -X -qtA -v ON_ERROR_STOP=1 -c "begin; select test.as_service(); $1; commit;" 2>&1 |
    grep -v '^$' | tail -1 || true
}

start_temp_cluster 25497
apply_schema "$ROOT" >/dev/null 2>&1 || fail "the schema did not apply"
psql "$PGURL" -X -q -v ON_ERROR_STOP=1 -f "$ROOT/supabase/tests/_framework.sql" >/dev/null 2>&1
su "select test.mk_users(1)" >/dev/null
U=$(su "select test.uid(1)")
events() { su "select count(*) from private.rate_events where user_id = '$U' and bucket = 'app:scans'"; }

# ---- 1 ----------------------------------------------------------------------------------------------------------
svc "select public.consume_app_rate_limit('$U', 'scans', 3)" >/dev/null
svc "select public.consume_app_rate_limit('$U', 'scans', 3)" >/dev/null
for i in $(seq 1 30); do svc "select coalesce(public.reserve_app_rate_limit('$U', 'scans', 3)::text, 'none')" >"$OUT/1-$i" & done
wait
bad=$(cat "$OUT"/1-* | grep -vx -e none -e '[0-9]\+' || true)
[ -z "$bad" ] || fail "unexpected answers: $bad"
granted=$(cat "$OUT"/1-* | grep -cx '[0-9]\+' || true)
[ "$granted" = 1 ] || fail "one place left, 30 at once: $granted reservations (expected exactly 1)"
[ "$(events)" = 3 ] || fail "after the burst $(events) events are counted (expected 3)"
ok "one place left, 30 reservations at once: exactly one"
E=$(cat "$OUT"/1-* | grep -x '[0-9]\+')

# ---- 2 ----------------------------------------------------------------------------------------------------------
for i in $(seq 1 20); do svc "select public.release_app_rate_limit('$U', $E)" >"$OUT/2-$i" & done
wait
bad=$(cat "$OUT"/2-* | grep -vx -e t -e f || true)
[ -z "$bad" ] || fail "unexpected answers: $bad"
[ "$(cat "$OUT"/2-* | grep -cx t || true)" = 1 ] || fail "20 give-backs at once: not exactly one took"
[ "$(events)" = 2 ] || fail "after the give-backs $(events) events are counted (expected 2)"
ok "20 give-backs of one reservation at once: exactly one"

# ---- 3 ----------------------------------------------------------------------------------------------------------
reserve() { svc "select coalesce(public.reserve_app_rate_limit('$U', 'scans', $1)::text, 'none')"; }
givebacks() { su "select count(*) from private.rate_events where user_id = '$U' and bucket = 'scan_giveback'"; }
# (a) five of ten reserved, then five give-backs and five reservations at once: every one of them fits
su "delete from private.rate_events where user_id = '$U'" >/dev/null
ids=()
for i in $(seq 1 5); do ids+=("$(reserve 10)"); done
for i in $(seq 0 4); do svc "select public.release_app_rate_limit('$U', ${ids[$i]})" >"$OUT/3a-back-$i" & done
for i in $(seq 1 5); do reserve 10 >"$OUT/3a-res-$i" & done
wait
back=$(cat "$OUT"/3a-back-* | grep -cx t || true)
made=$(cat "$OUT"/3a-res-* | grep -cx '[0-9]\+' || true)
[ "$back" = 5 ] || fail "(a) five give-backs at once with reservations: $back took (expected 5)"
[ "$made" = 5 ] || fail "(a) five reservations with room for all: $made made (expected 5)"
[ "$(events)" = 5 ] || fail "(a) $(events) events after five back and five more (expected 5)"
ok "mixed (a): five give-backs and five reservations at once, exactly five of each, five events"

# (b) all ten reserved, then four give-backs and sixteen reservations at once
su "delete from private.rate_events where user_id = '$U'" >/dev/null
ids=()
for i in $(seq 1 10); do ids+=("$(reserve 10)"); done
[ "$(events)" = 10 ] || fail "(b) setup: $(events) events (expected 10)"
for i in $(seq 0 3); do svc "select public.release_app_rate_limit('$U', ${ids[$i]})" >"$OUT/3b-back-$i" & done
for i in $(seq 1 16); do reserve 10 >"$OUT/3b-res-$i" & done
wait
bad=$(cat "$OUT"/3b-back-* "$OUT"/3b-res-* | grep -vx -e t -e f -e none -e '[0-9]\+' || true)
[ -z "$bad" ] || fail "(b) unexpected answers: $bad"
back=$(cat "$OUT"/3b-back-* | grep -cx t || true)
made=$(cat "$OUT"/3b-res-* | grep -cx '[0-9]\+' || true)
[ "$back" = 4 ] || fail "(b) four give-backs at once: $back took (expected 4)"
[ "$made" -le 4 ] || fail "(b) $made reservations with four places freed"
[ "$(events)" = $((10 - back + made)) ] || fail "(b) $(events) events (expected $((10 - back + made)))"
[ "$(events)" -le 10 ] || fail "(b) $(events) events with an allowance of 10"
[ "$(givebacks)" = 4 ] || fail "(b) $(givebacks) give-backs remembered (expected 4)"
ok "mixed (b): four give-backs and sixteen reservations at once, $made made, exactly $(events) events, never above 10"

# ---- 4 ----------------------------------------------------------------------------------------------------------
su "delete from private.rate_events where user_id = '$U'" >/dev/null
ids=()
for i in $(seq 1 30); do ids+=("$(reserve 50)"); done
for i in $(seq 0 29); do svc "select public.release_app_rate_limit('$U', ${ids[$i]})" >"$OUT/4-$i" & done
wait
bad=$(cat "$OUT"/4-* | grep -vx -e t -e f || true)
[ -z "$bad" ] || fail "unexpected answers: $bad"
back=$(cat "$OUT"/4-* | grep -cx t || true)
[ "$back" = 20 ] || fail "30 give-backs at once: $back took (expected exactly 20)"
[ "$(events)" = 10 ] || fail "after the ceiling $(events) places are counted (expected 10)"
[ "$(givebacks)" = 20 ] || fail "$(givebacks) give-backs remembered (expected 20)"
ok "30 give-backs at once: exactly 20 take (the hour's ceiling), ten places stay counted"
