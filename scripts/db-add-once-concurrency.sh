#!/usr/bin/env bash
# Adding bottles exactly once (Scanner 2.0, migration 20261210000060) under real concurrency: separate database
# sessions at the same moment, as signed-in members (role `authenticated`, row level security on), committing for
# real. A physical bottle count has to be exactly right, so every step counts the bottles that are really there.
#
# WHAT RUNS HERE. The database functions are the real ones (add_bottles_once, bottle_add_lookup, the triggers and
# unique indexes on bottles). The app's own part of an add (apps/web/src/server/cellar/service.ts `addBottles`: look
# the key up, read which spots are taken, work out the spots, insert, and on "that spot is taken" look again, three
# times at most) is WRITTEN OUT AGAIN below in shell and SQL (`service_add`), one database transaction per step as
# the app makes them. So this proves the database under that sequence of calls; the TypeScript itself is tested in
# apps/web/src/server/cellar/service.test.ts, against a pretend database, with the same scenarios.
#
#   1. One key, 20 sessions at once (no place): the bottles are added once; 1 answers "added", 19 "replayed", all
#      with the same bottles.
#   2. One key, 20 sessions at once through the app's sequence into a rack: once, and every answer names the same
#      bottles, placed and unplaced.
#   3. One key twice for an EXACT spot. CONTROL, the sequence as it was before the fix: the second request looked
#      the key up, the first then took the spot, and the second answers "that spot was just taken" for an add that
#      went through. With the fix (the key is looked up again before saying so): the first answer. Then 20 at once.
#   4. A crash between claiming the key and inserting, and one after inserting but before the commit (the session
#      is killed): nothing is kept, the key is free, a waiting retry of the same key adds the bottles once. While a
#      key is claimed and not committed nobody can read it. Never a key without bottles.
#   5. One key, two different requests (2 bottles, 5 bottles), 10 sessions each at once: one request wins whole,
#      all the others are told what that one added.
#   6. The same key value in two households at once: two adds, neither sees the other.
#   7. More bottles than free spots (5 into 2): 2 placed, 3 without a place, and 10 repeats at once say the same,
#      also after room was made.
#   8. Two people add 3 bottles each into a place with 4 free spots, 25 rounds: always 6 bottles, 4 placed, 2
#      without a place, each answer 3, no spot twice, and each answer true to the bottles themselves.
#   9. Six people add 3 bottles each into 10 free spots at once, each sending the same key again when it is
#      refused (as the scanner does): in the end 18 bottles, 10 placed; a refused request left nothing behind.
#  10. One exact spot asked for by two people at once, 25 rounds: one gets it, the other is refused with a
#      conflict, nothing of the other's is added and its key stays free.
#  11. Two adds whose spots overlap in opposite order (an exact spot first against "the next free ones"), with every
#      row slowed down so they must cross. CONTROL: two plain inserts in those orders deadlock. Through
#      add_bottles_once: no deadlock, one is added and the other is told its spot is taken.
#  12. The bottles were removed since: the key still answers the first add and adds nothing.
#  13. Retention: a key is kept 30 days (the device keeps a batch at most 7 days after it was last touched); the
#      purge deletes only older ones, and only then would the same key add again.
# After every step: every kept key has its answer, and (until step 12 removes some on purpose) every bottle it
# names exists, as many placed as it says.
# Uses a throwaway Postgres like scripts/db-test.sh.   bash scripts/db-add-once-concurrency.sh
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
# shellcheck source=lib/temp-cluster.sh
source "$ROOT/scripts/lib/temp-cluster.sh"
OUT="$(mktemp -d)"
cleanup() { stop_temp_cluster; rm -rf "$OUT"; }
trap cleanup EXIT
fail() { echo "✗ $1"; exit 1; }
TAB=$'\t'

su() { psql "$PGURL" -X -qtA -v ON_ERROR_STOP=1 -c "$1"; }
# One request of a signed-in member: one transaction, as `authenticated`, like one PostgREST call. Never fails the
# script: the answer (or the error) is what is looked at.
as() { psql "$PGURL" -X -qtA -c "begin; select test.as_user($1); $2; commit;" 2>&1 | grep -v '^$' || true; }
uuid() { su "select gen_random_uuid()"; }
sha() { printf '%s' "$1" | sha256sum | cut -c1-64; }

start_temp_cluster 25491
apply_schema "$ROOT" >/dev/null 2>&1
psql "$PGURL" -X -q -v ON_ERROR_STOP=1 -f "$ROOT/supabase/tests/_framework.sql" >/dev/null 2>&1
su "select test.mk_users(3)" >/dev/null
H=$(psql "$PGURL" -X -qtA -c "begin; select test.as_user(1); select public.create_household('Add once'); commit;" | tail -1)
CODE=$(psql "$PGURL" -X -qtA -c "begin; select test.as_user(1); select public.create_invite('$H'); commit;" | tail -1)
as 2 "select public.join_household('$CODE')" >/dev/null
H2=$(psql "$PGURL" -X -qtA -c "begin; select test.as_user(3); select public.create_household('Somewhere else'); commit;" | tail -1)
V=$(su "with p as (insert into public.producers (name, status, origin) values ('Once Estate', 'canonical', 'verified') returning id),
             w as (insert into public.wines (producer_id, name, wine_type, status, origin) select id, 'Cuvée Once', 'red', 'canonical', 'verified' from p returning id)
        insert into public.wine_vintages (wine_id, year) select id, 2019 from w returning id")
C=$(su "insert into public.cellars (household_id, name) values ('$H', 'Cellar') returning id")
rack() { su "insert into public.cellar_locations (cellar_id, household_id, label, grid_rows, grid_cols) values ('$C', '$H', '$1', $2, $3) returning id"; }
fill() {   # $1 place · $2 how many spots to take, from the top-left
  su "insert into public.bottles (household_id, vintage_id, location_id, loc_row, loc_col)
      select '$H', '$V', l.id, r, c from public.cellar_locations l, generate_series(1, l.grid_rows) r, generate_series(1, l.grid_cols) c
       where l.id = '$1' order by r, c limit $2" >/dev/null
}
bottles() { su "select count(*) from public.bottles where household_id = '${2:-$H}' ${1:+and $1}"; }
# A clean start for a step: no bottles, no keys.
empty() { su "delete from public.bottles where household_id in ('$H', '$H2'); delete from private.bottle_add_requests" >/dev/null; }

# ---- The app's sequence for one add (service.ts `addBottles`), one transaction per step ----------------------------
# Every function prints ONE line: "<status><TAB><what>", status added | replayed | mismatch | CONFLICT | ERROR.

# The key, as the app asks before anything else: empty when it is not known.
svc_lookup() {   # user household key hash
  as "$1" "select case when l is null then '' else
             case when l->>'hash' = '$4' then 'replayed' else 'mismatch' end || E'\t' || (l->'result')::text end
             from (select public.bottle_add_lookup('$2', '$3') as l) x"
}
# Which spots, as the person may see the place right now (`occupiedSlots` + the domain's `slotsFor`): the exact spot
# first when one is asked for, then the next free ones shelf by shelf from the top-left; what does not fit gets no
# place. Prints TAKEN when the exact spot is taken, else "<rows as json><TAB><placement numbers as json>".
svc_plan() {   # user vintage place quantity [row col]
  local place="${3:-}" fr="${5:-null}" fc="${6:-null}"
  as "$1" "with l as (select grid_rows, grid_cols from public.cellar_locations where id = nullif('$place', '')::uuid),
     taken as (select loc_row, loc_col from public.bottles
                where location_id = nullif('$place', '')::uuid and status = 'in_cellar' and loc_row is not null and loc_col is not null),
     first as (select $fr::int as rr, $fc::int as cc where $fr::int is not null),
     free as (select rr, cc, row_number() over (order by rr, cc) as n
                from l, generate_series(1, l.grid_rows) rr, generate_series(1, l.grid_cols) cc
               where not exists (select 1 from taken t where t.loc_row = rr and t.loc_col = cc)
                 and not exists (select 1 from first f where f.rr = rr and f.cc = cc)),
     picks as (select 0 as n, rr, cc from first union all select n, rr, cc from free),
     chosen as (select row_number() over (order by n) as i, rr, cc from (select * from picks order by n limit $4) p),
     asked as (select g as i, c.rr, c.cc from generate_series(1, $4) g left join chosen c on c.i = g)
   select case when exists (select 1 from taken t, first f where t.loc_row = f.rr and t.loc_col = f.cc) then 'TAKEN' else
     (select jsonb_agg(jsonb_build_object('vintage_id', '$2', 'location_id', case when rr is not null then nullif('$place', '') end,
                                          'loc_row', rr, 'loc_col', cc) order by i) from asked)::text
     || E'\t' ||
     (jsonb_build_object('placed', (select count(*) from chosen), 'unplaced', $4 - (select count(*) from chosen))
      || case when $fr::int is not null then jsonb_build_object('firstRow', $fr::int, 'firstCol', $fc::int) else '{}'::jsonb end)::text end"
}
svc_insert() {   # user household key hash rows summary
  as "$1" "select (r->>'status') || E'\t' || (r->'result')::text
             from public.add_bottles_once('$2', '$3', '$4', '$5'::jsonb, '$6'::jsonb) r"
}
# From working out the spots onwards. RELOOKUP=0 is the sequence as it was before the fix (step 3's control).
svc_place() {   # user household key hash vintage place quantity [row col]
  local u="$1" h="$2" key="$3" hash="$4" v="$5" place="$6" qty="$7" fr="${8:-}" fc="${9:-}" plan out found attempt
  for attempt in 1 2 3; do
    plan=$(svc_plan "$u" "$v" "$place" "$qty" ${fr:+"$fr" "$fc"})
    if [ "$plan" = TAKEN ]; then
      if [ "${RELOOKUP:-1}" = 1 ]; then
        found=$(svc_lookup "$u" "$h" "$key" "$hash")
        if [ -n "$found" ]; then echo "$found"; return 0; fi
      fi
      echo "CONFLICT${TAB}that spot was just taken"; return 0
    fi
    case "$plan" in "["*"$TAB"*) ;; *) echo "ERROR${TAB}no plan: $plan"; return 0 ;; esac
    out=$(svc_insert "$u" "$h" "$key" "$hash" "${plan%%"$TAB"*}" "${plan#*"$TAB"}")
    case "$out" in
      *"duplicate key"*) echo x >>"$OUT/looked-again"; [ "$attempt" -lt 3 ] && continue; echo "CONFLICT${TAB}three tries, every time a spot was just taken"; return 0 ;;
      *ERROR*) echo "ERROR${TAB}$(echo "$out" | head -1)"; return 0 ;;
      *) echo "$out"; return 0 ;;
    esac
  done
}
service_add() {   # user household key hash vintage place quantity [row col]
  local found
  found=$(svc_lookup "$1" "$2" "$3" "$4")
  if [ -n "$found" ]; then echo "$found"; return 0; fi
  svc_place "$@"
}
# How many of the answers in $1* have status $2.
count() { cat "$OUT"/"$1"* 2>/dev/null | grep -c "^$2$TAB" || true; }
# The different answers (bottle ids, placed, unplaced) among the successful ones in $1*.
answers() { cat "$OUT"/"$1"* | grep -E "^(added|replayed|mismatch)$TAB" | cut -f2 | sort -u | wc -l | tr -d ' '; }
errors() { cat "$OUT"/"$1"* 2>/dev/null | grep -c "ERROR" || true; }
# Every kept key has its answer; and (unless told the bottles may be gone) the bottles it names are all there, as many
# of them as it says, and as many on a spot as it says.
honest() {
  [ "$(su "select count(*) from private.bottle_add_requests where result is null")" = 0 ] || fail "$1: a key is kept without its answer"
  [ "${2:-}" = removed ] && return 0
  local bad
  bad=$(su "select count(*) from private.bottle_add_requests r
             where jsonb_array_length(r.result->'bottleIds') <> (r.result->>'placed')::int + (r.result->>'unplaced')::int
                or (select count(*) from public.bottles b where b.household_id = r.household_id
                      and b.id in (select x::uuid from jsonb_array_elements_text(r.result->'bottleIds') x))
                   <> jsonb_array_length(r.result->'bottleIds')
                or (select count(*) from public.bottles b where b.location_id is not null
                      and b.id in (select x::uuid from jsonb_array_elements_text(r.result->'bottleIds') x))
                   <> (r.result->>'placed')::int")
  [ "$bad" = 0 ] || fail "$1: $bad kept answers do not match the bottles that are there"
  [ "$(su "select count(*) from (select 1 from public.bottles where status = 'in_cellar' and location_id is not null
                                 group by location_id, loc_row, loc_col having count(*) > 1) d")" = 0 ] || fail "$1: a spot is taken twice"
}
two_unplaced="[{\"vintage_id\":\"$V\"},{\"vintage_id\":\"$V\"}]"

# ---- 1. One key, 20 sessions, no place ------------------------------------------------------------------------------
K=$(uuid); HASH=$(sha one)
for i in $(seq 1 20); do svc_insert $((i % 2 + 1)) "$H" "$K" "$HASH" "$two_unplaced" '{"placed":0,"unplaced":2}' >"$OUT/s1-$i" & done; wait
[ "$(count s1- added)" = 1 ] || fail "20 sessions with one key: $(count s1- added) added (expected exactly 1)"
[ "$(count s1- replayed)" = 19 ] || fail "20 sessions with one key: $(count s1- replayed) replayed (expected 19): $(cat "$OUT"/s1-* | sort | uniq -c | head -5)"
[ "$(answers s1-)" = 1 ] || fail "20 sessions with one key did not all get the same answer"
[ "$(bottles)" = 2 ] || fail "20 sessions with one key for 2 bottles left $(bottles) bottles"
honest "step 1"
echo "• one key, 20 sessions at once: 2 bottles added once; 1 added, 19 replayed, one and the same answer"

# ---- 2. One key, 20 sessions, the app's sequence into a rack -------------------------------------------------------
empty; R=$(rack 'Rack 2' 3 4); K=$(uuid); HASH=$(sha two)
for i in $(seq 1 20); do service_add $((i % 2 + 1)) "$H" "$K" "$HASH" "$V" "$R" 3 >"$OUT/s2-$i" & done; wait
[ "$(count s2- added)" = 1 ] || fail "one key into a rack: $(count s2- added) added (expected 1): $(cat "$OUT"/s2-* | sort | uniq -c | head -5)"
[ "$(count s2- replayed)" = 19 ] || fail "one key into a rack: $(count s2- replayed) replayed (expected 19): $(cat "$OUT"/s2-* | sort | uniq -c | head -5)"
[ "$(answers s2-)" = 1 ] || fail "one key into a rack: not everybody got the same answer"
[ "$(bottles "location_id = '$R'")" = 3 ] && [ "$(bottles)" = 3 ] || fail "one key for 3 bottles into a rack left $(bottles) bottles"
honest "step 2"
echo "• one key, 20 sessions through the app's sequence into a rack: 3 bottles placed once, one and the same answer"

# ---- 3. One key twice for an exact spot ---------------------------------------------------------------------------
empty; R=$(rack 'Rack 3' 3 4)
# control: the second request has looked the key up; the first goes through; the second goes on WITHOUT looking again
K=$(uuid); HASH=$(sha three)
[ -z "$(svc_lookup 2 "$H" "$K" "$HASH")" ] || fail "a key nobody used is known"
first=$(service_add 1 "$H" "$K" "$HASH" "$V" "$R" 2 2 3)
[ "${first%%"$TAB"*}" = added ] || fail "an exact spot in an empty rack was not given: $first"
late=$(RELOOKUP=0 svc_place 2 "$H" "$K" "$HASH" "$V" "$R" 2 2 3)
[ "${late%%"$TAB"*}" = CONFLICT ] || fail "control: the sequence as it was did not show the defect ($late), so the check below proves nothing"
echo "• control (the sequence as it was): the same key again, crossing its first try on an exact spot, is told 'that spot was just taken' although its bottles are in"
late=$(svc_place 2 "$H" "$K" "$HASH" "$V" "$R" 2 2 3)
[ "$late" = "replayed${TAB}${first#*"$TAB"}" ] || fail "the same key crossing its first try on an exact spot did not get the first answer: $late"
[ "$(bottles)" = 2 ] || fail "the crossed retry changed the bottles: $(bottles)"
empty; K=$(uuid)
for i in $(seq 1 20); do service_add $((i % 2 + 1)) "$H" "$K" "$HASH" "$V" "$R" 2 2 3 >"$OUT/s3-$i" & done; wait
[ "$(count s3- added)" = 1 ] && [ "$(count s3- replayed)" = 19 ] && [ "$(answers s3-)" = 1 ] \
  || fail "one key, 20 sessions, an exact spot: $(cat "$OUT"/s3-* | cut -f1 | sort | uniq -c | tr '\n' ' ')"
[ "$(bottles "location_id = '$R' and loc_row = 2 and loc_col = 3")" = 1 ] && [ "$(bottles)" = 2 ] || fail "one key for an exact spot left $(bottles) bottles"
honest "step 3"
echo "• with the key looked up again: the first answer; and 20 sessions at once with one key for one exact spot: 1 added, 19 replayed, nobody refused"

# ---- 4. A crash between claim and insert, and between insert and commit ---------------------------------------------
empty; K=$(uuid); HASH=$(sha four)
kill_marked() { su "select count(pg_terminate_backend(pid)) from pg_stat_activity where query like '%$1%' and pid <> pg_backend_pid()" >/dev/null; }
crash() {   # $1 label · $2 what the session did before it died
  psql "$PGURL" -X -qtA -c "begin; select test.as_user(1); $2; select pg_sleep(60) /* crash-$1 */;" >/dev/null 2>&1 &
  for _ in $(seq 1 50); do [ "$(su "select count(*) from pg_stat_activity where query like '%crash-$1%' and wait_event = 'PgSleep'")" = 1 ] && break; sleep 0.1; done
  [ -z "$(svc_lookup 2 "$H" "$K" "$HASH")" ] || fail "$1: a key that is claimed but not committed can be read"
  svc_insert 2 "$H" "$K" "$HASH" "$two_unplaced" '{"placed":0,"unplaced":2}' >"$OUT/s4-$1" &   # the retry: it has to wait
  sleep 0.5
  [ ! -s "$OUT/s4-$1" ] || fail "$1: the retry did not wait for the request that holds the key: $(cat "$OUT/s4-$1")"
  [ "$(bottles)" = "$3" ] || fail "$1: bottles of a request that never committed are visible"
  kill_marked "crash-$1"; wait
  [ "$(count "s4-$1" added)" = 1 ] || fail "$1: after the crash the retry did not add: $(cat "$OUT/s4-$1")"
}
crash claim "select private.bottle_add_claim('$H', '$K', '$HASH')" 0
[ "$(bottles)" = 2 ] || fail "after a crash between claim and insert, the retry left $(bottles) bottles (expected 2)"
K=$(uuid)
crash insert "select public.add_bottles_once('$H', '$K', '$HASH', '$two_unplaced'::jsonb, '{\"placed\":0,\"unplaced\":2}'::jsonb)" 2
[ "$(bottles)" = 4 ] || fail "after a crash between insert and commit, the retry left $(bottles) bottles (expected 4: 2 from before, 2 now)"
[ "$(su "select count(*) from private.bottle_add_requests where household_id = '$H' and key = '$K'")" = 1 ] || fail "the key of the retry is not kept"
honest "step 4"
echo "• a session killed after claiming the key, and one killed after inserting but before the commit: nothing kept, nothing readable meanwhile, the waiting retry added the bottles once"

# ---- 5. One key, two different requests ---------------------------------------------------------------------------
empty; K=$(uuid); HA=$(sha five-a); HB=$(sha five-b)
five="[$(printf "{\"vintage_id\":\"$V\"},%.0s" 1 2 3 4){\"vintage_id\":\"$V\"}]"
for i in $(seq 1 10); do
  svc_insert 1 "$H" "$K" "$HA" "$two_unplaced" '{"placed":0,"unplaced":2}' >"$OUT/s5a-$i" &
  svc_insert 2 "$H" "$K" "$HB" "$five" '{"placed":0,"unplaced":5}' >"$OUT/s5b-$i" &
done; wait
[ "$(count s5 added)" = 1 ] || fail "one key, two requests: $(count s5 added) added"
[ "$(answers s5)" = 1 ] || fail "one key, two requests: more than one answer"
[ "$(count s5 replayed)" = 9 ] && [ "$(count s5 mismatch)" = 10 ] || fail "one key, two requests: $(count s5 replayed) replayed and $(count s5 mismatch) mismatch (expected 9 and 10)"
if [ "$(count s5a- added)" = 1 ]; then want=2; else want=5; fi
[ "$(bottles)" = "$want" ] || fail "one key, two requests: $(bottles) bottles, but the request that won asked for $want"
honest "step 5"
echo "• one key, a request for 2 and one for 5 bottles, 10 sessions each: one request won whole ($want bottles), 9 replayed, 10 told it was another request"

# ---- 6. The same key in two households ----------------------------------------------------------------------------
empty; K=$(uuid); HASH=$(sha six)
for i in $(seq 1 5); do
  svc_insert 1 "$H" "$K" "$HASH" "$two_unplaced" '{"placed":0,"unplaced":2}' >"$OUT/s6a-$i" &
  svc_insert 3 "$H2" "$K" "$HASH" "[{\"vintage_id\":\"$V\"}]" '{"placed":0,"unplaced":1}' >"$OUT/s6b-$i" &
done; wait
[ "$(count s6a- added)" = 1 ] && [ "$(count s6b- added)" = 1 ] || fail "the same key in two households: not one add in each"
[ "$(bottles)" = 2 ] && [ "$(bottles '' "$H2")" = 1 ] || fail "the same key in two households: $(bottles) and $(bottles '' "$H2") bottles (expected 2 and 1)"
[ "$(answers s6a-)" = 1 ] && [ "$(answers s6b-)" = 1 ] && [ "$(cat "$OUT"/s6a-* "$OUT"/s6b-* | cut -f2 | sort -u | wc -l | tr -d ' ')" = 2 ] \
  || fail "the same key in two households: an answer crossed over"
grep -q "42501\|not_a_member" <<<"$(svc_insert 3 "$H" "$(uuid)" "$HASH" "$two_unplaced" '{"placed":0,"unplaced":2}')$(as 3 "select public.bottle_add_lookup('$H', '$K')")" \
  || fail "a stranger can add to, or look up a key of, another household"
honest "step 6"
echo "• the same key value in two households at once: one add in each, neither sees the other's answer"

# ---- 7. More bottles than free spots ------------------------------------------------------------------------------
empty; R=$(rack 'Rack 7' 2 3); fill "$R" 4; K=$(uuid); HASH=$(sha seven)
first=$(service_add 1 "$H" "$K" "$HASH" "$V" "$R" 5)
grep -q '"placed": 2' <<<"$first" && grep -q '"unplaced": 3' <<<"$first" && [ "${first%%"$TAB"*}" = added ] || fail "5 bottles into 2 free spots: $first"
su "delete from public.bottles where id in (select id from public.bottles where location_id = '$R' and loc_row = 1)" >/dev/null   # room is made
for i in $(seq 1 10); do service_add $((i % 2 + 1)) "$H" "$K" "$HASH" "$V" "$R" 5 >"$OUT/s7-$i" & done; wait
[ "$(count s7- replayed)" = 10 ] && [ "$(cat "$OUT"/s7-* | cut -f2 | sort -u)" = "${first#*"$TAB"}" ] || fail "repeats of an add that did not fit do not say what the first said"
[ "$(bottles "location_id is null")" = 3 ] && [ "$(bottles "location_id = '$R'")" = 3 ] || fail "repeats of an add that did not fit moved or added bottles"
honest "step 7"
echo "• 5 bottles into 2 free spots: 2 placed, 3 without a place; 10 repeats at once, after room was made, all say the same and add nothing"

# ---- 8. Two people, 3 bottles each, 4 free spots ------------------------------------------------------------------
HASH=$(sha eight); : >"$OUT/looked-again"
for round in $(seq 1 25); do
  empty
  R=$(rack "Rack 8-$round" 2 5); fill "$R" 6
  service_add 1 "$H" "$(uuid)" "$HASH" "$V" "$R" 3 >"$OUT/s8-$round-a" &
  service_add 2 "$H" "$(uuid)" "$HASH" "$V" "$R" 3 >"$OUT/s8-$round-b" &
  wait
  [ "$(count "s8-$round-" added)" = 2 ] || fail "round $round: two people, 3 bottles each: $(cat "$OUT"/s8-$round-* | tr '\n' ' ')"
  [ "$(bottles)" = 12 ] || fail "round $round: $(($(bottles) - 6)) bottles added by two adds of 3"
  [ "$(bottles "location_id = '$R'")" = 10 ] || fail "round $round: $(bottles "location_id = '$R'") of 10 spots taken"
  [ "$(bottles "location_id is null")" = 2 ] || fail "round $round: $(bottles "location_id is null") bottles without a place (expected 2)"
  honest "step 8, round $round"
  [ "$(cat "$OUT"/s8-$round-* | grep -c '"placed": [31],')" = 2 ] && grep -q '"placed": 3' "$OUT"/s8-$round-* && grep -q '"placed": 1' "$OUT"/s8-$round-* \
    || fail "round $round: expected one answer with 3 placed and one with 1 placed: $(cat "$OUT"/s8-$round-* | tr '\n' ' ')"
done
crossed=$(wc -l <"$OUT/looked-again" | tr -d ' ')
[ "$crossed" -ge 1 ] || fail "in 25 rounds the two adds never crossed (one was always in before the other looked): nothing was tested"
echo "• two people, 3 bottles each, 4 free spots, 25 rounds: always 6 bottles, 4 placed and 2 without a place, no spot twice, every answer true to its bottles ($crossed times a spot was taken in between and the app's sequence looked again)"

# ---- 9. Six people, 3 bottles each, 10 free spots, sending again when refused ------------------------------------
empty
R=$(rack 'Rack 9' 3 4); fill "$R" 2; HASH=$(sha nine)
person() {   # the scanner: the same key again until it is in (an add that was refused left nothing behind)
  local key out try
  key=$(uuid)
  for try in $(seq 1 10); do
    out=$(service_add "$1" "$H" "$key" "$HASH" "$V" "$R" 3)
    echo "$out" >>"$OUT/s9-$2"
    case "$out" in added*|replayed*) return 0 ;; esac
  done
}
for i in $(seq 1 6); do person $((i % 2 + 1)) "$i" & done; wait
[ "$(count s9- added)" = 6 ] || fail "six people: $(count s9- added) of 6 adds got in: $(cat "$OUT"/s9-* | cut -f1 | sort | uniq -c | tr '\n' ' ')"
[ "$(errors s9-)" = 0 ] || fail "six people: an error that is not a conflict: $(cat "$OUT"/s9-* | grep ERROR | head -2)"
[ "$(bottles)" = 20 ] || fail "six people, 3 bottles each: $(($(bottles) - 2)) bottles (expected 18)"
[ "$(bottles "location_id = '$R'")" = 12 ] || fail "six people: $(bottles "location_id = '$R'") of 12 spots taken"
honest "step 9"
echo "• six people, 3 bottles each, 10 free spots, at once: 18 bottles, 10 placed, 8 without a place; $(count s9- CONFLICT) requests were refused (three tries, a spot taken every time), left nothing, and got in when sent again with the same key"

# ---- 10. One exact spot, two people -------------------------------------------------------------------------------
HASH=$(sha ten)
for round in $(seq 1 25); do
  empty
  R=$(rack "Rack 10-$round" 2 3); KA=$(uuid); KB=$(uuid)
  service_add 1 "$H" "$KA" "$HASH" "$V" "$R" 2 1 2 >"$OUT/s10-$round-a" &
  service_add 2 "$H" "$KB" "$HASH" "$V" "$R" 2 1 2 >"$OUT/s10-$round-b" &
  wait
  [ "$(count "s10-$round-" added)" = 1 ] && [ "$(count "s10-$round-" CONFLICT)" = 1 ] || fail "round $round: one exact spot, two people: $(cat "$OUT"/s10-$round-* | tr '\n' ' ')"
  [ "$(bottles)" = 2 ] && [ "$(bottles "location_id = '$R' and loc_row = 1 and loc_col = 2")" = 1 ] || fail "round $round: one exact spot, two people: $(bottles) bottles"
  [ "$(su "select count(*) from private.bottle_add_requests")" = 1 ] || fail "round $round: the refused add kept its key"
  honest "step 10, round $round"
done
echo "• one exact spot asked for by two people at once, 25 rounds: one got it, the other was refused with a conflict, added nothing and kept no key"

# ---- 11. Spots that overlap in opposite order ---------------------------------------------------------------------
empty
su "create function test.slow_row() returns trigger language plpgsql as \$\$ begin perform pg_sleep(0.3); return new; end \$\$;
    create trigger zz_slow_row before insert on public.bottles for each row execute function test.slow_row()" >/dev/null
rows_of() { local out="" s; for s in "$@"; do out="$out{\"vintage_id\":\"$V\",\"location_id\":\"$R\",\"loc_row\":${s%:*},\"loc_col\":${s#*:}},"; done; echo "[${out%,}]"; }
values_of() { local out="" s; for s in "$@"; do out="$out('$H', '$V', '$R', ${s%:*}, ${s#*:}),"; done; echo "${out%,}"; }
R=$(rack 'Rack 11 control' 2 3)
as 1 "insert into public.bottles (household_id, vintage_id, location_id, loc_row, loc_col) values $(values_of 1:3 1:1 1:2)" >"$OUT/s11c-a" &
as 2 "insert into public.bottles (household_id, vintage_id, location_id, loc_row, loc_col) values $(values_of 1:1 1:2 1:3)" >"$OUT/s11c-b" &
wait
grep -q 'deadlock detected' "$OUT"/s11c-* || fail "control: two plain inserts with overlapping spots in opposite order did not deadlock, so the check below proves nothing: $(cat "$OUT"/s11c-* | tr '\n' ' ')"
echo "• control: two plain inserts whose spots overlap in opposite order deadlock (one is aborted by the database after a second)"
empty; R=$(rack 'Rack 11' 2 3); HASH=$(sha eleven)
svc_insert 1 "$H" "$(uuid)" "$HASH" "$(rows_of 1:3 1:1 1:2)" '{"placed":3,"unplaced":0,"firstRow":1,"firstCol":3}' >"$OUT/s11-a" &
svc_insert 2 "$H" "$(uuid)" "$HASH" "$(rows_of 1:1 1:2 1:3)" '{"placed":3,"unplaced":0}' >"$OUT/s11-b" &
wait
! grep -q 'deadlock detected' "$OUT"/s11-a "$OUT"/s11-b || fail "two adds whose spots overlap in opposite order deadlocked: $(cat "$OUT"/s11-a "$OUT"/s11-b | tr '\n' ' ')"
[ "$(count s11- added)" = 1 ] && [ "$(cat "$OUT"/s11-a "$OUT"/s11-b | grep -c 'duplicate key')" = 1 ] || fail "overlapping adds: expected one added and one 'spot taken': $(cat "$OUT"/s11-a "$OUT"/s11-b | tr '\n' ' ')"
[ "$(bottles)" = 3 ] || fail "overlapping adds left $(bottles) bottles (expected the 3 of the one that got in)"
su "drop trigger zz_slow_row on public.bottles; drop function test.slow_row()" >/dev/null
honest "step 11"
echo "• through add_bottles_once the same two adds take their turn: no deadlock, one added, the other told a spot is taken (the app then looks again)"

# ---- 12. The bottles were removed since ---------------------------------------------------------------------------
empty
K=$(uuid); HASH=$(sha twelve)
first=$(service_add 1 "$H" "$K" "$HASH" "$V" "" 2)
[ "${first%%"$TAB"*}" = added ] || fail "an add without a place: $first"
as 1 "delete from public.bottles where household_id = '$H'" >/dev/null
[ "$(bottles)" = 0 ] || fail "the bottles could not be removed"
for i in $(seq 1 6); do service_add $((i % 2 + 1)) "$H" "$K" "$HASH" "$V" "" 2 >"$OUT/s12-$i" & done; wait
[ "$(count s12- replayed)" = 6 ] && [ "$(cat "$OUT"/s12-* | cut -f2 | sort -u)" = "${first#*"$TAB"}" ] || fail "after its bottles were removed a key did not answer its first add: $(cat "$OUT"/s12-* | head -2)"
[ "$(bottles)" = 0 ] || fail "a key whose bottles were removed added them again"
honest "step 12" removed
echo "• the bottles were removed since: 6 repeats at once answer the first add and add nothing (removed stays removed)"

# ---- 13. Retention ------------------------------------------------------------------------------------------------
K2=$(uuid); service_add 1 "$H" "$K2" "$HASH" "$V" "" 1 >/dev/null
su "update private.bottle_add_requests set created_at = now() - interval '29 days' where key = '$K';
    update private.bottle_add_requests set created_at = now() - interval '8 days' where key = '$K2'" >/dev/null
[ "$(su "select public.scan_sessions_purge()->>'keysDeleted'")" = 0 ] || fail "the purge deleted a key younger than 30 days (the device may still send it again)"
out=$(service_add 1 "$H" "$K" "$HASH" "$V" "" 2); [ "${out%%"$TAB"*}" = replayed ] || fail "a key of 29 days is not known any more: $out"
su "update private.bottle_add_requests set created_at = now() - interval '31 days' where key = '$K'" >/dev/null
[ "$(su "select public.scan_sessions_purge()->>'keysDeleted'")" = 1 ] || fail "the purge did not delete the key older than 30 days"
[ "$(bottles)" = 1 ] || fail "the purge touched a bottle"
echo "• a key is kept 30 days: at 8 and at 29 days it still answers its first add; after 30 the purge deletes it, and no bottle"
echo "• adding bottles once is safe under concurrency"
