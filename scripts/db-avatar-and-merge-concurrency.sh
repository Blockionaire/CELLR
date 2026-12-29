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
#   d. a wish being added to the wine that stays, for the year the extra is wished for: the merge waits for it (both
#      wines are locked), then sees it and refuses (the notes differ); nothing changed, both notes are still there;
#   e. a wish being added to the extra: the merge waits for it and moves it with the rest, note and all;
# A profile photo replaced or taken off (migration 0089, its trigger lists the photo that is gone):
#   f. two replacements at once: the second waits, and both photos that are gone are listed;
#   g. a photo taken off at the moment the deletion takes it, the server stopping before it removes the file: the
#      deletion still answers that file;
# Merging, in the orders the second review named:
#   h. a wish for the wine that stays commits just before the merge counts, and its note is edited just after the
#      comparison: the merge waits for the wish and holds it until it ends, so the edit waits;
#   i. two merges of the same two wines in opposite directions at once: one merges, the other is "not found"; no
#      deadlock.
# The merge and the household's membership (0089):
#   j. a member removed while their merge waits for a wine: the removal does not wait; the merge is then refused;
#   k. a removal under way when the merge reads the membership: not waited for; the merge is undone (40001);
#   l. a merge that holds the membership: a removal waits until it has ended;
#   m. the household deleted by its owner while a member's merge in it waits for a wine: the deletion waits; no deadlock;
#   n. the only member leaves while their own merge waits (the household goes with them): the merge is undone; no
#      deadlock.
# What a merge keeps (migration 0096), at the moment somebody else changes it:
#   o. two members merge two other wines into the same one at once: one waits for the other; the wine has the grapes of
#      one of them, never a mix, the prices of both, and one own value;
#   p. the own value of the extra saved while the merge is about to take it: waited for, and kept;
#   q. a price being saved for the extra: the merge waits for it and keeps it;
#   r. the alcohol of the extra's year being filled in (which holds the year, not the wine): waited for, and kept;
#   s. a year of the wine that stays being corrected: waited for, and nothing about the old year lands on the new one;
#   t. a bottle added to the extra while the merge waits for a wine: it waits, and is refused; no deadlock;
#   u. the grapes of the extra being taken off: waited for, and they do not come back on the wine that stays;
#   v. as s, when the wine that stays is one of the shared catalogue;
# and two writes that hold the wine first and want one of its years later, the other way round than the merge. One of the
# two may be undone, and then whole, so that trying again gives the right answer:
#   w. a bottle photo of the extra being sent in;
#   x. bottles of two years of the extra added in one go.
# What a merge refuses (0096), at the moment it comes about or ends. Sending a photo and taking one back run through the
# functions the server calls; none of these ends in a deadlock:
#   y. one of two photos being taken back: waited for, and the merge goes on with the other;
#   z. a second photo being sent, of the wine that stays: waited for, and the merge is refused; both photos are there;
#   aa. the merge first: sending a second photo waits, and is then told there is one already;
#   ab. the merge first: taking the photo back waits, and then takes it from the wine that stays;
#   ac. the first photo of the extra being sent: waited for, and it stays with the wine;
#   ad. a picture of the extra being published from its photo (it holds the picture and wants the photo): waited for;
#   ae. another member's review being published: waited for, and the merge is refused;
#   af. a price lookup of the extra beginning: waited for, and the merge is refused until it has ended;
#   ag. the wine that stays being linked to a catalogue wine the sender has a photo of: undone, and refused when tried again.
# The household's profile of a wine, in more than one language (0101), being saved for the wine that stays:
#   ah. (the fact the next two rest on) writing the profile of a row that is there does NOT wait for the wine or its year,
#      which a merge holds: only for the row itself;
#   ai. the answer first, where the household had only its own value: the merge waits for it; it is the main profile, and the
#      extra's is kept beside it;
#   aj. the merge first: the answer waits, finds a profile it did not see, and changes nothing; it is then kept beside;
#   ak. a text in a language both have being saved: the merge waits, and both are kept.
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
grep -q "wish_notes_differ" "$OUT/merge" || { cat "$OUT/merge"; fail "d: the merge did not see the new wish and refuse"; }
[ "$(su "select count(*) from public.wines where id = '$A_W'")" = 1 ] || fail "d: the extra is gone"
[ "$(notes_of "$A_W")" = "mine" ] || fail "d: the extra's note is lost: '$(notes_of "$A_W")'"
[ "$(notes_of "$B_W")" = "theirs" ] || fail "d: the new wish is not there"
merge "$A_W" "$B_W" >"$OUT/merge" || true
grep -q "wish_notes_differ" "$OUT/merge" || { cat "$OUT/merge"; fail "d: trying again did not refuse the merge"; }
ok "d: a wish added to the wine that stays during the merge: the merge waits, sees it and is refused, and so is the next try; no note lost"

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

# ---- f. two replacements of one photo at once -------------------------------------------------------------------
# Two devices put a new photo on the profile at the same moment. The second waits for the first, and then replaces
# the photo the first put on: both photos that are gone are listed, by the database, whatever the servers do next.
su "delete from private.account_deletions; delete from private.storage_deletions" >/dev/null
P0="$(photo)"; P1="$(photo)"; P2="$(photo)"
su "update public.profiles set avatar_path = '$P0' where id = $U1" >/dev/null
su "delete from private.storage_deletions" >/dev/null
gate_close
held 1 "$(assign "$P1")" "select 1" >"$OUT/first" &
A=$!
parked "$A"
( export PGAPPNAME=cellr_second
  psql "$PGURL" -X -qtA -v ON_ERROR_STOP=1 -c "begin; select test.as_user(1); $(assign "$P2"); commit;" >"$OUT/second" 2>&1 ) &
B=$!
blocked_or_done "$B"
[ "$BLOCKED" = 1 ] || { cat "$OUT/second"; fail "f: the second replacement did not wait for the first"; }
gate_open
wait "$A"; wait "$B"
grep -qi error "$OUT/first" "$OUT/second" && { cat "$OUT/first" "$OUT/second"; fail "f: a replacement failed"; }
[ "$(on_profile)" = "$P2" ] || fail "f: the profile names '$(on_profile)', not the last photo"
[ "$(listed "$P0")" = 1 ] || fail "f: the photo replaced first is not listed"
[ "$(listed "$P1")" = 1 ] || fail "f: the photo the second device replaced is not listed"
[ "$(listed "$P2")" = 0 ] || fail "f: the photo on the profile is listed"
ok "f: two replacements at once: the second waits, and both photos that are gone are listed"

# ---- g. a photo taken off at the moment the deletion takes it ------------------------------------------------------
# The person takes their photo off (allowed while the deletion runs) and the server stops before removing the file:
# the deletion waits for the profile, finds no photo on it, and still answers that file, listed by the removal.
su "delete from private.account_deletions; delete from private.storage_deletions" >/dev/null
P="$(photo)"
su "update public.profiles set avatar_path = '$P' where id = $U1" >/dev/null
# user 1 is in a household by now (d, e), so their deletion is started as its lease alone: all the taking needs
su "insert into private.account_deletions (user_id) values ($U1)" >/dev/null
gate_close
held 1 "update public.profiles set avatar_path = null where id = $U1" "select 1" >"$OUT/off" &
A=$!
parked "$A"
( export PGAPPNAME=cellr_second
  psql "$PGURL" -X -qtA -v ON_ERROR_STOP=1 -c "begin; select test.as_service(); $TAKE; commit;" >"$OUT/take" 2>&1 ) &
B=$!
blocked_or_done "$B"
[ "$BLOCKED" = 1 ] || { cat "$OUT/take"; fail "g: the deletion did not wait for the photo being taken off"; }
gate_open
wait "$A"; wait "$B"
grep -qi error "$OUT/off" "$OUT/take" && { cat "$OUT/off" "$OUT/take"; fail "g: the removal or the taking failed"; }
grep -q "$P" "$OUT/take" || { cat "$OUT/take"; fail "g: the deletion did not answer the photo taken off"; }
[ "$(listed "$P")" = 1 ] || fail "g: the photo taken off is not listed"
[ "$(on_profile)" = none ] || fail "g: the profile still names a photo"
ok "g: a photo taken off while the deletion takes it, the server stopping in between: the deletion still answers its file"

# a second gate, for a session that must stop after its work and before its commit while a first one has gone on
GATE2_KEY=5051
gate2_close() {
  PGAPPNAME=cellr_gate2 psql "$PGURL" -X -qtA -c "select pg_advisory_lock($GATE2_KEY); select pg_sleep(300)" >/dev/null 2>&1 &
  GATE2_PID=$!
  local i
  for i in $(seq 1 600); do
    [ "$(_count "select count(*) from pg_locks l join pg_stat_activity a on a.pid = l.pid
                 where a.application_name = 'cellr_gate2' and l.locktype = 'advisory' and l.objid = $GATE2_KEY and l.granted")" -ge 1 ] && return 0
    sleep 0.05
  done
  fail "the second gate was not taken within 30 s"
}
gate2_open() {
  _count "select count(pg_terminate_backend(pid)) from pg_stat_activity where application_name = 'cellr_gate2'" >/dev/null
  wait "$GATE2_PID" 2>/dev/null || true
}
at_gate2() {   # $1 = pid, $2 = application name: that session waits at the second gate, or has ended
  local i
  for i in $(seq 1 600); do
    kill -0 "$1" 2>/dev/null || return 0
    [ "$(_count "select count(*) from pg_locks l join pg_stat_activity a on a.pid = l.pid
                 where a.application_name = '$2' and l.locktype = 'advisory' and l.objid = $GATE2_KEY and not l.granted")" -ge 1 ] && return 0
    sleep 0.05
  done
  fail "a session did not reach the second gate within 30 s"
}

# ---- h. the wine that stays gets its wish just before the merge counts, and its note is edited just after -------------
# The order the second review found: a wish for the wine that stays commits while the merge is under way (here: the
# session adding it also holds the extra's wish, so the merge goes on the moment it commits), and the note of that
# wish is then edited while the merge has compared the notes and not yet ended. Both wines are locked, so the merge
# waits for the new wish and locks it with the others: the edit waits for the merge, and the note the merge compared
# is the one that was there.
su "delete from private.account_deletions; delete from private.storage_deletions" >/dev/null
A_W="$(wine "Extra H")"; B_W="$(wine "Right H")"
psql "$PGURL" -X -qtA -v ON_ERROR_STOP=1 -c "begin; select test.as_user(1); $(wish "$A_W" 2018 'mine'); commit;" >/dev/null
gate_close
held 1 "select 1 from public.wishlist_items where wine_id = '$A_W' for update; $(wish "$B_W" 2018 'mine')" "select 1" >"$OUT/wish" &
A=$!
parked "$A"
gate2_close
( export PGAPPNAME=cellr_merge
  psql "$PGURL" -X -qtA -v ON_ERROR_STOP=1 -c "begin; select test.as_service(); select public.merge_wines_as_user($U1, '$A_W', '$B_W'); select pg_advisory_xact_lock_shared($GATE2_KEY); commit;" >"$OUT/merge" 2>&1 ) &
M=$!
blocked_or_done "$M" cellr_merge
[ "$BLOCKED" = 1 ] || { cat "$OUT/merge"; fail "h: the merge did not wait for the wish being added"; }
gate_open
at_gate2 "$M" cellr_merge
( export PGAPPNAME=cellr_edit
  psql "$PGURL" -X -qtA -v ON_ERROR_STOP=1 -c "begin; select test.as_user(1); update public.wishlist_items set note = 'changed' where wine_id = '$B_W' and year = 2018; commit;" >"$OUT/edit" 2>&1 ) &
E=$!
blocked_or_done "$E" cellr_edit
[ "$BLOCKED" = 1 ] || { cat "$OUT/edit"; gate2_open; fail "h: the note of the wish that stays was edited while the merge that compared it was under way"; }
gate2_open
wait "$A"; wait "$M"; wait "$E"
grep -qi error "$OUT/wish" "$OUT/merge" "$OUT/edit" && { cat "$OUT/wish" "$OUT/merge" "$OUT/edit"; fail "h: a session failed"; }
[ "$(su "select count(*) from public.wines where id = '$A_W'")" = 0 ] || fail "h: the extra was not merged"
[ "$(notes_of "$B_W")" = "changed" ] || fail "h: the edit after the merge is not there: '$(notes_of "$B_W")'"
ok "h: a wish for the wine that stays commits just before the count and is edited just after: the merge waits for it and holds it until it ends"

# ---- i. two merges of the same two wines, in opposite directions, at once --------------------------------------------
# Both wines have a vintage the other lacks (each merge adds one to its target). A third session holds the wine with
# the lower id, so both merges start and wait: they lock in the order of the ids, so neither holds the other's wine.
# Then one merges, and the other finds its wine gone: not found, nothing else; never a deadlock or a half merge.
A_W="$(wine "Left I")"; B_W="$(wine "Right I")"
su "insert into public.wine_vintages (wine_id, year) values ('$A_W', 2015), ('$B_W', 2016)" >/dev/null
LO="$(su "select least('$A_W'::uuid, '$B_W'::uuid)")"
su "create or replace function test.as_root(n int) returns void language plpgsql as \$\$ begin end \$\$" >/dev/null
gate_close
SESSION_ACTOR=as_root held 0 "select 1 from public.wines where id = '$LO' for update" "select 1" >"$OUT/hold" &
A=$!
parked "$A"
( export PGAPPNAME=cellr_m1; merge "$A_W" "$B_W" >"$OUT/m1" ) &
M1=$!
( export PGAPPNAME=cellr_m2; merge "$B_W" "$A_W" >"$OUT/m2" ) &
M2=$!
blocked_or_done "$M1" cellr_m1
[ "$BLOCKED" = 1 ] || { cat "$OUT/m1"; fail "i: the first merge did not wait"; }
blocked_or_done "$M2" cellr_m2
[ "$BLOCKED" = 1 ] || { cat "$OUT/m2"; fail "i: the second merge did not wait"; }
gate_open
wait "$A"; wait "$M1" || true; wait "$M2" || true
grep -qi deadlock "$OUT/m1" "$OUT/m2" && { cat "$OUT/m1" "$OUT/m2"; fail "i: the two merges deadlocked"; }
[ "$(grep -l "not_found" "$OUT/m1" "$OUT/m2" | wc -l)" = 1 ] || { cat "$OUT/m1" "$OUT/m2"; fail "i: not exactly one merge was told 'not found'"; }
[ "$(grep -li error "$OUT/m1" "$OUT/m2" | wc -l)" = 1 ] || { cat "$OUT/m1" "$OUT/m2"; fail "i: an error other than 'not found'"; }
[ "$(su "select count(*) from public.wines where id in ('$A_W', '$B_W')")" = 1 ] || fail "i: not exactly one of the two wines is left"
[ "$(su "select count(*) from public.wine_vintages where wine_id in ('$A_W', '$B_W')")" = 2 ] || fail "i: a vintage was lost or doubled"
ok "i: two merges of the same two wines in opposite directions: one merges, the other is told 'not found'; no deadlock"

# ---- j to n: a merge and the household's membership, in separate sessions ----------------------------------------------
# User 2 is a member of the household (user 1 its owner); user 3 has a household of their own, alone.
su "insert into auth.users (id, email, created_at, email_confirmed_at)
    values (test.uid(2), 'user2@example.test', now() - interval '30 days', now() - interval '30 days'),
           (test.uid(3), 'user3@example.test', now() - interval '30 days', now() - interval '30 days')" >/dev/null
member2() { su "insert into public.household_members (household_id, user_id, role) values ('$1', test.uid(2), 'member') on conflict do nothing" >/dev/null; }
is_member2() { su "select count(*) from public.household_members where household_id = '$1' and user_id = test.uid(2)"; }
household_of() { psql "$PGURL" -X -qtA -v ON_ERROR_STOP=1 -c "begin; select test.as_user($1); select public.create_household('$2'); commit;" | grep -E '^[0-9a-f-]{36}$'; }
wine_in() {
  su "with p as (insert into public.producers (name, country_code, owner_household_id) values ('Domaine $2', 'FR', '$1') returning id)
      insert into public.wines (producer_id, name, wine_type, country_code, owner_household_id)
      select id, '$2', 'red', 'FR', '$1' from p returning id"
}
merge_as() { psql "$PGURL" -X -qtA -v ON_ERROR_STOP=1 -c "begin; select test.as_service(); select public.merge_wines_as_user(test.uid($1), '$2', '$3'); commit;" 2>&1; }
REMOVE2() { echo "delete from public.household_members where household_id = '$1' and user_id = test.uid(2)"; }
wine_left() { su "select count(*) from public.wines where id = '$1'"; }
su "delete from private.account_deletions; delete from private.storage_deletions" >/dev/null

# j. removed while the merge waits for a wine: the removal does not wait, and the merge is then refused
member2 "$H"
A_W="$(wine_in "$H" "Extra J")"; B_W="$(wine_in "$H" "Right J")"
gate_close
SESSION_ACTOR=as_root held 0 "select 1 from public.wines where id = '$A_W' for update" "select 1" >"$OUT/hold" &
A=$!
parked "$A"
( export PGAPPNAME=cellr_m1; merge_as 2 "$A_W" "$B_W" >"$OUT/m1" ) &
M1=$!
blocked_or_done "$M1" cellr_m1
[ "$BLOCKED" = 1 ] || { cat "$OUT/m1"; fail "j: the merge did not wait for the wine"; }
( export PGAPPNAME=cellr_rm
  psql "$PGURL" -X -qtA -v ON_ERROR_STOP=1 -c "begin; select test.as_user(1); $(REMOVE2 "$H"); commit;" >"$OUT/rm" 2>&1 ) &
R=$!
blocked_or_done "$R" cellr_rm
[ "$BLOCKED" = 0 ] || { gate_open; fail "j: the removal waited for a merge that holds no membership yet"; }
wait "$R"
grep -qi error "$OUT/rm" && { cat "$OUT/rm"; gate_open; fail "j: the removal failed"; }
[ "$(is_member2 "$H")" = 0 ] || { gate_open; fail "j: user 2 is still a member"; }
gate_open
wait "$A"; wait "$M1" || true
grep -q "not_yours" "$OUT/m1" || { cat "$OUT/m1"; fail "j: the merge of a member removed meanwhile was not refused"; }
[ "$(wine_left "$A_W")" = 1 ] || fail "j: the removed member's merge went on"
ok "j: a member removed while their merge waits for a wine: the removal does not wait, and the merge is then refused, nothing changed"

# k. a removal under way when the merge reads the membership: not waited for, the merge is undone to be tried again
member2 "$H"
A_W="$(wine_in "$H" "Extra K")"; B_W="$(wine_in "$H" "Right K")"
gate_close
held 1 "$(REMOVE2 "$H")" "select 1" >"$OUT/rm" &
R=$!
parked "$R"
( export PGAPPNAME=cellr_m1; merge_as 2 "$A_W" "$B_W" >"$OUT/m1" ) &
M1=$!
blocked_or_done "$M1" cellr_m1
[ "$BLOCKED" = 0 ] || { gate_open; fail "k: the merge waited for a removal under way"; }
wait "$M1" || true
grep -q "membership_changing" "$OUT/m1" || { cat "$OUT/m1"; gate_open; fail "k: the merge was not undone for the removal under way"; }
gate_open
wait "$R"
grep -qi error "$OUT/rm" && { cat "$OUT/rm"; fail "k: the removal failed"; }
[ "$(is_member2 "$H")" = 0 ] || fail "k: user 2 is still a member"
[ "$(wine_left "$A_W")" = 1 ] || fail "k: the merge changed something"
ok "k: a removal under way when the merge reads the membership: not waited for, the merge is undone (40001), nothing changed"

# l. the merge holds the membership: a removal waits until the merge has ended
member2 "$H"
A_W="$(wine_in "$H" "Extra L")"; B_W="$(wine_in "$H" "Right L")"
gate2_close
( export PGAPPNAME=cellr_merge
  psql "$PGURL" -X -qtA -v ON_ERROR_STOP=1 -c "begin; select test.as_service(); select public.merge_wines_as_user(test.uid(2), '$A_W', '$B_W'); select pg_advisory_xact_lock_shared($GATE2_KEY); commit;" >"$OUT/merge" 2>&1 ) &
M=$!
at_gate2 "$M" cellr_merge
( export PGAPPNAME=cellr_rm
  psql "$PGURL" -X -qtA -v ON_ERROR_STOP=1 -c "begin; select test.as_user(1); $(REMOVE2 "$H"); commit;" >"$OUT/rm" 2>&1 ) &
R=$!
blocked_or_done "$R" cellr_rm
[ "$BLOCKED" = 1 ] || { cat "$OUT/rm"; gate2_open; fail "l: the removal did not wait for the merge that holds the membership"; }
gate2_open
wait "$M"; wait "$R"
grep -qi error "$OUT/merge" "$OUT/rm" && { cat "$OUT/merge" "$OUT/rm"; fail "l: the merge or the removal failed"; }
[ "$(wine_left "$A_W")" = 0 ] || fail "l: the merge did not finish"
[ "$(is_member2 "$H")" = 0 ] || fail "l: the removal did not finish"
ok "l: a merge that holds the membership: the removal waits for it, then both are done"

# m. the household deleted by its owner while a member's merge waits for a wine: the deletion waits; no deadlock
HM="$(household_of 1 "Deleted M")"
[ -n "$HM" ] || fail "m: no household"
member2 "$HM"
A_W="$(wine_in "$HM" "Extra M")"; B_W="$(wine_in "$HM" "Right M")"
su "insert into public.wine_vintages (wine_id, year) values ('$A_W', 2017)" >/dev/null
gate_close
SESSION_ACTOR=as_root held 0 "select 1 from public.wines where id = '$A_W' for update" "select 1" >"$OUT/hold" &
A=$!
parked "$A"
( export PGAPPNAME=cellr_m1; merge_as 2 "$A_W" "$B_W" >"$OUT/m1" ) &
M1=$!
blocked_or_done "$M1" cellr_m1
[ "$BLOCKED" = 1 ] || { cat "$OUT/m1"; fail "m: the merge did not wait for the wine"; }
( export PGAPPNAME=cellr_del
  psql "$PGURL" -X -qtA -v ON_ERROR_STOP=1 -c "begin; select test.as_user(1); delete from public.households where id = '$HM'; commit;" >"$OUT/del" 2>&1 ) &
D=$!
blocked_or_done "$D" cellr_del
[ "$BLOCKED" = 1 ] || { cat "$OUT/del"; gate_open; fail "m: the household's deletion did not wait for the merge in it"; }
gate_open
wait "$A"; wait "$M1" || true; wait "$D" || true
grep -qi deadlock "$OUT/m1" "$OUT/del" && { cat "$OUT/m1" "$OUT/del"; fail "m: the merge and the household's deletion deadlocked"; }
grep -qi error "$OUT/m1" "$OUT/del" && { cat "$OUT/m1" "$OUT/del"; fail "m: the merge or the deletion failed"; }
[ "$(su "select count(*) from public.households where id = '$HM'")" = 0 ] || fail "m: the household is still there"
ok "m: a household deleted while a member's merge in it waits for a wine: the deletion waits for the merge; no deadlock"

# n. the only member leaves while their own merge waits for a wine (the household goes with them): no deadlock
HN="$(household_of 3 "Alone N")"
[ -n "$HN" ] || fail "n: no household"
A_W="$(wine_in "$HN" "Extra N")"; B_W="$(wine_in "$HN" "Right N")"
gate_close
SESSION_ACTOR=as_root held 0 "select 1 from public.wines where id = '$A_W' for update" "select 1" >"$OUT/hold" &
A=$!
parked "$A"
( export PGAPPNAME=cellr_m1; merge_as 3 "$A_W" "$B_W" >"$OUT/m1" ) &
M1=$!
blocked_or_done "$M1" cellr_m1
[ "$BLOCKED" = 1 ] || { cat "$OUT/m1"; fail "n: the merge did not wait for the wine"; }
( export PGAPPNAME=cellr_leave
  psql "$PGURL" -X -qtA -v ON_ERROR_STOP=1 -c "begin; select test.as_user(3); delete from public.household_members where household_id = '$HN' and user_id = test.uid(3); commit;" >"$OUT/leave" 2>&1 ) &
L=$!
blocked_or_done "$L" cellr_leave
[ "$BLOCKED" = 1 ] || { cat "$OUT/leave"; gate_open; fail "n: leaving did not wait for the merge that holds the household"; }
gate_open
wait "$A"; wait "$M1" || true; wait "$L" || true
grep -qi deadlock "$OUT/m1" "$OUT/leave" && { cat "$OUT/m1" "$OUT/leave"; fail "n: the merge and leaving deadlocked"; }
grep -q "membership_changing" "$OUT/m1" || { cat "$OUT/m1"; fail "n: the merge was not undone for the member leaving"; }
grep -qi error "$OUT/leave" && { cat "$OUT/leave"; fail "n: leaving failed"; }
[ "$(su "select count(*) from public.households where id = '$HN'")" = 0 ] || fail "n: the household is still there"
ok "n: the only member leaves while their own merge waits: the merge is undone (40001), the household goes; no deadlock"

# ---- o to q: what a merge keeps (0096) -----------------------------------------------------------------------------------
member2 "$H"
year_of() { su "insert into public.wine_vintages (wine_id, year) values ('$1', 2015) returning id"; }
grape() { # wine, grape, share
  su "insert into public.grapes (name, normalized_name, color) values ('$2', lower('$2'), 'red') on conflict do nothing;
      insert into public.wine_grapes (wine_id, grape_id, pct) select '$1', id, $3 from public.grapes where name = '$2'" >/dev/null
}
price() { echo "insert into public.vintage_valuations (household_id, vintage_id, low_cents, high_cents, currency) values ('$H', '$1', $2, $2, 'EUR')"; }
own() { echo "insert into public.vintage_insights (household_id, vintage_id, my_value_cents) values ('$H', '$1', $2)"; }
target_of() { su "select id from public.wine_vintages where wine_id = '$1' and year = 2015"; }

# o. two members merge two other wines into the same one: both start and wait for it, then go one after the other
A_W="$(wine_in "$H" "First O")"; B_W="$(wine_in "$H" "Second O")"; C_W="$(wine_in "$H" "Right O")"
A_V="$(year_of "$A_W")"; B_V="$(year_of "$B_W")"
grape "$A_W" "Testgrape A" 60; grape "$A_W" "Testgrape B" 40; grape "$B_W" "Testgrape C" 100
su "$(price "$A_V" 1000); $(price "$B_V" 2000); $(own "$A_V" 111); $(own "$B_V" 222)" >/dev/null
gate_close
SESSION_ACTOR=as_root held 0 "select 1 from public.wines where id = '$C_W' for update" "select 1" >"$OUT/hold" &
A=$!
parked "$A"
( export PGAPPNAME=cellr_m1; merge_as 1 "$A_W" "$C_W" >"$OUT/m1" ) &
M1=$!
( export PGAPPNAME=cellr_m2; merge_as 2 "$B_W" "$C_W" >"$OUT/m2" ) &
M2=$!
blocked_or_done "$M1" cellr_m1
[ "$BLOCKED" = 1 ] || { cat "$OUT/m1"; gate_open; fail "o: the first merge did not wait for the wine"; }
blocked_or_done "$M2" cellr_m2
[ "$BLOCKED" = 1 ] || { cat "$OUT/m2"; gate_open; fail "o: the second merge did not wait for the wine"; }
gate_open
wait "$A"; wait "$M1" || true; wait "$M2" || true
grep -qi error "$OUT/m1" "$OUT/m2" && { cat "$OUT/m1" "$OUT/m2"; fail "o: a merge failed"; }
[ "$(wine_left "$A_W")$(wine_left "$B_W")" = 00 ] || fail "o: a wine was not merged"
GRAPES="$(su "select string_agg(g.name || ' ' || wg.pct, ',' order by g.name) from public.wine_grapes wg join public.grapes g on g.id = wg.grape_id where wg.wine_id = '$C_W'")"
case "$GRAPES" in
  "Testgrape A 60.00,Testgrape B 40.00") OWN=111 ;;
  "Testgrape C 100.00") OWN=222 ;;
  *) fail "o: the wine has a mix of grapes, or none: '$GRAPES'" ;;
esac
C_V="$(target_of "$C_W")"
[ "$(su "select string_agg(low_cents::text, ',' order by low_cents) from public.vintage_valuations where vintage_id = '$C_V'")" = "1000,2000" ] || fail "o: a price was lost"
[ "$(su "select string_agg(my_value_cents::text, ',') from public.vintage_insights where vintage_id = '$C_V'")" = "$OWN" ] || fail "o: the own value is not that of the merge that came first"
ok "o: two members merge two wines into the same one at once: the grapes and own value of the first, never a mix, and the prices of both"

# p. the own value of the extra is saved while the merge is about to take it
A_W="$(wine_in "$H" "Extra P")"; B_W="$(wine_in "$H" "Right P")"
A_V="$(year_of "$A_W")"; B_V="$(year_of "$B_W")"
su "$(own "$A_V" 100)" >/dev/null
gate_close
SESSION_ACTOR=as_root held 0 "update public.vintage_insights set my_value_cents = 4500 where vintage_id = '$A_V'" "select 1" >"$OUT/own" &
A=$!
parked "$A"
( export PGAPPNAME=cellr_m1; merge_as 1 "$A_W" "$B_W" >"$OUT/m1" ) &
M1=$!
blocked_or_done "$M1" cellr_m1
[ "$BLOCKED" = 1 ] || { cat "$OUT/m1"; gate_open; fail "p: the merge did not wait for the value being saved"; }
gate_open
wait "$A"; wait "$M1" || true
grep -qi error "$OUT/own" "$OUT/m1" && { cat "$OUT/own" "$OUT/m1"; fail "p: the value or the merge failed"; }
[ "$(su "select my_value_cents from public.vintage_insights where vintage_id = '$B_V'")" = 4500 ] || fail "p: the value saved just before the merge was lost"
ok "p: the own value of the extra saved at the moment of the merge: waited for, and kept"

# q. a price is being saved for the extra
A_W="$(wine_in "$H" "Extra Q")"; B_W="$(wine_in "$H" "Right Q")"
A_V="$(year_of "$A_W")"
gate_close
SESSION_ACTOR=as_root held 0 "$(price "$A_V" 3000)" "select 1" >"$OUT/price" &
A=$!
parked "$A"
( export PGAPPNAME=cellr_m1; merge_as 1 "$A_W" "$B_W" >"$OUT/m1" ) &
M1=$!
blocked_or_done "$M1" cellr_m1
[ "$BLOCKED" = 1 ] || { cat "$OUT/m1"; gate_open; fail "q: the merge did not wait for the price being saved"; }
gate_open
wait "$A"; wait "$M1" || true
grep -qi error "$OUT/price" "$OUT/m1" && { cat "$OUT/price" "$OUT/m1"; fail "q: the price or the merge failed"; }
[ "$(su "select low_cents from public.vintage_valuations where vintage_id = '$(target_of "$B_W")'")" = 3000 ] || fail "q: the price saved just before the merge was lost"
ok "q: a price being saved for the extra at the moment of the merge: waited for, and kept"

# ---- r to u: a change of the year or the grapes themselves (0096) ----------------------------------------------------------
# These hold only the row they change, not its wine: the merge takes the years and grapes of both wines before the wines.
admin_year() { echo "select public.admin_vintage_update('$1', $2, $3, 'the label says so', $U1)"; }

# r. the alcohol of the extra's year is being filled in
A_W="$(wine_in "$H" "Extra R")"; B_W="$(wine_in "$H" "Right R")"
A_V="$(year_of "$A_W")"; B_V="$(year_of "$B_W")"
gate_close
SESSION_ACTOR=as_server held 0 "$(admin_year "$A_V" 2015 14.5)" "select 1" >"$OUT/edit" &
A=$!
parked "$A"
( export PGAPPNAME=cellr_m1; merge_as 1 "$A_W" "$B_W" >"$OUT/m1" ) &
M1=$!
blocked_or_done "$M1" cellr_m1
[ "$BLOCKED" = 1 ] || { cat "$OUT/m1"; gate_open; fail "r: the merge did not wait for the alcohol being filled in"; }
gate_open
wait "$A"; wait "$M1" || true
grep -qi error "$OUT/edit" "$OUT/m1" && { cat "$OUT/edit" "$OUT/m1"; fail "r: the edit or the merge failed"; }
grep -qx ok "$OUT/edit" || { cat "$OUT/edit"; fail "r: the edit was not made"; }
[ "$(su "select abv from public.wine_vintages where id = '$B_V'")" = 14.50 ] || fail "r: the alcohol filled in just before the merge was lost"
ok "r: the alcohol of the extra filled in at the moment of the merge: waited for, and kept"

# s. a year of the wine that stays, which nothing refers to yet, is being corrected from 2015 to 2016
A_W="$(wine_in "$H" "Extra S")"; B_W="$(wine_in "$H" "Right S")"
A_V="$(year_of "$A_W")"; B_V="$(year_of "$B_W")"
su "$(price "$A_V" 5000)" >/dev/null
gate_close
SESSION_ACTOR=as_server held 0 "$(admin_year "$B_V" 2016 null)" "select 1" >"$OUT/edit" &
A=$!
parked "$A"
( export PGAPPNAME=cellr_m1; merge_as 1 "$A_W" "$B_W" >"$OUT/m1" ) &
M1=$!
blocked_or_done "$M1" cellr_m1
[ "$BLOCKED" = 1 ] || { cat "$OUT/m1"; gate_open; fail "s: the merge did not wait for the year being corrected"; }
gate_open
wait "$A"; wait "$M1" || true
grep -qi error "$OUT/edit" "$OUT/m1" && { cat "$OUT/edit" "$OUT/m1"; fail "s: the correction or the merge failed"; }
grep -qx ok "$OUT/edit" || { cat "$OUT/edit"; fail "s: the correction was not made"; }
[ "$(su "select string_agg(v.year || ':' || (select count(*) from public.vintage_valuations p where p.vintage_id = v.id), ' ' order by v.year)
           from public.wine_vintages v where v.wine_id = '$B_W'")" = "2015:1 2016:0" ] || fail "s: what was known about 2015 is now about 2016"
ok "s: a year of the wine that stays corrected at the moment of the merge: waited for, and what is known about 2015 stays about 2015"

# t. a bottle is added to the extra while the merge waits for a wine (the bottle holds the year first, then the wine)
A_W="$(wine_in "$H" "Extra T")"; B_W="$(wine_in "$H" "Right T")"
A_V="$(year_of "$A_W")"
gate_close
SESSION_ACTOR=as_root held 0 "select 1 from public.wines where id = '$A_W' for update" "select 1" >"$OUT/hold" &
A=$!
parked "$A"
( export PGAPPNAME=cellr_m1; merge_as 1 "$A_W" "$B_W" >"$OUT/m1" ) &
M1=$!
blocked_or_done "$M1" cellr_m1
[ "$BLOCKED" = 1 ] || { cat "$OUT/m1"; gate_open; fail "t: the merge did not wait for the wine"; }
( export PGAPPNAME=cellr_add
  psql "$PGURL" -X -qtA -v ON_ERROR_STOP=1 -c "insert into public.bottles (household_id, vintage_id) values ('$H', '$A_V')" >"$OUT/add" 2>&1 ) &
B=$!
blocked_or_done "$B" cellr_add
[ "$BLOCKED" = 1 ] || { cat "$OUT/add"; gate_open; fail "t: the bottle did not wait for the merge"; }
gate_open
wait "$A"; wait "$M1" || true; wait "$B" || true
grep -qi deadlock "$OUT/m1" "$OUT/add" && { cat "$OUT/m1" "$OUT/add"; fail "t: the merge and the bottle deadlocked"; }
grep -qi error "$OUT/m1" && { cat "$OUT/m1"; fail "t: the merge failed"; }
[ "$(wine_left "$A_W")" = 0 ] || fail "t: the merge did not finish"
grep -q catalog_scope_mismatch "$OUT/add" || { cat "$OUT/add"; fail "t: the bottle for a wine that is gone was not refused"; }
ok "t: a bottle added to the extra during the merge: it waits, and is refused because the wine is gone; no deadlock"

# u. the grapes of the extra are being taken off, because they were wrong
A_W="$(wine_in "$H" "Extra U")"; B_W="$(wine_in "$H" "Right U")"
grape "$A_W" "Testgrape A" 100
gate_close
SESSION_ACTOR=as_server held 0 "select public.admin_wine_set_grapes('$A_W', '[]', 'not on the label', $U1)" "select 1" >"$OUT/edit" &
A=$!
parked "$A"
( export PGAPPNAME=cellr_m1; merge_as 1 "$A_W" "$B_W" >"$OUT/m1" ) &
M1=$!
blocked_or_done "$M1" cellr_m1
[ "$BLOCKED" = 1 ] || { cat "$OUT/m1"; gate_open; fail "u: the merge did not wait for the grapes being taken off"; }
gate_open
wait "$A"; wait "$M1" || true
grep -qi error "$OUT/edit" "$OUT/m1" && { cat "$OUT/edit" "$OUT/m1"; fail "u: the edit or the merge failed"; }
grep -qx ok "$OUT/edit" || { cat "$OUT/edit"; fail "u: the grapes were not taken off"; }
[ "$(su "select count(*) from public.wine_grapes where wine_id = '$B_W'")" = 0 ] || fail "u: grapes taken off the extra came back on the wine that stays"
ok "u: the grapes of the extra taken off at the moment of the merge: waited for, and they do not come back"

# v. a year of a catalogue wine, which nothing refers to yet, is being corrected from 2015 to 2016
A_W="$(wine_in "$H" "Extra V")"
B_W="$(su "with p as (insert into public.producers (name, country_code, status, origin) values ('Domaine Shared V', 'FR', 'canonical', 'verified') returning id)
           insert into public.wines (producer_id, name, wine_type, country_code, status, origin)
           select id, 'Shared V', 'red', 'FR', 'canonical', 'verified' from p returning id")"
A_V="$(year_of "$A_W")"; B_V="$(year_of "$B_W")"
su "$(price "$A_V" 6000)" >/dev/null
gate_close
SESSION_ACTOR=as_server held 0 "$(admin_year "$B_V" 2016 null)" "select 1" >"$OUT/edit" &
A=$!
parked "$A"
( export PGAPPNAME=cellr_m1; merge_as 1 "$A_W" "$B_W" >"$OUT/m1" ) &
M1=$!
blocked_or_done "$M1" cellr_m1
[ "$BLOCKED" = 1 ] || { cat "$OUT/m1"; gate_open; fail "v: the merge did not wait for the year being corrected"; }
gate_open
wait "$A"; wait "$M1" || true
grep -qi error "$OUT/edit" "$OUT/m1" && { cat "$OUT/edit" "$OUT/m1"; fail "v: the correction or the merge failed"; }
grep -qx ok "$OUT/edit" || { cat "$OUT/edit"; fail "v: the correction was not made"; }
[ "$(su "select string_agg(v.year || ':' || (select count(*) from public.vintage_valuations p where p.vintage_id = v.id), ' ' order by v.year)
           from public.wine_vintages v where v.wine_id = '$B_W'")" = "2015:1 2016:0" ] || fail "v: what was known about 2015 is now about 2016"
ok "v: a year of a catalogue wine corrected at the moment of the merge: waited for, and what is known about 2015 stays about 2015"

# w and x: head-on. $1 = the case, $2 = what counts the other write's rows, given a wine, $3 = how many it makes.
# Exactly one of the two may have been undone: then nothing of it is there, and trying again finishes it.
settled_head_on() {
  local lost
  lost="$({ grep -li "deadlock detected" "$OUT/m1" "$OUT/other" || true; } | wc -l)"
  [ "$lost" -le 1 ] || { cat "$OUT/m1" "$OUT/other"; fail "$1: both were undone"; }
  grep -hi error "$OUT/m1" "$OUT/other" | grep -qvi "deadlock detected" && { cat "$OUT/m1" "$OUT/other"; fail "$1: an error other than a deadlock"; }
  if grep -qi "deadlock detected" "$OUT/m1"; then
    [ "$(wine_left "$A_W")" = 1 ] || fail "$1: the merge that was undone took the wine away"
    [ "$($2 "$A_W")" = "$3" ] || fail "$1: the other write is not whole after the merge was undone"
    merge_as 1 "$A_W" "$B_W" >"$OUT/again" || true
    grep -qi error "$OUT/again" && { cat "$OUT/again"; fail "$1: trying the merge again failed"; }
    [ "$($2 "$B_W")" = "$3" ] || fail "$1: the merge tried again did not take everything along"
  elif [ "$lost" = 1 ]; then
    [ "$($2 "$B_W")" = 0 ] || fail "$1: something is left of the write that was undone"
  else
    [ "$($2 "$B_W")" = "$3" ] || fail "$1: both were done, and something is missing"
  fi
  [ "$(wine_left "$A_W")" = 0 ] || fail "$1: the wine was not merged in the end"
}

photos_of() { su "select count(*) from public.bottle_photo_submissions where source_wine_id = '$1' and source_vintage_id is not null"; }
A_W="$(wine_in "$H" "Extra W")"; B_W="$(wine_in "$H" "Right W")"
A_V="$(year_of "$A_W")"
gate_close
# the row's own foreign keys, one after the other: first the wine, then (past the gate) the year
SESSION_ACTOR=as_root held 0 "select 1 from public.wines where id = '$A_W' for key share" \
  "insert into public.bottle_photo_submissions (user_id, household_id, source_wine_id, source_vintage_id, producer_text, wine_text, wine_type,
     year, photo_path, width, height, consent_granted_at)
   values ($U1, '$H', '$A_W', '$A_V', 'Domaine', 'Extra W', 'red', 2015, $U1::text || '/w1.jpg', 1200, 1600, now())" >"$OUT/other" &
A=$!
parked "$A"
( export PGAPPNAME=cellr_m1; merge_as 1 "$A_W" "$B_W" >"$OUT/m1" ) &
M1=$!
blocked_or_done "$M1" cellr_m1
[ "$BLOCKED" = 1 ] || { cat "$OUT/m1"; gate_open; fail "w: the merge did not wait for the photo being sent in"; }
gate_open
wait "$A" || true; wait "$M1" || true
settled_head_on w photos_of 1
ok "w: a bottle photo of the extra sent in at the moment of the merge: at most one is undone, whole, and trying again finishes it"

bottles_of() { su "select count(*) from public.bottles b join public.wine_vintages v on v.id = b.vintage_id where v.wine_id = '$1'"; }
A_W="$(wine_in "$H" "Extra X")"; B_W="$(wine_in "$H" "Right X")"
su "insert into public.wine_vintages (wine_id, year) values ('$A_W', 2015), ('$A_W', 2016)" >/dev/null
# the merge takes the years in the order of their ids: the bottles begin at the other end
LAST="$(su "select id from public.wine_vintages where wine_id = '$A_W' order by id desc limit 1")"
FIRST="$(su "select id from public.wine_vintages where wine_id = '$A_W' order by id limit 1")"
gate_close
SESSION_ACTOR=as_root held 0 "insert into public.bottles (household_id, vintage_id) values ('$H', '$LAST')" \
  "insert into public.bottles (household_id, vintage_id) values ('$H', '$FIRST')" >"$OUT/other" &
A=$!
parked "$A"
( export PGAPPNAME=cellr_m1; merge_as 1 "$A_W" "$B_W" >"$OUT/m1" ) &
M1=$!
blocked_or_done "$M1" cellr_m1
[ "$BLOCKED" = 1 ] || { cat "$OUT/m1"; gate_open; fail "x: the merge did not wait for the bottles being added"; }
gate_open
wait "$A" || true; wait "$M1" || true
settled_head_on x bottles_of 2
ok "x: bottles of two years of the extra added in one go at the moment of the merge: at most one is undone, whole, and trying again finishes it"

# ---- y to ag: what a merge refuses, at the moment it comes about or ends (0096) ----------------------------------------
# meets CASE ACTOR FIRST [AFTER]: the other session does FIRST and stops; member 1 merges A_W into B_W and has to wait;
# then the other does AFTER and commits. No deadlock, and the other one never fails. What the merge said is in m1.
meets() {
  gate_close
  SESSION_ACTOR=$2 held 0 "$3" "${4:-select 1}" >"$OUT/other" &
  local a=$! m
  parked "$a"
  ( export PGAPPNAME=cellr_m1; merge_as 1 "$A_W" "$B_W" >"$OUT/m1" ) &
  m=$!
  blocked_or_done "$m" cellr_m1
  [ "$BLOCKED" = 1 ] || { cat "$OUT/m1" "$OUT/other"; gate_open; fail "$1: the merge did not wait"; }
  gate_open
  wait "$a" || true; wait "$m" || true
  grep -qi deadlock "$OUT/m1" "$OUT/other" && { cat "$OUT/m1" "$OUT/other"; fail "$1: a deadlock"; }
  grep -qi error "$OUT/other" && { cat "$OUT/other"; fail "$1: the other write failed"; }
  return 0
}
merged() { grep -qi error "$OUT/m1" && { cat "$OUT/m1"; fail "$1: the merge failed"; }; [ "$(wine_left "$A_W")" = 0 ] || fail "$1: the wine was not merged"; }
refused() { grep -q "$2" "$OUT/m1" || { cat "$OUT/m1"; fail "$1: the merge was not refused with $2"; }; [ "$(wine_left "$A_W")" = 1 ] || fail "$1: a refused merge took the wine away"; }
# after_merge CASE SQL: the merge has done its work and not yet committed; the server runs SQL and has to wait
after_merge() {
  gate2_close
  ( export PGAPPNAME=cellr_merge
    psql "$PGURL" -X -qtA -v ON_ERROR_STOP=1 -c "begin; select test.as_service(); select public.merge_wines_as_user($U1, '$A_W', '$B_W'); select pg_advisory_xact_lock_shared($GATE2_KEY); commit;" >"$OUT/m1" 2>&1 ) &
  local m=$! o
  at_gate2 "$m" cellr_merge
  ( export PGAPPNAME=cellr_other
    psql "$PGURL" -X -qtA -v ON_ERROR_STOP=1 -c "begin; select test.as_service(); $2; commit;" >"$OUT/other" 2>&1 ) &
  o=$!
  blocked_or_done "$o" cellr_other
  [ "$BLOCKED" = 1 ] || { cat "$OUT/m1" "$OUT/other"; gate2_open; fail "$1: the other write did not wait for the merge"; }
  gate2_open
  wait "$m" || true; wait "$o" || true
  grep -qi deadlock "$OUT/m1" "$OUT/other" && { cat "$OUT/m1" "$OUT/other"; fail "$1: a deadlock"; }
  merged "$1"
}
two_wines() { A_W="$(wine_in "$H" "Extra $1")"; B_W="$(wine_in "$H" "Right $1")"; A_V="$(year_of "$A_W")"; B_V="$(year_of "$B_W")"; }
sent() { # wine, year: a photo user 1 sent of it that waits for a reviewer
  su "insert into public.bottle_photo_submissions (user_id, household_id, source_wine_id, source_vintage_id, producer_text, wine_text, wine_type,
        year, photo_path, width, height, consent_granted_at)
      values ($U1, '$H', '$1', '$2', 'Domaine', 'Wine', 'red', 2015, $U1::text || '/' || gen_random_uuid() || '.jpg', 1200, 1600, now()) returning id"
}
send() { # year: the call that sends one, of a bottle in the cellar, with its file stored
  local path
  path="$(su "insert into public.bottles (household_id, vintage_id) values ('$H', '$1');
              insert into storage.objects (bucket_id, name) values ('bottle-submissions', $U1::text || '/' || gen_random_uuid() || '.jpg') returning name")"
  echo "select public.submit_bottle_photos_as_user($U1, '$1', '[{\"path\": \"$path\", \"width\": 1200, \"height\": 1600}]', true)"
}
take_back() { echo "select public.withdraw_bottle_photos_as_user($U1, '$1')"; }

two_wines Y; S1="$(sent "$A_W" "$A_V")"; S2="$(sent "$B_W" "$B_V")"
meets y as_server "$(take_back "$S1")"
merged y
[ "$(su "select string_agg(id::text, ',') from public.bottle_photo_submissions where source_wine_id = '$B_W'")" = "$S2" ] || fail "y: the photo that stays is not there alone"
ok "y: one of two photos taken back at the moment of the merge: waited for, and the merge goes on"

two_wines Z; S1="$(sent "$A_W" "$A_V")"
meets z as_server "$(send "$B_V")"
refused z merge_photos_twice
[ "$(photos_of "$A_W")$(photos_of "$B_W")" = 11 ] || fail "z: a photo is gone"
su "begin; select test.as_server(1); $(take_back "$S1"); commit" >/dev/null
merge_as 1 "$A_W" "$B_W" >"$OUT/m1" || true
merged z
ok "z: a second photo sent at the moment of the merge: waited for, and refused; once one is taken back the merge goes on"

two_wines AA; S1="$(sent "$A_W" "$A_V")"
after_merge aa "$(send "$B_V")"
grep -q already_contributed "$OUT/other" || { cat "$OUT/other"; fail "aa: the second photo was not told there is one already"; }
[ "$(photos_of "$B_W")" = 1 ] || fail "aa: not exactly one photo"
ok "aa: a second photo sent during the merge: it waits, and is told there is one already"

two_wines AB; S1="$(sent "$A_W" "$A_V")"
after_merge ab "$(take_back "$S1")"
grep -qi error "$OUT/other" && { cat "$OUT/other"; fail "ab: taking the photo back failed"; }
[ "$(su "select count(*) from public.bottle_photo_submissions where id = '$S1'")" = 0 ] || fail "ab: the photo is still there"
ok "ab: the photo taken back during the merge: it waits, and is then taken back"

two_wines AC
meets ac as_server "$(send "$A_V")"
merged ac
[ "$(photos_of "$B_W")" = 1 ] || fail "ac: the photo sent just before the merge is not with the wine that stays"
ok "ac: the first photo of the extra sent at the moment of the merge: waited for, and kept; no deadlock"

two_wines AD; S1="$(sent "$A_W" "$A_V")"
ART="$(su "insert into public.wine_bottle_art (wine_id, path, content_type, width, height) values ('$A_W', '$A_W/x.png', 'image/png', 600, 1600) returning id")"
meets ad as_root "select 1 from public.wine_bottle_art where id = '$ART' for update" \
  "select 'published ' || public.admin_publish_bottle_art('$ART', array['$S1']::uuid[], $U1)"
merged ad
grep -q "published true" "$OUT/other" || { cat "$OUT/other"; fail "ad: the picture was not published"; }
[ "$(su "select status from public.bottle_photo_submissions where id = '$S1' and source_wine_id = '$B_W'")" = used ] || fail "ad: the photo is not with the wine that stays, as used"
ok "ad: a picture of the extra published from its photo at the moment of the merge: one after the other; no deadlock"

SHARED="$(su "with p as (insert into public.producers (name, country_code, status, origin) values ('Domaine Shared AE', 'FR', 'canonical', 'verified') returning id)
  insert into public.wines (producer_id, name, wine_type, country_code, status, origin)
  select id, 'Shared AE', 'red', 'FR', 'canonical', 'verified' from p returning id")"
two_wines AE
T="$(su "insert into public.tastings (household_id, vintage_id, user_id, score) values ('$H', '$A_V', test.uid(2), 8) returning id")"
meets ae as_root "insert into public.community_reviews (tasting_id, user_id, subject_wine_id, vintage_year, score, body, tasted_on)
  values ('$T', test.uid(2), '$SHARED', 2015, 8, 'Their own words', '2026-01-01')"
refused ae merge_review_of_other
[ "$(su "select body from public.community_reviews where tasting_id = '$T'")" = "Their own words" ] || fail "ae: the review is gone"
ok "ae: another member's review published at the moment of the merge: waited for, and the merge is refused"

two_wines AF
meets af as_server "select public.claim_ai_spend($U1, '$H', '$A_V', 'value')"
refused af merge_lookup_running
su "delete from private.ai_spend_claims" >/dev/null
merge_as 1 "$A_W" "$B_W" >"$OUT/m1" || true
merged af
ok "af: a price lookup that begins at the moment of the merge: waited for, and the merge is refused until it has ended"

two_wines AG; S1="$(sent "$A_W" "$A_V")"
su "insert into public.bottle_photo_submissions (user_id, source_wine_id, canonical_wine_id, producer_text, wine_text, wine_type, photo_path, width, height, consent_granted_at)
    values ($U1, '$SHARED', '$SHARED', 'Domaine', 'Shared', 'red', $U1::text || '/ag.jpg', 1200, 1600, now())" >/dev/null
meets ag as_server "select public.admin_wine_link('$B_W', '$SHARED', 'the same wine', $U1)"
refused ag merge_photos_changed
merge_as 1 "$A_W" "$B_W" >"$OUT/m1" || true
refused ag merge_photos_twice
ok "ag: the wine that stays linked to a catalogue wine at the moment of the merge: undone, and refused when tried again"

# ---- ah to ak: a profile being saved for the wine that stays (0101) ------------------------------------------------------
profile() { echo "insert into public.vintage_insights (household_id, vintage_id, output, model, generated_at) values ('$H', '$1', '{\"summary\": \"$2\"}', 'm', now())"; }
# as server/privileged/server-calls.ts saves an answer for a wine that had no profile when it was asked for
answer() { echo "update public.vintage_insights set output = '{\"summary\": \"$2\"}', model = 'm', generated_at = now() where household_id = '$H' and vintage_id = '$1' and generated_at is null returning 'saved'"; }
text() { # year, language, words: and as it keeps a text in another language
  echo "insert into public.vintage_profile_texts (household_id, vintage_id, language, output, model) values ('$H', '$1', '$2', '{\"summary\": \"$3\"}', 'm')
        on conflict (household_id, vintage_id, language) do update set output = excluded.output, generated_at = excluded.generated_at"
}
main_of() { su "select output->>'summary' || ', worth ' || coalesce(my_value_cents::text, 'nothing') from public.vintage_insights where vintage_id = '$1'"; }
texts_of() { su "select coalesce(string_agg(language || '=' || (output->>'summary'), ',' order by language), '') from public.vintage_profile_texts where vintage_id = '$1'"; }

two_wines AH
su "$(own "$B_V" 700)" >/dev/null
gate_close
SESSION_ACTOR=as_root held 0 "select 1 from public.wines where id in ('$A_W', '$B_W') for update; select 1 from public.wine_vintages where id in ('$A_V', '$B_V') for update" "select 1" >"$OUT/hold" &
A=$!
parked "$A"
( export PGAPPNAME=cellr_other
  psql "$PGURL" -X -qtA -v ON_ERROR_STOP=1 -c "begin; select test.as_service(); $(answer "$B_V" Dutch); commit;" >"$OUT/other" 2>&1 ) &
O=$!
blocked_or_done "$O" cellr_other
WAITED=$BLOCKED
gate_open
wait "$A"; wait "$O" || true
[ "$WAITED" = 0 ] || fail "ah: writing a profile that is there waited for the wine or its year: ai and aj then test something else"
grep -q saved "$OUT/other" || { cat "$OUT/other"; fail "ah: the profile was not saved"; }
ok "ah: writing the profile of a row that is there does not wait for the wine or the year a merge holds"

two_wines AI
su "$(own "$B_V" 700); $(profile "$A_V" English)" >/dev/null
meets ai as_server "$(answer "$B_V" Dutch)"
merged ai
grep -q saved "$OUT/other" || { cat "$OUT/other"; fail "ai: the answer was not saved"; }
[ "$(main_of "$B_V")" = "Dutch, worth 700" ] || fail "ai: the main profile is not the one that was saved: '$(main_of "$B_V")'"
[ "$(texts_of "$B_V")" = "und-1=English" ] || fail "ai: the extra's profile is lost: '$(texts_of "$B_V")'"
ok "ai: an answer saved for the wine that stays at the moment of the merge: waited for, and the extra's profile is kept beside it"

two_wines AJ
su "$(own "$B_V" 700); $(profile "$A_V" English)" >/dev/null
after_merge aj "$(answer "$B_V" Dutch)"
grep -qi "error\|saved" "$OUT/other" && { cat "$OUT/other"; fail "aj: the late answer went over the profile the merge put there"; }
[ "$(main_of "$B_V")" = "English, worth 700" ] || fail "aj: the main profile is not the extra's: '$(main_of "$B_V")'"
su "begin; select test.as_server(1); $(text "$B_V" nl Dutch); commit" >/dev/null
[ "$(main_of "$B_V") $(texts_of "$B_V")" = "English, worth 700 nl=Dutch" ] || fail "aj: not both are there: '$(texts_of "$B_V")'"
ok "aj: the merge first: the late answer waits, changes nothing, and has its place beside the other"

two_wines AK
su "$(profile "$A_V" English); $(profile "$B_V" "English 2")" >/dev/null
su "$(text "$A_V" nl Dutch)" >/dev/null
meets ak as_server "$(text "$B_V" nl "Dutch 2")"
merged ak
[ "$(main_of "$B_V")" = "English 2, worth nothing" ] || fail "ak: the main profile of the wine that stays did not stay: '$(main_of "$B_V")'"
[ "$(texts_of "$B_V")" = "nl=Dutch 2,und-1=English,und-2=Dutch" ] || fail "ak: a text is lost: '$(texts_of "$B_V")'"
ok "ak: a text saved in a language both have, at the moment of the merge: waited for, and all four are kept"
