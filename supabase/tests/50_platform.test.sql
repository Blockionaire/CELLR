begin;
do $$
declare h1 uuid; h2 uuid; n bigint; ok boolean; i int;
begin
  perform test.mk_users(2);
  perform test.as_user(1); h1 := public.create_household('One');
  perform test.as_user(2); h2 := public.create_household('Two');

  -- ---- analytics: written by the server only (20261228000078), never read back by clients --------------------
  perform test.as_user(1);
  perform test.rec('a session cannot record an event directly, not even its own',
    test.denied(format('insert into public.analytics_events (household_id, name, props) values (%L, %L, %L)', h1, 'bottle_added', '{"source":"scan"}'))
    and test.denied($q$insert into public.analytics_events (name) values ('account_created')$q$));
  perform test.rec('events cannot be read back by clients', test.cannot_read('select 1 from public.analytics_events'));
  perform test.rec('user_id cannot be forged', test.denied(format('insert into public.analytics_events (user_id, name) values (%L, %L)', test.uid(2), 'x')));
  perform test.rec('cannot attribute an event to a household you are not in', test.denied(format('insert into public.analytics_events (household_id, name) values (%L, %L)', h2, 'bottle_added')));
  perform test.rec('events cannot be edited or deleted by clients', test.denied('update public.analytics_events set name = ''x''') and test.denied('delete from public.analytics_events'));
  perform test.as_service();
  perform test.rec('the server records an event for a person',
    test.affected(format('insert into public.analytics_events (user_id, household_id, name, props) values (%L, %L, %L, %L)', test.uid(1), h1, 'bottle_added', '{"source":"scan"}')) = 1
    and test.affected(format('insert into public.analytics_events (user_id, name) values (%L, %L)', test.uid(1), 'account_created')) = 1);
  perform test.rec('event names are constrained', test.denied(format('insert into public.analytics_events (user_id, name) values (%L, %L)', test.uid(1), 'Bad Name!')));
  perform test.rec('event payloads are size-bounded', test.denied(format('insert into public.analytics_events (user_id, name, props) values (%L, %L, %L::jsonb)', test.uid(1), 'x', json_build_object('k', repeat('a', 5000)))));
  perform test.su();
  perform test.rec('stored events carry the right user', (select count(*) from public.analytics_events where user_id = test.uid(1)) = 2);
  perform test.as_anon();
  perform test.rec('anon cannot record events', test.denied($q$insert into public.analytics_events (name) values ('x')$q$));

  -- ---- AI usage: written by the server, readable by its owner ----------------------------------------
  perform test.as_user(1);
  perform test.rec('clients cannot write AI usage rows', test.denied(format('insert into public.ai_usage (user_id, task, model, status) values (%L, %L, %L, %L)', test.uid(1), 'chat', 'm', 'ok')));
  perform test.as_service();
  insert into public.ai_usage (user_id, household_id, task, model, tokens_in, tokens_out, cost_micro, latency_ms, status)
    values (test.uid(1), h1, 'label_extraction', 'model-x', 1200, 150, 4200, 900, 'ok');
  perform test.rec('AI usage status is constrained', test.denied(format('insert into public.ai_usage (user_id, task, model, status) values (%L, %L, %L, %L)', test.uid(1), 'chat', 'm', 'weird')));
  perform test.as_user(1);
  perform test.rec('a user can read their own AI usage', test.count_of('select 1 from public.ai_usage') = 1);
  perform test.as_user(2);
  perform test.rec('...and nobody else''s', test.count_of('select 1 from public.ai_usage') = 0);

  -- The server supplies the session subject, and only the plan-dependent scan allowance.
  perform test.as_user(1);
  perform test.rec('the former client-chosen rate function is gone',
    to_regprocedure('public.consume_rate_limit(text,integer,integer)') is null);
  perform test.rec('only the server can spend a budget', test.denied($q$select public.consume_app_rate_limit(test.uid(1), 'chat')$q$));
  perform test.as_service();
  ok := true;
  for i in 1..3 loop ok := ok and public.consume_app_rate_limit(test.uid(1), 'scans', 3); end loop;
  perform test.rec('requests under the plan limit are allowed', ok);
  perform test.rec('the next request is refused', not public.consume_app_rate_limit(test.uid(1), 'scans', 3));
  perform test.rec('buckets are independent', public.consume_app_rate_limit(test.uid(1), 'uploads'));
  perform test.rec('limits are per user', public.consume_app_rate_limit(test.uid(2), 'scans', 3));
  perform test.rec('unknown, malformed and internal buckets are refused',
    test.denied($q$select public.consume_app_rate_limit(test.uid(1), 'unknown')$q$)
    and test.denied($q$select public.consume_app_rate_limit(test.uid(1), 'Bad Bucket')$q$)
    and test.denied($q$select public.consume_app_rate_limit(test.uid(1), 'join_household')$q$));
  perform test.rec('scan overrides are bounded and apply only to scans',
    test.denied($q$select public.consume_app_rate_limit(test.uid(1), 'scans', 501)$q$)
    and test.denied($q$select public.consume_app_rate_limit(test.uid(1), 'scans', 0)$q$)
    and test.denied($q$select public.consume_app_rate_limit(test.uid(1), 'chat', 3)$q$));
  perform test.su();
  perform test.rec('events keep their app namespace',
    (select count(*) from private.rate_events where bucket = 'join_household') = 0
    and (select count(*) from private.rate_events where bucket = 'app:scans') = 4);
  update private.rate_events set at = now() - interval '2 hours' where bucket = 'app:scans' and user_id = test.uid(1);
  insert into private.rate_events (user_id, bucket, at)
    select test.uid(1), 'app:chat', now() - interval '30 minutes' from generate_series(1,60);
  insert into private.rate_events (user_id, bucket, at)
    select test.uid(1), 'app:events', now() - interval '2 minutes' from generate_series(1,120);
  perform test.as_service();
  perform test.rec('after the window passes the user may try again', public.consume_app_rate_limit(test.uid(1), 'scans', 3));
  perform test.rec('the configured hour and minute windows are independent',
    not public.consume_app_rate_limit(test.uid(1), 'chat') and public.consume_app_rate_limit(test.uid(1), 'events'));
  perform test.as_anon();
  perform test.rec('anon cannot spend a budget',
    test.denied($q$select public.consume_app_rate_limit(test.uid(1), 'chat')$q$));
end $$;
rollback;
