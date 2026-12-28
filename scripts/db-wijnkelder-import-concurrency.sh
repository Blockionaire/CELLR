#!/usr/bin/env bash
# A Wijnkelder backup comes over once (20270110000091) under real concurrency: separate database sessions at the same
# moment, as signed-in members, committing for real. What is in the household is counted after every step.
#   1. One request sent 12 times at once (a double tap, retries that cross): one adds, 11 get its answer.
#   2. One file from 12 phones of two members at once, each with its own key: one adds, 11 are told about it.
#   3. All 12 saw that import and choose "again" at once: one more adds, 11 are shown the new one first.
#   4. A session that dies in the middle of an import: nothing of it is left, the key is free, the next try adds.
#   5. While an import is being written, a look says so and does not wait; after it, the look finds it.
#   6. Different files at once, into two households: all of them in, no deadlock.
#   7. A member who waits behind an import and is taken out of the household meanwhile: told nothing, claims nothing.
# Uses a throwaway Postgres like scripts/db-test.sh; never point it anywhere else.
#   bash scripts/db-wijnkelder-import-concurrency.sh
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
# shellcheck source=lib/temp-cluster.sh
source "$ROOT/scripts/lib/temp-cluster.sh"
# shellcheck source=lib/session-order.sh
source "$ROOT/scripts/lib/session-order.sh"
OUT="$(mktemp -d)"
cleanup() { stop_temp_cluster; rm -rf "$OUT"; }
trap cleanup EXIT
fail() { echo "✗ $1" >&2; exit 1; }   # stderr: also seen from inside $(…)

su() { psql "$PGURL" -X -qtA -v ON_ERROR_STOP=1 -c "$1"; }
as() { psql "$PGURL" -X -qtA -v ON_ERROR_STOP=1 -c "begin; select test.as_user($1); $2; commit;" 2>&1 | grep -v '^$' || true; }
# One member's call that first waits at the barrier (the gate of scripts/lib/session-order.sh): one transaction.
at_barrier() { psql "$PGURL" -X -qtA -c "begin; select pg_advisory_xact_lock_shared($SESSION_GATE_KEY); select test.as_user($1); $2; commit;" 2>&1 | grep -v '^$' || true; }
release_barrier() {   # $1 = how many calls must be waiting before the barrier opens
  local i
  for i in $(seq 1 1500); do
    [ "$(_count "select count(*) from pg_locks where locktype = 'advisory' and objid = $SESSION_GATE_KEY and not granted")" -ge "$1" ] && { gate_open; return 0; }
    sleep 0.02
  done
  fail "the barrier: $1 calls did not reach it within 30 s"
}
uuid() { su "select gen_random_uuid()"; }

start_temp_cluster 25486
apply_schema "$ROOT" >/dev/null 2>&1 || fail "the schema did not apply"
psql "$PGURL" -X -q -v ON_ERROR_STOP=1 -f "$ROOT/supabase/tests/_framework.sql" >/dev/null 2>&1
su "select test.mk_users(2)" >/dev/null
H=$(su "insert into public.households (name, created_by) values ('Import', test.uid(1)) returning id")
H2=$(su "insert into public.households (name, created_by) values ('Import 2', test.uid(1)) returning id")
su "insert into public.household_members (household_id, user_id, role)
    select h, test.uid(n), case n when 1 then 'owner' else 'member' end::public.household_role
      from generate_series(1, 2) n, unnest(array['$H', '$H2']::uuid[]) h
    on conflict do nothing" >/dev/null
V=$(su "with p as (insert into public.producers (name, country_code, status, origin)
                     values ('Import Estate', 'FR', 'canonical', 'verified') returning id),
             w as (insert into public.wines (producer_id, name, wine_type, country_code, status, origin)
                     select id, 'Cuvée Import', 'red', 'FR', 'canonical', 'verified' from p returning id)
        insert into public.wine_vintages (wine_id, year) select id, 2019 from w returning id")

# A plan of 1 place, 6 bottles in it, 1 opened one with its tasting; the place is named after $1.
plan() {
  echo "jsonb_build_object('wines', 1, 'favorites', '[]'::jsonb, 'wishes', '[]'::jsonb, 'values', '[]'::jsonb,
    'units', jsonb_build_array(jsonb_build_object('label', 'Rek $1', 'kind', 'rack', 'rows', 2, 'cols', 3)),
    'bottles', (select jsonb_agg(jsonb_build_object('vintage_id', '$V', 'unit', 0, 'loc_row', (n - 1) / 3 + 1, 'loc_col', (n - 1) % 3 + 1) order by n)
                  from generate_series(1, 6) n) || jsonb_build_array(jsonb_build_object('vintage_id', '$V', 'opened', true)),
    'tastings', jsonb_build_array(jsonb_build_object('vintage_id', '$V', 'bottle', 6, 'score', 8, 'tasted_at', '2020-05-01')))"
}
hash() { printf '%s' "$1" | sha256sum | cut -d' ' -f1; }
bring() {   # household key file seen place
  local seen=null
  [ -z "$4" ] || seen="'$4'"
  echo "select public.import_wijnkelder_once('$1', '$2', '$(hash "$3")', $seen, $(plan "$5"))::text"
}
there() {   # "<in the cellar>/<opened>/<places>/<tastings>/<imports kept>" of household $1
  su "select concat_ws('/', (select count(*) from public.bottles where household_id = '$1' and status = 'in_cellar'),
                            (select count(*) from public.bottles where household_id = '$1' and status = 'opened'),
                            (select count(*) from public.cellar_locations where household_id = '$1'),
                            (select count(*) from public.tastings where household_id = '$1'),
                            (select count(*) from private.wijnkelder_imports where household_id = '$1' and counts is not null))"
}
said() { cat "$OUT"/$1-* | grep -c "\"status\": \"$2\"" || true; }
sound() {   # after every step: no claim without its answer
  [ "$(su "select count(*) from private.wijnkelder_imports where counts is null")" = 0 ] || fail "$1: a claim is kept without its answer"
}

# ---- 1. One request, twelve times ----------------------------------------------------------------------------------
K=$(uuid)
gate_close
for i in $(seq 1 12); do at_barrier 1 "$(bring "$H" "$K" one "" A)" >"$OUT/a-$i" & done
release_barrier 12; wait
[ "$(said a added) $(said a replayed)" = "1 11" ] || fail "one request twelve times: $(sort "$OUT"/a-* | uniq -c | head -5)"
[ "$(there "$H")" = 6/1/1/1/1 ] || fail "one request twelve times left $(there "$H")"
sound "step 1"
echo "• one request sent 12 times at once: added once, 11 got the first answer"

# ---- 2. One file, twelve phones --------------------------------------------------------------------------------------
gate_close
for i in $(seq 1 12); do at_barrier $((i % 2 + 1)) "$(bring "$H" "$(uuid)" two "" "B$i")" >"$OUT/b-$i" & done
release_barrier 12; wait
[ "$(said b added) $(said b same_file)" = "1 11" ] || fail "one file from twelve phones: $(cut -c1-200 "$OUT"/b-* | sort | uniq -c | head -5)"
[ "$(there "$H")" = 12/2/2/2/2 ] || fail "one file from twelve phones left $(there "$H")"
sound "step 2"
echo "• one file from 12 phones of two members at once: added once, 11 were told about it"

# ---- 3. Twelve times "again" ----------------------------------------------------------------------------------------
SEEN=$(su "select key from private.wijnkelder_imports where household_id = '$H' and file_hash = '$(hash two)'")
gate_close
for i in $(seq 1 12); do at_barrier $((i % 2 + 1)) "$(bring "$H" "$(uuid)" two "$SEEN" "C$i")" >"$OUT/c-$i" & done
release_barrier 12; wait
[ "$(said c added) $(said c same_file)" = "1 11" ] || fail "twelve times again: $(cut -c1-200 "$OUT"/c-* | sort | uniq -c | head -5)"
[ "$(there "$H")" = 18/3/3/3/3 ] || fail "twelve times again left $(there "$H")"
sound "step 3"
echo "• 12 people choose \"again\" at once after seeing the same import: once more, 11 are shown the new one"

# ---- 4. A session that dies ------------------------------------------------------------------------------------------
K=$(uuid)
gate_close
held 1 "$(bring "$H" "$K" three "" D)" >"$OUT/d-1" & h=$!
parked "$h"
# ---- 5. (while it is held) a look says so, and does not wait
look() { echo "select public.wijnkelder_import_lookup('$H', '$1', null)::text"; }
r=$(as 2 "set local statement_timeout = '5s'; $(look "$K")")
echo "$r" | grep -q '"running": true' || fail "a look during an import: $r"
echo "$r" | grep -q '"key": null' || fail "a look during an import finds it before it is in: $r"
su "select pg_terminate_backend(pid) from pg_stat_activity where application_name = 'cellr_held'" >/dev/null
wait "$h" || true
gate_open
# only now: what a session writes may stay in a buffer until it ends
grep -q '"status": "added"' "$OUT/d-1" || fail "the import that was to die did not run: $(cat "$OUT/d-1")"
[ "$(there "$H")" = 18/3/3/3/3 ] || fail "an import that died left $(there "$H")"
r=$(as 1 "$(look "$K")")
echo "$r" | grep -q '"running": false' && echo "$r" | grep -q '"key": null' || fail "after an import died: $r"
as 1 "$(bring "$H" "$K" three "" D)" >"$OUT/d-2"
grep -q '"status": "added"' "$OUT/d-2" || fail "the next try after a dead import: $(cat "$OUT/d-2")"
[ "$(there "$H")" = 24/4/4/4/4 ] || fail "the next try after a dead import left $(there "$H")"
as 1 "$(look "$K")" | grep -q "\"hash\": \"$(hash three)\"" || fail "the look after an import does not find it"
sound "step 4"
echo "• an import that died left nothing and locked nothing: the next try with its key adds it; a look never waits"

# ---- 6. Different files, two households -------------------------------------------------------------------------------
gate_close
for i in $(seq 1 6); do
  at_barrier $((i % 2 + 1)) "$(bring "$H" "$(uuid)" "four-$i" "" "E$i")" >"$OUT/e-$i" &
  at_barrier $((i % 2 + 1)) "$(bring "$H2" "$(uuid)" "four-$i" "" "E$i")" >"$OUT/e-2$i" &
done
release_barrier 12; wait
[ "$(said e added)" = 12 ] || fail "different files at once: $(cut -c1-200 "$OUT"/e-* | sort | uniq -c | head -5)"
[ "$(there "$H") $(there "$H2")" = "60/10/10/10/10 36/6/6/6/6" ] || fail "different files at once left $(there "$H") and $(there "$H2")"
[ "$(su "select count(*) from pg_stat_database where datname = current_database() and deadlocks > 0")" = 0 ] || fail "a deadlock happened"
sound "step 6"
echo "• 12 different imports into two households at once: all in, no deadlock"
# ---- 7. Taken out of the household while waiting -----------------------------------------------------------------------
# Three calls of member 2 wait behind member 1's import: its own key, its file under another key, and a plan with nothing
# in it, which writes no row that a policy would stop.
K=$(uuid)
EMPTY="jsonb_build_object('wines', 0, 'units', '[]'::jsonb, 'bottles', '[]'::jsonb, 'tastings', '[]'::jsonb,
  'favorites', '[]'::jsonb, 'wishes', '[]'::jsonb, 'values', '[]'::jsonb)"
gate_close
held 1 "$(bring "$H2" "$K" five "" F)" >"$OUT/f-1" & h=$!
parked "$h"
waits() { export PGAPPNAME=cellr_second; as 2 "$1"; }   # always in the background, so the name stays there
waits "$(bring "$H2" "$K" five "" F)" >"$OUT/g-key" & w1=$!
waits "$(bring "$H2" "$(uuid)" five "" F)" >"$OUT/g-file" & w2=$!
waits "select public.import_wijnkelder_once('$H2', '$(uuid)', '$(hash six)', null, $EMPTY)::text" >"$OUT/g-empty" & w3=$!
waiting=0
for i in $(seq 1 600); do
  waiting=$(su "select count(*) from pg_stat_activity where application_name = 'cellr_second' and wait_event_type = 'Lock'")
  [ "$waiting" = 3 ] && break
  sleep 0.05
done
[ "$waiting" = 3 ] || fail "only $waiting of the three calls wait behind the import: $(cat "$OUT"/g-*)"
su "delete from public.household_members where household_id = '$H2' and user_id = test.uid(2)" >/dev/null
gate_open
wait "$h" "$w1" "$w2" "$w3" || true
grep -q '"status": "added"' "$OUT/f-1" || fail "the import they waited for: $(cat "$OUT/f-1")"
for one in key file empty; do
  grep -q not_a_member "$OUT/g-$one" || fail "taken out while waiting ($one) was not refused: $(cat "$OUT/g-$one")"
  ! grep -q '"status"' "$OUT/g-$one" || fail "taken out while waiting ($one) was told of the import: $(cat "$OUT/g-$one")"
done
[ "$(there "$H2")" = 42/7/7/7/7 ] || fail "taken out while waiting left $(there "$H2")"
[ "$(su "select count(*) from private.wijnkelder_imports where household_id = '$H2' and imported_by = test.uid(2) and file_hash = '$(hash six)'")" = 0 ] \
  || fail "someone taken out while waiting used up one of the household's imports"
sound "step 7"
echo "• a member taken out of the household while waiting behind an import is refused, told nothing and claims nothing"
echo "• a backup comes over once"
