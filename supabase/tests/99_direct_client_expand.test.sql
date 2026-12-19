begin;
-- Migration 0070 (direct-client expand): what it adds for the server. Everything checked here still holds after the
-- closing migrations 0071-0075; what those close is tested in 50_platform, 97_push_reminders and the 99_direct_* files.
do $$
declare ok boolean; i int; sig text;
begin
  perform test.mk_users(2);

  -- ---- app budgets: spent by the server for a verified person, sizes fixed in the database ----------------------
  perform test.as_user(1);
  perform test.rec('a session cannot spend an app budget',
    test.denied(format('select public.consume_app_rate_limit(%L, %L)', test.uid(1), 'import')));
  perform test.as_anon();
  perform test.rec('anon cannot spend an app budget',
    test.denied(format('select public.consume_app_rate_limit(%L, %L)', test.uid(1), 'import')));
  perform test.as_service();
  ok := true;
  for i in 1..6 loop ok := ok and public.consume_app_rate_limit(test.uid(1), 'import'); end loop;
  perform test.rec('the server spends a budget up to its fixed size', ok);
  perform test.rec('...and the next request is refused (false, not an error)',
    public.consume_app_rate_limit(test.uid(1), 'import') = false);
  perform test.rec('budgets are per person', public.consume_app_rate_limit(test.uid(2), 'import'));
  perform test.rec('an unknown budget is refused',
    test.denied(format('select public.consume_app_rate_limit(%L, %L)', test.uid(1), 'join_household')));
  perform test.rec('a person is required', test.denied($q$select public.consume_app_rate_limit(null, 'import')$q$));
  perform test.rec('a scan allowance is only for scans, from 1 to 500',
    test.denied(format('select public.consume_app_rate_limit(%L, %L, 5)', test.uid(1), 'import'))
    and test.denied(format('select public.consume_app_rate_limit(%L, %L, 0)', test.uid(1), 'scans'))
    and test.denied(format('select public.consume_app_rate_limit(%L, %L, 501)', test.uid(1), 'scans')));
  perform test.rec('a scan allowance replaces the default size',
    public.consume_app_rate_limit(test.uid(2), 'scans', 1)
    and public.consume_app_rate_limit(test.uid(2), 'scans', 1) = false);
  perform test.su();
  perform test.rec('budgets are counted in the app namespace, refused requests not at all',
    (select count(*) from private.rate_events where user_id = test.uid(1) and bucket = 'app:import') = 6);

  -- ---- push providers ------------------------------------------------------------------------------------------
  perform test.as_user(1);
  perform test.rec('a session cannot call the provider check',
    test.denied($q$select private.push_provider_allowed('https://web.push.apple.com/x')$q$));
  perform test.as_service();
  perform test.rec('the supported providers are accepted',
    private.push_provider_allowed('https://fcm.googleapis.com/fcm/send/abc:def')
    and private.push_provider_allowed('https://fcm.googleapis.com/wp/abc:def')
    and private.push_provider_allowed('https://updates.push.services.mozilla.com/wpush/v2/abc')
    and private.push_provider_allowed('https://web.push.apple.com/abc')
    and private.push_provider_allowed('https://db5p.notify.windows.com/w/?token=abc'));
  perform test.rec('other hosts and paths are refused',
    not private.push_provider_allowed('http://web.push.apple.com/abc')
    and not private.push_provider_allowed('https://fcm.googleapis.com/other/abc')
    and not private.push_provider_allowed('https://web.push.apple.com.example.test/abc')
    and not private.push_provider_allowed('https://example.test/fcm/send/abc'));
  perform test.rec('dot segments are refused, also encoded',
    not private.push_provider_allowed('https://web.push.apple.com/../abc')
    and not private.push_provider_allowed('https://fcm.googleapis.com/fcm/send/./abc')
    and not private.push_provider_allowed('https://fcm.googleapis.com/wp/%2E%2E/abc')
    and not private.push_provider_allowed('https://web.push.apple.com/abc/..'));

  perform test.su();
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth)
    values (test.uid(1), 'https://web.push.apple.com/expand', repeat('p', 40), repeat('a', 16));
  perform test.rec('a registration is active unless marked otherwise',
    (select active from public.push_subscriptions where user_id = test.uid(1) and endpoint = 'https://web.push.apple.com/expand'));

  -- ---- Smart Cellar writes: the service role may run them after the server's own checks ----------------------------
  foreach sig in array array[
    'public.swap_bottles_v2(uuid, uuid, uuid, smallint, smallint, smallint, uuid, uuid, smallint, smallint, smallint)',
    'public.save_storage_layout(uuid, uuid, public.location_kind, text, text, smallint, smallint, smallint, jsonb, jsonb)',
    'public.save_storage_layout_v2(uuid, uuid, public.location_kind, text, text, smallint, smallint, smallint, jsonb, jsonb, timestamptz)'
  ] loop
    perform test.rec('the service role may run ' || split_part(sig, '(', 1), has_function_privilege('service_role', sig, 'execute'));
  end loop;
end $$;
rollback;
