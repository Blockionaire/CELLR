#!/usr/bin/env bash
# Rehearses the review cellars (scripts/catalog-tools/review-seed.ts, docs/review-environment/REVIEW-DATASET.md) on
# THROWAWAY databases built the way the staging project is: the migrations, the staging mark, the synthetic load of
# 202 households (seed-load.sql) and a sign-up allow-list. Twice: with every migration, and with every migration
# before 0065, because the seed must also work on a project that has not been given the newest migrations yet.
#
#   1. It refuses when nobody is named and the allow-list is empty, and when no reviewer has an account. Nothing is
#      written either time.
#   2. Seeded: five households, each as review-scenarios.ts says, every reviewer an owner; a named address without
#      an account is counted, not an error; the load set's test person (a reserved address) is never a reviewer.
#   3. As a reviewer, through row-level security (as the app reads): the cellars are theirs to see and to change; a
#      person who is not a reviewer sees none of them.
#   4. A reviewer uses a cellar (adds a bottle and a wine, opens a bottle, renames a place and the household) and
#      makes it their active household. The check says "changed". Seeded again: every row is back, with the SAME
#      ids, and the reviewer is still in that household. This is the reset. A change no count can see (one bottle's
#      price) is "changed" too.
#   5. The reviewer's OWN household values a vintage of a review wine: deleting the review vintage would delete that
#      valuation. A database without migration 0074 allows such a row. With 0074 the database refuses it itself:
#      the rehearsal shows that refusal first, and then puts the row in the way a row from before 0074 would be
#      there (that one trigger off for the write, every other rule and the foreign keys on), because the tool has
#      to hold on its own. Seed and remove refuse, naming the key; the check reports it; nothing changes. The same
#      valuation written WHILE a seed runs (not yet committed when the seed starts): the seed waits for it, sees it
#      and refuses, and the valuation is still there.
#   6. A household in the review namespace that this tool did not make: every mode refuses, nothing changes.
#   7. Removed: the namespace is empty.
#   After every step the rest of the database (the load set: every household, wine, bottle and member outside the
#   namespace) is compared row by row with how it started.
# Never point it at a real database: it builds its own.   bash scripts/db-review-seed.sh
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
# shellcheck source=lib/temp-cluster.sh
source "$ROOT/scripts/lib/temp-cluster.sh"
WORK="$(mktemp -d)"
cleanup() { stop_temp_cluster; rm -rf "$WORK"; }
trap cleanup EXIT
fail() { echo "✗ $1"; exit 1; }
ok() { echo "  ✓ $1"; }
su() { psql "$PGURL" -X -qtA -v ON_ERROR_STOP=1 -c "$1"; }
NS="eeeeeeee-0000-4000-8000-%"
SMALL="eeeeeeee-0000-4000-8000-000000000002"
tool() { (cd "$ROOT/scripts/catalog-tools" && pnpm --silent exec tsx review-seed.ts --db "$PGURL" "$@"); }
# every row outside the namespace, as text: the load set and everyone's own data
outside() {
  su "select md5(coalesce(string_agg(x, '|' order by x), '')) from (
        select 'h' || t::text as x from public.households t where id::text not like '$NS'
        union all select 'm' || t::text from public.household_members t where household_id::text not like '$NS'
        union all select 'p' || t::text from public.producers t where owner_household_id is null or owner_household_id::text not like '$NS'
        union all select 'w' || t::text from public.wines t where owner_household_id is null or owner_household_id::text not like '$NS'
        union all select 'v' || v::text from public.wine_vintages v join public.wines w on w.id = v.wine_id where w.owner_household_id is null or w.owner_household_id::text not like '$NS'
        union all select 'b' || t::text from public.bottles t where household_id::text not like '$NS'
        union all select 'l' || t::text from public.cellar_locations t where household_id::text not like '$NS'
        union all select 'u' || id::text || email from auth.users) s"
}
# what the review households hold, by id and by what a person sees (not by the moment of seeding)
inside() {
  su "select md5(coalesce(string_agg(x, '|' order by x), '')) from (
        select 'h' || id::text || name as x from public.households where id::text like '$NS'
        union all select 'm' || household_id::text || user_id::text || role::text from public.household_members where household_id::text like '$NS'
        union all select 'l' || id::text || label || coalesce(template, '-') || grid_rows || 'x' || grid_cols from public.cellar_locations where household_id::text like '$NS'
        union all select 'z' || id::text || from_row || '-' || to_row || purpose from public.cellar_location_zones where household_id::text like '$NS'
        union all select 'p' || id::text || name from public.producers where owner_household_id::text like '$NS'
        union all select 'w' || id::text || producer_id::text || name || wine_type::text from public.wines where owner_household_id::text like '$NS'
        union all select 'b' || id::text || vintage_id::text || status::text || coalesce(location_id::text, '-') || coalesce(loc_row, 0) || ':' || coalesce(loc_col, 0) || format_ml from public.bottles where household_id::text like '$NS'
        union all select 't' || id::text || bottle_id::text || coalesce(score, 0) from public.tastings where household_id::text like '$NS'
        union all select 'i' || id::text || vintage_id::text || output::text from public.vintage_insights where household_id::text like '$NS'
        union all select 'x' || bottle_id::text || coalesce(occasion_title, '') from public.bottle_extras where household_id::text like '$NS'
        union all select 'y' || id::text from public.wishlist_items where household_id::text like '$NS') s"
}
review_households() { su "select count(*) from public.households where id::text like '$NS'"; }
# one request of a signed-in person, as the app makes it (role authenticated, row-level security on)
as_user() { psql "$PGURL" -X -qtA -v ON_ERROR_STOP=1 -c "begin; select test.as_user($1); $2; commit;" | { grep -v '^$' || true; } | tail -1; }

rehearse() {
  local port="$1" before="$2" label="$3" f
  echo "== $label"
  start_temp_cluster "$port"
  "${PSQL[@]}" -X -q -v ON_ERROR_STOP=1 -f "$ROOT/supabase/tests/shim.sql" >/dev/null
  for f in "$ROOT"/supabase/migrations/*.sql "$ROOT"/supabase/seed/*.sql; do
    case "$f" in */migrations/*) [ "$(basename "$f" | cut -c1-14)" -lt "$before" ] || continue ;; esac
    "${PSQL[@]}" -X -q -v ON_ERROR_STOP=1 -f "$f" >/dev/null 2>"$WORK/apply.err" || fail "could not build the database: $(basename "$f")"
  done
  "${PSQL[@]}" -X -q -v ON_ERROR_STOP=1 -f "$ROOT/supabase/tests/_framework.sql" >/dev/null 2>&1
  # as staging is: marked, with the load set and its test person
  su "insert into private.catalog_settings (environment, set_by) values ('pilot', 'scripts/db-review-seed.sh')" >/dev/null
  "${PSQL[@]}" -X -q -v ON_ERROR_STOP=1 -f "$ROOT/scripts/catalog-tools/seed-load.sql" >/dev/null
  su "select test.mk_users(3)" >/dev/null
  local start; start="$(outside)"
  [ "$(su "select count(*) from public.households")" = 201 ] || fail "the load set is not there"

  # ---- 1. refusals
  if REVIEW_MEMBER_EMAILS="" tool --mode seed >"$WORK/out" 2>&1; then fail "seeded with an empty allow-list and nobody named"; fi
  grep -q "allow-list is empty" "$WORK/out" || fail "wrong refusal: $(cat "$WORK/out")"
  su "insert into private.allowed_signups (entry) values ('nobody@review.cellr.internal')" >/dev/null
  if REVIEW_MEMBER_EMAILS="" tool --mode seed >"$WORK/out" 2>&1; then fail "seeded without a reviewer"; fi
  grep -q "no reviewer has an account" "$WORK/out" || fail "wrong refusal: $(cat "$WORK/out")"
  [ "$(review_households)" = 0 ] && [ "$(outside)" = "$start" ] || fail "a refused run wrote something"
  ok "refuses without a reviewer; nothing written"

  # ---- 2. seeded (named: user 1 and an address without an account)
  REVIEW_MEMBER_EMAILS="User1@Example.test, later@review.cellr.internal" tool --mode seed --out "$WORK/seed.json" >"$WORK/out" 2>&1 || fail "seed failed: $(cat "$WORK/out")"
  grep -q "5 written" "$WORK/out" && grep -q "1 reviewer(s) from the named addresses, 1 named address(es) without an account" "$WORK/out" || fail "unexpected: $(cat "$WORK/out")"
  if grep -qi "example.test\|cellr.internal" "$WORK/out" "$WORK/seed.json"; then fail "an address was printed"; fi
  tool --mode check --out "$WORK/check.json" >"$WORK/out" 2>&1 || fail "check failed"
  [ "$(grep -c "as seeded" "$WORK/out")" = 5 ] || fail "not as seeded: $(cat "$WORK/out")"
  [ "$(outside)" = "$start" ] || fail "the seed changed rows outside the namespace"
  local seeded; seeded="$(inside)"
  ok "seeded: 5 households as defined; the rest of the database is untouched"

  # the allow-list path: everyone listed with an account, never the load set's reserved addresses
  su "insert into private.allowed_signups (entry) values ('@example.test'), ('@review.cellr.internal')" >/dev/null
  su "insert into auth.users (id, email) values ('aaaaaaaa-0000-0000-0000-00000000aaaa', 'second@review.cellr.internal')" >/dev/null
  start="$(outside)"
  REVIEW_MEMBER_EMAILS="" tool --mode seed >"$WORK/out" 2>&1 || fail "allow-list seed failed: $(cat "$WORK/out")"
  grep -q "1 reviewer(s) from the allow-list" "$WORK/out" || fail "unexpected reviewers: $(cat "$WORK/out")"
  [ "$(su "select count(*) from public.household_members m join auth.users u on u.id = m.user_id where m.household_id::text like '$NS' and u.email like '%.test'")" = 0 ] || fail "a reserved test address became a reviewer"
  ok "allow-list: the listed person with an account, not the load set's test people"
  REVIEW_MEMBER_EMAILS="user1@example.test" tool --mode seed >/dev/null 2>&1 || fail "seed failed"
  [ "$(inside)" = "$seeded" ] || fail "seeding again did not give the same rows"

  # ---- 3. through row-level security
  [ "$(as_user 1 "select count(*) from public.households where id::text like '$NS'")" = 5 ] || fail "the reviewer does not see the cellars"
  [ "$(as_user 2 "select count(*) from public.households where id::text like '$NS'")" = 0 ] || fail "someone else sees a review cellar"
  [ "$(as_user 2 "select count(*) from public.bottles where household_id::text like '$NS'")" = 0 ] || fail "someone else sees review bottles"
  [ "$(as_user 1 "select count(*) from public.bottles where household_id = '$SMALL' and status = 'in_cellar'")" = 14 ] || fail "the small cellar is not 14 bottles for its reviewer"
  ok "row-level security: a reviewer sees them, nobody else does"

  # ---- 4. a review session, then the reset
  as_user 1 "update public.profiles set active_household_id = '$SMALL' where id = test.uid(1)" >/dev/null
  as_user 1 "insert into public.bottles (household_id, vintage_id) select '$SMALL', vintage_id from public.bottles where household_id = '$SMALL' limit 1" >/dev/null
  as_user 1 "update public.bottles set status = 'opened', opened_at = now() where id = (select id from public.bottles where household_id = '$SMALL' and status = 'in_cellar' and location_id is not null order by id limit 1)" >/dev/null
  as_user 1 "update public.cellar_locations set label = 'Hernoemd' where household_id = '$SMALL'" >/dev/null
  as_user 1 "update public.households set name = 'Mijn eigen naam' where id = '$SMALL'" >/dev/null
  as_user 1 "insert into public.producers (name, status, owner_household_id, origin) values ('Eigen producent', 'provisional', '$SMALL', 'user_entered')" >/dev/null
  as_user 1 "insert into public.wines (producer_id, name, wine_type, status, owner_household_id, origin) select id, 'Eigen wijn', 'red', 'provisional', '$SMALL', 'user_entered' from public.producers where name = 'Eigen producent'" >/dev/null
  [ "$(inside)" != "$seeded" ] || fail "the session changed nothing (the test is not testing)"
  tool --mode check >"$WORK/out" 2>&1 || fail "check failed"
  grep -q "small: changed since the seed" "$WORK/out" || fail "the check did not see the change: $(cat "$WORK/out")"
  REVIEW_MEMBER_EMAILS="user1@example.test" tool --mode seed >"$WORK/out" 2>&1 || fail "reset failed: $(cat "$WORK/out")"
  grep -q "5 household(s) removed, 5 written" "$WORK/out" || fail "unexpected: $(cat "$WORK/out")"
  [ "$(inside)" = "$seeded" ] || fail "the reset did not bring every row back with the same id"
  [ "$(su "select active_household_id from public.profiles where id = test.uid(1)")" = "$SMALL" ] || fail "the reset moved the reviewer out of the cellar they were in"
  [ "$(outside)" = "$start" ] || fail "the reset changed rows outside the namespace"
  su "update public.bottles set purchase_price_cents = coalesce(purchase_price_cents, 0) + 1 where id = (select id from public.bottles where household_id = '$SMALL' order by id limit 1)" >/dev/null
  tool --mode check >"$WORK/out" 2>&1 || fail "check failed"
  grep -q "small: changed since the seed (bottles)" "$WORK/out" || fail "the check did not see a changed price: $(cat "$WORK/out")"
  REVIEW_MEMBER_EMAILS="user1@example.test" tool --mode seed >/dev/null 2>&1 || fail "reset failed"
  tool --mode check >"$WORK/out" 2>&1 || fail "check failed"
  [ "$(grep -c "as seeded" "$WORK/out")" = 5 ] || fail "not as seeded after the reset: $(cat "$WORK/out")"
  ok "after a session the reset brings every row back (same ids); the reviewer stays where they were; a changed price is seen"

  # ---- 5. another household's row points at a review row
  local own="aaaaaaaa-1111-4111-8111-000000000001" vintage reviewed valuation
  su "insert into public.households (id, name, created_by) values ('$own', 'Eigen huishouden', test.uid(1))" >/dev/null
  su "insert into public.household_members (household_id, user_id, role) values ('$own', test.uid(1), 'owner') on conflict do nothing" >/dev/null
  vintage="$(su "select v.id from public.wine_vintages v join public.wines w on w.id = v.wine_id where w.owner_household_id = '$SMALL' order by v.id limit 1")"
  valuation="insert into public.vintage_valuations (household_id, vintage_id, low_cents, high_cents, currency) values ('$own', '$vintage', 1000, 2000, 'EUR')"
  # Since 0074 the household-scope trigger refuses such a row: where it is there, that refusal is shown first. The
  # row stands for one written before 0074, so it goes in with THAT trigger off and nothing else. Not with
  # session_replication_role: that also puts the foreign key's trigger to sleep, and with it the lock on the review
  # vintage that a seed running at the same time has to wait for (the seed then runs past the write below).
  local scoped
  scoped="$(su "select count(*) from pg_trigger where tgname = 'catalog_scope' and tgrelid = 'public.vintage_valuations'::regclass and not tgisinternal")"
  scope() { if [ "$scoped" = 1 ]; then su "alter table public.vintage_valuations $1 trigger catalog_scope" >/dev/null; fi; }
  if [ "$scoped" = 1 ]; then
    if su "$valuation" >"$WORK/out" 2>&1; then fail "the database let another household value a review vintage"; fi
    grep -q "catalog_scope_mismatch" "$WORK/out" || fail "wrong refusal by the database: $(cat "$WORK/out")"
    [ "$(su "select count(*) from public.vintage_valuations where household_id = '$own'")" = 0 ] || fail "the refused valuation is there"
  fi
  scope disable
  su "$valuation" >/dev/null
  scope enable
  start="$(outside)"; reviewed="$(inside)"
  for mode in seed remove; do
    if REVIEW_MEMBER_EMAILS="user1@example.test" tool --mode "$mode" >"$WORK/out" 2>&1; then fail "$mode ran while another household's valuation points at a review vintage"; fi
    grep -q "1 row(s) outside the review namespace point at review rows" "$WORK/out" && grep -q "public.vintage_valuations -> public.wine_vintages" "$WORK/out" || fail "wrong refusal: $(cat "$WORK/out")"
  done
  tool --mode check >"$WORK/out" 2>&1 || fail "check failed"
  grep -q "1 row(s) outside the namespace point at review rows" "$WORK/out" || fail "the check did not report it: $(cat "$WORK/out")"
  [ "$(su "select count(*) from public.vintage_valuations where household_id = '$own'")" = 1 ] || fail "the valuation is gone"
  [ "$(inside)" = "$reviewed" ] && [ "$(outside)" = "$start" ] || fail "a refused run changed something"
  # the same valuation, written by someone else while the seed runs: committed only after the seed has begun
  su "delete from public.vintage_valuations where household_id = '$own'" >/dev/null
  scope disable
  psql "$PGURL" -X -q -v ON_ERROR_STOP=1 -c "begin; $valuation; select pg_sleep(6); commit;" >"$WORK/writer" 2>&1 &
  local writer=$!
  sleep 1
  if REVIEW_MEMBER_EMAILS="user1@example.test" tool --mode seed >"$WORK/out" 2>&1; then fail "the seed ran past a valuation written while it ran"; fi
  wait "$writer" || fail "the concurrent write failed: $(cat "$WORK/writer")"
  scope enable
  grep -q "point at review rows" "$WORK/out" || fail "wrong refusal: $(cat "$WORK/out")"
  [ "$(su "select count(*) from public.vintage_valuations where household_id = '$own'")" = 1 ] || fail "the valuation written meanwhile is gone"
  su "delete from public.vintage_valuations where household_id = '$own'" >/dev/null
  start="$(outside)"
  ok "a valuation of a review vintage in another household: seed and remove refuse, also when it is written during the run"

  # ---- 6. a household in the namespace that is not this tool's
  su "insert into public.households (id, name, created_by) values ('eeeeeeee-0000-4000-8000-0000000000fe', 'Not ours', test.uid(2))" >/dev/null
  local with_foreign; with_foreign="$(inside)"
  for mode in seed remove check; do
    if REVIEW_MEMBER_EMAILS="user1@example.test" tool --mode "$mode" >"$WORK/out" 2>&1; then fail "$mode ran with a foreign household in the namespace"; fi
    grep -q "were not made by this tool" "$WORK/out" || fail "wrong refusal: $(cat "$WORK/out")"
  done
  [ "$(inside)" = "$with_foreign" ] || fail "a refused run changed the namespace"
  su "delete from public.households where id = 'eeeeeeee-0000-4000-8000-0000000000fe'" >/dev/null
  ok "a foreign household in the namespace: every mode refuses"

  # ---- 7. removed
  tool --mode remove >"$WORK/out" 2>&1 || fail "remove failed: $(cat "$WORK/out")"
  [ "$(review_households)" = 0 ] || fail "review households are left"
  [ "$(su "select count(*) from public.wines where owner_household_id::text like '$NS'") $(su "select count(*) from public.bottles where household_id::text like '$NS'")" = "0 0" ] || fail "review rows are left"
  [ "$(outside)" = "$start" ] || fail "removing changed rows outside the namespace"
  tool --mode remove >/dev/null 2>&1 || fail "removing twice failed"
  ok "removed: the namespace is empty, the rest untouched"
  stop_temp_cluster
}

rehearse 25487 99999999999999 "every migration"
rehearse 25488 20261215000065 "every migration before 0065"
echo "review seed rehearsal: PASS"
