#!/usr/bin/env bash
# Upgrade rehearsal for migration 0081 (the sommelier's history): a database that already holds conversations of
# migration 0046 gets the migration, and afterwards
#   * every conversation, message and rating is still there, byte for byte, and every conversation is kind 'single';
#   * today's application (its direct statements and its writer) works on them exactly as before;
#   * the 7 days still hold for them, and an expired conversation was not brought back;
#   * the shipped retention of the history is 7 days;
#   * no signed-in session can call the history's functions: only the app's server, as the person;
#   * a live conversation joins the history only once the history is read, an expired one never;
#   * a question asked before the migration is still answered once: its id, sent again through the history, gives
#     back what was kept (no second answer after the switch).
# The migration is applied as Supabase applies it: in ONE transaction, so its `set local lock_timeout` holds and a
# failure leaves nothing half done.
# Uses a throwaway Postgres like scripts/db-test.sh; never point it anywhere else.
#   bash scripts/db-sommelier-conversations-upgrade.sh
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
# shellcheck source=lib/temp-cluster.sh
source "$ROOT/scripts/lib/temp-cluster.sh"
trap stop_temp_cluster EXIT
fail() { echo "✗ $1"; exit 1; }
su() { psql "$PGURL" -X -qtA -v ON_ERROR_STOP=1 -c "$1"; }
as() { psql "$PGURL" -X -qtA -v ON_ERROR_STOP=1 -c "begin; select test.as_user($1); $2; commit;" | grep -v '^$' | tail -1; }
# The app's server (service role): the history is read only like this, as the person (their *_as_user calls).
srv() { psql "$PGURL" -X -qtA -v ON_ERROR_STOP=1 -c "begin; select test.as_service(); $1; commit;" | grep -v '^$' | tail -1; }
MIGRATION="$ROOT/supabase/migrations/20261231000081_sommelier_multi_conversations.sql"
ANSWER='{"source":"ai","text":"Open the Barolo.","bottles":[],"interactive":{"v":1}}'

start_temp_cluster 25485
"${PSQL[@]}" -X -v ON_ERROR_STOP=1 -q -f "$ROOT/supabase/tests/shim.sql" >/dev/null 2>&1 || fail "the shim did not apply"
for f in "$ROOT"/supabase/migrations/*.sql; do
  [ "$f" = "$MIGRATION" ] && break
  "${PSQL[@]}" -X -v ON_ERROR_STOP=1 -q -f "$f" >/dev/null 2>&1 || fail "did not apply: $(basename "$f")"
done
for f in "$ROOT"/supabase/seed/*.sql; do "${PSQL[@]}" -X -v ON_ERROR_STOP=1 -q -f "$f" >/dev/null 2>&1; done
psql "$PGURL" -X -q -v ON_ERROR_STOP=1 -f "$ROOT/supabase/tests/_framework.sql" >/dev/null 2>&1

echo "• before 0081: three people, a live conversation, an expired one, one of a person who left, a rating"
su "select test.mk_users(3)" >/dev/null
H=$(as 1 "select public.create_household('Upgrade')")
su "insert into public.household_members (household_id, user_id, role) values ('$H', test.uid(2), 'member'), ('$H', test.uid(3), 'member')" >/dev/null
rec() { su "begin; select test.as_service(); select public.sommelier_record_exchange(test.uid($1), '$H', gen_random_uuid(), '$2', '$ANSWER'::jsonb, 'gpt-6-luna-2026-09-22', 'pairing'); commit;" >/dev/null; }
rec 1 'What goes with lamb?'; rec 1 'And with cheese?'; rec 2 'Too long ago'; rec 3 'Before I left'
A=$(su "select id from public.sommelier_messages where user_id = test.uid(1) and role = 'assistant' order by seq limit 1")
as 1 "select public.sommelier_set_feedback('$A', 'positive')" >/dev/null
su "update public.sommelier_conversations set last_activity_at = now() - interval '8 days' where user_id = test.uid(2)" >/dev/null
su "delete from public.household_members where household_id = '$H' and user_id = test.uid(3)" >/dev/null
snapshot() {
  su "select md5(string_agg(t, '|' order by t)) from (
        select 'c' || id || user_id || household_id || created_at || last_activity_at as t from public.sommelier_conversations
        union all select 'm' || id || conversation_id || user_id || seq || role || coalesce(content, '') || coalesce(answer::text, '') || coalesce(reply_to::text, '') || coalesce(model, '') || coalesce(question_kind, '') || created_at from public.sommelier_messages
        union all select 'f' || user_id || message_id || conversation_id || rating || coalesce(model, '') || created_at || updated_at from public.sommelier_feedback) s"
}
BEFORE=$(snapshot)

echo "• applying 0081, in one transaction"
"${PSQL[@]}" -X -v ON_ERROR_STOP=1 -q --single-transaction -f "$MIGRATION" >"$CLUSTER/migration.out" 2>&1 || fail "0081 did not apply on a database with conversations: $(cat "$CLUSTER/migration.out")"
grep -qi 'warning' "$CLUSTER/migration.out" && fail "0081 warned (a statement outside its transaction?): $(cat "$CLUSTER/migration.out")"

[ "$(snapshot)" = "$BEFORE" ] || fail "a conversation, message or rating changed"
[ "$(su "select count(*) from public.sommelier_conversations where kind <> 'single' or title is not null or pinned_at is not null")" = 0 ] || fail "an existing conversation is not a plain 'single' one"
[ "$(su "select inactive_days from private.sommelier_retention where tier = 'default'")" = 7 ] || fail "the shipped retention is not 7 days"
[ "$(su "select count(*) from public.sommelier_messages where client_key is not null")" = 0 ] || fail "an existing message was given a key"
echo "✓ nothing changed: 3 conversations, 8 messages and 1 rating are as they were, all 'single'; retention 7 days"

[ "$(as 1 "select count(*) from public.sommelier_conversations")" = 1 ] || fail "person 1 does not see their conversation"
[ "$(as 1 "select count(*) from public.sommelier_messages")" = 4 ] || fail "person 1 does not see their four messages"
[ "$(as 2 "select count(*) from public.sommelier_conversations")" = 0 ] || fail "an expired conversation is visible"
[ "$(as 3 "select count(*) from public.sommelier_conversations")" = 0 ] || fail "a conversation of a household its person left is visible"
[ "$(as 1 "select public.sommelier_set_feedback('$A', 'negative')")" = negative ] || fail "rating an answer no longer works"
rec 1 'One more, the old way'
[ "$(su "select count(*) from public.sommelier_conversations where user_id = test.uid(1)")" = 1 ] || fail "today's writer did not continue the one conversation"
[ "$(su "select count(*) from public.sommelier_messages where user_id = test.uid(1)")" = 6 ] || fail "today's writer did not append"
echo "✓ today's application: reads, rates and continues its one conversation; expired and left ones stay hidden"

[ "$(su "begin; select test.as_service(); select public.sommelier_purge_expired(); commit;" | tail -1)" = 2 ] || fail "the clean-up did not delete exactly the expired and the left conversation"
echo "✓ the hourly clean-up deletes the two dead conversations, as before"

if psql "$PGURL" -X -qtA -c "begin; select test.as_user(1); select public.sommelier_list_conversations('$H'); commit;" >/dev/null 2>&1; then
  fail "a signed-in session could read the history (it would adopt today's conversation while the switch is off)"
fi
[ "$(su "select count(*) from public.sommelier_conversations where kind = 'multi'")" = 0 ] || fail "a session's call changed a conversation"
echo "✓ a signed-in session cannot call the history: nothing is adopted while the switch is off"

rec 2 'Alive again, the old way'
su "update public.sommelier_conversations set last_activity_at = now() - interval '8 days' where user_id = test.uid(2)" >/dev/null
[ "$(srv "select public.sommelier_list_conversations_as_user(test.uid(2), '$H') ->> 'total'")" = 0 ] || fail "an expired conversation was adopted into the history"
[ "$(su "select count(*) from public.sommelier_conversations where user_id = test.uid(2)")" = 0 ] || fail "an expired conversation was kept"
[ "$(srv "select public.sommelier_list_conversations_as_user(test.uid(1), '$H') -> 'conversations' -> 0 ->> 'title'")" = "What goes with lamb?" ] || fail "the live conversation did not join the history under its first question"
[ "$(srv "select jsonb_array_length(public.sommelier_get_conversation_as_user(test.uid(1), '$H', (select (public.sommelier_list_conversations_as_user(test.uid(1), '$H') -> 'conversations' -> 0 ->> 'id')::uuid)) -> 'messages')")" = 3 ] || fail "the adopted conversation lost an exchange"
[ "$(su "select count(*) from public.sommelier_feedback where message_id = '$A' and rating = 'negative'")" = 1 ] || fail "the rating did not come along"
echo "✓ read through the history: the live conversation joins it with its 3 exchanges and its rating; the expired one is deleted"

Q=$(su "select id from public.sommelier_messages where user_id = test.uid(1) and role = 'user' and content = 'What goes with lamb?'")
[ "$(srv "select public.sommelier_begin_exchange_as_user(test.uid(1), '$H', null, '$Q') ->> 'state'")" = replay ] || fail "a question of before, sent again, would be answered twice"
[ "$(srv "select public.sommelier_begin_exchange_as_user(test.uid(1), '$H', null, '$Q') ->> 'messageId'")" = "$A" ] || fail "a question of before was not answered with what was kept"
echo "✓ a question of before, sent again through the history, gets back what was kept"
echo "✓ upgrade rehearsal passed"
