begin;
-- 20261228000078 (SEC-2, close): what only the server may do any more. Every check here fails without it.
--   * the functions the server runs for a person (through their *_as_user calls, 0077) are closed to sessions;
--   * an unknown person asked as a friend is an answer, and the attempt spends the budget;
--   * events and feedback are stored by the server only;
--   * what the server measured of a scan photo or a wine profile is not written by sessions;
--   * a household sees its members' name, picture, handle, language and active household, nothing more.
do $$
declare h1 uuid; code text; r text; answers text[] := '{}'; i int;
  closed constant text[] := array[
    'public.catalog_search(uuid, text, text, text, text, int)',
    'public.catalog_vintage(uuid, int)',
    'public.catalog_record_confirmation(uuid, int, uuid)',
    'public.merge_wines(uuid, uuid)',
    'public.send_friend_request(uuid)',
    'public.submit_bottle_photo(uuid, text, int, int, boolean)',
    'public.submit_bottle_photos(uuid, jsonb, boolean)',
    'public.withdraw_bottle_photos(uuid)'];
  measured constant text[] := array['fingerprint', 'cache_result', 'text_result', 'text_wine_id', 'text_year', 'ocr_ms',
                                    'lookup_ms', 'text_record_id'];
begin
  perform test.mk_users(3);
  perform test.as_user(1); h1 := public.create_household('Close'); code := public.create_invite(h1);
  perform test.as_user(2); perform public.join_household(code);       -- user 2 shares the household; user 3 does not

  -- ---- 1. server-only functions -------------------------------------------------------------------------------------
  perform test.rec('close: no session and no visitor may run the functions the server runs for a person',
    not exists (select 1 from unnest(closed) f
                 where has_function_privilege('authenticated', f, 'execute') or has_function_privilege('anon', f, 'execute')));
  perform test.rec('close: the server still runs each of them for a person',
    (select bool_and(has_function_privilege('service_role', f, 'execute')) from unnest(array[
      'public.catalog_search_as_user(uuid, uuid, text, text, text, text, int)',
      'public.catalog_vintage_as_user(uuid, uuid, int)',
      'public.catalog_record_confirmation_as_user(uuid, uuid, int, uuid)',
      'public.merge_wines_as_user(uuid, uuid, uuid)',
      'public.send_friend_request_as_user(uuid, uuid)',
      'public.submit_bottle_photos_as_user(uuid, uuid, jsonb, boolean)',
      'public.withdraw_bottle_photos_as_user(uuid, uuid)']) f));
  perform test.as_user(1);
  perform test.rec('close: a session calling one directly is refused for lack of permission',
    test.error_of(format('select * from public.catalog_search(%L, %L)', h1, 'margaux')) like '42501:%'
    and test.error_of(format('select public.send_friend_request(%L)', test.uid(3))) like '42501:%'
    and test.error_of(format('select public.merge_wines(%L, %L)', gen_random_uuid(), gen_random_uuid())) like '42501:%'
    and test.error_of(format('select public.withdraw_bottle_photos(%L)', gen_random_uuid())) like '42501:%');

  -- ---- 2. an unknown person is an answer, and it costs the budget --------------------------------------------------
  perform test.as_service();
  for i in 1..30 loop
    begin
      r := public.send_friend_request_as_user(test.uid(1), gen_random_uuid());
    exception when others then
      r := 'error ' || sqlstate;
    end;
    answers := answers || r;
  end loop;
  perform test.rec('close: asking an unknown person answers not_found',
    (select bool_and(a = 'not_found') from unnest(answers) a));
  perform test.rec('close: ...and the attempts spent the budget, so unknown ids cannot be tried for free',
    test.error_of(format('select public.send_friend_request_as_user(%L, %L)', test.uid(1), test.uid(3))) like '54000:%');

  -- ---- 3. events and feedback: the server stores them ----------------------------------------------------------------
  perform test.as_user(1);
  perform test.rec('close: a session cannot store an event, not even its own',
    test.denied($q$insert into public.analytics_events (name) values ('account_created')$q$)
    and not has_table_privilege('authenticated', 'public.analytics_events', 'insert'));
  perform test.rec('close: a session cannot store feedback, not even its own',
    test.denied('insert into public.beta_feedback (category, message) values (''idea'', ''A way to sort my journal by region.'')')
    and not has_table_privilege('authenticated', 'public.beta_feedback', 'insert'));
  perform test.rec('close: the policies that let sessions insert them are gone',
    not exists (select 1 from pg_policies where schemaname = 'public' and policyname in ('analytics_insert', 'beta_feedback_insert_own')));

  -- ---- 4. what the server measured ------------------------------------------------------------------------------------
  perform test.rec('close: a session cannot write what the server measured of a scan photo',
    not exists (select 1 from unnest(measured) c where has_column_privilege('authenticated', 'public.bottle_images', c, 'insert')
                                                    or has_column_privilege('authenticated', 'public.bottle_images', c, 'update'))
    and test.denied(format('insert into public.bottle_images (household_id, side, original_path, cache_result) values (%L, %L, %L, %L)',
                           h1, 'front', h1 || '/x/photo.jpg', 'miss')));
  perform test.rec('close: ...while it still stores the photo itself',
    test.affected(format('insert into public.bottle_images (household_id, side, original_path) values (%L, %L, %L)',
                         h1, 'front', h1 || '/y/photo.jpg')) = 1);
  perform test.rec('close: a session cannot record whether its wine profile came from the shared cache',
    not has_column_privilege('authenticated', 'public.vintage_insights', 'cache_result', 'insert')
    and not has_column_privilege('authenticated', 'public.vintage_insights', 'cache_result', 'update')
    and not has_column_privilege('authenticated', 'public.vintage_insights', 'cache_checked_at', 'insert')
    and not has_column_privilege('authenticated', 'public.vintage_insights', 'cache_checked_at', 'update'));

  -- ---- 5. profiles: what a household sees of its members --------------------------------------------------------------
  perform test.as_user(2);
  perform test.rec('close: a housemate still sees name, picture, handle, language and active household',
    test.count_of(format('select id, display_name, avatar_path, handle, locale, active_household_id from public.profiles where id = %L',
                         test.uid(1))) = 1);
  perform test.rec('close: ...but not my friend code, my catalogue choice or my other settings',
    test.denied(format('select friend_code from public.profiles where id = %L', test.uid(1)))
    and test.denied(format('select catalog_contribute from public.profiles where id = %L', test.uid(1)))
    and test.denied(format('select bottle_photo_invite_dismissed_at from public.profiles where id = %L', test.uid(1)))
    and test.denied(format('select created_at, updated_at from public.profiles where id = %L', test.uid(1)))
    and test.denied(format('select * from public.profiles where id = %L', test.uid(1))));
  perform test.as_user(1);
  perform test.rec('close: I read my own friend code and choice through my_profile(), and only my own row',
    (select count(*) = 1 and bool_and(id = test.uid(1) and friend_code is not null) from public.my_profile()));
  perform test.rec('close: I still change my own settings',
    test.affected('update public.profiles set catalog_contribute = true where id = auth.uid()') = 1);
end $$;
rollback;
