-- Migration 0064: a refusal can say when to try again, and admins can see how much of each limit is used.
begin;
do $$
declare ok boolean; i int; s int; r record;
begin
  perform test.mk_users(2);

  -- ---- rate_limit_retry_after: the caller's own events only ------------------------------------------
  perform test.as_user(1);
  perform test.rec('nothing counted: you can go on now (0)', public.rate_limit_retry_after('scans', 3, 3600) = 0);
  ok := true;
  for i in 1..3 loop ok := ok and public.consume_rate_limit('scans', 3, 3600); end loop;
  perform test.rec('limit reached', ok and public.consume_rate_limit('scans', 3, 3600) = false);
  s := public.rate_limit_retry_after('scans', 3, 3600);
  perform test.rec('after a limit, the wait is at most the window and more than zero', s between 1 and 3600);

  -- the oldest event decides: 50 minutes ago means about 10 minutes to wait (one transaction: all three calls
  -- carry the same now(), so all three are moved)
  perform test.su();
  update private.rate_events set at = now() - interval '50 minutes'
   where user_id = test.uid(1) and bucket = 'app:scans';
  perform test.as_user(1);
  s := public.rate_limit_retry_after('scans', 3, 3600);
  perform test.rec('the wait is counted from the oldest call in the window', s between 595 and 600);
  perform test.rec('absurd limits are rejected',
    test.denied($q$select public.rate_limit_retry_after('scans', 0, 3600)$q$));
  perform test.rec('under the limit you can go on now', public.rate_limit_retry_after('scans', 4, 3600) = 0);

  -- more counted than a smaller limit now allows: the wait lasts until enough calls have left, not just the oldest
  perform test.su();
  update private.rate_events set at = now() - interval '20 minutes'
   where user_id = test.uid(1) and bucket = 'app:scans'
     and id <> (select min(id) from private.rate_events where user_id = test.uid(1) and bucket = 'app:scans');
  perform test.as_user(1);
  s := public.rate_limit_retry_after('scans', 2, 3600);
  perform test.rec('with 3 counted and a limit of 2, the second oldest decides (about 40 minutes)', s between 2395 and 2400);
  s := public.rate_limit_retry_after('scans', 3, 3600);
  perform test.rec('with a limit of 3, the oldest decides (about 10 minutes)', s between 595 and 600);
  perform test.rec('buckets are separate', public.rate_limit_retry_after('uploads', 3, 3600) = 0);

  perform test.as_user(2);
  perform test.rec('another person''s use is never visible', public.rate_limit_retry_after('scans', 3, 3600) = 0);

  perform test.as_user(1);
  perform test.rec('malformed bucket names are rejected',
    test.denied($q$select public.rate_limit_retry_after('Bad Bucket', 3, 60)$q$));
  perform test.rec('absurd windows are rejected',
    test.denied($q$select public.rate_limit_retry_after('scans', 3, 0)$q$)
    and test.denied($q$select public.rate_limit_retry_after('scans', 3, 999999)$q$));
  perform test.rec('a person cannot read the admin usage',
    test.denied($q$select * from public.admin_rate_limit_usage(3600)$q$));
  perform test.as_anon();
  perform test.rec('anon cannot ask when to retry', test.denied($q$select public.rate_limit_retry_after('scans', 3, 60)$q$));
  perform test.rec('anon cannot read the admin usage', test.denied($q$select * from public.admin_rate_limit_usage(3600)$q$));

  -- ---- admin_rate_limit_usage: counts per bucket, for the server only ---------------------------------
  perform test.as_user(2);
  perform public.consume_rate_limit('scans', 10, 3600);
  perform test.as_service();
  select * into r from public.admin_rate_limit_usage(3600) where bucket = 'app:scans';
  perform test.rec('usage counts calls, people and the busiest person in the window',
    r.calls = 4 and r.people = 2 and r.busiest = 3);
  select * into r from public.admin_rate_limit_usage(60) where bucket = 'app:scans';
  perform test.rec('events outside the window are not counted', r.calls = 1 and r.people = 1 and r.busiest = 1);
  perform test.rec('the service rejects an absurd window', test.denied($q$select * from public.admin_rate_limit_usage(0)$q$));

  perform test.su();
  perform test.rec('nothing was written by asking',
    (select count(*) from private.rate_events where bucket = 'app:scans') = 4);
end $$;
rollback;
