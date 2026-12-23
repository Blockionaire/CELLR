-- 0084: the sommelier's history. Several conversations per person per household, read only through functions that take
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
  public.sommelier_begin_exchange(uuid, uuid, uuid),
  public.sommelier_await_exchange(uuid, uuid, uuid, uuid),
  public.sommelier_release_exchange(uuid, uuid),
  public.sommelier_rename_conversation(uuid, uuid, text),
  public.sommelier_pin_conversation(uuid, uuid, boolean),
  public.sommelier_delete_conversation(uuid, uuid),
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
-- How the server keeps an answer, as the service role: reserve the question's key, then store with the token. A key
-- already answered there comes back as it was ({replayed: true}); one being answered right now raises 'busy'.
create function test.keep(p_user uuid, p_household uuid, p_conversation uuid, p_key uuid, p_question text,
                          p_answer jsonb, p_model text, p_kind text) returns jsonb language plpgsql as $f$
declare b jsonb;
begin
  b := public.sommelier_begin_exchange_as_user(p_user, p_household, p_conversation, p_key);
  if b ->> 'state' = 'replay' then
    return (b - 'state') || jsonb_build_object('replayed', true);
  elsif b ->> 'state' <> 'reserved' then
    raise exception 'busy';
  end if;
  return public.sommelier_record_exchange_v2(p_user, p_household, p_conversation, p_key, (b ->> 'token')::uuid,
                                             p_question, p_answer, p_model, p_kind);
end $f$;
grant execute on function test.keep(uuid, uuid, uuid, uuid, text, jsonb, text, text) to public;
-- A reservation's token, as the service role (raises unless the key was free).
create function test.reserve(p_user uuid, p_household uuid, p_conversation uuid, p_key uuid) returns uuid
  language plpgsql as $f$
declare b jsonb;
begin
  b := public.sommelier_begin_exchange_as_user(p_user, p_household, p_conversation, p_key);
  if b ->> 'state' <> 'reserved' then
    raise exception 'not reserved: %', b ->> 'state';
  end if;
  return (b ->> 'token')::uuid;
end $f$;
grant execute on function test.reserve(uuid, uuid, uuid, uuid) to public;
do $$
declare
  h1 uuid; h3 uuid; r jsonb; r2 jsonb; l jsonb; g jsonb; s jsonb;
  c1 uuid; c2 uuid; c3 uuid; cb uuid; cs uuid; a1 uuid; a2 uuid;
  q1 uuid := gen_random_uuid(); q2 uuid := gen_random_uuid();
  answer jsonb := '{"source":"ai","text":"Open the Barolo with the lamb.","bottles":[]}';
  i int; pages int := 0; n int; page jsonb; nxt jsonb; seen uuid[] := '{}';
  k uuid; tok uuid; tok2 uuid; b jsonb; cx uuid; cy uuid; tk uuid; k2 uuid; k3 uuid; t0 timestamptz;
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
    'select public.sommelier_record_exchange_v2(%L, %L, null, %L, %L, ''Hi'', ''{}''::jsonb, null, null)', test.uid(1), h1, gen_random_uuid(), gen_random_uuid())));
  perform test.rec('nor insert a history conversation themselves', test.denied(format(
    'insert into public.sommelier_conversations (user_id, household_id, kind, title, title_source) values (%L, %L, ''multi'', ''x'', ''auto'')', test.uid(1), h1)));
  perform test.rec('nor change one (no update on the table at all)', test.denied(
    'update public.sommelier_conversations set title = ''x'''));
  perform test.rec('the retention setting and the helpers are not theirs to read or call',
    test.denied('select 1 from private.sommelier_retention')
    and test.denied(format('select private.sommelier_retention_days(%L)', test.uid(1)))
    and test.denied(format('select private.sommelier_adopt_single(%L, %L)', test.uid(1), h1))
    and test.denied(format('select private.sommelier_evict(%L, %L)', test.uid(1), h1))
    and test.denied(format('select private.sommelier_kept(%L, %L, null, %L)', test.uid(1), h1, gen_random_uuid()))
    and test.denied(format('select private.sommelier_multi_alive(%L, %L, now())', h1, test.uid(1)))
    and test.denied('select 1 from private.sommelier_reservations')
    and test.denied(format('select private.sommelier_take_reservation(%L, %L, %L, %L, null)', test.uid(1), gen_random_uuid(), gen_random_uuid(), h1)));
  perform test.rec('a signed-in session can call none of the history''s functions (the server calls them)',
    test.denied(format('select public.sommelier_list_conversations(%L)', h1))
    and test.denied(format('select public.sommelier_get_conversation(%L, %L)', h1, gen_random_uuid()))
    and test.denied(format('select public.sommelier_search_conversations(%L, ''lamb'')', h1))
    and test.denied(format('select public.sommelier_rename_conversation(%L, %L, ''x'')', h1, gen_random_uuid()))
    and test.denied(format('select public.sommelier_pin_conversation(%L, %L, true)', h1, gen_random_uuid()))
    and test.denied(format('select public.sommelier_delete_conversation(%L, %L)', h1, gen_random_uuid()))
    and test.denied(format('select public.sommelier_delete_all_conversations(%L)', h1))
    and test.denied(format('select public.sommelier_begin_exchange(%L, null, %L)', h1, gen_random_uuid()))
    and test.denied(format('select public.sommelier_release_exchange(%L, %L)', gen_random_uuid(), gen_random_uuid())));
  perform test.rec('nor the server''s calls of them, not even naming themselves',
    test.denied(format('select public.sommelier_list_conversations_as_user(%L, %L)', test.uid(1), h1))
    and test.denied(format('select public.sommelier_get_conversation_as_user(%L, %L, %L)', test.uid(1), h1, gen_random_uuid()))
    and test.denied(format('select public.sommelier_search_conversations_as_user(%L, %L, ''lamb'')', test.uid(1), h1))
    and test.denied(format('select public.sommelier_begin_exchange_as_user(%L, %L, null, %L)', test.uid(1), h1, gen_random_uuid()))
    and test.denied(format('select public.sommelier_release_exchange_as_user(%L, %L, %L)', test.uid(1), gen_random_uuid(), gen_random_uuid()))
    and test.denied(format('select public.sommelier_rename_conversation_as_user(%L, %L, %L, ''x'')', test.uid(1), h1, gen_random_uuid()))
    and test.denied(format('select public.sommelier_pin_conversation_as_user(%L, %L, %L, true)', test.uid(1), h1, gen_random_uuid()))
    and test.denied(format('select public.sommelier_delete_conversation_as_user(%L, %L, %L)', test.uid(1), h1, gen_random_uuid()))
    and test.denied(format('select public.sommelier_delete_all_conversations_as_user(%L, %L)', test.uid(1), h1)));
  perform test.su();
  perform test.rec('grants: the person''s functions to no client role and not to the service role; the server''s calls to the service role only', (
    select bool_and(not has_function_privilege('authenticated', f, 'execute') and not has_function_privilege('anon', f, 'execute')
                    and not has_function_privilege('service_role', f, 'execute'))
      from unnest(array[
        'public.sommelier_list_conversations(uuid, integer, boolean, timestamptz, uuid)',
        'public.sommelier_get_conversation(uuid, uuid, integer, integer)',
        'public.sommelier_search_conversations(uuid, text, integer)',
        'public.sommelier_begin_exchange(uuid, uuid, uuid)',
        'public.sommelier_await_exchange(uuid, uuid, uuid, uuid)',
        'public.sommelier_release_exchange(uuid, uuid)',
        'public.sommelier_rename_conversation(uuid, uuid, text)',
        'public.sommelier_pin_conversation(uuid, uuid, boolean)',
        'public.sommelier_delete_conversation(uuid, uuid)',
        'public.sommelier_delete_all_conversations(uuid)']::regprocedure[]) f)
    and (select bool_and(has_function_privilege('service_role', f, 'execute')
                         and not has_function_privilege('authenticated', f, 'execute') and not has_function_privilege('anon', f, 'execute')
                         and not has_function_privilege('test_api_caller', f, 'execute'))
      from unnest(array[
        'public.sommelier_list_conversations_as_user(uuid, uuid, integer, boolean, timestamptz, uuid)',
        'public.sommelier_get_conversation_as_user(uuid, uuid, uuid, integer, integer)',
        'public.sommelier_search_conversations_as_user(uuid, uuid, text, integer)',
        'public.sommelier_begin_exchange_as_user(uuid, uuid, uuid, uuid)',
        'public.sommelier_await_exchange_as_user(uuid, uuid, uuid, uuid, uuid)',
        'public.sommelier_release_exchange_as_user(uuid, uuid, uuid)',
        'public.sommelier_rename_conversation_as_user(uuid, uuid, uuid, text)',
        'public.sommelier_pin_conversation_as_user(uuid, uuid, uuid, boolean)',
        'public.sommelier_delete_conversation_as_user(uuid, uuid, uuid)',
        'public.sommelier_delete_all_conversations_as_user(uuid, uuid)',
        'public.sommelier_record_exchange_v2(uuid, uuid, uuid, uuid, uuid, text, jsonb, text, text)']::regprocedure[]) f)
    and (select bool_and(not has_table_privilege(roles.role_name, 'private.sommelier_reservations', 'select, insert, update, delete'))
           from unnest(array['anon', 'authenticated', 'service_role', 'test_api_caller']) as roles(role_name)));
  perform test.as_service();
  perform test.rec('the service role cannot call the person''s functions directly (no person to act for)',
    test.denied(format('select public.sommelier_list_conversations(%L)', h1))
    and test.denied(format('select public.sommelier_delete_all_conversations(%L)', h1))
    and test.denied(format('select public.sommelier_begin_exchange(%L, null, %L)', h1, gen_random_uuid())));
  perform test.rec('nor read or write the reservations itself (only the history''s functions do)',
    test.denied('select 1 from private.sommelier_reservations')
    and test.denied(format('insert into private.sommelier_reservations (user_id, client_key, household_id, expires_at) values (%L, %L, %L, now())', test.uid(1), gen_random_uuid(), h1)));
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
    and test.denied(format('select public.sommelier_delete_conversation(%L, %L)', h1, gen_random_uuid()))
    and test.denied(format('select public.sommelier_delete_all_conversations(%L)', h1))
    and test.denied(format('select public.sommelier_begin_exchange(%L, null, %L)', h1, gen_random_uuid()))
    and test.denied(format('select public.sommelier_record_exchange_v2(%L, %L, null, %L, %L, ''Hi'', ''{}''::jsonb, null, null)', test.uid(1), h1, gen_random_uuid(), gen_random_uuid()))
    and test.denied(format('select public.sommelier_list_conversations_as_user(%L, %L)', test.uid(1), h1))
    and test.denied(format('select public.sommelier_delete_all_conversations_as_user(%L, %L)', test.uid(1), h1)));

  -- ---- the history's budgets: the database knows them (the server spends one before each search or change) --------
  perform test.su();
  perform test.rec('after every migration the budgets are 0080''s (uploads 500, scans 200) and the history''s four',
    (select array_agg(format('%s:%s:%s', bucket, budget, window_seconds) order by bucket collate "C") from private.app_rate_limits())
    = array['catalog_search:600:3600', 'chat:60:3600', 'events:120:60', 'export:10:3600', 'feedback:10:3600',
            'import:6:3600', 'insights:40:3600', 'purchase_check:120:3600', 'scans:200:3600',
            'sommelier_engine:300:3600', 'sommelier_history:300:3600', 'sommelier_keep:120:3600',
            'sommelier_read:600:3600', 'sommelier_search:600:3600',
            'uploads:500:3600', 'valuations:30:3600']);
  perform test.as_service();
  perform test.rec('the server can spend the budgets of reading, searching, keeping and changing the history',
    public.consume_app_rate_limit(test.uid(4), 'sommelier_read')
    and public.consume_app_rate_limit(test.uid(4), 'sommelier_search')
    and public.consume_app_rate_limit(test.uid(4), 'sommelier_keep')
    and public.consume_app_rate_limit(test.uid(4), 'sommelier_history'));

  -- ---- writing: a new conversation per call without an id, a follow-up with one -----------------------------------
  perform test.as_service();
  r := test.keep(test.uid(1), h1, null, q1, '  What goes
     with   lamb?  ', answer, 'gpt-6-luna-2026-09-22', 'pairing');
  c1 := (r ->> 'conversationId')::uuid; a1 := (r ->> 'messageId')::uuid;
  perform test.rec('the first question starts a conversation titled from it (whitespace collapsed)',
    c1 is not null and (r ->> 'replayed')::boolean = false
    and r -> 'conversation' ->> 'title' = 'What goes with lamb?' and r -> 'conversation' ->> 'titleSource' = 'auto'
    and (r -> 'conversation' ->> 'pinned')::boolean = false
    and (select kind = 'multi' from public.sommelier_conversations where id = c1));
  r2 := test.keep(test.uid(1), h1, null, gen_random_uuid(),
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
  r2 := test.keep(test.uid(1), h1, c1, q2, 'And with cheese?', answer, null, 'pairing');
  a2 := (r2 ->> 'messageId')::uuid;
  perform test.rec('a follow-up joins the conversation it names, in order, and keeps its title',
    (r2 ->> 'conversationId')::uuid = c1 and r2 -> 'conversation' ->> 'title' = 'What goes with lamb?'
    and (select array_agg(role order by seq) from public.sommelier_messages where conversation_id = c1)
        = array['user', 'assistant', 'user', 'assistant']);
  r2 := test.keep(test.uid(1), h1, c1, q2, 'And with cheese?', answer, null, 'pairing');
  perform test.rec('the same question key again, for the same conversation, is answered from what was kept',
    (r2 ->> 'replayed')::boolean and (r2 ->> 'conversationId')::uuid = c1 and (r2 ->> 'messageId')::uuid = a2
    and r2 -> 'answer' = answer and r2 -> 'conversation' ->> 'title' = 'What goes with lamb?'
    and (select count(*) from public.sommelier_messages where conversation_id = c1) = 4);
  b := public.sommelier_begin_exchange_as_user(test.uid(1), h1, null, q1);
  perform test.rec('the key of a first question, sent again without a conversation, finds the conversation it began',
    b ->> 'state' = 'replay' and (b ->> 'conversationId')::uuid = c1 and (b ->> 'messageId')::uuid = a1);
  perform test.rec('a key kept in one conversation, sent for another or for a new one, is a conflict: never moved or answered twice',
    test.error_of(format('select public.sommelier_begin_exchange_as_user(%L, %L, %L, %L)', test.uid(1), h1, c2, q2)) like '23505:%key_conflict%'
    and test.error_of(format('select public.sommelier_begin_exchange_as_user(%L, %L, null, %L)', test.uid(1), h1, q2)) like '23505:%key_conflict%'
    and test.error_of(format('select public.sommelier_begin_exchange_as_user(%L, %L, %L, %L)', test.uid(1), h1, c2, q1)) like '23505:%key_conflict%'
    and (select count(*) from public.sommelier_messages where conversation_id = c2) = 2
    and test.raw(format('select 1 from private.sommelier_reservations where user_id = %L', test.uid(1))) = 0);
  perform test.rec('questions get a key of the database''s own: the key the app chose is kept beside it',
    (select bool_and(id <> client_key) and count(*) = 3 from public.sommelier_messages
      where user_id = test.uid(1) and role = 'user')
    and exists (select 1 from public.sommelier_messages where user_id = test.uid(1) and client_key = q1)
    and not exists (select 1 from public.sommelier_messages where id in (q1, q2)));

  -- reservations: one request at a time per key; the token keeps the answer, once
  k := gen_random_uuid();
  tok := test.reserve(test.uid(1), h1, c1, k);
  perform test.rec('while a question is being answered, the same key for the same conversation is busy',
    public.sommelier_begin_exchange_as_user(test.uid(1), h1, c1, k) ->> 'state' = 'busy');
  perform test.rec('and for another conversation, or a new one, a conflict',
    test.error_of(format('select public.sommelier_begin_exchange_as_user(%L, %L, %L, %L)', test.uid(1), h1, c2, k)) like '23505:%'
    and test.error_of(format('select public.sommelier_begin_exchange_as_user(%L, %L, null, %L)', test.uid(1), h1, k)) like '23505:%');
  perform test.rec('a token keeps nothing for another conversation, another household, another person or another key',
    test.error_of(format('select public.sommelier_record_exchange_v2(%L, %L, %L, %L, %L, ''Hi'', %L::jsonb, null, null)', test.uid(1), h1, c2, k, tok, answer)) like 'P0002:%reservation_gone%'
    and test.error_of(format('select public.sommelier_record_exchange_v2(%L, %L, null, %L, %L, ''Hi'', %L::jsonb, null, null)', test.uid(1), h1, k, tok, answer)) like 'P0002:%'
    and test.error_of(format('select public.sommelier_record_exchange_v2(%L, %L, %L, %L, %L, ''Hi'', %L::jsonb, null, null)', test.uid(2), h1, c1, k, tok, answer)) like 'P0002:%'
    and test.error_of(format('select public.sommelier_record_exchange_v2(%L, %L, %L, %L, %L, ''Hi'', %L::jsonb, null, null)', test.uid(1), h1, c1, gen_random_uuid(), tok, answer)) like 'P0002:%'
    and test.error_of(format('select public.sommelier_record_exchange_v2(%L, %L, %L, %L, %L, ''Hi'', %L::jsonb, null, null)', test.uid(1), h1, c1, k, gen_random_uuid(), answer)) like 'P0002:%'
    and (select count(*) from public.sommelier_messages where conversation_id in (c1, c2)) = 6);
  perform public.sommelier_release_exchange_as_user(test.uid(1), k, gen_random_uuid());
  perform public.sommelier_release_exchange_as_user(test.uid(2), k, tok);
  perform test.rec('only the request that holds it gives a reservation back',
    public.sommelier_begin_exchange_as_user(test.uid(1), h1, c1, k) ->> 'state' = 'busy');
  perform public.sommelier_release_exchange_as_user(test.uid(1), k, tok);
  tok2 := test.reserve(test.uid(1), h1, c1, k);
  perform test.rec('given back (the sommelier could not answer), the key is free again at once, with a new token',
    tok2 <> tok
    and test.error_of(format('select public.sommelier_record_exchange_v2(%L, %L, %L, %L, %L, ''Hi'', %L::jsonb, null, null)', test.uid(1), h1, c1, k, tok, answer)) like 'P0002:%');
  perform test.su();
  update private.sommelier_reservations set expires_at = now() - interval '1 second' where client_key = k;
  perform test.as_service();
  tok := test.reserve(test.uid(1), h1, c1, k);
  perform test.rec('an expired reservation (a request that died) gives way to a retry; its token then keeps nothing',
    tok <> tok2
    and test.error_of(format('select public.sommelier_record_exchange_v2(%L, %L, %L, %L, %L, ''Hi'', %L::jsonb, null, null)', test.uid(1), h1, c1, k, tok2, answer)) like 'P0002:%');
  perform public.sommelier_release_exchange_as_user(test.uid(1), k, tok);
  perform test.rec('nothing of it was kept, and nothing is left reserved',
    (select count(*) from public.sommelier_messages where conversation_id = c1) = 4
    and test.raw(format('select 1 from private.sommelier_reservations where user_id = %L', test.uid(1))) = 0);
  -- Third review, M3: a new question takes away only its own key's expired reservation, never another one's.
  perform test.as_service();
  k3 := gen_random_uuid();
  tok2 := test.reserve(test.uid(1), h1, null, k3);
  perform test.su();
  update private.sommelier_reservations set expires_at = now() - interval '1 second' where client_key = k3;
  perform test.as_service();
  tok := test.reserve(test.uid(1), h1, c1, gen_random_uuid());
  perform test.rec('a new question leaves another key''s expired reservation alone (the clean-up takes that one)',
    test.raw(format('select 1 from private.sommelier_reservations where client_key = %L', k3)) = 1);
  perform test.su();
  delete from private.sommelier_reservations where user_id = test.uid(1);
  perform test.as_service();
  perform test.rec('a key that is no key is refused',
    test.denied(format('select public.sommelier_begin_exchange_as_user(%L, %L, null, null)', test.uid(1), h1)));

  -- waiting: a request for a question another one holds only looks (sommelier_await_exchange), never reserves
  k := gen_random_uuid();
  tok := test.reserve(test.uid(1), h1, null, k);
  b := public.sommelier_begin_exchange_as_user(test.uid(1), h1, null, k);
  tk := (b ->> 'ticket')::uuid;
  perform test.rec('busy names a ticket to wait with, never the token that keeps the answer',
    b ->> 'state' = 'busy' and tk is not null and tk <> tok and b -> 'token' is null);
  perform test.rec('waiting with it: busy while that reservation holds; gone for another ticket, conversation or person',
    public.sommelier_await_exchange_as_user(test.uid(1), h1, null, k, tk) ->> 'state' = 'busy'
    and public.sommelier_await_exchange_as_user(test.uid(1), h1, null, k, gen_random_uuid()) ->> 'state' = 'gone'
    and public.sommelier_await_exchange_as_user(test.uid(1), h1, c1, k, tk) ->> 'state' = 'gone'
    and public.sommelier_await_exchange_as_user(test.uid(2), h1, null, k, tk) ->> 'state' = 'gone');
  r := public.sommelier_record_exchange_v2(test.uid(1), h1, null, k, tok, 'Waited for', answer, null, 'general');
  cx := (r ->> 'conversationId')::uuid;
  b := public.sommelier_await_exchange_as_user(test.uid(1), h1, null, k, tk);
  perform test.rec('answered meanwhile: the wait ends with the kept answer; nothing is reserved or kept twice',
    b ->> 'state' = 'replay' and (b ->> 'conversationId')::uuid = cx and b ->> 'messageId' = r ->> 'messageId'
    and (select count(*) from public.sommelier_messages where conversation_id = cx) = 2
    and test.raw(format('select 1 from private.sommelier_reservations where user_id = %L', test.uid(1))) = 0);
  k := gen_random_uuid();
  tok := test.reserve(test.uid(1), h1, cx, k);
  tk := (public.sommelier_begin_exchange_as_user(test.uid(1), h1, cx, k) ->> 'ticket')::uuid;
  perform public.sommelier_delete_conversation_as_user(test.uid(1), h1, cx);
  perform test.rec('its conversation deleted meanwhile: the wait ends (gone), reserves nothing, and nothing is kept',
    public.sommelier_await_exchange_as_user(test.uid(1), h1, cx, k, tk) ->> 'state' = 'gone'
    and test.raw(format('select 1 from private.sommelier_reservations where user_id = %L', test.uid(1))) = 0
    and test.error_of(format('select public.sommelier_record_exchange_v2(%L, %L, %L, %L, %L, ''Hi'', %L::jsonb, null, null)', test.uid(1), h1, cx, k, tok, answer)) like 'P0002:%'
    and test.raw(format('select 1 from public.sommelier_conversations where id = %L', cx)) = 0);
  k := gen_random_uuid();
  tok := test.reserve(test.uid(1), h1, c1, k);
  tk := (public.sommelier_begin_exchange_as_user(test.uid(1), h1, c1, k) ->> 'ticket')::uuid;
  perform test.su();
  update private.sommelier_reservations set expires_at = now() - interval '1 second' where client_key = k;
  perform test.as_service();
  perform test.rec('expired (the request it waited for died): gone, so the waiting one ends instead of asking',
    public.sommelier_await_exchange_as_user(test.uid(1), h1, c1, k, tk) ->> 'state' = 'gone');
  perform public.sommelier_release_exchange_as_user(test.uid(1), k, tok);
  perform test.rec('a ticket that is no ticket is refused',
    test.denied(format('select public.sommelier_await_exchange_as_user(%L, %L, null, %L, null)', test.uid(1), h1, k)));
  perform test.rec('a conversation that is not theirs, not there or in another household is refused, all alike',
    test.error_of(format('select test.keep(%L, %L, %L, %L, ''Hi'', %L::jsonb, null, null)', test.uid(2), h1, c1, gen_random_uuid(), answer)) like 'P0002:%'
    and test.error_of(format('select test.keep(%L, %L, %L, %L, ''Hi'', %L::jsonb, null, null)', test.uid(1), h1, gen_random_uuid(), gen_random_uuid(), answer)) like 'P0002:%');
  perform test.rec('a household the person is not in is refused', test.denied(format(
    'select test.keep(%L, %L, null, %L, ''Hi'', %L::jsonb, null, null)', test.uid(1), h3, gen_random_uuid(), answer)));
  perform test.rec('nonsense is refused: an empty question, an answer that is not an object',
    test.denied(format('select test.keep(%L, %L, null, %L, '''', %L::jsonb, null, null)', test.uid(1), h1, gen_random_uuid(), answer))
    and test.denied(format('select test.keep(%L, %L, null, %L, ''Hi'', ''[1]''::jsonb, null, null)', test.uid(1), h1, gen_random_uuid())));
  -- (every call of this test shares one transaction, so one now(): the order of use is set by hand)
  update public.sommelier_conversations set last_activity_at = now() - interval '2 hours' where id = c2;
  update public.sommelier_conversations set last_activity_at = now() - interval '1 hour' where id = c1;
  -- user 2, in the same household, has a conversation of their own; user 3 one elsewhere
  -- (with the very key of my first question: keys are per person, so theirs is simply theirs)
  r := test.keep(test.uid(2), h1, null, q1, 'Secret plans for the lamb dinner', answer, null, 'general');
  cb := (r ->> 'conversationId')::uuid;
  perform test.rec('another person may send the very key I sent: theirs is kept apart, without an error and without mine',
    cb <> c1 and (r ->> 'replayed')::boolean = false and r -> 'answer' is null
    and (select count(*) from public.sommelier_messages where client_key = q1) = 2
    and (select count(*) from public.sommelier_messages where conversation_id = c1) = 4
    and (public.sommelier_begin_exchange_as_user(test.uid(1), h1, null, q1) ->> 'conversationId')::uuid = c1
    and (public.sommelier_begin_exchange_as_user(test.uid(2), h1, null, q1) ->> 'conversationId')::uuid = cb);
  r := test.keep(test.uid(3), h3, null, gen_random_uuid(), 'Lamb elsewhere', answer, null, 'general');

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

  b := public.sommelier_begin_exchange(h1, c1, q2);
  perform test.rec('a question of mine that was answered is found before it is asked again, with where it is kept',
    b ->> 'state' = 'replay' and (b ->> 'conversationId')::uuid = c1 and (b ->> 'messageId')::uuid = a2
    and b -> 'answer' = answer and g -> 'messages' -> 1 -> 'question' ->> 'id' = q2::text);
  k := gen_random_uuid();
  b := public.sommelier_begin_exchange(h1, null, k);
  perform public.sommelier_release_exchange(k, (b ->> 'token')::uuid);
  perform test.rec('a new one is reserved for me, and given back',
    b ->> 'state' = 'reserved' and b ->> 'token' is not null
    and test.raw(format('select 1 from private.sommelier_reservations where client_key = %L', k)) = 0);

  -- ---- the server's calls: as the person they name, and only as them -----------------------------------------------
  perform test.as_service();
  l := public.sommelier_list_conversations_as_user(test.uid(1), h1);
  perform test.rec('the server lists my history for me through its call',
    (l ->> 'total')::int = 2 and (l -> 'conversations' -> 0 ->> 'id')::uuid = c1
    and (public.sommelier_get_conversation_as_user(test.uid(1), h1, c1) -> 'conversation' ->> 'id')::uuid = c1
    and (public.sommelier_begin_exchange_as_user(test.uid(1), h1, c1, q2) ->> 'messageId')::uuid = a2
    and jsonb_array_length(public.sommelier_search_conversations_as_user(test.uid(1), h1, 'cheese') -> 'results') = 1);
  l := public.sommelier_list_conversations_as_user(test.uid(2), h1);
  perform test.rec('for another member of the household it lists only theirs',
    (l ->> 'total')::int = 1 and (l -> 'conversations' -> 0 ->> 'id')::uuid = cb);
  perform test.rec('acting for them, my conversation cannot be opened, continued, renamed or pinned: not found',
    test.error_of(format('select public.sommelier_get_conversation_as_user(%L, %L, %L)', test.uid(2), h1, c1)) like 'P0002:%'
    and test.error_of(format('select public.sommelier_begin_exchange_as_user(%L, %L, %L, %L)', test.uid(2), h1, c1, q2)) like 'P0002:%'
    and test.error_of(format('select public.sommelier_begin_exchange_as_user(%L, %L, %L, %L)', test.uid(2), h1, gen_random_uuid(), q2)) like 'P0002:%'
    and jsonb_array_length(public.sommelier_search_conversations_as_user(test.uid(2), h1, 'cheese') -> 'results') = 0
    and test.error_of(format('select public.sommelier_rename_conversation_as_user(%L, %L, %L, ''Mine now'')', test.uid(2), h1, c1)) like 'P0002:%'
    and test.error_of(format('select public.sommelier_pin_conversation_as_user(%L, %L, %L, true)', test.uid(2), h1, c1)) like 'P0002:%');
  perform public.sommelier_delete_conversation_as_user(test.uid(2), h1, c1);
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
  k := (public.sommelier_begin_exchange(h1, null, q2) ->> 'token')::uuid;
  perform test.rec('nor find the answer to a question of mine by its key: for them it is a free key of their own',
    k is not null and test.raw(format('select 1 from private.sommelier_reservations where user_id = %L and client_key = %L', test.uid(2), q2)) = 1);
  perform public.sommelier_delete_conversation(h1, c1);
  perform test.rec('deleting mine does nothing, and says nothing',
    test.raw(format('select 1 from public.sommelier_conversations where id = %L', c1)) = 1);
  perform test.rec('their "delete all" leaves mine, and takes what they had reserved there',
    public.sommelier_delete_all_conversations(h1) = 1
    and test.raw(format('select 1 from public.sommelier_conversations where user_id = %L', test.uid(1))) = 2
    and test.raw(format('select 1 from private.sommelier_reservations where user_id = %L', test.uid(2))) = 0);
  perform test.rec('they cannot rate my answers', test.error_of(format('select public.sommelier_set_feedback(%L, ''positive'')', a1)) like 'P0002:%');
  s := public.sommelier_search_conversations(h1, 'lamb');
  perform test.rec('their search finds nothing of mine (their own was just deleted)', jsonb_array_length(s -> 'results') = 0);
  perform test.as_api_caller(3);
  perform test.rec('someone outside the household cannot ask for its history at all',
    test.denied(format('select public.sommelier_list_conversations(%L)', h1))
    and test.denied(format('select public.sommelier_get_conversation(%L, %L)', h1, c1))
    and test.denied(format('select public.sommelier_search_conversations(%L, ''lamb'')', h1))
    and test.denied(format('select public.sommelier_begin_exchange(%L, null, %L)', h1, q2))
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
  r := test.keep(test.uid(1), h1, c2, gen_random_uuid(), 'A completely different question', answer, null, 'general');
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
  perform public.sommelier_delete_conversation(h3, c1);
  perform test.rec('a delete in the name of another household deletes nothing, and says nothing',
    test.raw(format('select 1 from public.sommelier_conversations where id = %L', c1)) = 1);
  perform test.rec('a delete needs both the household and the conversation',
    test.denied(format('select public.sommelier_delete_conversation(null, %L)', c1))
    and test.denied(format('select public.sommelier_delete_conversation(%L, null)', h1)));
  perform test.as_service();
  k := gen_random_uuid();
  tok := test.reserve(test.uid(1), h1, c1, k);
  perform test.as_api_caller(1);
  perform public.sommelier_delete_conversation(h1, c1);
  perform test.rec('deleting a conversation deletes it and its messages',
    test.raw(format('select 1 from public.sommelier_conversations where id = %L', c1)) = 0
    and test.raw(format('select 1 from public.sommelier_messages where conversation_id = %L', c1)) = 0
    and test.error_of(format('select public.sommelier_get_conversation(%L, %L)', h1, c1)) like 'P0002:%');
  perform test.rec('its rating stays, without words (0046), and can no longer be changed',
    (select count(*) from public.sommelier_feedback where message_id = a1 and conversation_id = c1) = 1
    and test.error_of(format('select public.sommelier_set_feedback(%L, ''negative'')', a1)) like 'P0002:%');
  perform test.as_service();
  perform test.rec('an answer still being prepared for it when it was deleted is not kept anywhere',
    test.error_of(format('select public.sommelier_record_exchange_v2(%L, %L, %L, %L, %L, ''Hi'', %L::jsonb, null, null)', test.uid(1), h1, c1, k, tok, answer)) like 'P0002:%'
    and not exists (select 1 from public.sommelier_messages where client_key = k));
  perform test.as_api_caller(1);
  perform public.sommelier_delete_conversation(h1, c1);
  perform test.rec('deleting it again is not an error',
    (public.sommelier_list_conversations(h1) ->> 'total')::int = 1);
  perform test.as_service();
  perform test.rec('a question for a deleted conversation is refused: nothing is stored anywhere else',
    test.error_of(format('select test.keep(%L, %L, %L, %L, ''Hi'', %L::jsonb, null, null)', test.uid(1), h1, c1, gen_random_uuid(), answer)) like 'P0002:%'
    and (select count(*) from public.sommelier_conversations where user_id = test.uid(1)) = 1);
  perform test.rec('nor is a question id of a deleted conversation answered from memory',
    (test.keep(test.uid(1), h1, null, q1, 'What goes with lamb?', answer, null, 'pairing') ->> 'replayed')::boolean = false);

  -- ---- paging: the list and a long conversation ------------------------------------------------------------------
  perform test.as_api_caller(1);
  perform public.sommelier_delete_all_conversations(h1);
  perform test.as_service();
  for i in 1..65 loop
    r := test.keep(test.uid(1), h1, null, gen_random_uuid(), 'Topic ' || i, answer, null, 'general');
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
    perform test.keep(test.uid(1), h1, c3, gen_random_uuid(), 'Follow-up ' || i, answer, null, 'general');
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
    perform test.keep(test.uid(1), h1, c3, gen_random_uuid(), 'Follow-up ' || i, answer, null, 'general');
  end loop;
  perform test.rec('a conversation keeps its newest 200 messages, in whole questions and answers', (
    select count(*) = 200 and count(*) filter (where role = 'user') = 100
       and not exists (select 1 from public.sommelier_messages x where x.conversation_id = c3 and x.content = 'Topic 5')
      from public.sommelier_messages where conversation_id = c3));
  perform test.as_api_caller(1);
  g := public.sommelier_get_conversation(h1, c3, 99);
  perform test.rec('a page further back than a conversation holds is empty: the cursor counts to 100 at most',
    jsonb_array_length(g -> 'messages') = 1 and g -> 'messages' -> 0 -> 'question' ->> 'text' = 'Follow-up 11'
    and g -> 'nextBefore' = 'null'::jsonb
    and jsonb_array_length(public.sommelier_get_conversation(h1, c3, 100) -> 'messages') = 0
    and jsonb_array_length(public.sommelier_get_conversation(h1, c3, 2147483647, 2147483647) -> 'messages') = 0
    and jsonb_array_length(public.sommelier_get_conversation(h1, c3, -5) -> 'messages') = 20);

  -- at most 50 pinned per person per household (c3 is pinned already: 49 more)
  n := 0;
  for i in 1..65 loop
    continue when seen[i] = c3;
    if n < 49 then
      perform public.sommelier_pin_conversation(h1, seen[i], true);
      cy := coalesce(cy, seen[i]);
      n := n + 1;
    else
      cx := seen[i];
    end if;
  end loop;
  perform test.rec('the 51st pin is refused; pinning one that is pinned again is not',
    test.raw(format('select 1 from public.sommelier_conversations where user_id = %L and pinned_at is not null', test.uid(1))) = 50
    and test.error_of(format('select public.sommelier_pin_conversation(%L, %L, true)', h1, cx)) like '22023:%too_many_pinned%'
    and (public.sommelier_pin_conversation(h1, c3, true) ->> 'pinned')::boolean
    and (public.sommelier_pin_conversation(h1, cx, false) ->> 'pinned')::boolean = false);
  perform public.sommelier_pin_conversation(h1, cy, false);
  perform test.rec('with one unpinned, another can be pinned',
    (public.sommelier_pin_conversation(h1, cx, true) ->> 'pinned')::boolean);
  -- Third review, L1: only live pins count. One of the 50 past its retention (hidden, awaiting the clean-up).
  perform test.su();
  t0 := (select last_activity_at from public.sommelier_conversations where id = cx);
  update public.sommelier_conversations set last_activity_at = now() - interval '8 days' where id = cx;
  perform test.as_api_caller(1);
  perform test.rec('a pinned conversation past its retention holds no place among the 50',
    (public.sommelier_pin_conversation(h1, cy, true) ->> 'pinned')::boolean);
  perform test.su();
  update public.sommelier_conversations set last_activity_at = t0 where id = cx;
  update public.sommelier_conversations set pinned_at = null where user_id = test.uid(1) and id <> c3;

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
    'select test.keep(%L, %L, %L, %L, ''Hi'', %L::jsonb, null, null)', test.uid(1), h1, c3, gen_random_uuid(), answer)) like 'P0002:%');
  perform test.su();
  update private.sommelier_retention set inactive_days = null where tier = 'default';
  perform test.as_api_caller(1);
  perform test.rec('retention set to "until deleted": it is there again, because it was never cleaned up',
    (public.sommelier_list_conversations(h1) ->> 'total')::int = 65
    and public.sommelier_list_conversations(h1) -> 'retentionDays' = 'null'::jsonb);
  perform test.su();
  update public.sommelier_conversations set last_activity_at = now() - interval '900 days' where id = c3;
  k := gen_random_uuid();
  insert into private.sommelier_reservations (user_id, client_key, household_id, expires_at)
    values (test.uid(1), k, h1, now() - interval '61 minutes'), (test.uid(2), k, h1, now() - interval '10 minutes');
  perform test.as_service();
  perform test.rec('and the clean-up leaves even a very old one alone', public.sommelier_purge_expired() = 0);
  perform test.rec('the clean-up also deletes reservations expired over an hour ago, and only those',
    test.raw(format('select 1 from private.sommelier_reservations where client_key = %L and user_id = %L', k, test.uid(1))) = 0
    and test.raw(format('select 1 from private.sommelier_reservations where client_key = %L and user_id = %L', k, test.uid(2))) = 1);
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
  r2 := test.keep(test.uid(3), h3, null, gen_random_uuid(), 'History of three', answer, null, 'general');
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
  perform test.rec('today''s writer keeps the app''s id as the question''s own when it is free, and the key beside it',
    exists (select 1 from public.sommelier_messages where id = q1 and client_key = q1 and user_id = test.uid(2)));
  -- as a question kept before this migration: no key beside its id
  perform test.su();
  update public.sommelier_messages set client_key = null where id = q1;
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
  r := test.keep(test.uid(2), h1, null, q1, 'What do I open tonight?', answer, null, 'cellar_selection');
  perform test.rec('a question it had already answered is answered from it, by its id (no second answer after the switch)',
    (r ->> 'replayed')::boolean and (r ->> 'conversationId')::uuid = cs and (r ->> 'messageId')::uuid = a1);
  perform test.rec('and the same id for another conversation is a conflict, as for any key',
    test.error_of(format('select public.sommelier_begin_exchange_as_user(%L, %L, %L, %L)', test.uid(2), h1, gen_random_uuid(), q1)) like '23505:%');
  perform test.rec('today''s writer (an app put back) refuses a key the person used for a question of the history',
    test.error_of(format('select public.sommelier_record_exchange(%L, %L, %L, ''The same id again'', %L::jsonb, null, null)', test.uid(2), h1, q1, answer)) like '23505:%key_conflict%'
    and not exists (select 1 from public.sommelier_conversations where user_id = test.uid(2) and kind = 'single'));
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
  r2 := test.keep(test.uid(2), h1, null, gen_random_uuid(), 'Asked the new way', answer, null, 'general');
  perform test.rec('the history''s writer adopts it too: nothing of kind ''single'' is left behind',
    (select count(*) from public.sommelier_conversations where user_id = test.uid(2) and kind = 'single') = 0
    and (select count(*) from public.sommelier_conversations where user_id = test.uid(2) and kind = 'multi') = 3);

  -- ---- leaving a household, another household --------------------------------------------------------------------
  perform test.su();
  insert into public.household_members (household_id, user_id, role) values (h3, test.uid(2), 'member');
  perform test.as_service();
  r := test.keep(test.uid(2), h3, null, gen_random_uuid(), 'In the other cellar', answer, null, 'general');
  perform test.as_api_caller(2);
  perform test.rec('each household has its own history: asking in another one replaces nothing',
    (public.sommelier_list_conversations(h3) ->> 'total')::int = 1 and (public.sommelier_list_conversations(h1) ->> 'total')::int = 3);
  perform test.rec('a conversation is not found under the other household''s name',
    test.error_of(format('select public.sommelier_get_conversation(%L, %L)', h3, cs)) like 'P0002:%');
  perform test.as_service();
  perform test.rec('nor continued from it', test.error_of(format(
    'select test.keep(%L, %L, %L, %L, ''Hi'', %L::jsonb, null, null)', test.uid(2), h3, cs, gen_random_uuid(), answer)) like 'P0002:%');
  -- Third review, H3: a question of theirs still being answered there when they leave.
  perform test.as_service();
  k := gen_random_uuid();
  tok := test.reserve(test.uid(2), h1, null, k);
  perform test.su();
  perform test.rec('before leaving: conversations in this household, and a question being answered there',
    (select count(*) from public.sommelier_conversations where user_id = test.uid(2) and household_id = h1) > 0
    and exists (select 1 from private.sommelier_reservations
                 where user_id = test.uid(2) and household_id = h1 and client_key = k));
  delete from public.household_members where household_id = h1 and user_id = test.uid(2);
  perform test.rec('leaving deletes my conversations of that household at once, with their messages and my question being answered there; the other household''s stay',
    not exists (select 1 from public.sommelier_conversations where user_id = test.uid(2) and household_id = h1)
    and not exists (select 1 from public.sommelier_messages m join public.sommelier_conversations c on c.id = m.conversation_id
                     where c.user_id = test.uid(2) and c.household_id = h1)
    and not exists (select 1 from private.sommelier_reservations where user_id = test.uid(2) and household_id = h1)
    and (select count(*) from public.sommelier_conversations where user_id = test.uid(2)) = 1
    and (select count(*) from public.sommelier_conversations where user_id = test.uid(1) and household_id = h1) > 0);
  perform test.as_api_caller(2);
  perform test.rec('after leaving a household its history is closed to me at once',
    test.denied(format('select public.sommelier_list_conversations(%L)', h1))
    and test.error_of(format('select public.sommelier_get_conversation(%L, %L)', h3, cs)) like 'P0002:%'
    and test.error_of(format('select public.sommelier_set_feedback(%L, ''positive'')', a1)) like 'P0002:%');
  perform test.as_service();
  perform test.rec('the answer that was being prepared there is refused as not a member, and not kept',
    test.error_of(format('select public.sommelier_record_exchange_v2(%L, %L, null, %L, %L, ''Hi'', %L::jsonb, null, null)', test.uid(2), h1, k, tok, answer)) like '42501:%not_a_member%'
    and not exists (select 1 from public.sommelier_conversations where user_id = test.uid(2) and household_id = h1));
  n := public.sommelier_purge_expired();
  perform test.rec('so the clean-up finds nothing of it left; the other household''s stays',
    n = 0
    and (select count(*) from public.sommelier_conversations where user_id = test.uid(2)) = 1);
  perform test.su();
  insert into public.household_members (household_id, user_id, role) values (h1, test.uid(2), 'member');
  perform test.as_api_caller(2);
  perform test.rec('joining again before any clean-up gives none of it back',
    (public.sommelier_list_conversations(h1) ->> 'total')::int = 0);
  perform test.su();
  delete from public.household_members where household_id = h1 and user_id = test.uid(2);

  -- ---- delete all -------------------------------------------------------------------------------------------------
  r := public.sommelier_record_exchange(test.uid(1), h1, gen_random_uuid(), 'One more the old way', answer, null, 'general');
  k := gen_random_uuid();
  tok := test.reserve(test.uid(1), h1, null, k);
  -- the three requests of the race: one answering (tok), one waiting for the same question (tk), then "delete all"
  tk := (public.sommelier_begin_exchange_as_user(test.uid(1), h1, null, k) ->> 'ticket')::uuid;
  perform test.as_api_caller(1);
  perform test.rec('"delete all" takes my whole history in this household, and the conversation of before it',
    public.sommelier_delete_all_conversations(h1) = 65
    and test.raw(format('select 1 from public.sommelier_conversations where user_id = %L', test.uid(1))) = 0
    and test.raw(format('select 1 from public.sommelier_messages where user_id = %L', test.uid(1))) = 0);
  perform test.rec('and nobody else''s', test.raw('select 1 from public.sommelier_conversations') = 3);
  perform test.as_service();
  perform test.rec('an answer still being prepared when "delete all" ran is not kept afterwards',
    test.error_of(format('select public.sommelier_record_exchange_v2(%L, %L, null, %L, %L, ''Hi'', %L::jsonb, null, null)', test.uid(1), h1, k, tok, answer)) like 'P0002:%'
    and not exists (select 1 from public.sommelier_conversations where user_id = test.uid(1)));
  perform test.rec('and the request waiting for it ends (gone): it begins nothing, so "delete all" stays done',
    public.sommelier_await_exchange_as_user(test.uid(1), h1, null, k, tk) ->> 'state' = 'gone'
    and test.raw(format('select 1 from private.sommelier_reservations where user_id = %L', test.uid(1))) = 0
    and not exists (select 1 from public.sommelier_conversations where user_id = test.uid(1)));
  perform test.as_api_caller(1);
  perform test.rec('again: nothing left to delete', public.sommelier_delete_all_conversations(h1) = 0);
  perform test.rec('an empty history lists as empty', (public.sommelier_list_conversations(h1) ->> 'total')::int = 0
    and public.sommelier_list_conversations(h1) -> 'conversations' = '[]'::jsonb);

  -- ---- 1,000 conversations in all, the pinned included ----------------------------------------------------------
  perform test.su();
  insert into public.sommelier_conversations (user_id, household_id, kind, title, title_source, last_activity_at, pinned_at)
  select test.uid(1), h1, 'multi', 'Old ' || series.num, 'auto', now() - make_interval(mins => 2000 - series.num),
         case when series.num <= 50 then now() - interval '1 day' end
    from generate_series(1, 1000) as series(num);
  perform test.as_service();
  r := test.keep(test.uid(1), h1, null, gen_random_uuid(), 'One too many', answer, null, 'general');
  perform test.rec('a new conversation past 1,000 makes the least recently used unpinned one go: never a pinned one',
    (select count(*) from public.sommelier_conversations where user_id = test.uid(1) and household_id = h1) = 1000
    and (select count(*) from public.sommelier_conversations where user_id = test.uid(1) and pinned_at is not null) = 50
    and not exists (select 1 from public.sommelier_conversations where user_id = test.uid(1) and title = 'Old 51')
    and exists (select 1 from public.sommelier_conversations where user_id = test.uid(1) and title = 'Old 52')
    and exists (select 1 from public.sommelier_conversations where id = (r ->> 'conversationId')::uuid));
  perform test.as_api_caller(1);
  perform test.rec('and "delete all" takes them all', public.sommelier_delete_all_conversations(h1) = 1000);

  -- ---- one key, the writer of before and the history's; an id somebody else has; taking in at capacity ---------
  perform test.as_service();
  k := gen_random_uuid();
  r := test.keep(test.uid(1), h1, null, k, 'Asked the new way', answer, null, 'general');
  cx := (r ->> 'conversationId')::uuid;
  perform test.rec('a key kept in the history, then sent to today''s writer: key_conflict, nothing kept',
    test.error_of(format('select public.sommelier_record_exchange(%L, %L, %L, ''Again, the old way'', %L::jsonb, null, null)', test.uid(1), h1, k, answer)) like '23505:%key_conflict%'
    and (select count(*) from public.sommelier_conversations where user_id = test.uid(1)) = 1
    and (select count(*) from public.sommelier_messages where user_id = test.uid(1)) = 2);
  k := gen_random_uuid();
  tok := test.reserve(test.uid(1), h1, cx, k);
  r2 := public.sommelier_record_exchange(test.uid(1), h1, k, 'The old way, meanwhile', answer, null, 'general');
  perform test.rec('reserved for a conversation, and kept meanwhile by today''s writer: storing it there is key_conflict',
    test.error_of(format('select public.sommelier_record_exchange_v2(%L, %L, %L, %L, %L, ''Hi'', %L::jsonb, null, null)', test.uid(1), h1, cx, k, tok, answer)) like '23505:%key_conflict%'
    and (select count(*) from public.sommelier_messages where conversation_id = cx) = 2
    and (select count(*) from public.sommelier_messages where user_id = test.uid(1) and role = 'user' and client_key = k) = 1
    and (select kind from public.sommelier_conversations where id = (r2 ->> 'conversationId')::uuid) = 'single');
  perform test.rec('and the reservation is still there, for the server to give back',
    test.raw(format('select 1 from private.sommelier_reservations where user_id = %L and client_key = %L', test.uid(1), k)) = 1);
  perform public.sommelier_release_exchange_as_user(test.uid(1), k, tok);
  perform test.as_user(1);
  perform test.affected('delete from public.sommelier_conversations where true');
  perform test.as_service();
  k := gen_random_uuid();
  tok := test.reserve(test.uid(1), h1, null, k);
  r2 := public.sommelier_record_exchange(test.uid(1), h1, k, 'Begun the old way', answer, null, 'general');
  r := public.sommelier_record_exchange_v2(test.uid(1), h1, null, k, tok, 'Begun the old way', answer, null, 'general');
  perform test.rec('a new conversation reserved, and today''s writer began one with that question meanwhile: that one, once',
    (r ->> 'replayed')::boolean and r ->> 'conversationId' = r2 ->> 'conversationId' and r ->> 'messageId' = r2 ->> 'messageId'
    and (select kind from public.sommelier_conversations where id = (r2 ->> 'conversationId')::uuid) = 'multi'
    and (select count(*) from public.sommelier_messages where conversation_id = (r2 ->> 'conversationId')::uuid) = 2
    and test.raw(format('select 1 from private.sommelier_reservations where user_id = %L', test.uid(1))) = 0);
  -- an id another person's message has: today's writer gives the question an id of its own, keeps the key beside it,
  -- and a retry is answered by the key; nothing tells the person that the id was taken
  k := (select m.id from public.sommelier_messages m where m.user_id = test.uid(3) and m.role = 'user' limit 1);
  r := public.sommelier_record_exchange(test.uid(1), h1, k, 'An id that is taken', answer, null, 'general');
  r2 := public.sommelier_record_exchange(test.uid(1), h1, k, 'An id that is taken', answer, null, 'general');
  perform test.rec('an id another person''s message has: kept under the key, and a retry by the key is that answer',
    k is not null and not (r ->> 'replayed')::boolean and (r2 ->> 'replayed')::boolean
    and r2 ->> 'messageId' = r ->> 'messageId'
    and (select count(*) from public.sommelier_messages where user_id = test.uid(1) and client_key = k and id <> k) = 1);
  perform test.as_user(1);
  perform test.rec('the person finds that question by its key (as the application looks it up), never by the id',
    test.count_of(format('select 1 from public.sommelier_messages where client_key = %L and role = ''user''', k)) = 1
    and test.count_of(format('select 1 from public.sommelier_messages where id = %L', k)) = 0);
  -- taking the conversation of before in: only in the household asked in, and within the 1,000 (two of the history
  -- and 998 more, then that one: one too many)
  perform test.su();
  insert into public.household_members (household_id, user_id, role) values (h3, test.uid(1), 'member');
  perform test.as_api_caller(1);
  l := public.sommelier_list_conversations(h3);
  perform test.as_service();
  k2 := gen_random_uuid();
  tok := test.reserve(test.uid(1), h3, null, k2);
  perform public.sommelier_release_exchange_as_user(test.uid(1), k2, tok);
  perform test.rec('the history used in another household leaves the conversation of before in this one as it is',
    (l ->> 'total')::int = 0
    and (select kind from public.sommelier_conversations where id = (r ->> 'conversationId')::uuid) = 'single'
    and not exists (select 1 from public.sommelier_conversations where user_id = test.uid(1) and household_id = h3));
  perform test.su();
  delete from public.household_members where household_id = h3 and user_id = test.uid(1);
  insert into public.sommelier_conversations (user_id, household_id, kind, title, title_source, last_activity_at, pinned_at)
  select test.uid(1), h1, 'multi', 'Full ' || series.num, 'auto', now() - make_interval(mins => 2000 - series.num),
         case when series.num <= 50 then now() - interval '1 day' end
    from generate_series(1, 998) as series(num);
  perform test.as_api_caller(1);
  l := public.sommelier_list_conversations(h1);
  perform test.rec('taken into a full history, it stays within 1,000: the least recently used unpinned one goes',
    (l ->> 'total')::int = 1000
    and test.raw(format('select 1 from public.sommelier_conversations where id = %L and kind = ''multi''', r ->> 'conversationId')) = 1
    and test.raw(format('select 1 from public.sommelier_conversations where user_id = %L and title = ''Full 51''', test.uid(1))) = 0
    and test.raw(format('select 1 from public.sommelier_conversations where user_id = %L and title = ''Full 52''', test.uid(1))) = 1
    and test.raw(format('select 1 from public.sommelier_conversations where user_id = %L and pinned_at is not null', test.uid(1))) = 50);
  perform test.rec('and "delete all" clears it again', public.sommelier_delete_all_conversations(h1) = 1000);

  -- ---- the account goes, the household goes: everything with it -------------------------------------------------
  -- A member deletes their account while the household stays: their history, its messages and their ratings go with
  -- it, and nobody else's.
  perform test.su();
  insert into public.household_members (household_id, user_id, role) values (h1, test.uid(4), 'member');
  perform test.as_service();
  r := test.keep(test.uid(4), h1, null, gen_random_uuid(), 'Before I leave CELLR', answer, null, 'general');
  r2 := public.sommelier_record_exchange(test.uid(4), h1, gen_random_uuid(), 'The old way, too', answer, null, 'general');
  tok := test.reserve(test.uid(4), h1, null, gen_random_uuid());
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
    and not exists (select 1 from private.sommelier_reservations where user_id = test.uid(4))
    and (select count(*) from public.sommelier_conversations) = n
    and exists (select 1 from public.households where id = h1));

  perform test.rec('before: three conversations are held in the other household',
    (select count(*) from public.sommelier_conversations where household_id = h3) = 3);
  delete from public.households where id = h3;
  perform test.rec('deleting a household deletes the conversations held in it, with their messages',
    not exists (select 1 from public.sommelier_conversations where household_id = h3)
    and not exists (select 1 from public.sommelier_messages where user_id in (test.uid(2), test.uid(3))));
  perform test.as_service();
  r := test.keep(test.uid(1), h1, null, gen_random_uuid(), 'Before I go', answer, null, 'general');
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
