-- Privacy Recovery Ledger (0067): the backstop captures exactly the privacy deletions, in their own transaction, and
-- not cascades, retention or the replay; the relay's functions; who may call what. Runs on the shim and on the real
-- Supabase stack (DB_TEST_MODE=supabase), where the triggers sit on Supabase's own auth.users and storage.objects.
begin;
do $$
declare
  h1 uuid; h2 uuid; cp uuid; cw uuid; v uuid; t1 uuid; t2 uuid; rv uuid; rv2 uuid; fr uuid; ps uuid; sc uuid;
  sub uuid; a1 uuid := gen_random_uuid(); a2 uuid := gen_random_uuid(); a3 uuid := gen_random_uuid(); a4 uuid := gen_random_uuid(); n int; j jsonb; s text; joined timestamptz;
  outbox_before int; q1 uuid; q2 uuid; q3 uuid;
begin
  perform test.mk_users(5);
  perform test.as_user(1); h1 := public.create_household('One');
  perform test.as_user(2); h2 := public.create_household('Two');
  perform test.su();
  -- user 3 joins household one
  insert into public.household_members (household_id, user_id, role, joined_at)
  values (h1, test.uid(3), 'member', '2026-11-30 10:00:00.123456+00');
  insert into public.producers (name, status, origin) values ('PRL Canon', 'canonical', 'verified') returning id into cp;
  insert into public.wines (producer_id, name, wine_type, status, origin) values (cp, 'PRL Wine', 'red', 'canonical', 'verified') returning id into cw;
  insert into public.wine_vintages (wine_id, year) values (cw, 2018) returning id into v;
  insert into public.tastings (household_id, vintage_id, user_id, score) values (h1, v, test.uid(1), 8) returning id into t1;
  insert into public.tastings (household_id, vintage_id, user_id, score) values (h1, v, test.uid(3), 7) returning id into t2;
  insert into public.community_reviews (tasting_id, user_id, subject_wine_id, vintage_year, score, tasted_on)
  values (t1, test.uid(1), cw, 2018, 8, date_trunc('month', now())::date) returning id into rv;
  insert into public.community_reviews (tasting_id, user_id, subject_wine_id, vintage_year, score, tasted_on)
  values (t2, test.uid(3), cw, 2018, 7, date_trunc('month', now())::date) returning id into rv2;
  insert into public.friendships (requester, addressee, status) values (test.uid(1), test.uid(2), 'accepted') returning id into fr;
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth)
  values (test.uid(1), 'https://push.example.test/a', repeat('p', 40), repeat('a', 16)) returning id into ps;
  insert into public.sommelier_conversations (user_id, household_id) values (test.uid(1), h1) returning id into sc;
  insert into storage.buckets (id, name) values ('user-avatars', 'user-avatars'), ('bottle-art', 'bottle-art')
  on conflict do nothing;
  insert into storage.objects (bucket_id, name, created_at)
  values ('user-avatars', test.uid(1) || '/old.jpg', now() - interval '1 day'),
         ('user-avatars', test.uid(1) || '/fresh.jpg', now()),
         ('bottle-art', 'catalogue/x.png', now() - interval '1 day');
  delete from private.privacy_ledger_outbox;

  -- ---- who may see and call what ---------------------------------------------------------------------------------
  perform test.as_user(1);
  perform test.rec('prl: a person cannot read the outbox, intents, acks or state',
    test.cannot_read('select 1 from private.privacy_ledger_outbox') and test.cannot_read('select 1 from private.privacy_ledger_pending')
    and test.cannot_read('select 1 from private.privacy_ledger_ack') and test.cannot_read('select 1 from private.privacy_ledger_state'));
  perform test.rec('prl: a person cannot call the relay or write an intent',
    test.denied('select public.privacy_ledger_relay_work(10)')
    and test.denied(format('select public.privacy_ledger_pend(%L, ''account'', %L, ''user'')', a1, repeat('a', 64)))
    and test.denied('select public.privacy_ledger_status()')
    and test.denied('select public.privacy_ledger_gate(current_date, ''{}'')'));
  perform test.as_anon();
  perform test.rec('prl: anon cannot register or withdraw a deletion request',
    test.denied('select public.privacy_ledger_request_deletion(''user1@example.test'')')
    and test.denied('select public.privacy_ledger_withdraw_deletion()'));
  perform test.su();
  -- review run 14, E: what the API roles can execute, and nothing else
  select string_agg(p.proname, ',' order by p.proname) into s from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace
   where p.proname like 'privacy_ledger%' and has_function_privilege('authenticated', p.oid, 'execute');
  perform test.rec('prl: a person can execute only the deletion request, its withdrawal, their own state, the review check and the hold',
    s = 'privacy_ledger_held,privacy_ledger_my_deletion_request,privacy_ledger_my_review,privacy_ledger_request_deletion,privacy_ledger_withdraw_deletion');
  select string_agg(p.proname, ',' order by p.proname) into s from pg_proc p
   where p.proname like 'privacy_ledger%' and has_function_privilege('anon', p.oid, 'execute');
  perform test.rec('prl: anon can execute only the hold (review run 16, M-1: the gate''s fallback read)',
    s = 'privacy_ledger_held');
  perform test.rec('prl (M-1): privacy_ledger_held returns a boolean and nothing else, as its owner, with an empty search_path',
    (select pg_get_function_result(p.oid) = 'boolean' and pg_get_function_arguments(p.oid) = '' and p.prosecdef
            and not p.proretset and p.proconfig = array['search_path=""']
       from pg_proc p where p.oid = 'public.privacy_ledger_held()'::regprocedure));
  perform test.as_anon();
  perform test.rec('prl (M-1): anon reads the hold (not held)', public.privacy_ledger_held() = false);
  perform test.su();
  update private.privacy_ledger_state set held = true, held_since = now();
  perform test.as_user(1);
  perform test.rec('...and held, as a person too', public.privacy_ledger_held() = true);
  perform test.as_anon();
  perform test.rec('...while anon still cannot read the state itself',
    test.cannot_read('select 1 from private.privacy_ledger_state'));
  perform test.su();
  update private.privacy_ledger_state set held = false, held_since = null;

  -- ---- capture: the person's own deletions, in the same transaction ------------------------------------------------
  perform test.as_user(1);
  perform public.delete_community_review(rv);
  delete from public.tastings where id = t1;
  perform public.remove_friend(test.uid(2));
  delete from public.push_subscriptions where id = ps;
  delete from public.sommelier_conversations where id = sc;
  perform test.su();
  select jsonb_object_agg(kind, actor) into j from private.privacy_ledger_outbox;
  perform test.rec('prl: review, tasting, friendship, push and conversation deletions are each captured once, as a person''s',
    (select count(*) from private.privacy_ledger_outbox) = 5
    and j = '{"review":"user","tasting":"user","friendship":"user","push":"user","conversation":"user"}'::jsonb);
  perform test.rec('prl: the outbox holds the row''s id as its subject field',
    (select ref from private.privacy_ledger_outbox where kind = 'tasting') = jsonb_build_array(t1::text));

  -- leaving a household: household, user and joined_at, written canonically (UTC, microseconds)
  perform test.as_user(3);
  delete from public.household_members where household_id = h1 and user_id = test.uid(3);
  perform test.su();
  perform test.rec('prl: leaving a household is captured with its joined_at, canonical',
    (select ref from private.privacy_ledger_outbox where kind = 'household_stay')
      = jsonb_build_array(h1::text, test.uid(3)::text, '2026-11-30T10:00:00.123456Z'));

  -- ---- deletions made by other triggers (review run 14, B-2) -------------------------------------------------------
  perform test.su();
  select string_agg(c.relname || ':' || t.tgname, ',') into s
    from pg_trigger t join pg_class c on c.oid = t.tgrelid
   where not t.tgisinternal and t.tgname <> 'a_privacy_ledger_capture'
     and t.tgname < 'a_privacy_ledger_capture'
     and (t.tgtype & 2) = 0 and (t.tgtype & 64) = 0  -- AFTER triggers (not BEFORE, not INSTEAD OF)
     and t.tgrelid in (select tgrelid from pg_trigger where tgname = 'a_privacy_ledger_capture');
  perform test.rec('prl: the capture trigger fires before every other AFTER trigger of its table (name order)', s is null);

  -- A: the only member leaves; household_members_cleanup removes the household with it
  declare hs uuid; ts uuid;
  begin
    delete from private.privacy_ledger_outbox;
    perform test.as_user(5); hs := public.create_household('Solo');
    perform test.su();
    insert into public.tastings (household_id, vintage_id, user_id, score) values (hs, v, test.uid(5), 8) returning id into ts;
    delete from private.privacy_ledger_outbox;
    perform test.as_user(5);
    delete from public.household_members where household_id = hs and user_id = test.uid(5);
    perform test.su();
    perform test.rec('prl (A): the sole member leaving is captured, and so is the household the cleanup removed',
      not exists (select 1 from public.households where id = hs)
      and (select string_agg(kind || ':' || actor, ',' order by kind) from private.privacy_ledger_outbox)
          = 'household:user,household_stay:user'
      and (select ref from private.privacy_ledger_outbox where kind = 'household') = jsonb_build_array(hs::text));
  end;

  -- R1, R2: a published review released by its tasting's own trigger (score cleared, vintage moved)
  declare tr uuid; rr uuid; v2 uuid;
  begin
    perform test.su();
    insert into public.wine_vintages (wine_id, year) values (cw, 2016) returning id into v2;
    insert into public.tastings (household_id, vintage_id, user_id, score, note) values (h1, v, test.uid(1), 6, 'n') returning id into tr;
    insert into public.community_reviews (tasting_id, user_id, subject_wine_id, vintage_year, score, body, tasted_on)
    values (tr, test.uid(1), cw, 2017, 6, 'words', date_trunc('month', now())::date) returning id into rr;
    delete from private.privacy_ledger_outbox;
    perform test.as_user(1);
    update public.tastings set score = null where id = tr;
    perform test.su();
    perform test.rec('prl (R1): clearing a tasting''s score removes its published review, and that is captured',
      not exists (select 1 from public.community_reviews where id = rr)
      and (select string_agg(kind || ':' || actor || ':' || (ref ->> 0), ',') from private.privacy_ledger_outbox)
          = 'review:user:' || rr);
    update public.tastings set score = 6 where id = tr;
    insert into public.community_reviews (tasting_id, user_id, subject_wine_id, vintage_year, score, body, tasted_on)
    values (tr, test.uid(1), cw, 2015, 6, 'words', date_trunc('month', now())::date) returning id into rr;
    delete from private.privacy_ledger_outbox;
    -- (a person cannot move a tasting; merging wines does, as the database)
    update public.tastings set vintage_id = v2 where id = tr;
    perform test.rec('prl (R2): moving a tasting to another vintage removes its published review, and that is captured',
      not exists (select 1 from public.community_reviews where id = rr)
      and (select string_agg(kind || ':' || (ref ->> 0), ',') from private.privacy_ledger_outbox) = 'review:' || rr);

    -- a tasting deleted by the person takes its published review: both captured (the app writes both intents)
    insert into public.community_reviews (tasting_id, user_id, subject_wine_id, vintage_year, score, body, tasted_on)
    values (tr, test.uid(1), cw, 2014, 6, 'words', date_trunc('month', now())::date) returning id into rr;
    delete from private.privacy_ledger_outbox;
    perform test.as_user(1);
    delete from public.tastings where id = tr;
    perform test.su();
    perform test.rec('prl: a deleted tasting and the published review it released are both captured',
      (select string_agg(kind, ',' order by kind) from private.privacy_ledger_outbox) = 'review,tasting');
  end;
  delete from private.privacy_ledger_outbox;

  -- a moderator's removal and an author clearing a moderated review are updates; hiding is not a removal
  delete from private.privacy_ledger_outbox;
  perform test.as_service();
  perform public.admin_moderate_community_review(rv2, 'hide', 'test', 'system');
  perform test.su();
  perform test.rec('prl: hiding a review is not captured', (select count(*) from private.privacy_ledger_outbox) = 0);
  perform test.as_service();
  perform public.admin_moderate_community_review(rv2, 'remove', 'test', 'system');
  perform test.su();
  perform test.rec('prl: a moderator''s removal is captured, as the service role''s',
    (select count(*) from private.privacy_ledger_outbox where kind = 'review' and actor = 'service') = 1);

  -- files: only personal buckets; an upload removed within minutes is marked young
  delete from private.privacy_ledger_outbox;
  set local storage.allow_delete_query = 'true';
  delete from storage.objects where bucket_id in ('user-avatars', 'bottle-art');
  set local storage.allow_delete_query = 'false';
  perform test.rec('prl: a file in a personal bucket is captured, a catalogue picture is not',
    (select count(*) from private.privacy_ledger_outbox where kind = 'file') = 2
    and not exists (select 1 from private.privacy_ledger_outbox where ref ->> 0 = 'bottle-art'));
  perform test.rec('prl: an upload removed within ten minutes is marked young',
    (select bool_and(young = (ref ->> 1 like '%/fresh.jpg')) from private.privacy_ledger_outbox where kind = 'file'));

  -- ---- not captured: cascades, retention, the replay ----------------------------------------------------------------
  delete from private.privacy_ledger_outbox;
  -- household two has a tasting with a published review, a member and a conversation: deleting it captures the
  -- household only (the review its tasting releases on the way is a cascade of the household too)
  insert into public.tastings (household_id, vintage_id, user_id, score) values (h2, v, test.uid(2), 6) returning id into t2;
  insert into public.community_reviews (tasting_id, user_id, subject_wine_id, vintage_year, score, body, tasted_on)
  values (t2, test.uid(2), cw, 2013, 6, 'words', date_trunc('month', now())::date) returning id into rv2;
  insert into public.sommelier_conversations (user_id, household_id) values (test.uid(2), h2);
  perform test.as_user(2);
  delete from public.households where id = h2;
  perform test.su();
  perform test.rec('prl: deleting a household captures the household, not what went with it (cascades)',
    (select count(*) from private.privacy_ledger_outbox) = 1
    and (select kind from private.privacy_ledger_outbox) = 'household'
    and not exists (select 1 from public.community_reviews where id = rv2));

  delete from private.privacy_ledger_outbox;
  insert into public.friendships (requester, addressee, status) values (test.uid(4), test.uid(5), 'accepted');
  delete from auth.users where id = test.uid(4);
  perform test.rec('prl: deleting an account captures the account only, as the database''s own (no API role)',
    (select count(*) from private.privacy_ledger_outbox) = 1
    and (select kind || ':' || actor from private.privacy_ledger_outbox) = 'account:system');

  delete from private.privacy_ledger_outbox;
  insert into public.sommelier_conversations (user_id, household_id, last_activity_at)
  values (test.uid(1), h1, now() - interval '30 days');
  perform public.sommelier_purge_expired();
  perform test.rec('prl: a conversation retention removes (no longer alive) is not captured',
    (select count(*) from private.privacy_ledger_outbox) = 0
    and not exists (select 1 from public.sommelier_conversations where user_id = test.uid(1)));

  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth)
  values (test.uid(1), 'https://push.example.test/b', repeat('p', 40), repeat('a', 16));
  perform set_config('application_name', 'pg_cron', true);
  delete from public.push_subscriptions where user_id = test.uid(1);
  perform set_config('application_name', '', true);
  perform test.rec('prl: a deletion by a pg_cron job is not captured', (select count(*) from private.privacy_ledger_outbox) = 0);

  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth)
  values (test.uid(1), 'https://push.example.test/c', repeat('p', 40), repeat('a', 16));
  perform set_config('cellr.privacy_replay', 'on', true);
  delete from public.push_subscriptions where user_id = test.uid(1);
  perform set_config('cellr.privacy_replay', '', true);
  perform test.rec('prl: the restore''s replay is not captured', (select count(*) from private.privacy_ledger_outbox) = 0);

  -- a delete rolled back leaves nothing in the outbox (same transaction)
  begin
    delete from public.household_members where household_id = h1 and user_id = test.uid(1);
    raise exception 'undo';
  exception when raise_exception then null;
  end;
  perform test.rec('prl: a deletion that is rolled back leaves no outbox row', (select count(*) from private.privacy_ledger_outbox) = 0);

  -- ---- the relay ------------------------------------------------------------------------------------------------
  perform test.as_service();
  perform public.privacy_ledger_pend(a1, 'tasting', repeat('a', 64), 'user');
  perform public.privacy_ledger_pend(a2, 'friendship', repeat('b', 64), 'user');
  perform test.su();
  insert into private.privacy_ledger_outbox (kind, ref, actor) values ('tasting', '["x"]', 'user'), ('push', '["y"]', 'service');
  perform test.as_service();
  j := public.privacy_ledger_relay_work(50);
  perform test.rec('prl: relay work lists the open outbox rows and intents',
    jsonb_array_length(j -> 'outbox') = 2 and jsonb_array_length(j -> 'pending') = 2);
  j := public.privacy_ledger_relay_assign(jsonb_build_array(
         jsonb_build_object('id', (j -> 'outbox' -> 0 ->> 'id')::bigint, 'actionId', a1, 'origin', 'app'),
         jsonb_build_object('id', (j -> 'outbox' -> 1 ->> 'id')::bigint, 'actionId', null, 'origin', 'system')));
  perform test.rec('prl: a matched row gets a commit ack; a row of its own gets an intent and a commit',
    jsonb_array_length(j) = 3
    and (select count(*) from jsonb_array_elements(j) e where e ->> 'actionId' = a1::text and e ->> 'phase' = 'commit') = 1);
  perform test.su();
  select min(id) into n from private.privacy_ledger_outbox where action_id = a1;
  perform test.as_service();
  perform test.rec('prl: assigning twice changes nothing (two relays agree)',
    jsonb_array_length(public.privacy_ledger_relay_assign(jsonb_build_array(
      jsonb_build_object('id', n, 'actionId', gen_random_uuid(), 'origin', 'backstop')))) = 3);
  perform test.su();
  perform test.rec('...the first action stays', (select count(*) from private.privacy_ledger_outbox where action_id = a1) = 1);
  perform test.as_service();
  perform test.rec('prl: a day with unsent records cannot be sealed', public.privacy_ledger_seal_ready(current_date) = false);
  perform public.privacy_ledger_shipped(j);
  perform test.rec('prl: once sent, it can', public.privacy_ledger_seal_ready(current_date));
  perform test.rec('prl: the gate counts acknowledged commits per day and names the acknowledged ones',
    (public.privacy_ledger_gate(current_date - 1, array[a1, a2]) -> 'days' ->> (current_date::text))::int = 2
    and public.privacy_ledger_gate(current_date - 1, array[a1, a2]) -> 'acked' = jsonb_build_array(a1));
  perform test.su();
  update private.privacy_ledger_pending set created_at = now() - interval '1 hour' where action_id = a2;
  perform test.as_service();
  j := public.privacy_ledger_relay_timeouts(15);
  perform test.rec('prl: an intent whose deletion never came is closed as failed after the timeout',
    jsonb_array_length(j) = 1 and j -> 0 ->> 'actionId' = a2::text and j -> 0 ->> 'phase' = 'failure');
  -- ADR §2.10: no failure while a deletion of the same kind, written after the intent, is still unrelayed (it may be
  -- this action's own: a confirmed action must never become a failure record)
  perform public.privacy_ledger_pend(a3, 'review', repeat('c', 64), 'user');
  perform public.privacy_ledger_pend(a4, 'conversation', repeat('d', 64), 'user');
  perform test.su();
  update private.privacy_ledger_pending set created_at = now() - interval '1 hour' where action_id in (a3, a4);
  insert into private.privacy_ledger_outbox (kind, ref, actor) values ('review', '["r"]', 'user');
  insert into private.privacy_ledger_outbox (kind, ref, actor, created_at)
  values ('conversation', '["s"]', 'user', now() - interval '2 hours');
  perform test.as_service();
  perform public.privacy_ledger_relay_timeouts(15);
  perform test.su();
  perform test.rec('prl (§2.10): an intent with an unrelayed deletion of its kind after it is not failed',
    (select closed_at is null from private.privacy_ledger_pending where action_id = a3)
    and not exists (select 1 from private.privacy_ledger_ack where action_id = a3));
  perform test.rec('...an unrelayed row older than the intent does not hold it open',
    (select closed_at is not null from private.privacy_ledger_pending where action_id = a4)
    and exists (select 1 from private.privacy_ledger_ack where action_id = a4 and phase = 'failure'));
  select id into n from private.privacy_ledger_outbox where kind = 'review' and action_id is null;
  perform test.as_service();
  perform public.privacy_ledger_relay_assign(jsonb_build_array(jsonb_build_object('id', n, 'actionId', a3, 'origin', 'app')));
  perform public.privacy_ledger_relay_timeouts(15);
  perform test.su();
  perform test.rec('...the next pass matches it: a commit, never a failure',
    exists (select 1 from private.privacy_ledger_ack where action_id = a3 and phase = 'commit')
    and not exists (select 1 from private.privacy_ledger_ack where action_id = a3 and phase = 'failure'));
  delete from private.privacy_ledger_outbox where kind = 'conversation' and action_id is null;
  perform test.as_service();
  perform test.su();
  perform test.rec('prl: the status is numbers and booleans only (fits a health detail)',
    private.health_detail_ok(public.privacy_ledger_status()));
  perform test.as_service();
  perform test.rec('...and the service role reads it', (public.privacy_ledger_status() ->> 'pendingOpen') is not null);

  -- ---- the deferred deletion request ----------------------------------------------------------------------------
  perform test.as_user(1);
  perform test.rec('prl (M-3): a deletion request needs the person''s own address, checked in the database',
    test.error_of('select public.privacy_ledger_request_deletion(''user2@example.test'')') like '22023:%'
    and test.error_of('select public.privacy_ledger_request_deletion(null)') like '22023:%'
    and test.error_of('select public.privacy_ledger_request_deletion()') like '42883:%'
    and public.privacy_ledger_my_deletion_request() is null);
  perform public.privacy_ledger_request_deletion(' USER1@example.test ');
  perform public.privacy_ledger_request_deletion('user1@example.test');
  perform test.rec('prl: a person registers a deletion request, once',
    test.val('select public.privacy_ledger_my_deletion_request()') = 'waiting');
  perform test.as_user(2);
  perform test.rec('...and sees only their own', public.privacy_ledger_my_deletion_request() is null);
  perform test.as_service();
  perform test.rec('prl: the relay finds it due, and the push jobs see who waits',
    public.privacy_ledger_deferred_due(5) = array[test.uid(1)] and test.uid(1) = any (public.privacy_ledger_deferred_users()));
  perform public.privacy_ledger_deferred_attempt(test.uid(1), false);
  perform test.rec('...not again within ten minutes', public.privacy_ledger_deferred_due(5) = '{}');
  perform public.privacy_ledger_deferred_attempt(test.uid(1), true);
  perform test.as_user(1);
  perform test.rec('prl (M-3): registering again does not turn a blocked request back into a waiting one',
    test.val('select public.privacy_ledger_request_deletion(''user1@example.test'')') = 'blocked'
    and test.val('select public.privacy_ledger_my_deletion_request()') = 'blocked');
  perform test.as_user(2);
  perform test.rec('prl: withdrawing is the person''s own: someone else''s stays',
    public.privacy_ledger_withdraw_deletion() = false);
  perform test.as_user(1);
  perform test.rec('prl: the person withdraws their request',
    public.privacy_ledger_withdraw_deletion() and test.val('select public.privacy_ledger_my_deletion_request()') is null);
  perform test.as_service();
  perform test.rec('...and nothing is due any more', public.privacy_ledger_deferred_due(5) = '{}'
    and not (test.uid(1) = any (public.privacy_ledger_deferred_users())));

  -- ---- my review (M-4): resolved as the person before anything is written to the ledger --------------------------
  declare mine uuid; tm uuid;
  begin
    perform test.su();
    insert into public.tastings (household_id, vintage_id, user_id, score) values (h1, v, test.uid(1), 5) returning id into tm;
    insert into public.community_reviews (tasting_id, user_id, subject_wine_id, vintage_year, score, body, tasted_on)
    values (tm, test.uid(1), cw, 2012, 5, 'mine', date_trunc('month', now())::date) returning id into mine;
    perform test.as_user(1);
    perform test.rec('prl (M-4): my published review is mine', public.privacy_ledger_my_review(mine));
    perform test.as_user(2);
    perform test.rec('...and not someone else''s (nor an id that does not exist)',
      not public.privacy_ledger_my_review(mine) and not public.privacy_ledger_my_review(gen_random_uuid()));
  end;

  -- ---- the gate's heartbeat (M-2) --------------------------------------------------------------------------------
  perform test.as_service();
  perform test.rec('prl (M-2): a database never verified open has no heartbeat',
    public.privacy_ledger_gate(current_date, '{}') -> 'verifiedAgeSec' = 'null'::jsonb);
  perform public.privacy_ledger_gate_verified();
  perform test.rec('prl (M-2): a verified gate leaves a heartbeat, measured by the database',
    (public.privacy_ledger_gate(current_date, '{}') ->> 'verifiedAgeSec')::int between 0 and 5);
  perform test.su();
  update private.privacy_ledger_state set verified_open_at = now() - interval '30 minutes';
  perform test.as_service();
  perform public.privacy_ledger_gate_verified();
  perform test.rec('...at most once an hour',
    (public.privacy_ledger_gate(current_date, '{}') ->> 'verifiedAgeSec')::int >= 1799);
  perform test.su();
  update private.privacy_ledger_state set verified_open_at = now() - interval '3 days', held = true, held_since = now();
  perform test.as_service();
  perform public.privacy_ledger_gate_verified();
  perform test.rec('...never on a held database (a restore keeps the heartbeat of its restore point)',
    (public.privacy_ledger_gate(current_date, '{}') ->> 'verifiedAgeSec')::int > 2 * 86400);
  perform test.su();
  update private.privacy_ledger_state set held = false, held_since = null, verified_open_at = null;

  -- ---- the purge (M-1) ---------------------------------------------------------------------------------------------
  perform test.su();
  delete from private.privacy_ledger_outbox;
  delete from private.privacy_ledger_ack;
  insert into private.privacy_ledger_outbox (kind, ref, actor, created_at, done_at)
  values ('tasting', jsonb_build_array(gen_random_uuid()::text), 'system', now() - interval '3 days', null),
         ('tasting', jsonb_build_array(gen_random_uuid()::text), 'system', now() - interval '3 days', now() - interval '3 days'),
         ('tasting', jsonb_build_array(gen_random_uuid()::text), 'system', now() - interval '1 day', null);
  update private.privacy_ledger_state set verified_open_at = now() - interval '2 hours';
  perform public.privacy_ledger_purge();
  perform test.rec('prl (M-1): while the ledger is in use the purge keeps every row the relay has not taken',
    (select count(*) from private.privacy_ledger_outbox) = 2
    and not exists (select 1 from private.privacy_ledger_outbox where done_at is not null));
  update private.privacy_ledger_state set verified_open_at = null;
  insert into private.privacy_ledger_ack (action_id, phase, day) values (gen_random_uuid(), 'commit', current_date);
  perform public.privacy_ledger_purge();
  perform test.rec('...also when only a recent ack says it is in use',
    (select count(*) from private.privacy_ledger_outbox) = 2);
  delete from private.privacy_ledger_ack;
  perform public.privacy_ledger_purge();
  perform test.rec('prl: while the ledger is not in use (off) unrelayed rows go after two days (no ids kept)',
    (select count(*) from private.privacy_ledger_outbox) = 1);
  perform test.as_service();
  perform test.rec('prl (M-1): the service role cannot run the purge (it is pg_cron''s, as its owner)',
    test.error_of('select public.privacy_ledger_purge()') like '42501:%');
  perform test.as_user(1);
  perform test.rec('...nor can a person', test.error_of('select public.privacy_ledger_purge()') like '42501:%');

  -- ---- Shared Racks applied after 0067 (B-3): Health fails instead of missing departures in silence ---------------
  perform test.su();
  if to_regclass('private.shared_rack_members') is null then
    create table private.shared_rack_members (rack_id uuid, user_id uuid, status text, joined_at timestamptz);
    perform test.as_service();
    perform test.rec('prl (B-3): Shared Racks'' tables without the capture trigger: the status says so',
      (public.privacy_ledger_status() ->> 'srUncaptured')::boolean);
    perform test.su();
    create trigger a_privacy_ledger_capture after delete or update of status on private.shared_rack_members
      for each row execute function private.privacy_ledger_capture('rack_stay');
    perform test.as_service();
    perform test.rec('...and with it, it does not', not (public.privacy_ledger_status() ->> 'srUncaptured')::boolean);
  else
    perform test.as_service();
    perform test.rec('prl (B-3): with Shared Racks applied first, its tables carry the capture trigger',
      not (public.privacy_ledger_status() ->> 'srUncaptured')::boolean);
  end if;

  -- ---- the owner's override for a long ledger outage (review run 15, MA-1) -----------------------------------------
  perform test.su();
  perform test.rec('prl (MA-1): no API role may run the override (the owner runs it in the SQL editor)',
    not has_function_privilege('anon', 'private.privacy_ledger_override(timestamptz, text)', 'execute')
    and not has_function_privilege('authenticated', 'private.privacy_ledger_override(timestamptz, text)', 'execute')
    and not has_function_privilege('service_role', 'private.privacy_ledger_override(timestamptz, text)', 'execute'));
  perform test.as_service();
  perform test.rec('...the service role is refused',
    test.error_of('select private.privacy_ledger_override(now() + interval ''1 day'', ''ledger_outage'')') like '42501:%');
  perform test.as_user(1);
  perform test.rec('...and so is a person',
    test.error_of('select private.privacy_ledger_override(now() + interval ''1 day'', ''ledger_outage'')') like '42501:%');
  perform test.su();
  perform test.rec('prl (MA-1): the override ends within 7 days',
    test.error_of('select private.privacy_ledger_override(now() + interval ''8 days'', ''ledger_outage'')') like '22023:%'
    and test.error_of('select private.privacy_ledger_override(now() - interval ''1 hour'', ''ledger_outage'')') like '22023:%');
  perform test.rec('...for a reason code only (no free text that could name someone)',
    test.error_of('select private.privacy_ledger_override(now() + interval ''1 day'', ''asked by a user'')') like '22023:%'
    and test.error_of('select private.privacy_ledger_override(now() + interval ''1 day'', null)') like '22023:%');
  perform test.rec('...and a refused call changes and audits nothing',
    (select override_until is null from private.privacy_ledger_state)
    and not exists (select 1 from private.privacy_ledger_audit));
  perform test.as_service();
  perform test.rec('prl (MA-1): no override: the gate and the status say so',
    not (public.privacy_ledger_gate(current_date, '{}') ->> 'overrideActive')::boolean
    and not (public.privacy_ledger_status() ->> 'overrideActive')::boolean);
  perform test.su();
  perform private.privacy_ledger_override(now() + interval '1 day', 'ledger_outage');
  perform test.rec('prl (MA-1): the owner sets it: until, and why, audited',
    (select override_until > now() and override_reason = 'ledger_outage' from private.privacy_ledger_state)
    and (select count(*) from private.privacy_ledger_audit where event = 'override_set' and reason = 'ledger_outage' and until > now()) = 1);
  perform test.as_service();
  perform test.rec('...the gate (which opens an unreadable ledger in degraded mode) and Health (an aggregate) see it',
    (public.privacy_ledger_gate(current_date, '{}') ->> 'overrideActive')::boolean
    and (public.privacy_ledger_status() ->> 'overrideActive')::boolean);
  perform test.su();
  perform private.privacy_ledger_override(null, 'ledger_outage');
  perform test.rec('prl (MA-1): cleared, and audited',
    (select override_until is null and override_reason is null from private.privacy_ledger_state)
    and exists (select 1 from private.privacy_ledger_audit where event = 'override_cleared' and until is null));
  perform test.as_service();
  perform test.rec('...the gate sees it gone', not (public.privacy_ledger_gate(current_date, '{}') ->> 'overrideActive')::boolean);
  perform test.su();
  update private.privacy_ledger_state set override_until = now() - interval '1 minute', override_reason = 'switch_on';
  perform test.as_service();
  perform test.rec('...and an override that ran out is not active',
    not (public.privacy_ledger_gate(current_date, '{}') ->> 'overrideActive')::boolean);
  perform test.su();
  update private.privacy_ledger_state set override_until = null, override_reason = null;
  delete from private.privacy_ledger_audit;

  -- ---- catalogue consent (review run 15, MA-2) ----------------------------------------------------------------------
  perform test.su();
  insert into auth.users (id, email) values (test.uid(7), 'user7@example.test');
  delete from private.privacy_ledger_outbox;
  update public.profiles set catalog_contribute = true where id = test.uid(7);
  perform test.rec('prl (MA-2): saying yes (from no choice) is not recorded',
    not exists (select 1 from private.privacy_ledger_outbox));
  insert into public.catalog_scan_signals (kind, user_id, signal) values ('ai', test.uid(7), 'accepted');
  perform test.as_user(7);
  update public.profiles set catalog_contribute = false where id = test.uid(7);
  perform test.su();
  perform test.rec('prl (MA-2): a person withdraws their consent: recorded as theirs (consent_off, their id), and their signals are forgotten',
    (select count(*) from private.privacy_ledger_outbox) = 1
    and exists (select 1 from private.privacy_ledger_outbox
                 where kind = 'consent_off' and ref = jsonb_build_array(test.uid(7)::text) and actor = 'user')
    and not exists (select 1 from public.catalog_scan_signals where user_id = test.uid(7)));
  perform test.as_user(7);
  update public.profiles set catalog_contribute = true where id = test.uid(7);
  perform test.su();
  perform test.rec('prl (MA-2): undone before the relay took it: only the newest choice waits (consent_on)',
    (select count(*) from private.privacy_ledger_outbox) = 1
    and exists (select 1 from private.privacy_ledger_outbox where kind = 'consent_on' and ref ->> 0 = test.uid(7)::text));
  update private.privacy_ledger_outbox set action_id = gen_random_uuid(), origin = 'system', done_at = now();
  update public.profiles set catalog_contribute = false where id = test.uid(7);
  perform test.rec('...a choice the relay already took is kept (the ledger orders them by day); the dashboard is ''system''',
    (select count(*) from private.privacy_ledger_outbox) = 2
    and exists (select 1 from private.privacy_ledger_outbox where kind = 'consent_off' and actor = 'system' and action_id is null));
  update public.profiles set catalog_contribute = null where id = test.uid(7);
  perform test.rec('prl (MA-2): from no to no choice is the withdrawal undone too',
    exists (select 1 from private.privacy_ledger_outbox where kind = 'consent_on' and action_id is null)
    and not exists (select 1 from private.privacy_ledger_outbox where kind = 'consent_off' and action_id is null));
  delete from private.privacy_ledger_outbox;
  perform set_config('cellr.privacy_replay', 'on', true);
  update public.profiles set catalog_contribute = false where id = test.uid(7);
  perform set_config('cellr.privacy_replay', '', true);
  update public.profiles set display_name = 'Seven' where id = test.uid(7);
  perform test.rec('prl (MA-2): the replay''s own setting, and other profile changes, are not recorded',
    not exists (select 1 from private.privacy_ledger_outbox));
  perform test.rec('prl (MA-2): the capture trigger on profiles fires before the forget triggers',
    (select array_agg(tgname order by tgname) from pg_trigger
      where tgrelid = 'public.profiles'::regclass and tgname in ('a_privacy_ledger_capture', 'profiles_catalog_forget'))
    = array['a_privacy_ledger_capture', 'profiles_catalog_forget']::name[]);

  -- ---- the Shared Racks capture triggers, pinned (review run 16) -----------------------------------------------------
  -- 0066 (Shared Racks foundation branch) carries an idempotent copy of 0067's two CREATE TRIGGER statements (for the
  -- order 0067 before 0066): whichever created them, their table, timing, events, columns and function are these.
  perform test.su();
  if to_regclass('private.shared_rack_privacy_requests') is not null then
    perform test.rec('prl: the Shared Racks capture triggers are exactly 0067''s (table, AFTER, events, columns, function, argument)',
      (select array_agg(pg_get_triggerdef(g.oid) order by c.relname) from pg_trigger g join pg_class c on c.oid = g.tgrelid
        where g.tgname = 'a_privacy_ledger_capture'
          and g.tgrelid in ('private.shared_rack_members'::regclass, 'private.shared_rack_privacy_requests'::regclass))
      = array[
          'CREATE TRIGGER a_privacy_ledger_capture AFTER DELETE OR UPDATE OF status ON private.shared_rack_members FOR EACH ROW EXECUTE FUNCTION private.privacy_ledger_capture(''rack_stay'')',
          'CREATE TRIGGER a_privacy_ledger_capture AFTER UPDATE OF status ON private.shared_rack_privacy_requests FOR EACH ROW EXECUTE FUNCTION private.privacy_ledger_capture(''request'')']
      and (select bool_and(g.tgenabled = 'O') from pg_trigger g where g.tgname = 'a_privacy_ledger_capture'
             and g.tgrelid in ('private.shared_rack_members'::regclass, 'private.shared_rack_privacy_requests'::regclass)));
  end if;

  -- ---- Shared Racks requests: only an EXECUTED decision is captured (round 5) --------------------------------------
  -- a grant; never a refusal, an admin's closing, or the system's closing of an expired hold
  perform test.su();
  if to_regclass('private.shared_rack_privacy_requests') is not null then
    insert into auth.users (id, email) values (test.uid(8), 'user8@example.test');
    delete from private.privacy_ledger_outbox;
    q1 := private.shared_rack_request_open(test.uid(8), 'erasure', null, now(), test.admin_id());
    q2 := private.shared_rack_request_open(test.uid(8), 'objection', null, now(), test.admin_id());
    q3 := private.shared_rack_request_open(test.uid(8), 'access', null, now() - interval '40 days', test.admin_id());
    perform test.decide(q1, true);
    perform test.rec('prl (round 5): a granted request is captured, once',
      (select count(*) from private.privacy_ledger_outbox where kind = 'request' and ref = jsonb_build_array(q1::text)) = 1);
    perform test.close(q1);
    perform test.decide(q2, false);
    perform test.rec('...an admin''s closing and a refusal are not',
      (select count(*) from private.privacy_ledger_outbox where kind = 'request') = 1);
    perform test.decide(q3, true);
    delete from private.privacy_ledger_outbox;
    set local session_replication_role = replica;
    update private.shared_rack_privacy_requests set decided_at = now() - interval '31 days' where id = q3;
    set local session_replication_role = origin;
    perform private.shared_rack_retention();
    perform test.rec('...nor the system''s closing of an expired hold (closed_reason expired)',
      (select status = 'closed' and closed_reason = 'expired' from private.shared_rack_privacy_requests where id = q3)
      and not exists (select 1 from private.privacy_ledger_outbox where kind = 'request'));
    q2 := private.shared_rack_request_open(test.uid(8), 'restriction', null, now(), test.admin_id());
    set local cellr.privacy_replay = 'on';
    perform test.decide(q2, true);
    set local cellr.privacy_replay = 'off';
    perform test.rec('...nor a grant the restore replays (cellr.privacy_replay)',
      (select status from private.shared_rack_privacy_requests where id = q2) = 'granted'
      and not exists (select 1 from private.privacy_ledger_outbox where kind = 'request'));
  end if;

  -- ---- the restore's steps (BACKUP-RECOVERY §7.6, round 5): what the audit table accepts ----------------------------
  perform test.su();
  perform test.rec('prl (round 5): the ledger apply can never be recorded as skipped',
    test.error_of($q$insert into private.privacy_ledger_audit (event, reason, step, restore_point)
                    values ('step_skipped', 'old_project_unavailable', 'ledger_apply', now())$q$) like '23514:%');
  perform test.rec('...a step names its restore point',
    test.error_of($q$insert into private.privacy_ledger_audit (event, reason, step) values ('step_done', 'restore', 'sr_replay')$q$) like '23514:%');
  perform test.rec('...a skip needs a reason code, and only a skip has one',
    test.error_of($q$insert into private.privacy_ledger_audit (event, reason, step, restore_point)
                    values ('step_skipped', 'restore', 'sr_replay', now())$q$) like '23514:%'
    and test.error_of($q$insert into private.privacy_ledger_audit (event, reason, step, restore_point)
                    values ('step_done', 'no_storage_backup', 'storage_restore', now())$q$) like '23514:%');
  perform test.rec('...counts are numbers only (never an id or a name)',
    test.error_of($q$insert into private.privacy_ledger_audit (event, reason, step, restore_point, counts)
                    values ('step_done', 'restore', 'sr_replay', now(), '{"who": "someone"}')$q$) like '23514:%');
  -- review run 18 (M-1): the Storage step's evidence is four named keys with short plain values, on that step only
  perform test.rec('...the Storage step''s evidence: named keys and plain values only, and on that step only',
    test.error_of($q$insert into private.privacy_ledger_audit (event, reason, step, restore_point, evidence)
                    values ('step_done', 'restore', 'storage_restore', now(), '{"who": "someone"}')$q$) like '23514:%'
    and test.error_of($q$insert into private.privacy_ledger_audit (event, reason, step, restore_point, evidence)
                    values ('step_done', 'restore', 'storage_restore', now(), '{"projectRef": "a b@c"}')$q$) like '23514:%'
    and test.error_of($q$insert into private.privacy_ledger_audit (event, reason, step, restore_point, evidence)
                    values ('step_done', 'restore', 'storage_restore', now(), '{"backupId": 7}')$q$) like '23514:%'
    and test.error_of($q$insert into private.privacy_ledger_audit (event, reason, step, restore_point, evidence)
                    values ('step_done', 'restore', 'sr_replay', now(), '{"backupId": "2026-12-01T03-00-00Z"}')$q$) like '23514:%'
    and test.error_of($q$insert into private.privacy_ledger_audit (event, reason, restore_point, evidence)
                    values ('held', 'restore', now(), '{"backupId": "2026-12-01T03-00-00Z"}')$q$) like '23514:%'
    and test.error_of($q$insert into private.privacy_ledger_audit (event, reason, step, restore_point, evidence)
                    values ('step_skipped', 'no_storage_backup', 'storage_restore', now(), '{"projectRef": "x"}')$q$) like '23514:%'
    -- review run 20 (n-2): the Storage step carries its four keys only, never an approval or a hold's flag
    and test.error_of($q$insert into private.privacy_ledger_audit (event, reason, step, restore_point, evidence)
                    values ('step_done', 'restore', 'storage_restore', now(), '{"approvedBy": "k1:00ff"}')$q$) like '23514:%'
    and test.error_of($q$insert into private.privacy_ledger_audit (event, reason, step, restore_point, evidence)
                    values ('step_done', 'restore', 'storage_restore', now(), '{"urlCheck": "unchecked"}')$q$) like '23514:%'
    and test.error_of($q$insert into private.privacy_ledger_audit (event, reason, step, restore_point, evidence)
                    values ('step_skipped', 'no_storage_backup', 'storage_restore', now(), '{"urlCheck": "unchecked"}')$q$) like '23514:%'
    and test.error_of($q$insert into private.privacy_ledger_audit (event, reason, step, restore_point, evidence)
                    values ('step_done', 'restore', 'storage_restore', now(),
                            '{"projectRef": "abcdefghijklmnopqrst", "backupId": "2026-12-01T03-00-00Z",
                              "reportAt": "2026-12-01T04:00:00.000Z", "exclusionsSha256": "00ff"}')$q$) = '');
  perform test.rec('...a hold names its target project; an unverifiable skip carries the owner''s approval (an HMAC)',
    test.error_of($q$insert into private.privacy_ledger_audit (event, reason, restore_point, evidence)
                    values ('held', 'restore', now(), '{"projectRef": "abcdefghijklmnopqrst"}')$q$) = ''
    and test.error_of($q$insert into private.privacy_ledger_audit (event, reason, restore_point, evidence)
                    values ('held', 'restore', now(),
                            '{"projectRef": "abcdefghijklmnopqrst", "urlCheck": "unchecked"}')$q$) = ''
    and test.error_of($q$insert into private.privacy_ledger_audit (event, reason, step, restore_point, evidence)
                    values ('step_skipped', 'no_storage_backup', 'storage_restore', now(),
                            '{"approvedBy": "k1:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"}')$q$) = '');
  delete from private.privacy_ledger_audit where step = 'storage_restore' or (event = 'held' and evidence is not null);
  insert into private.privacy_ledger_audit (event, reason, step, restore_point, counts, objects_digest)
  values ('step_done', 'restore', 'sr_replay', now(), '{"3a": 2, "total": 2}', private.privacy_ledger_objects_digest());
  perform test.rec('...and a step with counts and the stored files'' digest is recorded',
    (select count(*) from private.privacy_ledger_audit where step = 'sr_replay' and objects_digest ~ '^[0-9a-f]{32}$') = 1);
  perform test.rec('prl (round 5): no API role may compute the stored files'' digest',
    not has_function_privilege('service_role', 'private.privacy_ledger_objects_digest()', 'execute')
    and not has_function_privilege('authenticated', 'private.privacy_ledger_objects_digest()', 'execute')
    and not has_function_privilege('anon', 'private.privacy_ledger_objects_digest()', 'execute'));

  -- ---- the hold ---------------------------------------------------------------------------------------------------
  perform test.su();
  perform test.rec('prl: a fresh database is not held', (select held from private.privacy_ledger_state) = false);
  perform test.rec('prl: the hold needs a time', test.denied('update private.privacy_ledger_state set held = true'));
end $$;
rollback;
