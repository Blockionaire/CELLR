#!/usr/bin/env bash
# Rehearses migration 0085's backfill on a THROWAWAY database that already holds households, the way production does:
# built with every migration before 0085, filled through the app's own functions, and only then upgraded.
#
#   1. Before: households of every history: one only its creator was ever in; one shared now; one someone joined and
#      left; one with an invite never used; one with an invite that expired unused; one with an invite used and then
#      expired; one only its creator is in but where a bottle was opened by someone no longer there. Bottles in the
#      cellar, opened, gifted and removed, with notes and blank notes; wishes with notes; library photos used for
#      pictures. Every bottle and wish is given its own updated_at far in the past. A picture is taken of every row.
#   2. 0085 is applied: THIS IS WHAT A RELEASE DEPLOYS.
#   3. A note gets an author only in the households where it is certain (only ever their creator, no invite used, no
#      trace of anyone else); everywhere else it has none. Blank notes have none. Every other column of every bottle
#      and wish is the same as before, updated_at included. Every picture's sources are known.
# Never point it at a real database: it builds its own.   bash scripts/db-account-deletion-upgrade.sh
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
# shellcheck source=lib/temp-cluster.sh
source "$ROOT/scripts/lib/temp-cluster.sh"
WORK="$(mktemp -d)"
cleanup() { stop_temp_cluster; rm -rf "$WORK"; }
trap cleanup EXIT
fail() { echo "✗ $1"; exit 1; }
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
su "select test.mk_users(9)" >/dev/null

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

read -r H_SHARED V_SHARED _ <<<"$(household "Shared now" 2)"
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

# alone now, but a bottle was opened by someone who was there and is gone (the invite was then deleted by hand: the
# one history the database cannot tell; here the opened_by still shows it)
read -r H_TRACE V_TRACE _ <<<"$(household "A trace of someone" 5)"
bottles 5 "$H_TRACE" "$V_TRACE" >/dev/null
su "update public.bottles set opened_by = test.uid(9) where household_id = '$H_TRACE' and status = 'opened'" >/dev/null

# library photos used for pictures: one alone, one mixed
su "
  with s as (insert into public.bottle_photo_submissions
               (user_id, source_wine_id, producer_text, wine_text, wine_type, photo_path, width, height, consent_granted_at, status)
             select test.uid(n), '$W_ALONE', 'Domaine', 'Wine', 'red', test.uid(n) || '/up-' || n || '.jpg', 1200, 1600, now(), 'approved'
               from generate_series(1, 3) n returning id, user_id),
       a as (insert into public.wine_bottle_art (wine_id, path, content_type, width, height)
             select '$W_ALONE', '$W_ALONE/' || n || '.png', 'image/png', 600, 1600 from generate_series(1, 2) n returning id, path)
  update public.bottle_photo_submissions x
     set art_id = (select id from a where path = '$W_ALONE/' || case when x.user_id = test.uid(1) then 1 else 2 end || '.png'),
         status = 'used'
   where x.id in (select id from s)" >/dev/null

# every row its own moment, far back (the trigger that sets it held off for that)
su "alter table public.bottles disable trigger bottles_updated;
    alter table public.wishlist_items disable trigger wishlist_items_updated;
    update public.bottles b set updated_at = timestamptz '2020-01-01' + (x.n * interval '1 hour')
      from (select id, row_number() over (order by id) as n from public.bottles) x where x.id = b.id;
    update public.wishlist_items w set updated_at = timestamptz '2021-01-01' + (x.n * interval '1 hour')
      from (select id, row_number() over (order by id) as n from public.wishlist_items) x where x.id = w.id;
    alter table public.bottles enable trigger bottles_updated;
    alter table public.wishlist_items enable trigger wishlist_items_updated" >/dev/null

picture() {   # every column there was before 0085, of every bottle and wish
  su "select 'bottle', id, household_id, vintage_id, format_ml, status, location_id, loc_row, loc_col, loc_index,
             purchase_price_cents, currency, purchased_at, purchased_from, notes, front_image_id, back_image_id,
             bottle_style_override, added_by, opened_by, opened_at, created_at, updated_at
        from public.bottles order by id" >"$1"
  su "select 'wish', id, household_id, wine_id, year, note, max_price_cents, added_by, created_at, updated_at
        from public.wishlist_items order by id" >>"$1"
}
picture "$WORK/before"
bottles_n=$(su "select count(*) from public.bottles"); wishes_n=$(su "select count(*) from public.wishlist_items")
[ "$bottles_n" = 48 ] && [ "$wishes_n" = 8 ] || fail "the database from before was not built as meant ($bottles_n bottles, $wishes_n wishes)"
echo "• before 0085: 7 households of every history, $bottles_n bottles (in the cellar, opened, gifted, removed; blank notes), $wishes_n wishes, 2 pictures from 3 library photos"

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

authors() {   # the notes' authors of one household, as "notes-with-author/notes-without"
  su "select count(*) filter (where notes_by is not null) || '/' || count(*) filter (where notes_by is null)
        from public.bottles where household_id = '$1' and nullif(btrim(coalesce(notes, '')), '') is not null"
}
[ "$(authors "$H_ALONE")" = "4/0" ] || fail "the household only its creator was ever in: $(authors "$H_ALONE")"
[ "$(su "select count(*) from public.bottles where household_id = '$H_ALONE' and notes_by is distinct from test.uid(1) and nullif(btrim(coalesce(notes, '')), '') is not null")" = 0 ] \
  || fail "a note in the household only its creator was in has another author"
[ "$(authors "$H_UNUSED")" = "4/0" ] || fail "an invite never used: $(authors "$H_UNUSED")"
[ "$(authors "$H_EXPIRED")" = "4/0" ] || fail "an invite that expired unused: $(authors "$H_EXPIRED")"
for h in "$H_SHARED" "$H_LEFT" "$H_USEDEXP" "$H_TRACE"; do
  a="$(authors "$h")"
  case "$a" in 0/*) ;; *) fail "a household with someone else in its history got authors: $a" ;; esac
done
[ "$(su "select count(*) from public.bottles where nullif(btrim(coalesce(notes, '')), '') is null and notes_by is not null")" = 0 ] \
  || fail "a blank note got an author"
[ "$(su "select count(*) from public.wishlist_items where household_id in ('$H_ALONE', '$H_UNUSED', '$H_EXPIRED') and note_by is not null")" = 3 ] \
  && [ "$(su "select count(*) from public.wishlist_items where household_id not in ('$H_ALONE', '$H_UNUSED', '$H_EXPIRED') and note_by is not null")" = 0 ] \
  || fail "the wishes' authors are not where it is certain"
echo "• authors only where certain: 3 households (only ever their creator, an invite unused or expired unused); none where someone joined, left, is in it now, or left a trace; blank notes none"
[ "$(su "select count(*) from private.bottle_art_sources")" = 3 ] \
  && [ "$(su "select count(distinct art_id) from private.bottle_art_sources")" = 2 ] \
  || fail "the pictures' sources were not all copied in"
echo "• every picture's sources are known: 3 photos, 2 pictures"
echo "the backfill of 0085 names authors only where certain and leaves every row as it was"
