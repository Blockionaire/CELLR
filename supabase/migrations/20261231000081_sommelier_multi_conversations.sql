-- =====================================================================
-- 0081 The sommelier keeps several conversations: a history, with titles, pins and search
-- =====================================================================
-- ADDITIVE AND BACKWARDS COMPATIBLE. docs/sprints/sommelier-premium/MASTER_PLAN.md §4. Release order:
-- docs/MIGRATIONS.md §2e. REQUIRES 20261230000080 FIRST: section 10 repeats 0080's budgets, so apply 0081 on a
-- target only after 0080 is applied there. Between the app and this migration either order is safe: the app live
-- before it keeps working unchanged, and the new app calls nothing of it while the switch
-- `sommelier_conversations` is off.
-- Written as 0069 (#225) and renumbered to 0081 before it was applied anywhere hosted.
--
-- 0. WHAT STAYS. Migration 0046's conversation is untouched in meaning: one per person, alive 7 days after its last
--    question, replaced by "new conversation". Every row that exists today is such a conversation (kind 'single', the
--    column's default), and the application that runs today keeps working on these rows exactly as before: also when
--    it is put back after this migration (a rollback of the application), and also next to conversations of the new
--    kind.
-- 1. WHAT IS NEW. A conversation of kind 'multi': any number per person per household, each with a title, optionally
--    pinned. Written only by the app's server (public.sommelier_record_exchange_v2, service role). Read, renamed,
--    pinned and deleted only for the person themselves: by the app's server, as the verified person (the
--    *_as_user calls of 7, service role only, the pattern of 20261227000077), through functions that take the
--    person from auth.uid(). No signed-in session can call any of them (20261228000078's rule: the server spends
--    the budgets and checks the switch before it calls). Nobody else reaches a conversation: not the other members
--    of the household, not by a guessed id, not through search, a title, a count or a snippet.
-- 2. WHY FUNCTIONS, NOT ROW-LEVEL SECURITY, FOR 'multi' ROWS. Today's application reads sommelier_conversations
--    directly and expects at most one row, and its "new conversation" deletes every row the person may delete. Were
--    'multi' rows visible to those statements, putting the old application back would break the chat and could delete
--    a person's whole history. So the existing policies are narrowed to 'single' rows, and 'multi' rows have no policy
--    at all: only the functions below reach them.
-- 3. RETENTION IS CONFIGURATION (private.sommelier_retention). This migration ships 7 days without use, the same as
--    0046, so applying it changes nobody's retention. null means "until the person deletes it". The owner decides
--    before the switch `sommelier_conversations` goes on in production (docs/sprints/sommelier-premium/
--    RETENTION-AND-PRIVACY.md). 'single' conversations never read this table.
-- 4. WHAT CHANGES IN EXISTING OBJECTS (each only so that it keeps its old meaning next to 'multi' rows):
--    * unique (user_id) becomes a unique index on 'single' rows;
--    * the two policies on sommelier_conversations apply to 'single' rows;
--    * sommelier_record_exchange, sommelier_set_feedback and sommelier_purge_expired are replaced with the same
--      signatures: the first only ever touches 'single' rows, the other two treat 'single' rows as before and know
--      'multi' rows as well.
-- 5. NOTHING IS CONVERTED BY THIS MIGRATION. A person's live 'single' conversation becomes the first conversation of
--    their history the first time the application reads or writes the history for them (private.sommelier_adopt_single);
--    an expired one is never brought back. Until the switch goes on, that never happens: only the server can call
--    the history, and it does so only with the switch on.
-- 6. Waiting for a table lock is bounded: a busy table aborts the migration cleanly, to be retried. Nothing here
--    repairs or rewrites data (kind gets its default without a table rewrite).
-- 7. Two app budgets join the database's list as 0080 leaves it (10): the server spends them before it searches or
--    changes a history.
set local lock_timeout = '5s';

-- ---- 1. The table: kinds, titles, pins ----------------------------------------------------------------------------
alter table public.sommelier_conversations
  add column kind text not null default 'single' check (kind in ('single', 'multi')),
  -- 'multi': what the history shows. Derived from the first question (private.sommelier_auto_title) or the person's own.
  add column title text check (title is null or char_length(title) between 1 and 80),
  add column title_source text check (title_source is null or title_source in ('auto', 'manual')),
  add column pinned_at timestamptz,
  add constraint sommelier_conversations_kind_shape check (
    (kind = 'single' and title is null and title_source is null and pinned_at is null)
    or (kind = 'multi' and title is not null and title_source is not null)
  );

-- One 'single' conversation per person, as before; any number of 'multi' ones.
alter table public.sommelier_conversations drop constraint sommelier_conversations_one_per_person;
create unique index sommelier_conversations_one_single_per_person
  on public.sommelier_conversations (user_id) where kind = 'single';
-- The history: a person's conversations in one household, newest first.
create index sommelier_conversations_history_idx
  on public.sommelier_conversations (user_id, household_id, last_activity_at desc, id desc) where kind = 'multi';
-- A person's rows of either kind: the cascade when an account is deleted names no kind, so neither partial index
-- above could serve it (the unique constraint that did is gone).
create index sommelier_conversations_user_idx on public.sommelier_conversations (user_id);
-- The clean-up's own path: conversations by when they were last used (see 9).
create index sommelier_conversations_expiry_idx
  on public.sommelier_conversations (last_activity_at) where kind = 'multi';

-- The direct statements of today's application see and delete 'single' rows only (see 2 above). The messages'
-- policy reads its conversation through this one, so it follows.
alter policy sommelier_conversations_select on public.sommelier_conversations
  using (kind = 'single' and user_id = (select auth.uid())
         and private.sommelier_alive(household_id, user_id, last_activity_at));
alter policy sommelier_conversations_delete on public.sommelier_conversations
  using (kind = 'single' and user_id = (select auth.uid()));

-- ---- 2. Retention of the history: configuration --------------------------------------------------------------------
-- One row per tier. Today everyone is 'default'; a later migration may add tiers (for instance for a paid plan) and
-- teach private.sommelier_retention_days which person has which, without touching any caller.
-- inactive_days: a 'multi' conversation is alive this many days after its last question; null = until deleted.
-- Changing it is a production data change: by a migration or by the owner's own statement, never by the application.
create table private.sommelier_retention (
  tier          text primary key check (tier ~ '^[a-z][a-z0-9_]{0,30}$'),
  inactive_days integer check (inactive_days is null or inactive_days between 1 and 36500),
  changed_at    timestamptz not null default now(),
  changed_by    text not null default 'migration 20261231000081'
);
insert into private.sommelier_retention (tier, inactive_days) values ('default', 7);
alter table private.sommelier_retention enable row level security;
revoke all on private.sommelier_retention from public, anon, authenticated;

-- The days for one person; null = until deleted. A missing 'default' row is 7 days, never "for ever".
create function private.sommelier_retention_days(p_user uuid) returns integer
  language plpgsql stable security definer set search_path = '' as $$
declare
  v_days integer;
begin
  select r.inactive_days into v_days from private.sommelier_retention r where r.tier = 'default';
  if not found then
    return 7;
  end if;
  return v_days;
end $$;
revoke all on function private.sommelier_retention_days(uuid) from public, anon, authenticated;
grant execute on function private.sommelier_retention_days(uuid) to service_role;

-- When a 'multi' conversation is alive: its person still belongs to its household, and it was used within the
-- person's retention. The one definition for reading, storing, rating and the clean-up.
create function private.sommelier_multi_alive(p_household uuid, p_user uuid, p_last_activity timestamptz)
  returns boolean language plpgsql stable security definer set search_path = '' as $$
declare
  v_days integer := private.sommelier_retention_days(p_user);
begin
  return exists (select 1 from public.household_members m
                  where m.household_id = p_household and m.user_id = p_user)
     and (v_days is null or p_last_activity > now() - make_interval(days => v_days));
end $$;
revoke all on function private.sommelier_multi_alive(uuid, uuid, timestamptz) from public, anon, authenticated;
grant execute on function private.sommelier_multi_alive(uuid, uuid, timestamptz) to service_role;

-- ---- 3. Titles and snippets: made here, never by a model -----------------------------------------------------------
-- The title of a conversation, from its first question: whitespace collapsed; longer than 60 characters, it is cut
-- on a word and ends in an ellipsis. Always the same title for the same question.
create function private.sommelier_auto_title(p_question text) returns text
  language sql immutable set search_path = '' as $$
  select case
           when char_length(t) = 0 then '…'
           when char_length(t) <= 60 then t
           else rtrim(left(regexp_replace(left(t, 61), '\s+\S*$', ''), 60), ' ,;:-') || '…'
         end
    from (select btrim(regexp_replace(coalesce(p_question, ''), '\s+', ' ', 'g'))) s(t)
$$;
revoke all on function private.sommelier_auto_title(text) from public, anon, authenticated;
grant execute on function private.sommelier_auto_title(text) to service_role;

-- A few words around where the search text stands in a body (at most about 140 characters).
create function private.sommelier_snippet(p_body text, p_query text) returns text
  language sql immutable set search_path = '' as $$
  select case when pos = 0 then null
              else (case when pos > 41 then '…' else '' end)
                   || btrim(substr(t, greatest(pos - 40, 1), 140))
                   || (case when greatest(pos - 40, 1) + 140 <= char_length(t) then '…' else '' end)
         end
    from (select t, position(lower(p_query) in lower(t)) as pos
            from (select regexp_replace(coalesce(p_body, ''), '\s+', ' ', 'g')) b(t)) s
$$;
revoke all on function private.sommelier_snippet(text, text) from public, anon, authenticated;
grant execute on function private.sommelier_snippet(text, text) to service_role;

-- A conversation as the application reads it. Never holds a message.
create function private.sommelier_conversation_json(c public.sommelier_conversations) returns jsonb
  language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id', c.id, 'title', c.title, 'titleSource', c.title_source, 'pinned', c.pinned_at is not null,
    'createdAt', c.created_at, 'lastActivityAt', c.last_activity_at)
$$;
revoke all on function private.sommelier_conversation_json(public.sommelier_conversations)
  from public, anon, authenticated;
grant execute on function private.sommelier_conversation_json(public.sommelier_conversations) to service_role;

-- ---- 4. A person's 'single' conversation joins their history --------------------------------------------------------
-- Alive (0046's rule): it becomes a 'multi' conversation, titled from its first question; its messages, their ids and
-- so its ratings stay as they are. Dead: deleted, as 0046 would on the person's next question; never brought back.
-- The caller holds the person's advisory lock, so today's writer cannot be half-way through the same row.
create function private.sommelier_adopt_single(p_user uuid) returns void
  language plpgsql volatile security definer set search_path = '' as $$
declare
  c record;
  v_first text;
begin
  select s.id, s.household_id, s.last_activity_at into c
    from public.sommelier_conversations s
   where s.user_id = p_user and s.kind = 'single'
   for update;
  if not found then
    return;
  end if;
  select m.content into v_first
    from public.sommelier_messages m
   where m.conversation_id = c.id and m.role = 'user'
   order by m.seq limit 1;
  if v_first is null or not private.sommelier_alive(c.household_id, p_user, c.last_activity_at) then
    delete from public.sommelier_conversations s where s.id = c.id;
    return;
  end if;
  update public.sommelier_conversations s
     set kind = 'multi', title = private.sommelier_auto_title(v_first), title_source = 'auto'
   where s.id = c.id;
end $$;
revoke all on function private.sommelier_adopt_single(uuid) from public, anon, authenticated;
grant execute on function private.sommelier_adopt_single(uuid) to service_role;

-- ---- 5. Today's writer, unchanged in meaning: it only ever touches 'single' rows -------------------------------------
-- Identical to 0046 but for `kind = 'single'` where it looks for, and replaces, the person's conversation: next to a
-- history it would otherwise pick, or delete, conversations that are not its own.
create or replace function public.sommelier_record_exchange(
  p_user_id uuid, p_household_id uuid, p_question_id uuid, p_question text,
  p_answer jsonb, p_model text, p_question_kind text
) returns jsonb language plpgsql volatile security invoker set search_path = '' as $$
declare
  v_conversation uuid;
  v_answer uuid;
  v_found record;
begin
  if p_user_id is null or p_household_id is null or p_question_id is null or p_answer is null then
    raise exception 'invalid_arguments' using errcode = '22023';
  end if;
  -- One writer per person at a time: two questions at once (or the same one twice) are taken one after the other.
  perform pg_advisory_xact_lock(hashtextextended('sommelier:' || p_user_id::text, 0));

  if not exists (select 1 from public.household_members m
                  where m.household_id = p_household_id and m.user_id = p_user_id) then
    raise exception 'not_a_member' using errcode = '42501';
  end if;

  select c.id into v_conversation
    from public.sommelier_conversations c
   where c.user_id = p_user_id and c.household_id = p_household_id and c.kind = 'single'
     and private.sommelier_alive(c.household_id, c.user_id, c.last_activity_at)
   for update;

  if v_conversation is not null then
    select a.id as answer_id, a.answer into v_found
      from public.sommelier_messages q
      join public.sommelier_messages a on a.reply_to = q.id
     where q.id = p_question_id and q.user_id = p_user_id and q.conversation_id = v_conversation;
    if found then
      return jsonb_build_object('conversationId', v_conversation, 'messageId', v_found.answer_id,
                                'replayed', true, 'answer', v_found.answer);
    end if;
    update public.sommelier_conversations c set last_activity_at = now() where c.id = v_conversation;
  else
    delete from public.sommelier_conversations c where c.user_id = p_user_id and c.kind = 'single';
    insert into public.sommelier_conversations (user_id, household_id)
      values (p_user_id, p_household_id) returning id into v_conversation;
  end if;

  insert into public.sommelier_messages (id, conversation_id, user_id, role, content)
    values (p_question_id, v_conversation, p_user_id, 'user', p_question);
  insert into public.sommelier_messages (id, conversation_id, user_id, role, answer, reply_to, model, question_kind)
    values (gen_random_uuid(), v_conversation, p_user_id, 'assistant', p_answer, p_question_id,
            p_model, p_question_kind)
    returning id into v_answer;

  delete from public.sommelier_messages m
   where m.conversation_id = v_conversation
     and m.seq <= (select x.seq from public.sommelier_messages x where x.conversation_id = v_conversation
                    order by x.seq desc offset 100 limit 1);

  return jsonb_build_object('conversationId', v_conversation, 'messageId', v_answer, 'replayed', false);
end $$;

-- ---- 6. Storing a question and its answer in the history (the app's server, service role) --------------------------
-- p_conversation_id null: a new conversation begins, titled from the question. Otherwise the person's own live
-- conversation in this household, or 'conversation_not_found' (the same for a missing id, someone else's, another
-- household's and an expired one). The same question id again, in any of the person's live conversations in this
-- household, gives back what was stored the first time and stores nothing (replay).
-- At most 200 messages per conversation (the oldest go first) and 1,000 conversations per person per household (the
-- least recently used that is not pinned goes first): technical guards against unbounded growth, not a plan limit.
-- Returns {conversationId, messageId (the answer), replayed, answer (only when replayed), conversation}.
create function public.sommelier_record_exchange_v2(
  p_user_id uuid, p_household_id uuid, p_conversation_id uuid, p_question_id uuid, p_question text,
  p_answer jsonb, p_model text, p_question_kind text
) returns jsonb language plpgsql volatile security invoker set search_path = '' as $$
declare
  c public.sommelier_conversations;
  v_answer uuid;
  v_found record;
begin
  if p_user_id is null or p_household_id is null or p_question_id is null or p_answer is null then
    raise exception 'invalid_arguments' using errcode = '22023';
  end if;
  -- The same lock as today's writer: one writer per person, whichever of the two runs.
  perform pg_advisory_xact_lock(hashtextextended('sommelier:' || p_user_id::text, 0));

  if not exists (select 1 from public.household_members m
                  where m.household_id = p_household_id and m.user_id = p_user_id) then
    raise exception 'not_a_member' using errcode = '42501';
  end if;
  perform private.sommelier_adopt_single(p_user_id);

  -- The same question again: answered from what was kept, only from a live conversation of theirs in this household.
  select q.conversation_id, a.id as answer_id, a.answer into v_found
    from public.sommelier_messages q
    join public.sommelier_messages a on a.reply_to = q.id
    join public.sommelier_conversations k on k.id = q.conversation_id
   where q.id = p_question_id and q.user_id = p_user_id
     and k.user_id = p_user_id and k.household_id = p_household_id and k.kind = 'multi'
     and private.sommelier_multi_alive(k.household_id, k.user_id, k.last_activity_at);
  if found then
    select k.* into c from public.sommelier_conversations k where k.id = v_found.conversation_id;
    return jsonb_build_object('conversationId', c.id, 'messageId', v_found.answer_id, 'replayed', true,
                              'answer', v_found.answer, 'conversation', private.sommelier_conversation_json(c));
  end if;

  if p_conversation_id is not null then
    -- Locked, so a delete of this conversation waits for the answer to be stored (and then takes it along).
    select k.* into c
      from public.sommelier_conversations k
     where k.id = p_conversation_id and k.user_id = p_user_id and k.household_id = p_household_id
       and k.kind = 'multi'
       and private.sommelier_multi_alive(k.household_id, k.user_id, k.last_activity_at)
     for update;
    if not found then
      raise exception 'conversation_not_found' using errcode = 'P0002';
    end if;
    update public.sommelier_conversations k set last_activity_at = now() where k.id = c.id returning k.* into c;
  else
    insert into public.sommelier_conversations (user_id, household_id, kind, title, title_source)
      values (p_user_id, p_household_id, 'multi', private.sommelier_auto_title(p_question), 'auto')
      returning * into c;
    delete from public.sommelier_conversations k
     where k.id in (select x.id from public.sommelier_conversations x
                     where x.user_id = p_user_id and x.household_id = p_household_id and x.kind = 'multi'
                       and x.pinned_at is null
                     order by x.last_activity_at desc, x.id desc offset 1000);
  end if;

  insert into public.sommelier_messages (id, conversation_id, user_id, role, content)
    values (p_question_id, c.id, p_user_id, 'user', p_question);
  insert into public.sommelier_messages (id, conversation_id, user_id, role, answer, reply_to, model, question_kind)
    values (gen_random_uuid(), c.id, p_user_id, 'assistant', p_answer, p_question_id, p_model, p_question_kind)
    returning id into v_answer;

  delete from public.sommelier_messages m
   where m.conversation_id = c.id
     and m.seq <= (select x.seq from public.sommelier_messages x where x.conversation_id = c.id
                    order by x.seq desc offset 200 limit 1);

  return jsonb_build_object('conversationId', c.id, 'messageId', v_answer, 'replayed', false,
                            'conversation', private.sommelier_conversation_json(c));
end $$;
revoke all on function public.sommelier_record_exchange_v2(uuid, uuid, uuid, uuid, text, jsonb, text, text)
  from public, anon, authenticated;
grant execute on function public.sommelier_record_exchange_v2(uuid, uuid, uuid, uuid, text, jsonb, text, text)
  to service_role;

-- ---- 7. The person and their history ----------------------------------------------------------------------------
-- Every function below: the person is auth.uid() (never an argument), they must belong to p_household_id, and a
-- conversation is theirs, in that household, of kind 'multi' and alive, or it is 'not_found'. None of them is
-- granted to a client role: the app's server calls each through its *_as_user call at the end of this section, as
-- the person its session names.

-- Who is asking, checked: signed in and a member of the household.
create function private.sommelier_member(p_household uuid) returns uuid
  language plpgsql stable security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then
    raise exception 'not_signed_in' using errcode = '42501';
  end if;
  if p_household is null or not exists (select 1 from public.household_members m
                                         where m.household_id = p_household and m.user_id = v_user) then
    raise exception 'not_a_member' using errcode = '42501';
  end if;
  return v_user;
end $$;
revoke all on function private.sommelier_member(uuid) from public, anon, authenticated;
grant execute on function private.sommelier_member(uuid) to service_role;

-- A page of the history: pinned first, then by last question, newest first. The cursor is the last row of the page
-- before (all three values, or none). Returns {conversations, next, total (first page only), retentionDays}.
create function public.sommelier_list_conversations(
  p_household_id uuid, p_limit integer default 30,
  p_after_pinned boolean default null, p_after_activity timestamptz default null, p_after_id uuid default null
) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_user uuid := private.sommelier_member(p_household_id);
  v_days integer := private.sommelier_retention_days(v_user);
  v_limit integer := least(greatest(coalesce(p_limit, 30), 1), 50);
  v_first boolean := p_after_id is null;
  v_rows jsonb;
  v_next jsonb;
  v_total integer;
begin
  if not v_first and (p_after_pinned is null or p_after_activity is null) then
    raise exception 'invalid_arguments' using errcode = '22023';
  end if;
  -- The conversation of before the history joins it (only when there is one: no lock otherwise).
  if v_first and exists (select 1 from public.sommelier_conversations s
                          where s.user_id = v_user and s.kind = 'single') then
    perform pg_advisory_xact_lock(hashtextextended('sommelier:' || v_user::text, 0));
    perform private.sommelier_adopt_single(v_user);
  end if;

  with page as (
    select c
      from public.sommelier_conversations c
     where c.user_id = v_user and c.household_id = p_household_id and c.kind = 'multi'
       and (v_days is null or c.last_activity_at > now() - make_interval(days => v_days))
       and (v_first or ((c.pinned_at is not null)::int, c.last_activity_at, c.id)
                       < (p_after_pinned::int, p_after_activity, p_after_id))
     order by (c.pinned_at is not null) desc, c.last_activity_at desc, c.id desc
     limit v_limit + 1
  ), numbered as (
    select c, row_number() over (order by ((c).pinned_at is not null) desc, (c).last_activity_at desc, (c).id desc) as n
      from page
  )
  select coalesce(jsonb_agg(private.sommelier_conversation_json(c) order by n) filter (where n <= v_limit), '[]'),
         (select jsonb_build_object('pinned', (x.c).pinned_at is not null, 'activity', (x.c).last_activity_at,
                                    'id', (x.c).id)
            from numbered x where x.n = v_limit and exists (select 1 from numbered y where y.n > v_limit))
    into v_rows, v_next
    from numbered;

  if v_first then
    select count(*)::int into v_total
      from public.sommelier_conversations c
     where c.user_id = v_user and c.household_id = p_household_id and c.kind = 'multi'
       and (v_days is null or c.last_activity_at > now() - make_interval(days => v_days));
  end if;
  return jsonb_build_object('conversations', coalesce(v_rows, '[]'::jsonb), 'next', v_next, 'total', v_total,
                            'retentionDays', v_days);
end $$;

-- One conversation and a page of its questions with their answers and ratings: the newest p_limit exchanges, or
-- the ones after the p_skip newest. Returns {conversation, messages (oldest first), nextBefore}.
--
-- The cursor is a count within this conversation (how many of its exchanges, from the newest, were already read),
-- never the messages' own sequence: that one is shared by everybody, so the distance between two of a person's
-- messages would say how much everyone else asked in between. A conversation holds at most 100 exchanges, so
-- numbering them is cheap. A question asked between two pages moves the count by one: the next page then repeats
-- one exchange, which the screen leaves out by its id; none is skipped.
create function public.sommelier_get_conversation(
  p_household_id uuid, p_conversation_id uuid, p_skip integer default null, p_limit integer default 20
) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_user uuid := private.sommelier_member(p_household_id);
  v_limit integer := least(greatest(coalesce(p_limit, 20), 1), 50);
  c public.sommelier_conversations;
  v_messages jsonb;
  v_skip integer := greatest(coalesce(p_skip, 0), 0);
  v_next integer;
begin
  select k.* into c
    from public.sommelier_conversations k
   where k.id = p_conversation_id and k.user_id = v_user and k.household_id = p_household_id and k.kind = 'multi'
     and private.sommelier_multi_alive(k.household_id, k.user_id, k.last_activity_at);
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;

  with ranked as (
    select q.id as q_id, q.seq, q.content, q.created_at as q_at,
           row_number() over (order by q.seq desc) as rk
      from public.sommelier_messages q
     where q.conversation_id = c.id and q.role = 'user'
  ), page as (
    select r.*, a.id as a_id, a.answer, a.created_at as a_at, f.rating
      from ranked r
      join public.sommelier_messages a on a.reply_to = r.q_id
      left join public.sommelier_feedback f on f.user_id = v_user and f.message_id = a.id
     where r.rk > v_skip and r.rk <= v_skip + v_limit + 1
  )
  select coalesce(jsonb_agg(jsonb_build_object(
             'question', jsonb_build_object('id', q_id, 'text', content, 'createdAt', q_at),
             'answer', jsonb_build_object('id', a_id, 'answer', answer, 'rating', rating, 'createdAt', a_at))
           order by seq) filter (where rk <= v_skip + v_limit), '[]'),
         case when bool_or(rk > v_skip + v_limit) then v_skip + v_limit end
    into v_messages, v_next
    from page;

  return jsonb_build_object('conversation', private.sommelier_conversation_json(c),
                            'messages', coalesce(v_messages, '[]'::jsonb), 'nextBefore', v_next);
end $$;

-- A question of the person's that is already answered and kept in a live conversation of theirs in this household:
-- {conversationId, messageId, answer, conversation}, or null. The application asks this before it asks the model, so
-- a question sent again is never answered (or paid for) twice.
create function public.sommelier_find_exchange(p_household_id uuid, p_question_id uuid)
  returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_user uuid := private.sommelier_member(p_household_id);
  v_found jsonb;
begin
  select jsonb_build_object('conversationId', k.id, 'messageId', a.id, 'answer', a.answer,
                            'conversation', private.sommelier_conversation_json(k))
    into v_found
    from public.sommelier_messages q
    join public.sommelier_messages a on a.reply_to = q.id
    join public.sommelier_conversations k on k.id = q.conversation_id
   where q.id = p_question_id and q.user_id = v_user
     and k.user_id = v_user and k.household_id = p_household_id and k.kind = 'multi'
     and private.sommelier_multi_alive(k.household_id, k.user_id, k.last_activity_at);
  return v_found;
end $$;

-- The person's own titles, questions and answers' words, in this household. Literal text, no patterns: % and _ in
-- the search text are ordinary characters. Returns {results: [{conversation, matchedIn, snippet}]}, newest first.
create function public.sommelier_search_conversations(
  p_household_id uuid, p_query text, p_limit integer default 20
) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_user uuid := private.sommelier_member(p_household_id);
  v_days integer := private.sommelier_retention_days(v_user);
  v_limit integer := least(greatest(coalesce(p_limit, 20), 1), 50);
  v_query text := btrim(regexp_replace(coalesce(p_query, ''), '\s+', ' ', 'g'));
  v_pattern text;
  v_results jsonb;
begin
  if char_length(v_query) not between 2 and 100 then
    raise exception 'invalid_arguments' using errcode = '22023';
  end if;
  v_pattern := '%' || replace(replace(replace(v_query, '\', '\\'), '%', '\%'), '_', '\_') || '%';

  select coalesce(jsonb_agg(jsonb_build_object(
           'conversation', private.sommelier_conversation_json(r.c),
           'matchedIn', case when r.title_hit then 'title' when r.role = 'user' then 'question' else 'answer' end,
           'snippet', case when r.title_hit then null else private.sommelier_snippet(r.body, v_query) end)
           order by (r.c).last_activity_at desc, (r.c).id desc), '[]')
    into v_results
    from (
      select c, c.title ilike v_pattern escape '\' as title_hit, hit.role, hit.body
        from public.sommelier_conversations c
        left join lateral (
          select m.role, coalesce(m.content, m.answer ->> 'text') as body
            from public.sommelier_messages m
           where m.conversation_id = c.id
             and coalesce(m.content, m.answer ->> 'text') ilike v_pattern escape '\'
           order by m.seq limit 1
        ) hit on true
       where c.user_id = v_user and c.household_id = p_household_id and c.kind = 'multi'
         and (v_days is null or c.last_activity_at > now() - make_interval(days => v_days))
         and (c.title ilike v_pattern escape '\' or hit.body is not null)
       order by c.last_activity_at desc, c.id desc
       limit v_limit
    ) r;
  return jsonb_build_object('results', v_results);
end $$;

-- The person's own title: whitespace collapsed, 1 to 80 characters. From then on it is theirs ('manual') and nothing
-- derives it again. The same title again changes nothing. Returns the conversation.
create function public.sommelier_rename_conversation(p_household_id uuid, p_conversation_id uuid, p_title text)
  returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_user uuid := private.sommelier_member(p_household_id);
  v_title text := btrim(regexp_replace(coalesce(p_title, ''), '\s+', ' ', 'g'));
  c public.sommelier_conversations;
begin
  if char_length(v_title) not between 1 and 80 then
    raise exception 'invalid_arguments' using errcode = '22023';
  end if;
  update public.sommelier_conversations k
     set title = v_title, title_source = 'manual'
   where k.id = p_conversation_id and k.user_id = v_user and k.household_id = p_household_id and k.kind = 'multi'
     and private.sommelier_multi_alive(k.household_id, k.user_id, k.last_activity_at)
  returning k.* into c;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  return private.sommelier_conversation_json(c);
end $$;

-- Pinned or not. Pinning what is pinned keeps its place among the pinned. Returns the conversation.
create function public.sommelier_pin_conversation(p_household_id uuid, p_conversation_id uuid, p_pinned boolean)
  returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_user uuid := private.sommelier_member(p_household_id);
  c public.sommelier_conversations;
begin
  if p_pinned is null then
    raise exception 'invalid_arguments' using errcode = '22023';
  end if;
  update public.sommelier_conversations k
     set pinned_at = case when p_pinned then coalesce(k.pinned_at, now()) end
   where k.id = p_conversation_id and k.user_id = v_user and k.household_id = p_household_id and k.kind = 'multi'
     and private.sommelier_multi_alive(k.household_id, k.user_id, k.last_activity_at)
  returning k.* into c;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  return private.sommelier_conversation_json(c);
end $$;

-- Deletes one of the person's own conversations with its messages. Nothing is returned and nothing is raised when
-- there was nothing to delete: a second call, or a guessed id, learns nothing. Ratings stay (0046: they hold no words).
create function public.sommelier_delete_conversation(p_conversation_id uuid)
  returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then
    raise exception 'not_signed_in' using errcode = '42501';
  end if;
  delete from public.sommelier_conversations k
   where k.id = p_conversation_id and k.user_id = v_user and k.kind = 'multi';
end $$;

-- Deletes every conversation the person has in this household: the history and, if there still is one, the
-- conversation of before it. Returns how many went.
create function public.sommelier_delete_all_conversations(p_household_id uuid)
  returns integer language plpgsql volatile security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_count integer;
begin
  if v_user is null then
    raise exception 'not_signed_in' using errcode = '42501';
  end if;
  if p_household_id is null then
    raise exception 'invalid_arguments' using errcode = '22023';
  end if;
  -- After any question of theirs that is being stored right now, so none of it is left behind.
  perform pg_advisory_xact_lock(hashtextextended('sommelier:' || v_user::text, 0));
  with gone as (
    delete from public.sommelier_conversations k
     where k.user_id = v_user and k.household_id = p_household_id
    returning 1
  )
  select count(*)::int into v_count from gone;
  return v_count;
end $$;

-- The person's own functions: no client role may run them (the server reaches them only through the calls below).
revoke all on function
  public.sommelier_list_conversations(uuid, integer, boolean, timestamptz, uuid),
  public.sommelier_get_conversation(uuid, uuid, integer, integer),
  public.sommelier_search_conversations(uuid, text, integer),
  public.sommelier_find_exchange(uuid, uuid),
  public.sommelier_rename_conversation(uuid, uuid, text),
  public.sommelier_pin_conversation(uuid, uuid, boolean),
  public.sommelier_delete_conversation(uuid),
  public.sommelier_delete_all_conversations(uuid)
  from public, anon, authenticated, service_role;

-- The server's calls, as the person (service role only). p_actor is the server's verified session subject, never a
-- client value; private.act_as (20261227000077) makes auth.uid() name them for the rest of this transaction, and
-- each runs the function above unchanged: the same checks and the same answers.
create function public.sommelier_list_conversations_as_user(
  p_actor uuid, p_household_id uuid, p_limit integer default 30,
  p_after_pinned boolean default null, p_after_activity timestamptz default null, p_after_id uuid default null
) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
begin
  perform private.act_as(p_actor);
  return public.sommelier_list_conversations(p_household_id, p_limit, p_after_pinned, p_after_activity, p_after_id);
end $$;

create function public.sommelier_get_conversation_as_user(
  p_actor uuid, p_household_id uuid, p_conversation_id uuid, p_skip integer default null, p_limit integer default 20
) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
begin
  perform private.act_as(p_actor);
  return public.sommelier_get_conversation(p_household_id, p_conversation_id, p_skip, p_limit);
end $$;

create function public.sommelier_search_conversations_as_user(
  p_actor uuid, p_household_id uuid, p_query text, p_limit integer default 20
) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
begin
  perform private.act_as(p_actor);
  return public.sommelier_search_conversations(p_household_id, p_query, p_limit);
end $$;

create function public.sommelier_find_exchange_as_user(p_actor uuid, p_household_id uuid, p_question_id uuid)
  returns jsonb language plpgsql volatile security definer set search_path = '' as $$
begin
  perform private.act_as(p_actor);
  return public.sommelier_find_exchange(p_household_id, p_question_id);
end $$;

create function public.sommelier_rename_conversation_as_user(
  p_actor uuid, p_household_id uuid, p_conversation_id uuid, p_title text
) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
begin
  perform private.act_as(p_actor);
  return public.sommelier_rename_conversation(p_household_id, p_conversation_id, p_title);
end $$;

create function public.sommelier_pin_conversation_as_user(
  p_actor uuid, p_household_id uuid, p_conversation_id uuid, p_pinned boolean
) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
begin
  perform private.act_as(p_actor);
  return public.sommelier_pin_conversation(p_household_id, p_conversation_id, p_pinned);
end $$;

create function public.sommelier_delete_conversation_as_user(p_actor uuid, p_conversation_id uuid)
  returns void language plpgsql volatile security definer set search_path = '' as $$
begin
  perform private.act_as(p_actor);
  perform public.sommelier_delete_conversation(p_conversation_id);
end $$;

create function public.sommelier_delete_all_conversations_as_user(p_actor uuid, p_household_id uuid)
  returns integer language plpgsql volatile security definer set search_path = '' as $$
begin
  perform private.act_as(p_actor);
  return public.sommelier_delete_all_conversations(p_household_id);
end $$;

revoke all on function
  public.sommelier_list_conversations_as_user(uuid, uuid, integer, boolean, timestamptz, uuid),
  public.sommelier_get_conversation_as_user(uuid, uuid, uuid, integer, integer),
  public.sommelier_search_conversations_as_user(uuid, uuid, text, integer),
  public.sommelier_find_exchange_as_user(uuid, uuid, uuid),
  public.sommelier_rename_conversation_as_user(uuid, uuid, uuid, text),
  public.sommelier_pin_conversation_as_user(uuid, uuid, uuid, boolean),
  public.sommelier_delete_conversation_as_user(uuid, uuid),
  public.sommelier_delete_all_conversations_as_user(uuid, uuid)
  from public, anon, authenticated;
grant execute on function
  public.sommelier_list_conversations_as_user(uuid, uuid, integer, boolean, timestamptz, uuid),
  public.sommelier_get_conversation_as_user(uuid, uuid, uuid, integer, integer),
  public.sommelier_search_conversations_as_user(uuid, uuid, text, integer),
  public.sommelier_find_exchange_as_user(uuid, uuid, uuid),
  public.sommelier_rename_conversation_as_user(uuid, uuid, uuid, text),
  public.sommelier_pin_conversation_as_user(uuid, uuid, uuid, boolean),
  public.sommelier_delete_conversation_as_user(uuid, uuid),
  public.sommelier_delete_all_conversations_as_user(uuid, uuid)
  to service_role;

-- ---- 8. Rating an answer: as before, and in the history ------------------------------------------------------------
-- Identical to 0046 but for which conversations are alive: a 'single' one by 0046's rule, a 'multi' one by its own.
create or replace function public.sommelier_set_feedback(p_message_id uuid, p_rating text default null)
  returns text language plpgsql volatile security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  m record;
begin
  if v_user is null then
    raise exception 'not_signed_in' using errcode = '42501';
  end if;
  if p_message_id is null or (p_rating is not null and p_rating not in ('positive', 'negative')) then
    raise exception 'invalid_arguments' using errcode = '22023';
  end if;

  select a.conversation_id, a.model, a.question_kind, a.answer ->> 'source' as source into m
    from public.sommelier_messages a
    join public.sommelier_conversations c on c.id = a.conversation_id and c.user_id = a.user_id
   where a.id = p_message_id and a.user_id = v_user and a.role = 'assistant'
     and ((c.kind = 'single' and private.sommelier_alive(c.household_id, c.user_id, c.last_activity_at))
       or (c.kind = 'multi' and private.sommelier_multi_alive(c.household_id, c.user_id, c.last_activity_at)));
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;

  if p_rating is null then
    delete from public.sommelier_feedback f where f.user_id = v_user and f.message_id = p_message_id;
    return null;
  end if;

  insert into public.sommelier_feedback as f
      (user_id, message_id, conversation_id, rating, model, question_kind, answer_source)
    values (v_user, p_message_id, m.conversation_id, p_rating, m.model, m.question_kind,
            case when m.source in ('ai', 'basic') then m.source end)
    on conflict (user_id, message_id) do update
      set rating = excluded.rating, updated_at = now()
      where f.rating is distinct from excluded.rating;
  return p_rating;
end $$;

-- ---- 9. Retention: the hourly clean-up knows both kinds ----------------------------------------------------------
-- 'single': unused for 7 days or its person left the household, as before. 'multi': past its person's retention, or
-- its person left the household. The pg_cron job of 0046 calls this function by name and is not changed.
create or replace function public.sommelier_purge_expired() returns integer
  language plpgsql volatile security invoker set search_path = '' as $$
declare
  -- Read once: the retention is one setting today, not one per conversation.
  v_days integer := private.sommelier_retention_days(null);
  v_n integer;
  v_total integer := 0;
begin
  -- 'single': at most one row per person, judged as before.
  delete from public.sommelier_conversations c
   where c.kind = 'single' and not private.sommelier_alive(c.household_id, c.user_id, c.last_activity_at);
  get diagnostics v_n = row_count;
  v_total := v_total + v_n;

  -- 'multi', past its retention: by the index on when it was last used, not row by row. The same boundary as
  -- private.sommelier_multi_alive (alive while used later than now minus the days).
  if v_days is not null then
    delete from public.sommelier_conversations c
     where c.kind = 'multi' and c.last_activity_at <= now() - make_interval(days => v_days);
    get diagnostics v_n = row_count;
    v_total := v_total + v_n;
  end if;

  -- 'multi', its person left the household.
  delete from public.sommelier_conversations c
   where c.kind = 'multi'
     and not exists (select 1 from public.household_members m
                      where m.household_id = c.household_id and m.user_id = c.user_id);
  get diagnostics v_n = row_count;
  return v_total + v_n;
end $$;

-- ---- 10. App budgets: the history's two -------------------------------------------------------------------------
-- The budgets exactly as 20261230000080 leaves them (uploads 500, scans 200 an hour; the rest as 20261220000070), and
-- two for the history: searching it, and renaming, pinning and deleting in it. Keep in sync with LIMITS in
-- apps/web/src/server/ratelimit/service.ts (a unit test compares LIMITS with the last migration that defines this
-- function). The app live before this migration never names the new buckets.
create or replace function private.app_rate_limits()
  returns table (bucket text, budget integer, window_seconds integer)
  language sql immutable set search_path = '' as $$
  values ('events', 120, 60), ('uploads', 500, 3600), ('chat', 60, 3600),
         ('sommelier_engine', 300, 3600), ('export', 10, 3600), ('scans', 200, 3600),
         ('insights', 40, 3600), ('valuations', 30, 3600), ('import', 6, 3600),
         ('purchase_check', 120, 3600), ('feedback', 10, 3600), ('catalog_search', 600, 3600),
         ('sommelier_search', 600, 3600), ('sommelier_history', 300, 3600)
$$;
revoke all on function private.app_rate_limits() from public, anon, authenticated, service_role;
