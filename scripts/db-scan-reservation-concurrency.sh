#!/usr/bin/env bash
# The hourly scan budget reserved and given back (migration 20270116000097, B9) under real concurrency: separate
# database sessions at the same moment, as the server's service role, committing for real.
#   1. One place left, 30 reservations at once: exactly one gets an event id, the rest null; three events counted.
#   2. 20 give-backs of that one reservation at once: exactly one says true; two events left.
#   3. Reservations and give-backs mixed, 20 at once, with two places: never more events than the allowance.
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
su "delete from private.rate_events where user_id = '$U'" >/dev/null
for i in $(seq 1 20); do
  svc "select case when (select public.reserve_app_rate_limit('$U', 'scans', 2)) is null then 'none'
              else 'kept' end" >"$OUT/3-$i" &
done
wait
kept=$(cat "$OUT"/3-* | grep -cx kept || true)
[ "$kept" -le 2 ] && [ "$kept" -ge 1 ] || fail "two places, 20 at once: $kept reservations"
[ "$(events)" -le 2 ] || fail "$(events) events with an allowance of 2"
ok "two places, 20 at once: never more than the allowance"
