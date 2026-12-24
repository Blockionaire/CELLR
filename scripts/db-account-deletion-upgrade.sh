#!/usr/bin/env bash
# Rehearses migration 0085 on a THROWAWAY database that already holds households, the way production does:
# built with every migration before 0085, filled through the app's own functions, and only then upgraded.
#
#   1. Before: households of every history: one only its creator was ever in; one shared now; one someone joined and
#      left; one with an invite never used; one with an invite that expired unused; one with an invite used and then
#      expired; one where someone wrote in the creator's notes and left, and the owner then deleted the used invite
#      (no trace of them is left); and five only their creator is in, each with one trace of someone else: a bottle
#      opened by someone no longer there, a bottle nobody knows who added, someone else's label photo, wish or
#      tasting. Bottles in the cellar, opened, gifted and removed, with notes and blank notes; wishes with notes; in
#      the shared household also a bottle nobody knows who added, and one member's photo, tasting and opening on the
#      other's bottles; library photos used for pictures. Every bottle and wish is given its own updated_at far in the
#      past. A picture is taken of every row.
#   2. 0085 is applied: THIS IS WHAT A RELEASE DEPLOYS.
#   3. No note from before gets an author, in any household: nothing the database holds proves who wrote it (see the
#      household where every trace of a second writer was removed). Every column of every bottle and wish is the same
#      as before, updated_at included. Every picture's sources are known.
#   4. Afterwards a member of the shared household writes notes, and then their sign-in is deleted (as the server does
#      at the end of an account deletion): who added, opened or wrote what of theirs is nobody now, and when every
#      bottle and wish last changed, the other member's included, is still what it was.
# Never point it at a real database: it builds its own.   bash scripts/db-account-deletion-upgrade.sh
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
# shellcheck source=lib/temp-cluster.sh
source "$ROOT/scripts/lib/temp-cluster.sh"
WORK="$(mktemp -d)"
cleanup() { stop_temp_cluster; rm -rf "$WORK"; }
trap cleanup EXIT
fail() { echo "✗ $1" >&2; exit 1; }   # stderr: seen also where stdout is discarded
su() { psql "$PGURL" -X -qtA -v ON_ERROR_STOP=1 -c "$1"; }
apply() { "${PSQL[@]}" -X -q -v ON_ERROR_STOP=1 -f "$1" >/dev/null 2>"$WORK/apply.err"; }
# as N "SQL": one transaction as member N; the last line of output
as() {
  local out
  out="$(psql "$PGURL" -X -qtA -v ON_ERROR_STOP=1 -c "begin; select test.as_user($1); $2; commit;")" || fail "as $1: $2"
  printf '%s
' "$out" | { grep -v '^$' || true; } | tail -n 1
}

MIGRATION="20270104000085"
start_temp_cluster 25493
apply "$ROOT/supabase/tests/shim.sql"
for f in "$ROOT"/supabase/migrations/*.sql; do
  [ "$(basename "$f" | cut -c1-14)" -lt "$MIGRATION" ] || continue
  apply "$f" || { cat "$WORK/apply.err"; fail "could not build the database as it was: $(basename "$f")"; }
done
psql "$PGURL" -X -q -v ON_ERROR_STOP=1 -f "$ROOT/supabase/tests/_framework.sql" >/dev/null 2>&1
su "select test.mk_users(11)" >/dev/null

# ---- 1. Households of every history ---------------------------------------------------------------------------------
# household NAME CREATOR: made by its creator, with a wine and a vintage of its own; prints "household vintage wine"
household() {
  as "$2" "create temporary table h on commit drop as select public.create_household('$1') as id;
    create temporary table p on commit drop as
      with x as (insert into public.producers (name, country_code, owner_household_id)
                 select 'Domaine $1', 'FR', id from h returning id) select id from x;
    create temporary table w on commit drop as
      with x as (insert into public.wines (producer_id, name, wine_type, country_code, owner_household_id)
                 select p.id, '$1', 'red', 'FR', h.id from p, h returning id) select id from x;
    create temporary table v on commit drop as
      with x as (insert into public.wine_vintages (wine_id, year) select id, 2019 from w returning id) select id from x;
    select (select id from h) || ' ' || (select id from v) || ' ' || (select id from w)"
}
invite() { as "$1" "select public.create_invite('$2')"; }
join() { as "$1" "select public.join_household('$2')" >/dev/null; }
# bottles N H V: member N adds bottles of every state, with notes, and a blank one; and a wish with a note
bottles() {
  as "$1" "insert into public.bottles (household_id, vintage_id, notes)
             select '$2', '$3', 'note ' || g || ' by $1' from generate_series(1, 4) g;
           insert into public.bottles (household_id, vintage_id, notes) values ('$2', '$3', '   '), ('$2', '$3', null);
           update public.bottles set status = 'opened'
            where id = (select id from public.bottles where household_id = '$2' and notes = 'note 1 by $1');
           update public.bottles set status = 'gifted'
            where id = (select id from public.bottles where household_id = '$2' and notes = 'note 2 by $1');
           update public.bottles set status = 'removed'
            where id = (select id from public.bottles where household_id = '$2' and notes = 'note 3 by $1')"
  as "$1" "insert into public.wishlist_items (household_id, wine_id, year, note)
             select '$2', w.wine_id, 2000 + $1, 'wish by $1' from public.wine_vintages w where w.id = '$3'" >/dev/null
}

read -r H_ALONE V_ALONE W_ALONE <<<"$(household "Alone ever" 1)"
bottles 1 "$H_ALONE" "$V_ALONE" >/dev/null

read -r H_SHARED V_SHARED W_SHARED <<<"$(household "Shared now" 2)"
join 3 "$(invite 2 "$H_SHARED")"
bottles 2 "$H_SHARED" "$V_SHARED" >/dev/null
bottles 3 "$H_SHARED" "$V_SHARED" >/dev/null

read -r H_LEFT V_LEFT _ <<<"$(household "Someone left" 4)"
join 5 "$(invite 4 "$H_LEFT")"
as 5 "delete from public.household_members where household_id = '$H_LEFT' and user_id = test.uid(5)" >/dev/null
bottles 4 "$H_LEFT" "$V_LEFT" >/dev/null

read -r H_UNUSED V_UNUSED _ <<<"$(household "Invite unused" 6)"
invite 6 "$H_UNUSED" >/dev/null
bottles 6 "$H_UNUSED" "$V_UNUSED" >/dev/null

read -r H_EXPIRED V_EXPIRED _ <<<"$(household "Invite expired unused" 7)"
invite 7 "$H_EXPIRED" >/dev/null
bottles 7 "$H_EXPIRED" "$V_EXPIRED" >/dev/null

read -r H_USEDEXP V_USEDEXP _ <<<"$(household "Invite used then expired" 8)"
join 9 "$(invite 8 "$H_USEDEXP")"
as 9 "delete from public.household_members where household_id = '$H_USEDEXP' and user_id = test.uid(9)" >/dev/null
bottles 8 "$H_USEDEXP" "$V_USEDEXP" >/dev/null
su "update public.household_invites set expires_at = now() - interval '1 day' where household_id in ('$H_EXPIRED', '$H_USEDEXP')" >/dev/null

# someone joined, wrote in the creator's bottle note and wish, and left; the owner then deleted the used invite, as an
# owner may: the household now looks as if only its creator was ever in it, and the words are partly someone else's
read -r H_ERASED V_ERASED _ <<<"$(household "Invite used then deleted" 10)"
join 11 "$(invite 10 "$H_ERASED")"
bottles 10 "$H_ERASED" "$V_ERASED" >/dev/null
as 11 "update public.bottles set notes = notes || ', and eleven wrote this'
        where household_id = '$H_ERASED' and notes = 'note 4 by 10';
       update public.wishlist_items set note = note || ', and eleven wrote this' where household_id = '$H_ERASED'" >/dev/null
as 11 "delete from public.household_members where household_id = '$H_ERASED' and user_id = test.uid(11)" >/dev/null
as 10 "delete from public.household_invites where household_id = '$H_ERASED'" >/dev/null
[ "$(su "select count(*) from public.household_invites where household_id = '$H_ERASED'")" = 0 ] \
  && [ "$(su "select count(*) from public.household_members where household_id = '$H_ERASED'")" = 1 ] \
  || fail "the household whose used invite was deleted was not made as meant"

# alone now, but a bottle was opened by someone who was there and is gone (here the opened_by still shows it)
read -r H_TRACE V_TRACE _ <<<"$(household "A trace of someone" 5)"
bottles 5 "$H_TRACE" "$V_TRACE" >/dev/null
su "update public.bottles set opened_by = test.uid(9) where household_id = '$H_TRACE' and status = 'opened'" >/dev/null

# alone now, each with one other trace of someone else (put in by hand, the way history left it)
read -r H_NOADDER V_NOADDER _ <<<"$(household "Nobody knows who added" 6)"
bottles 6 "$H_NOADDER" "$V_NOADDER" >/dev/null
su "update public.bottles set added_by = null where household_id = '$H_NOADDER' and notes = 'note 4 by 6'" >/dev/null
read -r H_PHOTO V_PHOTO _ <<<"$(household "Photo by another" 7)"
bottles 7 "$H_PHOTO" "$V_PHOTO" >/dev/null
su "insert into public.bottle_images (household_id, side, original_path, created_by)
      values ('$H_PHOTO', 'front', '$H_PHOTO/other.jpg', test.uid(2))" >/dev/null
read -r H_WISH V_WISH W_WISH <<<"$(household "Wish by another" 8)"
bottles 8 "$H_WISH" "$V_WISH" >/dev/null
su "insert into public.wishlist_items (household_id, wine_id, year, note, added_by)
      values ('$H_WISH', '$W_WISH', 1990, 'wish by someone else', test.uid(2))" >/dev/null
read -r H_TASTING V_TASTING _ <<<"$(household "Tasting by another" 9)"
bottles 9 "$H_TASTING" "$V_TASTING" >/dev/null
su "insert into public.tastings (household_id, vintage_id, user_id, score, note)
      values ('$H_TASTING', '$V_TASTING', test.uid(2), 8, 'tasted by someone else')" >/dev/null

# the shared household: a bottle nobody knows who added; member 3 opens one of member 2's bottles, puts a label photo
# on another and writes a tasting
su "insert into public.bottles (household_id, vintage_id, notes) values ('$H_SHARED', '$V_SHARED', 'nobody knows who')" >/dev/null
as 3 "update public.bottles set status = 'opened'
       where id = (select id from public.bottles where household_id = '$H_SHARED' and notes = 'note 4 by 2')" >/dev/null
su "with i as (insert into public.bottle_images (household_id, side, original_path, created_by)
               values ('$H_SHARED', 'front', '$H_SHARED/by-three.jpg', test.uid(3)) returning id)
    update public.bottles set front_image_id = (select id from i)
     where household_id = '$H_SHARED' and notes = 'note 2 by 2'" >/dev/null
su "insert into public.tastings (household_id, vintage_id, bottle_id, user_id, score, note)
      select '$H_SHARED', '$V_SHARED', id, test.uid(3), 8, 'three tasted' from public.bottles
       where household_id = '$H_SHARED' and notes = 'note 4 by 2'" >/dev/null

# every household was made (a failure inside $(...) cannot stop the script itself)
for h in "$H_ALONE" "$H_SHARED" "$H_LEFT" "$H_UNUSED" "$H_EXPIRED" "$H_USEDEXP" "$H_ERASED" "$H_TRACE" "$H_NOADDER" "$H_PHOTO" "$H_WISH" "$H_TASTING"; do
  [[ "$h" =~ ^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$ ]] || fail "a household was not made: $h"
done

# library photos used for pictures: one alone, one mixed
# (three statements: an update in the same statement as the inserts would not see their rows)
su "insert into public.bottle_photo_submissions
      (user_id, source_wine_id, producer_text, wine_text, wine_type, photo_path, width, height, consent_granted_at, status)
    select test.uid(n), '$W_ALONE', 'Domaine', 'Wine', 'red', test.uid(n) || '/up-' || n || '.jpg', 1200, 1600, now(), 'approved'
      from generate_series(1, 3) n" >/dev/null
su "insert into public.wine_bottle_art (wine_id, path, content_type, width, height)
    select '$W_ALONE', '$W_ALONE/' || n || '.png', 'image/png', 600, 1600 from generate_series(1, 2) n" >/dev/null
su "update public.bottle_photo_submissions x
       set art_id = (select a.id from public.wine_bottle_art a
                      where a.path = '$W_ALONE/' || case when x.user_id = test.uid(1) then 1 else 2 end || '.png'),
           status = 'used'
     where x.source_wine_id = '$W_ALONE'" >/dev/null
[ "$(su "select count(*) from public.bottle_photo_submissions where art_id is not null")" = 3 ] \
  || fail "the library photos were not made into pictures as meant"

# every row its own moment, far back (the trigger that sets it held off for that)
su "alter table public.bottles disable trigger bottles_updated;
    alter table public.wishlist_items disable trigger wishlist_items_updated;
    update public.bottles b set updated_at = timestamptz '2020-01-01' + (x.n * interval '1 hour')
      from (select id, row_number() over (order by id) as n from public.bottles) x where x.id = b.id;
    update public.wishlist_items w set updated_at = timestamptz '2021-01-01' + (x.n * interval '1 hour')
      from (select id, row_number() over (order by id) as n from public.wishlist_items) x where x.id = w.id;
    alter table public.bottles enable trigger bottles_updated;
    alter table public.wishlist_items enable trigger wishlist_items_updated" >/dev/null

picture() {   # every column there was before 0085, of every bottle and wish; "people" names "-" for who added or opened
  local added="added_by" opened="opened_by"
  [ "${2:-}" = "people" ] && { added="'-'"; opened="'-'"; }
  su "select 'bottle', id, household_id, vintage_id, format_ml, status, location_id, loc_row, loc_col, loc_index,
             purchase_price_cents, currency, purchased_at, purchased_from, notes, front_image_id, back_image_id,
             bottle_style_override, $added, $opened, opened_at, created_at, updated_at
        from public.bottles order by id" >"$1"
  su "select 'wish', id, household_id, wine_id, year, note, max_price_cents, $added, created_at, updated_at
        from public.wishlist_items order by id" >>"$1"
}
picture "$WORK/before"
bottles_n=$(su "select count(*) from public.bottles"); wishes_n=$(su "select count(*) from public.wishlist_items")
[ "$bottles_n" = 79 ] && [ "$wishes_n" = 14 ] || fail "the database from before was not built as meant ($bottles_n bottles, $wishes_n wishes)"
echo "• before 0085: 12 households of every history, $bottles_n bottles (in the cellar, opened, gifted, removed; blank notes; one nobody knows who added), $wishes_n wishes, label photos and tastings, 2 pictures from 3 library photos"

# ---- 2. 0085 ------------------------------------------------------------------------------------------------------
apply "$ROOT/supabase/migrations/${MIGRATION}_account_content_deletion.sql" || { cat "$WORK/apply.err"; fail "0085 did not apply"; }
for f in "$ROOT"/supabase/migrations/*.sql; do
  [ "$(basename "$f" | cut -c1-14)" -gt "$MIGRATION" ] || continue
  apply "$f" || { cat "$WORK/apply.err"; fail "a later migration did not apply: $(basename "$f")"; }
done

# ---- 3. What it did ------------------------------------------------------------------------------------------------
picture "$WORK/after"
diff -u "$WORK/before" "$WORK/after" >"$WORK/diff" || { head -40 "$WORK/diff"; fail "0085 changed a bottle or a wish (updated_at included)"; }
echo "• after 0085: every bottle and wish has every column as before, updated_at included"

[ "$(su "select count(*) from public.bottles where notes_by is not null")" = 0 ] \
  && [ "$(su "select count(*) from public.wishlist_items where note_by is not null")" = 0 ] \
  || fail "a note from before 0085 got an author"
[ "$(su "select count(*) from public.bottles where household_id = '$H_ERASED' and notes like '%eleven wrote this'")" = 1 ] \
  && [ "$(su "select count(*) from public.wishlist_items where household_id = '$H_ERASED' and note like '%eleven wrote this'")" = 1 ] \
  || fail "the words someone else wrote in the household whose used invite was deleted are not there as before"
echo "• no note from before 0085 has an author, in any of the 12 households: also not where every trace of a second writer was removed, whose words therefore stay"
[ "$(su "select count(*) from private.bottle_art_sources")" = 3 ] \
  && [ "$(su "select count(distinct art_id) from private.bottle_art_sources")" = 2 ] \
  || fail "the pictures' sources were not all copied in"
echo "• every picture's sources are known: 3 photos, 2 pictures"

# ---- 4. A sign-in deleted afterwards --------------------------------------------------------------------------------
as 3 "update public.bottles set notes = 'three, on two''s bottle'
       where household_id = '$H_SHARED' and added_by = test.uid(2) and notes = '   '" >/dev/null
as 3 "insert into public.wishlist_items (household_id, wine_id, year, note) values ('$H_SHARED', '$W_SHARED', 1999, 'three wants')" >/dev/null
three() {   # what names member 3: bottles added, opened, notes written; wishes added, notes written; photos; tastings
  su "select (select count(*) from public.bottles where added_by = test.uid(3)) || ' ' ||
             (select count(*) from public.bottles where opened_by = test.uid(3)) || ' ' ||
             (select count(*) from public.bottles where notes_by = test.uid(3)) || ' ' ||
             (select count(*) from public.wishlist_items where added_by = test.uid(3)) || ' ' ||
             (select count(*) from public.wishlist_items where note_by = test.uid(3)) || ' ' ||
             (select count(*) from public.bottle_images where created_by = test.uid(3)) || ' ' ||
             (select count(*) from public.tastings where user_id = test.uid(3))"
}
[ "$(three)" = "6 2 1 2 1 1 1" ] || fail "member 3's traces were not made as meant: $(three)"
picture "$WORK/signed-in" people
su "delete from auth.users where id = test.uid(3)" >/dev/null
picture "$WORK/signed-out" people
[ "$(three)" = "0 0 0 0 0 0 0" ] || fail "something still names the deleted sign-in: $(three)"
diff -u "$WORK/signed-in" "$WORK/signed-out" >"$WORK/diff" \
  || { head -40 "$WORK/diff"; fail "deleting a sign-in changed a bottle or a wish beyond who it names (updated_at included)"; }
[ "$(su "select count(*) from public.bottles where household_id = '$H_SHARED' and added_by is null")" = 7 ] \
  && [ "$(su "select count(*) from public.bottles where household_id = '$H_SHARED' and added_by = test.uid(2)")" = 6 ] \
  || fail "the shared household's bottles are not as meant after the sign-in went"
echo "• a member's sign-in deleted: what named them names nobody, and every bottle and wish (the other member's, gifted, removed and opened ones included) last changed when it did before"
before_edit="$(su "select updated_at from public.bottles where household_id = '$H_SHARED' and notes = 'note 3 by 2'")"
as 2 "update public.bottles set purchased_from = 'A shop' where household_id = '$H_SHARED' and notes = 'note 3 by 2'" >/dev/null
[ "$(su "select updated_at > timestamptz '$before_edit' from public.bottles where household_id = '$H_SHARED' and notes = 'note 3 by 2'")" = t ] \
  || fail "a normal edit did not move when the bottle last changed"
echo "• a normal edit still moves it"
echo "0085 names no author for a note from before it and leaves every row as it was; deleting a sign-in later keeps when every row last changed"
