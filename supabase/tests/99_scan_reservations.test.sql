-- Migration 0097: the hourly scan budget is reserved atomically and a failed reading's reservation is given back.
-- Only the server (service role) reaches either function. Real concurrency (many sessions at once, one place left)
-- is in scripts/db-scan-reservation-concurrency.sh.
begin;
do $$
declare ok boolean; i int; e1 bigint; e2 bigint; e3 bigint; other bigint; held bigint[];
begin
  perform test.mk_users(2);

  -- ---- who may call them ------------------------------------------------------------------------------------------
  perform test.as_user(1);
  perform test.rec('a session cannot reserve', test.denied(
    format('select public.reserve_app_rate_limit(%L, %L, 3)', test.uid(1), 'scans')));
  perform test.rec('a session cannot give one back', test.denied(
    format('select public.release_app_rate_limit(%L, 1)', test.uid(1))));
  perform test.as_anon();
  perform test.rec('a visitor can do neither', test.denied(
    format('select public.reserve_app_rate_limit(%L, %L, 3)', test.uid(1), 'scans'))
    and test.denied(format('select public.release_app_rate_limit(%L, 1)', test.uid(1))));

  -- ---- reserving: the same budget as consume_app_rate_limit, and its id -------------------------------------------
  perform test.as_service();
  e1 := public.reserve_app_rate_limit(test.uid(1), 'scans', 3);
  e2 := public.reserve_app_rate_limit(test.uid(1), 'scans', 3);
  perform test.rec('each reservation answers the id of the event it counted', e1 is not null and e2 is not null and e1 <> e2);
  perform test.rec('a reservation and plain consumption share one budget',
    public.consume_app_rate_limit(test.uid(1), 'scans', 3));
  perform test.rec('with the budget spent: null, nothing counted',
    public.reserve_app_rate_limit(test.uid(1), 'scans', 3) is null
    and public.consume_app_rate_limit(test.uid(1), 'scans', 3) = false);
  perform test.rec('only the scans budget can be reserved',
    test.denied(format('select public.reserve_app_rate_limit(%L, %L)', test.uid(1), 'uploads'))
    and test.denied(format('select public.reserve_app_rate_limit(%L, %L)', test.uid(1), 'chat')));
  perform test.rec('an allowance outside 1-500 or no person is refused',
    test.denied(format('select public.reserve_app_rate_limit(%L, %L, 0)', test.uid(1), 'scans'))
    and test.denied(format('select public.reserve_app_rate_limit(%L, %L, 501)', test.uid(1), 'scans'))
    and test.denied($q$select public.reserve_app_rate_limit(null, 'scans', 3)$q$));

  -- ---- one place left: one reservation, the next is refused -------------------------------------------------------
  perform test.su();
  delete from private.rate_events where user_id = test.uid(1);
  perform test.as_service();
  ok := true;
  for i in 1..2 loop ok := ok and public.consume_app_rate_limit(test.uid(1), 'scans', 3); end loop;
  e3 := public.reserve_app_rate_limit(test.uid(1), 'scans', 3);
  perform test.rec('with one place left exactly one reservation is made',
    ok and e3 is not null and public.reserve_app_rate_limit(test.uid(1), 'scans', 3) is null);

  -- ---- giving back: own, app:scans, once, recent -----------------------------------------------------------------
  perform test.rec('someone else cannot give it back', public.release_app_rate_limit(test.uid(2), e3) = false);
  perform test.rec('the owner gives it back once', public.release_app_rate_limit(test.uid(1), e3));
  perform test.rec('and only once', public.release_app_rate_limit(test.uid(1), e3) = false);
  perform test.rec('the place given back can be used again',
    public.reserve_app_rate_limit(test.uid(1), 'scans', 3) is not null);

  perform test.su();
  insert into private.rate_events (user_id, bucket) values (test.uid(1), 'app:uploads') returning id into other;
  perform test.as_service();
  ok := public.release_app_rate_limit(test.uid(1), other);
  perform test.su();
  perform test.rec('an event of another budget is never given back',
    ok = false and exists (select 1 from private.rate_events where id = other));

  perform test.su();
  delete from private.rate_events where user_id = test.uid(1) and bucket = 'app:scans';
  insert into private.rate_events (user_id, bucket, at) values (test.uid(1), 'app:scans', now() - interval '121 seconds')
    returning id into other;
  perform test.as_service();
  ok := public.release_app_rate_limit(test.uid(1), other);
  perform test.su();
  perform test.rec('a reservation older than two minutes is not given back (expired)',
    ok = false and exists (select 1 from private.rate_events where id = other));
  perform test.as_service();
  perform test.rec('an unknown event or no person changes nothing',
    public.release_app_rate_limit(test.uid(1), -1) = false
    and test.denied('select public.release_app_rate_limit(null, 1)'));

  -- ---- at most 20 give-backs per person in any hour; above that a failed scan simply counts ----------------------
  perform test.su();
  delete from private.rate_events where user_id in (test.uid(1), test.uid(2));
  perform test.as_service();
  held := array[]::bigint[];
  for i in 1..22 loop held := held || public.reserve_app_rate_limit(test.uid(1), 'scans', 50); end loop;
  ok := true;
  for i in 1..19 loop ok := ok and public.release_app_rate_limit(test.uid(1), held[i]); end loop;
  perform test.rec('19 give-backs in an hour are all taken', ok);
  perform test.rec('the 20th is taken too', public.release_app_rate_limit(test.uid(1), held[20]));
  ok := public.release_app_rate_limit(test.uid(1), held[21]);
  perform test.su();
  perform test.rec('the 21st is not: its place stays counted',
    ok = false and exists (select 1 from private.rate_events where id = held[21]));
  perform test.rec('each give-back is remembered once, outside the scan budget',
    (select count(*) from private.rate_events where user_id = test.uid(1) and bucket = 'scan_giveback') = 20
    and (select count(*) from private.rate_events where user_id = test.uid(1) and bucket = 'app:scans') = 2);
  perform test.as_service();
  e1 := public.reserve_app_rate_limit(test.uid(2), 'scans', 50);
  perform test.rec('another person has a ceiling of their own', public.release_app_rate_limit(test.uid(2), e1));
  perform test.su();
  update private.rate_events set at = now() - interval '3601 seconds'
   where user_id = test.uid(1) and bucket = 'scan_giveback';
  perform test.as_service();
  ok := public.release_app_rate_limit(test.uid(1), held[22]);
  perform test.su();
  perform test.rec('an hour later a give-back is taken again, and the old ones are forgotten',
    ok and (select count(*) from private.rate_events where user_id = test.uid(1) and bucket = 'scan_giveback') = 1);

  perform test.su();
  perform test.rec('the budgets themselves are unchanged',
    (select budget from private.app_rate_limits() where bucket = 'scans') = 200
    and (select budget from private.app_rate_limits() where bucket = 'uploads') = 500);
end $$;
rollback;
