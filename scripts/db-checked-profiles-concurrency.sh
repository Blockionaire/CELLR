#!/usr/bin/env bash
# Checked wine profiles (20270117000098) under real concurrency: separate database sessions at the same moment, as the
# server's service role, committing for real.
#   1. 20 households ask for one wine at once: exactly one gets a token, 19 are told it is being made.
#   2. The whole purchase, 20 households at once: claim, "pay", publish; who is refused waits and looks. Paid once, one
#      row, and everybody uses it.
#   3. A withdrawal at the moment another language is published, ten times: whoever comes first, no text is left.
#   4. The same with a publication under newer identity rules, which is another row of the same wine.
#   5. A publication that waits for its turn, and meanwhile the permission is withdrawn, the person leaves the household or
#      the wine is corrected: nothing is shared.
#   6. A publication that was first: who withdraws the permission or leaves waits until it is done. Somebody who is leaving
#      at that moment, alone or not: no deadlock, and nothing is shared.
#   7. A wine that is corrected while its profile is looked up: the link that is made does not count for it.
#   8. Two households at once, one in English and one in Dutch, of a wine without evidence from outside: both keep it
#      private and leave no trace. With evidence for one of them only that one shares, after one scan.
# Uses a throwaway Postgres like scripts/db-test.sh; never point it anywhere else.
#   bash scripts/db-checked-profiles-concurrency.sh
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
# shellcheck source=lib/temp-cluster.sh
source "$ROOT/scripts/lib/temp-cluster.sh"
# shellcheck source=lib/session-order.sh
source "$ROOT/scripts/lib/session-order.sh"
OUT="$(mktemp -d)"
cleanup() { stop_temp_cluster; rm -rf "$OUT"; }
trap cleanup EXIT
fail() { echo "✗ $1" >&2; exit 1; }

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

start_temp_cluster 25478
apply_schema "$ROOT" >/dev/null 2>&1 || fail "the schema did not apply"
psql "$PGURL" -X -q -v ON_ERROR_STOP=1 -f "$ROOT/supabase/tests/_framework.sql" >/dev/null 2>&1
N=20
psql "$PGURL" -X -q -v ON_ERROR_STOP=1 >/dev/null <<SQL
select test.mk_users($N);
create table test.homes (n int primary key, h uuid, v uuid, b uuid, i uuid);
do \$\$
declare hh uuid; pp uuid; ww uuid; vv uuid; ii uuid; bb uuid;
begin
  for n in 1..$N loop
    insert into public.households (name, created_by) values ('Home ' || n, test.uid(n)) returning id into hh;
    insert into public.household_members (household_id, user_id, role) values (hh, test.uid(n), 'owner') on conflict do nothing;
    insert into public.producers (name, country_code, status, owner_household_id, origin)
      values ('Bodegas Uno', 'ES', 'provisional', hh, 'user_entered') returning id into pp;
    insert into public.wines (producer_id, name, wine_type, country_code, appellation, status, owner_household_id, origin)
      values (pp, 'Sol', 'red', 'ES', 'Rioja', 'provisional', hh, 'user_entered') returning id into ww;
    insert into public.wine_vintages (wine_id, year) values (ww, 2019) returning id into vv;
    insert into public.bottle_images (household_id, side, original_path, created_by)
      values (hh, 'front', hh || '/original/' || gen_random_uuid() || '.jpg', test.uid(n)) returning id into ii;
    insert into public.bottles (household_id, vintage_id, front_image_id, added_by) values (hh, vv, ii, test.uid(n)) returning id into bb;
    insert into public.vintage_insights (household_id, vintage_id, output, model, generated_at) values (hh, vv, '{"summary": "own"}', 'm', now());
    insert into public.ai_consents (user_id, purpose, text_version, given_at) values (test.uid(n), 'wine', 'share-1', now());
    insert into test.homes values (n, hh, vv, bb, ii);
  end loop;
end \$\$;
create function test.fresh() returns void language sql security definer as \$\$
  delete from private.checked_wine_profiles;
  delete from private.checked_profile_claims;
  update public.bottle_images set label_reading = '{"facts": {}, "text": "Sol"}';
  update public.vintage_insights set checked_profile_id = null, checked_wine = null;
\$\$;
create function test.ident(rules int default 1) returns jsonb language sql as \$\$
  select jsonb_build_object('rules', rules) || '{"producer": "bodegas uno", "name": "sol", "country": "ES", "place": "rioja", "type": "red", "colour": "red",
           "vintage": 2019, "volumeMl": 750, "release": null}'::jsonb
\$\$;
create function test.prof(lang text, rules int default 1) returns jsonb language sql as \$\$
  select jsonb_build_object('language', lang, 'identityRules', rules) || '{"profileRules": 1, "profileVersion": 6,
    "wine": {"producer": "Bodegas Uno", "name": "Sol", "countryCode": "ES", "region": null, "appellation": "Rioja", "type": "red",
             "colour": "red", "vintage": 2019, "volumeMl": 750, "release": null},
    "summary": "A firm red.", "style": null, "tasting": null, "aging": null, "grapes": [], "abvPercent": null, "serving": null,
    "decantMinutes": null, "drinkWindow": null, "structure": {"body": null, "tannin": null, "sweetness": null, "acidity": null},
    "flavors": [], "pairings": [], "pairingKinds": [], "sources": [{"name": "uno.example", "url": "https://uno.example/sol"}], "basis": {}}'::jsonb
\$\$;
-- the calls of the server for household n, with the ids looked up for it
create function test.claim(k int, lang text, rules int default 1) returns jsonb language plpgsql security definer as \$\$
declare x test.homes; begin select * into x from test.homes where n = k;
  return public.claim_checked_wine_profile(test.uid(k), x.h, x.b, test.ident(rules), lang, 1, 'share-1'); end \$\$;
create function test.publish(k int, lang text, t uuid, rules int default 1, outside boolean default true) returns text language plpgsql security definer as \$\$
declare x test.homes; j jsonb; begin select * into x from test.homes where n = k;
  j := public.publish_checked_wine_profile(test.uid(k), x.h, x.b, test.ident(rules), lang, t, test.prof(lang, rules),
                                           'share-1', outside);
  return 'state=' || concat_ws(':', j ->> 'state', j ->> 'reason'); end \$\$;
create function test.uses(k int, lang text, rules int default 1) returns text language plpgsql security definer as \$\$
declare x test.homes; begin select * into x from test.homes where n = k;
  return 'state=' || (public.use_checked_wine_profile(test.uid(k), x.h, x.b, test.ident(rules), lang, 1) ->> 'state'); end \$\$;
create function test.reads(k int, lang text) returns text language plpgsql security definer as \$\$
declare x test.homes; begin select * into x from test.homes where n = k;
  return 'state=' || (public.household_checked_wine_profile(test.uid(k), x.h, x.v, lang, 1) ->> 'state'); end \$\$;
-- what somebody else does meanwhile
create function test.withdraws(k int) returns text language plpgsql security definer as \$\$
begin perform public.set_ai_consent(test.uid(k), 'wine', null, null, null); return 'done'; end \$\$;
create function test.leaves(k int) returns text language plpgsql security definer as \$\$
begin delete from public.household_members m using test.homes x where x.n = k and m.household_id = x.h and m.user_id = test.uid(k);
  return 'done'; end \$\$;
create function test.corrects(k int) returns text language plpgsql security definer as \$\$
begin update public.wines w set appellation = 'Navarra' from test.homes x, public.wine_vintages v where x.n = k and v.id = x.v and w.id = v.wine_id;
  return 'done'; end \$\$;
create function test.takes_the_turn() returns text language plpgsql security definer as \$\$
begin perform private.lock_checked_wine((private.read_checked_identity(test.ident())).wine_key); return 'done'; end \$\$;
-- the actor of held (scripts/lib/session-order.sh)
create function test.as_server(n int) returns void language sql as \$\$ select test.as_service() \$\$;
-- homes 4 and 6 have a second owner, so that the first may leave
insert into public.household_members (household_id, user_id, role) select h, test.uid(20), 'owner' from test.homes where n in (4, 6);
grant usage on schema test to public;
grant execute on all functions in schema test to public;
SQL
token_of() { grep -o '"token": "[0-9a-f-]*"' | cut -d'"' -f4 || true; }
claim() { as_server "select test.claim($1, '$2', ${3:-1})::text" | token_of; }
second() { PGAPPNAME=cellr_second as_server "$1"; }
profiles() { su "select count(*) from private.checked_wine_profiles"; }

# ---- 1. One holder ------------------------------------------------------------------------------------------------
su "select test.fresh()" >/dev/null
gate_close
for i in $(seq 1 $N); do at_barrier "select test.claim($i, 'en')::text" >"$OUT/c-$i" & done
release_barrier $N; wait
[ "$(cat "$OUT"/c-* | grep -c '"state": "granted"' || true)" = 1 ] || fail "claims at once: $(cat "$OUT"/c-* | sort | uniq -c | head -5)"
[ "$(cat "$OUT"/c-* | grep -c '"state": "busy"' || true)" = $((N - 1)) ] || fail "not everybody else was told to wait"
echo "• $N households ask for one wine at one moment: 1 token"

# ---- 2. The whole purchase ----------------------------------------------------------------------------------------
purchase() {
  local t
  t=$(at_barrier "select test.claim($1, 'en')::text" | token_of)
  if [ -n "$t" ]; then
    echo paid >>"$OUT/paid"
    sleep 0.3
    as_server "select test.publish($1, 'en', '$t')" >>"$OUT/published"
  fi
  for _ in $(seq 1 300); do
    [ "$(as_server "select test.uses($1, 'en')")" = "state=ready" ] && { echo "$1" >>"$OUT/ready"; return 0; }
    sleep 0.05
  done
}
for round in 1 2 3; do
  su "select test.fresh()" >/dev/null
  : >"$OUT/paid"; : >"$OUT/published"; : >"$OUT/ready"
  gate_close
  for i in $(seq 1 $N); do purchase "$i" & done
  release_barrier $N; wait
  [ "$(wc -l <"$OUT/paid" | tr -d ' ')" = 1 ] || fail "round $round: paid $(wc -l <"$OUT/paid") times"
  [ "$(grep -c 'state=published' "$OUT/published" || true)" = 1 ] || fail "round $round: $(cat "$OUT/published")"
  [ "$(wc -l <"$OUT/ready" | tr -d ' ')" = $N ] || fail "round $round: only $(wc -l <"$OUT/ready") households use it"
  [ "$(su "select count(*) from private.checked_wine_profiles")" = 1 ] || fail "round $round: more than one row"
  [ "$(su "select count(*) from private.checked_profile_claims")" = 0 ] || fail "round $round: a claim was left behind"
done
echo "• $N whole purchases at once, three times: paid once, one row, all $N households use it"

# ---- 3. A withdrawal at the moment of a publication -----------------------------------------------------------------
for round in $(seq 1 10); do
  su "select test.fresh()" >/dev/null
  as_server "select test.publish(1, 'en', '$(claim 1 en)')" | grep -q 'state=published' || fail "round $round: the first was not published"
  id=$(su "select id from private.checked_wine_profiles")
  t2=$(claim 2 nl)
  gate_close
  at_barrier "select test.publish(2, 'nl', '$t2')" >"$OUT/p2" &
  at_barrier "select public.admin_withdraw_checked_wine_profile('$id', 'wrong_wine', null)" >"$OUT/w" &
  release_barrier 2; wait
  grep -Eq '^state=(published|withdrawn)$' "$OUT/p2" || fail "round $round: $(cat "$OUT/p2")"
  grep -q '^t$' "$OUT/w" || fail "round $round: the withdrawal: $(cat "$OUT/w")"
  [ "$(su "select count(*) from private.checked_wine_profiles where withdrawn_at is not null and profile_en is null and profile_nl is null")" = 1 ] \
    || fail "round $round: a text survived the withdrawal"
  [ "$(as_server "select test.uses(2, 'nl')")" = "state=withdrawn" ] || fail "round $round: it is still found"
done
echo "• a withdrawal during a publication, ten times: nothing is left of the profile"

# ---- 4. The same, published under newer identity rules --------------------------------------------------------------------
for round in $(seq 1 8); do
  su "select test.fresh()" >/dev/null
  as_server "select test.publish(1, 'en', '$(claim 1 en)')" | grep -q 'state=published' || fail "round $round: the first was not published"
  id=$(su "select id from private.checked_wine_profiles")
  t2=$(claim 2 en 2)
  gate_close
  at_barrier "select test.publish(2, 'en', '$t2', 2)" >"$OUT/p2" &
  at_barrier "select public.admin_withdraw_checked_wine_profile('$id', 'wrong_wine', null)" >"$OUT/w" &
  release_barrier 2; wait
  grep -Eq '^state=(published|withdrawn)$' "$OUT/p2" || fail "round $round, two versions: $(cat "$OUT/p2")"
  grep -q '^t$' "$OUT/w" || fail "round $round, two versions: the withdrawal: $(cat "$OUT/w")"
  [ "$(su "select count(*) from private.checked_wine_profiles where profile_en is not null or profile_nl is not null")" = 0 ] \
    || fail "round $round: the text of the other version survived the withdrawal"
  [ "$(as_server "select test.uses(2, 'en', 2)")" = "state=withdrawn" ] || fail "round $round: the other version is still found"
done
echo "• a withdrawal during a publication under newer identity rules, eight times: no text of either is left"

# ---- 5. What changed while a publication waited ------------------------------------------------------------------------------
waits() {   # household, what the other does, the refusal
  local t held_pid pub_pid
  su "select test.fresh()" >/dev/null
  t=$(claim "$1" en); [ -n "$t" ] || fail "$2: no claim"
  gate_close
  SESSION_ACTOR=as_server held 1 "select test.takes_the_turn()" >/dev/null & held_pid=$!
  parked "$held_pid"
  second "select test.publish($1, 'en', '$t')" >"$OUT/waits" & pub_pid=$!
  blocked_or_done "$pub_pid"
  [ "$BLOCKED" = 1 ] || fail "$2: the publication did not wait: $(cat "$OUT/waits")"
  [ "$(as_server "select test.$2($1)")" = done ] || fail "$2: could not be done while the publication waited"
  gate_open; wait "$held_pid" "$pub_pid"
  [ "$(cat "$OUT/waits")" = "state=refused:$3" ] || fail "$2 while a publication waited: $(cat "$OUT/waits")"
  [ "$(profiles)" = 0 ] || fail "$2 while a publication waited: it was shared"
}
waits 3 withdraws no_permission
waits 4 leaves not_a_member
waits 5 corrects not_this_wine
echo "• a permission withdrawn, a member gone or a wine corrected while the publication waits: nothing is shared"

# ---- 6. A publication and somebody who leaves, in either order -------------------------------------------------------------------
first() {   # household, what the other does
  local t pub_pid other_pid
  su "select test.fresh()" >/dev/null
  t=$(claim "$1" en); [ -n "$t" ] || fail "$2: no claim"
  gate_close
  SESSION_ACTOR=as_server held 1 "select test.publish($1, 'en', '$t')" >"$OUT/first" & pub_pid=$!
  parked "$pub_pid"
  second "select test.$2($1)" >"$OUT/other" & other_pid=$!
  blocked_or_done "$other_pid"
  gate_open; wait "$pub_pid" "$other_pid"
  [ "$BLOCKED" = 1 ] || fail "$2: did not wait for the publication: $(cat "$OUT/other")"
  grep -q '^state=published$' "$OUT/first" || fail "$2 after a publication: $(cat "$OUT/first")"
  [ "$(cat "$OUT/other")" = done ] || fail "$2 after a publication: $(cat "$OUT/other")"
}
first 7 withdraws
first 6 leaves
# leaving, with another member who stays: the publication is told to try again, and then refused
su "insert into public.household_members (household_id, user_id, role) select h, test.uid(6), 'owner' from test.homes where n = 6; select test.fresh()" >/dev/null
t=$(claim 6 en); [ -n "$t" ] || fail "leaving: no claim"
gate_close
SESSION_ACTOR=as_server held 1 "select test.leaves(6)" >/dev/null & held_pid=$!
parked "$held_pid"
as_server "select test.publish(6, 'en', '$t')" | grep -q 'could not obtain lock' || fail "a publication of somebody who is leaving did not say that it may pass"
gate_open; wait "$held_pid"
[ "$(as_server "select test.publish(6, 'en', '$t')")" = "state=refused:not_a_member" ] || fail "somebody who left still shares"
[ "$(profiles)" = 0 ] || fail "somebody who was leaving shared a profile"
# leaving alone: the household goes along, and holds the person's row while it does
t=$(claim 8 en); [ -n "$t" ] || fail "leaving alone: no claim"
gate_close
SESSION_ACTOR=as_server held 1 "select test.leaves(8)" >"$OUT/other" & held_pid=$!
parked "$held_pid"
second "select test.publish(8, 'en', '$t')" >"$OUT/waits" & pub_pid=$!
blocked_or_done "$pub_pid"
gate_open; wait "$held_pid" "$pub_pid"
grep -q '^done$' "$OUT/other" || fail "leaving alone: $(cat "$OUT/other")"
[ "$(cat "$OUT/waits")" = "state=refused:not_a_member" ] || fail "somebody who left alone: $(cat "$OUT/waits")"
[ "$(profiles)" = 0 ] || fail "somebody who left alone shared a profile"
echo "• whoever withdraws or leaves after a publication waits for it; whoever is leaving shares nothing"

# ---- 7. A wine that is corrected during a lookup ---------------------------------------------------------------------------------
su "select test.fresh()" >/dev/null
as_server "select test.publish(1, 'en', '$(claim 1 en)')" | grep -q 'state=published' || fail "the profile to look up was not published"
gate_close
SESSION_ACTOR=as_server held 1 "select test.corrects(9)" >/dev/null & held_pid=$!
parked "$held_pid"
[ "$(as_server "select test.uses(9, 'en')")" = "state=ready" ] || fail "a lookup during a correction"
gate_open; wait "$held_pid"
[ "$(as_server "select test.reads(9, 'en')")" = "state=none" ] || fail "a corrected wine kept the profile of the wine it was"
[ "$(as_server "select test.reads(1, 'en')")" = "state=ready" ] || fail "somebody else's correction took a profile away"
echo "• a wine corrected while its profile is looked up: the profile does not count for it"

# ---- 8. Two households, two languages, without evidence from outside --------------------------------------------------
together() {   # what the server knows for household 2; household 1 never has evidence
  local t1 t2
  su "select test.fresh()" >/dev/null
  t1=$(claim 1 en); t2=$(claim 2 nl)
  gate_close
  at_barrier "select test.publish(1, 'en', '$t1', outside => false)" >"$OUT/p1" &
  at_barrier "select test.publish(2, 'nl', '$t2', outside => $1)" >"$OUT/p2" &
  release_barrier 2; wait
  grep -q '^state=private$' "$OUT/p1" || fail "a wine without evidence: $(cat "$OUT/p1")"
  [ "$(su "select count(*) from private.checked_profile_claims")" = 0 ] || fail "a claim was left behind"
  [ "$(su "select count(*) from public.bottle_images i join test.homes x on x.i = i.id where x.n <= 2 and i.label_reading is not null")" = 0 ] \
    || fail "the reading of a label was left behind"
}
for round in 1 2 3 4; do
  together false
  grep -q '^state=private$' "$OUT/p2" || fail "round $round: a second household shared it: $(cat "$OUT/p2")"
  [ "$(profiles)" = 0 ] || fail "round $round: a wine without evidence is in the shared table"
  [ "$(su "select count(*) from public.vintage_insights where checked_wine is not null")" = 0 ] || fail "round $round: a fingerprint was left behind"
  together true
  grep -q '^state=published$' "$OUT/p2" || fail "round $round: one scan with evidence: $(cat "$OUT/p2")"
  [ "$(su "select count(*) from private.checked_wine_profiles where profile_en is null and profile_nl is not null")" = 1 ] \
    || fail "round $round: not only the profile with evidence was stored"
done
echo "• two households at once, without evidence: both stay private, no trace; with evidence one scan is enough"

[ "$(su "select count(*) from pg_stat_database where datname = current_database() and deadlocks > 0")" = 0 ] || fail "a deadlock happened"
echo "• no deadlock"
echo "• a checked profile is paid for once and withdrawn for good"
