-- Migration 0092: sign-in codes counted per visitor and per address, the AI budget (what deleted accounts used, and per
-- person a day, a month and a start), the counts /admin watches and the purge. One transaction: now() is the same moment throughout.
begin;
do $$
declare
  r record;
  w jsonb;
  hold jsonb;
  n int;
  v_used bigint;
  day_start timestamptz := date_trunc('day', now(), 'UTC');
  month_start timestamptz := date_trunc('month', now(), 'UTC');
  edge timestamptz;
  h1 uuid;
  h2 uuid;
  p_day bigint;
  p_month bigint;
  v_start bigint;
  before_settling text;
  said text;
  what text;
begin
  perform test.mk_users(3);

  -- ---- who may call ---------------------------------------------------------------------------------------------
  perform test.as_user(1);
  perform test.rec('a signed-in person cannot spend a sign-in budget', test.denied('select * from public.sign_in_budget(''code'', ''user1@example.test'', ''x'')'));
  perform test.rec('...nor take an AI hold for someone', test.denied(format('select public.ai_budget_hold_for(''x'', 1, null, null, %L, null, null, null)', test.uid(2))));
  perform test.rec('...nor read what /admin watches', test.denied('select public.admin_sign_up_watch()'));
  perform test.rec('...nor purge', test.denied('select public.sign_in_purge()'));
  perform test.rec('...nor settle a call', test.denied(format('select public.ai_usage_settle(%L, ''{}'')', gen_random_uuid())));
  perform test.rec('...nor read a count or a salt', test.denied('select 1 from private.sign_in_uses') and test.denied('select 1 from private.sign_in_salts'));
  perform test.as_anon();
  perform test.rec('nor can a visitor', test.denied('select * from public.sign_in_budget(''code'', ''user1@example.test'', ''x'')')
    and test.denied('select public.admin_sign_up_watch()'));
  perform test.as_service();
  perform test.rec('the service role reaches the tables only through the functions',
    test.denied('select 1 from private.sign_in_uses') and test.denied('select 1 from private.sign_in_salts'));
  perform test.rec('an unknown step or no address is refused',
    test.denied('select * from public.sign_in_budget(''other'', ''a@example.test'', ''x'')')
    and test.denied('select * from public.sign_in_budget(null, ''a@example.test'', ''x'')')
    and test.denied('select * from public.sign_in_budget(''code'', ''  '', ''x'')'));

  -- ---- nothing is counted before the clean-up has run here -----------------------------------------------------------
  perform test.su();
  delete from private.sign_in_clean_up; -- on a real stack the job may have run already
  delete from private.sign_in_uses;
  delete from private.sign_in_salts;
  perform test.as_service();
  for i in 1..12 loop select * into r from public.sign_in_budget('code', 'user1@example.test', 'v4:192.0.2.1'); end loop;
  perform test.rec('before the clean-up ran once: nobody is refused', r.allowed and r.retry_after = 0);
  perform test.rec('...a wrong call still is', test.denied('select * from public.sign_in_budget(''other'', ''a@example.test'', ''x'')'));
  perform test.su();
  perform test.rec('...and nothing is recorded, no count, no total and no salt',
    not exists (select 1 from private.sign_in_uses) and not exists (select 1 from private.sign_in_salts));
  perform test.rec('...which /admin is told', public.admin_sign_up_watch() -> 'counting' = 'false'::jsonb);
  perform test.as_service();
  perform test.rec('nobody lets it begin directly, the service role neither',
    test.denied('insert into private.sign_in_clean_up default values') and test.denied('select 1 from private.sign_in_clean_up'));
  perform public.sign_in_purge();
  perform public.sign_in_purge();
  perform test.su();
  perform test.rec('the clean-up ran: from now on it counts, however often it runs', (select count(*) from private.sign_in_clean_up) = 1
    and public.admin_sign_up_watch() -> 'counting' = 'true'::jsonb);
  perform test.as_service();

  -- ---- asking for a code ------------------------------------------------------------------------------------------
  for i in 1..5 loop select * into r from public.sign_in_budget('code', 'user1@example.test', 'v4:192.0.2.1'); end loop;
  perform test.rec('five codes for one address from one visitor in 15 minutes', r.allowed and r.retry_after = 0);
  select * into r from public.sign_in_budget('code', ' USER1@example.test ', 'v4:192.0.2.1');
  perform test.rec('the sixth is refused, however the address is written, and says when to come back',
    not r.allowed and r.retry_after between 1 and 900);
  select * into r from public.sign_in_budget('code', 'user1@example.test', 'v4:192.0.2.2');
  perform test.rec('the person themselves, somewhere else, can still ask for one', r.allowed);
  select * into r from public.sign_in_budget('check', 'user1@example.test', 'v4:192.0.2.1');
  perform test.rec('...and trying a code has a budget of its own', r.allowed);
  for i in 1..5 loop perform public.sign_in_budget('code', 'nobody@example.test', 'v4:192.0.2.1'); end loop;
  select * into r from public.sign_in_budget('code', 'nobody@example.test', 'v4:192.0.2.1');
  perform test.rec('an address without an account gets the same answers', not r.allowed);

  perform test.su();
  delete from private.sign_in_uses;
  perform test.as_service();
  for i in 1..30 loop select * into r from public.sign_in_budget('code', 'p' || i || '@example.test', 'v4:192.0.2.1'); end loop;
  perform test.rec('thirty addresses from one visitor in 15 minutes', r.allowed);
  select * into r from public.sign_in_budget('code', 'p31@example.test', 'v4:192.0.2.1');
  perform test.rec('...not one more', not r.allowed);
  perform test.su();
  n := (select count(*) from private.sign_in_uses where scope <> 'code:refused');
  perform test.as_service();
  for i in 1..200 loop select * into r from public.sign_in_budget('code', 'fresh' || i || '@example.test', 'v4:192.0.2.1'); end loop;
  perform test.su();
  perform test.rec('two hundred refused requests, each with an address of its own, make no row',
    not r.allowed and (select count(*) from private.sign_in_uses where scope <> 'code:refused') = n
    and (select count(*) from private.sign_in_uses where scope = 'code:refused') = 1
    and (select used from private.sign_in_uses where scope = 'code:refused') = 201);
  perform test.as_service();
  select * into r from public.sign_in_budget('code', 'p31@example.test', 'v4:192.0.2.9');
  perform test.rec('...while another visitor is not held up', r.allowed);
  perform test.su();
  perform test.rec('a refused request spent nothing of the address',
    (select sum(used) from private.sign_in_uses where scope = 'code:address') = 31);
  update private.sign_in_uses set used = 200 where scope = 'code:source-day';
  delete from private.sign_in_uses where scope = 'code:source';
  perform test.as_service();
  select * into r from public.sign_in_budget('code', 'q1@example.test', 'v4:192.0.2.1');
  perform test.rec('two hundred a day from one visitor, then until the UTC day is over',
    not r.allowed and r.retry_after between 1 and 86400);
  perform test.su();
  n := (select count(*) from private.sign_in_uses);
  perform test.as_service();
  for i in 1..20 loop perform public.sign_in_budget('code', 'late' || i || '@example.test', 'v4:192.0.2.1'); end loop;
  perform test.su();
  perform test.rec('...and past the day''s budget no row either', (select count(*) from private.sign_in_uses) = n);

  perform test.su();
  delete from private.sign_in_uses;
  perform test.as_service();
  for i in 1..25 loop perform public.sign_in_budget('code', 'user1@example.test', 'v4:198.51.100.' || i); end loop;
  perform test.su();
  perform test.rec('/admin sees twenty-five codes for one address in an hour, long before it is refused',
    (public.admin_sign_up_watch() ->> 'code_address_hour')::int = 25 and public.admin_sign_up_watch()::text !~ '@|[0-9a-f]{64}');
  perform test.as_service();
  for i in 26..100 loop select * into r from public.sign_in_budget('code', 'user1@example.test', 'v4:198.51.100.' || i); end loop;
  perform test.rec('a hundred codes an hour for one address, from anywhere', r.allowed);
  select * into r from public.sign_in_budget('code', 'user1@example.test', 'v4:203.0.113.1');
  perform test.rec('...not one more, within the hour', not r.allowed and r.retry_after between 1 and 3600);
  select * into r from public.sign_in_budget('code', 'user2@example.test', null);
  perform test.rec('a visitor the server cannot name: only the address counts', r.allowed);
  perform test.su();
  -- 101: the hundred, and the one the address had no room left for
  perform test.rec('...and nothing is counted for a visitor then',
    (select count(*) from private.sign_in_uses where scope = 'code:source') = 101);

  -- ---- trying a code: somebody who mistypes is not shut out ----------------------------------------------------------
  delete from private.sign_in_uses;
  perform test.as_service();
  for i in 1..10 loop select * into r from public.sign_in_budget('check', 'user1@example.test', 'v4:192.0.2.1'); end loop;
  perform test.rec('ten tries in 15 minutes', r.allowed);
  select * into r from public.sign_in_budget('check', 'user1@example.test', 'v4:192.0.2.1');
  perform test.rec('the eleventh waits, a quarter of an hour at most', not r.allowed and r.retry_after between 1 and 900);
  perform test.su();
  -- a quarter of an hour later the old window is not looked at
  update private.sign_in_uses set window_start = window_start - interval '15 minutes' where scope in ('check:pair', 'check:source');
  perform test.as_service();
  select * into r from public.sign_in_budget('check', 'user1@example.test', 'v4:192.0.2.1');
  perform test.rec('...and then it works again', r.allowed);
  for i in 1..289 loop select * into r from public.sign_in_budget('check', 'user1@example.test', 'v4:198.51.' || i / 200 || '.' || i % 200); end loop;
  perform test.rec('three hundred tries an hour for one address, from anywhere', r.allowed);
  select * into r from public.sign_in_budget('check', 'user1@example.test', 'v4:203.0.113.1');
  perform test.rec('...not one more', not r.allowed and r.retry_after between 1 and 3600);

  -- ---- nothing readable is kept --------------------------------------------------------------------------------------
  perform test.su();
  perform test.rec('no address and no visitor is stored, only a hash',
    not exists (select 1 from private.sign_in_uses where pseudonym <> '*' and pseudonym !~ '^[0-9a-f]{64}$')
    and exists (select 1 from private.sign_in_uses where pseudonym <> '*'));
  perform test.rec('...under one salt a day, not the PIN''s',
    (select count(*) from private.sign_in_salts) = 1
    and not exists (select 1 from private.sign_in_salts s join private.pin_budget_salts p on p.salt = s.salt));
  perform test.rec('totals count the allowed and the refused',
    (select used from private.sign_in_uses where scope = 'check:all') = 300
    and (select used from private.sign_in_uses where scope = 'check:refused') = 2);

  -- ---- the AI budget per person ----------------------------------------------------------------------------------------
  -- what the total counted before this test (nothing, on a fresh database)
  delete from public.ai_budget_holds;
  perform test.as_service();
  insert into public.ai_usage (user_id, task, model, status, cost_usd_micro) values (test.uid(1), 'wine_insight', 'm', 'ok', 600);
  insert into public.ai_usage (user_id, task, model, status, cost_hold_usd_micro) values (test.uid(1), 'wine_insight', 'm', 'timeout', 100);
  insert into public.ai_usage (user_id, task, model, status, cost_usd_micro, at)
    values (test.uid(1), 'wine_insight', 'm', 'ok', 5000, date_trunc('day', now(), 'UTC') - interval '1 second');
  -- 700 of today: the total has room for exactly 100 of 800, and so has the person
  perform test.rec('a time-out counts for the person at what the total books for it, no more',
    public.ai_budget_hold('wine_insight', 101, 800, null) is null
    and public.ai_budget_hold_for('wine_insight', 101, null, null, test.uid(1), 800, null, null) = '{"refused": "person-day"}'::jsonb
    and (public.ai_budget_hold_for('wine_insight', 100, 800, null, test.uid(1), 800, null, null) ->> 'hold') is not null);
  delete from public.ai_budget_holds;
  hold := public.ai_budget_hold_for('wine_insight', 200, null, null, test.uid(1), 1000, null, null);
  perform test.rec('room for one person: a hold, in their name', (hold ->> 'hold') is not null
    and (select user_id from public.ai_budget_holds where id = (hold ->> 'hold')::uuid) = test.uid(1));
  perform test.rec('used today, unknown costs and open holds count; yesterday does not',
    public.ai_budget_hold_for('wine_insight', 101, null, null, test.uid(1), 1000, null, null) = '{"refused": "person-day"}'::jsonb
    and (public.ai_budget_hold_for('wine_insight', 100, null, null, test.uid(1), 1000, null, null) ->> 'hold') is not null);
  perform test.rec('...now it is full', public.ai_budget_hold_for('wine_insight', 1, null, null, test.uid(1), 1000, null, null) = '{"refused": "person-day"}'::jsonb);
  perform test.rec('somebody else still has their own', (public.ai_budget_hold_for('wine_insight', 1000, null, null, test.uid(2), 1000, null, null) ->> 'hold') is not null);
  perform test.rec('no limit per person: only the total', (public.ai_budget_hold_for('wine_insight', 1, null, null, test.uid(1), null, null, null) ->> 'hold') is not null);
  -- spent so far today: 700 recorded and 200 + 100 + 1000 + 1 held
  perform test.rec('the total still holds inside it',
    public.ai_budget_hold_for('wine_insight', 100, 2100, null, test.uid(3), 1000, null, null) = '{"refused": "total"}'::jsonb
    and (public.ai_budget_hold_for('wine_insight', 99, 2100, null, test.uid(3), 1000, null, null) ->> 'hold') is not null);
  perform test.rec('...and for the function from before too', public.ai_budget_hold('wine_insight', 1, 2100, null) is null);
  n := (select count(*) from public.ai_budget_holds);
  perform public.ai_budget_hold_for('wine_insight', 5000, null, null, test.uid(1), 1000, null, null);
  perform test.rec('a refusal leaves no hold', (select count(*) from public.ai_budget_holds) = n);
  perform test.rec('nobody, or no amount: refused', test.denied('select public.ai_budget_hold_for(''x'', 1, null, null, null, 1, null, null)')
    and test.denied(format('select public.ai_budget_hold_for(''x'', 0, null, null, %L, 1, null, null)', test.uid(1)))
    and test.denied(format('select public.ai_budget_hold_for(''x'', 1, null, null, %L, 0, null, null)', test.uid(1))));

  -- ---- per person: the month ---------------------------------------------------------------------------------------------
  -- Today 600; before today, outside this month, 5000. Whatever the day of the month, the month's use is then 600.
  perform test.su();
  delete from public.ai_budget_holds;
  delete from public.ai_usage;
  delete from private.ai_spend_deleted;
  perform test.as_service();
  insert into public.ai_usage (user_id, task, model, status, cost_usd_micro, at) values
    (test.uid(1), 'wine_insight', 'm', 'ok', 600, now()),
    (test.uid(1), 'wine_insight', 'm', 'ok', 5000, month_start - interval '1 second');
  perform test.rec('the month of one person: this UTC month only, up to exactly the amount',
    public.ai_budget_hold_for('x', 401, null, null, test.uid(1), null, 1000, null) = '{"refused": "person-month"}'::jsonb
    and (public.ai_budget_hold_for('x', 400, null, null, test.uid(1), null, 1000, null) ->> 'hold') is not null);
  delete from public.ai_budget_holds;
  perform test.rec('day and month together: the day refuses first when only the day is full',
    public.ai_budget_hold_for('x', 101, null, null, test.uid(1), 700, 1000, null) = '{"refused": "person-day"}'::jsonb);
  perform test.rec('...and both full names the month, which takes longer',
    public.ai_budget_hold_for('x', 401, null, null, test.uid(1), 700, 1000, null) = '{"refused": "person-month"}'::jsonb);
  if day_start > month_start then
    insert into public.ai_usage (user_id, task, model, status, cost_usd_micro, at)
      values (test.uid(1), 'wine_insight', 'm', 'ok', 300, day_start - interval '1 second');
    perform test.rec('yesterday counts for the month and not for the day',
      public.ai_budget_hold_for('x', 101, null, null, test.uid(1), 1000, 1000, null) = '{"refused": "person-month"}'::jsonb
      and (public.ai_budget_hold_for('x', 100, null, null, test.uid(1), 700, 1000, null) ->> 'hold') is not null);
  else
    perform test.rec('(the first of the month: yesterday is another month)', true);
  end if;

  -- ---- per person: the start -----------------------------------------------------------------------------------------------
  perform test.su();
  delete from public.ai_budget_holds;
  delete from public.ai_usage;
  delete from private.ai_spend_deleted;
  perform test.as_service();
  -- 300 before this month and 500 today: 800 ever
  insert into public.ai_usage (user_id, task, model, status, cost_usd_micro, at) values
    (test.uid(2), 'wine_insight', 'm', 'ok', 500, now()),
    (test.uid(2), 'wine_insight', 'm', 'ok', 300, month_start - interval '1 second');
  perform test.rec('while the start lasts neither the day nor the month holds',
    (public.ai_budget_hold_for('x', 200, null, null, test.uid(2), 1, 1, 1000) ->> 'hold') is not null);
  perform test.rec('...a hold uses it up as well, and then they do',
    (public.ai_budget_hold_for('x', 1, null, null, test.uid(2), 1, null, 1000) ->> 'hold') is not null
    and public.ai_budget_hold_for('x', 1, null, null, test.uid(2), 1, null, 1000) = '{"refused": "person-day"}'::jsonb);
  delete from public.ai_budget_holds;
  perform test.rec('a call that goes past the start counts for the part beyond, for the day and for the month',
    public.ai_budget_hold_for('x', 251, null, null, test.uid(2), 50, null, 1000) = '{"refused": "person-day"}'::jsonb
    and public.ai_budget_hold_for('x', 251, null, null, test.uid(2), null, 50, 1000) = '{"refused": "person-month"}'::jsonb
    and (public.ai_budget_hold_for('x', 250, null, null, test.uid(2), 50, 50, 1000) ->> 'hold') is not null);
  delete from public.ai_budget_holds;
  -- a start of 600: 300 of it went last month, 300 today, so 200 of today is beyond it
  perform test.rec('a start used up halfway today: only the rest of today counts',
    public.ai_budget_hold_for('x', 101, null, null, test.uid(2), 300, null, 600) = '{"refused": "person-day"}'::jsonb
    and public.ai_budget_hold_for('x', 101, null, null, test.uid(2), null, 300, 600) = '{"refused": "person-month"}'::jsonb
    and (public.ai_budget_hold_for('x', 100, null, null, test.uid(2), 300, 300, 600) ->> 'hold') is not null);
  delete from public.ai_budget_holds;
  perform test.rec('a start used up before this month does not come back with the new one',
    public.ai_budget_hold_for('x', 1, null, null, test.uid(2), 500, null, 300) = '{"refused": "person-day"}'::jsonb
    and public.ai_budget_hold_for('x', 1, null, null, test.uid(2), null, 500, 300) = '{"refused": "person-month"}'::jsonb
    and (public.ai_budget_hold_for('x', 1, null, null, test.uid(2), 501, 501, 300) ->> 'hold') is not null);
  delete from public.ai_budget_holds;
  perform test.rec('the total holds for a start too',
    public.ai_budget_hold_for('x', 200, 600, null, test.uid(2), 1, 1, 1000) = '{"refused": "total"}'::jsonb);
  -- ---- a call that runs over midnight on the 1st, and usage that could not be written ----------------------------------------
  delete from public.ai_budget_holds;
  delete from public.ai_usage;
  -- the whole start of 1000, reserved a minute before the month began
  hold := public.ai_budget_hold_for('x', 1000, null, null, test.uid(2), 1, 1, 1000);
  update public.ai_budget_holds set at = month_start - interval '1 minute' where id = (hold ->> 'hold')::uuid;
  insert into public.ai_budget_holds (task, estimate_usd_micro, at) values ('nobody', 777, month_start - interval '40 days'),
    ('nobody_yet', 777, date_trunc('month', now() - interval '1 day', 'UTC'));
  perform public.ai_budget_hold_for('x', 1, null, null, test.uid(1), null, null, null);
  perform public.ai_budget_hold('x', 1, null, null);
  perform test.rec('somebody else''s request in the new month leaves the hold of a call that still runs',
    exists (select 1 from public.ai_budget_holds where id = (hold ->> 'hold')::uuid));
  perform test.rec('...and clears one that is in nobody''s name, once its month has been over for a day',
    not exists (select 1 from public.ai_budget_holds where task = 'nobody')
    and exists (select 1 from public.ai_budget_holds where task = 'nobody_yet'));
  perform test.su();
  perform test.rec('...the whole month at the same moment: nothing of January goes on the 1st of February, all of it on the 2nd',
    private.ai_holds_kept_from('2027-02-01 00:00+00') = '2027-01-01 00:00+00'
    and private.ai_holds_kept_from('2027-02-01 23:59+00') = '2027-01-01 00:00+00'
    and private.ai_holds_kept_from('2027-02-02 00:00+00') = '2027-02-01 00:00+00'
    and private.ai_holds_kept_from('2027-02-28 23:59+00') = '2027-02-01 00:00+00');
  perform test.as_service();
  perform test.rec('...so the start is not given again while it runs',
    public.ai_budget_hold_for('x', 1000, null, null, test.uid(2), 1, 1, 1000) = '{"refused": "person-month"}'::jsonb
    and public.ai_budget_hold_for('x', 2, null, null, test.uid(2), 1, null, 1000) = '{"refused": "person-day"}'::jsonb);
  insert into public.ai_usage (user_id, task, model, status, cost_usd_micro) values (test.uid(2), 'x', 'm', 'ok', 900);
  delete from public.ai_budget_holds;
  perform test.rec('...and once it is settled, in the new month, only what it really left of the start is there',
    public.ai_budget_hold_for('x', 102, null, null, test.uid(2), 1, 1, 1000) = '{"refused": "person-month"}'::jsonb
    and (public.ai_budget_hold_for('x', 101, null, null, test.uid(2), 1, 1, 1000) ->> 'hold') is not null);
  perform test.su();
  delete from public.ai_budget_holds;
  delete from public.ai_usage;
  delete from private.ai_spend_deleted;
  perform test.as_service();
  -- the provider answered, the usage was not written: months later the hold is still all there is
  hold := public.ai_budget_hold_for('x', 1000, null, null, test.uid(2), 1, 1, 1000);
  update public.ai_budget_holds set at = month_start - interval '70 days' where id = (hold ->> 'hold')::uuid;
  perform public.ai_budget_hold('x', 1, null, null);
  delete from public.ai_budget_holds where user_id is null;
  perform test.rec('usage that was never written: the start stays used, months later too',
    public.ai_budget_hold_for('x', 11, null, null, test.uid(2), 10, 10, 1000) = '{"refused": "person-month"}'::jsonb);
  perform test.rec('...but it takes nothing of this day or month, not from the person and not from the total',
    public.ai_budget_hold_for('x', 10, 9, null, test.uid(2), 10, 10, 1000) = '{"refused": "total"}'::jsonb
    and (public.ai_budget_hold_for('x', 10, 10, 10, test.uid(2), 10, 10, 1000) ->> 'hold') is not null);
  perform test.su();
  perform test.rec('...nor on /admin', (public.admin_budget_status() ->> 'holds_month')::bigint = 10);
  -- one of 70 days old, one of just now; and one in nobody's name
  insert into public.ai_budget_holds (task, estimate_usd_micro, at) values ('nobody', 5, now() - interval '2 days');
  perform test.rec('/admin counts the holds in somebody''s name that are more than a day old, of whatever month',
    (public.admin_sign_up_watch() ->> 'holds_unsettled')::int = 1);
  insert into auth.users (id, email) values (test.uid(23), 'gone23@example.test');
  insert into public.ai_budget_holds (task, estimate_usd_micro, at, user_id) values ('left', 5, month_start - interval '40 days', test.uid(23));
  delete from auth.users where id = test.uid(23);
  perform test.as_service();
  perform public.ai_budget_hold('x', 1, null, null);
  perform test.rec('an old hold of an account that is deleted goes', not exists (select 1 from public.ai_budget_holds where task = 'left'));
  delete from public.ai_budget_holds;

  -- ---- calls over midnight, of a day and of a month: neither limit is passed ------------------------------------------------
  -- Room for 100. One call takes it a minute before midnight and one after; both end after midnight.
  foreach edge in array array[day_start, month_start] loop
    what := case when edge = month_start and p_day is not null then 'month' else 'day' end;
    p_day := case when what = 'day' then 100 end;
    p_month := case when what = 'month' then 100 end;
    foreach v_start in array array[0, 1000] loop -- without a start, and with one that was used up long ago
      perform test.su();
      delete from public.ai_budget_holds; delete from public.ai_usage; delete from private.ai_spend_deleted;
      perform test.as_service();
      if v_start > 0 then
        insert into public.ai_usage (user_id, task, model, status, cost_usd_micro, at)
          values (test.uid(1), 'x', 'm', 'ok', v_start, edge - interval '40 days');
      end if;
      h1 := (public.ai_budget_hold_for('x', 100, null, null, test.uid(1), p_day, p_month, v_start) ->> 'hold')::uuid;
      update public.ai_budget_holds set at = edge - interval '1 minute' where id = h1;
      h2 := (public.ai_budget_hold_for('x', 100, null, null, test.uid(1), p_day, p_month, v_start) ->> 'hold')::uuid;
      before_settling := public.ai_budget_hold_for('x', 1, null, null, test.uid(1), p_day, p_month, v_start) ->> 'refused';
      perform public.ai_usage_settle(h2, jsonb_build_object('user_id', test.uid(1), 'task', 'x', 'model', 'm', 'status', 'ok', 'cost_usd_micro', 100));
      perform public.ai_usage_settle(h1, jsonb_build_object('user_id', test.uid(1), 'task', 'x', 'model', 'm', 'status', 'ok', 'cost_usd_micro', 100));
      perform test.rec(format('one person over midnight of a %s, a start of %s: a hundred on each side, never two hundred', what, v_start),
        h1 is not null and h2 is not null
        and (select sum(cost_usd_micro) from public.ai_usage where at >= edge) = 100
        and (select sum(cost_usd_micro) from public.ai_usage where at < edge and at > edge - interval '1 hour') = 100
        and not exists (select 1 from public.ai_budget_holds));
      perform test.rec('...and it is full before and after they are settled', before_settling = 'person-' || what
        and public.ai_budget_hold_for('x', 1, null, null, test.uid(1), p_day, p_month, v_start) ->> 'refused' = 'person-' || what);
    end loop;
    -- the total, for a call in nobody's name and one in somebody's. The one from before midnight has the name when midnight
    -- was a month's: without one it would be cleared here, long after that day; there it is settled within the day.
    perform test.su();
    delete from public.ai_budget_holds; delete from public.ai_usage; delete from private.ai_spend_deleted;
    perform test.as_service();
    if what = 'day' then h1 := public.ai_budget_hold('x', 100, p_day, p_month);
    else h1 := (public.ai_budget_hold_for('x', 100, p_day, p_month, test.uid(1), null, null, null) ->> 'hold')::uuid; end if;
    update public.ai_budget_holds set at = edge - interval '1 minute' where id = h1;
    h2 := (public.ai_budget_hold_for('x', 100, p_day, p_month, test.uid(2), null, null, null) ->> 'hold')::uuid;
    perform test.rec(format('the total over midnight of a %s: full while both run', what),
      h1 is not null and h2 is not null and public.ai_budget_hold('x', 1, p_day, p_month) is null);
    perform public.ai_usage_settle(h1, jsonb_build_object('user_id', test.uid(1), 'task', 'x', 'model', 'm', 'status', 'ok', 'cost_usd_micro', 100));
    perform test.rec('...with one settled', public.ai_budget_hold('x', 1, p_day, p_month) is null
      and (select sum(cost_usd_micro) from public.ai_usage where at >= edge) is null);
    perform public.ai_usage_settle(h2, jsonb_build_object('user_id', test.uid(2), 'task', 'x', 'model', 'm', 'status', 'ok', 'cost_usd_micro', 100));
    perform test.rec('...and with both: a hundred on each side', public.ai_budget_hold('x', 1, p_day, p_month) is null
      and (select sum(cost_usd_micro) from public.ai_usage where at >= edge) = 100
      and (select sum(cost_usd_micro) from public.ai_usage where at < edge) = 100);
  end loop;
  -- a start of 150 that the two use up together: 50 of today is beyond it, before and after
  perform test.su();
  delete from public.ai_budget_holds; delete from public.ai_usage; delete from private.ai_spend_deleted;
  perform test.as_service();
  h1 := (public.ai_budget_hold_for('x', 100, null, null, test.uid(1), 100, null, 150) ->> 'hold')::uuid;
  update public.ai_budget_holds set at = day_start - interval '1 minute' where id = h1;
  h2 := (public.ai_budget_hold_for('x', 100, null, null, test.uid(1), 100, null, 150) ->> 'hold')::uuid;
  hold := public.ai_budget_hold_for('x', 51, null, null, test.uid(1), 100, null, 150);
  perform public.ai_usage_settle(h1, jsonb_build_object('user_id', test.uid(1), 'task', 'x', 'model', 'm', 'status', 'ok', 'cost_usd_micro', 100));
  perform public.ai_usage_settle(h2, jsonb_build_object('user_id', test.uid(1), 'task', 'x', 'model', 'm', 'status', 'ok', 'cost_usd_micro', 100));
  perform test.rec('a start that is used up over midnight: the same room before and after they are settled',
    hold = '{"refused": "person-day"}'::jsonb
    and public.ai_budget_hold_for('x', 51, null, null, test.uid(1), 100, null, 150) = '{"refused": "person-day"}'::jsonb
    and (public.ai_budget_hold_for('x', 50, null, null, test.uid(1), 100, null, 150) ->> 'hold') is not null);

  -- ---- a call is settled once ------------------------------------------------------------------------------------------------
  perform test.su();
  delete from public.ai_budget_holds; delete from public.ai_usage; delete from private.ai_spend_deleted;
  perform test.as_service();
  h1 := (public.ai_budget_hold_for('x', 1000, null, null, test.uid(1), null, null, 1000) ->> 'hold')::uuid;
  w := jsonb_build_object('user_id', test.uid(1), 'household_id', null, 'task', 'x', 'model', 'm', 'status', 'ok', 'cost_usd_micro', 600,
    'tokens_in', 11, 'tokens_out', 12, 'tokens_cached_in', 3, 'web_search_calls', 2, 'latency_ms', 9, 'pricing_version', 'v1');
  -- asked first and looked at after: one statement would still see the rows from before
  said := public.ai_usage_settle(h1, w);
  perform test.rec('settling writes the usage and removes the hold',
    said = 'recorded' and not exists (select 1 from public.ai_budget_holds)
    and (select (u.user_id, u.task, u.model, u.status, u.cost_usd_micro, u.cost_hold_usd_micro, u.tokens_in, u.tokens_out, u.tokens_cached_in,
                 u.web_search_calls, u.latency_ms, u.pricing_version)
              is not distinct from (test.uid(1), 'x'::text, 'm'::text, 'ok'::text, 600::bigint, null::bigint, 11, 12, 3, 2, 9, 'v1'::text)
           from public.ai_usage u));
  said := public.ai_usage_settle(h1, w) || ' ' || public.ai_usage_settle(h1, w || '{"cost_usd_micro": 5}');
  perform test.rec('...a repeat changes nothing, whatever it says', said = 'repeated repeated'
    and (select count(*) = 1 and sum(cost_usd_micro) = 600 from public.ai_usage));
  perform test.rec('...so of a start of 1000 exactly 400 is left, not less',
    public.ai_budget_hold_for('x', 402, null, null, test.uid(1), 1, null, 1000) = '{"refused": "person-day"}'::jsonb
    and (public.ai_budget_hold_for('x', 401, null, null, test.uid(1), 1, null, 1000) ->> 'hold') is not null);
  delete from public.ai_budget_holds;
  h1 := (public.ai_budget_hold_for('x', 70, null, null, test.uid(1), null, null, null) ->> 'hold')::uuid;
  perform test.rec('a hold of somebody else: refused, with nothing changed',
    test.denied(format('select public.ai_usage_settle(%L, %L)', h1, w || jsonb_build_object('user_id', test.uid(2)))));
  perform test.rec('...and one of another task', test.denied(format('select public.ai_usage_settle(%L, %L)', h1, w || '{"task": "y"}')));
  perform test.rec('usage the table refuses: neither is changed, the hold stays',
    test.denied(format('select public.ai_usage_settle(%L, %L)', h1, w || '{"status": "nonsense"}'))
    and exists (select 1 from public.ai_budget_holds where id = h1) and (select count(*) from public.ai_usage) = 1);
  said := public.ai_usage_settle(h1, w || jsonb_build_object('cost_usd_micro', null, 'household_id', gen_random_uuid()));
  perform test.rec('...an unknown cost counts at what was held, and a household that is gone is left out', said = 'recorded'
    and (select cost_usd_micro is null and cost_hold_usd_micro = 70 and household_id is null from public.ai_usage where cost_usd_micro is null));
  -- in nobody's name: only the task is compared
  h1 := public.ai_budget_hold('x', 30, null, null);
  perform test.rec('a hold in nobody''s name: another task is refused', test.denied(format('select public.ai_usage_settle(%L, %L)', h1, w || '{"task": "y"}')));
  said := public.ai_usage_settle(h1, w || '{"cost_usd_micro": 20}');
  perform test.rec('...its own is settled', said = 'recorded' and (select count(*) from public.ai_usage) = 3 and not exists (select 1 from public.ai_budget_holds));
  -- no such hold, and it was not settled: the money is not lost, and not counted for today
  v_used := (select sum(coalesce(cost_usd_micro, cost_hold_usd_micro)) from public.ai_usage);
  h1 := gen_random_uuid();
  said := public.ai_usage_settle(h1, w || '{"cost_usd_micro": 33}') || ' ' || public.ai_usage_settle(h1, w || '{"cost_usd_micro": 33}')
    || ' ' || public.ai_usage_settle(gen_random_uuid(), w || '{"cost_usd_micro": null, "cost_hold_usd_micro": 9}');
  perform test.rec('a hold that never was, or was cleared: told apart from one that was settled', said = 'no-hold repeated no-hold');
  perform test.rec('...it counts for no person and for no day', (select count(*) from public.ai_usage) = 3
    and public.ai_budget_hold('x', 1, v_used, null) is null and public.ai_budget_hold('x', 1, v_used + 1, null) is not null);
  delete from public.ai_budget_holds;
  perform test.su();
  perform test.rec('...and /admin shows it, once, with what it cost',
    public.admin_sign_up_watch() @> '{"ai_no_hold": 2, "ai_no_hold_usd": 42}'
    and (select count(*) from private.ai_settled where task is not null) = 2);
  perform test.rec('...with a task and an amount, and nothing that says who',
    (select array_agg(a.attname::text order by a.attnum) from pg_attribute a
      where a.attrelid = 'private.ai_settled'::regclass and a.attnum > 0 and not a.attisdropped) = array['hold_id', 'settled_at', 'task', 'usd_micro']);
  perform test.as_service();
  perform test.rec('...which nobody reads or changes directly', test.denied('select 1 from private.ai_settled') and test.denied('delete from private.ai_settled'));
  perform test.rec('no hold, or nobody: refused', test.denied(format('select public.ai_usage_settle(null, %L)', w))
    and test.denied(format('select public.ai_usage_settle(%L, ''{}'')', gen_random_uuid())));
  -- the account is deleted while its call runs
  perform test.su();
  delete from public.ai_usage; delete from private.ai_spend_deleted;
  insert into auth.users (id, email) values (test.uid(24), 'gone24@example.test');
  perform test.as_service();
  h1 := (public.ai_budget_hold_for('x', 1000, null, null, test.uid(24), null, null, null) ->> 'hold')::uuid;
  perform test.su();
  delete from auth.users where id = test.uid(24);
  perform test.as_service();
  w := w || jsonb_build_object('user_id', test.uid(24));
  said := public.ai_usage_settle(h1, w);
  said := said || ' ' || public.ai_usage_settle(h1, w);
  perform test.rec('the account went while its call ran: the amount is kept without a name, once', said = 'account-gone repeated'
    and not exists (select 1 from public.ai_budget_holds) and not exists (select 1 from public.ai_usage)
    and public.ai_budget_hold('x', 401, 1000, 1000) is null and public.ai_budget_hold('x', 400, 1000, 1000) is not null);
  perform test.su();
  delete from public.ai_budget_holds; delete from private.ai_spend_deleted;
  perform test.as_service();
  -- settled, and the account deleted after it: still a repeat, not a call without a hold
  perform test.su();
  insert into auth.users (id, email) values (test.uid(25), 'gone25@example.test');
  perform test.as_service();
  h1 := (public.ai_budget_hold_for('x', 1000, null, null, test.uid(25), null, null, null) ->> 'hold')::uuid;
  w := w || jsonb_build_object('user_id', test.uid(25));
  said := public.ai_usage_settle(h1, w);
  perform test.su();
  delete from auth.users where id = test.uid(25);
  perform test.as_service();
  said := said || ' ' || public.ai_usage_settle(h1, w);
  perform test.rec('settled, and the account deleted since: a repeat still changes nothing', said = 'recorded repeated'
    and public.ai_budget_hold('x', 401, 1000, 1000) is null and public.ai_budget_hold('x', 400, 1000, 1000) is not null);
  perform test.su();
  delete from public.ai_budget_holds; delete from private.ai_spend_deleted; delete from private.ai_settled;
  perform test.as_service();
  -- user 2 as before: 500 this day and 300 before this month
  insert into public.ai_usage (user_id, task, model, status, cost_usd_micro) values (test.uid(2), 'wine_insight', 'm', 'ok', 500);

  perform test.rec('no amount below zero, and no month of zero',
    test.denied(format('select public.ai_budget_hold_for(''x'', 1, null, null, %L, 1, 1, -1)', test.uid(2)))
    and test.denied(format('select public.ai_budget_hold_for(''x'', 1, null, null, %L, 1, 0, null)', test.uid(2))));

  -- ---- the total after an account is deleted, its calls settled ------------------------------------------------------------
  perform test.su();
  insert into auth.users (id, email) values (test.uid(21), 'gone21@example.test'), (test.uid(22), 'gone22@example.test');
  delete from public.ai_budget_holds;
  delete from public.ai_usage;
  delete from private.ai_spend_deleted;
  perform test.as_service();
  -- a call from start to end: the hold, its usage, the hold given back
  hold := public.ai_budget_hold_for('wine_insight', 900, null, null, test.uid(21), 5000, 5000, null);
  insert into public.ai_usage (user_id, task, model, status, cost_usd_micro) values (test.uid(21), 'wine_insight', 'm', 'ok', 700);
  delete from public.ai_budget_holds where id = (hold ->> 'hold')::uuid;
  -- one whose cost is unknown, one that was not sent, one of another task, one of last month; and somebody who stays
  insert into public.ai_usage (user_id, task, model, status, cost_hold_usd_micro) values (test.uid(21), 'wine_insight', 'm', 'timeout', 50);
  insert into public.ai_usage (user_id, task, model, status, cost_usd_micro) values (test.uid(21), 'sommelier_chat', 'm', 'budget_exhausted', 0);
  insert into public.ai_usage (user_id, task, model, status, cost_usd_micro) values (test.uid(21), 'label_extraction', 'm', 'ok', 5);
  insert into public.ai_usage (user_id, task, model, status, cost_usd_micro, at)
    values (test.uid(21), 'wine_insight', 'm', 'ok', 4000, month_start - interval '1 second');
  insert into public.ai_usage (user_id, task, model, status, cost_usd_micro) values
    (test.uid(22), 'wine_insight', 'm', 'ok', 45), (test.uid(1), 'wine_insight', 'm', 'ok', 200);
  perform test.rec('a thousand used today, before anybody leaves',
    public.ai_budget_hold('x', 1, 1000, null) is null and public.ai_budget_hold('x', 1, null, 1000) is null);
  perform test.su();
  w := public.admin_budget_status();
  delete from auth.users where id = test.uid(21);
  perform test.rec('the account and its usage are gone', not exists (select 1 from public.ai_usage where user_id = test.uid(21)));
  perform test.as_service();
  perform test.rec('...and the day and the month still count what it had used',
    public.ai_budget_hold('x', 1, 1000, null) is null and public.ai_budget_hold('x', 1, null, 1000) is null);
  perform test.rec('...exactly, no more: one more fits a limit of one more',
    public.ai_budget_hold('x', 1, 1001, 1001) is not null);
  delete from public.ai_budget_holds;
  perform test.su();
  perform test.rec('/admin shows the same total before and after', public.admin_budget_status() = w
    and (w ->> 'recorded_day')::bigint = 1000 and (w ->> 'recorded_month')::bigint = 1000);
  perform test.rec('kept is a day, a task and an amount, of this month only, and nothing else',
    (select array_agg(a.attname::text order by a.attnum) from pg_attribute a
      where a.attrelid = 'private.ai_spend_deleted'::regclass and a.attnum > 0 and not a.attisdropped) = array['day', 'task', 'usd_micro']
    and (select jsonb_object_agg(d.day || ' ' || d.task, d.usd_micro) from private.ai_spend_deleted d) = jsonb_build_object(
      (day_start at time zone 'UTC')::date || ' wine_insight', 750,
      (day_start at time zone 'UTC')::date || ' label_extraction', 5));
  delete from auth.users where id = test.uid(22);
  perform test.rec('the next one is added to the same amount',
    (select d.usd_micro from private.ai_spend_deleted d
      where d.day = (day_start at time zone 'UTC')::date and d.task = 'wine_insight') = 795
    and public.admin_budget_status() = w);
  perform test.rec('/admin sees how much of the month went to accounts that are gone',
    (public.admin_sign_up_watch() ->> 'ai_deleted_month')::bigint = 800);
  perform test.as_service();
  perform test.rec('nobody reads or changes that sum directly, the service role neither',
    test.denied('select 1 from private.ai_spend_deleted') and test.denied('delete from private.ai_spend_deleted'));
  perform test.as_user(1);
  perform test.rec('...nor a signed-in person', test.denied('select 1 from private.ai_spend_deleted'));
  perform test.as_service();
  perform test.rec('somebody''s own share is not touched by who left: 200 of 500 used, 300 left',
    public.ai_budget_hold_for('x', 301, null, null, test.uid(1), 500, null, null) = '{"refused": "person-day"}'::jsonb
    and (public.ai_budget_hold_for('x', 300, null, null, test.uid(1), 500, null, null) ->> 'hold') is not null);

  -- ---- what /admin watches ----------------------------------------------------------------------------------------------
  perform test.su();
  v_used := (public.admin_sign_up_watch() ->> 'ai_person_day')::bigint;
  perform test.rec('the most one person used today, recorded and held', v_used = 500);
  w := public.admin_sign_up_watch();
  perform test.rec('codes and refusals of the last day', (w ->> 'codes_1h')::int = 0 and (w ->> 'refused_24h')::int = 2);
  perform test.as_service();
  perform public.sign_in_budget('code', 'user1@example.test', 'v4:192.0.2.77');
  perform test.su();
  insert into auth.users (id, email, created_at) values
    (test.uid(11), 'new11@example.test', now() - interval '10 minutes'),
    (test.uid(12), 'new12@example.test', now() - interval '3 hours'),
    (test.uid(13), 'new13@example.test', now() - interval '7 days 12 hours');
  insert into auth.users (id, email, created_at, email_confirmed_at) values
    (test.uid(14), 'new14@example.test', now() - interval '2 days', now() - interval '2 days');
  perform test.rec('new accounts, codes and accounts that never finished',
    public.admin_sign_up_watch() @> (w || jsonb_build_object(
      'accounts_1h', (w ->> 'accounts_1h')::int + 1,
      'accounts_24h', (w ->> 'accounts_24h')::int + 2,
      'accounts_week_before', (w ->> 'accounts_week_before')::int + 2,
      'unfinished', (w ->> 'unfinished')::int + 1,
      'codes_1h', 1, 'codes_24h', 1, 'code_address_hour', 1)));
  perform test.rec('...and nobody is named', public.admin_sign_up_watch()::text !~ '@|aaaaaaaa');

  -- ---- account deletion: the hold stays, without the person ------------------------------------------------------------
  perform test.as_service();
  hold := public.ai_budget_hold_for('wine_insight', 10, null, null, test.uid(3), 1000, null, null);
  perform test.su();
  n := (select count(*) from public.ai_budget_holds);
  delete from auth.users where id = test.uid(3);
  perform test.rec('a deleted account leaves the hold, not the name', (select count(*) from public.ai_budget_holds) = n
    and (select h.user_id is null and h.estimate_usd_micro = 10 from public.ai_budget_holds h where h.id = (hold ->> 'hold')::uuid));

  -- ---- the purge -----------------------------------------------------------------------------------------------------------
  delete from private.sign_in_uses;
  insert into private.sign_in_uses values ('code:all', '*', now() - interval '25 hours', 3), ('code:all', '*', now() - interval '2 hours', 4);
  insert into private.sign_in_salts values ((now() at time zone 'utc')::date - 1, 'yesterday') on conflict (day) do update set salt = excluded.salt;
  delete from private.ai_spend_deleted;
  insert into private.ai_spend_deleted values ((month_start at time zone 'UTC')::date - 1, 'x', 5), ((month_start at time zone 'UTC')::date, 'x', 7);
  delete from private.ai_settled;
  insert into private.ai_settled values (gen_random_uuid(), now() - interval '8 days', null, null), (gen_random_uuid(), now() - interval '6 days', null, null),
    (gen_random_uuid(), now() - interval '80 days', 'x', 5);
  perform test.as_service();
  perform test.rec('the purge says what it deleted', public.sign_in_purge() = '{"counts": 1, "salts": 1, "ai_amounts": 1, "ai_settled": 1}'::jsonb);
  perform test.su();
  perform test.rec('...and keeps what is still of use', (select sum(used) from private.sign_in_uses) = 4
    and (select count(*) from private.sign_in_salts) = 1
    and (select sum(d.usd_micro) from private.ai_spend_deleted d) = 7
    and (select count(*) = 2 and sum(s.usd_micro) = 5 from private.ai_settled s));
  if to_regclass('cron.job') is not null then
    perform test.rec('the purge is scheduled hourly', exists (
      select 1 from cron.job where jobname = 'sign-in-counts-purge' and schedule = '12 * * * *' and active));
  else
    perform test.rec('(pg_cron is not here: the schedule is checked on a real Supabase stack)', true);
  end if;
end $$;
rollback;
