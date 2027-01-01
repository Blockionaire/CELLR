#!/usr/bin/env bash
# Correcting who made a wine (migration 0100, public.correct_wine_producer) at the moment something else happens to that
# wine, in separate database sessions that commit for real:
#   a. the correction first, then a merge of that wine into another: the merge waits, and then goes on;
#   b. the merge first: the correction waits, and is told that the wine is not there;
#   c. a paid lookup beginning (0087): the correction waits for its claim, and is refused ("busy");
#   d. the correction first: the lookup's claim waits until the wine has its right maker;
#   e. a price being saved: the correction waits for it and takes it away with the others;
#   f. the correction first: a price saved after it waits, and stands;
#   g. two members with two makers at once: one is corrected, the other is told that it changed ("stale");
#   h. the same wine being entered under the right maker: the correction waits, and is told so ("conflict");
#   i. the own value being saved: the correction waits for it, and keeps the new one;
#   j. 15 rounds of a correction and a merge at once, in no order: each happened whole or not at all;
#   k. a review being published from a tasting of it (0052): the correction waits, and is refused ("reviewed");
#   l. a hidden review being put back by a moderator: the same;
#   m. a review being hidden: the correction waits, goes on, and detaches it with its words;
#   n. the correction first: a moderator who puts the hidden review back waits, and is refused;
#   o. an author publishing their review again from another tasting of it: they lock in the opposite order, so one of
#      the two can be undone, whole: the review is there once, published, and the wine keeps its maker. Once in exactly
#      that order, with a retry of the one that was undone, and 10 rounds in no order.
# Uses a throwaway Postgres like scripts/db-test.sh; never point it anywhere else.
#   bash scripts/db-correct-producer-concurrency.sh
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
# shellcheck source=lib/temp-cluster.sh
source "$ROOT/scripts/lib/temp-cluster.sh"
# shellcheck source=lib/session-order.sh
source "$ROOT/scripts/lib/session-order.sh"
# shellcheck disable=SC2034  # read by held (session-order.sh)
SESSION_ACTOR=as_server
OUT="$(mktemp -d)"
cleanup() { stop_temp_cluster; rm -rf "$OUT"; }
trap cleanup EXIT
fail() { echo "✗ $1" >&2; exit 1; }
ok() { echo "✓ $1"; }

su() { psql "$PGURL" -X -qtA -v ON_ERROR_STOP=1 -c "$1"; }
as_server() { psql "$PGURL" -X -qtA -v ON_ERROR_STOP=1 -c "begin; select test.as_service(); $1; commit;" 2>&1 | grep -v '^$' || true; }

start_temp_cluster 25488
apply_schema "$ROOT" >/dev/null 2>&1 || fail "the schema did not apply"
psql "$PGURL" -X -q -v ON_ERROR_STOP=1 -f "$ROOT/supabase/tests/_framework.sql" >/dev/null 2>&1
su "select test.mk_users(2)" >/dev/null
su "create function test.as_server(n int) returns void language plpgsql as \$\$ begin perform test.as_service(); end \$\$" >/dev/null
H=$(su "insert into public.households (name, created_by) values ('Makers', test.uid(1)) returning id")
su "insert into public.household_members (household_id, user_id, role)
    select '$H', test.uid(n), case n when 1 then 'owner' else 'member' end::public.household_role from generate_series(1, 2) n
    on conflict do nothing" >/dev/null
producer() { su "insert into public.producers (name, country_code, status, owner_household_id, origin) values ('$1', 'FR', 'provisional', '$H', 'user_entered') returning id"; }
insert_wine() { echo "insert into public.wines (producer_id, name, wine_type, country_code, status, owner_household_id, origin) values ('$1', '$2', 'white', 'FR', 'provisional', '$H', 'user_entered') returning id"; }
wine() {   # $1 = its name: a wine of the wrong maker with one year, a bottle and a price
  local w v
  w="$(su "$(insert_wine "$WRONG" "$1")")"
  v="$(su "insert into public.wine_vintages (wine_id, year) values ('$w', 2019) returning id")"
  su "insert into public.bottles (household_id, vintage_id) values ('$H', '$v'); $(price "$v" 1000)" >/dev/null
  echo "$w"
}
price() { echo "insert into public.vintage_valuations (household_id, vintage_id, low_cents, high_cents, currency) values ('$H', '$1', $2, $2, 'EUR')"; }
year_of() { su "select id from public.wine_vintages where wine_id = '$1'"; }
maker_of() { su "select producer_id from public.wines where id = '$1'"; }
prices_of() { su "select coalesce(string_agg(x.low_cents::text, ',' order by x.low_cents), 'none') from public.vintage_valuations x join public.wine_vintages y on y.id = x.vintage_id where y.wine_id = '$1'"; }
bottles_of() { su "select count(*) from public.bottles b join public.wine_vintages y on y.id = b.vintage_id where y.wine_id = '$1'"; }
correct() { echo "select public.correct_wine_producer(test.uid($1), '$2', '$WRONG', '$3')::text"; }
merge() { echo "select 'moved ' || public.merge_wines_as_user(test.uid($1), '$2', '$3')"; }
claim() { echo "select public.claim_ai_spend(test.uid(1), '$H', '$1', 'value')::text"; }

# order CASE "FIRST" "SECOND": FIRST runs and stops before its commit, SECOND must wait for it, then both finish.
order() {
  local a b
  gate_close
  held 1 "$2" "select 1" >"$OUT/first" &
  a=$!
  parked "$a"
  ( export PGAPPNAME=cellr_second; as_server "$3" >"$OUT/second" ) &
  b=$!
  blocked_or_done "$b"
  [ "$BLOCKED" = 1 ] || { cat "$OUT/first" "$OUT/second"; fail "$1: the second did not wait for the first"; }
  gate_open
  wait "$a" || true
  wait "$b" || true
  if grep -qi error "$OUT/first" "$OUT/second"; then cat "$OUT/first" "$OUT/second"; fail "$1: one of the two failed"; fi
}
says() { grep -qF "\"result\": \"$3\"" "$OUT/$2" || { cat "$OUT/$2"; fail "$1: the correction did not answer \"$3\""; }; }

WRONG="$(producer 'Gewurztraminer')"; RIGHT="$(producer 'Domaine Fictif')"; OTHER="$(producer 'Domaine Autre')"

A_W="$(wine 'Wine A')"; B_W="$(wine 'Right A')"
order a "$(correct 1 "$A_W" "$RIGHT")" "$(merge 2 "$A_W" "$B_W")"
says a first corrected
grep -q '^moved 1$' "$OUT/second" || { cat "$OUT/second"; fail "a: the merge did not move the bottle"; }
[ "$(bottles_of "$B_W")" = 2 ] || fail "a: the wine that stays has $(bottles_of "$B_W") bottles, not 2"
[ "$(maker_of "$B_W")" = "$WRONG" ] || fail "a: the wine that stays changed its maker"
ok "a: a merge during a correction waits for it, and then moves the bottles"

A_W="$(wine 'Wine B')"; B_W="$(wine 'Right B')"
order b "$(merge 2 "$A_W" "$B_W")" "$(correct 1 "$A_W" "$RIGHT")"
says b second not_found
[ "$(bottles_of "$B_W")" = 2 ] || fail "b: the merge did not move the bottle"
ok "b: a correction during a merge waits for it, and the wine is not there any more"

A_W="$(wine 'Wine C')"; V="$(year_of "$A_W")"
order c "$(claim "$V")" "$(correct 1 "$A_W" "$RIGHT")"
says c second busy
[ "$(maker_of "$A_W")" = "$WRONG" ] || fail "c: the maker changed during a paid lookup"
[ "$(prices_of "$A_W")" = 1000 ] || fail "c: the price is gone although nothing was corrected"
ok "c: a lookup that begins is waited for, and the correction is refused while it runs"

A_W="$(wine 'Wine D')"; V="$(year_of "$A_W")"
order d "$(correct 1 "$A_W" "$RIGHT")" "$(claim "$V"); select 'maker ' || producer_id from public.wines where id = '$A_W'"
says d first corrected
grep -q '"granted": true' "$OUT/second" || { cat "$OUT/second"; fail "d: the lookup was not allowed afterwards"; }
grep -q "^maker $RIGHT$" "$OUT/second" || { cat "$OUT/second"; fail "d: the lookup began before the wine had its right maker"; }
ok "d: a lookup during a correction begins when the wine has its right maker"

A_W="$(wine 'Wine E')"; V="$(year_of "$A_W")"
order e "$(price "$V" 7000)" "$(correct 1 "$A_W" "$RIGHT")"
says e second corrected
[ "$(prices_of "$A_W")" = none ] || fail "e: a price of the wrong maker is left: $(prices_of "$A_W")"
ok "e: a price being saved is waited for, and goes with the others"

A_W="$(wine 'Wine F')"; V="$(year_of "$A_W")"
order f "$(correct 1 "$A_W" "$RIGHT")" "$(price "$V" 7000)"
says f first corrected
[ "$(prices_of "$A_W")" = 7000 ] || fail "f: the prices are $(prices_of "$A_W"), not only the new one"
ok "f: a price saved after the correction stands"

A_W="$(wine 'Wine G')"
order g "$(correct 1 "$A_W" "$RIGHT")" "$(correct 2 "$A_W" "$OTHER")"
says g first corrected; says g second stale
[ "$(maker_of "$A_W")" = "$RIGHT" ] || fail "g: the second correction overwrote the first"
ok "g: of two corrections at once the second is told that it changed"

A_W="$(wine 'Wine H')"
order h "$(insert_wine "$RIGHT" 'Wine H')" "$(correct 1 "$A_W" "$RIGHT")"
says h second conflict
[ "$(maker_of "$A_W")" = "$WRONG" ] && [ "$(prices_of "$A_W")" = 1000 ] || fail "h: something changed although it was refused"
ok "h: the same wine entered under the right maker at that moment: told so, nothing changed"

A_W="$(wine 'Wine I')"; V="$(year_of "$A_W")"
su "insert into public.vintage_insights (household_id, vintage_id, output, my_value_cents) values ('$H', '$V', '{\"a\": 1}', 100)" >/dev/null
order i "update public.vintage_insights set my_value_cents = 250 where vintage_id = '$V'" "$(correct 1 "$A_W" "$RIGHT")"
says i second corrected
[ "$(su "select my_value_cents || ' ' || (output is null) from public.vintage_insights where vintage_id = '$V'")" = "250 true" ] || fail "i: the own value saved at that moment was lost"
ok "i: the own value saved at that moment is kept, the profile goes"

# deadlocked WHO WHICH: without its own answer, a worker must say that the database undid it. An empty answer, or a
# connection that was lost, is a failure and never counts as a deadlock.
deadlocked() { grep -q 'deadlock detected' "$OUT/$2" || { cat "$OUT/first" "$OUT/second"; fail "$1 gave neither its answer nor a deadlock"; }; }
corrected=0; undone=0
for round in $(seq 1 15); do
  A_W="$(wine "Wine J$round")"; B_W="$(wine "Right J$round")"
  as_server "$(correct 1 "$B_W" "$RIGHT")" >"$OUT/first" &
  a=$!
  as_server "$(merge 2 "$A_W" "$B_W")" >"$OUT/second" &
  b=$!
  wait "$a" || true
  wait "$b" || true
  if grep -i error "$OUT/first" "$OUT/second" | grep -qv 'deadlock detected'; then cat "$OUT/first" "$OUT/second"; fail "j: round $round: another error than a deadlock"; fi
  if grep -q '"corrected"' "$OUT/first"; then
    corrected=$((corrected + 1)); [ "$(maker_of "$B_W")" = "$RIGHT" ] || fail "j: round $round: corrected, and the maker is the old one"
  else
    deadlocked "j: round $round: the correction" first
    undone=$((undone + 1)); [ "$(maker_of "$B_W")" = "$WRONG" ] || fail "j: round $round: undone, and the maker changed"
  fi
  if grep -q '^moved 1$' "$OUT/second"; then
    [ "$(bottles_of "$B_W")" = 2 ] || fail "j: round $round: merged, and a bottle is missing"
  else
    deadlocked "j: round $round: the merge" second
    undone=$((undone + 1)); [ "$(bottles_of "$A_W")" = 1 ] && [ "$(bottles_of "$B_W")" = 1 ] || fail "j: round $round: undone, and bottles moved"
  fi
done
ok "j: 15 rounds at once: $corrected corrected, $undone undone whole by a deadlock, never half"

# Reviews. Each round reviews another year of one shared wine: a person has one review per wine and year.
SHARED="$(su "with p as (insert into public.producers (name, country_code, status, origin) values ('Maison Partagée', 'FR', 'canonical', 'verified') returning id)
  insert into public.wines (producer_id, name, wine_type, country_code, status, origin) select id, 'Grande Cuvée', 'white', 'FR', 'canonical', 'verified' from p returning id")"
tasting() { su "insert into public.tastings (household_id, user_id, vintage_id, score, tasted_at) values ('$H', test.uid(1), '$(year_of "$1")', 8, now()) returning id"; }
review() {   # $1 = the tasting, $2 = the year, $3 = the status
  echo "insert into public.community_reviews (tasting_id, user_id, subject_wine_id, vintage_year, score, body, tasted_on, status) values ('$1', test.uid(1), '$SHARED', $2, 8, 'Lovely', '2026-12-01', '$3')"
}
moderate() { echo "select public.admin_moderate_community_review(id, '$2', 'test', 'test')::text from public.community_reviews where vintage_year = $1"; }
review_of() { su "select status || ' ' || coalesce(body, '-') || ' ' || case when tasting_id is null then 'detached' else 'attached' end from public.community_reviews where vintage_year = $1"; }

# Publishing for real (k and o): signed in as the author, about the outside record that the household's wine names.
as_author() { psql "$PGURL" -X -qtA -v ON_ERROR_STOP=1 -c "begin; select test.as_user(1); $1; commit;" 2>&1 | grep -v '^$' || true; }
publish() { echo "select public.publish_community_review('$1', '$2', true)::text"; }
record() {   # $1 = a wine of the wrong maker, $2 = its name: the record it was made from
  su "with r as (insert into public.catalog_external_records (provider_id, external_id, producer, name, wine_type, country_code, content_hash)
        values ('fixture', replace('$2', ' ', '-'), 'Gewurztraminer', '$2', 'white', 'FR', md5('$2')) returning *),
      o as (insert into public.wine_record_origins (wine_id, household_id, record_id, provider_id, external_id, license, record_producer, record_name, record_type, matches_record)
        select '$1', '$H', id, provider_id, external_id, 'CC0-1.0', producer, name, wine_type, true from r)
      select id from r"
}
reviews_about() { su "select string_agg(status || ' ' || body || ' ' || coalesce(tasting_id::text, 'detached'), ', ') from public.community_reviews where subject_record_id = '$1'"; }
su "select public.catalog_provider_register('{\"id\":\"fixture\",\"name\":\"Test fixture\"}')" >/dev/null
as_server "select public.admin_community_open(true, 'test', 'test')" >"$OUT/open"
if grep -qi error "$OUT/open"; then cat "$OUT/open"; fail "the community did not open"; fi

A_W="$(wine 'Wine K')"; T="$(tasting "$A_W")"; R="$(record "$A_W" 'Wine K')"
SESSION_ACTOR=as_user order k "$(publish "$T" Lovely)" "$(correct 1 "$A_W" "$RIGHT")"
grep -q '"status": "published"' "$OUT/first" || { cat "$OUT/first"; fail "k: the review was not published"; }
says k second reviewed
[ "$(maker_of "$A_W")" = "$WRONG" ] && [ "$(reviews_about "$R")" = "published Lovely $T" ] || fail "k: something changed although it was refused"
ok "k: a review being published is waited for, and refuses the correction"

A_W="$(wine 'Wine L')"; T="$(tasting "$A_W")"; su "$(review "$T" 2002 hidden)" >/dev/null
order l "$(moderate 2002 restore)" "$(correct 1 "$A_W" "$RIGHT")"
says l second reviewed
[ "$(maker_of "$A_W")" = "$WRONG" ] && [ "$(review_of 2002)" = 'published Lovely attached' ] || fail "l: something changed although it was refused"
ok "l: a hidden review being put back is waited for, and refuses the correction"

A_W="$(wine 'Wine M')"; T="$(tasting "$A_W")"; su "$(review "$T" 2003 published)" >/dev/null
order m "$(moderate 2003 hide)" "$(correct 1 "$A_W" "$RIGHT")"
says m second corrected
[ "$(review_of 2003)" = 'hidden Lovely detached' ] || fail "m: the review being hidden is now: $(review_of 2003)"
ok "m: a review being hidden is waited for, and detached with its words"

A_W="$(wine 'Wine N')"; T="$(tasting "$A_W")"; su "$(review "$T" 2004 hidden)" >/dev/null
R="$(su "select id from public.community_reviews where vintage_year = 2004")"
order n "$(correct 1 "$A_W" "$RIGHT")" "select 'refused ' || test.error_of('select public.admin_moderate_community_review(''$R'', ''restore'', ''test'', ''test'')')"
says n first corrected
grep -q '^refused 23514:.*community_reviews_published_has_tasting' "$OUT/second" || { cat "$OUT/second"; fail "n: the moderator was not refused by the rule that a published review has a tasting"; }
[ "$(review_of 2004)" = 'hidden Lovely detached' ] || fail "n: the hidden review is now: $(review_of 2004)"
ok "n: a hidden review is not put back on the wine once its maker is corrected"

# One wine with a published review (tasting $T) and a second tasting of the same year ($T2) to publish it again from.
reviewed_wine() {   # $1 = its name; sets A_W, T, T2 and R
  A_W="$(wine "$1")"; T="$(tasting "$A_W")"; T2="$(tasting "$A_W")"; R="$(record "$A_W" "$1")"
  su "insert into public.community_reviews (tasting_id, user_id, subject_record_id, vintage_year, score, body, tasted_on)
      values ('$T', test.uid(1), '$R', 2019, 8, 'Lovely', '2026-12-01')" >/dev/null
}
# whole WHEN: the author's answer is in $OUT/first, the correction's in $OUT/second. Each happened whole or not at all.
whole() {
  local now
  if grep -i error "$OUT/first" "$OUT/second" | grep -qv 'deadlock detected'; then cat "$OUT/first" "$OUT/second"; fail "$1: another error than a deadlock"; fi
  now="$(reviews_about "$R")"
  if grep -q '"status": "updated"' "$OUT/first"; then
    [ "$now" = "published Better $T2" ] || fail "$1: published again, and the review is now: $now"
  else
    undone=$((undone + 1))
    deadlocked "$1: the author" first
    [ "$now" = "published Lovely $T" ] || fail "$1: publishing was undone, and the review is now: $now"
  fi
  if grep -q 'deadlock detected' "$OUT/second"; then undone=$((undone + 1)); else says "$1" second reviewed; fi
  [ "$(maker_of "$A_W")" = "$WRONG" ] && [ "$(prices_of "$A_W")" = 1000 ] || fail "$1: the wine changed although a published review rests on it"
}

# The author holds the review, as publishing does first; the correction holds the tastings and waits for the review; then
# the author goes on to the second tasting.
undone=0
reviewed_wine 'Wine O'
gate_close
held 1 "select test.su(); select 1 from public.community_reviews where subject_record_id = '$R' for update; select test.as_user(1)" "$(publish "$T2" Better)" >"$OUT/first" &
a=$!
parked "$a"
( export PGAPPNAME=cellr_second; as_server "$(correct 1 "$A_W" "$RIGHT")" >"$OUT/second" ) &
b=$!
blocked_or_done "$b"
[ "$BLOCKED" = 1 ] || { cat "$OUT/first" "$OUT/second"; fail "o: the correction did not wait for the review"; }
gate_open
wait "$a" || true
wait "$b" || true
whole o
[ "$undone" = 1 ] || { cat "$OUT/first" "$OUT/second"; fail "o: $undone of the two were undone, not one"; }
as_author "$(publish "$T2" Better)" >"$OUT/first"
as_server "$(correct 1 "$A_W" "$RIGHT")" >"$OUT/second"
whole "o, tried again"
[ "$undone" = 1 ] || fail "o: trying again did not work"

undone=0
for round in $(seq 1 10); do
  reviewed_wine "Wine O$round"
  as_author "$(publish "$T2" Better)" >"$OUT/first" &
  a=$!
  as_server "$(correct 1 "$A_W" "$RIGHT")" >"$OUT/second" &
  b=$!
  wait "$a" || true
  wait "$b" || true
  whole "o, round $round"
done
ok "o: a review published again from another tasting: one of the two undone whole and right on a retry; 10 rounds at once, $undone undone"
