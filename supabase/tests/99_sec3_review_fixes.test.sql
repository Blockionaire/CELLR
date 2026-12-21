begin;
\ir _api_caller.sql
-- Migration 0079 (SEC-3): a person's friend code is theirs alone; wine profiles and valuations are written by the
-- server only; a drink reminder is marked known only for bottles still in a cellar.
do $$
declare h1 uuid; h2 uuid; cp uuid; cw uuid; v uuid; v_gone uuid; code2 text; b uuid;
begin
  perform test.mk_users(3);
  perform test.as_api_caller(1); h1 := public.create_household('Sec3 One');
  perform test.as_api_caller(2); h2 := public.create_household('Sec3 Two');
  perform test.su();
  update public.profiles set handle = 'sec3.two' where id = test.uid(2);
  select friend_code into code2 from public.profiles where id = test.uid(2);
  insert into public.producers (name, status, origin) values ('Sec3 Canon', 'canonical', 'verified') returning id into cp;
  insert into public.wines (producer_id, name, wine_type, status, origin)
    values (cp, 'Sec3 Wine', 'red', 'canonical', 'verified') returning id into cw;
  insert into public.wine_vintages (wine_id, year) values (cw, 2016) returning id into v;
  insert into public.wine_vintages (wine_id, year) values (cw, 2017) returning id into v_gone;
  insert into public.bottles (household_id, vintage_id) values (h1, v);

  -- ---- 1. friend codes ---------------------------------------------------------------------------------------------
  perform test.as_api_caller(1);
  perform test.rec('find_person: found by account name, without their friend code',
    (select count(*) = 1 and bool_and(id = test.uid(2) and friend_code is null) from public.find_person('@sec3.two')));
  perform test.rec('find_person: found by friend code, with the code that was typed',
    (select count(*) = 1 and bool_and(id = test.uid(2) and friend_code = code2)
       from public.find_person(lower(substr(code2, 1, 4)) || ' ' || lower(substr(code2, 5)))));

  perform public.send_friend_request(test.uid(2));
  perform test.rec('my_friends: a request shows the person, not their friend code',
    (select count(*) = 1 and bool_and(user_id = test.uid(2) and friend_code is null) from public.my_friends()));
  perform test.as_api_caller(2);
  perform test.rec('my_friends: ...on either side',
    (select count(*) = 1 and bool_and(user_id = test.uid(1) and friend_code is null) from public.my_friends()));
  perform public.send_friend_request(test.uid(1));  -- asking back accepts
  perform test.rec('my_friends: ...and between friends',
    (select count(*) = 1 and bool_and(status = 'accepted' and friend_code is null) from public.my_friends()));

  perform public.recommend_wine(test.uid(1), v, 'try it');
  perform test.as_api_caller(1);
  perform test.rec('my_recommendations: who sent it, without their friend code',
    (select count(*) = 1 and bool_and(sender = test.uid(2) and handle = 'sec3.two' and friend_code is null)
       from public.my_recommendations()));
  perform test.rec('my own code still comes from my_profile',
    (select count(*) = 1 and bool_and(friend_code ~ '^[A-Z2-9]{8}$') from public.my_profile()));
  -- A text guard on top of the behaviour above, not a proof: it only catches the select-list pattern the three old
  -- functions used, so a new public function that lists p.friend_code that way fails here and gets looked at.
  perform test.rec('guard: no public function but my_profile lists p.friend_code in its select list',
    not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                 where n.nspname = 'public' and p.prosrc ~ 'p\.friend_code\s*,'
                   and p.proname not in ('my_profile')));

  -- ---- 2. wine profiles and valuations: the server writes them ----------------------------------------------------
  perform test.rec('sessions cannot write the AI''s answer of a profile',
    not has_column_privilege('authenticated', 'public.vintage_insights', 'output', 'insert')
    and not has_column_privilege('authenticated', 'public.vintage_insights', 'output', 'update')
    and not has_column_privilege('authenticated', 'public.vintage_insights', 'model', 'insert')
    and not has_column_privilege('authenticated', 'public.vintage_insights', 'model', 'update')
    and not has_column_privilege('authenticated', 'public.vintage_insights', 'generated_at', 'insert')
    and not has_column_privilege('authenticated', 'public.vintage_insights', 'generated_at', 'update'));
  perform test.rec('...but still set the household''s own value',
    has_column_privilege('authenticated', 'public.vintage_insights', 'my_value_cents', 'insert')
    and has_column_privilege('authenticated', 'public.vintage_insights', 'my_value_cents', 'update'));
  perform test.rec('a member cannot forge a profile for the household',
    test.denied(format('insert into public.vintage_insights (household_id, vintage_id, output, model, generated_at)
                        values (%L, %L, ''{"drinkWindow":{"from":2000,"until":2001}}''::jsonb, ''m'', now())', h1, v)));
  perform test.rec('a member cannot forge a valuation with links of their own',
    test.denied(format('insert into public.vintage_valuations (household_id, vintage_id, low_cents, high_cents, currency, sources)
                        values (%L, %L, 1, 2, ''EUR'', ''[{"name":"x","url":"https://x.example/"}]''::jsonb)', h1, v))
    and not has_any_column_privilege('authenticated', 'public.vintage_valuations', 'insert'));
  perform test.rec('...and members still read them',
    has_table_privilege('authenticated', 'public.vintage_insights', 'select')
    and has_table_privilege('authenticated', 'public.vintage_valuations', 'select'));
  perform test.as_service();
  perform test.rec('the server writes both',
    test.affected(format('insert into public.vintage_insights (household_id, vintage_id, output, model, generated_at)
                          values (%L, %L, ''{"summary":"x"}''::jsonb, ''m'', now())', h1, v)) = 1
    and test.affected(format('insert into public.vintage_valuations (household_id, vintage_id, low_cents, high_cents, currency)
                              values (%L, %L, 1, 2, ''EUR'')', h1, v)) = 1);
  perform test.as_api_caller(1);
  perform test.rec('...which the household reads',
    test.count_of('select 1 from public.vintage_insights where output is not null') = 1
    and test.count_of('select 1 from public.vintage_valuations') = 1);
  perform test.rec('a member cannot delete the household''s profile either',
    test.denied(format('delete from public.vintage_insights where household_id = %L', h1))
    and not has_table_privilege('authenticated', 'public.vintage_insights', 'delete')
    and not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'vintage_insights'
                                                  and cmd = 'DELETE'));
  perform test.rec('...so it is still there',
    test.count_of('select 1 from public.vintage_insights where output is not null') = 1);

  -- ---- 3. drink reminders: bottles still in a cellar --------------------------------------------------------------
  perform test.su();
  insert into public.bottles (household_id, vintage_id, status) values (h1, v_gone, 'removed') returning id into b;
  insert into public.bottles (household_id, vintage_id, status) values (h1, v_gone, 'opened');
  insert into public.bottles (household_id, vintage_id, status) values (h1, v_gone, 'gifted');
  perform test.as_user(1);
  perform test.rec('a reminder for a vintage with bottles in the cellar is marked known',
    test.affected(format('insert into public.drink_notices (vintage_id, kind) values (%L, ''peak'')', v)) = 1);
  perform test.rec('...not for a vintage whose bottles have all left the cellar',
    test.denied(format('insert into public.drink_notices (vintage_id, kind) values (%L, ''peak'')', v_gone)));
  perform test.su();
  update public.bottles set status = 'in_cellar' where id = b;
  perform test.as_user(1);
  perform test.rec('...until one is back in it',
    test.affected(format('insert into public.drink_notices (vintage_id, kind) values (%L, ''peak'')', v_gone)) = 1);
end $$;
rollback;
