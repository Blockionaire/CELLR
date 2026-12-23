#!/usr/bin/env bash
# The claim before a paid AI call (20270106000087) under real concurrency: separate database sessions at the same moment,
# as the server's service role, committing for real.
#   1. 30 requests of two members for one value, all waiting at one barrier: exactly one holder, 29 told to wait.
#   2. 20 releases at once with other tokens: none gives it back. The holder's own token does, exactly once of 10.
#   3. Expired: 30 requests take it over at once: exactly one, with a new token; the old holder's release changes nothing.
#   4. A release held open while a claim comes in: the claim waits for it, and is then granted (never lost, never two).
#   5. The whole purchase, 20 requests at once, three times over: claim, look at what is stored, "pay", write, give back.
#      Exactly one row is written each time, also by those who asked again after they were told to wait.
#   6. 10 sessions claim and give back over and over, with the day-old clean-up in every call: never two holders, nothing
#      left behind, no deadlock.
# Uses a throwaway Postgres like scripts/db-test.sh; never point it anywhere else.
#   bash scripts/db-ai-spend-claim-concurrency.sh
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
fail() { echo "✗ $1" >&2; exit 1; }   # stderr: also seen from inside $(…)

su() { psql "$PGURL" -X -qtA -v ON_ERROR_STOP=1 -c "$1"; }
as_server() { psql "$PGURL" -X -qtA -v ON_ERROR_STOP=1 -c "begin; select test.as_service(); $1; commit;" 2>&1 | grep -v '^$' || true; }
# One call of the server that first waits at the barrier (the gate of scripts/lib/session-order.sh): one transaction.
at_barrier() { psql "$PGURL" -X -qtA -c "begin; select pg_advisory_xact_lock_shared($SESSION_GATE_KEY); select test.as_service(); $1; commit;" 2>&1 | grep -v '^$' || true; }
release_barrier() {   # $1 = how many calls must be waiting before the barrier opens
  local i
  for i in $(seq 1 1500); do
    [ "$(_count "select count(*) from pg_locks where locktype = 'advisory' and objid = $SESSION_GATE_KEY and not granted")" -ge "$1" ] && { gate_open; return 0; }
    sleep 0.02
  done
  fail "the barrier: $1 calls did not reach it within 30 s"
}

start_temp_cluster 25485
apply_schema "$ROOT" >/dev/null 2>&1 || fail "the schema did not apply"
psql "$PGURL" -X -q -v ON_ERROR_STOP=1 -f "$ROOT/supabase/tests/_framework.sql" >/dev/null 2>&1
su "select test.mk_users(2)" >/dev/null
su "create function test.as_server(n int) returns void language plpgsql as \$\$ begin perform test.as_service(); end \$\$" >/dev/null
H=$(su "insert into public.households (name, created_by) values ('Spend', test.uid(1)) returning id")
su "insert into public.household_members (household_id, user_id, role)
    select '$H', test.uid(n), case n when 1 then 'owner' else 'member' end::public.household_role from generate_series(1, 2) n
    on conflict do nothing" >/dev/null
V=$(su "with p as (insert into public.producers (name, country_code, status, origin)
                     values ('Spend Estate', 'FR', 'canonical', 'verified') returning id),
             w as (insert into public.wines (producer_id, name, wine_type, country_code, status, origin)
                     select id, 'Cuvée Spend', 'red', 'FR', 'canonical', 'verified' from p returning id)
        insert into public.wine_vintages (wine_id, year) select id, 2019 from w returning id")

claim_sql() { echo "select public.claim_ai_spend(test.uid($1), '$H', '$V', 'value')::text"; }
holder() { su "select token from private.ai_spend_claims where household_id = '$H' and vintage_id = '$V' and kind = 'value'"; }
give_back() { as_server "select public.release_ai_spend('$H', '$V', 'value', '$1')"; }
claim_all() {   # $1 requests at one moment, by two members in turn; prints "<granted> <refused> <distinct tokens>"
  local i granted refused tokens
  rm -f "$OUT"/c-*
  gate_close
  for i in $(seq 1 "$1"); do at_barrier "$(claim_sql $((i % 2 + 1)))" >"$OUT/c-$i" & done
  release_barrier "$1"
  wait
  granted=$(cat "$OUT"/c-* | grep -c '"granted": true' || true)
  refused=$(cat "$OUT"/c-* | grep -c '"granted": false' || true)
  tokens=$(cat "$OUT"/c-* | grep -o '"token": "[0-9a-f-]*"' | sort -u | wc -l | tr -d ' ')
  echo "$granted $refused $tokens"
}

# ---- 1. One holder ------------------------------------------------------------------------------------------------
r=$(claim_all 30); [ "$r" = "1 29 1" ] || fail "30 claims at once: '$r' (want 1 granted, 29 refused, 1 token): $(sort "$OUT"/c-* | uniq -c | head -5)"
T1=$(holder)
grep -q "\"token\": \"$T1\"" "$OUT"/c-* || fail "the granted answer does not carry the stored token"
echo "• 30 requests of two members at one moment: 1 holder, 29 told to wait"

# ---- 2. Only its holder gives it back --------------------------------------------------------------------------------
gate_close
for i in $(seq 1 20); do at_barrier "select public.release_ai_spend('$H', '$V', 'value', gen_random_uuid())" >"$OUT/r-$i" & done
release_barrier 20; wait
[ "$(cat "$OUT"/r-* | grep -c '^t$' || true)" = 0 ] || fail "a release with another token succeeded"
[ "$(holder)" = "$T1" ] || fail "the claim changed although nobody used its token"
gate_close
for i in $(seq 1 10); do at_barrier "select public.release_ai_spend('$H', '$V', 'value', '$T1')" >"$OUT/o-$i" & done
release_barrier 10; wait
[ "$(cat "$OUT"/o-* | grep -c '^t$' || true)" = 1 ] || fail "the holder's release, ten times at once, did not succeed exactly once"
[ -z "$(holder)" ] || fail "the claim is still there after its release"
echo "• 20 releases with other tokens: none; the holder's own, ten times at once: given back once"

# ---- 3. Expiry ------------------------------------------------------------------------------------------------------
r=$(claim_all 30); [ "$r" = "1 29 1" ] || fail "after the release: '$r'"
T2=$(holder); [ "$T2" != "$T1" ] || fail "the new claim reuses the old token"
su "update private.ai_spend_claims set expires_at = clock_timestamp() - interval '1 second'" >/dev/null
r=$(claim_all 30); [ "$r" = "1 29 1" ] || fail "taking over an expired claim: '$r'"
T3=$(holder); [ "$T3" != "$T2" ] || fail "the takeover kept the expired holder's token"
[ "$(give_back "$T2")" = f ] || fail "the expired holder's late release succeeded"
[ "$(holder)" = "$T3" ] || fail "the new holder lost its claim to a late release"
echo "• expired: taken over by 1 of 30; the old holder's late release changed nothing"

# ---- 4. A claim that arrives during a release -------------------------------------------------------------------------
gate_close
held 1 "select public.release_ai_spend('$H', '$V', 'value', '$T3')" >"$OUT/h-release" & h=$!
parked "$h"
PGAPPNAME=cellr_second as_server "$(claim_sql 2)" >"$OUT/h-claim" & s2=$!
blocked_or_done "$s2"; waited=$BLOCKED
gate_open
wait "$h" "$s2"
[ "$waited" = 1 ] || fail "a claim during a release was not seen waiting for it"
grep -q '^t$' "$OUT/h-release" || fail "the held release: $(cat "$OUT/h-release")"
grep -q '"granted": true' "$OUT/h-claim" || fail "the claim after the release: $(cat "$OUT/h-claim")"
[ "$(give_back "$(holder)")" = t ] || fail "the claim could not be given back"
echo "• a claim that comes in during a release waits for it and is then granted"

# ---- 5. The whole purchase --------------------------------------------------------------------------------------------
# As the server does it, in separate transactions: claim; with the claim look again; pay; write; give back. A request that is
# refused waits for the claim to be gone, looks, and never writes. "Paying" is a line in a file and a short sleep.
purchase() {
  local answer t
  answer=$(at_barrier "$(claim_sql $(($1 % 2 + 1)))")
  t=$(echo "$answer" | grep -o '"token": "[0-9a-f-]*"' | cut -d'"' -f4 || true)
  if [ -n "$t" ]; then
    if [ "$(su "select count(*) from public.vintage_valuations where vintage_id = '$V'")" = 0 ]; then
      echo paid >>"$OUT/paid"
      sleep 0.3
      su "insert into public.vintage_valuations (household_id, vintage_id, low_cents, high_cents, currency, basis, sources, model)
          values ('$H', '$V', 1000, 2000, 'EUR', 'a shop', '[{\"name\": \"Shop\", \"url\": \"https://shop.example/w\"}]', 'm')" >/dev/null
    fi
    give_back "$t" >/dev/null
  else
    for _ in $(seq 1 200); do
      [ "$(as_server "select public.ai_spend_running(test.uid($(($1 % 2 + 1))), '$H', '$V', 'value')")" = t ] || break
      sleep 0.05
    done
    [ "$(su "select count(*) from public.vintage_valuations where vintage_id = '$V'")" = 1 ] || echo "missed" >>"$OUT/missed"
  fi
}
for round in 1 2 3; do
  : >"$OUT/paid"; : >"$OUT/missed"
  su "delete from public.vintage_valuations" >/dev/null
  gate_close
  for i in $(seq 1 20); do purchase "$i" & done
  release_barrier 20; wait
  [ "$(grep -c paid "$OUT/paid" || true)" = 1 ] || fail "round $round: 20 requests paid $(grep -c paid "$OUT/paid" || true) times"
  [ "$(su "select count(*) from public.vintage_valuations")" = 1 ] || fail "round $round: $(su "select count(*) from public.vintage_valuations") rows were written"
  [ ! -s "$OUT/missed" ] || fail "round $round: a request that waited did not find the answer after the claim was gone"
done
[ -z "$(holder)" ] || fail "a purchase left its claim behind"
echo "• 20 whole purchases at once, three times: paid once, one row, and everyone who waited found it"

# ---- 6. Over and over -------------------------------------------------------------------------------------------------
su "with w as (select wine_id from public.wine_vintages where id = '$V'),
         v as (insert into public.wine_vintages (wine_id, year) select wine_id, y from w, generate_series(1990, 1999) y returning id)
    insert into private.ai_spend_claims (household_id, vintage_id, kind, expires_at, token)
    select '$H', id, 'value', clock_timestamp() - interval '2 days', gen_random_uuid() from v" >/dev/null
: >"$OUT/overlap"
worker() {
  local t
  for _ in $(seq 1 12); do
    t=$(as_server "$(claim_sql $(($1 % 2 + 1)))" | grep -o '"token": "[0-9a-f-]*"' | cut -d'"' -f4 || true)
    if [ -n "$t" ]; then
      [ "$(holder)" = "$t" ] || echo overlap >>"$OUT/overlap"
      give_back "$t" >>"$OUT/given-$1"
    fi
  done
}
for i in $(seq 1 10); do worker "$i" & done
wait
[ ! -s "$OUT/overlap" ] || fail "two requests held the claim at the same time"
given=$(cat "$OUT"/given-* 2>/dev/null | grep -c '^t$' || true)
[ "$given" -ge 5 ] || fail "the claim was not handed on ($given times in 120 attempts)"
[ "$(cat "$OUT"/given-* | grep -c '^f$' || true)" = 0 ] || fail "a holder could not give back its own claim"
[ "$(su "select count(*) from private.ai_spend_claims")" = 0 ] || fail "claims were left behind (also the day-old ones the clean-up should remove)"
[ "$(su "select count(*) from pg_stat_database where datname = current_database() and deadlocks > 0")" = 0 ] || fail "a deadlock happened"
echo "• 10 sessions × 12 rounds: never two holders, handed on $given times, nothing left behind, no deadlock"
echo "• a paid AI call has one holder at a time"
