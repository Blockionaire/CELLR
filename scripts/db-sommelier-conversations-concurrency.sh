#!/usr/bin/env bash
# The sommelier's history, migration 0084, under real concurrency: separate database sessions at the same moment,
# committing for real. Each question is one request of the app's server (service role), as the route runs it: it
# reserves the question's key (sommelier_begin_exchange_as_user), asks the sommelier (here: nothing), then keeps the
# answer with the reservation's token (sommelier_record_exchange_v2); a key that is busy is waited for as the server
# waits: by looking only (sommelier_await_exchange, with the ticket begin gave), never by reserving again. Every
# request's outcome is checked, and its conversation: only the errors a round names are allowed.
#
#   1. The same first question sent 8 times at once: exactly one request keeps it, the other seven get that very
#      answer back (replay): one conversation, one question, one answer. 40 rounds.
#   2. Two different first questions at once: both kept, two conversations, each whole. 40 rounds.
#   3. A follow-up racing a delete of its conversation: kept (then deleted with it), or refused as 'not_found' or
#      'reservation_gone'. Afterwards the conversation is gone with all its messages. 60 rounds.
#   4. Today's writer (0046) and the history's at once, for a person with a live conversation of before: both
#      succeed, nothing is lost, never a second 'single' conversation. 40 rounds.
#   5. "Delete all" racing a first question: afterwards nothing (the question was kept first, or refused as
#      'reservation_gone'), or exactly the question kept after the delete. Never half of one. 60 rounds.
#   6. Two renames at once: both succeed, one of the two titles stands, marked as the person's own. 40 rounds.
#   7. Two people sending the very same question key at once: both kept, each in a conversation of their own. 40 rounds.
#   8. One key sent for two different conversations at once: one is kept, the other is 'key_conflict'; never two
#      answers, never one moved. 40 rounds.
#   9. One request answering a question, one waiting for the same question, and "delete all" between them: the
#      waiting one ends ('gone') and asks nothing, the answering one keeps nothing, and the history stays deleted.
#      20 rounds.
# Uses a throwaway Postgres like scripts/db-test.sh; never point it anywhere else.
#   bash scripts/db-sommelier-conversations-concurrency.sh
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
# shellcheck source=lib/temp-cluster.sh
source "$ROOT/scripts/lib/temp-cluster.sh"
# shellcheck source=lib/session-order.sh
source "$ROOT/scripts/lib/session-order.sh"
cleanup() { stop_temp_cluster; }
trap cleanup EXIT
fail() { echo "✗ $1"; exit 1; }

su() { psql "$PGURL" -X -qtA -v ON_ERROR_STOP=1 -c "$1"; }
ANSWER='{"source":"ai","text":"Open the Barolo.","bottles":[]}'
# One transaction of the app's server (service role), like one PostgREST call. It first passes the barrier (the gate,
# held by its own session until every request of a round is waiting; once open, it passes at once).
q() { psql "$PGURL" -X -qtA -c "begin; select pg_advisory_xact_lock_shared($SESSION_GATE_KEY); select test.as_service(); $1; commit;" 2>&1 || true; }
last() { grep -v '^$' <<<"$1" | tail -1; }
# release N: opens the barrier once N requests wait at it.
release() {
  local i
  for i in $(seq 1 600); do
    [ "$(_count "select count(*) from pg_locks where locktype = 'advisory' and objid = $SESSION_GATE_KEY and not granted")" -ge "$1" ] && { gate_open; return 0; }
    sleep 0.02
  done
  fail "release: $1 requests did not reach the barrier within 12 s"
}
err() { sed -n 's/.*ERROR:  //p' <<<"$1" | head -1; }
# ask USER CONVERSATION KEY QUESTION: one request for a question. CONVERSATION is a quoted id or null. Prints one line:
#   kept <conversation>     it reserved the key and kept the answer
#   replay <conversation>   the key was answered already: that answer, nothing asked
#   busy                    the key stayed reserved by another request for 10 s (the route's 409)
#   gone                    the request it waited for ended without keeping it (the route's 409: ask again)
#   error <message>         the database refused it
ask() {
  local out b
  out=$(q "select concat_ws(' ', b ->> 'state', coalesce(b ->> 'conversationId', b ->> 'token', b ->> 'ticket')) from (select public.sommelier_begin_exchange_as_user('$1', '$H', $2, '$3') b) s")
  if grep -q 'ERROR:' <<<"$out"; then echo "error $(err "$out")"; return; fi
  b=$(last "$out")
  case "$b" in
    "replay "*) echo "$b" ;;
    "reserved "*)
      out=$(q "select concat_ws(' ', case when (r ->> 'replayed')::boolean then 'replay' else 'kept' end, r ->> 'conversationId') from (select public.sommelier_record_exchange_v2('$1', '$H', $2, '$3', '${b#reserved }', '$4', '$ANSWER'::jsonb, null, 'general') r) s")
      if grep -q 'ERROR:' <<<"$out"; then echo "error $(err "$out")"; else last "$out"; fi ;;
    "busy "*) waitfor "$1" "$2" "$3" "${b#busy }" ;;
    *) echo "error unexpected answer: $b" ;;
  esac
}
# waitfor USER CONVERSATION KEY TICKET: the server's wait for a question another request holds. Looks only, as often
# as the server does here (every 50 ms, 10 s at most); prints replay <conversation>, gone, busy or error <message>.
waitfor() {
  local out b i
  for i in $(seq 1 200); do
    sleep 0.05
    out=$(q "select concat_ws(' ', b ->> 'state', b ->> 'conversationId') from (select public.sommelier_await_exchange_as_user('$1', '$H', $2, '$3', '$4') b) s")
    if grep -q 'ERROR:' <<<"$out"; then echo "error $(err "$out")"; return; fi
    b=$(last "$out")
    case "$b" in
      "replay "* | gone) echo "$b"; return ;;
      busy) ;;
      *) echo "error unexpected answer: $b"; return ;;
    esac
  done
  echo busy
}
# A call that must succeed: prints its last line, fails the script on any error.
must() { local out; out=$(q "$1"); grep -q 'ERROR:' <<<"$out" && fail "$2: $(err "$out")"; last "$out"; }
v1() { echo "select public.sommelier_record_exchange('$U', '$H', '$1', '$2', '$ANSWER'::jsonb, null, 'general')"; }
uuid() { su "select gen_random_uuid()"; }
reset() { su "delete from public.sommelier_conversations; delete from private.sommelier_reservations" >/dev/null; }
started() { local r; r=$(ask "$1" null "$(uuid)" "$2"); [[ "$r" == "kept "* ]] || fail "$3: a first question was not kept: $r"; echo "${r#kept }"; }
# No message without a whole exchange, no 'single' twin, every conversation with at least one exchange, no
# reservation left behind by a request that finished.
sound() {
  [ "$(su "select count(*) from public.sommelier_messages m where not exists (select 1 from public.sommelier_conversations c where c.id = m.conversation_id)")" = 0 ] || fail "$1: a message without its conversation"
  [ "$(su "select count(*) from public.sommelier_messages q where q.role = 'user' and not exists (select 1 from public.sommelier_messages a where a.reply_to = q.id)")" = 0 ] || fail "$1: a question without its answer"
  [ "$(su "select count(*) from public.sommelier_conversations c where not exists (select 1 from public.sommelier_messages m where m.conversation_id = c.id)")" = 0 ] || fail "$1: an empty conversation"
  [ "$(su "select coalesce(max(n), 0) from (select count(*) n from public.sommelier_conversations where kind = 'single' group by user_id) s")" -le 1 ] || fail "$1: two 'single' conversations for one person"
  [ "$(su "select count(*) from private.sommelier_reservations")" = 0 ] || fail "$1: a reservation outlived its request"
}

start_temp_cluster 25486
apply_schema "$ROOT" >/dev/null 2>&1 || fail "the schema did not apply"
psql "$PGURL" -X -q -v ON_ERROR_STOP=1 -f "$ROOT/supabase/tests/_framework.sql" >/dev/null 2>&1
su "select test.mk_users(2)" >/dev/null
U=$(su "select test.uid(1)")
U2=$(su "select test.uid(2)")
H=$(psql "$PGURL" -X -qtA -c "begin; select test.as_user(1); select public.create_household('Race'); commit;" | tail -1)
su "insert into public.household_members (household_id, user_id, role) values ('$H', '$U2', 'member')" >/dev/null
# The shipped retention is 7 days; these rounds are about order, not time.

echo "1. the same first question 8 times at once"
for round in $(seq 1 40); do
  reset; Q=$(uuid); gate_close; pids=()
  for i in $(seq 1 8); do ask "$U" null "$Q" 'Same question' >"$CLUSTER/out$i" & pids+=($!); done
  release 8; wait "${pids[@]}"
  C=$(su "select id from public.sommelier_conversations")
  [ "$(su "select count(*) from public.sommelier_conversations")" = 1 ] || fail "round $round: not exactly one conversation"
  [ "$(su "select count(*) from public.sommelier_messages")" = 2 ] || fail "round $round: not exactly one question and one answer"
  [ "$(cat "$CLUSTER"/out{1..8} | grep -cx "kept $C")" = 1 ] || fail "round $round: not exactly one request kept it: $(cat "$CLUSTER"/out{1..8} | tr '\n' ';')"
  [ "$(cat "$CLUSTER"/out{1..8} | grep -cx "replay $C")" = 7 ] || fail "round $round: not seven replays of it: $(cat "$CLUSTER"/out{1..8} | tr '\n' ';')"
  sound "1/$round"
done

echo "2. two different first questions at once"
for round in $(seq 1 40); do
  reset; gate_close
  ask "$U" null "$(uuid)" 'First' >"$CLUSTER/out1" & a=$!
  ask "$U" null "$(uuid)" 'Second' >"$CLUSTER/out2" & b=$!
  release 2; wait $a $b
  A=$(cat "$CLUSTER/out1"); B=$(cat "$CLUSTER/out2")
  [[ "$A" == "kept "* && "$B" == "kept "* && "$A" != "$B" ]] || fail "round $round: not two kept, in two conversations: $A; $B"
  [ "$(su "select count(*) from public.sommelier_conversations where kind = 'multi' and id in ('${A#kept }', '${B#kept }')")" = 2 ] || fail "round $round: not those two conversations"
  [ "$(su "select count(*) from public.sommelier_messages")" = 4 ] || fail "round $round: not two whole exchanges"
  sound "2/$round"
done

echo "3. a follow-up racing a delete of its conversation"
stored=0; late=0; gone=0
for round in $(seq 1 60); do
  reset
  C=$(started "$U" 'Start' "3/$round")
  gate_close
  ask "$U" "'$C'" "$(uuid)" 'Follow-up' >"$CLUSTER/out1" & a=$!
  q "select public.sommelier_delete_conversation_as_user('$U', '$H', '$C')" >"$CLUSTER/out2" & b=$!
  release 2; wait $a $b
  grep -q 'ERROR:' "$CLUSTER/out2" && fail "round $round: the delete failed: $(cat "$CLUSTER/out2")"
  case "$(cat "$CLUSTER/out1")" in
    "kept $C") stored=$((stored + 1)) ;;
    "error not_found") late=$((late + 1)) ;;
    "error reservation_gone") gone=$((gone + 1)) ;;
    *) fail "round $round: the follow-up ended otherwise: $(cat "$CLUSTER/out1")" ;;
  esac
  [ "$(su "select count(*) from public.sommelier_conversations")" = 0 ] || fail "round $round: the deleted conversation is there"
  [ "$(su "select count(*) from public.sommelier_messages")" = 0 ] || fail "round $round: messages outlived their conversation"
  sound "3/$round"
done
echo "   kept then deleted: $stored, refused after the delete: $late, deleted while it was answered: $gone"

echo "4. today's writer and the history's writer at once, with a live conversation of before"
for round in $(seq 1 40); do
  reset
  su "$(v1 "$(uuid)" 'Before the history')" >/dev/null
  S=$(su "select id from public.sommelier_conversations where kind = 'single'")
  gate_close
  q "$(v1 "$(uuid)" 'The old way')" >"$CLUSTER/out1" & a=$!
  ask "$U" null "$(uuid)" 'The new way' >"$CLUSTER/out2" & b=$!
  release 2; wait $a $b
  grep -q 'ERROR:' "$CLUSTER/out1" && fail "round $round: today's writer failed: $(cat "$CLUSTER/out1")"
  grep -q '"conversationId"' "$CLUSTER/out1" || fail "round $round: today's writer gave no answer: $(cat "$CLUSTER/out1")"
  N=$(cat "$CLUSTER/out2")
  [[ "$N" == "kept "* && "$N" != "kept $S" ]] || fail "round $round: the history's question was not kept in a new conversation: $N"
  # Either order: the conversation of before is still there (adopted, or continued the old way), with its first question.
  [ "$(su "select count(*) from public.sommelier_messages where conversation_id = '$S' and content = 'Before the history'")" = 1 ] || fail "round $round: the conversation of before lost its question"
  [ "$(su "select count(*) from public.sommelier_messages where conversation_id = '${N#kept }' and content = 'The new way'")" = 1 ] || fail "round $round: the new question is not in its conversation"
  [ "$(su "select count(*) from public.sommelier_messages")" = 6 ] || fail "round $round: not three whole exchanges"
  sound "4/$round"
done

echo "5. \"delete all\" racing a first question"
none=0; gone=0; one=0
for round in $(seq 1 60); do
  reset
  started "$U" 'Older' "5/$round" >/dev/null
  gate_close
  ask "$U" null "$(uuid)" 'Racing' >"$CLUSTER/out1" & a=$!
  q "select public.sommelier_delete_all_conversations_as_user('$U', '$H')" >"$CLUSTER/out2" & b=$!
  release 2; wait $a $b
  grep -q 'ERROR:' "$CLUSTER/out2" && fail "round $round: delete all failed: $(cat "$CLUSTER/out2")"
  [[ "$(last "$(cat "$CLUSTER/out2")")" =~ ^[12]$ ]] || fail "round $round: delete all deleted neither one nor two: $(cat "$CLUSTER/out2")"
  R=$(cat "$CLUSTER/out1")
  n=$(su "select count(*) from public.sommelier_conversations")
  case "$n:$R" in
    "0:kept "*) none=$((none + 1)) ;;
    "0:error reservation_gone") gone=$((gone + 1)) ;;
    "1:kept "*) one=$((one + 1))
       [ "$(su "select count(*) from public.sommelier_messages where conversation_id = '${R#kept }' and content = 'Racing'")" = 1 ] || fail "round $round: what is left is not the racing question" ;;
    *) fail "round $round: $n conversations left after delete all, the question: $R" ;;
  esac
  sound "5/$round"
done
echo "   kept then deleted: $none, deleted while it was answered: $gone, kept after the delete: $one"

echo "6. two renames at once"
for round in $(seq 1 40); do
  reset
  C=$(started "$U" 'Start' "6/$round")
  gate_close
  q "select public.sommelier_rename_conversation_as_user('$U', '$H', '$C', 'Title A') ->> 'title'" >"$CLUSTER/out1" & a=$!
  q "select public.sommelier_rename_conversation_as_user('$U', '$H', '$C', 'Title B') ->> 'title'" >"$CLUSTER/out2" & b=$!
  release 2; wait $a $b
  [ "$(last "$(cat "$CLUSTER/out1")")" = 'Title A' ] && [ "$(last "$(cat "$CLUSTER/out2")")" = 'Title B' ] || fail "round $round: a rename failed: $(cat "$CLUSTER/out1" "$CLUSTER/out2")"
  [ "$(su "select count(*) from public.sommelier_conversations where id = '$C' and title in ('Title A', 'Title B') and title_source = 'manual'")" = 1 ] || fail "round $round: neither title stands"
done

echo "7. two people sending the very same key at once"
for round in $(seq 1 40); do
  reset; K=$(uuid); gate_close
  ask "$U" null "$K" 'Mine' >"$CLUSTER/out1" & a=$!
  ask "$U2" null "$K" 'Theirs' >"$CLUSTER/out2" & b=$!
  release 2; wait $a $b
  A=$(cat "$CLUSTER/out1"); B=$(cat "$CLUSTER/out2")
  [[ "$A" == "kept "* && "$B" == "kept "* && "$A" != "$B" ]] || fail "round $round: not both kept, apart: $A; $B"
  [ "$(su "select count(*) from public.sommelier_conversations where id = '${A#kept }' and user_id = '$U'")" = 1 ] || fail "round $round: mine is not mine"
  [ "$(su "select count(*) from public.sommelier_conversations where id = '${B#kept }' and user_id = '$U2'")" = 1 ] || fail "round $round: theirs is not theirs"
  [ "$(su "select string_agg(content, ',' order by content) from public.sommelier_messages where client_key = '$K'")" = 'Mine,Theirs' ] || fail "round $round: the two questions are not each kept once"
  sound "7/$round"
done

echo "8. one key for two different conversations at once"
for round in $(seq 1 40); do
  reset
  C1=$(started "$U" 'One' "8/$round"); C2=$(started "$U" 'Two' "8/$round")
  K=$(uuid); gate_close
  ask "$U" "'$C1'" "$K" 'Where does it go?' >"$CLUSTER/out1" & a=$!
  ask "$U" "'$C2'" "$K" 'Where does it go?' >"$CLUSTER/out2" & b=$!
  release 2; wait $a $b
  A=$(cat "$CLUSTER/out1"); B=$(cat "$CLUSTER/out2")
  case "$A|$B" in
    "kept $C1|error key_conflict" | "error key_conflict|kept $C2") ;;
    *) fail "round $round: not one kept and one conflict: $A; $B" ;;
  esac
  [ "$(su "select count(*) from public.sommelier_messages where client_key = '$K'")" = 1 ] || fail "round $round: the key was kept other than once"
  sound "8/$round"
done

echo "9. one request answering, one waiting for the same question, and \"delete all\" between them"
for round in $(seq 1 20); do
  reset; Q=$(uuid)
  T=$(must "select public.sommelier_begin_exchange_as_user('$U', '$H', null, '$Q') ->> 'token'" "9/$round: the first request")
  W=$(must "select public.sommelier_begin_exchange_as_user('$U', '$H', null, '$Q') ->> 'ticket'" "9/$round: the second request")
  [ -n "$T" ] && [ -n "$W" ] || fail "round $round: not one request answering and one told to wait: $T; $W"
  waitfor "$U" null "$Q" "$W" >"$CLUSTER/out1" & a=$!
  must "select public.sommelier_delete_all_conversations_as_user('$U', '$H')" "9/$round: delete all" >/dev/null
  wait $a
  [ "$(cat "$CLUSTER/out1")" = gone ] || fail "round $round: the waiting request did not end: $(cat "$CLUSTER/out1")"
  out=$(q "select public.sommelier_record_exchange_v2('$U', '$H', null, '$Q', '$T', 'Same', '$ANSWER'::jsonb, null, 'general')")
  [ "$(err "$out")" = reservation_gone ] || fail "round $round: the answering request kept it after delete all: $out"
  [ "$(su "select count(*) from public.sommelier_conversations")" = 0 ] || fail "round $round: delete all was undone"
  sound "9/$round"
done

echo "✓ the sommelier's history holds under concurrency"
