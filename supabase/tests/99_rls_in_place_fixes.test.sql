-- SEC-2, part 1 (20261226000076): the fixes the live app keeps working with. Each check fails on the database
-- before that migration. The stored source snapshots are covered in 99_r27_wine_record_origins, the drink reminders
-- in 97_push_reminders.
begin;
\ir _api_caller.sql
create function test.sec2_signals() returns setof public.catalog_scan_signals language sql security definer as $$
  select * from public.catalog_scan_signals
$$;
grant execute on function test.sec2_signals() to public;

do $$
declare h1 uuid; h2 uuid; code text; cp uuid; cw uuid; v uuid; img uuid; a uuid; ow uuid; pp uuid; t uuid;
        run uuid; rec uuid; j jsonb; e1 text; e2 text;
begin
  perform test.mk_users(3);
  perform test.as_api_caller(1); h1 := public.create_household('Sec2 One'); code := public.create_invite(h1);
  perform test.as_api_caller(2); perform public.join_household(code);
  perform test.as_api_caller(3); h2 := public.create_household('Sec2 Two');
  perform test.su();
  insert into public.producers (name, country_code, status, origin) values ('Château Sec', 'FR', 'canonical', 'verified')
    returning id into cp;
  insert into public.wines (producer_id, name, wine_type, country_code, region, status, origin)
    values (cp, 'Grand Sec', 'red', 'FR', 'Bordeaux', 'canonical', 'verified') returning id into cw;
  insert into public.wine_vintages (wine_id, year) values (cw, 2018) returning id into v;

  -- ---- 1. a scan outcome only from a current member ----------------------------------------------------------
  perform test.as_service();
  perform public.admin_catalog_set_mode('opt_out', null);
  perform test.as_api_caller(2);
  insert into public.bottle_images (household_id, side, original_path)
    values (h1, 'front', h1 || '/' || gen_random_uuid() || '/photo.jpg') returning id into img;
  insert into public.bottles (household_id, vintage_id, front_image_id) values (h1, v, img);
  insert into public.tastings (household_id, vintage_id, score) values (h1, v, 8) returning id into t;
  perform test.as_service();
  perform public.catalog_note_scan_read(img, h1, test.uid(2), 'Château Sec', 'Grand Sec', 'red');
  perform test.rec('sec2 setup: the reading and its proposal are noted',
    public.catalog_note_scan_proposal(img, test.uid(2), cw, null, 2018));
  -- person 2 leaves the household before saving the outcome
  perform test.as_api_caller(2);
  delete from public.household_members where household_id = h1 and user_id = test.uid(2);
  perform test.rec('sec2 scan outcome: a former member''s reading counts nothing',
    public.catalog_record_scan_outcome(cw, 2018, img) = 'none'
    and (select count(*) from test.sec2_signals()) = 0);

  -- ---- 5. tastings: only while a member of their household --------------------------------------------------
  -- (statements without a filter: with one, the household's read policy already hid the row)
  perform test.rec('sec2 tastings: a former member cannot change their tasting in that household (0 rows)',
    test.affected('update public.tastings set score = 2') = 0);
  perform test.rec('sec2 tastings: ...nor delete it (0 rows)', test.affected('delete from public.tastings') = 0);
  perform test.su();
  perform test.rec('sec2 tastings: the tasting is unchanged', (select score from public.tastings where id = t) = 8);
  perform test.as_api_caller(1);
  insert into public.tastings (household_id, vintage_id, score) values (h1, v, 7) returning id into t;
  perform test.rec('sec2 tastings: a member still changes and deletes their own',
    test.affected(format('update public.tastings set score = 9 where id = %L', t)) = 1
    and test.affected(format('delete from public.tastings where id = %L', t)) = 1);

  -- ---- 3b. recommendations only between friends --------------------------------------------------------------
  perform test.as_api_caller(3); perform public.send_friend_request(test.uid(1));
  perform test.as_api_caller(1); perform public.send_friend_request(test.uid(3));   -- asking back accepts
  perform public.recommend_wine(test.uid(3), v, 'Try it');
  perform test.as_api_caller(3);
  perform test.rec('sec2 recommendations: the friend reads it', test.count_of('select 1 from public.wine_recommendations') = 1);
  perform test.as_api_caller(1); perform public.remove_friend(test.uid(3));
  perform test.rec('sec2 recommendations: after unfriending the sender no longer reads it',
    test.cannot_read('select 1 from public.wine_recommendations'));
  perform test.as_api_caller(3);
  perform test.rec('sec2 recommendations: ...nor the recipient', test.cannot_read('select 1 from public.wine_recommendations'));

  -- ---- 3. a friend request spends its budget before it looks at the person ------------------------------------
  perform test.su();
  for i in 1..30 loop
    perform private.consume_rate_limit(test.uid(1), 'friend_request', 30, interval '1 hour');
  end loop;
  perform test.as_api_caller(1);
  perform test.rec('sec2 friend request: at the limit an unknown id is refused as rate limited, like a real one',
    test.error_of(format('select public.send_friend_request(%L)', gen_random_uuid())) like '54000:%'
    and test.error_of(format('select public.send_friend_request(%L)', test.uid(3))) like '54000:%');

  -- ---- 4. merge_wines: unknown and unseen alike -------------------------------------------------------------
  perform test.as_api_caller(1);
  insert into public.producers (name, status, owner_household_id, origin) values ('Huis Een', 'provisional', h1, 'user_entered')
    returning id into pp;
  insert into public.wines (producer_id, name, wine_type, status, owner_household_id, origin)
    values (pp, 'Eigen Wijn', 'red', 'provisional', h1, 'user_entered') returning id into a;
  perform test.as_api_caller(3);
  insert into public.producers (name, status, owner_household_id, origin) values ('Huis Twee', 'provisional', h2, 'user_entered')
    returning id into pp;
  insert into public.wines (producer_id, name, wine_type, status, owner_household_id, origin)
    values (pp, 'Andere Wijn', 'red', 'provisional', h2, 'user_entered') returning id into ow;
  perform test.as_api_caller(1);
  e1 := test.error_of(format('select public.merge_wines(%L, %L)', a, ow));
  e2 := test.error_of(format('select public.merge_wines(%L, %L)', a, gen_random_uuid()));
  perform test.rec('sec2 merge: another household''s wine is refused exactly like a wine that does not exist (target)',
    e1 = e2 and e1 like '22023:not_found%');
  e1 := test.error_of(format('select public.merge_wines(%L, %L)', ow, a));
  e2 := test.error_of(format('select public.merge_wines(%L, %L)', gen_random_uuid(), a));
  perform test.rec('sec2 merge: ...and as the source', e1 = e2 and e1 like '22023:not_found%');
  perform test.rec('sec2 merge: a visible wine that may not be merged is still not_yours',
    test.error_of(format('select public.merge_wines(%L, %L)', cw, a)) like '42501:not_yours%');

  -- ---- 2. provenance names a catalogue link only once it is verified -----------------------------------------
  perform test.su();
  insert into private.catalog_settings (environment, set_by) values ('pilot', 'test suite')
    on conflict (id) do update set environment = excluded.environment;
  perform test.as_service();
  perform public.catalog_provider_register('{"id":"sec2src","name":"Fixture Sec2"}');
  perform public.admin_catalog_provider_rights('sec2src',
    '{"license":"CC0-1.0","may_store":true,"may_display":true,"commercial_use":true,"rights_status":"verified","rights_evidence":"written by CELLR for tests","rights_verified_at":"2026-11-20","rights_verified_by":"test suite","search_scope":"public"}',
    'our own test data', 'test suite');
  run := public.catalog_import_run_start('sec2src', 'sec2-1', null, null, null, '2026-11-10');
  perform public.catalog_external_import('sec2src', run,
    '[{"external_id":"S1","producer":"Château Sec","name":"Grand Sec","wine_type":"red","country_code":"FR"}]', true);
  perform public.catalog_import_run_finish(run, false, '{}');
  perform test.su();
  select id into rec from public.catalog_external_records where external_id = 'S1';
  insert into public.catalog_record_links (record_id, wine_id, state) values (rec, cw, 'suggested')
    on conflict (record_id) do update set wine_id = excluded.wine_id, state = 'suggested', decided_at = null;
  perform test.as_api_caller(1);
  j := public.catalog_record_provenance(h1, rec);
  perform test.rec('sec2 provenance: a suggested link is not named', j->>'externalId' = 'S1' and j->'link' = 'null'::jsonb);
  perform test.su();
  update public.catalog_record_links set state = 'rejected', decided_at = now() where record_id = rec;
  perform test.as_api_caller(1);
  j := public.catalog_record_provenance(h1, rec);
  perform test.rec('sec2 provenance: nor a rejected one', j->'link' = 'null'::jsonb);
  perform test.su();
  update public.catalog_record_links set state = 'verified' where record_id = rec;
  perform test.as_api_caller(1);
  j := public.catalog_record_provenance(h1, rec);
  perform test.rec('sec2 provenance: a verified link is', j->'link'->>'wineId' = cw::text and j->'link'->>'state' = 'verified');

  -- ---- 7. search_path -----------------------------------------------------------------------------------------
  perform test.su();
  perform test.rec('sec2: private.catalog_scan_read_ttl pins its search_path',
    exists (select 1 from pg_proc p, unnest(coalesce(p.proconfig, '{}')) x
             where p.oid = 'private.catalog_scan_read_ttl()'::regprocedure and x like 'search_path=%'));
end $$;
rollback;
