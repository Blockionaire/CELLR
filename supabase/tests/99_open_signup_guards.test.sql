-- Migration 0092: sign-in codes counted per visitor and per address, the AI budget per person, the counts /admin watches
-- and the purge. One transaction: now() is the same moment throughout.
begin;
do $$
declare
  r record;
  w jsonb;
  hold jsonb;
  n int;
  v_used bigint;
begin
  perform test.mk_users(3);

  -- ---- who may call ---------------------------------------------------------------------------------------------
  perform test.as_user(1);
  perform test.rec('a signed-in person cannot spend a sign-in budget', test.denied('select * from public.sign_in_budget(''code'', ''user1@example.test'', ''x'')'));
  perform test.rec('...nor take an AI hold for someone', test.denied(format('select public.ai_budget_hold_for(''x'', 1, null, null, %L, null)', test.uid(2))));
  perform test.rec('...nor read what /admin watches', test.denied('select public.admin_sign_up_watch()'));
  perform test.rec('...nor purge', test.denied('select public.sign_in_purge()'));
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
    and public.ai_budget_hold_for('wine_insight', 101, null, null, test.uid(1), 800) = '{"refused": "person"}'::jsonb
    and (public.ai_budget_hold_for('wine_insight', 100, 800, null, test.uid(1), 800) ->> 'hold') is not null);
  delete from public.ai_budget_holds;
  hold := public.ai_budget_hold_for('wine_insight', 200, null, null, test.uid(1), 1000);
  perform test.rec('room for one person: a hold, in their name', (hold ->> 'hold') is not null
    and (select user_id from public.ai_budget_holds where id = (hold ->> 'hold')::uuid) = test.uid(1));
  perform test.rec('used today, unknown costs and open holds count; yesterday does not',
    public.ai_budget_hold_for('wine_insight', 101, null, null, test.uid(1), 1000) = '{"refused": "person"}'::jsonb
    and (public.ai_budget_hold_for('wine_insight', 100, null, null, test.uid(1), 1000) ->> 'hold') is not null);
  perform test.rec('...now it is full', public.ai_budget_hold_for('wine_insight', 1, null, null, test.uid(1), 1000) = '{"refused": "person"}'::jsonb);
  perform test.rec('somebody else still has their own', (public.ai_budget_hold_for('wine_insight', 1000, null, null, test.uid(2), 1000) ->> 'hold') is not null);
  perform test.rec('no limit per person: only the total', (public.ai_budget_hold_for('wine_insight', 1, null, null, test.uid(1), null) ->> 'hold') is not null);
  -- spent so far today: 700 recorded and 200 + 100 + 1000 + 1 held
  perform test.rec('the total still holds inside it',
    public.ai_budget_hold_for('wine_insight', 100, 2100, null, test.uid(3), 1000) = '{"refused": "total"}'::jsonb
    and (public.ai_budget_hold_for('wine_insight', 99, 2100, null, test.uid(3), 1000) ->> 'hold') is not null);
  perform test.rec('...and for the function from before too', public.ai_budget_hold('wine_insight', 1, 2100, null) is null);
  n := (select count(*) from public.ai_budget_holds);
  perform public.ai_budget_hold_for('wine_insight', 5000, null, null, test.uid(1), 1000);
  perform test.rec('a refusal leaves no hold', (select count(*) from public.ai_budget_holds) = n);
  perform test.rec('nobody, or no amount: refused', test.denied('select public.ai_budget_hold_for(''x'', 1, null, null, null, 1)')
    and test.denied(format('select public.ai_budget_hold_for(''x'', 0, null, null, %L, 1)', test.uid(1)))
    and test.denied(format('select public.ai_budget_hold_for(''x'', 1, null, null, %L, 0)', test.uid(1))));

  -- ---- what /admin watches ----------------------------------------------------------------------------------------------
  perform test.su();
  v_used := (public.admin_sign_up_watch() ->> 'ai_person_day')::bigint;
  perform test.rec('the most one person used today, recorded and held', v_used = 1001);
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
  n := (select count(*) from public.ai_budget_holds);
  delete from auth.users where id = test.uid(3);
  perform test.rec('a deleted account leaves the hold, not the name', (select count(*) from public.ai_budget_holds) = n
    and not exists (select 1 from public.ai_budget_holds where user_id = test.uid(3)));

  -- ---- the purge -----------------------------------------------------------------------------------------------------------
  delete from private.sign_in_uses;
  insert into private.sign_in_uses values ('code:all', '*', now() - interval '25 hours', 3), ('code:all', '*', now() - interval '2 hours', 4);
  insert into private.sign_in_salts values ((now() at time zone 'utc')::date - 1, 'yesterday') on conflict (day) do update set salt = excluded.salt;
  perform test.as_service();
  perform test.rec('the purge says what it deleted', public.sign_in_purge() = '{"counts": 1, "salts": 1}'::jsonb);
  perform test.su();
  perform test.rec('...and keeps what is still of use', (select sum(used) from private.sign_in_uses) = 4
    and (select count(*) from private.sign_in_salts) = 1);
  if to_regclass('cron.job') is not null then
    perform test.rec('the purge is scheduled hourly', exists (
      select 1 from cron.job where jobname = 'sign-in-counts-purge' and schedule = '12 * * * *' and active));
  else
    perform test.rec('(pg_cron is not here: the schedule is checked on a real Supabase stack)', true);
  end if;
end $$;
rollback;
