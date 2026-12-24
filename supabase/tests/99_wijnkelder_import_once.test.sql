-- Migration 0091: a Wijnkelder backup comes over once (public.import_wijnkelder_once, public.wijnkelder_import_lookup).
-- Many sessions at once, and a session that dies: scripts/db-wijnkelder-import-concurrency.sh.
begin;

-- What the tables hold, whoever asks.
create function test.imports(h uuid) returns bigint language sql security definer as $$
  select count(*) from private.wijnkelder_imports where household_id = h
$$;
create function test.import_columns() returns text language sql security definer as $$
  select string_agg(attname, ',' order by attname) from pg_attribute
   where attrelid = 'private.wijnkelder_imports'::regclass and attnum > 0 and not attisdropped
$$;
create function test.import_row(h uuid, k uuid) returns text language sql security definer as $$
  select r::text from private.wijnkelder_imports r where household_id = h and key = k
$$;
create function test.in_household(h uuid) returns text language sql security definer as $$
  select format('%s/%s/%s/%s/%s',
    (select count(*) from public.bottles where household_id = h and status = 'in_cellar'),
    (select count(*) from public.bottles where household_id = h and status = 'opened'),
    (select count(*) from public.cellar_locations where household_id = h),
    (select count(*) from public.tastings where household_id = h),
    (select count(*) from public.wishlist_items where household_id = h))
$$;
create function test.import_forbidden(q text) returns boolean language plpgsql as $$
begin
  execute q;
  return false;
exception when insufficient_privilege then return true;
end $$;
grant execute on all functions in schema test to public;

do $$
declare
  h1 uuid; h2 uuid; p uuid; w1 uuid; w2 uuid; v1 uuid; v2 uuid; v3 uuid; foreign_v uuid; code text; j jsonb; plan jsonb; bad jsonb; big jsonb;
  k1 uuid := gen_random_uuid(); k2 uuid := gen_random_uuid(); k3 uuid := gen_random_uuid(); k4 uuid := gen_random_uuid();
  k5 uuid := gen_random_uuid(); k6 uuid := gen_random_uuid();
  hash_a text := repeat('a', 64); hash_b text := repeat('b', 64); hash_c text := repeat('c', 64);
  started timestamptz; took interval; ask text; look text; before text;
  nil constant jsonb := '{"wines":0,"units":[],"bottles":[],"tastings":[],"favorites":[],"wishes":[],"values":[]}';
begin
  perform test.mk_users(4);
  perform test.as_user(1); h1 := public.create_household('Home'); code := public.create_invite(h1);
  perform test.as_user(2); perform public.join_household(code);        -- 1 and 2 share household 1
  perform test.as_user(3); h2 := public.create_household('Elsewhere'); -- 3 is a stranger, 4 has no household
  insert into public.producers (name, country_code, owner_household_id) values ('Verre Buren', 'FR', h2) returning id into p;
  insert into public.wines (producer_id, name, wine_type, country_code, owner_household_id)
    values (p, 'Van Hen', 'red', 'FR', h2) returning id into w1;
  insert into public.wine_vintages (wine_id, year) values (w1, 2018) returning id into foreign_v;
  perform test.as_user(1);
  insert into public.producers (name, country_code, owner_household_id) values ('Oud Huis', 'FR', h1) returning id into p;
  insert into public.wines (producer_id, name, wine_type, country_code, owner_household_id)
    values (p, 'Rood', 'red', 'FR', h1) returning id into w1;
  insert into public.wines (producer_id, name, wine_type, country_code, owner_household_id)
    values (p, 'Wit', 'white', 'FR', h1) returning id into w2;
  insert into public.wine_vintages (wine_id, year) values (w1, 2015) returning id into v1;
  insert into public.wine_vintages (wine_id, year) values (w2, null) returning id into v2;
  insert into public.wine_vintages (wine_id, year) values (w1, 2016) returning id into v3;

  -- two bottles in a rack, one without a place, one drunk before with its note; a star, two wishes, an own value
  plan := jsonb_build_object(
    'wines', 2,
    'units', jsonb_build_array(jsonb_build_object('label', 'Rek 1', 'kind', 'rack', 'rows', 2, 'cols', 3)),
    'bottles', jsonb_build_array(
      jsonb_build_object('vintage_id', v1, 'format_ml', 750, 'unit', 0, 'loc_row', 1, 'loc_col', 1, 'purchase_price_cents', 1250,
                         'currency', 'EUR', 'purchased_at', '2021-06-12', 'purchased_from', 'De Winkel', 'notes', 'Cadeau'),
      jsonb_build_object('vintage_id', v1, 'format_ml', 750, 'unit', 0, 'loc_row', 1, 'loc_col', 2),
      jsonb_build_object('vintage_id', v2, 'format_ml', 1500),
      jsonb_build_object('vintage_id', v2, 'format_ml', 750, 'opened', true, 'opened_at', '2020-05-01T12:00:00Z')),
    'tastings', jsonb_build_array(
      jsonb_build_object('vintage_id', v2, 'bottle', 3, 'score', 9, 'note', 'Prachtig', 'tasted_at', '2020-05-01T12:00:00Z'),
      jsonb_build_object('vintage_id', v1, 'score', 8.4, 'tasted_at', '2020-06-01T12:00:00Z')),
    'favorites', jsonb_build_array(w1),
    'wishes', jsonb_build_array(jsonb_build_object('wine_id', w2, 'year', null, 'note', 'Voor Kerst', 'max_price_cents', 2000),
                                jsonb_build_object('wine_id', w1, 'year', 2016)),
    'values', jsonb_build_array(jsonb_build_object('vintage_id', v1, 'my_value_cents', 4500)));
  ask := format('select public.import_wijnkelder_once(%L, %L, %L, null, %L::jsonb)', h1, k1, hash_a, plan);
  look := format('select public.wijnkelder_import_lookup(%L, %L, %L)', h1, k1, hash_a);

  -- ---- who may call -----------------------------------------------------------------------------------------------
  perform test.as_anon();
  perform test.rec('import once: a visitor may neither import nor look',
    test.import_forbidden(ask) and test.import_forbidden(look));
  perform test.as_service();
  perform test.rec('import once: nor may the service role, which is nobody',
    test.import_forbidden(ask) and test.import_forbidden(look)
    and test.import_forbidden('select 1 from private.wijnkelder_imports'));
  perform test.as_user(3);
  perform test.rec('import once: someone of another household is refused, both ways',
    test.error_of(ask) = '42501:not_a_member' and test.error_of(look) = '42501:not_a_member');
  perform test.as_user(4);
  perform test.rec('import once: so is someone without a household',
    test.error_of(ask) = '42501:not_a_member' and test.error_of(look) = '42501:not_a_member');
  perform test.as_user(1);
  perform test.rec('import once: a member cannot read, make, change or delete a claim themselves',
    test.import_forbidden('select 1 from private.wijnkelder_imports')
    and test.import_forbidden(format('insert into private.wijnkelder_imports (household_id, key, file_hash, imported_by) values (%L, %L, %L, %L)', h1, k1, hash_a, test.uid(1)))
    and test.import_forbidden('update private.wijnkelder_imports set counts = null')
    and test.import_forbidden('delete from private.wijnkelder_imports'));
  perform test.rec('import once: nothing of all that was written',
    test.in_household(h1) = '0/0/0/0/0' and test.imports(h1) = 0);

  -- ---- what is refused, whole -------------------------------------------------------------------------------------
  perform test.rec('import once: a missing key, a hash that is none, and a plan that is none are refused',
    test.error_of(format('select public.import_wijnkelder_once(%L, null, %L, null, %L::jsonb)', h1, hash_a, plan)) = '22023:invalid_arguments'
    and test.error_of(format('select public.import_wijnkelder_once(%L, %L, ''abc'', null, %L::jsonb)', h1, k1, plan)) = '22023:invalid_arguments'
    and test.error_of(format('select public.import_wijnkelder_once(%L, %L, %L, null, ''[]''::jsonb)', h1, k1, hash_a)) = '22023:invalid_arguments'
    and test.error_of(format('select public.import_wijnkelder_once(%L, %L, %L, null, %L::jsonb)', h1, k1, hash_a, plan - 'wishes')) = '22023:invalid_arguments'
    and test.error_of(format('select public.import_wijnkelder_once(%L, %L, %L, null, %L::jsonb)', h1, k1, hash_a, plan - 'wines')) = '22023:invalid_arguments');
  select jsonb_agg(jsonb_build_object('vintage_id', v1)) into big from generate_series(1, 5001);
  perform test.rec('import once: more than 5000 bottles are refused',
    test.error_of(format('select public.import_wijnkelder_once(%L, %L, %L, null, %L::jsonb)', h1, k1, hash_a,
                         jsonb_set(nil, '{bottles}', big))) = '22023:invalid_arguments');
  bad := jsonb_set(plan, '{tastings,1,vintage_id}', to_jsonb(foreign_v));
  perform test.rec('import once: a wine of another household is refused by the person''s own rights',
    test.denied(format('select public.import_wijnkelder_once(%L, %L, %L, null, %L::jsonb)', h1, k1, hash_a, bad)));
  bad := jsonb_set(plan, '{bottles,1,loc_col}', '1');
  perform test.rec('import once: two bottles in one spot are refused',
    test.error_of(format('select public.import_wijnkelder_once(%L, %L, %L, null, %L::jsonb)', h1, k1, hash_a, bad)) like '23505:%');
  bad := jsonb_set(plan, '{tastings,0,bottle}', '0');
  perform test.rec('import once: a tasting of a bottle of another wine is refused',
    test.error_of(format('select public.import_wijnkelder_once(%L, %L, %L, null, %L::jsonb)', h1, k1, hash_a, bad)) = '23514:tasting_bottle_mismatch');
  perform test.rec('import once: whatever was refused left nothing, not a place, not a bottle, and the key is free',
    test.in_household(h1) = '0/0/0/0/0' and test.imports(h1) = 0
    and public.wijnkelder_import_lookup(h1, k1, hash_a) = '{"running": false, "key": null, "file": null}');

  -- ---- once -----------------------------------------------------------------------------------------------------------
  insert into public.wishlist_items (household_id, wine_id, year, note) values (h1, w1, 2016, 'Stond er al');
  j := public.import_wijnkelder_once(h1, k1, hash_a, null, plan);
  perform test.rec('import once: it says what came in',
    j->>'status' = 'added' and j->'import'->>'key' = k1::text and (j->'import'->>'mine')::boolean
    and j->'import'->'counts' = '{"units":1,"wines":2,"bottles":3,"opened":1,"tastings":2,"favorites":1,"wishes":1,"values":1}');
  perform test.rec('import once: and that is what is there', test.in_household(h1) = '3/1/1/2/2');
  perform test.rec('import once: the bottles stand where the plan says, with what is known of them',
    exists (select 1 from public.bottles b join public.cellar_locations l on l.id = b.location_id
             where l.label = 'Rek 1' and l.grid_rows = 2 and l.grid_cols = 3 and b.loc_row = 1 and b.loc_col = 1 and b.vintage_id = v1
               and b.purchase_price_cents = 1250 and b.currency = 'EUR' and b.purchased_at = '2021-06-12'
               and b.purchased_from = 'De Winkel' and b.notes = 'Cadeau')
    and exists (select 1 from public.bottles b where b.vintage_id = v2 and b.location_id is null and b.format_ml = 1500 and b.status = 'in_cellar'));
  perform test.rec('import once: everything is the person''s who brought it',
    not exists (select 1 from public.bottles b where b.household_id = h1 and b.added_by is distinct from test.uid(1))
    and not exists (select 1 from public.tastings t where t.household_id = h1 and t.user_id <> test.uid(1)));
  perform test.rec('import once: the opened bottle has its own day and its own note',
    exists (select 1 from public.bottles b join public.tastings t on t.bottle_id = b.id
             where b.status = 'opened' and b.opened_at = '2020-05-01T12:00:00Z' and b.vintage_id = v2 and t.score = 9 and t.note = 'Prachtig'));
  perform test.rec('import once: a rating keeps its tenth of a star',
    exists (select 1 from public.tastings t where t.household_id = h1 and t.vintage_id = v1 and t.bottle_id is null and t.score = 8.4));
  perform test.rec('import once: a wish that was there stays as it was, a new one keeps its note and price',
    (select note from public.wishlist_items where household_id = h1 and wine_id = w1 and year = 2016) = 'Stond er al'
    and exists (select 1 from public.wishlist_items where household_id = h1 and wine_id = w2 and year is null and note = 'Voor Kerst' and max_price_cents = 2000));
  perform test.rec('import once: the star and the own value are in',
    exists (select 1 from public.favorites f where f.user_id = test.uid(1) and f.wine_id = w1)
    and (select my_value_cents from public.vintage_insights where household_id = h1 and vintage_id = v1) = 4500);

  j := public.import_wijnkelder_once(h1, k1, hash_a, null, plan);
  perform test.rec('import once: the same request again gets the first answer and adds nothing',
    j->>'status' = 'replayed' and (j->'import'->'counts'->>'bottles')::int = 3 and test.in_household(h1) = '3/1/1/2/2');
  j := public.import_wijnkelder_once(h1, k1, hash_b, null, plan);
  perform test.rec('import once: the key with another file adds nothing', j->>'status' = 'mismatch' and test.in_household(h1) = '3/1/1/2/2');

  -- ---- the same file with another key -------------------------------------------------------------------------------
  j := public.import_wijnkelder_once(h1, k2, hash_a, null, plan);
  perform test.rec('import once: the same file under another key is refused with the import it was in',
    j->>'status' = 'same_file' and j->'import'->>'key' = k1::text and (j->'import'->>'mine')::boolean and test.in_household(h1) = '3/1/1/2/2');
  perform test.as_user(2);
  j := public.import_wijnkelder_once(h1, k2, hash_a, null, plan);
  perform test.rec('import once: also for another member, who is told it was not theirs and not whose',
    j->>'status' = 'same_file' and not (j->'import'->>'mine')::boolean and j::text not like '%' || test.uid(1) || '%' and test.in_household(h1) = '3/1/1/2/2');
  j := public.import_wijnkelder_once(h1, k2, hash_a, gen_random_uuid(), plan);
  perform test.rec('import once: naming some other import does not let it in', j->>'status' = 'same_file' and test.imports(h1) = 1);
  bad := jsonb_set(plan, '{units,0,label}', '"Rek 2"');
  j := public.import_wijnkelder_once(h1, k2, hash_a, k1, bad);
  perform test.rec('import once: naming the one that was shown does',
    j->>'status' = 'added' and test.in_household(h1) = '6/2/2/4/2' and test.imports(h1) = 2);
  perform test.rec('import once: wishes and the own value are not doubled by it',
    j->'import'->'counts'->>'wishes' = '0' and j->'import'->'counts'->>'values' = '0');
  perform test.as_user(1);
  j := public.import_wijnkelder_once(h1, k3, hash_a, k1, bad);
  perform test.rec('import once: an import that landed since is shown first, not doubled over',
    j->>'status' = 'same_file' and j->'import'->>'key' = k2::text and test.imports(h1) = 2);

  -- an own value given since is never replaced; a row without one takes it
  update public.vintage_insights set my_value_cents = 9900 where household_id = h1 and vintage_id = v1;
  insert into public.vintage_insights (household_id, vintage_id, my_value_cents) values (h1, v3, null);
  j := public.import_wijnkelder_once(h1, k4, hash_b, null, jsonb_set(nil, '{values}',
         jsonb_build_array(jsonb_build_object('vintage_id', v1, 'my_value_cents', 1), jsonb_build_object('vintage_id', v3, 'my_value_cents', 2),
                           jsonb_build_object('vintage_id', v3, 'my_value_cents', 3))));
  perform test.rec('import once: an own value given since stays, an empty one is filled, once',
    j->'import'->'counts'->>'values' = '1'
    and (select my_value_cents from public.vintage_insights where household_id = h1 and vintage_id = v1) = 9900
    and (select my_value_cents from public.vintage_insights where household_id = h1 and vintage_id = v3) = 3);

  -- ---- looking --------------------------------------------------------------------------------------------------------
  j := public.wijnkelder_import_lookup(h1, k1, null);
  perform test.rec('import once: looked up by its key',
    j->'key'->>'hash' = hash_a and (j->'key'->>'mine')::boolean and (j->'key'->'counts'->>'bottles')::int = 3 and j->'file' = 'null');
  j := public.wijnkelder_import_lookup(h1, null, hash_a);
  perform test.rec('import once: and by its file, the newest', j->'key' = 'null' and j->'file'->>'key' = k2::text and not (j->'file'->>'mine')::boolean);
  j := public.wijnkelder_import_lookup(h1, k5, hash_c);
  perform test.rec('import once: what never came in is not known', j = '{"running": false, "key": null, "file": null}');
  perform test.as_user(3);
  j := public.wijnkelder_import_lookup(h2, k1, hash_a);
  perform test.rec('import once: a household knows only its own', j = '{"running": false, "key": null, "file": null}');
  j := public.import_wijnkelder_once(h2, k1, hash_a, null, nil);
  perform test.rec('import once: the same key and file in another household is another import', j->>'status' = 'added');

  -- ---- what is kept ---------------------------------------------------------------------------------------------------
  perform test.rec('import once: kept are the hash, counts, the person and the time, and nothing else',
    test.import_columns() = 'counts,created_at,file_hash,household_id,imported_by,key'
    and test.import_row(h1, k1) !~* '(rood|wit|rek|winkel|cadeau|kerst|prachtig)');
  perform test.su();
  perform test.rec('import once: text cannot get into the counts',
    test.error_of(format('update private.wijnkelder_imports set counts = ''{"bottles":"Rood"}'' where household_id = %L', h1)) like '23514:%');

  -- ---- the largest import the app allows, within the API's own 8 seconds --------------------------------------------
  perform test.as_user(1);
  select jsonb_agg(jsonb_build_object('vintage_id', case when n % 2 = 0 then v1 else v2 end, 'format_ml', 750,
                     'unit', (n - 1) / 900, 'loc_row', ((n - 1) % 900) / 30 + 1, 'loc_col', (n - 1) % 30 + 1, 'notes', 'Fles ' || n,
                     'opened', n > 4000, 'opened_at', case when n > 4000 then '2020-05-01T12:00:00Z' end) order by n)
    into big from generate_series(1, 5000) n;
  plan := jsonb_build_object('wines', 2, 'bottles', big, 'favorites', '[]'::jsonb, 'wishes', '[]'::jsonb, 'values', '[]'::jsonb,
    'units', (select jsonb_agg(jsonb_build_object('label', 'Groot ' || n, 'kind', 'rack', 'rows', 30, 'cols', 30)) from generate_series(1, 6) n),
    'tastings', (select jsonb_agg(jsonb_build_object('vintage_id', case when n % 2 = 0 then v1 else v2 end, 'bottle', n - 1, 'score', 7,
                                                     'note', 'Fles ' || n, 'tasted_at', '2020-05-01T12:00:00Z')) from generate_series(4001, 5000) n));
  started := clock_timestamp();
  j := public.import_wijnkelder_once(h1, k5, hash_c, null, plan);
  took := clock_timestamp() - started;
  raise notice 'import once: 5000 bottles, 1000 of them opened with a note, took %', took;
  perform test.rec('import once: 5000 bottles come in within 8 seconds (' || round(extract(epoch from took), 1) || ' s)',
    j->>'status' = 'added' and took < interval '8 seconds'
    and (j->'import'->'counts'->>'bottles')::int = 4000 and (j->'import'->'counts'->>'opened')::int = 1000);
  perform test.rec('import once: each of them the one the plan meant: spot, note and tasting belong together',
    (select count(*) from public.bottles b join public.cellar_locations l on l.id = b.location_id
      where l.label like 'Groot %'
        and b.notes = 'Fles ' || ((substr(l.label, 7)::int - 1) * 900 + (b.loc_row - 1) * 30 + b.loc_col)) = 4000
    and (select count(*) from public.tastings t join public.bottles b on b.id = t.bottle_id
          where b.status = 'opened' and t.note = b.notes) = 1000);

  -- Each bottle its own: every field of it, whether and when it was opened, and its tasting, in an order that is neither
  -- that of a spot nor of a value, with the opened ones all through the list.
  select jsonb_agg(jsonb_build_object('vintage_id', case when n % 2 = 0 then v1 else v2 end, 'format_ml', case when n % 7 = 0 then 1500 else 750 end,
                     'unit', case when n % 5 > 0 then (n - 1) / 900 end, 'loc_row', case when n % 5 > 0 then ((n - 1) % 900) / 30 + 1 end,
                     'loc_col', case when n % 5 > 0 then (n - 1) % 30 + 1 end, 'purchase_price_cents', n, 'currency', 'EUR',
                     'purchased_at', date '2001-01-01' + n, 'purchased_from', 'Winkel ' || n, 'notes', 'Eigen ' || n,
                     'opened', n % 5 = 0, 'opened_at', case when n % 5 = 0 then timestamptz '2016-01-01T12:00:00Z' + n * interval '1 hour' end)
                   order by pos),
         jsonb_agg(jsonb_build_object('vintage_id', case when n % 2 = 0 then v1 else v2 end, 'bottle', pos - 1, 'score', 1 + (n % 91) / 10.0,
                                      'note', 'Proef ' || n, 'tasted_at', '2020-05-01T12:00:00Z') order by n)
           filter (where n % 5 = 0)
    into big, bad
    from (select n, row_number() over (order by md5(n::text)) as pos from generate_series(1, 5000) n) mixed;
  plan := jsonb_set(jsonb_set(jsonb_set(plan, '{bottles}', big), '{tastings}', bad), '{units}',
    (select jsonb_agg(jsonb_build_object('label', 'Eigen ' || n, 'kind', 'rack', 'rows', 30, 'cols', 30) order by n) from generate_series(1, 6) n));
  started := clock_timestamp();
  j := public.import_wijnkelder_once(h1, gen_random_uuid(), repeat('9', 64), null, plan);
  took := clock_timestamp() - started;
  raise notice 'import once: 5000 bottles in a mixed order, all fields filled in, took %', took;
  perform test.rec('import once: every bottle has its own fields, its own day and its own tasting (' || round(extract(epoch from took), 1) || ' s)',
    j->>'status' = 'added' and took < interval '8 seconds'
    and (select count(*) from public.bottles b
           cross join lateral (select case when b.notes like 'Eigen %' then substr(b.notes, 7)::int end as n) x
           left join public.cellar_locations l on l.id = b.location_id
           left join public.tastings t on t.bottle_id = b.id
          where b.household_id = h1 and b.notes like 'Eigen %'
            and b.vintage_id = case when n % 2 = 0 then v1 else v2 end and b.format_ml = case when n % 7 = 0 then 1500 else 750 end
            and b.purchase_price_cents = n and b.currency = 'EUR' and b.purchased_at = date '2001-01-01' + n and b.purchased_from = 'Winkel ' || n
            and case when n % 5 = 0
                then b.status = 'opened' and b.opened_at = timestamptz '2016-01-01T12:00:00Z' + n * interval '1 hour'
                     and t.note = 'Proef ' || n and t.score = round(1 + (n % 91) / 10.0, 1)
                else b.status = 'in_cellar' and b.opened_at is null and t.id is null
                     and l.label = 'Eigen ' || ((n - 1) / 900 + 1) and b.loc_row = ((n - 1) % 900) / 30 + 1 and b.loc_col = (n - 1) % 30 + 1 end) = 5000);
  before := test.in_household(h1);

  -- ---- at most twenty in 24 hours, per household ---------------------------------------------------------------------
  perform test.su();
  update private.wijnkelder_imports set created_at = created_at - interval '25 hours' where household_id = h1;
  perform test.as_user(1);
  for n in 1..20 loop
    j := public.import_wijnkelder_once(h1, gen_random_uuid(), encode(sha256(('many ' || n)::bytea), 'hex'), null, nil);
    exit when j->>'status' <> 'added';
  end loop;
  perform test.rec('import once: twenty files in a day come in, older ones do not count', j->>'status' = 'added' and test.imports(h1) = 25);
  ask := format('select public.import_wijnkelder_once(%L, %L, %L, null, %L::jsonb)', h1, gen_random_uuid(), repeat('e', 64), plan);
  perform test.rec('import once: the next one is refused, and nothing of it is there',
    test.error_of(ask) = '54000:too_many_imports' and test.imports(h1) = 25 and test.in_household(h1) = before);
  perform test.as_user(2);
  perform test.rec('import once: for another member of the household too', test.error_of(ask) = '54000:too_many_imports');
  j := public.import_wijnkelder_once(h1, k1, hash_a, null, nil);
  perform test.rec('import once: a request that was answered before still gets its answer', j->>'status' = 'replayed');
  perform test.as_user(3);
  j := public.import_wijnkelder_once(h2, k2, hash_b, null, nil);
  perform test.rec('import once: another household has its own twenty', j->>'status' = 'added');
  perform test.su();
  delete from private.wijnkelder_imports where household_id = h1 and created_at > now() - interval '24 hours';
  delete from private.wijnkelder_imports where household_id = h2 and key = k2;

  -- ---- it stays without the person whose account goes, and goes with the household ----------------------------------
  perform test.as_user(2);
  j := public.import_wijnkelder_once(h1, k6, repeat('d', 64), null, nil);
  perform test.su();
  perform test.rec('import once: (before) four imports of one person, two of the other',
    test.imports(h1) = 6 and test.import_row(h1, k6) like '%' || test.uid(2) || '%');
  delete from auth.users where id = test.uid(2);
  perform test.rec('import once: a deleted account leaves the imports, with nothing of the person in them',
    test.imports(h1) = 6
    and not exists (select 1 from private.wijnkelder_imports r where r::text like '%' || test.uid(2) || '%')
    and test.import_row(h1, k6) is not null and test.import_row(h1, k1) like '%' || test.uid(1) || '%');
  perform test.as_user(1);
  j := public.wijnkelder_import_lookup(h1, k6, hash_a);
  perform test.rec('import once: so the household still knows the file, as someone else''s',
    (j->'key'->>'mine')::boolean is false and j->'file'->>'key' = k2::text and (j->'file'->>'mine')::boolean is false);
  j := public.import_wijnkelder_once(h1, gen_random_uuid(), repeat('d', 64), null, nil);
  perform test.rec('import once: and still asks before that file comes in again',
    j->>'status' = 'same_file' and (j->'import'->>'mine')::boolean is false);
  perform test.su();
  delete from public.households where id = h1;
  perform test.rec('import once: a deleted household takes the rest', test.imports(h1) = 0 and test.imports(h2) = 1);
end $$;
rollback;
