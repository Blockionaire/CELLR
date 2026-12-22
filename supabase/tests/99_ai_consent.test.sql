begin;
-- Migration 0082 (WP3): a person's AI consent, per purpose, is theirs alone. They read their own records; nobody
-- else does, not even someone in the same household; only the server records a consent or its withdrawal, and only
-- through public.set_ai_consent, which keeps a consent only while the revision the person saw is still the revision.

-- "applied:revision" of one call to public.set_ai_consent, as the role that is current.
create function test.consent(n int, purpose text, version text, expected bigint) returns text language plpgsql as $$
declare a boolean; r bigint;
begin
  select s.applied, s.revision into a, r from public.set_ai_consent(test.uid(n), purpose, version, expected) s;
  return a::text || ':' || r::text;
end $;
grant execute on function test.consent(int, text, text, bigint) to public;

-- "version|given?|withdrawn?|revision" of a person's record for a purpose, read as the owner of the tables.
create function test.consent_row(n int, p text) returns text language sql security definer as $$
  select coalesce(c.text_version, '-') || '|' || (c.given_at is not null)::text || '|'
         || (c.withdrawn_at is not null)::text || '|' || c.revision::text
    from public.ai_consents c where c.user_id = test.uid(n) and c.purpose = p
$;
grant execute on function test.consent_row(int, text) to public;

do $$
declare h1 uuid; code text; first_withdrawal timestamptz;
begin
  perform test.mk_users(4);
  -- users 1 and 2 share a household; user 3 is a stranger; user 4 is used for the "no row yet" cases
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
  perform test.rec('only the server may call set_ai_consent',
    has_function_privilege('service_role', 'public.set_ai_consent(uuid,text,text,bigint)', 'execute')
    and not has_function_privilege('authenticated', 'public.set_ai_consent(uuid,text,text,bigint)', 'execute')
    and not has_function_privilege('anon', 'public.set_ai_consent(uuid,text,text,bigint)', 'execute'));

  -- ---- a session cannot record a consent, for itself or anyone else ----------------------------------------------
  perform test.as_user(1);
  perform test.rec('a person cannot record their own consent directly',
    test.denied(format('insert into public.ai_consents (user_id, purpose, text_version, given_at) values (%L, ''wine'', ''wine-2026-12-22'', now())', test.uid(1))));
  perform test.rec('...nor one for a household member',
    test.denied(format('insert into public.ai_consents (user_id, purpose, text_version, given_at) values (%L, ''wine'', ''wine-2026-12-22'', now())', test.uid(2))));
  perform test.rec('...nor through the server''s function',
    test.denied(format('select public.set_ai_consent(%L, ''wine'', ''wine-2026-12-22'', 0)', test.uid(1))));

  -- ---- giving, and a consent that arrives twice ------------------------------------------------------------------
  perform test.as_service();
  perform test.rec('a first consent is kept when the person saw no record (revision 0)',
    test.consent(1, 'wine', 'wine-2026-12-22', 0) = 'true:1');
  perform test.rec('...and is dated by the database',
    test.consent_row(1, 'wine') = 'wine-2026-12-22|true|false|1');
  perform test.rec('the same consent delivered again changes nothing and says where the record is',
    test.consent(1, 'wine', 'wine-2026-12-22', 0) = 'false:1'
    and test.consent_row(1, 'wine') = 'wine-2026-12-22|true|false|1');
  perform test.rec('a consent for another purpose is a record of its own',
    test.consent(1, 'sommelier', 'sommelier-2026-12-22', 0) = 'true:1'
    and test.consent_row(1, 'wine') = 'wine-2026-12-22|true|false|1');

  -- ---- a withdrawal always wins ------------------------------------------------------------------------------------
  perform test.rec('a withdrawal is kept, and moves the revision on',
    test.consent(1, 'wine', null, null) = 'true:2'
    and test.consent_row(1, 'wine') = 'wine-2026-12-22|true|true|2');
  perform test.rec('a consent that was on its way before the withdrawal is not kept',
    test.consent(1, 'wine', 'wine-2026-12-22', 1) = 'false:2'
    and test.consent_row(1, 'wine') = 'wine-2026-12-22|true|true|2');
  select withdrawn_at into first_withdrawal from public.ai_consents where user_id = test.uid(1) and purpose = 'wine';
  perform test.rec('a withdrawal delivered twice keeps the first moment but still moves the revision on',
    test.consent(1, 'wine', null, null) = 'true:3'
    and (select withdrawn_at = first_withdrawal from public.ai_consents where user_id = test.uid(1) and purpose = 'wine'));
  perform test.rec('...so the consent from before it is still not kept',
    test.consent(1, 'wine', 'wine-2026-12-22', 2) = 'false:3');
  perform test.rec('the other purpose is untouched by the withdrawal',
    test.consent_row(1, 'sommelier') = 'sommelier-2026-12-22|true|false|1');
  perform test.rec('consenting again, having seen the withdrawal, starts it over',
    test.consent(1, 'wine', 'wine-2026-12-22', 3) = 'true:4'
    and test.consent_row(1, 'wine') = 'wine-2026-12-22|true|false|4');

  -- a withdrawal with no record yet creates one, so a consent still on its way finds a revision it did not see
  perform test.rec('a withdrawal before any consent is kept, as a record of its own',
    test.consent(4, 'wine', null, null) = 'true:1'
    and test.consent_row(4, 'wine') = '-|false|true|1');
  perform test.rec('...and the consent that was on its way (it saw no record) is not kept',
    test.consent(4, 'wine', 'wine-2026-12-22', 0) = 'false:1'
    and test.consent_row(4, 'wine') = '-|false|true|1');
  perform test.rec('a revision nobody saw is not kept either',
    test.consent(4, 'wine', 'wine-2026-12-22', 7) = 'false:1');
  perform test.rec('no record and a consent for a revision that does not exist: nothing is created',
    test.consent(4, 'sommelier', 'sommelier-2026-12-22', 3) = 'false:0'
    and test.consent_row(4, 'sommelier') is null);

  -- ---- what the function and the table refuse ----------------------------------------------------------------------
  perform test.rec('a consent must name a revision',
    test.denied(format('select public.set_ai_consent(%L, ''wine'', ''wine-2026-12-22'', null)', test.uid(2))));
  perform test.rec('...that is not negative',
    test.denied(format('select public.set_ai_consent(%L, ''wine'', ''wine-2026-12-22'', -1)', test.uid(2))));
  perform test.rec('the version must look like a version',
    test.denied(format('select public.set_ai_consent(%L, ''wine'', ''Version 1; drop'', 0)', test.uid(2))));
  perform test.rec('only the known purposes',
    test.denied(format('select public.set_ai_consent(%L, ''marketing'', ''wine-2026-12-22'', 0)', test.uid(2))));
  perform test.rec('a withdrawal cannot come before the consent',
    test.denied(format('update public.ai_consents set withdrawn_at = given_at - interval ''1 minute'' where user_id = %L and purpose = ''sommelier''', test.uid(1))));
  perform test.rec('a version needs its moment, and the other way round',
    test.denied(format('update public.ai_consents set given_at = null where user_id = %L and purpose = ''sommelier''', test.uid(1))));
  perform test.rec('a record is a consent or a withdrawal, never neither',
    test.denied(format('insert into public.ai_consents (user_id, purpose) values (%L, ''wine'')', test.uid(2))));
  perform test.rec('one record per person and purpose',
    test.denied(format('insert into public.ai_consents (user_id, purpose, text_version, given_at) values (%L, ''wine'', ''wine-2026-12-23'', now())', test.uid(1))));

  -- ---- two people in one household answer differently ------------------------------------------------------------
  perform test.rec('a household member''s choice is their own',
    test.consent(2, 'wine', null, null) = 'true:1'
    and test.consent_row(1, 'wine') = 'wine-2026-12-22|true|false|4'
    and test.consent_row(2, 'wine') = '-|false|true|1');

  -- ---- who sees it -----------------------------------------------------------------------------------------------
  perform test.as_user(1);
  perform test.rec('the person reads their own records',
    test.count_of(format('select 1 from public.ai_consents where user_id = %L', test.uid(1))) = 2);
  perform test.rec('...and cannot change them directly',
    test.denied(format('update public.ai_consents set withdrawn_at = now() where user_id = %L', test.uid(1))));
  perform test.rec('...nor remove them',
    test.denied(format('delete from public.ai_consents where user_id = %L', test.uid(1))));
  perform test.as_user(2);
  perform test.rec('a household member cannot see them',
    test.cannot_read(format('select 1 from public.ai_consents where user_id = %L', test.uid(1))));
  perform test.rec('...nor change or remove them',
    test.denied(format('update public.ai_consents set withdrawn_at = now() where user_id = %L', test.uid(1)))
    and test.denied(format('delete from public.ai_consents where user_id = %L', test.uid(1))));
  perform test.rec('...and reads only their own',
    test.count_of('select 1 from public.ai_consents') = 1);
  perform test.as_user(3);
  perform test.rec('a stranger cannot see them', test.cannot_read('select 1 from public.ai_consents'));
  perform test.as_anon();
  perform test.rec('a visitor cannot see them', test.cannot_read('select 1 from public.ai_consents'));

  -- ---- the account going -------------------------------------------------------------------------------------------
  perform test.as_service();
  perform test.consent(3, 'wine', 'wine-2026-12-22', 0);
  perform test.su();
  delete from auth.users where id = test.uid(3);
  perform test.rec('the records go with the account',
    not exists (select 1 from public.ai_consents where user_id = test.uid(3))
    and exists (select 1 from public.ai_consents where user_id = test.uid(1)));
end $$;
rollback;
