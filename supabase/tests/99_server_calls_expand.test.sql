begin;
-- Migration 0077 (server calls, expand): the service role runs the functions 0078 takes away from sessions, as the
-- verified person, with that person's checks and answers. Everything checked here still holds after 0078; what 0078
-- closes is tested in 99_server_calls_close.
do $$
declare sig text; h1 uuid; h2 uuid; cp uuid; cw uuid; pp uuid; a uuid; b uuid; v uuid; r jsonb; n int;
begin
  perform test.mk_users(3);

  -- ---- who may call ----------------------------------------------------------------------------------------------
  foreach sig in array array[
    'public.catalog_search_as_user(uuid, uuid, text, text, text, text, integer)',
    'public.catalog_vintage_as_user(uuid, uuid, integer)',
    'public.catalog_record_confirmation_as_user(uuid, uuid, integer, uuid)',
    'public.merge_wines_as_user(uuid, uuid, uuid)',
    'public.send_friend_request_as_user(uuid, uuid)',
    'public.submit_bottle_photos_as_user(uuid, uuid, jsonb, boolean)',
    'public.withdraw_bottle_photos_as_user(uuid, uuid)'
  ] loop
    perform test.rec('server calls: only the service role runs ' || split_part(sig, '(', 1),
      has_function_privilege('service_role', sig, 'execute')
      and not has_function_privilege('authenticated', sig, 'execute')
      and not has_function_privilege('anon', sig, 'execute'));
  end loop;
  perform test.rec('server calls: nobody calls act_as directly, the service role included',
    not has_function_privilege('service_role', 'private.act_as(uuid)', 'execute')
    and not has_function_privilege('authenticated', 'private.act_as(uuid)', 'execute'));
  perform test.as_user(1);
  perform test.rec('server calls: a session cannot run a call as someone else',
    test.denied(format('select public.send_friend_request_as_user(%L, %L)', test.uid(2), test.uid(3))));

  -- ---- acting as the person ------------------------------------------------------------------------------------
  perform test.as_service();
  perform test.rec('server calls: an unknown or missing person is refused',
    test.error_of(format('select public.send_friend_request_as_user(%L, %L)', gen_random_uuid(), test.uid(2))) like '22023:%'
    and test.error_of(format('select public.send_friend_request_as_user(null, %L)', test.uid(2))) like '22023:%');
  perform test.rec('server calls: a friend request is sent as the person',
    public.send_friend_request_as_user(test.uid(1), test.uid(2)) = 'sent');
  perform test.su();
  perform test.rec('server calls: ...by them, to the person asked',
    exists (select 1 from public.friendships where requester = test.uid(1) and addressee = test.uid(2) and status = 'pending'));
  perform test.as_service();
  perform test.rec('server calls: the person''s own answers come back (asking back accepts)',
    public.send_friend_request_as_user(test.uid(2), test.uid(1)) = 'accepted');
  perform test.rec('server calls: the person''s own refusals too',
    test.error_of(format('select public.send_friend_request_as_user(%L, %L)', test.uid(1), test.uid(1))) like '%not_found%');

  -- ---- household checks run for the person -----------------------------------------------------------------------
  perform test.as_user(1); h1 := public.create_household('Expand One');
  perform test.as_user(3); h2 := public.create_household('Expand Two');
  perform test.su();
  insert into public.producers (name, status, origin) values ('Canon Expand', 'canonical', 'verified') returning id into cp;
  insert into public.wines (producer_id, name, wine_type, status, origin)
    values (cp, 'Canon Wine', 'red', 'canonical', 'verified') returning id into cw;
  perform test.as_user(1);
  insert into public.producers (name, status, owner_household_id, origin) values ('Mine', 'provisional', h1, 'user_entered')
    returning id into pp;
  insert into public.wines (producer_id, name, wine_type, status, owner_household_id, origin)
    values (pp, 'Extra', 'red', 'provisional', h1, 'user_entered') returning id into a;
  insert into public.wine_vintages (wine_id, year) values (a, 2015) returning id into v;
  insert into public.bottles (household_id, vintage_id) values (h1, v);

  perform test.as_service();
  v := public.catalog_vintage_as_user(test.uid(1), cw, 2019);
  perform test.rec('server calls: a year of a catalogue wine is written for the person',
    v is not null and v = public.catalog_vintage_as_user(test.uid(3), cw, 2019));
  perform test.rec('server calls: catalogue search runs for a member of the household, and finds the catalogue wine',
    test.error_of(format('select * from public.catalog_search_as_user(%L, %L, %L)', test.uid(1), h1, 'canon')) = ''
    and test.count_of(format('select 1 from public.catalog_search_as_user(%L, %L, %L) where wine_id = %L',
                             test.uid(1), h1, 'canon', cw)) = 1);
  perform test.rec('server calls: ...and finds nothing for someone outside it',
    test.count_of(format('select 1 from public.catalog_search_as_user(%L, %L, %L)', test.uid(3), h1, 'canon')) = 0);
  perform test.rec('server calls: a merge is refused for someone outside the household',
    test.error_of(format('select public.merge_wines_as_user(%L, %L, %L)', test.uid(3), a, cw)) like '%not_found%');
  n := public.merge_wines_as_user(test.uid(1), a, cw);
  perform test.su();
  perform test.rec('server calls: ...and runs for a member: the bottle moved, the extra is gone',
    n = 1 and not exists (select 1 from public.wines where id = a)
    and exists (select 1 from public.bottles bt join public.wine_vintages wv on wv.id = bt.vintage_id
                 where bt.household_id = h1 and wv.wine_id = cw and wv.year = 2015));
  perform test.as_service();
  perform test.rec('server calls: confirmations and withdrawals answer as for the person',
    public.catalog_record_confirmation_as_user(test.uid(1), cw, 2015) in ('off', 'declined', 'catalog', 'not_eligible')
    and test.error_of(format('select public.withdraw_bottle_photos_as_user(%L, %L)', test.uid(1), gen_random_uuid())) like '%not_found%');
  perform test.rec('server calls: photos are checked as the sender''s (a path outside their folder is refused)',
    test.error_of(format('select public.submit_bottle_photos_as_user(%L, %L, %L, true)', test.uid(1), v,
                         jsonb_build_array(jsonb_build_object('path', test.uid(3) || '/x.jpg', 'width', 900, 'height', 1200))))
      like '22023:bad_path%');

  -- ---- a person's own profile ------------------------------------------------------------------------------------
  perform test.as_user(1);
  perform test.rec('my_profile: a person reads their own row, friend code included',
    (select count(*) = 1 and bool_and(id = test.uid(1) and friend_code is not null) from public.my_profile()));
  perform test.as_anon();
  perform test.rec('my_profile: not for anon', test.denied('select * from public.my_profile()'));

end $$;
rollback;
