-- 0081: the sommelier's history. Several conversations per person per household, read only through functions that take
-- the person from auth.uid(); today's single conversation (0046) keeps working next to it; retention is configuration.
-- No session may call the history's functions: the server runs them as the person (their *_as_user calls, service
-- role only). Their logic is tested as a person meets it, through the test-only role of _api_caller.sql (granted the
-- person's functions below, never the *_as_user calls); what a session itself may run is tested without it.
begin;
\ir _api_caller.sql
grant execute on function
  public.sommelier_list_conversations(uuid, integer, boolean, timestamptz, uuid),
  public.sommelier_get_conversation(uuid, uuid, integer, integer),
  public.sommelier_search_conversations(uuid, text, integer),
  public.sommelier_find_exchange(uuid, uuid),
  public.sommelier_rename_conversation(uuid, uuid, text),
  public.sommelier_pin_conversation(uuid, uuid, boolean),
  public.sommelier_delete_conversation(uuid),
  public.sommelier_delete_all_conversations(uuid)
  to test_api_caller;
-- Counts as the database owner, whoever the test is signed in as (row-level security hides 'multi' rows from people).
create function test.raw(q text) returns bigint language plpgsql security definer as $f$
declare n bigint;
begin
  execute 'select count(*) from (' || q || ') s' into n;
  return n;
end $f$;
grant execute on function test.raw(text) to public;
do $$
declare
  h1 uuid; h3 uuid; r jsonb; r2 jsonb; l jsonb; g jsonb; s jsonb;
  c1 uuid; c2 uuid; c3 uuid; cb uuid; cs uuid; a1 uuid; a2 uuid;
  q1 uuid := gen_random_uuid(); q2 uuid := gen_random_uuid();
  answer jsonb := '{"source":"ai","text":"Open the Barolo with the lamb.","bottles":[]}';
  i int; pages int := 0; n int; page jsonb; nxt jsonb; seen uuid[] := '{}';
begin
  perform test.mk_users(4);
  -- Users 1 and 2 share a household; 3 has their own. 4 joins the first one near the end, to delete their account.
  perform test.as_api_caller(1); h1 := public.create_household('Shared');
  perform test.as_api_caller(3); h3 := public.create_household('Elsewhere');
  perform test.su();
  insert into public.household_members (household_id, user_id, role) values (h1, test.uid(2), 'member');

  -- ---- who may call what ---------------------------------------------------------------------------------------
  perform test.as_user(1);
  perform test.rec('a person cannot call the history''s writer', test.denied(format(
    'select public.sommelier_record_exchange_v2(%L, %L, null, %L, ''Hi'', ''{}''::jsonb, null, null)', test.uid(1), h1, gen_random_uuid())));
  perform test.rec('nor insert a history conversation themselves', test.denied(format(
    'insert into public.sommelier_conversations (user_id, household_id, kind, title, title_source) values (%L, %L, ''multi'', ''x'', ''auto'')', test.uid(1), h1)));
  perform test.rec('nor change one (no update on the table at all)', test.denied(
    'update public.sommelier_conversations set title = ''x'''));
  perform test.rec('the retention setting and the helpers are not theirs to read or call',
    test.denied('select 1 from private.sommelier_retention')
    and test.denied(format('select private.sommelier_retention_days(%L)', test.uid(1)))
    and test.denied(format('select private.sommelier_adopt_single(%L)', test.uid(1)))
    and test.denied(format('select private.sommelier_multi_alive(%L, %L, now())', h1, test.uid(1))));
  perform test.rec('a signed-in session can call none of the history''s functions (the server calls them)',
    test.denied(format('select public.sommelier_list_conversations(%L)', h1))
    and test.denied(format('select public.sommelier_get_conversation(%L, %L)', h1, gen_random_uuid()))
    and test.denied(format('select public.sommelier_search_conversations(%L, ''lamb'')', h1))
    and test.denied(format('select public.sommelier_rename_conversation(%L, %L, ''x'')', h1, gen_random_uuid()))
    and test.denied(format('select public.sommelier_pin_conversation(%L, %L, true)', h1, gen_random_uuid()))
    and test.denied(format('select public.sommelier_delete_conversation(%L)', gen_random_uuid()))
    and test.denied(format('select public.sommelier_delete_all_conversations(%L)', h1))
    and test.denied(format('select public.sommelier_find_exchange(%L, %L)', h1, gen_random_uuid())));
  perform test.rec('nor the server''s calls of them, not even naming themselves',
    test.denied(format('select public.sommelier_list_conversations_as_user(%L, %L)', test.uid(1), h1))
    and test.denied(format('select public.sommelier_get_conversation_as_user(%L, %L, %L)', test.uid(1), h1, gen_random_uuid()))
    and test.denied(format('select public.sommelier_search_conversations_as_user(%L, %L, ''lamb'')', test.uid(1), h1))
    and test.denied(format('select public.sommelier_find_exchange_as_user(%L, %L, %L)', test.uid(1), h1, gen_random_uuid()))
    and test.denied(format('select public.sommelier_rename_conversation_as_user(%L, %L, %L, ''x'')', test.uid(1), h1, gen_random_uuid()))
    and test.denied(format('select public.sommelier_pin_conversation_as_user(%L, %L, %L, true)', test.uid(1), h1, gen_random_uuid()))
    and test.denied(format('select public.sommelier_delete_conversation_as_user(%L, %L)', test.uid(1), gen_random_uuid()))
    and test.denied(format('select public.sommelier_delete_all_conversations_as_user(%L, %L)', test.uid(1), h1)));
  perform test.su();
  perform test.rec('grants: the person''s functions to no client role and not to the service role; the server''s calls to the service role only', (
    select bool_and(not has_function_privilege('authenticated', f, 'execute') and not has_function_privilege('anon', f, 'execute')
                    and not has_function_privilege('service_role', f, 'execute'))
      from unnest(array[
        'public.sommelier_list_conversations(uuid, integer, boolean, timestamptz, uuid)',
        'public.sommelier_get_conversation(uuid, uuid, integer, integer)',
        'public.sommelier_search_conversations(uuid, text, integer)',
        'public.sommelier_find_exchange(uuid, uuid)',
        'public.sommelier_rename_conversation(uuid, uuid, text)',
        'public.sommelier_pin_conversation(uuid, uuid, boolean)',
        'public.sommelier_delete_conversation(uuid)',
        'public.sommelier_delete_all_conversations(uuid)']::regprocedure[]) f)
    and (select bool_and(has_function_privilege('service_role', f, 'execute')
                         and not has_function_privilege('authenticated', f, 'execute') and not has_function_privilege('anon', f, 'execute')
                         and not has_function_privilege('test_api_caller', f, 'execute'))
      from unnest(array[
        'public.sommelier_list_conversations_as_user(uuid, uuid, integer, boolean, timestamptz, uuid)',
        'public.sommelier_get_conversation_as_user(uuid, uuid, uuid, integer, integer)',
        'public.sommelier_search_conversations_as_user(uuid, uuid, text, integer)',
        'public.sommelier_find_exchange_as_user(uuid, uuid, uuid)',
        'public.sommelier_rename_conversation_as_user(uuid, uuid, uuid, text)',
        'public.sommelier_pin_conversation_as_user(uuid, uuid, uuid, boolean)',
        'public.sommelier_delete_conversation_as_user(uuid, uuid)',
        'public.sommelier_delete_all_conversations_as_user(uuid, uuid)',
        'public.sommelier_record_exchange_v2(uuid, uuid, uuid, uuid, text, jsonb, text, text)']::regprocedure[]) f));
  perform test.as_service();
  perform test.rec('the service role cannot call the person''s functions directly (no person to act for)',
    test.denied(format('select public.sommelier_list_conversations(%L)', h1))
    and test.denied(format('select public.sommelier_delete_all_conversations(%L)', h1)));
  perform test.rec('and its calls refuse an actor that is no account, or none',
    test.denied(format('select public.sommelier_list_conversations_as_user(%L, %L)', gen_random_uuid(), h1))
    and test.denied(format('select public.sommelier_list_conversations_as_user(null, %L)', h1)));
  perform test.as_anon();
  perform test.rec('visitors can call none of it',
    test.denied(format('select public.sommelier_list_conversations(%L)', h1))
    and test.denied(format('select public.sommelier_get_conversation(%L, %L)', h1, gen_random_uuid()))
    and test.denied(format('select public.sommelier_search_conversations(%L, ''lamb'')', h1))
    and test.denied(format('select public.sommelier_rename_conversation(%L, %L, ''x'')', h1, gen_random_uuid()))
    and test.denied(format('select public.sommelier_pin_conversation(%L, %L, true)', h1, gen_random_uuid()))
    and test.denied(format('select public.sommelier_delete_conversation(%L)', gen_random_uuid()))
    and test.denied(format('select public.sommelier_delete_all_conversations(%L)', h1))
    and test.denied(format('select public.sommelier_find_exchange(%L, %L)', h1, gen_random_uuid()))
    and test.denied(format('select public.sommelier_record_exchange_v2(%L, %L, null, %L, ''Hi'', ''{}''::jsonb, null, null)', test.uid(1), h1, gen_random_uuid()))
    and test.denied(format('select public.sommelier_list_conversations_as_user(%L, %L)', test.uid(1), h1))
    and test.denied(format('select public.sommelier_delete_all_conversations_as_user(%L, %L)', test.uid(1), h1)));

  -- ---- the history's budgets: the database knows them (the server spends one before each search or change) --------
  perform test.su();
  perform test.rec('after every migration the budgets are 0080''s (uploads 500, scans 200) and the history''s two',
    (select array_agg(format('%s:%s:%s', bucket, budget, window_seconds) order by bucket collate "C") from private.app_rate_limits())
    = array['catalog_search:600:3600', 'chat:60:3600', 'events:120:60', 'export:10:3600', 'feedback:10:3600',
            'import:6:3600', 'insights:40:3600', 'purchase_check:120:3600', 'scans:200:3600',
            'sommelier_engine:300:3600', 'sommelier_history:300:3600', 'sommelier_search:600:3600',
            'uploads:500:3600', 'valuations:30:3600']);
  perform test.as_service();
  perform test.rec('the server can spend the budgets of searching and of changing the history',
    public.consume_app_rate_limit(test.uid(4), 'sommelier_search')
    and public.consume_app_rate_limit(test.uid(4), 'sommelier_history'));

  -- ---- writing: a new conversation per call without an id, a follow-up with one -----------------------------------
  perform test.as_service();
  r := public.sommelier_record_exchange_v2(test.uid(1), h1, null, q1, '  What goes
     with   lamb?  ', answer, 'gpt-6-luna-2026-09-22', 'pairing');
  c1 := (r ->> 'conversationId')::uuid; a1 := (r ->> 'messageId')::uuid;
  perform test.rec('the first question starts a conversation titled from it (whitespace collapsed)',
    c1 is not null and (r ->> 'replayed')::boolean = false
    and r -> 'conversation' ->> 'title' = 'What goes with lamb?' and r -> 'conversation' ->> 'titleSource' = 'auto'
    and (r -> 'conversation' ->> 'pinned')::boolean = false
    and (select kind = 'multi' from public.sommelier_conversations where id = c1));
  r2 := public.sommelier_record_exchange_v2(test.uid(1), h1, null, gen_random_uuid(),
    'Which of my bottles should I open first this winter, and which can wait until the spring comes?', answer, null, 'cellar_selection');
  c2 := (r2 ->> 'conversationId')::uuid;
  perform test.rec('a second question without a conversation starts another one: the first is still there',
    c2 <> c1 and (select count(*) from public.sommelier_conversations where user_id = test.uid(1) and kind = 'multi') = 2
    and (select count(*) from public.sommelier_messages where conversation_id = c1) = 2);
  perform test.rec('a long question is cut on a word at 60 characters and ends in an ellipsis',
    r2 -> 'conversation' ->> 'title' = 'Which of my bottles should I open first this winter, and…'
    and char_length(r2 -> 'conversation' ->> 'title') <= 61);
  perform test.rec('the title function: one long word is cut hard; nothing becomes an ellipsis; always the same',
    private.sommelier_auto_title(repeat('a', 90)) = repeat('a', 60) || '…'
    and private.sommelier_auto_title('   ') = '…'
    and private.sommelier_auto_title('What goes with lamb?') = private.sommelier_auto_title(E'What\tgoes  with lamb?'));
  r2 := public.sommelier_record_exchange_v2(test.uid(1), h1, c1, q2, 'And with cheese?', answer, null, 'pairing');
  a2 := (r2 ->> 'messageId')::uuid;
  perform test.rec('a follow-up joins the conversation it names, in order, and keeps its title',
    (r2 ->> 'conversationId')::uuid = c1 and r2 -> 'conversation' ->> 'title' = 'What goes with lamb?'
    and (select array_agg(role order by seq) from public.sommelier_messages where conversation_id = c1)
        = array['user', 'assistant', 'user', 'assistant']);
  r2 := public.sommelier_record_exchange_v2(test.uid(1), h1, c2, q2, 'And with cheese?', answer, null, 'pairing');
  perform test.rec('the same question id again is answered from where it was kept, whatever conversation is named',
    (r2 ->> 'replayed')::boolean and (r2 ->> 'conversationId')::uuid = c1 and (r2 ->> 'messageId')::uuid = a2
    and r2 -> 'answer' = answer
    and (select count(*) from public.sommelier_messages where conversation_id = c2) = 2);
  perform test.rec('a conversation that is not theirs, not there or in another household is refused, all alike',
    test.error_of(format('select public.sommelier_record_exchange_v2(%L, %L, %L, %L, ''Hi'', %L::jsonb, null, null)', test.uid(2), h1, c1, gen_random_uuid(), answer)) like 'P0002:%'
    and test.error_of(format('select public.sommelier_record_exchange_v2(%L, %L, %L, %L, ''Hi'', %L::jsonb, null, null)', test.uid(1), h1, gen_random_uuid(), gen_random_uuid(), answer)) like 'P0002:%');
  perform test.rec('a household the person is not in is refused', test.denied(format(
    'select public.sommelier_record_exchange_v2(%L, %L, null, %L, ''Hi'', %L::jsonb, null, null)', test.uid(1), h3, gen_random_uuid(), answer)));
  perform test.rec('nonsense is refused: an empty question, an answer that is not an object',
    test.denied(format('select public.sommelier_record_exchange_v2(%L, %L, null, %L, '''', %L::jsonb, null, null)', test.uid(1), h1, gen_random_uuid(), answer))
    and test.denied(format('select public.sommelier_record_exchange_v2(%L, %L, null, %L, ''Hi'', ''[1]''::jsonb, null, null)', test.uid(1), h1, gen_random_uuid())));
  -- (every call of this test shares one transaction, so one now(): the order of use is set by hand)
  update public.sommelier_conversations set last_activity_at = now() - interval '2 hours' where id = c2;
  update public.sommelier_conversations set last_activity_at = now() - interval '1 hour' where id = c1;
  -- user 2, in the same household, has a conversation of their own; user 3 one elsewhere
  r := public.sommelier_record_exchange_v2(test.uid(2), h1, null, gen_random_uuid(), 'Secret plans for the lamb dinner', answer, null, 'general');
  cb := (r ->> 'conversationId')::uuid;
  r := public.sommelier_record_exchange_v2(test.uid(3), h3, null, gen_random_uuid(), 'Lamb elsewhere', answer, null, 'general');

  -- ---- reading: only through the functions, only my own ---------------------------------------------------------
  perform test.as_user(1);
  perform test.rec('the table itself shows a person no history conversation, and no message of one',
    test.count_of('select 1 from public.sommelier_conversations') = 0
    and test.count_of('select 1 from public.sommelier_messages') = 0);
  perform test.rec('and a direct delete (today''s "new conversation") cannot touch the history',
    test.affected('delete from public.sommelier_conversations where true') = 0
    and test.raw(format('select 1 from public.sommelier_conversations where user_id = %L', test.uid(1))) = 2);
  perform test.as_user(2);
  perform test.rec('another member of the household sees none of my rows in the tables, of either kind, nor my ratings',
    test.count_of(format('select 1 from public.sommelier_conversations where user_id = %L', test.uid(1))) = 0
    and test.count_of(format('select 1 from public.sommelier_messages where user_id = %L', test.uid(1))) = 0
    and test.count_of(format('select 1 from public.sommelier_feedback where user_id = %L', test.uid(1))) = 0);
  perform test.rec('nor can they change or delete them directly (no update at all; delete only their own one of before)',
    test.denied(format('update public.sommelier_conversations set title = ''Mine now'' where id = %L', c1))
    and test.affected(format('delete from public.sommelier_conversations where id = %L', c1)) = 0
    and test.raw(format('select 1 from public.sommelier_conversations where id = %L', c1)) = 1);
  perform test.as_api_caller(1);
  l := public.sommelier_list_conversations(h1);
  perform test.rec('my history: my two conversations, the one asked in last first, with their count and retention',
    jsonb_array_length(l -> 'conversations') = 2 and (l ->> 'total')::int = 2 and l -> 'next' = 'null'::jsonb
    and (l -> 'conversations' -> 0 ->> 'id')::uuid = c1 and (l -> 'conversations' -> 1 ->> 'id')::uuid = c2
    and (l ->> 'retentionDays')::int = 7);
  perform test.rec('the list never holds a message or a preview',
    not (l::text like '%Barolo%') and not (l::text like '%cheese%'));
  g := public.sommelier_get_conversation(h1, c1);
  perform test.rec('a conversation opens with its questions and answers in order, each with its time',
    g -> 'conversation' ->> 'id' = c1::text and jsonb_array_length(g -> 'messages') = 2
    and g -> 'messages' -> 0 -> 'question' ->> 'text' = '  What goes
     with   lamb?  '
    and g -> 'messages' -> 1 -> 'question' ->> 'id' = q2::text
    and g -> 'messages' -> 0 -> 'answer' -> 'answer' = answer
    and g -> 'messages' -> 0 -> 'answer' ->> 'createdAt' is not null and g -> 'nextBefore' = 'null'::jsonb);

  perform test.rec('a question of mine that was answered is found, with where it is kept; another is not',
    (public.sommelier_find_exchange(h1, q2) ->> 'conversationId')::uuid = c1
    and (public.sommelier_find_exchange(h1, q2) ->> 'messageId')::uuid = a2
    and public.sommelier_find_exchange(h1, q2) -> 'answer' = answer
    and public.sommelier_find_exchange(h1, gen_random_uuid()) is null);

  -- ---- the server's calls: as the person they name, and only as them -----------------------------------------------
  perform test.as_service();
  l := public.sommelier_list_conversations_as_user(test.uid(1), h1);
  perform test.rec('the server lists my history for me through its call',
    (l ->> 'total')::int = 2 and (l -> 'conversations' -> 0 ->> 'id')::uuid = c1
    and (public.sommelier_get_conversation_as_user(test.uid(1), h1, c1) -> 'conversation' ->> 'id')::uuid = c1
    and (public.sommelier_find_exchange_as_user(test.uid(1), h1, q2) ->> 'messageId')::uuid = a2
    and jsonb_array_length(public.sommelier_search_conversations_as_user(test.uid(1), h1, 'cheese') -> 'results') = 1);
  l := public.sommelier_list_conversations_as_user(test.uid(2), h1);
  perform test.rec('for another member of the household it lists only theirs',
    (l ->> 'total')::int = 1 and (l -> 'conversations' -> 0 ->> 'id')::uuid = cb);
  perform test.rec('acting for them, my conversation cannot be opened, found, renamed or pinned',
    test.error_of(format('select public.sommelier_get_conversation_as_user(%L, %L, %L)', test.uid(2), h1, c1)) like 'P0002:%'
    and public.sommelier_find_exchange_as_user(test.uid(2), h1, q2) is null
    and jsonb_array_length(public.sommelier_search_conversations_as_user(test.uid(2), h1, 'cheese') -> 'results') = 0
    and test.error_of(format('select public.sommelier_rename_conversation_as_user(%L, %L, %L, ''Mine now'')', test.uid(2), h1, c1)) like 'P0002:%'
    and test.error_of(format('select public.sommelier_pin_conversation_as_user(%L, %L, %L, true)', test.uid(2), h1, c1)) like 'P0002:%');
  perform public.sommelier_delete_conversation_as_user(test.uid(2), c1);
  perform test.rec('nor deleted: a delete acted for them leaves mine, and says nothing',
    test.raw(format('select 1 from public.sommelier_conversations where id = %L', c1)) = 1
    and test.raw(format('select 1 from public.sommelier_messages where conversation_id = %L', c1)) = 4);
  perform test.rec('acting for someone outside the household, its history is closed, and their "delete all" there deletes nothing',
    test.denied(format('select public.sommelier_list_conversations_as_user(%L, %L)', test.uid(3), h1))
    and public.sommelier_delete_all_conversations_as_user(test.uid(3), h1) = 0);
  perform test.rec('and nothing of mine was changed by any of it',
    (public.sommelier_get_conversation_as_user(test.uid(1), h1, c1) -> 'conversation' ->> 'title') = 'What goes with lamb?'
    and (public.sommelier_get_conversation_as_user(test.uid(1), h1, c1) -> 'conversation' ->> 'pinned')::boolean = false);

  -- ---- isolation: another member of the same household, another household, a guessed id ----------------------------
  perform test.as_api_caller(2);
  l := public.sommelier_list_conversations(h1);
  perform test.rec('another member of the same household lists only their own',
    jsonb_array_length(l -> 'conversations') = 1 and (l -> 'conversations' -> 0 ->> 'id')::uuid = cb and (l ->> 'total')::int = 1);
  perform test.rec('and cannot open, rename or pin mine: not found, like an id that does not exist',
    test.error_of(format('select public.sommelier_get_conversation(%L, %L)', h1, c1)) like 'P0002:%'
    and test.error_of(format('select public.sommelier_rename_conversation(%L, %L, ''Mine now'')', h1, c1)) like 'P0002:%'
    and test.error_of(format('select public.sommelier_pin_conversation(%L, %L, true)', h1, c1)) like 'P0002:%'
    and test.error_of(format('select public.sommelier_get_conversation(%L, %L)', h1, gen_random_uuid())) like 'P0002:%');
  perform test.rec('nor find the answer to a question of mine by its id', public.sommelier_find_exchange(h1, q2) is null);
  perform public.sommelier_delete_conversation(c1);
  perform test.rec('deleting mine does nothing, and says nothing',
    test.raw(format('select 1 from public.sommelier_conversations where id = %L', c1)) = 1);
  perform test.rec('their "delete all" leaves mine', public.sommelier_delete_all_conversations(h1) = 1
    and test.raw(format('select 1 from public.sommelier_conversations where user_id = %L', test.uid(1))) = 2);
  perform test.rec('they cannot rate my answers', test.error_of(format('select public.sommelier_set_feedback(%L, ''positive'')', a1)) like 'P0002:%');
  s := public.sommelier_search_conversations(h1, 'lamb');
  perform test.rec('their search finds nothing of mine (their own was just deleted)', jsonb_array_length(s -> 'results') = 0);
  perform test.as_api_caller(3);
  perform test.rec('someone outside the household cannot ask for its history at all',
    test.denied(format('select public.sommelier_list_conversations(%L)', h1))
    and test.denied(format('select public.sommelier_get_conversation(%L, %L)', h1, c1))
    and test.denied(format('select public.sommelier_search_conversations(%L, ''lamb'')', h1))
    and test.denied(format('select public.sommelier_find_exchange(%L, %L)', h1, q2))
    and test.denied(format('select public.sommelier_delete_all_conversations(%L)', null::uuid)));
  perform test.rec('and with their own household named, my conversation is still not found',
    test.error_of(format('select public.sommelier_get_conversation(%L, %L)', h3, c1)) like 'P0002:%'
    and test.error_of(format('select public.sommelier_rename_conversation(%L, %L, ''x'')', h3, c1)) like 'P0002:%');
  s := public.sommelier_search_conversations(h3, 'lamb');
  perform test.rec('their search finds only their own', jsonb_array_length(s -> 'results') = 1
    and s -> 'results' -> 0 -> 'conversation' ->> 'title' = 'Lamb elsewhere');

  -- ---- search: my titles, questions and answers; literal text -----------------------------------------------------
  perform test.as_api_caller(1);
  s := public.sommelier_search_conversations(h1, 'GOES WITH');
  perform test.rec('search finds a title, whatever the case', jsonb_array_length(s -> 'results') = 1
    and (s -> 'results' -> 0 -> 'conversation' ->> 'id')::uuid = c1 and s -> 'results' -> 0 ->> 'matchedIn' = 'title'
    and s -> 'results' -> 0 -> 'snippet' = 'null'::jsonb);
  s := public.sommelier_search_conversations(h1, 'cheese');
  perform test.rec('and a question, with a snippet', jsonb_array_length(s -> 'results') = 1
    and s -> 'results' -> 0 ->> 'matchedIn' = 'question' and s -> 'results' -> 0 ->> 'snippet' = 'And with cheese?');
  s := public.sommelier_search_conversations(h1, 'barolo');
  perform test.rec('and an answer''s words, in every conversation that has them, newest first',
    jsonb_array_length(s -> 'results') = 2 and s -> 'results' -> 0 ->> 'matchedIn' = 'answer'
    and (s -> 'results' -> 0 -> 'conversation' ->> 'id')::uuid = c1
    and s -> 'results' -> 0 ->> 'snippet' = 'Open the Barolo with the lamb.');
  perform test.rec('% and _ are ordinary characters, not patterns',
    jsonb_array_length(public.sommelier_search_conversations(h1, '%%') -> 'results') = 0
    and jsonb_array_length(public.sommelier_search_conversations(h1, '__') -> 'results') = 0);
  perform test.rec('a search text of one character, or longer than 100, is refused',
    test.denied(format('select public.sommelier_search_conversations(%L, ''a'')', h1))
    and test.denied(format('select public.sommelier_search_conversations(%L, %L)', h1, repeat('a', 101))));

  perform test.su();
  perform test.rec('a long body gives a short snippet around the words',
    char_length(private.sommelier_snippet(repeat('wine ', 60) || 'needle' || repeat(' wine', 60), 'needle')) <= 142
    and private.sommelier_snippet(repeat('wine ', 60) || 'needle' || repeat(' wine', 60), 'NEEDLE') like '…%needle%…');
  perform test.as_api_caller(1);

  -- ---- rename and pin -----------------------------------------------------------------------------------------
  r := public.sommelier_rename_conversation(h1, c2, '  Winter   plan ');
  perform test.rec('renaming gives my own title, trimmed, marked manual',
    r ->> 'title' = 'Winter plan' and r ->> 'titleSource' = 'manual');
  perform test.rec('the same title again changes nothing',
    public.sommelier_rename_conversation(h1, c2, 'Winter plan') ->> 'title' = 'Winter plan');
  perform test.rec('an empty title or one over 80 characters is refused',
    test.denied(format('select public.sommelier_rename_conversation(%L, %L, ''   '')', h1, c2))
    and test.denied(format('select public.sommelier_rename_conversation(%L, %L, %L)', h1, c2, repeat('a', 81))));
  perform test.as_service();
  r := public.sommelier_record_exchange_v2(test.uid(1), h1, c2, gen_random_uuid(), 'A completely different question', answer, null, 'general');
  perform test.rec('a later question never overwrites a title, manual or not',
    r -> 'conversation' ->> 'title' = 'Winter plan' and r -> 'conversation' ->> 'titleSource' = 'manual');
  perform test.rec('asking moved its last use to now', (select last_activity_at = now() from public.sommelier_conversations where id = c2));
  perform test.as_api_caller(1);
  l := public.sommelier_list_conversations(h1);
  perform test.rec('so it is first again', (l -> 'conversations' -> 0 ->> 'id')::uuid = c2);
  r := public.sommelier_pin_conversation(h1, c1, true);
  l := public.sommelier_list_conversations(h1);
  perform test.rec('a pinned conversation comes first, whatever was asked last',
    (r ->> 'pinned')::boolean and (l -> 'conversations' -> 0 ->> 'id')::uuid = c1
    and (l -> 'conversations' -> 0 ->> 'pinned')::boolean);
  perform test.su();
  update public.sommelier_conversations set pinned_at = now() - interval '3 days' where id = c1;
  perform test.as_api_caller(1);
  perform public.sommelier_pin_conversation(h1, c1, true);
  perform test.rec('pinning it again keeps the moment it was pinned',
    test.raw(format('select 1 from public.sommelier_conversations where id = %L and pinned_at = now() - interval ''3 days''', c1)) = 1);
  r := public.sommelier_pin_conversation(h1, c1, false);
  perform test.rec('unpinning puts it back by time', not (r ->> 'pinned')::boolean
    and (public.sommelier_list_conversations(h1) -> 'conversations' -> 0 ->> 'id')::uuid = c2);

  -- ---- feedback in the history, and what a delete leaves ---------------------------------------------------------
  perform test.rec('I can rate an answer in my history', public.sommelier_set_feedback(a1, 'positive') = 'positive');
  g := public.sommelier_get_conversation(h1, c1);
  perform test.rec('the conversation shows my rating with its answer',
    g -> 'messages' -> 0 -> 'answer' ->> 'rating' = 'positive' and g -> 'messages' -> 1 -> 'answer' -> 'rating' = 'null'::jsonb);
  perform public.sommelier_delete_conversation(c1);
  perform test.rec('deleting a conversation deletes it and its messages',
    test.raw(format('select 1 from public.sommelier_conversations where id = %L', c1)) = 0
    and test.raw(format('select 1 from public.sommelier_messages where conversation_id = %L', c1)) = 0
    and test.error_of(format('select public.sommelier_get_conversation(%L, %L)', h1, c1)) like 'P0002:%');
  perform test.rec('its rating stays, without words (0046), and can no longer be changed',
    (select count(*) from public.sommelier_feedback where message_id = a1 and conversation_id = c1) = 1
    and test.error_of(format('select public.sommelier_set_feedback(%L, ''negative'')', a1)) like 'P0002:%');
  perform public.sommelier_delete_conversation(c1);
  perform test.rec('deleting it again is not an error',
    (public.sommelier_list_conversations(h1) ->> 'total')::int = 1);
  perform test.as_service();
  perform test.rec('a question for a deleted conversation is refused: nothing is stored anywhere else',
    test.error_of(format('select public.sommelier_record_exchange_v2(%L, %L, %L, %L, ''Hi'', %L::jsonb, null, null)', test.uid(1), h1, c1, gen_random_uuid(), answer)) like 'P0002:%'
    and (select count(*) from public.sommelier_conversations where user_id = test.uid(1)) = 1);
  perform test.rec('nor is a question id of a deleted conversation answered from memory',
    (public.sommelier_record_exchange_v2(test.uid(1), h1, null, q1, 'What goes with lamb?', answer, null, 'pairing') ->> 'replayed')::boolean = false);

  -- ---- paging: the list and a long conversation ------------------------------------------------------------------
  perform test.as_api_caller(1);
  perform public.sommelier_delete_all_conversations(h1);
  perform test.as_service();
  for i in 1..65 loop
    r := public.sommelier_record_exchange_v2(test.uid(1), h1, null, gen_random_uuid(), 'Topic ' || i, answer, null, 'general');
    update public.sommelier_conversations set last_activity_at = now() - make_interval(mins => 100 - i) where id = (r ->> 'conversationId')::uuid;
    if i = 5 then c3 := (r ->> 'conversationId')::uuid; end if;
  end loop;
  -- two with the very same moment: the id decides, so no row is skipped or shown twice
  update public.sommelier_conversations set last_activity_at = now() - interval '1 day'
   where user_id = test.uid(1) and title in ('Topic 30', 'Topic 31');
  perform test.as_api_caller(1);
  perform public.sommelier_pin_conversation(h1, c3, true);
  nxt := null;
  for i in 1..4 loop
    if nxt is null then page := public.sommelier_list_conversations(h1, 30);
    else page := public.sommelier_list_conversations(h1, 30, (nxt ->> 'pinned')::boolean, (nxt ->> 'activity')::timestamptz, (nxt ->> 'id')::uuid);
    end if;
    if i = 1 then
      perform test.rec('the first page: 30 rows, the pinned one first, the total of all, and a cursor',
        jsonb_array_length(page -> 'conversations') = 30 and (page -> 'conversations' -> 0 ->> 'id')::uuid = c3
        and (page ->> 'total')::int = 65 and page -> 'next' <> 'null'::jsonb);
    else
      perform test.rec('page ' || i || ' carries no total', page -> 'total' = 'null'::jsonb);
    end if;
    select seen || array_agg((x ->> 'id')::uuid) into seen from jsonb_array_elements(page -> 'conversations') x;
    pages := pages + 1;
    nxt := nullif(page -> 'next', 'null'::jsonb);
    exit when nxt is null;
  end loop;
  perform test.rec('paging to the end shows every conversation exactly once, in three pages',
    pages = 3 and array_length(seen, 1) = 65 and (select count(distinct x) from unnest(seen) x) = 65);
  perform test.rec('a page is never more than 50, whatever is asked',
    jsonb_array_length(public.sommelier_list_conversations(h1, 5000) -> 'conversations') = 50);
  perform test.rec('half a cursor is refused',
    test.denied(format('select public.sommelier_list_conversations(%L, 30, null, null, %L)', h1, c3)));

  perform test.as_service();
  for i in 1..45 loop
    perform public.sommelier_record_exchange_v2(test.uid(1), h1, c3, gen_random_uuid(), 'Follow-up ' || i, answer, null, 'general');
  end loop;
  perform test.as_api_caller(1);
  g := public.sommelier_get_conversation(h1, c3);
  perform test.rec('a long conversation opens on its newest 20 exchanges, oldest of them first',
    jsonb_array_length(g -> 'messages') = 20 and g -> 'messages' -> 19 -> 'question' ->> 'text' = 'Follow-up 45'
    and g -> 'messages' -> 0 -> 'question' ->> 'text' = 'Follow-up 26' and g -> 'nextBefore' <> 'null'::jsonb);
  perform test.rec('the cursor counts within this conversation; it is never the sequence every person shares',
    (g ->> 'nextBefore')::int = 20);
  g := public.sommelier_get_conversation(h1, c3, (g ->> 'nextBefore')::int);
  perform test.rec('the page before it follows on exactly',
    jsonb_array_length(g -> 'messages') = 20 and g -> 'messages' -> 19 -> 'question' ->> 'text' = 'Follow-up 25');
  g := public.sommelier_get_conversation(h1, c3, (g ->> 'nextBefore')::int);
  perform test.rec('and the last page ends at the first question, with nothing before it',
    jsonb_array_length(g -> 'messages') = 6 and g -> 'messages' -> 0 -> 'question' ->> 'text' = 'Topic 5'
    and g -> 'nextBefore' = 'null'::jsonb);
  perform test.as_service();
  for i in 46..110 loop
    perform public.sommelier_record_exchange_v2(test.uid(1), h1, c3, gen_random_uuid(), 'Follow-up ' || i, answer, null, 'general');
  end loop;
  perform test.rec('a conversation keeps its newest 200 messages, in whole questions and answers', (
    select count(*) = 200 and count(*) filter (where role = 'user') = 100
       and not exists (select 1 from public.sommelier_messages x where x.conversation_id = c3 and x.content = 'Topic 5')
      from public.sommelier_messages where conversation_id = c3));

  -- ---- retention: configuration, 7 days as shipped ---------------------------------------------------------------
  perform test.su();
  perform test.rec('the shipped retention is 7 days: applying the migration changes nobody''s',
    (select inactive_days from private.sommelier_retention where tier = 'default') = 7
    and private.sommelier_retention_days(test.uid(1)) = 7);
  update public.sommelier_conversations set last_activity_at = now() - interval '7 days 1 minute' where id = c3;
  perform test.as_api_caller(1);
  perform test.rec('a history conversation unused for 7 days is gone from the list, the count, search and by id',
    (public.sommelier_list_conversations(h1) ->> 'total')::int = 64
    and jsonb_array_length(public.sommelier_search_conversations(h1, 'Follow-up') -> 'results') = 0
    and test.error_of(format('select public.sommelier_get_conversation(%L, %L)', h1, c3)) like 'P0002:%'
    and test.error_of(format('select public.sommelier_pin_conversation(%L, %L, false)', h1, c3)) like 'P0002:%');
  perform test.as_service();
  perform test.rec('and cannot be continued', test.error_of(format(
    'select public.sommelier_record_exchange_v2(%L, %L, %L, %L, ''Hi'', %L::jsonb, null, null)', test.uid(1), h1, c3, gen_random_uuid(), answer)) like 'P0002:%');
  perform test.su();
  update private.sommelier_retention set inactive_days = null where tier = 'default';
  perform test.as_api_caller(1);
  perform test.rec('retention set to "until deleted": it is there again, because it was never cleaned up',
    (public.sommelier_list_conversations(h1) ->> 'total')::int = 65
    and public.sommelier_list_conversations(h1) -> 'retentionDays' = 'null'::jsonb);
  perform test.su();
  update public.sommelier_conversations set last_activity_at = now() - interval '900 days' where id = c3;
  perform test.as_service();
  perform test.rec('and the clean-up leaves even a very old one alone', public.sommelier_purge_expired() = 0);
  perform test.su();
  update private.sommelier_retention set inactive_days = 365 where tier = 'default';
  perform test.as_service();
  n := public.sommelier_purge_expired();
  perform test.rec('retention set to 365 days: the clean-up deletes what is older, and only that',
    n = 1 and not exists (select 1 from public.sommelier_conversations where id = c3)
    and (select count(*) from public.sommelier_conversations where user_id = test.uid(1)) = 64);
  perform test.su();
  delete from private.sommelier_retention;
  perform test.rec('a missing setting means 7 days, never "for ever"', private.sommelier_retention_days(test.uid(1)) = 7);
  insert into private.sommelier_retention (tier, inactive_days) values ('default', 7);
  perform test.rec('a retention of 0 days or a tier with a strange name is refused',
    test.denied('insert into private.sommelier_retention (tier, inactive_days) values (''free'', 0)')
    and test.denied('insert into private.sommelier_retention (tier, inactive_days) values (''Paid Plan'', 30)'));

  -- ---- today's conversation (0046) next to a history: untouched ------------------------------------------------
  perform test.as_service();
  r := public.sommelier_record_exchange(test.uid(2), h1, gen_random_uuid(), 'The old way', answer, null, 'general');
  cs := (r ->> 'conversationId')::uuid;
  r2 := public.sommelier_record_exchange_v2(test.uid(3), h3, null, gen_random_uuid(), 'History of three', answer, null, 'general');
  perform test.rec('today''s writer still makes a ''single'' conversation',
    (select kind = 'single' and title is null from public.sommelier_conversations where id = cs));
  -- user 1 has 64 history conversations: today's writer must neither pick one of them nor delete them
  r := public.sommelier_record_exchange(test.uid(1), h1, gen_random_uuid(), 'Old app, after a rollback', answer, null, 'general');
  perform test.rec('next to a history, today''s writer starts its own conversation and deletes none of the history',
    (select kind = 'single' from public.sommelier_conversations where id = (r ->> 'conversationId')::uuid)
    and (select count(*) from public.sommelier_conversations where user_id = test.uid(1) and kind = 'multi') = 64);
  r2 := public.sommelier_record_exchange(test.uid(1), h1, gen_random_uuid(), 'And again', answer, null, 'general');
  perform test.rec('and continues that one', r2 ->> 'conversationId' = r ->> 'conversationId');
  perform test.as_user(1);
  perform test.rec('today''s application sees exactly its one conversation (never two rows)',
    test.count_of('select 1 from public.sommelier_conversations') = 1
    and test.count_of('select 1 from public.sommelier_messages') = 4);
  perform test.rec('its "new conversation" deletes that one and nothing of the history',
    test.affected('delete from public.sommelier_conversations where true') = 1
    and test.raw(format('select 1 from public.sommelier_conversations where user_id = %L and kind = ''multi''', test.uid(1))) = 64);
  perform test.as_service();
  update public.sommelier_conversations set last_activity_at = now() - interval '8 days' where id = cs;
  n := public.sommelier_purge_expired();
  perform test.rec('the clean-up still deletes a ''single'' conversation after its 7 days, whatever the history''s retention',
    n = 1 and not exists (select 1 from public.sommelier_conversations where id = cs));
  perform test.rec('a second ''single'' conversation for one person is still impossible', test.denied(format(
    'insert into public.sommelier_conversations (user_id, household_id) values (%L, %L), (%L, %L)', test.uid(2), h1, test.uid(2), h1)));
  perform test.rec('a ''single'' conversation cannot carry a title or a pin, a ''multi'' one cannot lack a title',
    test.denied(format('insert into public.sommelier_conversations (user_id, household_id, title, title_source) values (%L, %L, ''x'', ''auto'')', test.uid(2), h1))
    and test.denied(format('insert into public.sommelier_conversations (user_id, household_id, kind) values (%L, %L, ''multi'')', test.uid(2), h1)));

  -- ---- the conversation of before joins the history, once, when alive --------------------------------------------
  r := public.sommelier_record_exchange(test.uid(2), h1, q1, 'What do I open tonight?', answer, 'gpt-6-luna-2026-09-22', 'cellar_selection');
  cs := (r ->> 'conversationId')::uuid; a1 := (r ->> 'messageId')::uuid;
  perform test.as_api_caller(2);
  perform public.sommelier_set_feedback(a1, 'negative');
  l := public.sommelier_list_conversations(h1);
  perform test.rec('listing the history takes today''s live conversation into it: same id, titled from its first question',
    (l ->> 'total')::int = 1 and (l -> 'conversations' -> 0 ->> 'id')::uuid = cs
    and l -> 'conversations' -> 0 ->> 'title' = 'What do I open tonight?'
    and test.raw(format('select 1 from public.sommelier_conversations where id = %L and kind = ''multi''', cs)) = 1);
  g := public.sommelier_get_conversation(h1, cs);
  perform test.rec('with its messages, their ids and my rating as they were',
    (g -> 'messages' -> 0 -> 'answer' ->> 'id')::uuid = a1 and g -> 'messages' -> 0 -> 'answer' ->> 'rating' = 'negative'
    and (g -> 'messages' -> 0 -> 'question' ->> 'id')::uuid = q1);
  perform test.rec('today''s application no longer sees it (it starts fresh; nothing is lost)',
    test.count_of('select 1 from public.sommelier_conversations') = 0);
  perform test.as_service();
  r := public.sommelier_record_exchange_v2(test.uid(2), h1, null, q1, 'What do I open tonight?', answer, null, 'cellar_selection');
  perform test.rec('a question it had already answered is answered from it (no second answer after the switch)',
    (r ->> 'replayed')::boolean and (r ->> 'conversationId')::uuid = cs);
  -- an expired one is never brought back
  r := public.sommelier_record_exchange(test.uid(2), h1, gen_random_uuid(), 'Too old', answer, null, 'general');
  update public.sommelier_conversations set last_activity_at = now() - interval '7 days 1 minute' where id = (r ->> 'conversationId')::uuid;
  perform test.as_api_caller(2);
  l := public.sommelier_list_conversations(h1);
  perform test.rec('an expired conversation of before is deleted, not adopted',
    (l ->> 'total')::int = 1
    and test.raw(format('select 1 from public.sommelier_conversations where id = %L', r ->> 'conversationId')) = 0);
  -- the writer adopts as well (a question asked before the history was ever listed)
  perform test.as_service();
  r := public.sommelier_record_exchange(test.uid(2), h1, gen_random_uuid(), 'Asked the old way', answer, null, 'general');
  r2 := public.sommelier_record_exchange_v2(test.uid(2), h1, null, gen_random_uuid(), 'Asked the new way', answer, null, 'general');
  perform test.rec('the history''s writer adopts it too: nothing of kind ''single'' is left behind',
    (select count(*) from public.sommelier_conversations where user_id = test.uid(2) and kind = 'single') = 0
    and (select count(*) from public.sommelier_conversations where user_id = test.uid(2) and kind = 'multi') = 3);

  -- ---- leaving a household, another household --------------------------------------------------------------------
  perform test.su();
  insert into public.household_members (household_id, user_id, role) values (h3, test.uid(2), 'member');
  perform test.as_service();
  r := public.sommelier_record_exchange_v2(test.uid(2), h3, null, gen_random_uuid(), 'In the other cellar', answer, null, 'general');
  perform test.as_api_caller(2);
  perform test.rec('each household has its own history: asking in another one replaces nothing',
    (public.sommelier_list_conversations(h3) ->> 'total')::int = 1 and (public.sommelier_list_conversations(h1) ->> 'total')::int = 3);
  perform test.rec('a conversation is not found under the other household''s name',
    test.error_of(format('select public.sommelier_get_conversation(%L, %L)', h3, cs)) like 'P0002:%');
  perform test.as_service();
  perform test.rec('nor continued from it', test.error_of(format(
    'select public.sommelier_record_exchange_v2(%L, %L, %L, %L, ''Hi'', %L::jsonb, null, null)', test.uid(2), h3, cs, gen_random_uuid(), answer)) like 'P0002:%');
  perform test.su();
  delete from public.household_members where household_id = h1 and user_id = test.uid(2);
  perform test.as_api_caller(2);
  perform test.rec('after leaving a household its history is closed to me at once',
    test.denied(format('select public.sommelier_list_conversations(%L)', h1))
    and test.error_of(format('select public.sommelier_get_conversation(%L, %L)', h3, cs)) like 'P0002:%'
    and test.error_of(format('select public.sommelier_set_feedback(%L, ''positive'')', a1)) like 'P0002:%');
  perform test.as_service();
  n := public.sommelier_purge_expired();
  perform test.rec('and the clean-up deletes it, with its messages; the other household''s stays',
    n = 3
    and (select count(*) from public.sommelier_conversations where user_id = test.uid(2)) = 1);

  -- ---- delete all -------------------------------------------------------------------------------------------------
  r := public.sommelier_record_exchange(test.uid(1), h1, gen_random_uuid(), 'One more the old way', answer, null, 'general');
  perform test.as_api_caller(1);
  perform test.rec('"delete all" takes my whole history in this household, and the conversation of before it',
    public.sommelier_delete_all_conversations(h1) = 65
    and test.raw(format('select 1 from public.sommelier_conversations where user_id = %L', test.uid(1))) = 0
    and test.raw(format('select 1 from public.sommelier_messages where user_id = %L', test.uid(1))) = 0);
  perform test.rec('and nobody else''s', test.raw('select 1 from public.sommelier_conversations') = 3);
  perform test.rec('again: nothing left to delete', public.sommelier_delete_all_conversations(h1) = 0);
  perform test.rec('an empty history lists as empty', (public.sommelier_list_conversations(h1) ->> 'total')::int = 0
    and public.sommelier_list_conversations(h1) -> 'conversations' = '[]'::jsonb);

  -- ---- the account goes, the household goes: everything with it -------------------------------------------------
  -- A member deletes their account while the household stays: their history, its messages and their ratings go with
  -- it, and nobody else's.
  perform test.su();
  insert into public.household_members (household_id, user_id, role) values (h1, test.uid(4), 'member');
  perform test.as_service();
  r := public.sommelier_record_exchange_v2(test.uid(4), h1, null, gen_random_uuid(), 'Before I leave CELLR', answer, null, 'general');
  r2 := public.sommelier_record_exchange(test.uid(4), h1, gen_random_uuid(), 'The old way, too', answer, null, 'general');
  perform test.as_api_caller(4);
  perform public.sommelier_set_feedback((r ->> 'messageId')::uuid, 'positive');
  perform test.su();
  perform test.rec('before: the member has a history conversation, one of before, their messages and a rating',
    (select count(*) from public.sommelier_conversations where user_id = test.uid(4)) = 2
    and (select count(*) from public.sommelier_messages where user_id = test.uid(4)) = 4
    and (select count(*) from public.sommelier_feedback where user_id = test.uid(4)) = 1);
  n := (select count(*) from public.sommelier_conversations where user_id <> test.uid(4));
  delete from auth.users where id = test.uid(4);
  perform test.rec('deleting the account deletes all of it, and leaves everyone else''s',
    not exists (select 1 from public.sommelier_conversations where user_id = test.uid(4))
    and not exists (select 1 from public.sommelier_messages where user_id = test.uid(4))
    and not exists (select 1 from public.sommelier_feedback where user_id = test.uid(4))
    and (select count(*) from public.sommelier_conversations) = n
    and exists (select 1 from public.households where id = h1));

  perform test.rec('before: three conversations are held in the other household',
    (select count(*) from public.sommelier_conversations where household_id = h3) = 3);
  delete from public.households where id = h3;
  perform test.rec('deleting a household deletes the conversations held in it, with their messages',
    not exists (select 1 from public.sommelier_conversations where household_id = h3)
    and not exists (select 1 from public.sommelier_messages where user_id in (test.uid(2), test.uid(3))));
  perform test.as_service();
  r := public.sommelier_record_exchange_v2(test.uid(1), h1, null, gen_random_uuid(), 'Before I go', answer, null, 'general');
  perform test.as_api_caller(1);
  perform public.sommelier_set_feedback((r ->> 'messageId')::uuid, 'positive');
  perform test.su();
  delete from public.households where id = h1;
  delete from auth.users where id = test.uid(1);
  perform test.rec('deleting an account deletes its history, messages and ratings',
    not exists (select 1 from public.sommelier_conversations where user_id = test.uid(1))
    and not exists (select 1 from public.sommelier_messages where user_id = test.uid(1))
    and not exists (select 1 from public.sommelier_feedback where user_id = test.uid(1)));
end $$;
rollback;
