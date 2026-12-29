#!/usr/bin/env bash
# A reading the hourly scan limit refused is given back (Scanner 2.0 rate limit improvement), under real
# concurrency: separate database sessions at the same moment, committing for real.
#
# WHAT RUNS HERE. The database functions are the real ones (scan_session_note, scan_session_record, migration
# 20261210000060). The app's part (apps/web/src/server/scan-sessions/service.ts `reading`) is one transaction to
# note the reading, the scan, then one transaction to settle it: "model" when the model read it, "void" when the
# hourly limit refused it (`mark("refused")`, server/scans/service.ts). That sequence is written out again below; the
# TypeScript itself is tested in scan-sessions/service.test.ts and scans/service.test.ts.
#
#   1. One new photo, 20 refused readings at once: none of them is left counted. The photo has no readings and no
#      place in the batch afterwards, the batch has nothing pending, and the photo can still be read 3 times.
#   2. A photo read twice, then 20 refused readings at once: at most one gets past the 3-reading cap at a time (the
#      others are told "too many" while it is in flight), and afterwards the photo still has exactly 2 readings, so
#      its third real reading is allowed and a fourth is not.
#  2b. A photo read once with its answer kept, then 20 refused readings at once: the answer, its photo and its one
#      reading stay.
#   3. Twenty mixed readings of one photo at once, half read by the model and half refused: never more than 3
#      readings counted, every counted one is a model call, nothing pending, the batch's checks hold.
# Every request's answer is checked (only "ok" or "too_many", at least one let through, every settle taken), so no
# step can pass without having done anything.
#   4. Abuse stays bounded: refusals cost the batch nothing, and the 30-photo place limit and the 3-reading cap
#      still hold for readings that were really made.
# Uses a throwaway Postgres like scripts/db-test.sh.   bash scripts/db-scan-refusal-concurrency.sh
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
# One call of the server (service role), one transaction, like one PostgREST call. Prints the answer, or ERROR and
# the message: an error is never swallowed, every caller checks what came back.
svc() {
  psql "$PGURL" -X -qtA -v ON_ERROR_STOP=1 -c "begin; select test.as_service(); $1; commit;" 2>&1 |
    grep -v '^$' | tail -1 || true
}

start_temp_cluster 25493
apply_schema "$ROOT" >/dev/null 2>&1
psql "$PGURL" -X -q -v ON_ERROR_STOP=1 -f "$ROOT/supabase/tests/_framework.sql" >/dev/null 2>&1
su "select test.mk_users(1)" >/dev/null
H=$(psql "$PGURL" -X -qtA -c "begin; select test.as_user(1); select public.create_household('Refusals'); commit;" | tail -1)
U=$(su "select test.uid(1)")
S=$(svc "select public.scan_session_start('$H', '$U', 'open', 0)->>'id'")
[[ "$S" =~ ^[0-9a-f-]{36}$ ]] || fail "no batch started: $S"

note() { svc "select public.scan_session_note('$S', '$H', '$U', '$1')"; }
record() { svc "select public.scan_session_record('$S', '$H', '$U', '$1', '$2')"; }
# One request of the scanner: note, (the scan), settle.
settle() {   # $1 photo · $2 model|void · $3 answer from note
  local n=$3 r
  if [ "$n" = "ok" ]; then
    r=$(record "$1" "$2")
    # A settle that did not take (false, or an error such as a broken check) fails the run.
    [ "$r" = "t" ] || { echo "settle-failed:$r"; return; }
  fi
  echo "$n"
}
request() { settle "$1" "$2" "$(note "$1")"; }
# Every answer of a step is "ok" or "too_many", and at least `$2` of them are "ok".
answers_ok() {   # $1 glob of answer files · $2 minimum ok
  local bad n
  bad=$(cat $1 | grep -vx -e ok -e too_many || true)
  [ -z "$bad" ] || fail "unexpected answers: $(echo "$bad" | sort | uniq -c | tr -s ' ' | tr '\n' ',')"
  n=$(cat $1 | grep -cx ok || true)
  [ "$n" -ge "$2" ] || fail "only $n requests were let through (expected at least $2)"
}
readings() { su "select coalesce((select readings from private.scan_session_items where session_id = '$S' and item = '$1'), 0)"; }
batch() { su "select photo_count || ' ' || readings || ' ' || pending || ' ' || model_calls from private.scan_sessions where id = '$S'"; }

# ---- 1 ----------------------------------------------------------------------------------------------------------
P1=$(su "select gen_random_uuid()")
for i in $(seq 1 20); do request "$P1" void >"$OUT/1-$i" & done
wait
answers_ok "$OUT/1-*" 1
[ "$(readings "$P1")" = 0 ] || fail "1: a refused reading was left counted ($(readings "$P1"))"
[ "$(batch)" = "0 0 0 0" ] || fail "1: the batch kept something of the refusals ($(batch))"
for i in 1 2 3; do [ "$(request "$P1" model)" = ok ] || fail "1: real reading $i refused after the refusals"; done
[ "$(request "$P1" model)" = too_many ] || fail "1: a fourth real reading was allowed"
ok "1. 20 refused readings at once leave nothing counted; the photo is still read 3 times, not 4"

# ---- 2 ----------------------------------------------------------------------------------------------------------
P2=$(su "select gen_random_uuid()")
request "$P2" model >/dev/null
request "$P2" model >/dev/null
for i in $(seq 1 20); do request "$P2" void >"$OUT/2-$i" & done
wait
answers=$(cat "$OUT"/2-* | sort | uniq -c | tr -s ' ' | tr '\n' ',')
answers_ok "$OUT/2-*" 1
[ "$(readings "$P2")" = 2 ] || fail "2: the photo's readings changed ($(readings "$P2")): $answers"
[ "$(request "$P2" model)" = ok ] || fail "2: the third real reading was refused"
[ "$(request "$P2" model)" = too_many ] || fail "2: a fourth real reading was allowed"
ok "2. a photo read twice keeps 2 readings after 20 refusals at once ($answers); its 3rd real one is allowed, not a 4th"

# ---- 3 ----------------------------------------------------------------------------------------------------------
concurrent_models=0
for round in $(seq 1 10); do
  P3=$(su "select gen_random_uuid()")
  before=$(su "select model_calls from private.scan_sessions where id = '$S'")
  # Put one of each kind in flight first. Otherwise refusals can take all three slots and
  # every model request can legitimately get too_many before the first refusal settles.
  for kind in model void; do
    [ "$(note "$P3")" = ok ] || fail "3: round $round: could not start $kind"
  done
  for i in $(seq 1 9); do
    request "$P3" model >"$OUT/3-model-$i" &
    request "$P3" void >"$OUT/3-void-$i" &
  done
  settle "$P3" model ok >"$OUT/3-model-0" &
  settle "$P3" void ok >"$OUT/3-void-0" &
  wait
  answers_ok "$OUT/3-model-*" 1
  answers_ok "$OUT/3-void-*" 1
  accepted=$(cat "$OUT"/3-model-* | grep -cx ok)
  # Exclude the model already in flight (3-model-0). A refusal can hold the last slot
  # while every concurrent model gets too_many, even in all ten rounds.
  concurrent_models=$((concurrent_models + accepted - 1))
  [ "$(cat "$OUT"/3-* | wc -l)" -eq 20 ] || fail "3: round $round: missing answers"
  n=$(readings "$P3")
  made=$(( $(su "select model_calls from private.scan_sessions where id = '$S'") - before ))
  [ "$n" -le 3 ] || fail "3: round $round: $n readings counted"
  [ "$made" = "$accepted" ] || fail "3: round $round: $accepted model requests succeeded but $made calls recorded"
  [ "$n" = "$made" ] || fail "3: round $round: $n readings counted but $made model calls made"
  [ "$(su "select pending from private.scan_sessions where id = '$S'")" = 0 ] || fail "3: round $round: readings left pending"
  rm -f "$OUT"/3-*
done
ok "3. 10 rounds of 20 mixed readings at once: $concurrent_models of 90 concurrent model requests accepted, never more than 3 counted per round, each counted one a model call, nothing pending"

# ---- 2b: a photo with a stored answer keeps it ----------------------------------------------------------------
# A photo read once, its answer kept with the reading, then 20 refused readings at once: the answer and its photo stay.
IMG=$(su "insert into public.bottle_images (household_id, side, original_path) values ('$H', 'front', '$H/refusal.jpg') returning id" 2>/dev/null || true)
if [[ "$IMG" =~ ^[0-9a-f-]{36}$ ]]; then
  P5=$(su "select gen_random_uuid()")
  [ "$(note "$P5")" = ok ] || fail "2b: no reading"
  [ "$(svc "select public.scan_session_record('$S', '$H', '$U', '$P5', 'model', '$IMG', '{\"outcome\":\"new\"}'::jsonb)")" = t ] ||
    fail "2b: the answer was not kept"
  for i in $(seq 1 20); do request "$P5" void >"$OUT/5-$i" & done
  wait
  answers_ok "$OUT/5-*" 1
  kept=$(su "select readings || ' ' || (image_id = '$IMG') || ' ' || (result->>'outcome') from private.scan_session_items where session_id = '$S' and item = '$P5'")
  [ "$kept" = "1 true new" ] || fail "2b: the stored answer changed after refusals ($kept)"
  ok "2b. a photo's stored answer and its one reading survive 20 refusals at once"
else
  fail "2b: could not make a stored photo for the test ($IMG)"
fi

# ---- 4 ----------------------------------------------------------------------------------------------------------
# Fill the batch to its 30 places with photos really read, then a refused new photo: it is refused a place like any
# 31st photo (the limit holds), and refusals of photos already in it change nothing.
have=$(su "select photo_count from private.scan_sessions where id = '$S'")
for i in $(seq $((have + 1)) 30); do request "$(su "select gen_random_uuid()")" model >/dev/null; done
[ "$(note "$(su "select gen_random_uuid()")")" = full ] || fail "4: a 31st photo got a place"
P4=$(su "select item from private.scan_session_items where session_id = '$S' and readings = 1 limit 1")
for i in $(seq 1 10); do request "$P4" void >/dev/null & done
wait
[ "$(readings "$P4")" = 1 ] || fail "4: refusals changed a photo already read"
[ "$(su "select photo_count from private.scan_sessions where id = '$S'")" = 30 ] || fail "4: the batch's places changed"
su "select 1 from private.scan_sessions where id = '$S' and readings between photo_count and photo_count * 3
      and model_calls + cache_hits + text_hits + pending <= readings" | grep -qx 1 || fail "4: the batch's checks do not hold"
ok "4. the 30-place limit and the 3-reading cap hold; refusals of photos in the batch change nothing"
echo "• all refusal concurrency checks passed ($(batch | awk '{print $1" photos, "$2" readings, "$4" model calls"}'))"
