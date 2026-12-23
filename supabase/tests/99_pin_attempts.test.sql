-- Migration 0083: PIN attempts in two steps (reservations), the anonymous budgets, the single-use proof of an e-mail
-- code before a PIN is set, the locked PIN and the purge. One transaction: now() is the same moment throughout. Concurrency: scripts/db-pin-concurrency.sh.
begin;
do $$
declare
  h1 text := 'scrypt$16384$8$1$c2FsdHNhbHRzYWx0c2FsdA$aGFzaGhhc2hoYXNoaGFzaA';
  h2 text := 'scrypt$16384$8$1$b3RoZXJzYWx0b3RoZXJzYQ$b3RoZXJoYXNob3RoZXJoYQ';
  s1 uuid := 'bbbbbbbb-0000-0000-0000-000000000001';
  s2 uuid := 'bbbbbbbb-0000-0000-0000-000000000002';
  r record;
  r2 record;
  n int;
  ok boolean;
  ids uuid[] := '{}';
begin
  perform test.mk_users(3);

  -- ---- who may call ---------------------------------------------------------------------------------------------
  perform test.as_user(1);
  perform test.rec('a signed-in person cannot begin an attempt', test.denied('select * from public.pin_attempt_begin(''user1@example.test'', ''x'')'));
  perform test.rec('...nor finish one', test.denied(format('select public.pin_attempt_finish(%L, ''h'', true)', s1)));
  perform test.rec('...nor set a PIN past the check', test.denied(format('select public.pin_set(%L, %L, %L)', test.uid(1), s1, h1)));
  perform test.rec('...nor record a proof', test.denied(format('select public.pin_proof_record(%L, %L)', test.uid(1), s1)));
  perform test.rec('...nor ask whether a change is allowed', test.denied(format('select public.pin_change_allowed(%L, %L)', test.uid(1), s1)));
  perform test.rec('...nor spend a step-up', test.denied(format('select public.pin_step_up_allowed(%L, ''code'')', test.uid(1))));
  perform test.rec('...nor purge', test.denied('select public.pin_purge()'));
  perform test.rec('...nor read a budget, a salt or a proof', test.denied('select 1 from private.pin_budget_uses')
    and test.denied('select 1 from private.pin_proofs') and test.denied('select 1 from private.pin_budget_salts'));
  perform test.as_anon();
  perform test.rec('nor can a visitor begin an attempt', test.denied('select * from public.pin_attempt_begin(''user1@example.test'', ''x'')'));
  perform test.as_service();
  perform test.rec('the service role reaches the tables only through the functions',
    test.denied('select 1 from private.pin_budget_uses') and test.denied('select 1 from private.pin_proofs')
    and test.denied('select 1 from private.pin_reservations'));
  perform test.su();

  -- ---- one attempt: begin and finish ------------------------------------------------------------------------------
  insert into public.account_pins (user_id, pin_hash) values (test.uid(1), h1);
  perform test.as_service();
  select * into r from public.pin_attempt_begin(' USER1@example.test ', null);
  perform test.rec('begin finds the PIN by email, in any case, and returns its hash and the attempt',
    r.outcome = 'check' and r.user_id = test.uid(1) and r.pin_hash = h1 and r.email = 'user1@example.test'
    and r.attempt is not null);
  perform test.su();
  perform test.rec('...and reserves the attempt before it is checked, apart from finished failures',
    (select failed from public.account_pins where user_id = test.uid(1)) = 0
    and (select count(*) from private.pin_reservations where user_id = test.uid(1)) = 1);
  perform test.as_service();
  perform test.rec('a right PIN finishes its own attempt: true', public.pin_attempt_finish(r.attempt, h1, true));
  perform test.rec('...once: the same attempt again is false', not public.pin_attempt_finish(r.attempt, h1, true));
  perform test.su();
  perform test.rec('...nothing counted, nothing left open',
    (select failed from public.account_pins where user_id = test.uid(1)) = 0
    and not exists (select 1 from private.pin_reservations));
  perform test.rec('...and a PIN sign-in is no proof of an e-mail code', not exists (select 1 from private.pin_proofs));

  perform test.as_service();
  select * into r from public.pin_attempt_begin('user2@example.test', null);
  perform test.rec('no PIN: none, and nothing returned', r.outcome = 'none' and r.user_id is null and r.pin_hash is null and r.attempt is null);
  select * into r from public.pin_attempt_begin('nobody@example.test', null);
  perform test.rec('no such account: the same answer', r.outcome = 'none' and r.user_id is null and r.pin_hash is null);
  perform test.rec('a finish for nobody is false', not public.pin_attempt_finish(null, null, true)
    and not public.pin_attempt_finish('00000000-0000-0000-0000-000000000000', h1, true));

  -- five begun attempts, none finished yet: the sixth finds nothing to check
  for i in 1..5 loop
    select * into r from public.pin_attempt_begin('user1@example.test', null);
    ids := ids || r.attempt;
  end loop;
  perform test.rec('five attempts begun: the fifth is still a check', r.outcome = 'check');
  select * into r from public.pin_attempt_begin('user1@example.test', null);
  perform test.rec('the sixth, before any finished: none', r.outcome = 'none' and r.pin_hash is null);
  perform test.rec('...a finish for another attempt id is false', not public.pin_attempt_finish(gen_random_uuid(), h1, true));
  for i in 1..5 loop ok := public.pin_attempt_finish(ids[i], h1, false); end loop;
  perform test.su();
  perform test.rec('five wrong finishes LOCK the PIN: the row stays, five failures, nothing open',
    (select failed from public.account_pins where user_id = test.uid(1)) = 5
    and not exists (select 1 from private.pin_reservations));
  perform test.as_service();
  select * into r from public.pin_attempt_begin('user1@example.test', null);
  perform test.rec('a locked PIN is never checked again', r.outcome = 'none' and r.pin_hash is null);
  perform test.su();
  perform test.rec('...and nothing more is counted or reserved',
    (select failed from public.account_pins where user_id = test.uid(1)) = 5 and not exists (select 1 from private.pin_reservations));

  -- around the fifth: four wrong finished, the fifth right; and one right attempt among wrong ones under way
  update public.account_pins set failed = 0 where user_id = test.uid(1);
  perform test.as_service();
  for i in 1..4 loop
    select * into r from public.pin_attempt_begin('user1@example.test', null);
    ok := public.pin_attempt_finish(r.attempt, h1, false);
  end loop;
  perform test.su();
  perform test.rec('four wrong finishes: still there, four counted', (select failed from public.account_pins where user_id = test.uid(1)) = 4);
  perform test.as_service();
  select * into r from public.pin_attempt_begin('user1@example.test', null);
  select * into r2 from public.pin_attempt_begin('user1@example.test', null);
  perform test.rec('with four failed, one attempt may be under way, never a second', r.outcome = 'check' and r2.outcome = 'none');
  perform test.rec('the fifth attempt, right: true', public.pin_attempt_finish(r.attempt, h1, true));
  perform test.su();
  update public.account_pins set failed = 3 where user_id = test.uid(1);
  perform test.as_service();
  select * into r from public.pin_attempt_begin('user1@example.test', null);   -- will be right
  select * into r2 from public.pin_attempt_begin('user1@example.test', null);  -- will be wrong
  perform test.rec('three failed: two may be under way, and a third is refused',
    r.outcome = 'check' and r2.outcome = 'check'
    and (select outcome from public.pin_attempt_begin('user1@example.test', null)) = 'none');
  perform test.rec('the wrong one finishes first: the fourth failure', not public.pin_attempt_finish(r2.attempt, h1, false));
  perform test.rec('the right one reserved before it still finds its row: true', public.pin_attempt_finish(r.attempt, h1, true));
  perform test.su();
  perform test.rec('...and the failures are back to zero', (select failed from public.account_pins where user_id = test.uid(1)) = 0);

  -- an attempt never finished (the server died during the check) counts as a failure after two minutes
  perform test.as_service();
  select * into r from public.pin_attempt_begin('user1@example.test', null);
  perform test.su();
  update private.pin_reservations set at = clock_timestamp() - interval '3 minutes' where id = r.attempt;
  perform test.as_service();
  perform test.rec('a finish that comes too late is false', not public.pin_attempt_finish(r.attempt, h1, true));
  perform test.su();
  perform test.rec('...and the attempt is counted as a failure, not given back',
    (select failed from public.account_pins where user_id = test.uid(1)) = 1 and not exists (select 1 from private.pin_reservations));
  update public.account_pins set failed = 0 where user_id = test.uid(1);

  -- the PIN changed or removed between begin and finish: the finish says no
  perform test.as_service();
  select * into r from public.pin_attempt_begin('user1@example.test', null);
  perform test.su();
  update public.account_pins set pin_hash = h2, failed = 0 where user_id = test.uid(1);
  perform test.as_service();
  perform test.rec('a PIN changed during the check: a right finish for the old hash is false', not public.pin_attempt_finish(r.attempt, r.pin_hash, true));
  select * into r from public.pin_attempt_begin('user1@example.test', null);
  perform test.su();
  delete from public.account_pins where user_id = test.uid(1);
  perform test.as_service();
  perform test.rec('a PIN removed during the check: false', not public.pin_attempt_finish(r.attempt, r.pin_hash, true));
  perform test.su();

  delete from public.account_pins;
  delete from private.pin_reservations;

  -- ---- the anonymous budgets ---------------------------------------------------------------------------------------
  delete from private.pin_budget_uses;
  perform test.as_service();
  for i in 1..10 loop select * into r from public.pin_attempt_begin('nobody@example.test', '192.0.2.10'); end loop;
  perform test.rec('ten attempts from one source in 15 minutes', r.outcome = 'none');
  select * into r from public.pin_attempt_begin('user1@example.test', '192.0.2.10');
  perform test.rec('the eleventh is limited, before any lookup', r.outcome = 'limited' and r.user_id is null and r.pin_hash is null);
  select * into r from public.pin_attempt_begin('nobody@example.test', '192.0.2.11');
  perform test.rec('another source still has its own', r.outcome = 'none');
  select * into r from public.pin_attempt_begin('nobody@example.test', null);
  perform test.rec('no source: only the global budget', r.outcome = 'none');
  perform test.su();
  perform test.rec('the source is never stored, only a pseudonym',
    (select count(*) from private.pin_budget_uses where pseudonym like '%192.0.2%') = 0
    and (select count(distinct pseudonym) from private.pin_budget_uses where scope = 'source:15m') = 2
    and (select bool_and(length(pseudonym) = 64) from private.pin_budget_uses where scope <> 'global:hour'));
  perform test.rec('a refused attempt spends nothing more of the global budget',
    (select used from private.pin_budget_uses where scope = 'global:hour') = 12);
  -- the daily budget: 30 per source
  update private.pin_budget_uses set used = 0 where scope = 'source:15m';
  update private.pin_budget_uses set used = 30 where scope = 'source:day' and used = 10;
  perform test.as_service();
  select * into r from public.pin_attempt_begin('nobody@example.test', '192.0.2.10');
  perform test.rec('thirty in a day: limited', r.outcome = 'limited');
  perform test.su();
  -- the global budget: 1000 an hour, for every source together
  update private.pin_budget_uses set used = 1000 where scope = 'global:hour';
  perform test.as_service();
  select * into r from public.pin_attempt_begin('nobody@example.test', '198.51.100.1');
  perform test.rec('the global budget used up: limited for a fresh source too', r.outcome = 'limited');
  select * into r from public.pin_attempt_begin('nobody@example.test', null);
  perform test.rec('...and without a source', r.outcome = 'limited');
  perform test.su();
  -- the purge (hourly by pg_cron): counts a day old, the salts of past days, expired proofs; nothing still of use
  update private.pin_budget_uses set window_start = now() - interval '25 hours' where scope = 'source:day';
  insert into private.pin_budget_salts (day, salt) values ((now() at time zone 'utc')::date - 1, 'yesterday')
    on conflict (day) do update set salt = excluded.salt;
  insert into private.pin_proofs (session_id, user_id, until) values (s2, test.uid(3), now() - interval '1 second');
  insert into private.rate_events (user_id, bucket, at) values
    (test.uid(3), 'pin_step_up_code', now() - interval '16 minutes'),
    (test.uid(3), 'pin_step_up_confirm', now() - interval '20 minutes'),
    (test.uid(3), 'pin_step_up_code', now() - interval '1 minute'),
    (test.uid(3), 'scan', now() - interval '2 hours');
  insert into public.account_pins (user_id, pin_hash, failed) values (test.uid(3), h1, 2);
  insert into private.pin_reservations (user_id, at) values (test.uid(3), clock_timestamp() - interval '5 minutes');
  perform test.as_service();
  perform public.pin_attempt_begin('nobody@example.test', null);
  perform test.su();
  n := (select count(*) from private.pin_budget_uses where window_start < now() - interval '1 day');
  perform test.rec('an attempt no longer purges: the old rows are still there until the job runs',
    n > 0 and exists (select 1 from private.pin_budget_salts where salt = 'yesterday')
    and exists (select 1 from private.pin_proofs where session_id = s2));
  perform test.as_service();
  perform test.rec('the purge says what it deleted', public.pin_purge()
    = jsonb_build_object('counts', n, 'salts', 1, 'proofs', 1, 'steps', 2, 'reservations', 1));
  perform test.su();
  perform test.rec('old counts, the salts of past days and expired proofs are gone; today''s are kept',
    (select count(*) from private.pin_budget_uses where window_start < now() - interval '1 day') = 0
    and (select count(*) from private.pin_budget_uses where scope = 'global:hour') = 1
    and not exists (select 1 from private.pin_budget_salts where salt = 'yesterday')
    and exists (select 1 from private.pin_budget_salts where day = (now() at time zone 'utc')::date)
    and not exists (select 1 from private.pin_proofs where session_id = s2));
  perform test.rec('expired step-up events are gone; a current one and other buckets are kept',
    (select count(*) from private.rate_events where user_id = test.uid(3) and bucket like 'pin_step_up_%') = 1
    and exists (select 1 from private.rate_events where user_id = test.uid(3) and bucket = 'scan'));
  perform test.rec('a reservation left open is counted as a failure before it goes',
    (select failed from public.account_pins where user_id = test.uid(3)) = 3 and not exists (select 1 from private.pin_reservations));
  delete from public.account_pins where user_id = test.uid(3);
  delete from private.rate_events where user_id = test.uid(3);
  if to_regclass('cron.job') is not null then
    perform test.rec('the purge is scheduled hourly', exists (
      select 1 from cron.job where jobname = 'pin-attempts-purge' and schedule = '7 * * * *' and active));
  else
    perform test.rec('(pg_cron is not here: the schedule is checked on a real Supabase stack)', true);
  end if;
  delete from private.pin_budget_uses;

  -- ---- setting a PIN needs a proof the server recorded, for a session that still exists, used once ------------
  insert into auth.sessions (id, user_id) values (s1, test.uid(1)), (s2, test.uid(1));
  perform test.as_service();
  perform test.rec('no proof: no change, whatever the token says', not public.pin_change_allowed(test.uid(1), s1));
  perform test.rec('pin_set without a proof: false, and nothing written', not public.pin_set(test.uid(1), s1, h1)
    and not exists (select 1 from public.account_pins where user_id = test.uid(1)));
  perform public.pin_proof_record(test.uid(1), s1);
  perform test.rec('an e-mail code the server verified for this session: it may', public.pin_change_allowed(test.uid(1), s1));
  perform test.rec('...not another session of the same person', not public.pin_change_allowed(test.uid(1), s2));
  perform test.rec('...not another person with that session id', not public.pin_change_allowed(test.uid(2), s1));
  perform test.rec('...not without a session', not public.pin_change_allowed(test.uid(1), null));
  perform public.pin_proof_record(test.uid(2), s1);
  perform test.su();
  perform test.rec('another person cannot take over a session''s proof',
    (select user_id from private.pin_proofs where session_id = s1) = test.uid(1));
  perform test.as_service();
  perform test.rec('pin_set with it: true, and the PIN is set', public.pin_set(test.uid(1), s1, h1));
  perform test.su();
  perform test.rec('...with a zero count, and the proof used up', (select failed from public.account_pins where user_id = test.uid(1) and pin_hash = h1) = 0
    and not exists (select 1 from private.pin_proofs where session_id = s1));
  perform test.as_service();
  perform test.rec('a second change with the same proof: false, the PIN unchanged (a lost answer needs a new code)',
    not public.pin_set(test.uid(1), s1, h2) and not public.pin_change_allowed(test.uid(1), s1));
  perform test.su();
  perform test.rec('...still the first PIN', (select pin_hash from public.account_pins where user_id = test.uid(1)) = h1);
  perform test.as_service();
  perform public.pin_proof_record(test.uid(1), s1);
  perform test.su();
  delete from auth.sessions where id = s1;   -- signed out: the session is gone
  perform test.as_service();
  perform test.rec('a proof for a session that no longer exists counts for nothing', not public.pin_change_allowed(test.uid(1), s1)
    and not public.pin_set(test.uid(1), s1, h2));
  perform test.su();
  insert into auth.sessions (id, user_id) values (s1, test.uid(1));
  perform test.as_service();
  perform public.pin_proof_record(test.uid(1), s1);
  perform test.su();
  update private.pin_proofs set until = now() - interval '1 second';
  perform test.as_service();
  perform test.rec('an expired proof no longer counts', not public.pin_change_allowed(test.uid(1), s1) and not public.pin_set(test.uid(1), s1, h2));
  perform test.rec('a proof needs a person and a session', test.denied(format('select public.pin_proof_record(null, %L)', s1)));

  -- ---- a locked PIN is replaced only by a new one set with a proof ---------------------------------------------
  perform test.su();
  update public.account_pins set failed = 5 where user_id = test.uid(1);
  insert into private.pin_reservations (user_id) values (test.uid(1));
  perform test.as_service();
  perform test.rec('without a proof it stays locked', not public.pin_set(test.uid(1), s1, h2));
  perform test.su();
  perform test.rec('...unchanged', (select failed = 5 and pin_hash = h1 from public.account_pins where user_id = test.uid(1)));
  perform test.as_service();
  perform public.pin_proof_record(test.uid(1), s1);
  perform test.rec('a new PIN with a proof replaces it', public.pin_set(test.uid(1), s1, h2));
  perform test.su();
  perform test.rec('...with a zero count and nothing of the old one open, usable again',
    (select failed = 0 and pin_hash = h2 from public.account_pins where user_id = test.uid(1))
    and not exists (select 1 from private.pin_reservations where user_id = test.uid(1)));
  perform test.as_service();

  -- ---- step-up budgets ---------------------------------------------------------------------------------------------
  n := 0;
  for i in 1..5 loop if public.pin_step_up_allowed(test.uid(1), 'code') then n := n + 1; end if; end loop;
  perform test.rec('three codes per 15 minutes', n = 3);
  n := 0;
  for i in 1..7 loop if public.pin_step_up_allowed(test.uid(1), 'confirm') then n := n + 1; end if; end loop;
  perform test.rec('five confirmations per 15 minutes', n = 5);
  perform test.rec('...each person their own', public.pin_step_up_allowed(test.uid(2), 'code'));
  perform test.rec('no other step', test.denied(format('select public.pin_step_up_allowed(%L, ''other'')', test.uid(1))));
  perform test.su();
end $$;
rollback;
