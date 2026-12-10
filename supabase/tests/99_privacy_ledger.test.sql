-- Privacy Recovery Ledger (0067): the backstop captures exactly the privacy deletions, in their own transaction, and
-- not cascades, retention or the replay; the relay's functions; who may call what. Runs on the shim and on the real
-- Supabase stack (DB_TEST_MODE=supabase), where the triggers sit on Supabase's own auth.users and storage.objects.
begin;
do $$
declare
  h1 uuid; h2 uuid; cp uuid; cw uuid; v uuid; t1 uuid; t2 uuid; rv uuid; rv2 uuid; fr uuid; ps uuid; sc uuid;
  sub uuid; a1 uuid := gen_random_uuid(); a2 uuid := gen_random_uuid(); n int; j jsonb; s text; joined timestamptz;
  outbox_before int;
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
  perform test.rec('prl: anon cannot register a deletion request', test.denied('select public.privacy_ledger_request_deletion()'));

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
  -- household two has a tasting, a member and a conversation: deleting it captures the household only
  insert into public.tastings (household_id, vintage_id, user_id, score) values (h2, v, test.uid(2), 6);
  insert into public.sommelier_conversations (user_id, household_id) values (test.uid(2), h2);
  perform test.as_user(2);
  delete from public.households where id = h2;
  perform test.su();
  perform test.rec('prl: deleting a household captures the household, not what went with it (cascades)',
    (select count(*) from private.privacy_ledger_outbox) = 1
    and (select kind from private.privacy_ledger_outbox) = 'household');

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
  perform test.su();
  perform test.rec('prl: the status is numbers and booleans only (fits a health detail)',
    private.health_detail_ok(public.privacy_ledger_status()));
  perform test.as_service();
  perform test.rec('...and the service role reads it', (public.privacy_ledger_status() ->> 'pendingOpen') is not null);

  -- ---- the deferred deletion request ----------------------------------------------------------------------------
  perform test.as_user(1);
  perform public.privacy_ledger_request_deletion();
  perform public.privacy_ledger_request_deletion();
  perform test.rec('prl: a person registers a deletion request, once',
    test.val('select public.privacy_ledger_my_deletion_request()') = 'waiting');
  perform test.as_user(2);
  perform test.rec('...and sees only their own', public.privacy_ledger_my_deletion_request() is null);
  perform test.as_service();
  perform test.rec('prl: the relay finds it due, and the push jobs see who waits',
    public.privacy_ledger_deferred_due(5) = array[test.uid(1)] and test.uid(1) = any (public.privacy_ledger_deferred_users()));
  perform public.privacy_ledger_deferred_attempt(test.uid(1), false);
  perform test.rec('...not again within ten minutes', public.privacy_ledger_deferred_due(5) = '{}');

  -- ---- the hold ---------------------------------------------------------------------------------------------------
  perform test.su();
  perform test.rec('prl: a fresh database is not held', (select held from private.privacy_ledger_state) = false);
  perform test.rec('prl: the hold needs a time', test.denied('update private.privacy_ledger_state set held = true'));
end $$;
rollback;
