#!/usr/bin/env bash
# Folders for the wishlist (migration 0102) in separate database sessions that commit for real:
#   a. a folder being deleted while two wines are merged of which a wish is in it: the merge waits for the deletion before it
#      holds a wish, then goes on; the wish is on the wine that stays, in no folder; no deadlock;
#   b. the merge first: the deletion waits for it, then empties the folder of the moved wish; nothing is lost;
#   c. two folders made at once in a household with 49: one is made, the other is refused (wish_folders_full);
#   d. a wish moved into a folder that is being deleted: the move waits, and is then refused (the folder is gone).
# Uses a throwaway Postgres like scripts/db-test.sh; never point it anywhere else.
#   bash scripts/db-wish-folders-concurrency.sh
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
# one transaction of user 1, the second session of a race; with SESSION_ACTOR=as_server the server's, which is who merges
second() { PGAPPNAME=cellr_second psql "$PGURL" -X -qtA -v ON_ERROR_STOP=1 -c "begin; select test.${SESSION_ACTOR:-as_user}(1); $1; commit;" 2>&1; }

start_temp_cluster 25502
apply_schema "$ROOT" >/dev/null 2>&1 || fail "the schema did not apply"
psql "$PGURL" -X -q -v ON_ERROR_STOP=1 -f "$ROOT/supabase/tests/_framework.sql" >/dev/null 2>&1
su "select test.mk_users(1)" >/dev/null
su "create function test.as_server(n int) returns void language plpgsql as \$\$ begin perform test.as_service(); end \$\$" >/dev/null
psql "$PGURL" -X -qtA -v ON_ERROR_STOP=1 -c "begin; select test.as_user(1); select public.create_household('One'); commit;" >/dev/null
H="$(su "select id from public.households")"

# the merge as the app asks for it: the server, for user 1
merge() { echo "select public.merge_wines_as_user(test.uid(1), '$1', '$2')"; }
wine() {
  su "with p as (insert into public.producers (name, country_code, owner_household_id) values ('Domaine $1', 'FR', '$H') returning id)
      insert into public.wines (producer_id, name, wine_type, country_code, owner_household_id)
      select id, '$1', 'red', 'FR', '$H' from p returning id"
}
folder() { su "insert into public.wish_folders (household_id, name) values ('$H', '$1') returning id"; }
wish() { su "insert into public.wishlist_items (household_id, wine_id, year, note, folder_id) values ('$H', '$1', 2018, '$2', '$3') returning id"; }
# the wishes for a wine: note and folder
wishes_of() { su "select coalesce(string_agg(note || '/' || coalesce(folder_id::text, 'none'), ','), '') from public.wishlist_items where wine_id = '$1'"; }
clean() { ! grep -qiE "error|deadlock" "$@"; }

# ---- a. the deletion first ----------------------------------------------------------------------------------------
A_W="$(wine "Extra A")"; B_W="$(wine "Right A")"; F="$(folder "Folder A")"; wish "$A_W" keep "$F" >/dev/null
gate_close
held 1 "delete from public.wish_folders where id = '$F'" "select 1" >"$OUT/delete" &
A=$!
parked "$A"
SESSION_ACTOR=as_server second "$(merge "$A_W" "$B_W")" >"$OUT/merge" &
B=$!
blocked_or_done "$B"
[ "$BLOCKED" = 1 ] || { cat "$OUT/merge"; fail "a: the merge did not wait for the folder being deleted"; }
gate_open
wait "$A"; wait "$B" || true
clean "$OUT/delete" "$OUT/merge" || { cat "$OUT/delete" "$OUT/merge"; fail "a: the deletion or the merge failed"; }
[ "$(wishes_of "$B_W")" = "keep/none" ] || fail "a: the wish is not on the wine that stays, in no folder: $(wishes_of "$B_W")"
ok "a: a folder being deleted: the merge waits for it, and the wish moves along without a folder"

# ---- b. the merge first -------------------------------------------------------------------------------------------
A_W="$(wine "Extra B")"; B_W="$(wine "Right B")"; F="$(folder "Folder B")"; wish "$A_W" keep "$F" >/dev/null
gate_close
SESSION_ACTOR=as_server held 1 "$(merge "$A_W" "$B_W")" "select 1" >"$OUT/merge" &
A=$!
parked "$A"
second "delete from public.wish_folders where id = '$F'" >"$OUT/delete" &
B=$!
blocked_or_done "$B"
[ "$BLOCKED" = 1 ] || { cat "$OUT/delete"; fail "b: the deletion did not wait for the merge"; }
gate_open
wait "$A"; wait "$B" || true
clean "$OUT/delete" "$OUT/merge" || { cat "$OUT/delete" "$OUT/merge"; fail "b: the merge or the deletion failed"; }
[ "$(su "select count(*) from public.wish_folders where id = '$F'")" = 0 ] || fail "b: the folder is still there"
[ "$(wishes_of "$B_W")" = "keep/none" ] || fail "b: the moved wish still names the folder, or is gone: $(wishes_of "$B_W")"
ok "b: a merge under way: the deletion waits for it, and the moved wish stays, in no folder"

# ---- c. two at once with 49 ----------------------------------------------------------------------------------------
su "delete from public.wish_folders; insert into public.wish_folders (household_id, name) select '$H', 'Folder ' || i from generate_series(1, 49) i" >/dev/null
gate_close
held 1 "insert into public.wish_folders (household_id, name) values ('$H', 'First')" "select 1" >"$OUT/first" &
A=$!
parked "$A"
second "insert into public.wish_folders (household_id, name) values ('$H', 'Second')" >"$OUT/second" &
B=$!
blocked_or_done "$B"
[ "$BLOCKED" = 1 ] || { cat "$OUT/second"; fail "c: the second folder did not wait for the first"; }
gate_open
wait "$A"; wait "$B" || true
clean "$OUT/first" || { cat "$OUT/first"; fail "c: the first folder failed"; }
grep -q wish_folders_full "$OUT/second" || { cat "$OUT/second"; fail "c: the second folder was not refused as one too many"; }
[ "$(su "select count(*) from public.wish_folders")" = 50 ] || fail "c: not 50 folders: $(su "select count(*) from public.wish_folders")"
ok "c: two folders at once with 49 there: one is made, one is refused"

# ---- d. a wish moved into a folder that goes ------------------------------------------------------------------------
su "delete from public.wish_folders" >/dev/null
A_W="$(wine "Wine D")"; F="$(folder "Folder D")"; G="$(folder "Folder D2")"; W="$(wish "$A_W" keep "$G")"
gate_close
held 1 "delete from public.wish_folders where id = '$F'" "select 1" >"$OUT/delete" &
A=$!
parked "$A"
second "update public.wishlist_items set folder_id = '$F' where id = '$W'" >"$OUT/move" &
B=$!
blocked_or_done "$B"
[ "$BLOCKED" = 1 ] || { cat "$OUT/move"; fail "d: the move did not wait for the folder being deleted"; }
gate_open
wait "$A"; wait "$B" || true
clean "$OUT/delete" || { cat "$OUT/delete"; fail "d: the deletion failed"; }
grep -q wishlist_items_folder_fkey "$OUT/move" || { cat "$OUT/move"; fail "d: the move into a folder that is gone was not refused"; }
[ "$(wishes_of "$A_W")" = "keep/$G" ] || fail "d: the wish is not where it was: $(wishes_of "$A_W")"
ok "d: a wish moved into a folder being deleted: the move waits and is refused; the wish stays where it was"
echo "✓ wish folders under concurrency"
