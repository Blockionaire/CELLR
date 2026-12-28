begin;
-- Unfinished accounts are deleted after 7 days (20270112000093): a sign-in code sent to an e-mail address and never
-- entered, never signed in, an untouched profile, nothing of theirs anywhere. Every case that must stay, the order, the
-- limit and the place in the list of the job, that it can run again, that one account's failure is its own, the check
-- System health sees, the counts by reason, and that no client role can call any of it. Races between sessions:
-- scripts/db-unfinished-accounts-concurrency.sh.

-- An account as Supabase Auth makes it when someone asks for a sign-in code and never enters it: the auth.users row,
-- with the code's send recorded at once, the ordinary role and audience, and the app metadata Auth writes for an
-- e-mail sign-up (our trigger adds its empty profile), and its 'email' identity. p_age: how long ago it was made and
-- the code sent; p_meta: user metadata; p_code false: made without a code (as an administrator can).
create function test.uf_user(n int, p_age interval, p_meta jsonb default '{}', p_code boolean default true)
  returns uuid language plpgsql as $$
begin
  insert into auth.users (id, email, created_at, updated_at, confirmation_sent_at, raw_app_meta_data,
                          raw_user_meta_data, role, aud)
  values (test.uid(n), 'uf' || n || '@unfinished.test', now() - p_age, now() - p_age,
          case when p_code then now() - p_age end, '{"provider": "email", "providers": ["email"]}', p_meta,
          'authenticated', 'authenticated');
  insert into auth.identities (provider_id, user_id, identity_data, provider)
  values (test.uid(n)::text, test.uid(n), jsonb_build_object('sub', test.uid(n)::text), 'email');
  return test.uid(n);
end $$;

create function test.uf_exists(n int) returns boolean language sql as $$
  select exists (select 1 from auth.users where id = test.uid(n))
$$;

-- The runbook's read-only count before applying (docs/MIGRATIONS.md, "Release 0093"), copied as it stands there: it
-- must give the same numbers as the function. Change both together.
create function test.uf_runbook() returns jsonb language plpgsql as $$
declare q jsonb;
begin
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
      when u.created_at is null then 'no_created_at'
      when not coalesce(private.is_signup_allowed(u.email), false) then 'signup_closed'
      when u.banned_until is not null or u.role is distinct from 'authenticated' or u.aud is distinct from 'authenticated'
           or coalesce(u.is_super_admin, false)
        then 'admin_state'
      when u.raw_app_meta_data is distinct from '{"provider": "email", "providers": ["email"]}'::jsonb then 'app_metadata'
      when u.confirmation_sent_at is null then 'no_code_sent'
      when jsonb_typeof(coalesce(u.raw_user_meta_data, '{}'::jsonb)) <> 'object'
           or exists (select 1 from jsonb_each(case when jsonb_typeof(u.raw_user_meta_data) = 'object'
                                                    then u.raw_user_meta_data else '{}'::jsonb end) e
                       where not coalesce((e.key = 'sub' and e.value = to_jsonb(u.id::text))
                                          or (e.key = 'email' and lower(e.value #>> '{}') = lower(u.email))
                                          or (e.key in ('email_verified', 'phone_verified') and e.value = 'false'::jsonb),
                                          false))
        then 'metadata'
      when coalesce(u.email_change, '') <> '' or u.email_change_sent_at is not null then 'email_change'
      when coalesce(u.phone, '') <> '' or coalesce(u.phone_change, '') <> '' then 'phone'
      when coalesce(greatest(u.created_at, u.updated_at, u.confirmation_sent_at, u.recovery_sent_at,
                             u.email_change_sent_at, u.reauthentication_sent_at), now()) > now() - interval '7 days'
        then 'recent'
      when exists (select 1 from auth.identities i where i.user_id = u.id and i.provider is distinct from 'email')
        then 'provider'
      when not exists (select 1 from auth.identities i where i.user_id = u.id and i.provider = 'email')
        then 'no_identity'
      when exists (select 1 from auth.sessions s where s.user_id = u.id) then 'session'
      when not exists (select 1 from public.profiles p where p.id = u.id) then 'no_profile'
      when exists (select 1 from public.profiles p cross join lateral to_jsonb(p) pj
                    where p.id = u.id
                      and ((pj -> 'updated_at') is distinct from (pj -> 'created_at')
                           or coalesce(pj ->> 'locale', 'en') <> 'en'
                           or ((pj ->> 'display_name') is not null
                               and (pj ->> 'display_name') is distinct from
                                   nullif(btrim(coalesce(u.raw_user_meta_data ->> 'display_name', '')), ''))
                           or exists (select 1 from jsonb_each(pj - array['id', 'display_name', 'locale', 'friend_code',
                                                                          'created_at', 'updated_at']) e
                                       where e.value <> 'null'::jsonb))) then 'profile'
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
  return q;
end $$;

do $$
declare
  h1 uuid; cp uuid; cw uuid; v uuid; r jsonb; q jsonb; ok boolean; fn regprocedure; n int;
  go_now int[] := array[10, 30, 31, 32, 70];
  stay_ids int[] := array[11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 33, 34, 40,
                      42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 52, 53, 54, 56, 57, 71, 72, 73, 74, 75, 76, 78, 79, 80,
                      81, 82, 83];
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
  -- what Auth itself writes in user metadata (the id, the address in any case, nothing verified) keeps nothing
  perform test.uf_user(31, interval '9 days 2 hours',
                       jsonb_build_object('sub', test.uid(31)::text, 'email', 'UF31@Unfinished.test',
                                          'email_verified', false, 'phone_verified', false));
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
  -- no positive evidence of an unfinished sign-up: kept
  perform test.uf_user(42, interval '30 days');                                         -- made by an administrator:
  update auth.users set confirmation_sent_at = null where id = test.uid(42);           -- no code was ever sent
  perform test.uf_user(43, interval '30 days');                                         -- a change of address pending
  update auth.users set email_change = 'other43@unfinished.test' where id = test.uid(43);
  perform test.uf_user(44, interval '30 days');                                         -- a change of address mailed
  update auth.users set email_change_sent_at = now() - interval '29 days' where id = test.uid(44);
  perform test.uf_user(45, interval '30 days');                                         -- a phone number
  update auth.users set phone = '31600000045' where id = test.uid(45);
  perform test.uf_user(46, interval '30 days');                                         -- Auth made it another way
  update auth.users set raw_app_meta_data = '{"provider": "apple", "providers": ["apple"]}' where id = test.uid(46);
  perform test.uf_user(47, interval '30 days');                                         -- no identity at all
  delete from auth.identities where user_id = test.uid(47);
  perform test.uf_user(48, interval '30 days');                                         -- no profile
  delete from public.profiles where id = test.uid(48);
  -- a profile that is not the trigger's, untouched one
  perform test.uf_user(49, interval '30 days');                                         -- a display name given
  update public.profiles set display_name = 'Someone Else' where id = test.uid(49);
  perform test.uf_user(50, interval '30 days');                                         -- an account name
  update public.profiles set handle = 'uf_fifty' where id = test.uid(50);
  perform test.uf_user(51, interval '30 days');                                         -- a language chosen
  update public.profiles set locale = 'nl' where id = test.uid(51);
  perform test.uf_user(52, interval '30 days');                                         -- a choice about the catalogue
  update public.profiles set catalog_contribute = false where id = test.uid(52);
  perform test.uf_user(53, interval '30 days');                                         -- an invitation dismissed
  update public.profiles set bottle_photo_invite_dismissed_at = now() where id = test.uid(53);
  perform test.uf_user(54, interval '30 days');                                         -- changed and changed back:
  update public.profiles set created_at = now() - interval '30 days' where id = test.uid(54); -- updated_at moved on
  alter table public.profiles add column uf_later_choice text;                          -- a column added later
  perform test.uf_user(56, interval '30 days');
  update public.profiles set uf_later_choice = 'dark' where id = test.uid(56);
  perform test.uf_user(57, interval '30 days');                                         -- a friend request to them
  insert into public.friendships (requester, addressee) values (test.uid(1), test.uid(57));
  -- made by an administrator without a code, a code asked for its address 10 days later, and never used: unfinished
  -- like any other (whoever made it; deleting it loses nothing)
  perform test.uf_user(70, interval '30 days 1 hour', '{}', false);
  update auth.users set confirmation_sent_at = now() - interval '20 days', updated_at = now() - interval '20 days'
   where id = test.uid(70);
  -- user metadata our sign-up never writes: kept
  perform test.uf_user(40, interval '7 days 12 hours', '{"display_name": "Ann"}');     -- metadata our sign-up never
                                                                                        -- writes (a display name)
  perform test.uf_user(76, interval '30 days', '{"plan": "pro"}');                     -- any other key
  -- an administrator's mark on it: kept
  perform test.uf_user(71, interval '30 days');                                         -- banned for 30 days more
  update auth.users set banned_until = now() + interval '30 days' where id = test.uid(71);
  perform test.uf_user(72, interval '30 days');                                         -- a ban that ended
  update auth.users set banned_until = now() - interval '20 days' where id = test.uid(72);
  perform test.uf_user(73, interval '30 days');                                         -- another role
  update auth.users set role = 'supabase_admin' where id = test.uid(73);
  perform test.uf_user(75, interval '30 days');                                         -- super admin
  update auth.users set is_super_admin = true where id = test.uid(75);
  -- app metadata that is not exactly what Auth writes for an e-mail sign-up: kept
  perform test.uf_user(74, interval '30 days');                                         -- a key more
  update auth.users set raw_app_meta_data = '{"provider": "email", "providers": ["email"], "tier": "staff"}'
   where id = test.uid(74);
  perform test.uf_user(78, interval '30 days');                                         -- a provider more
  update auth.users set raw_app_meta_data = '{"provider": "email", "providers": ["email", "google"]}'
   where id = test.uid(78);
  perform test.uf_user(79, interval '30 days');                                         -- providers a string
  update auth.users set raw_app_meta_data = '{"provider": "email", "providers": "email"}' where id = test.uid(79);
  perform test.uf_user(80, interval '30 days');                                         -- none at all (null)
  update auth.users set raw_app_meta_data = null where id = test.uid(80);
  perform test.uf_user(81, interval '30 days');                                         -- the provider missing
  update auth.users set raw_app_meta_data = '{"providers": ["email"]}' where id = test.uid(81);
  perform test.uf_user(83, interval '30 days');                                         -- no time it was made
  update auth.users set created_at = null where id = test.uid(83);
  -- a code asked while sign-up was open, sign-up limited to a list without the address afterwards, seven days on:
  -- its owner could not sign up again, so it is kept. (The list holds every other address of this test, which keeps
  -- them as they were, and lets the accounts made below in.)
  perform test.uf_user(82, interval '30 days');
  update auth.users set email = 'uf82@closed.test' where id = test.uid(82);
  perform test.rec('0093 reason: while sign-up is open, the address of 82 may sign up',
                   private.unfinished_account_reason(test.uid(82)) is null);
  insert into private.allowed_signups (entry) values ('@unfinished.test'), ('@example.test');

  -- ---- why each stays ----------------------------------------------------------------------------------------------
  perform test.rec('0093 reason: an unfinished account 8 days old may go',
                   private.unfinished_account_reason(test.uid(10)) is null);
  perform test.rec('0093 reason: what Auth writes in user metadata keeps nothing',
                   private.unfinished_account_reason(test.uid(31)) is null);
  perform test.rec('0093 reason: a display name in user metadata, which our sign-up never writes',
                   private.unfinished_account_reason(test.uid(40)) = 'metadata');
  perform test.rec('0093 reason: any other key in user metadata',
                   private.unfinished_account_reason(test.uid(76)) = 'metadata');
  perform test.rec('0093 reason: made by an administrator, a code asked for its address later, never used: may go',
                   private.unfinished_account_reason(test.uid(70)) is null);
  perform test.rec('0093 reason: banned for longer than 7 days', private.unfinished_account_reason(test.uid(71)) = 'admin_state');
  perform test.rec('0093 reason: a ban that ended', private.unfinished_account_reason(test.uid(72)) = 'admin_state');
  perform test.rec('0093 reason: a role other than the ordinary one',
                   private.unfinished_account_reason(test.uid(73)) = 'admin_state');
  perform test.rec('0093 reason: app metadata with a key more', private.unfinished_account_reason(test.uid(74)) = 'app_metadata');
  perform test.rec('0093 reason: app metadata with a provider more',
                   private.unfinished_account_reason(test.uid(78)) = 'app_metadata');
  perform test.rec('0093 reason: app metadata whose providers is a string',
                   private.unfinished_account_reason(test.uid(79)) = 'app_metadata');
  perform test.rec('0093 reason: no app metadata', private.unfinished_account_reason(test.uid(80)) = 'app_metadata');
  perform test.rec('0093 reason: app metadata without the provider',
                   private.unfinished_account_reason(test.uid(81)) = 'app_metadata');
  perform test.rec('0093 reason: super admin', private.unfinished_account_reason(test.uid(75)) = 'admin_state');
  perform test.rec('0093 reason: a code asked while sign-up was open, sign-up closed to the address afterwards',
                   private.unfinished_account_reason(test.uid(82)) = 'signup_closed');
  perform test.rec('0093 reason: no time it was made (its age cannot be told)',
                   private.unfinished_account_reason(test.uid(83)) = 'no_created_at');
  -- account 10 changed for a moment, and put back
  update auth.users set aud = 'other' where id = test.uid(10);
  perform test.rec('0093 reason: an audience other than the ordinary one',
                   private.unfinished_account_reason(test.uid(10)) = 'admin_state');
  update auth.users set aud = 'authenticated', role = null where id = test.uid(10);
  perform test.rec('0093 reason: no role at all', private.unfinished_account_reason(test.uid(10)) = 'admin_state');
  update auth.users set role = 'authenticated', raw_app_meta_data = '"email"' where id = test.uid(10);
  perform test.rec('0093 reason: app metadata that is no object (and nothing errs)',
                   private.unfinished_account_reason(test.uid(10)) = 'app_metadata');
  update auth.users set raw_app_meta_data = '{"provider": "email", "providers": ["email"]}', raw_user_meta_data = '[1]'
   where id = test.uid(10);
  perform test.rec('0093 reason: user metadata that is no object (and nothing errs)',
                   private.unfinished_account_reason(test.uid(10)) = 'metadata');
  update auth.users set raw_user_meta_data = '{"email": null}' where id = test.uid(10);
  perform test.rec('0093 reason: an address in user metadata that is none',
                   private.unfinished_account_reason(test.uid(10)) = 'metadata');
  update auth.users set raw_user_meta_data = '{}' where id = test.uid(10);
  perform test.rec('0093 reason: account 10 is put back as it was', private.unfinished_account_reason(test.uid(10)) is null);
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
  perform test.rec('0093 reason: a profile photo', private.unfinished_account_reason(test.uid(25)) = 'profile');
  perform test.rec('0093 reason: no address', private.unfinished_account_reason(test.uid(26)) = 'no_email');
  perform test.rec('0093 reason: anonymous', private.unfinished_account_reason(test.uid(27)) = 'other_kind');
  perform test.rec('0093 reason: single sign-on', private.unfinished_account_reason(test.uid(28)) = 'other_kind');
  perform test.rec('0093 reason: soft-deleted by Auth',
                   private.unfinished_account_reason(test.uid(29)) = 'other_kind');
  perform test.rec('0093 reason: a row in a table added later', private.unfinished_account_reason(test.uid(33)) = 'data');
  perform test.rec('0093 reason: a file still to remove', private.unfinished_account_reason(test.uid(34)) = 'data');
  perform test.rec('0093 reason: made by an administrator, no code ever sent',
                   private.unfinished_account_reason(test.uid(42)) = 'no_code_sent');
  perform test.rec('0093 reason: a change of address pending',
                   private.unfinished_account_reason(test.uid(43)) = 'email_change');
  perform test.rec('0093 reason: a change of address mailed',
                   private.unfinished_account_reason(test.uid(44)) = 'email_change');
  perform test.rec('0093 reason: a phone number', private.unfinished_account_reason(test.uid(45)) = 'phone');
  perform test.rec('0093 reason: made by Auth another way than e-mail',
                   private.unfinished_account_reason(test.uid(46)) = 'app_metadata');
  perform test.rec('0093 reason: no e-mail identity', private.unfinished_account_reason(test.uid(47)) = 'no_identity');
  perform test.rec('0093 reason: no profile', private.unfinished_account_reason(test.uid(48)) = 'no_profile');
  perform test.rec('0093 reason: a display name other than the one of the sign-up',
                   private.unfinished_account_reason(test.uid(49)) = 'profile');
  perform test.rec('0093 reason: an account name', private.unfinished_account_reason(test.uid(50)) = 'profile');
  perform test.rec('0093 reason: a language chosen', private.unfinished_account_reason(test.uid(51)) = 'profile');
  perform test.rec('0093 reason: a choice about the catalogue, also "no"',
                   private.unfinished_account_reason(test.uid(52)) = 'profile');
  perform test.rec('0093 reason: an invitation dismissed', private.unfinished_account_reason(test.uid(53)) = 'profile');
  perform test.rec('0093 reason: a profile ever updated', private.unfinished_account_reason(test.uid(54)) = 'profile');
  perform test.rec('0093 reason: a column a later migration adds, with a value',
                   private.unfinished_account_reason(test.uid(56)) = 'profile');
  perform test.rec('0093 reason: a friend request to them', private.unfinished_account_reason(test.uid(57)) = 'data');
  perform test.rec('0093 reason: no such account', private.unfinished_account_reason(gen_random_uuid()) = 'gone');
  perform test.rec('0093 reason: a confirmed account of the suite',
                   private.unfinished_account_reason(test.uid(1)) = 'confirmed');

  -- ---- the counts, before anything goes: by reason, no id or address -----------------------------------------------
  r := private.unfinished_accounts_report();
  perform test.rec('0093 report: five would go', (r ->> 'would_go')::int = 5);
  perform test.rec('0093 report: the kept, by reason (only accounts never confirmed and never signed in)',
                   r -> 'kept' = '{"recent": 2, "confirmed": 1, "invited": 1, "provider": 2, "session": 1, "data": 6,
                                   "files": 2, "no_email": 1, "other_kind": 3, "no_code_sent": 1, "email_change": 2,
                                   "phone": 1, "no_identity": 1, "no_profile": 1, "profile": 8, "admin_state": 4,
                                   "app_metadata": 6, "metadata": 2, "signup_closed": 1,
                                   "no_created_at": 1}'::jsonb);
  perform test.rec('0093 report: names nobody', r::text !~ '@' and r::text !~ test.uid(10)::text);
  q := test.uf_runbook();
  perform test.rec('0093 report: the runbook''s read-only query gives the same numbers as the function',
                   q = (r -> 'kept') || jsonb_build_object('would_go', (r ->> 'would_go')::int));

  -- ---- as installed the purge is switched off: it does nothing, also when run by hand --------------------------------
  r := private.unfinished_accounts_purge();
  perform test.rec('0093 purge: as installed it is switched off and does nothing, also by hand',
                   r = '{"switched_off": true}'::jsonb and test.uf_exists(10) and test.uf_exists(70)
                   and not exists (select 1 from private.unfinished_accounts_runs));
  perform test.rec('0093 check: switched off, no run: it passes and says so',
                   private.unfinished_accounts_check() = '{"runs": 0, "switched_on": false}'::jsonb);
  if to_regclass('cron.job') is not null then
    execute 'select not exists (select 1 from cron.job where jobname = $1)' into ok using 'unfinished-accounts-purge';
    perform test.rec('0093 schedule: the migration schedules no purge', ok);
    execute 'select exists (select 1 from cron.job where jobname = $1)' into ok using 'unfinished-accounts-check';
    perform test.rec('0093 schedule: it schedules the check', ok);
  end if;
  -- switched on, as the runbook's statement does (without pg_cron's schedule here)
  update private.unfinished_accounts_cursor set switched_on = now();

  -- ---- the job: oldest first, at most the limit, carrying on where it stopped ------------------------------------
  r := private.unfinished_accounts_purge(2);
  perform test.rec('0093 purge: at most the limit, and says so',
                   (r ->> 'deleted')::int = 2 and (r ->> 'busy')::int = 0 and (r ->> 'failed')::int = 0
                   and (r ->> 'at_limit')::boolean and not (r ->> 'at_budget')::boolean);
  perform test.rec('0093 purge: how long the oldest account that may go has waited (70: its last code 20 days ago)',
                   (r ->> 'oldest_may_go_hours')::int = 312
                   and (select oldest_may_go = now() - interval '13 days'
                          from private.unfinished_accounts_runs order by id desc limit 1));
  perform test.rec('0093 purge: the oldest first (70, then the 30-day accounts that stay, then 30)',
                   not test.uf_exists(70) and not test.uf_exists(30) and test.uf_exists(31) and test.uf_exists(32)
                   and test.uf_exists(10));
  perform test.rec('0093 purge: stopped at its limit, it keeps only a time: the one before the group it stopped in',
                   (select after_created = now() - interval '30 days' from private.unfinished_accounts_cursor));
  perform test.rec('0093 purge: every candidate looked at is counted',
                   (r ->> 'examined')::int = (r ->> 'deleted')::int + (r ->> 'kept')::int);
  r := private.unfinished_accounts_purge();
  -- (40, kept for its metadata, comes after them)
  perform test.rec('0093 purge: the next run carries on after that time and takes the rest',
                   (r ->> 'deleted')::int = 3 and (r ->> 'kept')::int = 1 and not (r ->> 'at_limit')::boolean
                   and not test.uf_exists(31) and not test.uf_exists(32) and not test.uf_exists(10));
  perform test.rec('0093 purge: at the end of the list it starts at the oldest next time',
                   (select after_created is null from private.unfinished_accounts_cursor));
  r := private.unfinished_accounts_purge();
  perform test.rec('0093 purge: once nothing is left it deletes nothing',
                   (r ->> 'deleted')::int = 0 and (r ->> 'failed')::int = 0 and (r ->> 'examined')::int > 0
                   and r -> 'oldest_may_go_hours' = 'null'::jsonb);
  perform test.rec('0093 purge: the report agrees', (private.unfinished_accounts_report() ->> 'would_go')::int = 0);
  perform test.rec('0093 purge: each run wrote its counts, and nothing else',
                   (select count(*) from private.unfinished_accounts_runs) = 3
                   and (select sum(deleted) from private.unfinished_accounts_runs) = 5
                   and (select bool_and(examined = deleted + kept + busy + failed) from private.unfinished_accounts_runs));

  -- what went with them, through the same cascades as Auth's own delete
  perform test.rec('0093 purge: their profile went with them',
                   not exists (select 1 from public.profiles where id = any (select test.uid(k) from unnest(go_now) k)));
  perform test.rec('0093 purge: their identities went with them',
                   not exists (select 1 from auth.identities where user_id = any (select test.uid(k) from unnest(go_now) k)));
  perform test.rec('0093 purge: no lease of 0085 is left behind',
                   not exists (select 1 from private.account_deletions
                                where user_id = any (select test.uid(k) from unnest(go_now) k)));

  -- every account that must stay is still there, and so is everything it holds
  select bool_and(test.uf_exists(k)) into ok from unnest(stay_ids) k;
  perform test.rec('0093 purge: every account that must stay is still there', ok);
  perform test.rec('0093 purge: the confirmed accounts of the suite are still there',
                   test.uf_exists(1) and test.uf_exists(2));
  perform test.rec('0093 purge: the household member, the bottle, the friend request and the files are untouched',
                   exists (select 1 from public.household_members where user_id = test.uid(20))
                   and exists (select 1 from public.bottles where added_by = test.uid(21))
                   and exists (select 1 from public.friendships where addressee = test.uid(57))
                   and (select count(*) from storage.objects where name like 'aaaaaaaa-0000-0000-0000-00000000002_/%') = 2);
  perform test.rec('0093 purge: no lease was taken for an account that stays',
                   not exists (select 1 from private.account_deletions where user_id = any (
                     select test.uid(k) from unnest(stay_ids) k)));

  -- ---- the 7 days are counted from the last code: the account of day 6 goes 7 days after it ------------------------
  update auth.users set confirmation_sent_at = now() - interval '7 days 1 hour', updated_at = now() - interval '7 days 1 hour'
   where id = test.uid(12);
  perform test.rec('0093 purge: the account of a repeated sign-up goes 7 days after its last code',
                   (private.unfinished_accounts_purge() ->> 'deleted')::int = 1 and not test.uf_exists(12));

  -- ---- 500 accounts that must stay never block one behind them, and a group of equal times is never split ---------
  -- all 500 made at the same moment, so the run's 500th candidate falls inside that group
  insert into auth.users (id, email, created_at, updated_at, confirmation_sent_at, raw_app_meta_data)
  select gen_random_uuid(), 'many' || g || '@unfinished.test', now() - interval '20 days', now() - interval '20 days',
         now() - interval '20 days', '{"provider": "phone"}'
    from generate_series(1, 500) g;
  perform test.uf_user(61, interval '10 days');
  select count(*) into n from auth.users a
   where a.email_confirmed_at is null and a.phone_confirmed_at is null and a.last_sign_in_at is null
     and a.invited_at is null and a.confirmation_sent_at is not null
     and a.created_at < now() - interval '7 days' and a.confirmation_sent_at < now() - interval '7 days'
     and a.created_at <= now() - interval '20 days';
  r := private.unfinished_accounts_purge();
  perform test.rec('0093 purge: a run looks at its 500 and the whole group of the last one''s time, and says so',
                   n > 500 and (r ->> 'examined')::int = n and (r ->> 'deleted')::int = 0 and test.uf_exists(61)
                   and (r ->> 'at_budget')::boolean and not (r ->> 'at_limit')::boolean
                   and (select at_budget from private.unfinished_accounts_runs order by id desc limit 1));
  perform test.rec('0093 purge: it carries on after that group''s time',
                   (select after_created = now() - interval '20 days' from private.unfinished_accounts_cursor));
  r := private.unfinished_accounts_purge();
  perform test.rec('0093 purge: the next run carries on behind them and finds the one that may go',
                   (r ->> 'deleted')::int = 1 and not test.uf_exists(61));
  delete from auth.users where email like 'many%@unfinished.test';
  -- three that may go, made at the same moment, and a limit of one: one each run, none skipped, never stuck
  perform test.uf_user(65, interval '11 days');
  perform test.uf_user(66, interval '11 days');
  perform test.uf_user(67, interval '11 days');
  r := private.unfinished_accounts_purge(1);
  perform test.rec('0093 purge: equal times and its limit: the first goes, and the cursor stays before their group',
                   (r ->> 'deleted')::int = 1 and not test.uf_exists(65) and test.uf_exists(66) and test.uf_exists(67)
                   and (select after_created = now() - interval '30 days' from private.unfinished_accounts_cursor));
  r := private.unfinished_accounts_purge(1);
  perform test.rec('0093 purge: equal times: the next run looks at their group again and the second goes',
                   (r ->> 'deleted')::int = 1 and not test.uf_exists(66) and test.uf_exists(67));
  r := private.unfinished_accounts_purge(1);
  perform test.rec('0093 purge: equal times: and then the third',
                   (r ->> 'deleted')::int = 1 and not test.uf_exists(67));
  r := private.unfinished_accounts_purge(1);
  perform test.rec('0093 purge: equal times: then nothing is left, and it starts at the oldest next time',
                   (r ->> 'deleted')::int = 0
                   and (select after_created is null from private.unfinished_accounts_cursor));

  -- ---- one account's failure is its own, the first look included, and the check job fails on it --------------------
  perform test.rec('0093 check: a run without failures passes', (private.unfinished_accounts_check() ->> 'runs')::int > 0);
  -- the deletion of 62 errs (a trigger on its profile, which the deletion cascades to); 63 is kept for its session
  create function test.uf_refuse() returns trigger language plpgsql as $f$
  begin
    if old.id = test.uid(62) then raise exception 'unfinished test: this deletion is refused'; end if;
    return old;
  end $f$;
  create trigger uf_refuse before delete on public.profiles for each row execute function test.uf_refuse();
  perform test.uf_user(62, interval '10 days');
  perform test.uf_user(63, interval '10 days 1 hour');
  insert into auth.sessions (id, user_id) values (gen_random_uuid(), test.uid(63));
  r := private.unfinished_accounts_purge();
  perform test.rec('0093 purge: an error in one deletion fails that account alone, and the run goes on and counts it',
                   (r ->> 'failed')::int = 1 and (r ->> 'kept')::int >= 1 and (r ->> 'deleted')::int = 0
                   and (r ->> 'examined')::int = (r ->> 'failed')::int + (r ->> 'kept')::int
                   and test.uf_exists(62) and test.uf_exists(63)
                   and (select failed from private.unfinished_accounts_runs order by id desc limit 1) = 1);
  perform test.rec('0093 purge: a failure keeps its SQLSTATE, in the answer and the counts, and never the message',
                   r -> 'failed_states' = '{"P0001": 1}'::jsonb
                   and (select failed_states from private.unfinished_accounts_runs order by id desc limit 1) = '{"P0001": 1}'::jsonb
                   and (select count(*) from private.unfinished_accounts_runs x
                         where x.failed_states::text like '%refused%') = 0);
  perform test.rec('0093 check: a run had a failure: the check job fails, with counts and SQLSTATEs only',
                   test.error_of('select private.unfinished_accounts_check()')
                     ~ '^P0001:unfinished_accounts_failed: 1 of [0-9]+ looked at failed in the last 24 hours \(SQLSTATE P0001: 1\)$');
  drop trigger uf_refuse on public.profiles;
  r := private.unfinished_accounts_purge();
  perform test.rec('0093 purge: once that is mended the account goes, with no failure and no SQLSTATE',
                   (r ->> 'deleted')::int = 1 and (r ->> 'failed')::int = 0 and r -> 'failed_states' = '{}'::jsonb
                   and not test.uf_exists(62));
  -- with more than 500 candidates the account that fails comes round only every few runs: a clean newest run does not
  -- hide a failure of the last 24 hours
  perform test.rec('0093 check: a clean newest run after a failing one: the check job still fails',
                   test.error_of('select private.unfinished_accounts_check()') like 'P0001:unfinished_accounts_failed: 1 of %');
  update private.unfinished_accounts_runs set ran_at = now() - interval '25 hours' where failed > 0;
  perform test.rec('0093 check: once the failure is more than 24 hours old, it passes again',
                   (private.unfinished_accounts_check() ->> 'runs')::int > 0);
  -- the first look errs too: a Storage whose owner_id it cannot compare fails every account that gets that far (64,
  -- and those kept for their data). Altering storage.objects needs its owner: the permission suite's database (every
  -- pull request) runs this; on the real Supabase stack Storage owns the table and this part is left out.
  if exists (select 1 from pg_catalog.pg_class c
              where c.oid = 'storage.objects'::regclass and pg_catalog.pg_has_role(c.relowner, 'USAGE')) then
    alter table storage.objects add column owner_id int;
    perform test.uf_user(64, interval '10 days');
    r := private.unfinished_accounts_purge();
    perform test.rec('0093 purge: an error in the first look fails that account alone, and the run goes on',
                     (r ->> 'failed')::int >= 1 and (r ->> 'deleted')::int = 0 and test.uf_exists(64) and test.uf_exists(63)
                     and (r ->> 'examined')::int = (r ->> 'failed')::int + (r ->> 'kept')::int
                     and (select sum(e.value::int) from jsonb_each_text(r -> 'failed_states') e) = (r ->> 'failed')::int);
    alter table storage.objects drop column owner_id;
    r := private.unfinished_accounts_purge();
    perform test.rec('0093 purge: once Storage is mended that account goes as well',
                     (r ->> 'deleted')::int = 1 and not test.uf_exists(64));
    update private.unfinished_accounts_runs set ran_at = now() - interval '25 hours' where failed > 0;
  end if;
  -- no run recorded for 2 hours: a run cancelled (a statement timeout) or ended in an error is undone whole and writes
  -- no counts (scripts/db-unfinished-accounts-concurrency.sh cancels one for real); the check job must not read the
  -- old counts as a pass
  perform test.rec('0093 check: a run recorded within 2 hours passes', (private.unfinished_accounts_check() ->> 'runs')::int > 0);
  update private.unfinished_accounts_runs set ran_at = ran_at - interval '2 hours 1 minute';
  update private.unfinished_accounts_cursor set switched_on = now() - interval '3 days';
  perform test.rec('0093 check: switched on, no run recorded in the last 2 hours: the check job fails',
                   test.error_of('select private.unfinished_accounts_check()') = 'P0001:unfinished_accounts_stale: no run recorded in the last 2 hours');
  update private.unfinished_accounts_cursor set switched_on = null;
  perform test.rec('0093 check: switched off, no run is expected: it passes and says so',
                   (private.unfinished_accounts_check() ->> 'switched_on')::boolean = false);
  delete from private.unfinished_accounts_runs;
  update private.unfinished_accounts_cursor set switched_on = now() - interval '1 hour 59 minutes';
  perform test.rec('0093 check: switched on less than 2 hours ago, before its first run: it passes',
                   private.unfinished_accounts_check() = '{"runs": 0, "switched_on": true}'::jsonb);
  update private.unfinished_accounts_cursor set switched_on = now() - interval '2 hours 1 minute';
  perform test.rec('0093 check: switched on more than 2 hours ago and no run ever recorded: the check job fails',
                   test.error_of('select private.unfinished_accounts_check()') = 'P0001:unfinished_accounts_stale: no run recorded in the last 2 hours');
  update private.unfinished_accounts_cursor set switched_on = now() - interval '3 days';
  -- many accounts that stay: every run stops at the 500 it may look at, and nobody waits to go. That alone passes.
  insert into private.unfinished_accounts_runs (examined, deleted, kept, busy, failed, at_limit, at_budget)
  select 500, 0, 500, 0, 0, false, true from generate_series(1, 24);
  r := private.unfinished_accounts_check();
  perform test.rec('0093 check: 24 runs at the 500 with nobody waiting to go pass, and say so',
                   (r ->> 'at_budget')::int = 24 and (r ->> 'at_limit')::int = 0 and r -> 'oldest_may_go_hours' = 'null'::jsonb);
  -- ... and once an account that may go has waited more than a day behind them, the check job fails
  update private.unfinished_accounts_runs set oldest_may_go = now() - interval '30 hours';
  perform test.rec('0093 check: 24 runs at the 500 while an account that may go waits 30 hours: the check job fails',
                   test.error_of('select private.unfinished_accounts_check()') = 'P0001:unfinished_accounts_backlog: the last 24 runs all stopped at a limit (0 at the accounts to delete, 24 at the 500 to look at), and the oldest account that may go did so 30 hours ago');
  delete from private.unfinished_accounts_runs;
  -- a backlog that does not shrink: the last 24 runs all stopped at the accounts they may delete
  insert into private.unfinished_accounts_runs (examined, deleted, kept, busy, failed, at_limit, oldest_may_go)
  select 50, 50, 0, 0, 0, true, now() - interval '10 hours' from generate_series(1, 24);
  perform test.rec('0093 check: 24 runs at their limit, the oldest waiting 10 hours: it passes, and says how long',
                   (private.unfinished_accounts_check() ->> 'oldest_may_go_hours')::int = 10);
  update private.unfinished_accounts_runs set oldest_may_go = now() - interval '23 hours 50 minutes';
  perform test.rec('0093 check: waiting 23 hours 50 minutes (shown as 24) is not yet more than a day: it passes',
                   (private.unfinished_accounts_check() ->> 'oldest_may_go_hours')::int = 24);
  update private.unfinished_accounts_runs set oldest_may_go = now() - interval '24 hours 10 minutes';
  perform test.rec('0093 check: waiting 24 hours 10 minutes (also shown as 24) is: the check job fails',
                   test.error_of('select private.unfinished_accounts_check()') like 'P0001:unfinished_accounts_backlog: % did so 24 hours ago');
  update private.unfinished_accounts_runs set oldest_may_go = now() - interval '30 hours';
  perform test.rec('0093 check: 24 runs in a row at their limit, the oldest waiting 30 hours: the check job fails',
                   test.error_of('select private.unfinished_accounts_check()') = 'P0001:unfinished_accounts_backlog: the last 24 runs all stopped at a limit (24 at the accounts to delete, 0 at the 500 to look at), and the oldest account that may go did so 30 hours ago');
  insert into private.unfinished_accounts_runs (examined, deleted, kept, busy, failed, at_limit) values (10, 3, 7, 0, 0, false);
  perform test.rec('0093 check: one run that got through it all, and it passes again',
                   (private.unfinished_accounts_check() ->> 'at_limit')::int = 23);

  -- ---- arguments -------------------------------------------------------------------------------------------------
  perform test.rec('0093 purge: a limit of 0 is refused',
                   test.error_of('select private.unfinished_accounts_purge(0)') like '22023:%');
  perform test.rec('0093 purge: a limit above 200 is refused',
                   test.error_of('select private.unfinished_accounts_purge(201)') like '22023:%');
  perform test.rec('0093 purge: no limit is refused',
                   test.error_of('select private.unfinished_accounts_purge(null)') like '22023:%');

  -- ---- privileges: the owner only ----------------------------------------------------------------------------------
  foreach fn in array array['private.unfinished_account_reason(uuid)', 'private.unfinished_accounts_report()',
                            'private.unfinished_accounts_purge(int)', 'private.unfinished_accounts_check()']::regprocedure[] loop
    perform test.rec('0093 privileges: ' || fn::text || ' is for no client role and not the server',
                     not has_function_privilege('anon', fn, 'execute')
                     and not has_function_privilege('authenticated', fn, 'execute')
                     and not has_function_privilege('service_role', fn, 'execute'));
    perform test.rec('0093 privileges: ' || fn::text || ' is security definer with an empty search_path',
                     exists (select 1 from pg_proc p where p.oid = fn and p.prosecdef
                               and 'search_path=""' = any (p.proconfig)));
    perform test.rec('0093 row security: ' || fn::text || ' errs rather than read what row security would hide',
                     exists (select 1 from pg_proc p where p.oid = fn and 'row_security=off' = any (p.proconfig)));
  end loop;
  -- the mechanism, where this role may make a role for it: a definer that does not bypass row security gets an error
  -- from row_security = off, never a filtered answer
  if (select rolsuper from pg_catalog.pg_roles where rolname = current_user) then
    create role uf_no_bypass nologin nobypassrls;
    create table test.uf_rls (n int);
    insert into test.uf_rls values (1);
    alter table test.uf_rls enable row level security;
    grant usage on schema test to uf_no_bypass;
    grant select on test.uf_rls to uf_no_bypass;
    create function test.uf_rls_read() returns bigint language sql security definer set search_path = ''
      set row_security = off as 'select count(*) from test.uf_rls';
    alter function test.uf_rls_read() owner to uf_no_bypass;
    perform test.rec('0093 row security: with row_security off, a read row security would filter is an error',
                     test.error_of('select test.uf_rls_read()') like '42501:%');
  end if;
  perform test.rec('0093 auth.users: 0093 put no trigger on it and no foreign key to it',
                   not exists (select 1 from pg_trigger g join pg_proc p on p.oid = g.tgfoid
                                join pg_namespace s on s.oid = p.pronamespace
                                where g.tgrelid = 'auth.users'::regclass and p.proname like 'unfinished%')
                   and not exists (select 1 from pg_constraint c where c.contype = 'f'
                                     and c.confrelid = 'auth.users'::regclass
                                     and c.conrelid::regclass::text like 'private.unfinished%'));
  perform test.rec('0093 privileges: the job''s two tables are for no client role and not the server',
                   not has_table_privilege('service_role', 'private.unfinished_accounts_runs', 'select')
                   and not has_table_privilege('authenticated', 'private.unfinished_accounts_runs', 'select')
                   and not has_table_privilege('service_role', 'private.unfinished_accounts_cursor', 'update')
                   and not has_table_privilege('anon', 'private.unfinished_accounts_cursor', 'select'));
  perform test.as_user(1);
  perform test.rec('0093 privileges: a signed-in person cannot run the job',
                   test.error_of('select private.unfinished_accounts_purge()') like '42501:%');
  perform test.as_anon();
  perform test.rec('0093 privileges: a visitor cannot read the counts',
                   test.error_of('select private.unfinished_accounts_report()') like '42501:%');
  perform test.as_service();
  perform test.rec('0093 privileges: the server cannot run the job either',
                   test.error_of('select private.unfinished_accounts_purge()') like '42501:%');
  perform test.rec('0093 privileges: nor the check',
                   test.error_of('select private.unfinished_accounts_check()') like '42501:%');
  perform test.su();
end $$;

rollback;
