#!/usr/bin/env bash
# A profile photo put on a profile at the moment its owner's account deletion takes it (migration 0089), in separate
# database sessions that commit for real:
#   a. the new photo is under way first (it passed the check before the deletion began, and holds the profile): the
#      deletion waits for it, then takes THAT photo off the profile and lists its file; nothing is left on the profile;
#   b. the deletion is under way first (it holds the profile): the new photo waits for it, and is then refused
#      (account_deleting); the profile names no photo;
#   c. 10 rounds of a new photo and the deletion's start (its step, then the taking) at once, in no order: no
#      deadlock, no error but the refusal, and afterwards the profile names no photo, and the photo that was put on
#      it, if any, is listed: never a photo that nothing lists.
# Merging two wines (migration 0089) at the moment a wish is added to one of them:
#   d. a wish being added to the wine that stays, for the year the extra is wished for: the merge waits for it, is
#      then undone as a whole (40001, nothing changed), and trying again refuses it (the notes differ); both notes are
#      still there;
#   e. a wish being added to the extra: the merge waits for it and moves it with the rest, note and all.
# Uses a throwaway Postgres like scripts/db-test.sh; never point it anywhere else.
#   bash scripts/db-avatar-and-merge-concurrency.sh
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
ok() { echo "✓ $1"; }

su() { psql "$PGURL" -X -qtA -v ON_ERROR_STOP=1 -c "$1"; }
U1="test.uid(1)"

start_temp_cluster 25495
apply_schema "$ROOT" >/dev/null 2>&1 || fail "the schema did not apply"
psql "$PGURL" -X -q -v ON_ERROR_STOP=1 -f "$ROOT/supabase/tests/_framework.sql" >/dev/null 2>&1
su "select test.mk_users(1)" >/dev/null
# the server, for held(): one transaction as the service role
su "create function test.as_server(n int) returns void language plpgsql as \$\$ begin perform test.as_service(); end \$\$" >/dev/null

photo() { su "select $U1 || '/' || gen_random_uuid() || '.jpg'"; }
on_profile() { su "select coalesce(avatar_path, 'none') from public.profiles where id = $U1"; }
listed() { su "select count(*) from private.storage_deletions where bucket = 'user-avatars' and path = '$1' and user_id = $U1"; }
# user 1's deletion begins (they are in no household: one step, and it is done) and every earlier one is forgotten
begin_deletion() {
  su "delete from private.account_deletions; delete from private.storage_deletions" >/dev/null
  psql "$PGURL" -X -qtA -v ON_ERROR_STOP=1 -c "begin; select test.as_service(); select public.account_deletion_step($U1, 50); commit;" \
    | grep -q '"done": true' || fail "the deletion's step did not finish"
}
assign() { echo "update public.profiles set avatar_path = '$1' where id = $U1"; }
TAKE="select public.account_avatar_take($U1)"

# ---- a. the new photo first ---------------------------------------------------------------------------------------
su "delete from private.account_deletions; update public.profiles set avatar_path = null where id = $U1" >/dev/null
P="$(photo)"
gate_close
held 1 "$(assign "$P")" "select 1" >"$OUT/assign" &
A=$!
parked "$A"
begin_deletion
PGAPPNAME=cellr_second psql "$PGURL" -X -qtA -c "begin; select test.as_service(); $TAKE; commit;" >"$OUT/take" 2>&1 &
B=$!
blocked_or_done "$B"
[ "$BLOCKED" = 1 ] || { cat "$OUT/take"; fail "a: the deletion did not wait for the photo under way"; }
gate_open
wait "$A"; wait "$B"
grep -qi error "$OUT/assign" "$OUT/take" && { cat "$OUT/assign" "$OUT/take"; fail "a: the photo or the deletion failed"; }
grep -qF "$P" "$OUT/take" || { cat "$OUT/take"; fail "a: the deletion did not take the photo put on meanwhile"; }
[ "$(on_profile)" = none ] || fail "a: the profile still names a photo: $(on_profile)"
[ "$(listed "$P")" = 1 ] || fail "a: the new photo's file is not listed"
case "$(psql "$PGURL" -X -qtA -c "begin; select test.as_service(); select public.account_deletion_ready($U1)::text; commit;")" in
  *'"ready": false'*'"files": 1'*|*'"files": 1'*'"ready": false'*) ;;
  *) fail "a: the last check did not count the listed photo" ;;
esac
ok "a: a photo under way first: the deletion waits for it, takes it off the profile and lists its file"

# ---- b. the deletion first ----------------------------------------------------------------------------------------
su "delete from private.account_deletions" >/dev/null
OLD="$(photo)"
su "$(assign "$OLD")" >/dev/null
begin_deletion
P="$(photo)"
gate_close
SESSION_ACTOR=as_server held 0 "$TAKE" "select 1" >"$OUT/take" &
A=$!
parked "$A"
PGAPPNAME=cellr_second psql "$PGURL" -X -qtA -c "begin; select test.as_user(1); $(assign "$P"); commit;" >"$OUT/assign" 2>&1 &
B=$!
blocked_or_done "$B"
[ "$BLOCKED" = 1 ] || { cat "$OUT/assign"; fail "b: the new photo did not wait for the deletion under way"; }
gate_open
wait "$A"; wait "$B" || true
grep -q account_deleting "$OUT/assign" || { cat "$OUT/assign"; fail "b: the new photo was not refused"; }
grep -qF "$OLD" "$OUT/take" || { cat "$OUT/take"; fail "b: the deletion did not take the photo the profile named"; }
[ "$(on_profile)" = none ] || fail "b: the profile names a photo: $(on_profile)"
[ "$(listed "$OLD")" = 1 ] || fail "b: the old photo's file is not listed"
ok "b: the deletion first: the new photo waits for it and is refused; the photo it took is listed"

# ---- c. both at once, in no order ----------------------------------------------------------------------------------
for round in $(seq 1 10); do
  su "delete from private.account_deletions; delete from private.storage_deletions" >/dev/null
  su "$(assign "$(photo)")" >/dev/null
  P="$(photo)"
  psql "$PGURL" -X -qtA -c "begin; select test.as_user(1); $(assign "$P"); commit;" >"$OUT/assign" 2>&1 &
  A=$!
  ( psql "$PGURL" -X -qtA -c "begin; select test.as_service(); select public.account_deletion_step($U1, 50); commit;" >"$OUT/take" 2>&1
    psql "$PGURL" -X -qtA -c "begin; select test.as_service(); $TAKE; commit;" >>"$OUT/take" 2>&1 ) &
  B=$!
  wait "$A" || true; wait "$B" || true
  if grep -qi error "$OUT/assign"; then
    grep -q account_deleting "$OUT/assign" || { cat "$OUT/assign"; fail "c: round $round: the new photo failed otherwise"; }
    [ "$(listed "$P")" = 0 ] || fail "c: round $round: a refused photo was listed as if it had been on the profile"
  else
    [ "$(listed "$P")" = 1 ] || fail "c: round $round: the new photo got on the profile and its file is not listed"
  fi
  grep -qi error "$OUT/take" && { cat "$OUT/take"; fail "c: round $round: the deletion failed"; }
  [ "$(on_profile)" = none ] || fail "c: round $round: the profile still names a photo: $(on_profile)"
done
ok "c: 10 rounds of a new photo and the deletion's start at once: no deadlock, every photo that got on the profile is listed"

# ---- d and e: merging two wines while a wish is added -------------------------------------------------------------
su "delete from private.account_deletions; delete from private.storage_deletions" >/dev/null
H="$(psql "$PGURL" -X -qtA -v ON_ERROR_STOP=1 -c "begin; select test.as_user(1); select public.create_household('Merging'); commit;" | grep -E '^[0-9a-f-]{36}$')"
[ -n "$H" ] || fail "d: no household"
wine() {
  su "with p as (insert into public.producers (name, country_code, owner_household_id) values ('Domaine $1', 'FR', '$H') returning id)
      insert into public.wines (producer_id, name, wine_type, country_code, owner_household_id)
      select id, '$1', 'red', 'FR', '$H' from p returning id"
}
wish() { echo "insert into public.wishlist_items (household_id, wine_id, year, note) values ('$H', '$1', $2, '$3')"; }
merge() { psql "$PGURL" -X -qtA -v ON_ERROR_STOP=1 -c "begin; select test.as_service(); select public.merge_wines_as_user($U1, '$1', '$2'); commit;" 2>&1; }
notes_of() { su "select coalesce(string_agg(note, ',' order by note), '') from public.wishlist_items where wine_id = '$1'"; }

# d. a wish being added to the wine that stays
A_W="$(wine "Extra D")"; B_W="$(wine "Right D")"
psql "$PGURL" -X -qtA -v ON_ERROR_STOP=1 -c "begin; select test.as_user(1); $(wish "$A_W" 2018 'mine'); commit;" >/dev/null
gate_close
held 1 "$(wish "$B_W" 2018 'theirs')" "select 1" >"$OUT/wish" &
A=$!
parked "$A"
( export PGAPPNAME=cellr_second; merge "$A_W" "$B_W" >"$OUT/merge" ) &
B=$!
blocked_or_done "$B"
[ "$BLOCKED" = 1 ] || { cat "$OUT/merge"; fail "d: the merge did not wait for the wish being added"; }
gate_open
wait "$A"; wait "$B" || true
grep -qi error "$OUT/wish" && { cat "$OUT/wish"; fail "d: the new wish failed"; }
grep -q "merge_wishes_changed" "$OUT/merge" || { cat "$OUT/merge"; fail "d: the merge went through and dropped the extra's wish"; }
[ "$(su "select count(*) from public.wines where id = '$A_W'")" = 1 ] || fail "d: the extra is gone"
[ "$(notes_of "$A_W")" = "mine" ] || fail "d: the extra's note is lost: '$(notes_of "$A_W")'"
[ "$(notes_of "$B_W")" = "theirs" ] || fail "d: the new wish is not there"
merge "$A_W" "$B_W" >"$OUT/merge" || true
grep -q "wish_notes_differ" "$OUT/merge" || { cat "$OUT/merge"; fail "d: trying again did not refuse the merge"; }
ok "d: a wish added to the wine that stays during the merge: the merge waits, is undone, and the next try is refused; no note lost"

# e. a wish being added to the extra
A_W="$(wine "Extra E")"; B_W="$(wine "Right E")"
gate_close
held 1 "$(wish "$A_W" 2019 'new on the extra')" "select 1" >"$OUT/wish" &
A=$!
parked "$A"
( export PGAPPNAME=cellr_second; merge "$A_W" "$B_W" >"$OUT/merge" ) &
B=$!
blocked_or_done "$B"
[ "$BLOCKED" = 1 ] || { cat "$OUT/merge"; fail "e: the merge did not wait for the wish being added"; }
gate_open
wait "$A"; wait "$B"
grep -qi error "$OUT/wish" "$OUT/merge" && { cat "$OUT/wish" "$OUT/merge"; fail "e: the wish or the merge failed"; }
[ "$(su "select count(*) from public.wines where id = '$A_W'")" = 0 ] || fail "e: the extra was not merged"
[ "$(notes_of "$B_W")" = "new on the extra" ] || fail "e: the wish added during the merge was lost: '$(notes_of "$B_W")'"
ok "e: a wish added to the extra during the merge: the merge waits for it and moves it, note and all"
