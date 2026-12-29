#!/usr/bin/env bash
# Checked wine profiles (20270117000098) under real concurrency: separate database sessions at the same moment, as the
# server's service role, committing for real.
#   1. 20 households ask for one wine at once: exactly one gets a token, 19 are told it is being made.
#   2. The whole purchase, 20 households at once: claim, "pay", publish; who is refused waits and looks. Paid once, one
#      row, and everybody uses it.
#   3. Two households at once, one in English and one in Dutch, of a wine nobody knows from outside: they see each other,
#      so the second of them shares it. Never both waiting, never two rows.
#   4. A withdrawal at the moment another language is published, ten times: whoever comes first, no text is left.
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
  update public.vintage_insights set checked_profile_id = null, checked_identity = null, checked_wine = null;
\$\$;
create function test.ident() returns jsonb language sql as \$\$
  select '{"rules": 1, "producer": "bodegas uno", "name": "sol", "country": "ES", "place": "rioja", "type": "red", "colour": "red",
           "vintage": 2019, "volumeMl": 750, "release": null}'::jsonb
\$\$;
create function test.prof(lang text) returns jsonb language sql as \$\$
  select jsonb_build_object('language', lang) || '{"identityRules": 1, "profileRules": 1, "profileVersion": 6,
    "wine": {"producer": "Bodegas Uno", "name": "Sol", "countryCode": "ES", "region": null, "appellation": "Rioja", "type": "red",
             "colour": "red", "vintage": 2019, "volumeMl": 750, "release": null},
    "summary": "A firm red.", "style": null, "tasting": null, "aging": null, "grapes": [], "abvPercent": null, "serving": null,
    "decantMinutes": null, "drinkWindow": null, "structure": {"body": null, "tannin": null, "sweetness": null, "acidity": null},
    "flavors": [], "pairings": [], "pairingKinds": [], "sources": [{"name": "uno.example", "url": "https://uno.example/sol"}], "basis": {}}'::jsonb
\$\$;
-- the calls of the server for household n, with the ids looked up for it
create function test.claim(k int, lang text) returns jsonb language plpgsql security definer as \$\$
declare x test.homes; begin select * into x from test.homes where n = k;
  return public.claim_checked_wine_profile(test.uid(k), x.h, x.b, test.ident(), lang, 1, 'share-1'); end \$\$;
create function test.publish(k int, lang text, t uuid, outside boolean) returns text language plpgsql security definer as \$\$
declare x test.homes; begin select * into x from test.homes where n = k;
  return 'state=' || (public.publish_checked_wine_profile(test.uid(k), x.h, x.b, test.ident(), lang, t, test.prof(lang), 'm', now(),
                                                          'share-1', outside) ->> 'state'); end \$\$;
create function test.uses(k int, lang text) returns text language plpgsql security definer as \$\$
declare x test.homes; begin select * into x from test.homes where n = k;
  return 'state=' || (public.use_checked_wine_profile(test.uid(k), x.h, x.b, test.ident(), lang, 1) ->> 'state'); end \$\$;
grant usage on schema test to public;
grant execute on all functions in schema test to public;
SQL
token_of() { grep -o '"token": "[0-9a-f-]*"' | cut -d'"' -f4 || true; }
claim() { as_server "select test.claim($1, '$2')::text" | token_of; }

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
    as_server "select test.publish($1, 'en', '$t', true)" >>"$OUT/published"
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

# ---- 3. Two households, two languages, nothing known from outside -----------------------------------------------------
for round in $(seq 1 8); do
  su "select test.fresh()" >/dev/null
  t1=$(claim 1 en); t2=$(claim 2 nl)
  gate_close
  at_barrier "select test.publish(1, 'en', '$t1', false)" >"$OUT/p1" &
  at_barrier "select test.publish(2, 'nl', '$t2', false)" >"$OUT/p2" &
  release_barrier 2; wait
  got=$(cat "$OUT/p1" "$OUT/p2" | grep '^state=' | sort | tr '\n' ' ')
  [ "$got" = "state=published state=waiting " ] || fail "round $round: two households at once: $got $(cat "$OUT/p1" "$OUT/p2" | head -3)"
  [ "$(su "select count(*) from private.checked_wine_profiles")" = 1 ] || fail "round $round: not one row"
done
echo "• two households at once, one per language: the first waits, the second shares it"

# ---- 4. A withdrawal at the moment of a publication -----------------------------------------------------------------
for round in $(seq 1 10); do
  su "select test.fresh()" >/dev/null
  as_server "select test.publish(1, 'en', '$(claim 1 en)', true)" | grep -q 'state=published' || fail "round $round: the first was not published"
  id=$(su "select id from private.checked_wine_profiles")
  t2=$(claim 2 nl)
  gate_close
  at_barrier "select test.publish(2, 'nl', '$t2', true)" >"$OUT/p2" &
  at_barrier "select public.admin_withdraw_checked_wine_profile('$id', 'wrong_wine', null)" >"$OUT/w" &
  release_barrier 2; wait
  grep -Eq '^state=(published|withdrawn)$' "$OUT/p2" || fail "round $round: $(cat "$OUT/p2")"
  grep -q '^t$' "$OUT/w" || fail "round $round: the withdrawal: $(cat "$OUT/w")"
  [ "$(su "select count(*) from private.checked_wine_profiles where withdrawn_at is not null and profile_en is null and profile_nl is null")" = 1 ] \
    || fail "round $round: a text survived the withdrawal"
  [ "$(as_server "select test.uses(2, 'nl')")" = "state=withdrawn" ] || fail "round $round: it is still found"
done
[ "$(su "select count(*) from pg_stat_database where datname = current_database() and deadlocks > 0")" = 0 ] || fail "a deadlock happened"
echo "• a withdrawal during a publication, ten times: nothing is left of the profile, no deadlock"
echo "• a checked profile is paid for once and withdrawn for good"
