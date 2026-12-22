begin;
do $$
declare cp uuid; cw uuid; v uuid; v2 uuid; h uuid; s1 uuid;
begin
  perform test.mk_users(2);
  perform test.as_service();
  insert into public.producers (name, status, origin) values ('Canon', 'canonical', 'verified') returning id into cp;
  insert into public.wines (producer_id, name, wine_type, status, origin) values (cp, 'Shared Wine', 'red', 'canonical', 'verified') returning id into cw;
  insert into public.wine_vintages (wine_id, year) values (cw, 2016) returning id into v;
  insert into public.wine_vintages (wine_id, year) values (cw, 2017) returning id into v2;
  perform test.su();
  -- person 1 holds a bottle of the 2016 (reminders are about the wines in their cellar), none of the 2017
  perform test.as_user(1);
  h := public.create_household('Reminders');
  insert into public.bottles (household_id, vintage_id) values (h, v);
  perform test.su();

  -- ---- push subscriptions -------------------------------------------------------------------------------------
  perform test.as_user(1);
  perform test.rec('a member cannot register a phone directly', test.denied($q$
    insert into public.push_subscriptions (endpoint, p256dh, auth)
    values ('https://web.push.apple.com/device', repeat('k',87), repeat('a',22))$q$));
  perform test.rec('nobody registers a phone for someone else', test.denied($q$
    insert into public.push_subscriptions (user_id, endpoint, p256dh, auth)
    values (test.uid(2), 'https://web.push.apple.com/device', repeat('k',87), repeat('a',22))$q$));
  perform test.as_service();
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth)
    values (test.uid(1), 'https://web.push.apple.com/device', repeat('k',87), repeat('a',22)) returning id into s1;
  perform test.rec('one registration per phone', test.error_of($q$
    insert into public.push_subscriptions (user_id, endpoint, p256dh, auth)
    values (test.uid(1), 'https://web.push.apple.com/device', repeat('k',87), repeat('a',22))$q$) like '23505:%');
  perform test.rec('only supported HTTPS providers', test.denied($q$
    update public.push_subscriptions set endpoint = 'http://web.push.apple.com/device'$q$)
    and test.denied($q$update public.push_subscriptions set endpoint = 'https://push.example/device'$q$));
  perform test.rec('no dot segments in a provider path',
    test.denied($q$update public.push_subscriptions set endpoint = 'https://web.push.apple.com/../device'$q$)
    and test.denied($q$update public.push_subscriptions set endpoint = 'https://fcm.googleapis.com/fcm/send/./x'$q$)
    and test.denied($q$update public.push_subscriptions set endpoint = 'https://fcm.googleapis.com/wp/%2E%2E/x'$q$)
    and test.denied($q$update public.push_subscriptions set endpoint = 'https://web.push.apple.com/a/..'$q$));
  perform test.su();
  perform test.rec('both FCM paths are supported',
    private.push_provider_allowed('https://fcm.googleapis.com/wp/token:abc')
    and private.push_provider_allowed('https://fcm.googleapis.com/fcm/send/token:abc')
    and not private.push_provider_allowed('https://fcm.googleapis.com/other/token'));
  perform test.as_service();
  perform test.rec('keys remain bounded', test.denied($q$update public.push_subscriptions set auth = 'short'$q$));
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth)
    select test.uid(1), 'https://fcm.googleapis.com/fcm/send/phone-' || n, repeat('k',87), repeat('a',22)
      from generate_series(1,9) n;
  perform test.rec('the per-account cap is enforced', test.error_of($q$
    insert into public.push_subscriptions (user_id, endpoint, p256dh, auth)
    values (test.uid(1), 'https://updates.push.services.mozilla.com/wpush/v2/next', repeat('k',87), repeat('a',22))$q$)
      = '23514:push_device_limit');
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth)
    values (test.uid(1), 'https://web.push.apple.com/device', repeat('p',87), repeat('a',22))
    on conflict (user_id, endpoint) do update set p256dh = excluded.p256dh, active = true;
  perform test.as_user(1);
  perform test.rec('a phone can refresh its keys at the cap',
    (select p256dh = repeat('p',87) from public.push_subscriptions where id = s1)
    and (select count(*) from public.push_subscriptions) = 10);

  perform test.as_user(2);
  perform test.rec('another person sees none of it', test.count_of('select 1 from public.push_subscriptions') = 0);
  perform test.rec('...and cannot remove it (0 rows)', test.affected(format('delete from public.push_subscriptions where id = %L', s1)) = 0);

  perform test.as_user(1);
  perform test.rec('a person can switch a phone off again', test.affected(format('delete from public.push_subscriptions where id = %L', s1)) = 1);

  -- ---- reminders already given ------------------------------------------------------------------------------
  perform test.rec('a person can mark a reminder as known',
    test.affected(format('insert into public.drink_notices (vintage_id, kind) values (%L, ''peak'')', v)) = 1);
  perform test.rec('...once', test.denied(format('insert into public.drink_notices (vintage_id, kind) values (%L, ''peak'')', v)));
  perform test.rec('only the two kinds', test.denied(format('insert into public.drink_notices (vintage_id, kind) values (%L, ''whenever'')', v)));
  perform test.rec('not for someone else', test.denied(format('insert into public.drink_notices (user_id, vintage_id, kind) values (%L, %L, ''ending'')', test.uid(2), v)));
  perform test.rec('...nor for a vintage no household of theirs holds a bottle of (20261226000076)',
    test.denied(format('insert into public.drink_notices (vintage_id, kind) values (%L, ''peak'')', v2)));
  perform test.rec('...nor for a vintage that does not exist', test.denied(format('insert into public.drink_notices (vintage_id, kind) values (%L, ''ending'')', gen_random_uuid())));
  perform test.rec('they cannot be rewritten', test.denied(format('update public.drink_notices set sent_at = now() where vintage_id = %L', v)));

  perform test.as_user(2);
  perform test.rec('another person sees none of them', test.count_of('select 1 from public.drink_notices') = 0);

  perform test.as_anon();
  perform test.rec('anon has no access to subscriptions', test.denied('select 1 from public.push_subscriptions'));
  perform test.rec('anon has no access to reminders', test.denied('select 1 from public.drink_notices'));
end $$;
rollback;
