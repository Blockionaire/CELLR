#!/usr/bin/env bash
# Account deletion, migrations 0085 and 0088, under real concurrency: separate database sessions, committing for real.
#
#   1. Someone joins the household that only the person deleting their account is in, at the moment it is claimed:
#      a. the join is under way first (it holds its invite): the claim waits for it, then sees two people and claims
#         nothing; the household, its photos and its new member stay;
#      b. the claim is first: the join is answered as an unknown code (and still counted against its rate limit), and
#         the household stays theirs alone, to be deleted.
#   2. A label photo of theirs being added at the moment of the last check: the check waits for that write, then counts
#      the photo, and is not ready; a photo added after the check is refused.
#   3. Two people of one household deleting their accounts at the same moment, each with photos on bottles the other
#      wrote notes on, many rounds: no deadlock, no error, and each one's photos and notes are gone, nothing else.
#   4. One person's deletion run twice at the same moment (a second tap, a retry while the first still runs): both
#      finish without an error, and the result is the same as once.
#   5. Merging two wines copies a wish with its note at the moment the note's writer deletes their account:
#      a. the copy is under way first: the deletion waits for it, its last check counts the copy, and the next steps
#         take that note too;
#      b. the deletion is under way first: the copy waits for it, and carries no note.
#   6. A catalogue picture published from a library photo at the moment its contributor deletes their account:
#      a. the publishing is under way first: the last check waits for it, counts the picture, and the next step takes
#         it down;
#      b. the sign-in is being deleted between the publishing's check of the photo and its update: the publishing
#         waits, finds the photo gone, and publishes nothing;
#      c. after the last check: refused, nothing published.
#   7. Two people deleting their accounts at once, each with a label photo naming the same file: the second waits
#      for the first, and the file is listed for removal exactly once (in order, and in parallel rounds).
#   8. The daily purge of reports that came in as feedback about someone who is gone (0088), while the person who sent
#      them deletes their account:
#      a. the sender's sign-in is being deleted, which holds those reports: the purge does not wait and takes none;
#      b. the purge first, held open: the sign-in waits for it and is then deleted;
#      c. 10 rounds of both at once, in no order: no deadlock, no error, no report left;
#      d. the sign-in of the person the reports are ABOUT is being deleted, and that is rolled back: the purge meanwhile
#         does not wait and takes none, and the reports are still there afterwards.
# Uses a throwaway Postgres like scripts/db-test.sh; never point it anywhere else.
#   bash scripts/db-account-deletion-concurrency.sh
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
# shellcheck source=lib/temp-cluster.sh
source "$ROOT/scripts/lib/temp-cluster.sh"
# shellcheck source=lib/session-order.sh
source "$ROOT/scripts/lib/session-order.sh"
OUT="$(mktemp -d)"
cleanup() { stop_temp_cluster; rm -rf "$OUT"; }
trap cleanup EXIT
fail() { echo "✗ $1"; exit 1; }
ok() { echo "✓ $1"; }

su() { psql "$PGURL" -X -qtA -v ON_ERROR_STOP=1 -c "$1"; }
U1="test.uid(1)"

start_temp_cluster 25487
apply_schema "$ROOT" >/dev/null 2>&1 || fail "the schema did not apply"
psql "$PGURL" -X -q -v ON_ERROR_STOP=1 -f "$ROOT/supabase/tests/_framework.sql" >/dev/null 2>&1
su "select test.mk_users(10)" >/dev/null
# the server, for held(): one transaction as the service role; and the database owner (a sign-in deleted)
su "create function test.as_server(n int) returns void language plpgsql as \$\$ begin perform test.as_service(); end \$\$" >/dev/null
su "create function test.as_owner(n int) returns void language plpgsql as \$\$ begin perform test.su(); end \$\$" >/dev/null

# A household only user 1 is in, with one photo, and an invite: its code comes back.
alone_household() {
  psql "$PGURL" -X -qtA -v ON_ERROR_STOP=1 -c "
    begin;
    select test.as_user(1);
    create temporary table made on commit drop as select public.create_household('$1') as id;
    insert into public.bottle_images (household_id, side, original_path)
      select id, 'front', id || '/u1/' || md5(random()::text) || '.jpg' from made;
    create temporary table code on commit drop as select public.create_invite(id) as c from made;
    select (select id from made) || ' ' || (select c from code);
    commit;" | tail -n 1
}
step() { psql "$PGURL" -X -qtA -c "begin; select test.as_service(); select public.account_deletion_step($U1, 50); commit;" 2>&1 | grep -v '^$' || true; }

# ---- 1a. the join under way first ------------------------------------------------------------------------------------
read -r H CODE <<<"$(alone_household "Race A")"
[ -n "$H" ] && [ -n "$CODE" ] || fail "1a: no household"
gate_close
held 2 "select public.join_household('$CODE')" "select 1" >/dev/null &
JOIN=$!
parked "$JOIN"
PGAPPNAME=cellr_second step >/dev/null &
STEP=$!
blocked_or_done "$STEP"
[ "$BLOCKED" = 1 ] || fail "1a: the claim did not wait for the join under way"
gate_open
wait "$JOIN"; wait "$STEP"
[ "$(su "select count(*) from public.household_members where household_id = '$H'")" = 2 ] || fail "1a: the join was lost"
[ "$(su "select count(*) from private.household_closures where household_id = '$H'")" = 0 ] || fail "1a: a shared household was claimed"
for i in $(seq 1 40); do
  r="$(step)"; case "$r" in *'"done": true'*) break ;; esac
done
[ "$(su "select count(*) from public.households where id = '$H'")" = 1 ] || fail "1a: the household someone joined was deleted"
ok "1a: a join under way is waited for and seen: the household it joined is not claimed, and stays"
# user 1's own photo in it went, as in any shared household; the new member's household is intact otherwise
[ "$(su "select count(*) from public.bottle_images where household_id = '$H' and created_by = $U1")" = 0 ] \
  || fail "1a: user 1's photo stayed in the household they now share"
su "delete from private.account_deletions" >/dev/null

# ---- 1b. the claim first ------------------------------------------------------------------------------------------
read -r H CODE <<<"$(alone_household "Race B")"
gate_close
SESSION_ACTOR=as_server held 0 "select public.account_deletion_step($U1, 50)" "select 1" >/dev/null &
CLAIM=$!
parked "$CLAIM"
PGAPPNAME=cellr_second psql "$PGURL" -X -qtA -c "begin; select test.as_user(3); select public.join_household('$CODE'); commit;" >"$OUT/join" 2>&1 &
JOIN=$!
blocked_or_done "$JOIN"
gate_open
wait "$CLAIM"; wait "$JOIN" || true
grep -qi "error" "$OUT/join" && { cat "$OUT/join"; fail "1b: the join raised instead of answering as an unknown code"; }
[ "$(su "select count(*) from public.household_members where household_id = '$H'")" = 1 ] || fail "1b: someone joined a claimed household"
[ "$(su "select count(*) from private.rate_events where user_id = test.uid(3) and bucket = 'join_household'")" -ge 1 ] \
  || fail "1b: the refused join was not counted against its rate limit"
for i in $(seq 1 40); do
  r="$(step)"; case "$r" in *'"done": true'*) break ;; esac
done
[ "$(su "select count(*) from public.households where id = '$H'")" = 0 ] || fail "1b: the claimed household was not deleted"
ok "1b: after the claim nobody joins, and the household goes"

# ---- 2. a photo added during the last check ------------------------------------------------------------------------
H="$(su "select household_id from public.household_members where user_id = test.uid(2) limit 1")"
[ -n "$H" ] || fail "2: no household of user 2's"
su "update private.account_deletions set seen_at = clock_timestamp() - interval '20 minutes' where user_id = $U1" >/dev/null
# user 1 shares user 2's household from 1a; a write of theirs, its check passed (the deletion looked given up), held open
gate_close
held 1 "insert into public.bottle_images (household_id, side, original_path) values ('$H', 'back', '$H/u1/late.jpg')" "select 1" >/dev/null &
WRITE=$!
parked "$WRITE"
PGAPPNAME=cellr_second psql "$PGURL" -X -qtA -c "begin; select test.as_service(); select public.account_deletion_ready($U1)::text; commit;" >"$OUT/ready" 2>&1 &
READY=$!
blocked_or_done "$READY"
[ "$BLOCKED" = 1 ] || fail "2: the last check did not wait for the write under way"
gate_open
wait "$WRITE"; wait "$READY"
grep -q '"ready": false' "$OUT/ready" && grep -q '"photos": 1' "$OUT/ready" \
  || { cat "$OUT/ready"; fail "2: the photo written during the check was not counted"; }
out="$(psql "$PGURL" -X -qtA -c "begin; select test.as_user(1); insert into public.bottle_images (household_id, side, original_path) values ('$H', 'back', '$H/u1/later.jpg'); commit;" 2>&1 || true)"
case "$out" in *account_deleting*) ;; *) fail "2: a photo after the check was not refused: $out" ;; esac
ok "2: the last check waits for a write under way and counts it; a write after it is refused"

# ---- 3. two people deleting at the same moment ------------------------------------------------------------------------
# steps_until_done U FILE: one person's deletion steps, in small batches, each its own transaction, until done
steps_until_done() {
  local i r
  for i in $(seq 1 400); do
    r="$(psql "$PGURL" -X -qtA -c "begin; select test.as_service(); select public.account_deletion_step(test.uid($1), 3); commit;" 2>&1)"
    case "$r" in *ERROR*) echo "$r" >>"$2"; return 0 ;; *'"done": true'*) return 0 ;; esac
  done
  echo "not done after 400 steps" >>"$2"
}
for round in $(seq 1 8); do
  H="$(psql "$PGURL" -X -qtA -v ON_ERROR_STOP=1 -c "
    begin;
    select test.as_user(4);
    create temporary table made on commit drop as select public.create_household('Both $round') as id;
    create temporary table code on commit drop as select public.create_invite(id) as c from made;
    select test.as_user(5);
    select public.join_household((select c from code));
    select test.su();
    select (select id from made);
    commit;" | tail -n 1)"
  [ -n "$H" ] || fail "3: no household"
  # producer, wine and vintage of the household; 12 bottles, each with a photo of one and a note of the other
  su "
    with p as (insert into public.producers (name, country_code, owner_household_id) values ('Both $round', 'FR', '$H') returning id),
         w as (insert into public.wines (producer_id, name, wine_type, country_code, owner_household_id)
               select id, 'Both $round', 'red', 'FR', '$H' from p returning id)
    insert into public.wine_vintages (wine_id, year) select id, 2019 from w" >/dev/null
  psql "$PGURL" -X -qtA -v ON_ERROR_STOP=1 -c "
    begin;
    select test.as_user(4);
    insert into public.bottle_images (household_id, side, original_path)
      select '$H', 'front', '$H/u4/' || g || '.jpg' from generate_series(1, 6) g;
    select test.as_user(5);
    insert into public.bottle_images (household_id, side, original_path)
      select '$H', 'front', '$H/u5/' || g || '.jpg' from generate_series(1, 6) g;
    select test.su();
    insert into public.bottles (household_id, vintage_id, front_image_id)
      select '$H', v.id, i.id from public.bottle_images i, public.wine_vintages v join public.wines w on w.id = v.wine_id
       where i.household_id = '$H' and w.owner_household_id = '$H';
    commit;" >/dev/null 2>"$OUT/seed3" || { cat "$OUT/seed3"; fail "3: the household was not filled"; }
  # each writes a note on the bottles wearing the other's photo
  psql "$PGURL" -X -qtA -v ON_ERROR_STOP=1 -c "
    begin;
    select test.as_user(4);
    update public.bottles b set notes = 'four on five' from public.bottle_images i
     where i.id = b.front_image_id and i.created_by = test.uid(5) and b.household_id = '$H';
    select test.as_user(5);
    update public.bottles b set notes = 'five on four' from public.bottle_images i
     where i.id = b.front_image_id and i.created_by = test.uid(4) and b.household_id = '$H';
    commit;" >/dev/null
  : >"$OUT/race3"
  steps_until_done 4 "$OUT/race3" &
  A=$!
  steps_until_done 5 "$OUT/race3" &
  B=$!
  wait "$A"; wait "$B"
  [ -s "$OUT/race3" ] && { cat "$OUT/race3"; fail "3: round $round: a deletion failed"; }
  left="$(su "select count(*) from public.bottle_images where household_id = '$H'")
$(su "select count(*) from public.bottles where household_id = '$H' and notes is not null")
$(su "select count(*) from public.bottles where household_id = '$H'")"
  [ "$left" = "0
0
12" ] || fail "3: round $round: photos, notes, bottles left: $(echo $left)"
  # a new round as new: no lease running, nothing listed, and the hourly limit on new households not in the way
  su "delete from private.account_deletions where user_id in (test.uid(4), test.uid(5)); delete from private.storage_deletions;
      delete from private.rate_events where user_id in (test.uid(4), test.uid(5))" >/dev/null
done
ok "3: two people deleting at once, 8 rounds over each other's bottles: no deadlock, no error, each one's photos and notes gone, every bottle there"

# ---- 4. one person's deletion twice at once ----------------------------------------------------------------------------
su "delete from private.account_deletions where user_id = $U1" >/dev/null
read -r H CODE <<<"$(alone_household "Twice")"
[ -n "$H" ] || fail "4: no household"
psql "$PGURL" -X -qtA -v ON_ERROR_STOP=1 -c "
  begin; select test.as_user(1);
  insert into public.bottle_images (household_id, side, original_path)
    select '$H', 'back', '$H/u1/twice-' || g || '.jpg' from generate_series(1, 40) g;
  commit;" >/dev/null
: >"$OUT/race4"
steps_until_done 1 "$OUT/race4" &
A=$!
steps_until_done 1 "$OUT/race4" &
B=$!
wait "$A"; wait "$B"
[ -s "$OUT/race4" ] && { cat "$OUT/race4"; fail "4: a deletion run twice at once failed"; }
[ "$(su "select count(*) from public.households where id = '$H'")" = 0 ] || fail "4: the household was not deleted"
[ "$(su "select count(*) from private.storage_deletions where path like '$H/%'")" = 41 ] \
  || fail "4: the household's files were not each listed once ($(su "select count(*) from private.storage_deletions where path like '$H/%'"))"
ok "4: one deletion run twice at once: both finish, the household goes, each of its 41 files listed once"

# ---- 5. a wish copied while its note's writer deletes their account --------------------------------------------------
# users 8 (who merges) and 7 (who wrote the note, and deletes) share a household; extra WINE NAME: a wine of its own
H5="$(psql "$PGURL" -X -qtA -v ON_ERROR_STOP=1 -c "
  begin;
  select test.as_user(8);
  create temporary table made on commit drop as select public.create_household('Copies') as id;
  create temporary table code on commit drop as select public.create_invite(id) as c from made;
  select test.as_user(7);
  select public.join_household((select c from code));
  select test.su();
  select (select id from made);
  commit;" | tail -n 1)"
[ -n "$H5" ] || fail "5: no household"
extra() {
  su "with p as (insert into public.producers (name, country_code, owner_household_id) values ('Domaine $1', 'FR', '$H5') returning id)
      insert into public.wines (producer_id, name, wine_type, country_code, owner_household_id)
      select id, '$1', 'red', 'FR', '$H5' from p returning id"
}
merge() { echo "select public.merge_wines_as_user(test.uid(8), '$1', '$2')"; }
steps_of() {   # steps_of U: the deletion's steps until done (as steps_until_done), any error printed
  : >"$OUT/steps"; steps_until_done "$1" "$OUT/steps"; [ -s "$OUT/steps" ] && { cat "$OUT/steps"; fail "$2: a step failed"; }; return 0
}
ready_of() { psql "$PGURL" -X -qtA -c "begin; select test.as_service(); select public.account_deletion_ready(test.uid($1))::text; commit;" 2>&1; }
wish_note_left() { su "select count(*) from public.wishlist_items where note like 'seven%'"; }

# a. the copy first
SRC="$(extra "Copy A from")"; TGT="$(extra "Copy A to")"
psql "$PGURL" -X -qtA -v ON_ERROR_STOP=1 -c "begin; select test.as_user(7);
  insert into public.wishlist_items (household_id, wine_id, year, note) values ('$H5', '$SRC', 2010, 'seven wishes A'); commit;" >/dev/null
gate_close
SESSION_ACTOR=as_server held 0 "$(merge "$SRC" "$TGT")" "select 1" >"$OUT/merge" &
M=$!
parked "$M"
( export PGAPPNAME=cellr_second; : >"$OUT/race5"; steps_until_done 7 "$OUT/race5" ) &
D=$!
blocked_or_done "$D"
[ "$BLOCKED" = 1 ] || fail "5a: the deletion did not wait for the copy under way"
gate_open
wait "$M"; wait "$D"
grep -qi error "$OUT/merge" "$OUT/race5" && { cat "$OUT/merge" "$OUT/race5"; fail "5a: the merge or the deletion failed"; }
r="$(ready_of 7)"
case "$r" in *'"ready": false'*'"wishes": 1'*|*'"wishes": 1'*'"ready": false'*) ;; *) fail "5a: the last check missed the copied note: $r" ;; esac
steps_of 7 "5a"
case "$(ready_of 7)" in *'"ready": true'*) ;; *) fail "5a: not ready after the copied note: $(ready_of 7)" ;; esac
[ "$(wish_note_left)" = 0 ] || fail "5a: the writer's note is left on the copy"
[ "$(su "select count(*) from public.wishlist_items where wine_id = '$TGT' and year = 2010")" = 1 ] || fail "5a: the wish was not copied"
ok "5a: a copy under way first: the deletion waits for it, the last check counts the copied note, the next step takes it"

# b. the deletion first
su "delete from private.account_deletions where user_id = test.uid(7)" >/dev/null
SRC="$(extra "Copy B from")"; TGT="$(extra "Copy B to")"
psql "$PGURL" -X -qtA -v ON_ERROR_STOP=1 -c "begin; select test.as_user(7);
  insert into public.wishlist_items (household_id, wine_id, year, note) values ('$H5', '$SRC', 2011, 'seven wishes B'); commit;" >/dev/null
gate_close
SESSION_ACTOR=as_server held 0 "select public.account_deletion_step(test.uid(7), 50)" "select 1" >"$OUT/step5" &
D=$!
parked "$D"
PGAPPNAME=cellr_second psql "$PGURL" -X -qtA -c "begin; select test.as_service(); $(merge "$SRC" "$TGT"); commit;" >"$OUT/merge" 2>&1 &
M=$!
blocked_or_done "$M"
[ "$BLOCKED" = 1 ] || fail "5b: the copy did not wait for the deletion under way"
gate_open
wait "$D"; wait "$M" || true
grep -q '"wishes": 1' "$OUT/step5" || { cat "$OUT/step5"; fail "5b: the held step did not take the note"; }
grep -qi error "$OUT/merge" && { cat "$OUT/merge"; fail "5b: the merge failed"; }
[ "$(su "select count(*) from public.wishlist_items where wine_id = '$TGT' and year = 2011 and note is null and note_by is null")" = 1 ] \
  || fail "5b: the copy is not there without its note"
[ "$(wish_note_left)" = 0 ] || fail "5b: the writer's note was carried on by the copy"
steps_of 7 "5b"
case "$(ready_of 7)" in *'"ready": true'*) ;; *) fail "5b: not ready: $(ready_of 7)" ;; esac
ok "5b: the deletion under way first: the copy waits for it and carries no note"

# ---- 6. a picture published while its photo's contributor deletes their account ---------------------------------------
WINE6="$(extra "Pictured")"
photo() {   # photo U NAME: an approved library photo of user U of that wine
  su "insert into public.bottle_photo_submissions
        (user_id, source_wine_id, producer_text, wine_text, wine_type, photo_path, width, height, consent_granted_at, status)
      values (test.uid($1), '$WINE6', 'Domaine', 'Wine', 'red', test.uid($1) || '/$2.jpg', 1200, 1600, now(), 'approved')
      returning id"
}
art() { su "insert into public.wine_bottle_art (wine_id, path, content_type, width, height) values ('$WINE6', '$WINE6/$1.png', 'image/png', 600, 1600) returning id"; }
publish() { echo "select public.admin_publish_bottle_art('$1', array['$2']::uuid[], test.uid(8))"; }
S9A="$(photo 9 a)"; S9C="$(photo 9 c)"; S10="$(photo 10 b)"
A6A="$(art a)"; A6B="$(art b)"; A6C="$(art c)"

# a. the publishing first, then the deletion's last check
gate_close
SESSION_ACTOR=as_server held 0 "$(publish "$A6A" "$S9A")" "select 1" >"$OUT/publish" &
P=$!
parked "$P"
steps_of 9 "6a"   # nothing of theirs is known yet: the publishing has not committed
( export PGAPPNAME=cellr_second; ready_of 9 >"$OUT/ready6" ) &
R=$!
blocked_or_done "$R"
[ "$BLOCKED" = 1 ] || fail "6a: the last check did not wait for the publishing under way"
gate_open
wait "$P"; wait "$R"
grep -q '"ready": false' "$OUT/ready6" && grep -q '"pictures": 1' "$OUT/ready6" \
  || { cat "$OUT/publish" "$OUT/ready6"; fail "6a: the last check did not count the picture published meanwhile"; }
steps_of 9 "6a"
case "$(ready_of 9)" in *'"ready": true'*) ;; *) fail "6a: not ready after the picture: $(ready_of 9)" ;; esac
[ "$(su "select count(*) from public.wine_bottle_art where id = '$A6A'")" = 0 ] || fail "6a: the picture made from their photo stayed"
ok "6a: a publishing under way first: the last check waits for it and counts the picture, the next step takes it down"

# c. after the last check: refused
out="$(psql "$PGURL" -X -qtA -c "begin; select test.as_service(); $(publish "$A6C" "$S9C"); commit;" 2>&1 || true)"
case "$out" in *bad_source*) ;; *) fail "6c: a picture was published from a photo of someone being deleted: $out" ;; esac
[ "$(su "select count(*) from public.wine_bottle_art where id = '$A6C' and published_at is null")" = 1 ] || fail "6c: the picture was published"
ok "6c: after the last check a picture from their photo is refused, nothing published"

# b. the sign-in deleted between the publishing's check and its update
gate_close
SESSION_ACTOR=as_owner held 0 "delete from auth.users where id = test.uid(10)" "select 1" >"$OUT/signout" &
D=$!
parked "$D"
PGAPPNAME=cellr_second psql "$PGURL" -X -qtA -c "begin; select test.as_service(); $(publish "$A6B" "$S10"); commit;" >"$OUT/publish" 2>&1 &
P=$!
blocked_or_done "$P"
[ "$BLOCKED" = 1 ] || fail "6b: the publishing did not wait for the photo being deleted"
gate_open
wait "$D"; wait "$P" || true
grep -q bad_source "$OUT/publish" || { cat "$OUT/publish"; fail "6b: the publishing did not find the photo gone"; }
[ "$(su "select count(*) from public.wine_bottle_art where id = '$A6B' and published_at is null")" = 1 ] \
  || fail "6b: a picture was published from a photo that is gone"
ok "6b: the sign-in deleted between the publishing's check and update: it waits, finds the photo gone, publishes nothing"

# ---- 7. two deletions at once, label photos naming one file ----------------------------------------------------------
su "delete from private.account_deletions where user_id in (test.uid(4), test.uid(5)); delete from private.storage_deletions;
    delete from private.rate_events where user_id in (test.uid(4), test.uid(5))" >/dev/null
shared_file_household() {   # NAME COUNT: users 4 and 5 share it, and each has COUNT photos naming the same COUNT files
  local h
  h="$(psql "$PGURL" -X -qtA -v ON_ERROR_STOP=1 -c "
    begin;
    select test.as_user(4);
    create temporary table made on commit drop as select public.create_household('$1') as id;
    create temporary table code on commit drop as select public.create_invite(id) as c from made;
    select test.as_user(5);
    select public.join_household((select c from code));
    select test.su();
    select (select id from made);
    commit;" | tail -n 1)"
  [ -n "$h" ] || fail "7: no household"
  psql "$PGURL" -X -qtA -v ON_ERROR_STOP=1 -c "
    begin;
    select test.as_user(4);
    insert into public.bottle_images (household_id, side, original_path)
      select '$h', 'front', '$h/u4/shared-' || g || '.jpg' from generate_series(1, $2) g;
    select test.as_user(5);
    insert into public.bottle_images (household_id, side, original_path)
      select '$h', 'back', '$h/u4/shared-' || g || '.jpg' from generate_series(1, $2) g;
    commit;" >/dev/null
  echo "$h"
}
H7="$(shared_file_household "Shared file" 1)"
gate_close
SESSION_ACTOR=as_server held 0 "select public.account_deletion_step(test.uid(4), 50)" "select 1" >"$OUT/step7" &
A=$!
parked "$A"
PGAPPNAME=cellr_second psql "$PGURL" -X -qtA -c "begin; select test.as_service(); select public.account_deletion_step(test.uid(5), 50); commit;" >"$OUT/step7b" 2>&1 &
B=$!
blocked_or_done "$B"
[ "$BLOCKED" = 1 ] || fail "7: the second deletion did not wait for the first on the shared file"
gate_open
wait "$A"; wait "$B"
grep -qi error "$OUT/step7" "$OUT/step7b" && { cat "$OUT/step7" "$OUT/step7b"; fail "7: a step failed"; }
[ "$(su "select count(*) from public.bottle_images where household_id = '$H7'")" = 0 ] || fail "7: a photo stayed"
[ "$(su "select count(*) from private.storage_deletions where path = '$H7/u4/shared-1.jpg'")" = 1 ] \
  || fail "7: the file both photos named is not listed for removal"
for round in $(seq 1 6); do
  su "delete from private.account_deletions where user_id in (test.uid(4), test.uid(5));
      delete from private.rate_events where user_id in (test.uid(4), test.uid(5))" >/dev/null
  H7="$(shared_file_household "Shared files $round" 10)"
  : >"$OUT/race7"
  steps_until_done 4 "$OUT/race7" &
  A=$!
  steps_until_done 5 "$OUT/race7" &
  B=$!
  wait "$A"; wait "$B"
  [ -s "$OUT/race7" ] && { cat "$OUT/race7"; fail "7: round $round: a deletion failed"; }
  [ "$(su "select count(*) from public.bottle_images where household_id = '$H7'")" = 0 ] || fail "7: round $round: a photo stayed"
  [ "$(su "select count(*) from private.storage_deletions where path like '$H7/%'")" = 10 ] \
    || fail "7: round $round: not every shared file is listed ($(su "select count(*) from private.storage_deletions where path like '$H7/%'") of 10)"
done
ok "7: two deletions at once, photos naming the same files: the second waits for the first, every file listed once (and in 6 parallel rounds)"

# ---- 8. the purge of reports about someone who is gone, while their sender deletes their account ----------------------
# User 11 as new, who sent 200 reports about the photos of user 12, who has no account any more.
reports_of_11() {
  su "insert into auth.users (id, email, created_at, email_confirmed_at)
        values (test.uid(11), 'user11@example.test', now() - interval '30 days', now() - interval '30 days');
      insert into public.beta_feedback (user_id, category, message, location)
        select test.uid(11), 'other',
               'Content report from the app''s Report action.' || E'\nkind: photo\nid: ' || gen_random_uuid()
                 || E'\nauthor: ' || test.uid(12) || E'\nreason: other', 'report: photo'
          from generate_series(1, 200)" >/dev/null
}
reports_left() { su "select count(*) from public.beta_feedback where location = 'report: photo'"; }
purge() { psql "$PGURL" -X -qtA -c "begin; select test.as_service(); select 'purged ' || public.content_reports_purge(); commit;" 2>&1 | grep -v '^$' || true; }
SIGN_OUT_11="delete from auth.users where id = test.uid(11)"

reports_of_11
gate_close
SESSION_ACTOR=as_owner held 0 "$SIGN_OUT_11" "select 1" >"$OUT/signout8" &
A=$!
parked "$A"
PGAPPNAME=cellr_second purge >"$OUT/purge8" &
B=$!
blocked_or_done "$B"
[ "$BLOCKED" = 0 ] || fail "8a: the purge waited for the reports a deletion holds"
wait "$B"
gate_open
wait "$A"
grep -qx 'purged 0' "$OUT/purge8" || { cat "$OUT/purge8"; fail "8a: the purge did not leave the held reports alone"; }
grep -qi error "$OUT/signout8" && { cat "$OUT/signout8"; fail "8a: the sign-in was not deleted"; }
[ "$(reports_left)" = 0 ] || fail "8a: $(reports_left) reports left"

reports_of_11
gate_close
SESSION_ACTOR=as_server held 0 "select 'purged ' || public.content_reports_purge()" "select 1" >"$OUT/purge8" &
A=$!
parked "$A"
PGAPPNAME=cellr_second psql "$PGURL" -X -qtA -c "$SIGN_OUT_11" >"$OUT/signout8" 2>&1 &
B=$!
blocked_or_done "$B"
[ "$BLOCKED" = 1 ] || fail "8b: the deletion did not meet the purge's reports"
gate_open
wait "$A"; wait "$B"
grep -qx 'purged 200' "$OUT/purge8" || { cat "$OUT/purge8"; fail "8b: the purge did not take the reports"; }
[ -s "$OUT/signout8" ] && { cat "$OUT/signout8"; fail "8b: the sign-in was not deleted"; }
[ "$(su "select count(*) from auth.users where id = test.uid(11)")" = 0 ] || fail "8b: the account stayed"

for round in $(seq 1 10); do
  reports_of_11
  purge >"$OUT/purge8" &
  A=$!
  psql "$PGURL" -X -qtA -c "$SIGN_OUT_11" >"$OUT/signout8" 2>&1 &
  B=$!
  wait "$A"; wait "$B"
  grep -q '^purged ' "$OUT/purge8" || { cat "$OUT/purge8"; fail "8c: round $round: the purge failed"; }
  [ -s "$OUT/signout8" ] && { cat "$OUT/signout8"; fail "8c: round $round: the deletion failed"; }
  [ "$(su "select count(*) from auth.users where id = test.uid(11)")" = 0 ] || fail "8c: round $round: the account stayed"
  [ "$(reports_left)" = 0 ] || fail "8c: round $round: $(reports_left) reports left"
done

reports_of_11
su "insert into auth.users (id, email, created_at, email_confirmed_at)
      values (test.uid(12), 'user12@example.test', now() - interval '30 days', now() - interval '30 days')" >/dev/null
gate_close
SESSION_ACTOR=as_owner held 0 "delete from auth.users where id = test.uid(12)" "rollback" >"$OUT/signout8" &
A=$!
parked "$A"
PGAPPNAME=cellr_second purge >"$OUT/purge8" &
B=$!
blocked_or_done "$B"
[ "$BLOCKED" = 0 ] || fail "8d: the purge waited for the deletion of the person the reports are about"
wait "$B"
gate_open
wait "$A"
grep -qx 'purged 0' "$OUT/purge8" || { cat "$OUT/purge8"; fail "8d: the purge took reports about someone whose deletion was not done"; }
grep -qi error "$OUT/signout8" && { cat "$OUT/signout8"; fail "8d: the deletion that is rolled back failed by itself"; }
[ "$(su "select count(*) from auth.users where id = test.uid(12)")" = 1 ] || fail "8d: the deletion was not rolled back"
[ "$(reports_left)" = 200 ] || fail "8d: $(reports_left) of 200 reports left about someone who still has an account"
ok "8: the purge of reports about someone gone, while their sender's account is deleted: it never waits, the deletion always finishes, 10 rounds without a deadlock, no report left; and reports about someone whose own deletion is rolled back stay"
echo "all account deletion races hold"
