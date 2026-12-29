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
#   n. the correction first: a moderator who puts the hidden review back waits, and is refused.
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
    undone=$((undone + 1)); [ "$(maker_of "$B_W")" = "$WRONG" ] || fail "j: round $round: undone, and the maker changed"
  fi
  if grep -q '^moved 1$' "$OUT/second"; then
    [ "$(bottles_of "$B_W")" = 2 ] || fail "j: round $round: merged, and a bottle is missing"
  else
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

A_W="$(wine 'Wine K')"; T="$(tasting "$A_W")"
order k "$(review "$T" 2001 published)" "$(correct 1 "$A_W" "$RIGHT")"
says k second reviewed
[ "$(maker_of "$A_W")" = "$WRONG" ] && [ "$(review_of 2001)" = 'published Lovely attached' ] || fail "k: something changed although it was refused"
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
