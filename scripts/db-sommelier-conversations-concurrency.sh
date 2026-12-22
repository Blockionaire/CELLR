#!/usr/bin/env bash
# The sommelier's history, migration 0081, under real concurrency: separate database sessions at the same moment,
# committing for real. The app's server stores (service role); the person renames and deletes (role `authenticated`).
#
#   1. The same question sent 8 times at once, with no conversation named: ONE conversation, one question, one
#      answer; the other seven are answered from what was kept (replay). 40 rounds.
#   2. Two different first questions at once: two conversations, each whole. 40 rounds.
#   3. A follow-up racing a delete of its conversation: afterwards the conversation is gone with all its messages
#      (stored first, then deleted with it), or the follow-up was refused ('conversation_not_found'). Never a message
#      without a conversation, never a conversation that came back. 60 rounds.
#   4. Today's writer (0046) and the history's writer at once, for a person with a live conversation of before: it is
#      adopted exactly once, nothing is lost, and there is never a second 'single' conversation. 40 rounds.
#   5. "Delete all" racing a first question: afterwards nothing at all, or exactly one whole conversation (the
#      question came after the delete). Never half of one. 60 rounds.
#   6. Two renames at once: one of the two titles stands, marked as the person's own. 40 rounds.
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
# One request, waiting first at the barrier (the gate, held by its own session until every request is waiting).
# server: the app's server (service role). person N: a signed-in member, like one PostgREST call.
server() { psql "$PGURL" -X -qtA -c "begin; select pg_advisory_xact_lock_shared($SESSION_GATE_KEY); select test.as_service(); $1; commit;" 2>&1 | grep -v '^$' || true; }
person() { psql "$PGURL" -X -qtA -c "begin; select pg_advisory_xact_lock_shared($SESSION_GATE_KEY); select test.as_user($1); $2; commit;" 2>&1 | grep -v '^$' || true; }
release() {
  local i
  for i in $(seq 1 600); do
    [ "$(_count "select count(*) from pg_locks where locktype = 'advisory' and objid = $SESSION_GATE_KEY and not granted")" -ge "$1" ] && { gate_open; return 0; }
    sleep 0.02
  done
  fail "release: $1 requests did not reach the barrier within 12 s"
}
v2() { echo "select public.sommelier_record_exchange_v2('$U', '$H', $1, '$2', '$3', '$ANSWER'::jsonb, null, 'general')"; }
v1() { echo "select public.sommelier_record_exchange('$U', '$H', '$1', '$2', '$ANSWER'::jsonb, null, 'general')"; }
uuid() { su "select gen_random_uuid()"; }
reset() { su "delete from public.sommelier_conversations" >/dev/null; }
# No message without a whole exchange, no 'single' twin, every conversation with at least one exchange.
sound() {
  [ "$(su "select count(*) from public.sommelier_messages m where not exists (select 1 from public.sommelier_conversations c where c.id = m.conversation_id)")" = 0 ] || fail "$1: a message without its conversation"
  [ "$(su "select count(*) from public.sommelier_messages q where q.role = 'user' and not exists (select 1 from public.sommelier_messages a where a.reply_to = q.id)")" = 0 ] || fail "$1: a question without its answer"
  [ "$(su "select count(*) from public.sommelier_conversations c where not exists (select 1 from public.sommelier_messages m where m.conversation_id = c.id)")" = 0 ] || fail "$1: an empty conversation"
  [ "$(su "select coalesce(max(n), 0) from (select count(*) n from public.sommelier_conversations where kind = 'single' group by user_id) s")" -le 1 ] || fail "$1: two 'single' conversations for one person"
}

start_temp_cluster 25486
apply_schema "$ROOT" >/dev/null 2>&1 || fail "the schema did not apply"
psql "$PGURL" -X -q -v ON_ERROR_STOP=1 -f "$ROOT/supabase/tests/_framework.sql" >/dev/null 2>&1
su "select test.mk_users(1)" >/dev/null
U=$(su "select test.uid(1)")
H=$(psql "$PGURL" -X -qtA -c "begin; select test.as_user(1); select public.create_household('Race'); commit;" | tail -1)
# The shipped retention is 7 days; these rounds are about order, not time.

echo "1. the same question 8 times at once"
for round in $(seq 1 40); do
  reset; Q=$(uuid); gate_close; pids=()
  for _ in $(seq 1 8); do server "$(v2 null "$Q" 'Same question')" >/dev/null & pids+=($!); done
  release 8; wait "${pids[@]}"
  [ "$(su "select count(*) from public.sommelier_conversations")" = 1 ] || fail "round $round: not exactly one conversation"
  [ "$(su "select count(*) from public.sommelier_messages")" = 2 ] || fail "round $round: not exactly one question and one answer"
  sound "1/$round"
done

echo "2. two different first questions at once"
for round in $(seq 1 40); do
  reset; gate_close
  server "$(v2 null "$(uuid)" 'First')" >/dev/null & a=$!
  server "$(v2 null "$(uuid)" 'Second')" >/dev/null & b=$!
  release 2; wait $a $b
  [ "$(su "select count(*) from public.sommelier_conversations where kind = 'multi'")" = 2 ] || fail "round $round: not two conversations"
  [ "$(su "select count(*) from public.sommelier_messages")" = 4 ] || fail "round $round: not two whole exchanges"
  sound "2/$round"
done

echo "3. a follow-up racing a delete of its conversation"
stored=0; refused=0
for round in $(seq 1 60); do
  reset
  C=$(su "select ($(v2 null "$(uuid)" 'Start')) ->> 'conversationId'" | tail -1)
  gate_close
  server "$(v2 "'$C'" "$(uuid)" 'Follow-up')" >"$CLUSTER/out" 2>&1 & a=$!
  person 1 "select public.sommelier_delete_conversation('$C')" >/dev/null & b=$!
  release 2; wait $a $b
  if grep -q conversation_not_found "$CLUSTER/out"; then refused=$((refused + 1)); else stored=$((stored + 1)); fi
  [ "$(su "select count(*) from public.sommelier_conversations")" = 0 ] || fail "round $round: the deleted conversation is there"
  [ "$(su "select count(*) from public.sommelier_messages")" = 0 ] || fail "round $round: messages outlived their conversation"
done
echo "   stored then deleted: $stored, refused: $refused"

echo "4. today's writer and the history's writer at once, with a live conversation of before"
for round in $(seq 1 40); do
  reset
  su "$(v1 "$(uuid)" 'Before the history')" >/dev/null
  S=$(su "select id from public.sommelier_conversations where kind = 'single'")
  gate_close
  server "$(v1 "$(uuid)" 'The old way')" >"$CLUSTER/out1" 2>&1 & a=$!
  server "$(v2 null "$(uuid)" 'The new way')" >"$CLUSTER/out2" 2>&1 & b=$!
  release 2; wait $a $b
  grep -qi error "$CLUSTER/out1" "$CLUSTER/out2" && fail "round $round: a writer failed: $(cat "$CLUSTER/out1" "$CLUSTER/out2")"
  # Either order: the conversation of before is still there (adopted, or continued the old way), with its first question.
  [ "$(su "select count(*) from public.sommelier_messages where conversation_id = '$S' and content = 'Before the history'")" = 1 ] || fail "round $round: the conversation of before lost its question"
  [ "$(su "select count(*) from public.sommelier_messages")" = 6 ] || fail "round $round: not three whole exchanges"
  sound "4/$round"
done

echo "5. \"delete all\" racing a first question"
none=0; one=0
for round in $(seq 1 60); do
  reset
  su "$(v2 null "$(uuid)" 'Older')" >/dev/null
  gate_close
  server "$(v2 null "$(uuid)" 'Racing')" >/dev/null & a=$!
  person 1 "select public.sommelier_delete_all_conversations('$H')" >/dev/null & b=$!
  release 2; wait $a $b
  n=$(su "select count(*) from public.sommelier_conversations")
  case "$n" in
    0) none=$((none + 1)) ;;
    1) one=$((one + 1)); [ "$(su "select count(*) from public.sommelier_messages where content = 'Racing'")" = 1 ] || fail "round $round: what is left is not the racing question" ;;
    *) fail "round $round: $n conversations left after delete all" ;;
  esac
  sound "5/$round"
done
echo "   nothing left: $none, the later question left: $one"

echo "6. two renames at once"
for round in $(seq 1 40); do
  reset
  C=$(su "select ($(v2 null "$(uuid)" 'Start')) ->> 'conversationId'" | tail -1)
  gate_close
  person 1 "select public.sommelier_rename_conversation('$H', '$C', 'Title A')" >/dev/null & a=$!
  person 1 "select public.sommelier_rename_conversation('$H', '$C', 'Title B')" >/dev/null & b=$!
  release 2; wait $a $b
  [ "$(su "select count(*) from public.sommelier_conversations where id = '$C' and title in ('Title A', 'Title B') and title_source = 'manual'")" = 1 ] || fail "round $round: neither title stands"
done

echo "✓ the sommelier's history holds under concurrency"
