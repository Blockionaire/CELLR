#!/usr/bin/env bash
# PIN sign-in, migration 0083, under real concurrency: separate database sessions at the same moment, as the server's
# service role, committing for real. A PIN attempt is two transactions, as the server makes it: pin_attempt_begin, then
# (after the scrypt check) pin_attempt_finish.
#
#   1. 20 attempts on one PIN begun at the same moment: exactly 5 are let through to a check, 15 find nothing to check,
#      and five wrong finishes (at once) lock the PIN (the row stays, five failures). Parallel guesses never pass five.
#      Around the fifth: with four failures, 10 attempts at once give one check; with three, two checks, whose right and
#      wrong finishes at once leave the right one true and the PIN unlocked.
#   2. The per-source budget: 30 attempts from one source at once: exactly 10 pass. The global budget with room for 10:
#      30 attempts from 30 sources at once: exactly 10 pass.
#   3. The PIN changed during a check: a change held open; a right finish for the old hash meanwhile waits for its lock
#      and is then false. Removed during a check: the same. And a right finish held open first: the change waits,
#      the finish was true, and the change then applies.
# Uses a throwaway Postgres like scripts/db-test.sh; never point it anywhere else.   bash scripts/db-pin-concurrency.sh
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

H1='scrypt$16384$8$1$c2FsdHNhbHRzYWx0c2FsdA$aGFzaGhhc2hoYXNoaGFzaA'
H2='scrypt$16384$8$1$b3RoZXJzYWx0b3RoZXJzYQ$b3RoZXJoYXNob3RoZXJoYQ'
H3='scrypt$16384$8$1$dGhpcmRzYWx0dGhpcmRzYQ$dGhpcmRoYXNodGhpcmRoYQ'
SESSION='cccccccc-0000-0000-0000-000000000001'

su() { psql "$PGURL" -X -qtA -v ON_ERROR_STOP=1 -c "$1"; }
# One call of the server, waiting first at the barrier (the gate of scripts/lib/session-order.sh): one transaction.
at_barrier() { psql "$PGURL" -X -qtA -c "begin; select pg_advisory_xact_lock_shared($SESSION_GATE_KEY); select test.as_service(); $1; commit;" 2>&1 | grep -v '^$' || true; }
as_server() { psql "$PGURL" -X -qtA -c "begin; select test.as_service(); $1; commit;" 2>&1 | grep -v '^$' || true; }
release() {
  local i
  for i in $(seq 1 600); do
    [ "$(_count "select count(*) from pg_locks where locktype = 'advisory' and objid = $SESSION_GATE_KEY and not granted")" -ge "$1" ] && { gate_open; return 0; }
    sleep 0.02
  done
  fail "release: $1 calls did not reach the barrier within 12 s"
}
count_of() { cat "$OUT"/"$1"-* | grep -c "^$2\$" || true; }
# A budget window must not end while a step runs (more would pass in the next one): wait until the current 15-minute
# window (and so the hour and the day) has at least 20 seconds left.
away_from_window_edge() {
  while [ "$(su "select date_bin(interval '15 minutes', now(), timestamptz '2000-01-01 00:00:00+00') + interval '15 minutes' - now() < interval '20 seconds'")" = t ]; do
    sleep 1
  done
}

start_temp_cluster 25486
apply_schema "$ROOT" >/dev/null 2>&1 || fail "the schema did not apply"
psql "$PGURL" -X -q -v ON_ERROR_STOP=1 -f "$ROOT/supabase/tests/_framework.sql" >/dev/null 2>&1
su "select test.mk_users(1)" >/dev/null
su "insert into auth.sessions (id, user_id) values ('$SESSION', test.uid(1))" >/dev/null
su "create function test.as_server(n int) returns void language plpgsql as \$\$ begin perform test.as_service(); end \$\$" >/dev/null

# ---- 1. Parallel guesses ------------------------------------------------------------------------------------------
su "insert into public.account_pins (user_id, pin_hash) values (test.uid(1), '$H1')" >/dev/null
gate_close
for i in $(seq 1 20); do
  at_barrier "select outcome from public.pin_attempt_begin('user1@example.test', null)" >"$OUT/a-$i" &
done
release 20; wait
checks=$(count_of a check); nones=$(count_of a none)
[ "$checks" = 5 ] && [ "$nones" = 15 ] || fail "20 attempts at once: $checks checks and $nones nothing to check (want 5 and 15): $(cat "$OUT"/a-* | sort | uniq -c | tr '\n' ' ')"
[ "$(su "select count(*) from private.pin_reservations")" = 5 ] || fail "20 attempts at once: not 5 reservations"
[ "$(su "select failed from public.account_pins where user_id = test.uid(1)")" = 0 ] || fail "20 attempts at once: a reservation counted as a finished failure"
gate_close
i=0
for attempt in $(su "select id from private.pin_reservations"); do
  i=$((i + 1))
  at_barrier "select public.pin_attempt_finish('$attempt', '$H1', false)" >"$OUT/f-$i" &
done
release 5; wait
[ "$(count_of f f)" = 5 ] || fail "five wrong finishes at once: not all false: $(cat "$OUT"/f-* | tr '\n' ' ')"
[ "$(su "select failed from public.account_pins where user_id = test.uid(1)")" = 5 ] || fail "five wrong finishes at once: the PIN is not locked (the row must stay, five failures)"
[ "$(as_server "select outcome from public.pin_attempt_begin('user1@example.test', null)")" = none ] || fail "a locked PIN was checked again"
echo "• 20 attempts on one PIN at once: 5 let through to a check, 15 found nothing to check; five wrong finishes at once locked the PIN"

# Around the fifth: four failures, ten attempts at once: one check, and it may still be right.
su "update public.account_pins set failed = 4 where user_id = test.uid(1); delete from private.pin_reservations" >/dev/null
gate_close
for i in $(seq 1 10); do
  at_barrier "select outcome from public.pin_attempt_begin('user1@example.test', null)" >"$OUT/q-$i" &
done
release 10; wait
[ "$(count_of q check)" = 1 ] && [ "$(count_of q none)" = 9 ] || fail "four failures, ten at once: $(cat "$OUT"/q-* | sort | uniq -c | tr '\n' ' ') (want 1 check, 9 none)"
attempt=$(su "select id from private.pin_reservations")
[ "$(as_server "select public.pin_attempt_finish('$attempt', '$H1', true)")" = t ] || fail "four failures: the one right attempt was refused"
# Three failures: two checks; a right and a wrong finish at the same moment.
su "update public.account_pins set failed = 3 where user_id = test.uid(1)" >/dev/null
gate_close
for i in $(seq 1 10); do
  at_barrier "select outcome from public.pin_attempt_begin('user1@example.test', null)" >"$OUT/t-$i" &
done
release 10; wait
[ "$(count_of t check)" = 2 ] || fail "three failures, ten at once: $(cat "$OUT"/t-* | sort | uniq -c | tr '\n' ' ') (want 2 checks)"
right=$(su "select id from private.pin_reservations order by id limit 1")
wrong=$(su "select id from private.pin_reservations order by id desc limit 1")
gate_close
at_barrier "select public.pin_attempt_finish('$right', '$H1', true)" >"$OUT/t-right" &
at_barrier "select public.pin_attempt_finish('$wrong', '$H1', false)" >"$OUT/t-wrong" &
release 2; wait
[ "$(cat "$OUT/t-right")" = t ] && [ "$(cat "$OUT/t-wrong")" = f ] || fail "a right and a wrong finish at once: right $(cat "$OUT/t-right"), wrong $(cat "$OUT/t-wrong")"
[ "$(su "select failed <= 1 from public.account_pins where user_id = test.uid(1)")" = t ] || fail "after a right finish the PIN is counted as $(su "select failed from public.account_pins")"
echo "• around the fifth: four failures let one attempt through, which can still be right; a right and a wrong finish at once: the right one wins, the PIN stays usable"
su "delete from public.account_pins; delete from private.pin_reservations" >/dev/null

# ---- 2. The budgets -------------------------------------------------------------------------------------------------
away_from_window_edge
su "delete from private.pin_budget_uses" >/dev/null
gate_close
for i in $(seq 1 30); do
  at_barrier "select outcome from public.pin_attempt_begin('nobody@example.test', '203.0.113.9')" >"$OUT/s-$i" &
done
release 30; wait
[ "$(count_of s none)" = 10 ] && [ "$(count_of s limited)" = 20 ] || fail "30 attempts from one source at once: $(cat "$OUT"/s-* | sort | uniq -c | tr '\n' ' ') (want 10 through, 20 limited)"
away_from_window_edge
su "insert into private.pin_budget_uses (scope, pseudonym, window_start, used)
    values ('global:hour', '*', date_trunc('hour', now(), 'UTC'), 990)
    on conflict (scope, pseudonym, window_start) do update set used = 990" >/dev/null
gate_close
for i in $(seq 1 30); do
  at_barrier "select outcome from public.pin_attempt_begin('nobody@example.test', '198.51.100.$i')" >"$OUT/g-$i" &
done
release 30; wait
[ "$(count_of g none)" = 10 ] && [ "$(count_of g limited)" = 20 ] || fail "30 sources at once, global room for 10: $(cat "$OUT"/g-* | sort | uniq -c | tr '\n' ' ') (want 10 through, 20 limited)"
echo "• the budgets at once: one source got exactly 10 of 30; 30 sources got exactly the global room of 10"
su "delete from private.pin_budget_uses" >/dev/null

# ---- 3. A change or a removal during a check --------------------------------------------------------------------------
su "insert into public.account_pins (user_id, pin_hash) values (test.uid(1), '$H1')" >/dev/null
for change in "select public.pin_proof_record(test.uid(1), '$SESSION'); select public.pin_set(test.uid(1), '$SESSION', '$H2')" \
              "delete from public.account_pins where user_id = test.uid(1)"; do
  begun=$(as_server "select pin_hash || ' ' || attempt from public.pin_attempt_begin('user1@example.test', null)")
  hash=${begun% *}; attempt=${begun#* }
  [ "$hash" = "$H1" ] || fail "a check: begin did not return the PIN ($begun)"
  gate_close
  held 1 "$change" >"$OUT/c-held" & h=$!
  parked "$h"
  PGAPPNAME=cellr_second as_server "select public.pin_attempt_finish('$attempt', '$H1', true)" >"$OUT/c-finish" & s2=$!
  blocked_or_done "$s2"; waited=$BLOCKED
  gate_open
  wait "$h" "$s2"
  [ "$waited" = 1 ] || fail "a check during '$change': the finish was not seen waiting for the change's lock"
  [ "$(cat "$OUT/c-finish")" = f ] || fail "a check during '$change': a right finish for the old hash answered $(cat "$OUT/c-finish")"
  su "delete from public.account_pins; delete from private.pin_reservations; insert into public.account_pins (user_id, pin_hash) values (test.uid(1), '$H1')" >/dev/null
done
echo "• a right finish for a PIN changed or removed during its check waits for the change, then is false"

attempt=$(as_server "select attempt from public.pin_attempt_begin('user1@example.test', null)")
gate_close
held 1 "select public.pin_attempt_finish('$attempt', '$H1', true)" >"$OUT/r-finish" & h=$!
parked "$h"
PGAPPNAME=cellr_second as_server "select public.pin_proof_record(test.uid(1), '$SESSION'); select public.pin_set(test.uid(1), '$SESSION', '$H3')" >"$OUT/r-change" & s2=$!
blocked_or_done "$s2"; waited=$BLOCKED
gate_open
wait "$h" "$s2"
[ "$waited" = 1 ] || fail "a change during a right finish: the change was not seen waiting"
[ "$(cat "$OUT/r-finish")" = t ] || fail "a right finish held open: $(cat "$OUT/r-finish")"
[ "$(su "select pin_hash = '$H3' and failed = 0 from public.account_pins where user_id = test.uid(1)")" = t ] || fail "the change after a right finish did not apply"
echo "• a right finish held open: a change waits for it, the finish is true, and the change then applies"

[ "$(su "select count(*) from pg_stat_database where datname = current_database() and deadlocks > 0")" = 0 ] || fail "a deadlock happened"
echo "• no deadlock anywhere"
