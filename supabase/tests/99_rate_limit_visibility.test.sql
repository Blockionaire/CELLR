-- Migration 0080: budgets that fit digitising a cellar, a refusal that can say when to go on, and admins can see how
-- much of each limit is used. Everything here is the server's (service role); sessions and anon reach none of it.
begin;
do $$
declare ok boolean; i int; s int; r record;
begin
  perform test.mk_users(2);

  -- ---- the budgets of 0070, two raised ---------------------------------------------------------------------------
  perform test.su();
  perform test.rec('uploads: 500 an hour, scans: 200 an hour by default, profiles still 40',
    (select budget from private.app_rate_limits() where bucket = 'uploads') = 500
    and (select budget from private.app_rate_limits() where bucket = 'scans') = 200
    and (select budget from private.app_rate_limits() where bucket = 'insights') = 40
    and (select bool_and(window_seconds = 3600) from private.app_rate_limits()
          where bucket in ('uploads', 'scans', 'insights')));
  -- 0084 (the sommelier's history) adds four buckets of its own after these; its test checks the whole list.
  perform test.rec('every other budget is unchanged',
    (select count(*) from private.app_rate_limits()
      where bucket not in ('sommelier_read', 'sommelier_search', 'sommelier_keep', 'sommelier_history')) = 12
    and (select budget from private.app_rate_limits() where bucket = 'events') = 120
    and (select window_seconds from private.app_rate_limits() where bucket = 'events') = 60
    and (select budget from private.app_rate_limits() where bucket = 'import') = 6);
  perform test.as_user(1);
  perform test.rec('a session still cannot read the budgets',
    test.denied($q$select * from private.app_rate_limits()$q$));
  perform test.as_service();
  ok := true;
  for i in 1..500 loop ok := ok and public.consume_app_rate_limit(test.uid(1), 'uploads'); end loop;
  perform test.rec('the server spends 500 uploads an hour, then refuses',
    ok and public.consume_app_rate_limit(test.uid(1), 'uploads') = false);
  perform test.rec('a refused upload says when to go on: within the window',
    public.app_rate_limit_retry_after(test.uid(1), 'uploads') between 1 and 3600);
  perform test.su();
  delete from private.rate_events where user_id = test.uid(1);

  -- ---- app_rate_limit_retry_after: the person's own events of one budget ------------------------------------------
  perform test.as_service();
  perform test.rec('nothing counted: you can go on now (0)',
    public.app_rate_limit_retry_after(test.uid(1), 'scans', 3) = 0);
  ok := true;
  for i in 1..3 loop ok := ok and public.consume_app_rate_limit(test.uid(1), 'scans', 3); end loop;
  perform test.rec('limit reached', ok and public.consume_app_rate_limit(test.uid(1), 'scans', 3) = false);
  s := public.app_rate_limit_retry_after(test.uid(1), 'scans', 3);
  perform test.rec('after a limit, the wait is at most the window and more than zero', s between 1 and 3600);

  -- the oldest event decides: 50 minutes ago means about 10 minutes to wait (one transaction: all three calls
  -- carry the same now(), so all three are moved)
  perform test.su();
  update private.rate_events set at = now() - interval '50 minutes'
   where user_id = test.uid(1) and bucket = 'app:scans';
  perform test.as_service();
  s := public.app_rate_limit_retry_after(test.uid(1), 'scans', 3);
  perform test.rec('the wait is counted from the oldest call in the window', s between 595 and 600);
  perform test.rec('under the limit you can go on now', public.app_rate_limit_retry_after(test.uid(1), 'scans', 4) = 0);

  -- more counted than a smaller allowance now allows: the wait lasts until enough calls have left, not just the oldest
  perform test.su();
  update private.rate_events set at = now() - interval '20 minutes'
   where user_id = test.uid(1) and bucket = 'app:scans'
     and id <> (select min(id) from private.rate_events where user_id = test.uid(1) and bucket = 'app:scans');
  perform test.as_service();
  s := public.app_rate_limit_retry_after(test.uid(1), 'scans', 2);
  perform test.rec('with 3 counted and an allowance of 2, the second oldest decides (about 40 minutes)', s between 2395 and 2400);
  s := public.app_rate_limit_retry_after(test.uid(1), 'scans', 3);
  perform test.rec('with an allowance of 3, the oldest decides (about 10 minutes)', s between 595 and 600);
  perform test.rec('without an allowance the default of 200 applies: you can go on now',
    public.app_rate_limit_retry_after(test.uid(1), 'scans') = 0);
  perform test.rec('buckets are separate', public.app_rate_limit_retry_after(test.uid(1), 'uploads') = 0);
  perform test.rec('another person''s use is never counted', public.app_rate_limit_retry_after(test.uid(2), 'scans', 3) = 0);

  -- the same argument rules as consume_app_rate_limit: budgets and windows are the database's, not the caller's
  perform test.rec('unknown, malformed and internal buckets are refused',
    test.denied(format('select public.app_rate_limit_retry_after(%L, %L)', test.uid(1), 'unknown'))
    and test.denied(format('select public.app_rate_limit_retry_after(%L, %L)', test.uid(1), 'Bad Bucket'))
    and test.denied(format('select public.app_rate_limit_retry_after(%L, %L)', test.uid(1), 'friend_request')));
  perform test.rec('a person is required',
    test.denied($q$select public.app_rate_limit_retry_after(null, 'scans')$q$));
  perform test.rec('an allowance is only for scans, from 1 to 500',
    test.denied(format('select public.app_rate_limit_retry_after(%L, %L, 3)', test.uid(1), 'uploads'))
    and test.denied(format('select public.app_rate_limit_retry_after(%L, %L, 0)', test.uid(1), 'scans'))
    and test.denied(format('select public.app_rate_limit_retry_after(%L, %L, 501)', test.uid(1), 'scans')));

  perform test.as_user(1);
  perform test.rec('a session cannot ask when to retry, not even for itself',
    test.denied(format('select public.app_rate_limit_retry_after(%L, %L, 3)', test.uid(1), 'scans')));
  perform test.rec('a session cannot read the admin usage',
    test.denied($q$select * from public.admin_rate_limit_usage(3600)$q$));
  perform test.as_anon();
  perform test.rec('anon cannot ask when to retry',
    test.denied(format('select public.app_rate_limit_retry_after(%L, %L, 3)', test.uid(1), 'scans')));
  perform test.rec('anon cannot read the admin usage', test.denied($q$select * from public.admin_rate_limit_usage(3600)$q$));

  -- ---- admin_rate_limit_usage: counts per bucket, for the server only ---------------------------------------------
  perform test.as_service();
  perform public.consume_app_rate_limit(test.uid(2), 'scans', 10);
  select * into r from public.admin_rate_limit_usage(3600) where bucket = 'app:scans';
  perform test.rec('usage counts calls, people and the busiest person in the window',
    r.calls = 4 and r.people = 2 and r.busiest = 3);
  select * into r from public.admin_rate_limit_usage(60) where bucket = 'app:scans';
  perform test.rec('events outside the window are not counted', r.calls = 1 and r.people = 1 and r.busiest = 1);
  perform test.rec('the service rejects an absurd window',
    test.denied($q$select * from public.admin_rate_limit_usage(0)$q$)
    and test.denied($q$select * from public.admin_rate_limit_usage(86401)$q$)
    and test.denied($q$select * from public.admin_rate_limit_usage(null)$q$));

  perform test.su();
  perform test.rec('nothing was written by asking',
    (select count(*) from private.rate_events where bucket = 'app:scans') = 4);
end $$;
rollback;
