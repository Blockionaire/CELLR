-- Migration 0083: PIN attempts in two steps, the anonymous budgets, the PIN sign-in record, and the email-code check
-- before a PIN is set. One transaction: now() is the same moment throughout. Concurrency: scripts/db-pin-concurrency.sh.
begin;
do $$
declare
  h1 text := 'scrypt$16384$8$1$c2FsdHNhbHRzYWx0c2FsdA$aGFzaGhhc2hoYXNoaGFzaA';
  h2 text := 'scrypt$16384$8$1$b3RoZXJzYWx0b3RoZXJzYQ$b3RoZXJoYXNob3RoZXJoYQ';
  s1 uuid := 'bbbbbbbb-0000-0000-0000-000000000001';
  s2 uuid := 'bbbbbbbb-0000-0000-0000-000000000002';
  r record;
  n int;
  ok boolean;
begin
  perform test.mk_users(3);

  -- ---- who may call ---------------------------------------------------------------------------------------------
  perform test.as_user(1);
  perform test.rec('a signed-in person cannot begin an attempt', test.denied('select * from public.pin_attempt_begin(''user1@example.test'', ''x'')'));
  perform test.rec('...nor finish one', test.denied(format('select public.pin_attempt_finish(%L, ''h'', true)', test.uid(1))));
  perform test.rec('...nor set a PIN past the check', test.denied(format('select public.pin_set(%L, %L, now(), %L)', test.uid(1), s1, h1)));
  perform test.rec('...nor record a proof', test.denied(format('select public.pin_proof_record(%L, %L)', test.uid(1), s1)));
  perform test.rec('...nor ask whether a change is allowed', test.denied(format('select public.pin_change_allowed(%L, %L, now())', test.uid(1), s1)));
  perform test.rec('...nor spend a step-up', test.denied(format('select public.pin_step_up_allowed(%L, ''code'')', test.uid(1))));
  perform test.rec('...nor read a budget, a sign-in or a proof', test.denied('select 1 from private.pin_budget_uses')
    and test.denied('select 1 from private.pin_sign_ins') and test.denied('select 1 from private.pin_proofs')
    and test.denied('select 1 from private.pin_budget_salts'));
  perform test.as_anon();
  perform test.rec('nor can a visitor begin an attempt', test.denied('select * from public.pin_attempt_begin(''user1@example.test'', ''x'')'));
  perform test.as_service();
  perform test.rec('the service role reaches the tables only through the functions',
    test.denied('select 1 from private.pin_budget_uses') and test.denied('select 1 from private.pin_proofs'));
  perform test.su();

  -- ---- one attempt: begin and finish ------------------------------------------------------------------------------
  insert into public.account_pins (user_id, pin_hash) values (test.uid(1), h1);
  perform test.as_service();
  select * into r from public.pin_attempt_begin(' USER1@example.test ', null);
  perform test.rec('begin finds the PIN by email, in any case, and returns its hash',
    r.outcome = 'check' and r.user_id = test.uid(1) and r.pin_hash = h1 and r.email = 'user1@example.test');
  perform test.su();
  perform test.rec('...and counts the attempt before it is checked', (select failed from public.account_pins where user_id = test.uid(1)) = 1);
  perform test.as_service();
  perform test.rec('a right PIN finishes: true', public.pin_attempt_finish(test.uid(1), h1, true));
  perform test.su();
  perform test.rec('...the count is back to zero', (select failed from public.account_pins where user_id = test.uid(1)) = 0);
  perform test.rec('...and the PIN sign-in is recorded', (select count(*) from private.pin_sign_ins where user_id = test.uid(1)) = 1);

  perform test.as_service();
  select * into r from public.pin_attempt_begin('user2@example.test', null);
  perform test.rec('no PIN: none, and nothing returned', r.outcome = 'none' and r.user_id is null and r.pin_hash is null);
  select * into r from public.pin_attempt_begin('nobody@example.test', null);
  perform test.rec('no such account: the same answer', r.outcome = 'none' and r.user_id is null and r.pin_hash is null);
  perform test.rec('a finish for nobody is false', not public.pin_attempt_finish(null, null, true)
    and not public.pin_attempt_finish('00000000-0000-0000-0000-000000000000', h1, true));

  -- five begun attempts, none finished yet: the sixth finds nothing to check
  for i in 1..5 loop select * into r from public.pin_attempt_begin('user1@example.test', null); end loop;
  perform test.rec('five attempts begun: the fifth is still a check', r.outcome = 'check');
  select * into r from public.pin_attempt_begin('user1@example.test', null);
  perform test.rec('the sixth, before any finished: none', r.outcome = 'none' and r.pin_hash is null);
  perform test.rec('...and a wrong finish then switches the PIN off', not public.pin_attempt_finish(test.uid(1), h1, false));
  perform test.su();
  perform test.rec('...the PIN is gone', (select count(*) from public.account_pins where user_id = test.uid(1)) = 0);

  -- four wrong in a row, then right: the count resets
  insert into public.account_pins (user_id, pin_hash) values (test.uid(1), h1);
  perform test.as_service();
  for i in 1..4 loop
    perform public.pin_attempt_begin('user1@example.test', null);
    ok := public.pin_attempt_finish(test.uid(1), h1, false);
  end loop;
  perform test.su();
  perform test.rec('four wrong finishes: still there, four counted', (select failed from public.account_pins where user_id = test.uid(1)) = 4);
  perform test.as_service();
  perform public.pin_attempt_begin('user1@example.test', null);
  perform test.rec('the fifth attempt, right: true', public.pin_attempt_finish(test.uid(1), h1, true));

  -- the PIN changed or removed between begin and finish: the finish says no
  select * into r from public.pin_attempt_begin('user1@example.test', null);
  perform test.su();
  update public.account_pins set pin_hash = h2, failed = 0 where user_id = test.uid(1);
  perform test.as_service();
  perform test.rec('a PIN changed during the check: a right finish for the old hash is false', not public.pin_attempt_finish(test.uid(1), r.pin_hash, true));
  select * into r from public.pin_attempt_begin('user1@example.test', null);
  perform test.su();
  delete from public.account_pins where user_id = test.uid(1);
  perform test.as_service();
  perform test.rec('a PIN removed during the check: false', not public.pin_attempt_finish(test.uid(1), r.pin_hash, true));
  perform test.su();

  -- ---- the PIN sign-in record ------------------------------------------------------------------------------------
  delete from private.pin_sign_ins;
  insert into public.account_pins (user_id, pin_hash, failed) values (test.uid(2), h1, 2);
  update public.account_pins set failed = 0 where user_id = test.uid(2);  -- what the server of before 0083 does after a right PIN
  perform test.rec('the old server''s right PIN is recorded too', (select count(*) from private.pin_sign_ins where user_id = test.uid(2)) = 1);
  insert into public.account_pins (user_id, pin_hash) values (test.uid(2), h2)
    on conflict (user_id) do update set pin_hash = excluded.pin_hash, failed = 0;
  update public.account_pins set failed = failed + 1 where user_id = test.uid(2);
  perform test.rec('setting a PIN and counting a wrong one are not sign-ins', (select count(*) from private.pin_sign_ins where user_id = test.uid(2)) = 1);
  delete from private.pin_sign_ins;
  delete from public.account_pins;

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
  -- old windows, salts and records are purged by the next attempt
  update private.pin_budget_uses set window_start = now() - interval '3 days';
  insert into private.pin_budget_salts (day, salt) values (current_date - 5, 'old');
  insert into private.pin_sign_ins (user_id, at) values (test.uid(3), now() - interval '2 days');
  insert into private.pin_proofs (session_id, user_id, until) values (s2, test.uid(3), now() - interval '1 second');
  perform test.as_service();
  perform public.pin_attempt_begin('nobody@example.test', null);
  perform test.su();
  perform test.rec('old counts, salts, sign-ins and proofs are purged',
    (select count(*) from private.pin_budget_uses where window_start < now() - interval '2 days') = 0
    and (select count(*) from private.pin_budget_salts where salt = 'old') = 0
    and (select count(*) from private.pin_sign_ins where user_id = test.uid(3)) = 0
    and (select count(*) from private.pin_proofs where session_id = s2) = 0);
  delete from private.pin_budget_uses;

  -- ---- setting a PIN needs a recent email code -------------------------------------------------------------------
  perform test.as_service();
  perform test.rec('a session that began with a code 2 minutes ago may set a PIN',
    public.pin_change_allowed(test.uid(1), s1, now() - interval '2 minutes'));
  perform test.rec('...not 11 minutes ago', not public.pin_change_allowed(test.uid(1), s1, now() - interval '11 minutes'));
  perform test.rec('...not with no sign-in time, nor one in the future',
    not public.pin_change_allowed(test.uid(1), s1, null)
    and not public.pin_change_allowed(test.uid(1), s1, now() + interval '5 minutes'));
  perform test.su();
  insert into private.pin_sign_ins (user_id, at) values (test.uid(1), now() - interval '1 minute');
  perform test.as_service();
  perform test.rec('a PIN sign-in looks like a recent "otp" sign-in, and does not count',
    not public.pin_change_allowed(test.uid(1), s1, now() - interval '1 minute' + interval '2 seconds'));
  perform test.rec('...nor does an email code shortly after a PIN sign-in',
    not public.pin_change_allowed(test.uid(1), s1, now()));
  perform test.rec('another person''s PIN sign-in changes nothing for them',
    public.pin_change_allowed(test.uid(2), s2, now() - interval '1 minute'));
  perform test.rec('pin_set without the check: false, and nothing written', not public.pin_set(test.uid(1), s1, now(), h1)
    and not exists (select 1 from public.account_pins where user_id = test.uid(1)));
  perform public.pin_proof_record(test.uid(1), s1);
  perform test.rec('a confirmed code: this session may', public.pin_change_allowed(test.uid(1), s1, now()));
  perform test.rec('...not another session of the same person', not public.pin_change_allowed(test.uid(1), s2, now()));
  perform test.rec('...not another person with that session id', not public.pin_change_allowed(test.uid(2), s1, null));
  perform test.rec('pin_set with it: true, and the PIN is set', public.pin_set(test.uid(1), s1, null, h1));
  perform test.su();
  perform test.rec('...with a zero count', (select failed from public.account_pins where user_id = test.uid(1) and pin_hash = h1) = 0);
  update private.pin_proofs set until = now() - interval '1 second';
  perform test.as_service();
  perform test.rec('an expired proof no longer counts', not public.pin_change_allowed(test.uid(1), s1, null));
  perform test.rec('a proof needs a person and a session', test.denied(format('select public.pin_proof_record(null, %L)', s1)));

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
