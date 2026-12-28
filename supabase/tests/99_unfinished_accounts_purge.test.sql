begin;
-- Unfinished accounts are deleted after 7 days (20270112000093): an e-mail address never confirmed, never signed in,
-- nothing of theirs anywhere. Every case that must stay, the order and limit of the job, that it can run again, the
-- counts by reason, and that no client role can call any of it.

-- An account as Supabase Auth makes it when someone asks for a sign-in code and never enters it: the auth.users row
-- (our trigger adds its empty profile) and its 'email' identity. p_age: how long ago it was made.
create function test.uf_user(n int, p_age interval) returns uuid language plpgsql as $$
begin
  insert into auth.users (id, email, created_at, updated_at, confirmation_sent_at)
  values (test.uid(n), 'uf' || n || '@unfinished.test', now() - p_age, now() - p_age, now() - p_age);
  insert into auth.identities (provider_id, user_id, identity_data, provider)
  values (test.uid(n)::text, test.uid(n), jsonb_build_object('sub', test.uid(n)::text), 'email');
  return test.uid(n);
end $$;

create function test.uf_exists(n int) returns boolean language sql as $$
  select exists (select 1 from auth.users where id = test.uid(n))
$$;

do $$
declare
  h1 uuid; cp uuid; cw uuid; v uuid; r jsonb; q jsonb; ok boolean; fn regprocedure;
  kept int[] := array[11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 33, 34];
begin
  perform test.mk_users(2);
  -- whatever else this database holds is not part of the test: no account but ours looks unfinished
  update auth.users set email_confirmed_at = coalesce(created_at, now())
   where email_confirmed_at is null and coalesce(email, '') not like '%@unfinished.test';

  -- a household of user 1, and a wine with a vintage, for the accounts that hold something
  perform test.as_user(1);
  h1 := public.create_household('Kept');
  perform test.su();
  insert into public.producers (name, status, origin) values ('Unfinished Test', 'canonical', 'verified') returning id into cp;
  insert into public.wines (producer_id, name, wine_type, status, origin)
    values (cp, 'Unfinished Wine', 'red', 'canonical', 'verified') returning id into cw;
  insert into public.wine_vintages (wine_id, year) values (cw, 2019) returning id into v;

  -- ---- may go --------------------------------------------------------------------------------------------------
  perform test.uf_user(10, interval '8 days');
  perform test.uf_user(30, interval '9 days 3 hours');
  perform test.uf_user(31, interval '9 days 2 hours');
  perform test.uf_user(32, interval '9 days 1 hour');

  -- ---- must stay -------------------------------------------------------------------------------------------------
  perform test.uf_user(11, interval '6 days');                                          -- younger than 7 days
  perform test.uf_user(12, interval '8 days');                                          -- a code asked again on day 6
  update auth.users set confirmation_sent_at = now() - interval '2 days', updated_at = now() - interval '2 days'
   where id = test.uid(12);
  perform test.uf_user(13, interval '30 days');                                         -- confirmed its address
  update auth.users set email_confirmed_at = now() - interval '29 days' where id = test.uid(13);
  perform test.uf_user(14, interval '30 days');                                         -- signed in once
  update auth.users set last_sign_in_at = now() - interval '29 days' where id = test.uid(14);
  perform test.uf_user(15, interval '30 days');                                         -- a confirmed phone
  update auth.users set phone_confirmed_at = now() - interval '29 days' where id = test.uid(15);
  perform test.uf_user(16, interval '30 days');                                         -- an Auth invitation, open
  update auth.users set invited_at = now() - interval '30 days' where id = test.uid(16);
  perform test.uf_user(17, interval '30 days');                                         -- an Apple identity
  insert into auth.identities (provider_id, user_id, identity_data, provider)
    values ('apple-17', test.uid(17), '{}', 'apple');
  perform test.uf_user(18, interval '30 days');                                         -- a Google identity
  insert into auth.identities (provider_id, user_id, identity_data, provider)
    values ('google-18', test.uid(18), '{}', 'google');
  perform test.uf_user(19, interval '30 days');                                         -- a session
  insert into auth.sessions (id, user_id) values (gen_random_uuid(), test.uid(19));
  perform test.uf_user(20, interval '30 days');                                         -- in a household
  insert into public.household_members (household_id, user_id, role) values (h1, test.uid(20), 'member');
  perform test.uf_user(21, interval '30 days');                                         -- a bottle they added
  insert into public.bottles (household_id, vintage_id, added_by) values (h1, v, test.uid(21));
  perform test.uf_user(22, interval '30 days');                                         -- any other data: a rate count
  insert into private.rate_events (user_id, bucket) values (test.uid(22), 'unfinished_test');
  perform test.uf_user(23, interval '30 days');                                         -- a file they own
  insert into storage.objects (bucket_id, name, owner)
    values ('user-avatars', test.uid(23)::text || '/owned.jpg', test.uid(23));
  perform test.uf_user(24, interval '30 days');                                         -- a file in their folder
  insert into storage.objects (bucket_id, name) values ('bottle-images', test.uid(24)::text || '/folder.jpg');
  perform test.uf_user(25, interval '30 days');                                         -- a profile photo
  update public.profiles set avatar_path = test.uid(25)::text || '/' || gen_random_uuid()::text || '.jpg'
   where id = test.uid(25);
  perform test.uf_user(26, interval '30 days');                                         -- no address at all
  update auth.users set email = null where id = test.uid(26);
  perform test.uf_user(27, interval '30 days');                                         -- anonymous
  update auth.users set is_anonymous = true where id = test.uid(27);
  perform test.uf_user(28, interval '30 days');                                         -- single sign-on
  update auth.users set is_sso_user = true where id = test.uid(28);
  perform test.uf_user(29, interval '30 days');                                         -- soft-deleted by Auth
  update auth.users set deleted_at = now() - interval '20 days' where id = test.uid(29);
  -- a table a later migration might add: covered without a change to 0093
  create table test.uf_later (user_id uuid references auth.users on delete cascade);
  perform test.uf_user(33, interval '30 days');
  insert into test.uf_later values (test.uid(33));
  perform test.uf_user(34, interval '30 days');                                         -- a file still to remove (0085)
  insert into private.storage_deletions (bucket, path, user_id)
    values ('bottle-images', 'unfinished-test/' || gen_random_uuid()::text || '.jpg', test.uid(34));

  -- ---- why each stays ----------------------------------------------------------------------------------------------
  perform test.rec('0093 reason: an unfinished account 8 days old may go',
                   private.unfinished_account_reason(test.uid(10)) is null);
  perform test.rec('0093 reason: younger than 7 days', private.unfinished_account_reason(test.uid(11)) = 'recent');
  perform test.rec('0093 reason: a code asked again on day 6 starts the 7 days again',
                   private.unfinished_account_reason(test.uid(12)) = 'recent');
  perform test.rec('0093 reason: a confirmed address', private.unfinished_account_reason(test.uid(13)) = 'confirmed');
  perform test.rec('0093 reason: signed in once', private.unfinished_account_reason(test.uid(14)) = 'signed_in');
  perform test.rec('0093 reason: a confirmed phone', private.unfinished_account_reason(test.uid(15)) = 'confirmed');
  perform test.rec('0093 reason: an open Auth invitation',
                   private.unfinished_account_reason(test.uid(16)) = 'invited');
  perform test.rec('0093 reason: an Apple identity', private.unfinished_account_reason(test.uid(17)) = 'provider');
  perform test.rec('0093 reason: a Google identity', private.unfinished_account_reason(test.uid(18)) = 'provider');
  perform test.rec('0093 reason: a session', private.unfinished_account_reason(test.uid(19)) = 'session');
  perform test.rec('0093 reason: in a household', private.unfinished_account_reason(test.uid(20)) = 'data');
  perform test.rec('0093 reason: a bottle they added', private.unfinished_account_reason(test.uid(21)) = 'data');
  perform test.rec('0093 reason: any other row about them', private.unfinished_account_reason(test.uid(22)) = 'data');
  perform test.rec('0093 reason: a file they own', private.unfinished_account_reason(test.uid(23)) = 'files');
  perform test.rec('0093 reason: a file in their folder', private.unfinished_account_reason(test.uid(24)) = 'files');
  perform test.rec('0093 reason: a profile photo', private.unfinished_account_reason(test.uid(25)) = 'data');
  perform test.rec('0093 reason: no address', private.unfinished_account_reason(test.uid(26)) = 'no_email');
  perform test.rec('0093 reason: anonymous', private.unfinished_account_reason(test.uid(27)) = 'other_kind');
  perform test.rec('0093 reason: single sign-on', private.unfinished_account_reason(test.uid(28)) = 'other_kind');
  perform test.rec('0093 reason: soft-deleted by Auth',
                   private.unfinished_account_reason(test.uid(29)) = 'other_kind');
  perform test.rec('0093 reason: a row in a table added later', private.unfinished_account_reason(test.uid(33)) = 'data');
  perform test.rec('0093 reason: a file still to remove', private.unfinished_account_reason(test.uid(34)) = 'data');
  perform test.rec('0093 reason: no such account', private.unfinished_account_reason(gen_random_uuid()) = 'gone');
  perform test.rec('0093 reason: a confirmed account of the suite',
                   private.unfinished_account_reason(test.uid(1)) = 'confirmed');

  -- ---- the counts, before anything goes: by reason, no id or address -----------------------------------------------
  r := private.unfinished_accounts_report();
  perform test.rec('0093 report: four would go', (r ->> 'would_go')::int = 4);
  perform test.rec('0093 report: the kept, by reason (only accounts never confirmed and never signed in)',
                   r -> 'kept' = '{"recent": 2, "confirmed": 1, "invited": 1, "provider": 2, "session": 1, "data": 6,
                                   "files": 2, "no_email": 1, "other_kind": 3}'::jsonb);
  perform test.rec('0093 report: names nobody', r::text !~ '@' and r::text !~ test.uid(10)::text);

  -- The runbook's read-only query before applying (docs/MIGRATIONS.md, "Release 0093"), copied as it stands there:
  -- it must give the same numbers as the function. Change both together.
  with fk as (
    select c.conrelid::regclass::text as rel, a.attname as col
      from pg_constraint c
      join pg_class t on t.oid = c.conrelid
      join pg_namespace n on n.oid = t.relnamespace
      cross join lateral unnest(c.conkey, c.confkey) as k(own, ref)
      join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.own
      join pg_attribute fa on fa.attrelid = c.confrelid and fa.attnum = k.ref
     where c.contype = 'f' and c.confrelid in ('auth.users'::regclass, 'public.profiles'::regclass)
       and fa.attname = 'id' and n.nspname <> 'auth'
       and c.conrelid not in ('public.profiles'::regclass, 'private.account_deletions'::regclass)
  ), reasons as (
    select case
      when coalesce(btrim(u.email), '') = '' then 'no_email'
      when u.phone_confirmed_at is not null or u.confirmed_at is not null then 'confirmed'
      when u.invited_at is not null then 'invited'
      when coalesce(u.is_anonymous, false) or coalesce(u.is_sso_user, false) or u.deleted_at is not null then 'other_kind'
      when coalesce(greatest(u.created_at, u.updated_at, u.confirmation_sent_at, u.recovery_sent_at,
                             u.email_change_sent_at, u.reauthentication_sent_at), now()) > now() - interval '7 days'
        then 'recent'
      when exists (select 1 from auth.identities i where i.user_id = u.id and i.provider is distinct from 'email')
        then 'provider'
      when exists (select 1 from auth.sessions s where s.user_id = u.id) then 'session'
      when exists (select 1 from public.profiles p
                    where p.id = u.id and (p.avatar_path is not null or p.active_household_id is not null)) then 'data'
      when exists (select 1 from storage.objects o
                    where o.owner = u.id or o.name like u.id::text || '/%' or to_jsonb(o) ->> 'owner_id' = u.id::text)
        then 'files'
      when exists (select 1 from fk
                    where (xpath('/row/e/text()', query_to_xml(
                             format('select exists (select 1 from %s x where x.%I = %L) as e', fk.rel, fk.col, u.id),
                             false, true, '')))[1]::text = 'true') then 'data'
      else 'would_go' end as reason
    from auth.users u
    where u.email_confirmed_at is null and u.last_sign_in_at is null)
  select jsonb_object_agg(x.reason, x.n) into q
    from (select reason, count(*) as n from reasons group by reason) x;
  perform test.rec('0093 report: the runbook''s read-only query gives the same numbers as the function',
                   q = (r -> 'kept') || jsonb_build_object('would_go', (r ->> 'would_go')::int));

  -- ---- the job: oldest first, at most the limit, again and again ---------------------------------------------------
  r := private.unfinished_accounts_purge(2);
  perform test.rec('0093 purge: at most the limit, and says so',
                   r = '{"deleted": 2, "kept": 0, "busy": 0, "failed": 0}'::jsonb);
  perform test.rec('0093 purge: the oldest first',
                   not test.uf_exists(30) and not test.uf_exists(31) and test.uf_exists(32) and test.uf_exists(10));
  r := private.unfinished_accounts_purge();
  perform test.rec('0093 purge: the next run takes the rest', (r ->> 'deleted')::int = 2
                   and not test.uf_exists(32) and not test.uf_exists(10));
  r := private.unfinished_accounts_purge();
  perform test.rec('0093 purge: once nothing is left it deletes nothing',
                   r = '{"deleted": 0, "kept": 0, "busy": 0, "failed": 0}'::jsonb);
  perform test.rec('0093 purge: the report agrees', (private.unfinished_accounts_report() ->> 'would_go')::int = 0);

  -- what went with them, through the same cascades as Auth's own delete
  perform test.rec('0093 purge: their profile went with them',
                   not exists (select 1 from public.profiles where id in (test.uid(10), test.uid(30), test.uid(31), test.uid(32))));
  perform test.rec('0093 purge: their identities went with them',
                   not exists (select 1 from auth.identities where user_id in (test.uid(10), test.uid(30), test.uid(31), test.uid(32))));
  perform test.rec('0093 purge: no lease of 0085 is left behind',
                   not exists (select 1 from private.account_deletions where user_id in (test.uid(10), test.uid(30), test.uid(31), test.uid(32))));

  -- every account that must stay is still there, and so is everything it holds
  select bool_and(test.uf_exists(k)) into ok from unnest(kept) k;
  perform test.rec('0093 purge: every account that must stay is still there', ok);
  perform test.rec('0093 purge: the confirmed accounts of the suite are still there',
                   test.uf_exists(1) and test.uf_exists(2));
  perform test.rec('0093 purge: the household member, the bottle and the files are untouched',
                   exists (select 1 from public.household_members where user_id = test.uid(20))
                   and exists (select 1 from public.bottles where added_by = test.uid(21))
                   and (select count(*) from storage.objects where name like 'aaaaaaaa-0000-0000-0000-00000000002_/%') = 2);
  perform test.rec('0093 purge: no lease was taken for an account that stays',
                   not exists (select 1 from private.account_deletions where user_id = any (
                     select test.uid(k) from unnest(kept) k)));

  -- ---- the 7 days are counted from the last code: the account of day 6 goes 7 days after it ------------------------
  update auth.users set confirmation_sent_at = now() - interval '7 days 1 hour', updated_at = now() - interval '7 days 1 hour'
   where id = test.uid(12);
  perform test.rec('0093 purge: the account of a repeated sign-up goes 7 days after its last code',
                   (private.unfinished_accounts_purge() ->> 'deleted')::int = 1 and not test.uf_exists(12));

  -- ---- arguments -------------------------------------------------------------------------------------------------
  perform test.rec('0093 purge: a limit of 0 is refused',
                   test.error_of('select private.unfinished_accounts_purge(0)') like '22023:%');
  perform test.rec('0093 purge: a limit above 200 is refused',
                   test.error_of('select private.unfinished_accounts_purge(201)') like '22023:%');
  perform test.rec('0093 purge: no limit is refused',
                   test.error_of('select private.unfinished_accounts_purge(null)') like '22023:%');

  -- ---- privileges: the owner only ----------------------------------------------------------------------------------
  foreach fn in array array['private.unfinished_account_reason(uuid)', 'private.unfinished_accounts_report()',
                            'private.unfinished_accounts_purge(int)']::regprocedure[] loop
    perform test.rec('0093 privileges: ' || fn::text || ' is for no client role and not the server',
                     not has_function_privilege('anon', fn, 'execute')
                     and not has_function_privilege('authenticated', fn, 'execute')
                     and not has_function_privilege('service_role', fn, 'execute'));
    perform test.rec('0093 privileges: ' || fn::text || ' is security definer with an empty search_path',
                     exists (select 1 from pg_proc p where p.oid = fn and p.prosecdef
                               and 'search_path=""' = any (p.proconfig)));
  end loop;
  perform test.as_user(1);
  perform test.rec('0093 privileges: a signed-in person cannot run the job',
                   test.error_of('select private.unfinished_accounts_purge()') like '42501:%');
  perform test.as_anon();
  perform test.rec('0093 privileges: a visitor cannot read the counts',
                   test.error_of('select private.unfinished_accounts_report()') like '42501:%');
  perform test.as_service();
  perform test.rec('0093 privileges: the server cannot run the job either',
                   test.error_of('select private.unfinished_accounts_purge()') like '42501:%');
  perform test.su();
end $$;

rollback;
