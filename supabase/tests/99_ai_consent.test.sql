begin;
-- Migration 0082 (WP3): a person's AI consent, per purpose, is theirs alone. They read their own records; nobody
-- else does, not even someone in the same household; only the server records a consent or its withdrawal, and only
-- through public.set_ai_consent, which keeps a consent only while the revision the person saw is still the revision.

-- The database's consent generation now, read as the owner of the tables.
create function test.generation() returns uuid language sql security definer as $$
  select g.generation from public.ai_consent_generation g
$$;
grant execute on function test.generation() to public;

-- "applied:revision" of one call to public.set_ai_consent, as the role that is current, in the database's current
-- consent generation unless another is named.
create function test.consent(n int, purpose text, version text, expected bigint, gen uuid default null)
  returns text language plpgsql as $$
declare a boolean; r bigint;
begin
  select s.applied, s.revision into a, r
    from public.set_ai_consent(test.uid(n), purpose, version, expected, coalesce(gen, test.generation())) s;
  return a::text || ':' || r::text;
end $$;
grant execute on function test.consent(int, text, text, bigint, uuid) to public;

-- "version|given?|withdrawn?|revision" of a person's record for a purpose, read as the owner of the tables.
create function test.consent_row(n int, p text) returns text language sql security definer as $$
  select coalesce(c.text_version, '-') || '|' || (c.given_at is not null)::text || '|'
         || (c.withdrawn_at is not null)::text || '|' || c.revision::text
    from public.ai_consents c where c.user_id = test.uid(n) and c.purpose = p
$$;
grant execute on function test.consent_row(int, text) to public;

do $$
declare h1 uuid; code text; first_withdrawal timestamptz; old_gen uuid; restored record; result text;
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
    has_function_privilege('service_role', 'public.set_ai_consent(uuid,text,text,bigint,uuid)', 'execute')
    and not has_function_privilege('authenticated', 'public.set_ai_consent(uuid,text,text,bigint,uuid)', 'execute')
    and not has_function_privilege('anon', 'public.set_ai_consent(uuid,text,text,bigint,uuid)', 'execute'));

  -- ---- a session cannot record a consent, for itself or anyone else ----------------------------------------------
  perform test.as_user(1);
  perform test.rec('a person cannot record their own consent directly',
    test.denied(format('insert into public.ai_consents (user_id, purpose, text_version, given_at) values (%L, ''wine'', ''wine-2026-12-22'', now())', test.uid(1))));
  perform test.rec('...nor one for a household member',
    test.denied(format('insert into public.ai_consents (user_id, purpose, text_version, given_at) values (%L, ''wine'', ''wine-2026-12-22'', now())', test.uid(2))));
  perform test.rec('...nor through the server''s function',
    test.denied(format('select public.set_ai_consent(%L, ''wine'', ''wine-2026-12-22'', 0, gen_random_uuid())', test.uid(1))));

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
  -- (the call first, as its own statement: see "the moment of a write" below)
  result := test.consent(1, 'wine', null, null);
  perform test.rec('a withdrawal delivered twice keeps the first moment but still moves the revision on',
    result = 'true:3'
    and (select withdrawn_at = first_withdrawal from public.ai_consents where user_id = test.uid(1) and purpose = 'wine'));
  perform test.rec('...so the consent from before it is still not kept',
    test.consent(1, 'wine', 'wine-2026-12-22', 2) = 'false:3');
  perform test.rec('the other purpose is untouched by the withdrawal',
    test.consent_row(1, 'sommelier') = 'sommelier-2026-12-22|true|false|1');
  perform test.rec('consenting again, having seen the withdrawal, starts it over',
    test.consent(1, 'wine', 'wine-2026-12-22', 3) = 'true:4'
    and test.consent_row(1, 'wine') = 'wine-2026-12-22|true|false|4');

  -- ---- the moment of a write is the moment it is written --------------------------------------------------------
  -- Two transactions cannot run side by side here (the suite runs each file as one transaction on one connection),
  -- so what the race leaves in the row is set up by hand: a consent dated after this transaction began, as one
  -- committed by a transaction that started later would be. now() is this transaction's start.
  perform test.consent(4, 'sommelier', 'sommelier-2026-12-22', 0);
  perform test.su();
  update public.ai_consents set given_at = now() + interval '1 hour', updated_at = now() + interval '1 hour'
   where user_id = test.uid(4) and purpose = 'sommelier';
  perform test.as_service();
  perform test.rec('a withdrawal after a consent that began later is kept, never refused by the order of the two',
    test.consent(4, 'sommelier', null, null) = 'true:2');
  perform test.rec('...and is dated no earlier than that consent',
    (select withdrawn_at = given_at from public.ai_consents where user_id = test.uid(4) and purpose = 'sommelier'));
  -- Each write is its own statement, read back by the next: in one expression the read (a subquery that does not
  -- depend on the call) is an InitPlan, which Postgres runs before the call, so it would see the row as it was.
  result := test.consent(2, 'sommelier', null, null);
  perform test.rec('a withdrawal is dated when it is written, not when its transaction began',
    result = 'true:1'
    and (select withdrawn_at > now() from public.ai_consents where user_id = test.uid(2) and purpose = 'sommelier'));
  result := test.consent(2, 'sommelier', 'sommelier-2026-12-22', 1);
  perform test.rec('...and a consent too',
    result = 'true:2'
    and (select given_at > now() and withdrawn_at is null from public.ai_consents
          where user_id = test.uid(2) and purpose = 'sommelier'));
  result := test.consent(4, 'sommelier', 'sommelier-2026-12-22', 2);
  perform test.rec('a consent after a withdrawal dated later is never dated before it',
    result = 'true:3'
    and (select given_at >= now() + interval '1 hour' from public.ai_consents
          where user_id = test.uid(4) and purpose = 'sommelier'));
  -- (users 2 and 4 now have a sommelier record of their own; the cases below use wine, or user 3)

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
    test.consent(3, 'sommelier', 'sommelier-2026-12-22', 3) = 'false:0'
    and test.consent_row(3, 'sommelier') is null);

  -- ---- what the function and the table refuse ----------------------------------------------------------------------
  perform test.rec('a consent must name a revision',
    test.denied(format('select public.set_ai_consent(%L, ''wine'', ''wine-2026-12-22'', null, %L)', test.uid(2), test.generation())));
  perform test.rec('...that is not negative',
    test.denied(format('select public.set_ai_consent(%L, ''wine'', ''wine-2026-12-22'', -1, %L)', test.uid(2), test.generation())));
  perform test.rec('...and a generation',
    test.denied(format('select public.set_ai_consent(%L, ''wine'', ''wine-2026-12-22'', 0, null)', test.uid(2))));
  perform test.rec('the version must look like a version',
    test.denied(format('select public.set_ai_consent(%L, ''wine'', ''Version 1; drop'', 0, %L)', test.uid(2), test.generation())));
  perform test.rec('only the known purposes',
    test.denied(format('select public.set_ai_consent(%L, ''marketing'', ''wine-2026-12-22'', 0, %L)', test.uid(2), test.generation())));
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
  perform test.rec('...and reads only their own (wine and sommelier)',
    test.count_of('select 1 from public.ai_consents') = 2
    and test.count_of(format('select 1 from public.ai_consents where user_id <> %L', test.uid(2))) = 0);
  perform test.as_user(3);
  perform test.rec('a stranger cannot see them', test.cannot_read('select 1 from public.ai_consents'));
  perform test.as_anon();
  perform test.rec('a visitor cannot see them', test.cannot_read('select 1 from public.ai_consents'));

  -- ---- a consent read in another generation, and the restore procedure -----------------------------------------
  perform test.as_service();
  perform test.rec('a consent read in another generation is not kept, though its revision matches',
    test.consent(1, 'wine', 'wine-2026-12-22', 4, gen_random_uuid()) = 'false:4'
    and test.consent_row(1, 'wine') = 'wine-2026-12-22|true|false|4');
  perform test.rec('the generation can be read by a signed-in person, and changed by no role of the app',
    has_table_privilege('authenticated', 'public.ai_consent_generation', 'select')
    and not has_table_privilege('authenticated', 'public.ai_consent_generation', 'insert,update,delete,truncate')
    and not has_table_privilege('service_role', 'public.ai_consent_generation', 'insert,update,delete,truncate'));
  perform test.rec('no role of the app may run the restore step',
    not has_function_privilege('service_role', 'public.ai_consent_after_restore()', 'execute')
    and not has_function_privilege('authenticated', 'public.ai_consent_after_restore()', 'execute')
    and not has_function_privilege('anon', 'public.ai_consent_after_restore()', 'execute'));
  perform test.rec('...so the server cannot run it',
    test.denied('select public.ai_consent_after_restore()'));

  -- The operator restores a backup. A client read user 1's wine record (revision 5 after the restore step) and user
  -- 3's missing one (revision 0) in the old generation; both answers must be refused afterwards.
  old_gen := test.generation();
  perform test.su();
  select * into restored from public.ai_consent_after_restore();
  -- given before it: user 1 wine and sommelier, user 2 sommelier, user 4 sommelier
  perform test.rec('the restore step withdraws every consent that was still given, and only those',
    restored.withdrawn = 4
    and not exists (select 1 from public.ai_consents where withdrawn_at is null)
    and test.consent_row(2, 'wine') = '-|false|true|1'
    and test.consent_row(1, 'wine') = 'wine-2026-12-22|true|true|5');
  perform test.rec('...and replaces the generation',
    restored.generation is distinct from old_gen and test.generation() = restored.generation);
  perform test.as_service();
  perform test.rec('a consent read before the restore is not kept, at the revision it names...',
    test.consent(1, 'wine', 'wine-2026-12-22', 5, old_gen) = 'false:5');
  perform test.rec('...nor one that saw no record',
    test.consent(3, 'wine', 'wine-2026-12-22', 0, old_gen) = 'false:0'
    and test.consent_row(3, 'wine') is null);
  perform test.rec('a consent read after the restore is kept',
    test.consent(1, 'wine', 'wine-2026-12-22', 5) = 'true:6');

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
