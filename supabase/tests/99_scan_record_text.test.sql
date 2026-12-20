begin;
-- 20261213000063: the label text may find a record of a source shown to people (never a pilot or switched-off source),
-- the photo row says so, and the admin sees counts and timings only.

create function test.srt_record(ext text) returns uuid language sql security definer as $$
  select id from public.catalog_external_records where external_id = ext
$$;
grant execute on function test.srt_record(text) to public;
create function test.srt_env(e text) returns void language sql security definer as $$
  insert into private.catalog_settings (environment, set_by) values (e, 'test suite')
  on conflict (id) do update set environment = excluded.environment
$$;
grant execute on function test.srt_env(text) to public;

do $$
declare h1 uuid; h2 uuid; cp uuid; cw uuid; run uuid; prun uuid; pp uuid; pw uuid; v uuid; img uuid; img2 uuid;
        img3 uuid; s jsonb; ids uuid[];
        rights text := '{"license":"CC BY 4.0","license_url":"https://creativecommons.org/licenses/by/4.0/","attribution":"Fixture SRT dataset","may_store":true,"may_display":true,"commercial_use":true,"rights_status":"verified","rights_evidence":"written by CELLR for tests","rights_verified_at":"2026-12-04","rights_verified_by":"test suite"}';
        label constant text[] := array['bodegas lejanas', 'vina norte', 'vina', 'norte', 'bodegas', 'lejanas', '2019',
                                       'vina sur', 'sur', 'castillo canon', 'cuvee canon'];
begin
  perform test.mk_users(2);
  perform test.as_user(1); h1 := public.create_household('SRT 1');
  perform test.as_user(2); h2 := public.create_household('SRT 2');
  perform test.su();
  perform test.srt_env('pilot');
  insert into public.producers (name, country_code, status, origin) values ('Castillo Canon', 'ES', 'canonical', 'verified')
    returning id into cp;
  insert into public.wines (producer_id, name, wine_type, country_code, status, origin)
    values (cp, 'Cuvée Canon', 'red', 'ES', 'canonical', 'verified') returning id into cw;

  perform test.as_service();
  perform public.catalog_provider_register('{"id":"srtsrc","name":"Fixture SRT"}');
  perform public.admin_catalog_provider_rights('srtsrc', rights::jsonb || '{"search_scope":"off"}', 'our own test data', 'test suite');
  run := public.catalog_import_run_start('srtsrc', 'srt-1', null, null, null, '2026-12-01');
  perform public.catalog_external_import('srtsrc', run, $b$[
    {"external_id":"N1","producer":"Bodegas Lejanas","name":"Viña Norte","wine_type":"red","country_code":"ES","vintages":[2018,2019]},
    {"external_id":"N2","producer":"Bodegas Lejanas","name":"Viña Sur","wine_type":"white","country_code":"ES"},
    {"external_id":"N3","producer":"Bodegas Lejanas","name":"Viña Oeste","wine_type":"red","country_code":"ES"},
    {"external_id":"N4","producer":"Castillo Canon","name":"Cuvée Canon","wine_type":"red","country_code":"ES"}
  ]$b$, true);
  perform public.catalog_import_run_finish(run, false, '{}');
  perform public.catalog_provider_register('{"id":"srtpilot","name":"Pilot SRT"}');
  perform public.admin_catalog_provider_rights('srtpilot', '{"license":"CC0-1.0","may_store":true,"may_display":true,"search_scope":"pilot"}', 'evaluation', 'test suite');
  prun := public.catalog_import_run_start('srtpilot', 'p-1', null, null, null, '2026-12-01', true);
  perform public.catalog_external_import('srtpilot', prun, '[{"external_id":"PN1","producer":"Bodegas Lejanas","name":"Viña Norte","wine_type":"red"}]', true);
  perform public.catalog_import_run_finish(prun, false, '{}');

  -- ---- a source that is off (X-Wines today): nothing, so the app scans exactly as before -------------------------
  perform test.as_user(1);
  perform test.rec('srt: a switched-off source gives no record, and a pilot source never does',
    test.count_of(format('select 1 from public.find_records_by_label_text(%L, %L::text[])', h1, label)) = 0);

  -- ---- the source shown to people -------------------------------------------------------------------------------
  perform test.as_service();
  perform public.admin_catalog_provider_rights('srtsrc', rights::jsonb || '{"search_scope":"public"}', 'our own test data', 'test suite');
  perform test.as_user(1);
  select array_agg(record_id order by name) into ids from public.find_records_by_label_text(h1, label);
  perform test.rec('srt: only records whose producer AND name are both printed (never the pilot''s copy)',
    ids = array[test.srt_record('N4'), test.srt_record('N1'), test.srt_record('N2')]);
  perform test.rec('srt: a record comes with its source, credit, licence, colour, country and listed vintages',
    (select provider_id = 'srtsrc' and provider_name = 'Fixture SRT' and attribution = 'Fixture SRT dataset'
            and license = 'CC BY 4.0' and wine_type = 'red' and country_code = 'ES' and vintages = '{2018,2019}'
            and producer = 'Bodegas Lejanas' and name = 'Viña Norte' and modified is false
       from public.find_records_by_label_text(h1, label) where record_id = test.srt_record('N1')));
  perform test.rec('srt: the producer alone does not find a record',
    test.count_of(format('select 1 from public.find_records_by_label_text(%L, %L::text[])', h1,
                         array['bodegas lejanas', 'rioja'])) = 0);
  perform test.rec('srt: naming another household returns nothing',
    test.count_of(format('select 1 from public.find_records_by_label_text(%L, %L::text[])', h2, label)) = 0);
  perform test.rec('srt: phrases are bounded (only the first 400 count)',
    test.count_of(format('select 1 from public.find_records_by_label_text(%L, %L::text[])', h1,
                         array_cat(array_fill('x'::text, array[400]), array['bodegas lejanas', 'vina norte']))) = 0);
  perform test.as_anon();
  perform test.rec('srt: not callable without signing in',
    test.denied(format('select * from public.find_records_by_label_text(%L, %L::text[])', h1, label)));

  -- a record an admin verified as a canonical wine is that wine's (found by find_wines_by_label_text), not a record
  perform test.as_service();
  perform test.rec('srt: an admin verifies the link', public.admin_catalog_record_decide(test.srt_record('N4'), cw, 'verified', 'same wine', test.uid(1)) = 'ok');
  perform test.as_user(1);
  perform test.rec('srt: a record verified as a canonical wine is no longer offered as a record',
    not exists (select 1 from public.find_records_by_label_text(h1, label) where record_id = test.srt_record('N4')));

  -- switched off again (Admin -> External sources): the next scan gets nothing at once
  perform test.as_service();
  perform public.admin_catalog_provider_rights('srtsrc', rights::jsonb || '{"search_scope":"off"}', 'switched off', 'test suite');
  perform test.as_user(1);
  perform test.rec('srt: switching the source off again stops it at once',
    test.count_of(format('select 1 from public.find_records_by_label_text(%L, %L::text[])', h1, label)) = 0);
  perform test.as_service();
  perform public.admin_catalog_provider_rights('srtsrc', rights::jsonb || '{"search_scope":"public"}', 'restored', 'test suite');

  -- ---- measuring, household-private ------------------------------------------------------------------------------
  -- The person stores the photo; the server writes what it measured (20261228000078).
  perform test.as_user(1);
  insert into public.bottle_images (household_id, side, original_path)
    values (h1, 'front', h1 || '/r1/photo.jpg') returning id into img;
  insert into public.bottle_images (household_id, side, original_path)
    values (h1, 'front', h1 || '/r2/photo.jpg') returning id into img2;
  insert into public.bottle_images (household_id, side, original_path)
    values (h1, 'front', h1 || '/r3/photo.jpg') returning id into img3;
  perform test.as_service();
  update public.bottle_images set cache_result = 'miss', text_result = 'record_hit', text_record_id = test.srt_record('N1'),
                                  text_year = 2019, ocr_ms = 1500, lookup_ms = 20 where id = img;
  update public.bottle_images set cache_result = 'miss', text_result = 'record_hit', text_record_id = test.srt_record('N2')
   where id = img2;
  update public.bottle_images set cache_result = 'miss', text_result = 'record_hit', text_record_id = test.srt_record('N3')
   where id = img3;
  perform test.rec('srt: a proposed record is only kept with a record hit, a proposed wine never with one',
    test.denied(format('insert into public.bottle_images (household_id, side, original_path, text_result, text_record_id) values (%L, %L, %L, %L, %L)',
                       h1, 'front', h1 || '/x/photo.jpg', 'hit', test.srt_record('N1')))
    and test.denied(format('insert into public.bottle_images (household_id, side, original_path, text_result, text_wine_id) values (%L, %L, %L, %L, %L)',
                           h1, 'front', h1 || '/x/photo.jpg', 'record_hit', cw))
    and test.denied(format('insert into public.bottle_images (household_id, side, original_path, text_result, text_year) values (%L, %L, %L, %L, %L)',
                           h1, 'front', h1 || '/x/photo.jpg', 'miss', 2019)));

  -- photo 1: the wine made from the record (R-27), saved with the year read; photo 2: saved as another wine; 3: not yet
  perform test.as_user(1);
  insert into public.producers (name, country_code, status, owner_household_id, origin)
    values ('Bodegas Lejanas', 'ES', 'provisional', h1, 'user_entered') returning id into pp;
  insert into public.wines (producer_id, name, wine_type, country_code, status, owner_household_id, origin)
    values (pp, 'Viña Norte', 'red', 'ES', 'provisional', h1, 'user_entered') returning id into pw;
  perform test.rec('srt: the wine made from the record keeps it as its origin',
    public.record_wine_origin(h1, pw, test.srt_record('N1')) = 'created');
  insert into public.wine_vintages (wine_id, year) values (pw, 2019) returning id into v;
  insert into public.bottles (household_id, vintage_id, front_image_id) values (h1, v, img);
  insert into public.bottles (household_id, vintage_id, front_image_id) values (h1, v, img2);

  -- the app's report of the readings, stored by the server (numbers and fixed words; one hostile row cannot put text
  -- on the page)
  perform test.as_service();
  insert into public.analytics_events (user_id, name, props) values
    (test.uid(1), 'wine_scan_completed', '{"outcome":"new","path":"label_record","scan_ms":1800,"ocr_ms":900,"request_ms":600}'),
    (test.uid(1), 'wine_scan_completed', '{"outcome":"found","path":"vision","scan_ms":7400,"ocr_ms":1200,"request_ms":6000}'),
    (test.uid(1), 'wine_scan_completed', '{"outcome":"found","path":"<b>Bodegas</b>","scan_ms":99999999}');

  s := public.admin_recognition_paths(now() - interval '1 day', now() + interval '1 day');
  perform test.rec('srt: record hits are counted apart from text hits, and count as text attempts',
    (s->>'recordHits')::int = 3 and (s->>'recordHitsWithYear')::int = 1 and (s->>'textHits')::int = 0
    and (s->>'textAttempts')::int = 3);
  perform test.rec('srt: what people did with a record proposal: accepted, another wine, not yet saved',
    (s->'recordOutcomes'->>'accepted')::int = 1 and (s->'recordOutcomes'->>'differentWine')::int = 1
    and (s->'recordOutcomes'->>'unsaved')::int = 1);
  perform test.rec('srt: time from photo to proposal, clamped, per path word (any other word is counted as other)',
    (s->'endToEnd'->>'readings')::int = 3 and (s->'endToEnd'->>'p95Ms')::numeric <= 120000
    and (s->'endToEnd'->'byPath'->'label_record'->>'n')::int = 1
    and (s->'endToEnd'->'byPath'->'other'->>'n')::int = 1
    and (s->'endToEnd'->>'requestAvgMs')::numeric = 3300);
  perform test.rec('srt: nothing in it names a household, a wine, a record or a text',
    s::text !~ h1::text and s::text !~ pw::text and s::text !~ test.srt_record('N1')::text
    and s::text !~* 'lejanas' and s::text !~* 'norte');
  perform test.as_user(1);
  perform test.rec('srt: people cannot read the recognition paths',
    test.denied('select public.admin_recognition_paths(now() - interval ''1 day'', now() + interval ''1 day'')'));

  -- ---- a withdrawn record keeps the measurement, and deleting the household takes it along --------------------------
  perform test.su();
  delete from public.bottles where household_id = h1;
  delete from public.households where id = h1;
  perform test.rec('srt: deleting a household deletes its photo rows and their measurements',
    not exists (select 1 from public.bottle_images where household_id = h1));
end $$;
rollback;
