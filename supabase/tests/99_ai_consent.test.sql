begin;
-- Migration 0082 (WP3): a person's AI consent is theirs alone. They read their own record; nobody else does, not even
-- someone in the same household; only the server records a consent or its withdrawal.
do $$
declare h1 uuid; code text;
begin
  perform test.mk_users(3);
  -- users 1 and 2 share a household; user 3 is a stranger
  perform test.as_user(1);
  h1 := public.create_household('Consent Home', 'EUR');
  code := public.create_invite(h1);
  perform test.as_user(2);
  perform public.join_household(code);
  perform test.su();

  perform test.rec('the table has row-level security',
    (select relrowsecurity from pg_class where oid = 'public.ai_consents'::regclass));
  perform test.rec('anon has no access at all',
    not has_any_column_privilege('anon', 'public.ai_consents', 'select,insert,update,references')
    and not has_table_privilege('anon', 'public.ai_consents', 'select,insert,update,delete'));
  perform test.rec('sessions may only read: no insert, update or delete',
    has_table_privilege('authenticated', 'public.ai_consents', 'select')
    and not has_any_column_privilege('authenticated', 'public.ai_consents', 'insert,update')
    and not has_table_privilege('authenticated', 'public.ai_consents', 'insert,update,delete,truncate'));
  perform test.rec('it is not a column of profiles, which household members read',
    not exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'profiles' and column_name like '%consent%'));

  -- ---- a session cannot record a consent, for itself or anyone else ----------------------------------------------
  perform test.as_user(1);
  perform test.rec('a person cannot record their own consent directly',
    test.denied(format('insert into public.ai_consents (user_id, text_version) values (%L, ''2026-12-22'')', test.uid(1))));
  perform test.rec('...nor one for a household member',
    test.denied(format('insert into public.ai_consents (user_id, text_version) values (%L, ''2026-12-22'')', test.uid(2))));

  -- ---- the server records it, for the person ------------------------------------------------------------------------
  perform test.as_service();
  perform test.rec('the server records a consent',
    test.affected(format('insert into public.ai_consents (user_id, text_version) values (%L, ''2026-12-22'')', test.uid(1))) = 1);
  perform test.rec('the version must look like a version',
    test.denied(format('insert into public.ai_consents (user_id, text_version) values (%L, ''Version 1; drop'')', test.uid(2))));
  perform test.rec('a withdrawal cannot come before the consent',
    test.denied(format('update public.ai_consents set withdrawn_at = given_at - interval ''1 minute'' where user_id = %L', test.uid(1))));
  perform test.rec('one record per person',
    test.denied(format('insert into public.ai_consents (user_id, text_version) values (%L, ''2026-12-23'')', test.uid(1))));

  -- ---- who sees it -----------------------------------------------------------------------------------------------
  perform test.as_user(1);
  perform test.rec('the person reads their own consent',
    test.count_of(format('select 1 from public.ai_consents where user_id = %L', test.uid(1))) = 1);
  perform test.rec('...and cannot change it directly',
    test.denied(format('update public.ai_consents set withdrawn_at = now() where user_id = %L', test.uid(1))));
  perform test.rec('...nor remove the record',
    test.denied(format('delete from public.ai_consents where user_id = %L', test.uid(1))));
  perform test.as_user(2);
  perform test.rec('a household member cannot see it',
    test.cannot_read(format('select 1 from public.ai_consents where user_id = %L', test.uid(1))));
  perform test.rec('...nor change or remove it',
    test.denied(format('update public.ai_consents set withdrawn_at = now() where user_id = %L', test.uid(1)))
    and test.denied(format('delete from public.ai_consents where user_id = %L', test.uid(1))));
  perform test.as_user(3);
  perform test.rec('a stranger cannot see it', test.cannot_read('select 1 from public.ai_consents'));
  perform test.as_anon();
  perform test.rec('a visitor cannot see it', test.cannot_read('select 1 from public.ai_consents'));

  -- ---- withdrawing, and the account going -------------------------------------------------------------------------
  perform test.as_service();
  perform test.rec('the server records a withdrawal',
    test.affected(format('update public.ai_consents set withdrawn_at = now() where user_id = %L and withdrawn_at is null', test.uid(1))) = 1);
  insert into public.ai_consents (user_id, text_version) values (test.uid(3), '2026-12-22');
  perform test.su();
  delete from auth.users where id = test.uid(3);
  perform test.rec('the record goes with the account',
    not exists (select 1 from public.ai_consents where user_id = test.uid(3))
    and exists (select 1 from public.ai_consents where user_id = test.uid(1)));
end $$;
rollback;
