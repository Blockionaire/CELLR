-- Migration 0098: checked wine profiles that everyone with exactly the same wine may use (storage; nothing calls it yet).
-- Concurrency: scripts/db-checked-profiles-concurrency.sh. The rules themselves: packages/domain/src/shared-profile.ts.
begin;

create function test.forbidden(q text) returns boolean language plpgsql as $$
begin
  execute q;
  return false;
exception when insufficient_privilege then return true;
end $$;
create function test.cp_count() returns bigint language sql security definer as $$ select count(*) from private.checked_wine_profiles $$;
create function test.cp_claimed(idn jsonb) returns boolean language sql security definer as $$
  select exists (select 1 from private.checked_profile_claims where identity_key = (private.read_checked_identity(idn)).identity_key)
$$;
create function test.cp_claims() returns bigint language sql security definer as $$ select count(*) from private.checked_profile_claims $$;
create function test.cp_all() returns text language sql security definer as $$
  select coalesce(string_agg(to_jsonb(c)::text, ' '), '') from private.checked_wine_profiles c
$$;
create function test.cp_expire() returns void language sql security definer as $$
  update private.checked_profile_claims set expires_at = clock_timestamp() - interval '1 second'
$$;
create function test.cp_insight(h uuid, v uuid) returns public.vintage_insights language sql security definer as $$
  select i from public.vintage_insights i where household_id = h and vintage_id = v
$$;
-- the by-hand step of the runbook that ends a withdrawal
create function test.cp_allow(p uuid) returns void language sql security definer as $$
  delete from private.checked_wine_profiles
   where wine_key = (select c.wine_key from private.checked_wine_profiles c where c.id = p) and withdrawn_at is not null
$$;
create function test.cp_forget() returns void language sql security definer as $$ delete from private.checked_wine_profiles $$;
-- a trigger that fails as it is told to, and the code a statement fails with (also a cancelled one, which "others" is not)
create function test.cp_fails() returns trigger language plpgsql as $$
begin
  raise exception using errcode = current_setting('test.cp_code'), message = current_setting('test.cp_words');
end $$;
create function test.cp_sqlstate(q text) returns text language plpgsql as $$
begin
  execute q;
  return '';
exception when query_canceled or others then return sqlstate;
end $$;
create function test.cp_ids() returns setof uuid language sql security definer as $$ select id from private.checked_wine_profiles $$;
-- the runbook's step after a restore, word for word
create function test.cp_replay(noted jsonb) returns void language sql security definer as $$
  insert into private.checked_wine_profiles as c
         (identity_rules, producer, name, country_code, place, wine_type, colour, vintage, volume_ml, release, withdrawn_at)
  select w.identity_rules, w.producer, w.name, w.country_code, w.place, w.wine_type, w.colour, w.vintage, w.volume_ml, w.release, w.withdrawn_at
    from jsonb_to_recordset(noted) as w(identity_rules int, producer text, name text, country_code text, place text,
         wine_type public.wine_type, colour text, vintage text, volume_ml int, release text, withdrawn_at timestamptz)
  on conflict (identity_key) do update
     set withdrawn_at = coalesce(c.withdrawn_at, excluded.withdrawn_at), profile_en = null, profile_nl = null,
         revision = c.revision + 1, updated_at = clock_timestamp();
  update private.checked_wine_profiles c
     set withdrawn_at = w.withdrawn_at, profile_en = null, profile_nl = null, revision = c.revision + 1, updated_at = clock_timestamp()
    from (select x.wine_key, min(x.withdrawn_at) as withdrawn_at from private.checked_wine_profiles x
           where x.withdrawn_at is not null group by x.wine_key) w
   where c.wine_key = w.wine_key and c.withdrawn_at is null;
$$;
create function test.cp_reading(i uuid) returns jsonb language sql security definer as $$
  select label_reading from public.bottle_images where id = i
$$;

-- the wine of this file, as the domain names it; `over` changes a part
create function test.cp_identity(over jsonb default '{}') returns jsonb language sql as $$
  select '{"rules": 1, "producer": "bodegas penasol", "name": "gran reserva", "country": "ES", "place": "rioja", "type": "red",
           "colour": "red", "vintage": 2019, "volumeMl": 750, "release": null}'::jsonb || over
$$;
create function test.cp_profile(lang text default 'en', over jsonb default '{}') returns jsonb language sql as $$
  select jsonb_build_object('language', lang) || '{
    "identityRules": 1, "profileRules": 1, "profileVersion": 6,
    "wine": {"producer": "Bodegas Peñasol", "name": "Gran Reserva", "countryCode": "ES", "region": null, "appellation": "Rioja",
             "type": "red", "colour": "red", "vintage": 2019, "volumeMl": 750, "release": null},
    "summary": "A firm, traditional Rioja.", "style": "Oak-aged red", "tasting": null, "aging": null,
    "grapes": ["Tempranillo"], "abvPercent": 14, "serving": {"minC": 16, "maxC": 18}, "decantMinutes": 60,
    "drinkWindow": {"from": 2026, "until": 2040}, "structure": {"body": 4, "tannin": 4, "sweetness": 1, "acidity": 3},
    "flavors": [{"group": "red_fruit", "notes": ["Dried cherry"]}], "pairings": ["Roast lamb"], "pairingKinds": ["lamb"],
    "sources": [{"name": "penasol.example", "url": "https://www.penasol.example/gran-reserva"}],
    "basis": {"name": {"status": "confirmed", "reason": "read_from_label"}}}'::jsonb || over
$$;

-- What the domain makes of these confirmed wines: its identity as the server sends it, and the wine a shared profile shows.
-- apps/web/src/server/insights/checked-identity-sql.test.ts reads this very list, so the two cannot drift apart. Invented wines.
create function test.cp_fixture() returns jsonb language sql as $$ select $fixture$[
  {"facts": {"producer": "Bodegas Señorío Alto", "name": "Gran Reserva 2019", "type": "red", "colour": null, "countryCode": "ES", "region": null, "appellation": "Rioja DOCa", "year": 2019, "volumeMl": 750, "release": null},
   "identity": {"rules": 1, "producer": "bodegas senorio alto", "name": "gran reserva", "country": "ES", "place": "rioja", "type": "red", "colour": "red", "vintage": 2019, "volumeMl": 750, "release": null},
   "wine": {"producer": "Bodegas Señorío Alto", "name": "Gran Reserva", "countryCode": "ES", "region": null, "appellation": "Rioja DOCa", "type": "red", "colour": "red", "vintage": 2019, "volumeMl": 750, "release": null}},
  {"facts": {"producer": "Cascina Ørsted & Figli", "name": "Vigna Straße l'Été", "type": "red", "colour": null, "countryCode": "IT", "region": "Piemonte", "appellation": "Barolo Riserva D.O.C.G.", "year": 2016, "volumeMl": 1500, "release": null},
   "identity": {"rules": 1, "producer": "cascina orsted figli", "name": "vigna strasse l ete", "country": "IT", "place": "barolo riserva", "type": "red", "colour": "red", "vintage": 2016, "volumeMl": 1500, "release": null},
   "wine": {"producer": "Cascina Ørsted & Figli", "name": "Vigna Straße l'Été", "countryCode": "IT", "region": "Piemonte", "appellation": "Barolo Riserva D.O.C.G.", "type": "red", "colour": "red", "vintage": 2016, "volumeMl": 1500, "release": null}},
  {"facts": {"producer": "Weingut Alte Lay", "name": "Auslese ** 2020", "type": "white", "colour": null, "countryCode": "AT", "region": null, "appellation": "Wachau", "year": 2020, "volumeMl": 375, "release": null},
   "identity": {"rules": 1, "producer": "weingut alte lay", "name": "auslese **", "country": "AT", "place": "wachau", "type": "white", "colour": "white", "vintage": 2020, "volumeMl": 375, "release": null},
   "wine": {"producer": "Weingut Alte Lay", "name": "Auslese **", "countryCode": "AT", "region": null, "appellation": "Wachau", "type": "white", "colour": "white", "vintage": 2020, "volumeMl": 375, "release": null}},
  {"facts": {"producer": "Maison Fauvrelle", "name": "Brut Nature N.V.", "type": "sparkling", "colour": "white", "countryCode": "FR", "region": null, "appellation": "Champagne", "year": null, "volumeMl": 750, "release": "Édition n° 172"},
   "identity": {"rules": 1, "producer": "maison fauvrelle", "name": "brut nature", "country": "FR", "place": "champagne", "type": "sparkling", "colour": "white", "vintage": "nv", "volumeMl": 750, "release": "edition n 172 °"},
   "wine": {"producer": "Maison Fauvrelle", "name": "Brut Nature", "countryCode": "FR", "region": null, "appellation": "Champagne", "type": "sparkling", "colour": "white", "vintage": "nv", "volumeMl": 750, "release": "Édition n° 172"}},
  {"facts": {"producer": "Quinta do Solnado", "name": "Solera 1927", "type": "fortified", "colour": "red", "countryCode": "PT", "region": null, "appellation": "Porto", "year": null, "volumeMl": 500, "release": null},
   "identity": {"rules": 1, "producer": "quinta do solnado", "name": "solera 1927", "country": "PT", "place": "porto", "type": "fortified", "colour": "red", "vintage": "nv", "volumeMl": 500, "release": null},
   "wine": {"producer": "Quinta do Solnado", "name": "Solera 1927", "countryCode": "PT", "region": null, "appellation": "Porto", "type": "fortified", "colour": "red", "vintage": "nv", "volumeMl": 500, "release": null}},
  {"facts": {"producer": "Κτήμα Άλφα", "name": "Ξινόμαυρο", "type": "red", "colour": null, "countryCode": "GR", "region": null, "appellation": "Naoussa", "year": 2018, "volumeMl": 750, "release": null},
   "identity": {"rules": 1, "producer": "κτημα αλφα", "name": "ξινομαυρο", "country": "GR", "place": "naoussa", "type": "red", "colour": "red", "vintage": 2018, "volumeMl": 750, "release": null},
   "wine": {"producer": "Κτήμα Άλφα", "name": "Ξινόμαυρο", "countryCode": "GR", "region": null, "appellation": "Naoussa", "type": "red", "colour": "red", "vintage": 2018, "volumeMl": 750, "release": null}},
  {"facts": {"producer": "Hillside Cellars", "name": "Chenin", "type": "white", "colour": null, "countryCode": "ZA", "region": "Western Cape", "appellation": "W.O. Western Cape", "year": 2022, "volumeMl": 750, "release": null},
   "identity": {"rules": 1, "producer": "hillside cellars", "name": "chenin", "country": "ZA", "place": "western cape", "type": "white", "colour": "white", "vintage": 2022, "volumeMl": 750, "release": null},
   "wine": {"producer": "Hillside Cellars", "name": "Chenin", "countryCode": "ZA", "region": "Western Cape", "appellation": "W.O. Western Cape", "type": "white", "colour": "white", "vintage": 2022, "volumeMl": 750, "release": null}}
]$fixture$::jsonb $$;

-- a household with this wine of its own, one bottle that person n added, its photo with a reading, their own profile and
-- their permission
create function test.cp_home(n int, over jsonb default '{}', out h uuid, out v uuid, out b uuid, out i uuid, out w uuid)
  language plpgsql security definer as $$
declare p uuid;
begin
  insert into public.households (name, created_by) values ('Home ' || n, test.uid(n)) returning id into h;
  insert into public.household_members (household_id, user_id, role) values (h, test.uid(n), 'owner') on conflict do nothing;
  insert into public.producers (name, country_code, status, owner_household_id, origin)
    values (coalesce(over ->> 'producer', 'Bodegas Peñasol'), coalesce(over ->> 'countryCode', 'ES'), 'provisional', h, 'user_entered') returning id into p;
  insert into public.wines (producer_id, name, wine_type, country_code, region, appellation, status, owner_household_id, origin)
    values (p, coalesce(over ->> 'name', 'Gran Reserva 2019'), coalesce(over ->> 'type', 'red')::public.wine_type,
            coalesce(over ->> 'countryCode', 'ES'), over ->> 'region',
            case when over ? 'appellation' then over ->> 'appellation' else 'Rioja' end, 'provisional', h, 'user_entered') returning id into w;
  insert into public.wine_vintages (wine_id, year)
    values (w, case when over ? 'year' then (over ->> 'year')::int else 2019 end) returning id into v;
  insert into public.bottle_images (household_id, side, original_path, created_by, label_reading)
    values (h, 'front', h || '/original/' || gen_random_uuid() || '.jpg', test.uid(n), '{"facts": {}, "text": "Peñasol"}') returning id into i;
  insert into public.bottles (household_id, vintage_id, format_ml, front_image_id, added_by)
    values (h, v, coalesce((over ->> 'volumeMl')::int, 750), i, test.uid(n)) returning id into b;
  insert into public.vintage_insights (household_id, vintage_id, output, model, generated_at)
    values (h, v, '{"summary": "their own"}', 'm', now());
  insert into public.ai_consents (user_id, purpose, text_version, given_at) values (test.uid(n), 'wine', 'share-1', now())
    on conflict do nothing;
end $$;
grant execute on all functions in schema test to public;

-- as a statement of its own, so that it sees what the expression around it has just written
create function test.cp_read(n int, h uuid, v uuid, lang text, rules int) returns jsonb language plpgsql volatile as $$
declare j jsonb;
begin
  j := public.household_checked_wine_profile(test.uid(n), h, v, lang, rules);
  return j;
end $$;
-- one publishing as the server does it: claim, then publish with the token. The answer is the state.
create function test.cp_publish(n int, h uuid, b uuid, lang text default 'en', idn jsonb default null,
                                prof jsonb default null, rules int default 1, outside boolean default true) returns text language plpgsql as $$
declare j jsonb;
begin
  idn := coalesce(idn, test.cp_identity());
  j := public.claim_checked_wine_profile(test.uid(n), h, b, idn, lang, rules, 'share-1');
  if j ->> 'state' <> 'granted' then return 'claim:' || (j ->> 'state'); end if;
  j := public.publish_checked_wine_profile(test.uid(n), h, b, idn, lang, (j ->> 'token')::uuid,
    coalesce(prof, test.cp_profile(lang)), 'share-1', outside);
  return concat_ws(':', j ->> 'state', j ->> 'reason');
end $$;
grant execute on all functions in schema test to public;

do $$
declare
  a record; b record; c record; j jsonb; q text; t uuid; pid uuid; bad record; before text;
begin
  perform test.mk_users(17);
  a := test.cp_home(1); b := test.cp_home(2); c := test.cp_home(3);

  -- ---- who may ----------------------------------------------------------------------------------------------------
  for bad in select * from (values
    (format('select public.record_label_reading(%L, %L, %L, null)', test.uid(1), a.h, a.i)),
    (format('select public.household_checked_wine_profile(%L, %L, %L, ''en'', 1)', test.uid(1), a.h, a.v)),
    (format('select public.use_checked_wine_profile(%L, %L, %L, test.cp_identity(), ''en'', 1)', test.uid(1), a.h, a.b)),
    (format('select public.claim_checked_wine_profile(%L, %L, %L, test.cp_identity(), ''en'', 1, ''share-1'')', test.uid(1), a.h, a.b)),
    ('select public.release_checked_wine_profile(test.cp_identity(), ''en'', gen_random_uuid())'),
    (format('select public.publish_checked_wine_profile(%L, %L, %L, test.cp_identity(), ''en'', gen_random_uuid(), test.cp_profile(), ''share-1'', true)', test.uid(1), a.h, a.b)),
    (format('select public.admin_withdraw_checked_wine_profile(gen_random_uuid(), ''wrong'', %L)', test.uid(1))),
    ('select 1 from private.checked_wine_profiles'), ('select 1 from private.checked_profile_claims'),
    ('delete from private.checked_wine_profiles')) as x(q)
  loop
    perform test.as_user(1);
    perform test.rec('checked profiles: a signed-in person may not: ' || left(bad.q, 60), test.forbidden(bad.q));
    perform test.as_anon();
    perform test.rec('checked profiles: nor may a visitor: ' || left(bad.q, 60), test.forbidden(bad.q));
  end loop;
  perform test.as_service();
  perform test.rec('checked profiles: the service role reaches the tables only through the functions',
    test.forbidden('select 1 from private.checked_wine_profiles') and test.forbidden('delete from private.checked_wine_profiles')
    and test.forbidden('select 1 from private.checked_profile_claims'));
  perform test.as_user(1);
  perform test.rec('checked profiles: a person writes none of the new columns, not even of their own rows',
    test.forbidden(format('update public.bottle_images set label_reading = ''{}'' where id = %L', a.i))
    and test.forbidden(format('update public.vintage_insights set checked_wine = null where household_id = %L', a.h))
    and test.forbidden(format('update public.vintage_insights set checked_profile_id = null where household_id = %L', a.h))
    and test.forbidden(format('insert into public.vintage_insights (household_id, vintage_id, checked_wine) values (%L, %L, null)', a.h, a.v)));
  perform test.as_user(2);
  perform test.rec('checked profiles: another household does not see the reading of a label',
    test.cannot_read(format('select label_reading from public.bottle_images where id = %L', a.i)));

  -- ---- a reading ----------------------------------------------------------------------------------------------------
  perform test.as_service();
  perform test.rec('checked profiles: a reading is kept for the photo a person took, and emptied again',
    public.record_label_reading(test.uid(1), a.h, a.i, null) and test.cp_reading(a.i) is null
    and public.record_label_reading(test.uid(1), a.h, a.i, '{"facts": {"year": 2019}, "text": "x"}')
    and test.cp_reading(a.i) ->> 'text' = 'x');
  perform test.rec('checked profiles: not for somebody else''s photo, nor in another household',
    not public.record_label_reading(test.uid(2), a.h, a.i, null) and not public.record_label_reading(test.uid(1), b.h, a.i, null)
    and test.cp_reading(a.i) is not null);
  perform test.rec('checked profiles: a reading has facts and text, and nothing beside it',
    test.error_of(format('select public.record_label_reading(%L, %L, %L, ''{"facts": {}, "text": "", "who": 1}'')', test.uid(1), a.h, a.i)) like '22023:%'
    and test.error_of(format('select public.record_label_reading(%L, %L, %L, ''{"text": ""}'')', test.uid(1), a.h, a.i)) like '22023:%'
    and test.error_of(format('select public.record_label_reading(%L, %L, %L, jsonb_build_object(''facts'', ''{}''::jsonb, ''text'', repeat(''a'', 2001)))', test.uid(1), a.h, a.i)) like '22023:%');
  perform test.rec('checked profiles: a reading whose facts are too large is refused by us, not by the table',
    test.error_of(format('select public.record_label_reading(%L, %L, %L, jsonb_build_object(''facts'', jsonb_build_object(''name'', repeat(''a'', 8192)), ''text'', ''''))', test.uid(1), a.h, a.i)) = '22023:invalid_reading'
    and public.record_label_reading(test.uid(1), a.h, a.i, jsonb_build_object('facts', '{}'::jsonb, 'text', repeat('é', 2000)))
    and public.record_label_reading(test.uid(1), a.h, a.i, '{"facts": {"year": 2019}, "text": "x"}'));

  -- ---- for whom, and for which bottle --------------------------------------------------------------------------------
  q := 'select public.claim_checked_wine_profile(%L, %L, %L, test.cp_identity(%L), ''en'', 1, %L)';
  perform test.rec('checked profiles: someone of another household is refused',
    test.error_of(format(q, test.uid(2), a.h, a.b, '{}', 'share-1')) = '42501:not_a_member'
    and test.error_of(format(q, null, a.h, a.b, '{}', 'share-1')) = '42501:not_a_member');
  perform test.rec('checked profiles: another household''s bottle is not found',
    test.val(format(q, test.uid(2), b.h, a.b, '{}', 'share-1')) = '{"state": "private"}'
    and public.use_checked_wine_profile(test.uid(2), b.h, a.b, test.cp_identity(), 'en', 1) = '{"state": "none"}');
  for bad in select * from (values ('year', '{"vintage": 2018}'), ('non-vintage', '{"vintage": "nv"}'), ('size', '{"volumeMl": 1500}'),
    ('type', '{"type": "white", "colour": "white"}'), ('country', '{"country": "PT"}'), ('producer', '{"producer": "bodegas montesol"}'),
    ('name', '{"name": "reserva"}'), ('place', '{"place": "rioja alavesa"}')) as x(what, over)
  loop
    perform test.rec('checked profiles: a bottle of another ' || bad.what || ' is not this wine',
      test.val(format(q, test.uid(1), a.h, a.b, bad.over, 'share-1')) = '{"state": "private"}'
      and public.use_checked_wine_profile(test.uid(1), a.h, a.b, test.cp_identity(bad.over::jsonb), 'en', 1) = '{"state": "none"}');
  end loop;
  for bad in select * from (values ('no place', '{"place": null}'), ('a key too many', '{"household": "x"}'), ('a year that was not read', '{"vintage": null}'),
    ('capitals', '{"name": "Gran Reserva"}'), ('a type nobody knows', '{"type": "beer"}'), ('a red wine that is white', '{"colour": "white"}'),
    ('no size', '{"volumeMl": 0}'), ('an empty release', '{"release": ""}'),
    ('a producer that goes on', jsonb_build_object('producer', repeat('a', 241))::text), ('a name that goes on', jsonb_build_object('name', repeat('a', 401))::text),
    ('a place that goes on', jsonb_build_object('place', repeat('a', 321))::text), ('a release that goes on', jsonb_build_object('release', repeat('a', 201))::text)) as x(what, over)
  loop
    perform test.rec('checked profiles: an identity is refused with ' || bad.what,
      test.error_of(format(q, test.uid(1), a.h, a.b, bad.over, 'share-1')) = '22023:invalid_identity');
  end loop;
  perform test.rec('checked profiles: the longest one the table keeps is no error',
    test.val(format(q, test.uid(1), a.h, a.b, jsonb_build_object('producer', repeat('a', 240), 'name', repeat('a', 400), 'place', repeat('a', 320),
                                                                 'release', repeat('a', 200)), 'share-1')) = '{"state": "private"}');
  perform test.su();
  update public.wines set country_code = null where id = a.w;
  perform test.as_service();
  perform test.rec('checked profiles: a wine without a country is not any country''s',
    test.val(format(q, test.uid(1), a.h, a.b, '{}', 'share-1')) = '{"state": "private"}'
    and public.use_checked_wine_profile(test.uid(1), a.h, a.b, test.cp_identity(), 'en', 1) = '{"state": "none"}');
  perform test.su();
  update public.wines set country_code = 'ES' where id = a.w;
  perform test.as_service();
  perform test.rec('checked profiles: no permission in this wording: a profile for this household only',
    test.val(format(q, test.uid(1), a.h, a.b, '{}', 'share-2')) = '{"state": "private"}'
    and test.val(format(q, test.uid(1), a.h, a.b, '{}', null)) = '{"state": "private"}');
  perform test.su();
  update public.ai_consents set withdrawn_at = clock_timestamp() where user_id = test.uid(1);
  perform test.as_service();
  perform test.rec('checked profiles: nor after it was withdrawn',
    test.val(format(q, test.uid(1), a.h, a.b, '{}', 'share-1')) = '{"state": "private"}');
  perform test.su();
  update public.ai_consents set withdrawn_at = null where user_id = test.uid(1);
  insert into public.household_members (household_id, user_id, role) values (a.h, test.uid(4), 'member');
  insert into public.ai_consents (user_id, purpose, text_version, given_at) values (test.uid(4), 'wine', 'share-1', now());
  perform test.as_service();
  perform test.rec('checked profiles: a member does not share another member''s scan',
    test.val(format(q, test.uid(4), a.h, a.b, '{}', 'share-1')) = '{"state": "private"}');
  perform test.rec('checked profiles: no refusal left anything behind', test.cp_count() = 0 and test.cp_claims() = 0);

  -- ---- the claim ----------------------------------------------------------------------------------------------------
  j := public.claim_checked_wine_profile(test.uid(1), a.h, a.b, test.cp_identity(), 'en', 1, 'share-1');
  t := (j ->> 'token')::uuid;
  perform test.rec('checked profiles: the first to ask pays', j ->> 'state' = 'granted' and t is not null and (j ->> 'seconds')::int = 300);
  perform test.rec('checked profiles: the next is told that it is being made, also in another household',
    public.claim_checked_wine_profile(test.uid(2), b.h, b.b, test.cp_identity(), 'en', 1, 'share-1') = '{"state": "busy"}');
  perform test.rec('checked profiles: another language is another profile',
    public.claim_checked_wine_profile(test.uid(2), b.h, b.b, test.cp_identity(), 'nl', 1, 'share-1') ->> 'state' = 'granted');
  perform test.rec('checked profiles: only its own token gives a claim back, once',
    not public.release_checked_wine_profile(test.cp_identity(), 'en', gen_random_uuid())
    and not public.release_checked_wine_profile(test.cp_identity(), 'nl', t)
    and not public.release_checked_wine_profile(test.cp_identity(), 'en', null)
    and public.release_checked_wine_profile(test.cp_identity(), 'en', t)
    and not public.release_checked_wine_profile(test.cp_identity(), 'en', t));
  j := public.claim_checked_wine_profile(test.uid(1), a.h, a.b, test.cp_identity(), 'en', 1, 'share-1');
  perform test.cp_expire();
  q := 'select public.publish_checked_wine_profile(%L, %L, %L, test.cp_identity(), ''en'', %L, %L, ''share-1'', true)::text';
  perform test.rec('checked profiles: who took too long shares nothing, and loses nothing',
    test.val(format(q, test.uid(1), a.h, a.b, j ->> 'token', test.cp_profile())) = '{"state": "claim_lost"}'
    and test.cp_count() = 0 and test.cp_reading(a.i) is not null);
  j := public.claim_checked_wine_profile(test.uid(2), b.h, b.b, test.cp_identity(), 'en', 1, 'share-1');
  perform test.rec('checked profiles: an expired claim changes hands', j ->> 'state' = 'granted');
  perform test.rec('checked profiles: and another''s token publishes nothing',
    test.val(format(q, test.uid(1), a.h, a.b, gen_random_uuid(), test.cp_profile())) = '{"state": "claim_lost"}');
  perform public.release_checked_wine_profile(test.cp_identity(), 'en', (j ->> 'token')::uuid);

  -- ---- what may be stored ---------------------------------------------------------------------------------------------
  for bad in select * from (values
    ('a household', test.cp_profile('en', '{"householdId": "x"}')),
    ('a price', test.cp_profile('en', '{"value": {"lowCents": 1}}')),
    ('a key missing', test.cp_profile() - 'basis'),
    ('more about the wine', jsonb_set(test.cp_profile(), '{wine,wineId}', '"x"')),
    ('more about a source', jsonb_set(test.cp_profile(), '{sources,0,seenBy}', '"x"')),
    ('more about a reason', jsonb_set(test.cp_profile(), '{basis,name,who}', '"x"')),
    ('an uncertain field', jsonb_set(test.cp_profile(), '{basis,name,status}', '"uncertain"')),
    ('another language', test.cp_profile('nl')),
    ('no summary', test.cp_profile('en', '{"summary": ""}')),
    ('no source', test.cp_profile('en', '{"sources": []}')),
    ('a source over http', jsonb_set(test.cp_profile(), '{sources,0,url}', '"http://penasol.example/"')),
    ('a source with a question mark', jsonb_set(test.cp_profile(), '{sources,0,url}', '"https://penasol.example/?u=1"')),
    ('a source with a name in it', jsonb_set(test.cp_profile(), '{sources,0,url}', '"https://me@penasol.example/"')),
    ('a source in numbers', jsonb_set(test.cp_profile(), '{sources,0,url}', '"https://192.168.1.4/a"')),
    ('markup', test.cp_profile('en', '{"summary": "A <b>firm</b> red."}')),
    ('a link', test.cp_profile('en', '{"tasting": "See https://penasol.example"}')),
    ('grapes that are no list', test.cp_profile('en', '{"grapes": "Tempranillo"}')),
    ('an aroma that is a story', test.cp_profile('en', jsonb_build_object('flavors', jsonb_build_array(jsonb_build_object('group', 'oak', 'notes', jsonb_build_array(repeat('a', 41))))))),
    ('an aroma that is an object', test.cp_profile('en', '{"flavors": [{"group": "oak", "notes": [{"by": "x"}]}]}')),
    ('aromas that are no list', test.cp_profile('en', '{"flavors": [{"group": "oak", "notes": "cedar"}]}')),
    ('a group without aromas', test.cp_profile('en', '{"flavors": [{"group": "oak", "notes": []}]}')),
    ('a group that is a sentence', test.cp_profile('en', '{"flavors": [{"group": "Our cellar", "notes": ["Cedar"]}]}')),
    ('a body of nine', jsonb_set(test.cp_profile(), '{structure,body}', '9')),
    ('a body in words', jsonb_set(test.cp_profile(), '{structure,body}', '"4"')),
    ('alcohol in words', test.cp_profile('en', '{"abvPercent": "14"}')),
    ('alcohol of 80%', test.cp_profile('en', '{"abvPercent": 80}')),
    ('a boiling wine', test.cp_profile('en', '{"serving": {"minC": 16, "maxC": 60}}')),
    ('a temperature in words', test.cp_profile('en', '{"serving": {"minC": "cool", "maxC": 18}}')),
    ('a week in the decanter', test.cp_profile('en', '{"decantMinutes": 10080}')),
    ('half a minute in the decanter', test.cp_profile('en', '{"decantMinutes": 30.5}')),
    ('a producer that is a list', jsonb_set(test.cp_profile(), '{wine,producer}', '["Bodegas Peñasol"]')),
    ('a name that is a list', jsonb_set(test.cp_profile(), '{wine,name}', '["Gran Reserva"]')),
    ('no name', jsonb_set(test.cp_profile(), '{wine,name}', 'null')),
    ('a release that is an empty list', jsonb_set(test.cp_profile(), '{wine,release}', '[]')),
    ('a region that goes on', jsonb_set(test.cp_profile(), '{wine,region}', to_jsonb(repeat('a', 121)))),
    ('an appellation that is an object', jsonb_set(test.cp_profile(), '{wine,appellation}', '{"at": "x"}')),
    ('a reason about something else', jsonb_set(test.cp_profile(), '{basis,household}', '{"status": "confirmed", "reason": "read_from_label"}'))) as x(what, p)
  loop
    perform test.rec('checked profiles: a profile is refused with ' || bad.what,
      test.cp_publish(1, a.h, a.b, 'en', null, bad.p) = 'refused:invalid_profile');
  end loop;
  for bad in select * from (values ('vintage', '2018'), ('producer', '"Bodegas Montesol"'), ('volumeMl', '1500'), ('type', '"white"'),
    ('countryCode', '"PT"'), ('release', '"Edition 7"'), ('appellation', '"Priorat"')) as x(field, v)
  loop
    perform test.rec('checked profiles: a profile of another ' || bad.field || ' is refused',
      test.cp_publish(1, a.h, a.b, 'en', null, jsonb_set(test.cp_profile(), array['wine', bad.field], bad.v::jsonb)) = 'refused:profile_of_another_wine');
  end loop;
  perform test.rec('checked profiles: nor one that is ready before the harvest, or over before it begins',
    test.cp_publish(1, a.h, a.b, 'en', null, test.cp_profile('en', '{"drinkWindow": {"from": 2015, "until": 2030}}')) = 'refused:profile_of_another_wine'
    and test.cp_publish(1, a.h, a.b, 'en', null, test.cp_profile('en', '{"drinkWindow": {"from": 2030, "until": 2026}}')) = 'refused:profile_of_another_wine');
  perform test.rec('checked profiles: a refusal gives its claim back, and leaves the reading and the tables as they were',
    test.cp_claims() = 1 and test.cp_reading(a.i) is not null and test.cp_count() = 0);   -- (the claim in Dutch, of before)
  t := (public.claim_checked_wine_profile(test.uid(1), a.h, a.b, test.cp_identity(), 'en', 1, 'share-1') ->> 'token')::uuid;
  perform test.rec('checked profiles: but not the claim of somebody else',
    test.val(format(q, test.uid(2), b.h, b.b, gen_random_uuid(), '{}')) = '{"state": "refused", "reason": "invalid_profile"}'
    and test.cp_claims() = 2 and public.release_checked_wine_profile(test.cp_identity(), 'en', t));
  perform test.cp_expire();
  -- a bottle that changed after the claim was given
  t := (public.claim_checked_wine_profile(test.uid(1), a.h, a.b, test.cp_identity(), 'en', 1, 'share-1') ->> 'token')::uuid;
  perform test.su();
  update public.bottles set format_ml = 1500 where id = a.b;
  perform test.as_service();
  perform test.rec('checked profiles: a bottle that is no longer this wine is refused, and the claim given back',
    test.val(format(q, test.uid(1), a.h, a.b, t, test.cp_profile())) = '{"state": "refused", "reason": "not_this_wine"}'
    and not public.release_checked_wine_profile(test.cp_identity(), 'en', t));
  perform test.su();
  update public.bottles set format_ml = 750 where id = a.b;

  -- a failure that may pass is no refusal: the server sees it, and tries again with the same claim
  create trigger cp_fails before update on public.vintage_insights for each row execute function test.cp_fails();
  perform test.as_service();
  t := (public.claim_checked_wine_profile(test.uid(1), a.h, a.b, test.cp_identity(), 'en', 1, 'share-1') ->> 'token')::uuid;
  for bad in select * from (values ('a deadlock', '40P01', 'x'), ('a serialization failure', '40001', 'x'), ('a lock timeout', '55P03', 'x'),
    ('a cancelled query or statement timeout', '57014', 'x'), ('a right that is missing', '42501', 'permission denied for table x'),
    ('an error nobody foresaw', 'P0001', 'x')) as x(what, code, words)
  loop
    perform set_config('test.cp_code', bad.code, true), set_config('test.cp_words', bad.words, true);
    perform test.rec('checked profiles: ' || bad.what || ' while publishing is raised, and changes nothing',
      test.cp_sqlstate(format(q, test.uid(1), a.h, a.b, t, test.cp_profile())) = bad.code
      and test.cp_count() = 0 and test.cp_reading(a.i) is not null);
  end loop;
  perform test.rec('checked profiles: the claim is still there, and still its own',
    public.claim_checked_wine_profile(test.uid(2), b.h, b.b, test.cp_identity(), 'en', 1, 'share-1') = '{"state": "busy"}');
  perform test.su();
  drop trigger cp_fails on public.vintage_insights;
  perform test.as_service();
  perform test.rec('checked profiles: so that the next try succeeds',
    test.val(format(q, test.uid(1), a.h, a.b, t, test.cp_profile())) = '{"state": "published"}');
  -- as it was, for what follows
  perform test.su();
  perform test.cp_forget();
  update public.bottle_images set label_reading = '{"facts": {}, "text": "Peñasol"}' where id = a.i;
  update public.vintage_insights set checked_wine = null where household_id = a.h;
  perform test.as_service();

  -- ---- a publication ----------------------------------------------------------------------------------------------------
  perform test.rec('checked profiles: one clearly read bottle is enough', test.cp_publish(3, c.h, c.b) = 'published');
  perform test.rec('checked profiles: it stands there once, with nobody and nothing of a household in it',
    test.cp_count() = 1 and test.cp_all() !~ (a.h || '|' || b.h || '|' || c.h || '|' || test.uid(3) || '|' || c.b || '|' || c.i || '|' || c.v)
    and test.cp_all() !~ 'their own');
  j := test.cp_read(3, c.h, c.v, 'en', 1);
  pid := (j ->> 'id')::uuid;
  perform test.rec('checked profiles: who shared it uses it', j ->> 'state' = 'ready' and j -> 'profile' = test.cp_profile());
  -- that publication emptied the reading, and the same person now asks for Dutch
  perform test.cp_expire();
  perform test.rec('checked profiles: a second language without a new scan is for this household only, and takes no claim',
    test.cp_reading(c.i) is null
    and public.claim_checked_wine_profile(test.uid(3), c.h, c.b, test.cp_identity(), 'nl', 1, 'share-1') = '{"state": "private"}');
  perform test.rec('checked profiles: so nobody else is told to wait for it',
    public.claim_checked_wine_profile(test.uid(2), b.h, b.b, test.cp_identity(), 'nl', 1, 'share-1') ->> 'state' = 'granted');
  perform test.rec('checked profiles: what is there already is ready without a reading too',
    public.claim_checked_wine_profile(test.uid(3), c.h, c.b, test.cp_identity(), 'en', 1, 'share-1') = '{"state": "ready"}');
  perform test.cp_expire();
  perform public.record_label_reading(test.uid(3), c.h, c.i, '{"facts": {}, "text": ""}');
  t := (public.claim_checked_wine_profile(test.uid(3), c.h, c.b, test.cp_identity(), 'nl', 1, 'share-1') ->> 'token')::uuid;
  perform test.rec('checked profiles: with a new reading the claim is given', t is not null);
  perform public.record_label_reading(test.uid(3), c.h, c.i, null);
  perform test.rec('checked profiles: publishing needs the reading too, also when it went after the claim',
    test.val(format(replace(q, '''en''', '''nl'''), test.uid(3), c.h, c.b, t, test.cp_profile('nl'))) = '{"state": "refused", "reason": "no_reading"}');

  -- ---- the exact lookup -------------------------------------------------------------------------------------------------
  perform test.rec('checked profiles: nobody pays for it again',
    public.claim_checked_wine_profile(test.uid(1), a.h, a.b, test.cp_identity(), 'en', 1, 'share-1') = '{"state": "ready"}'
    and test.cp_claims() = 0);
  perform test.rec('checked profiles: the next household gets it, and keeps its own beside it',
    public.use_checked_wine_profile(test.uid(1), a.h, a.b, test.cp_identity(), 'en', 1) ->> 'id' = pid::text
    and (test.cp_insight(a.h, a.v)).checked_profile_id = pid and (test.cp_insight(a.h, a.v)).output ->> 'summary' = 'their own'
    and test.cp_read(4, a.h, a.v, 'en', 1) ->> 'state' = 'ready');
  perform test.rec('checked profiles: a household without a profile of its own gets it too',
    (select test.affected(format('delete from public.vintage_insights where household_id = %L', b.h))) = 1
    and public.use_checked_wine_profile(test.uid(2), b.h, b.b, test.cp_identity(), 'en', 1) ->> 'state' = 'ready'
    and (test.cp_insight(b.h, b.v)).output is null);
  for bad in select * from (values ('release', '{"release": "edition 7"}'), ('identity rules', '{"rules": 2}')) as x(what, over)
  loop
    perform test.rec('checked profiles: another ' || bad.what || ' is another wine',
      public.use_checked_wine_profile(test.uid(1), a.h, a.b, test.cp_identity(bad.over::jsonb), 'en', 1) = '{"state": "none"}');
  end loop;
  perform test.rec('checked profiles: nor is it found in a language it has not, or under newer rules',
    public.use_checked_wine_profile(test.uid(1), a.h, a.b, test.cp_identity(), 'nl', 1) = '{"state": "none"}'
    and public.use_checked_wine_profile(test.uid(1), a.h, a.b, test.cp_identity(), 'en', 2) = '{"state": "none"}'
    and test.cp_read(1, a.h, a.v, 'en', 2) = '{"state": "none"}');
  perform test.rec('checked profiles: nor by somebody who does not have the bottle',
    test.error_of(format('select public.use_checked_wine_profile(%L, %L, %L, test.cp_identity(), ''en'', 1)', test.uid(5), a.h, a.b)) = '42501:not_a_member'
    and test.error_of(format('select public.household_checked_wine_profile(%L, %L, %L, ''en'', 1)', test.uid(5), a.h, a.v)) = '42501:not_a_member');
  perform test.rec('checked profiles: a language nobody knows is refused',
    test.error_of(format('select public.household_checked_wine_profile(%L, %L, %L, ''fr'', 1)', test.uid(1), a.h, a.v)) like '22023:%');

  -- ---- the other language, and newer rules --------------------------------------------------------------------------------
  perform public.record_label_reading(test.uid(1), a.h, a.i, '{"facts": {}, "text": ""}');
  perform test.rec('checked profiles: Dutch comes beside the English, in the same row',
    test.cp_publish(1, a.h, a.b, 'nl') = 'published' and test.cp_count() = 1
    and test.cp_read(1, a.h, a.v, 'nl', 1) -> 'profile' ->> 'language' = 'nl'
    and test.cp_read(3, c.h, c.v, 'en', 1) -> 'profile' ->> 'language' = 'en');
  perform public.record_label_reading(test.uid(1), a.h, a.i, '{"facts": {}, "text": ""}');
  perform test.rec('checked profiles: one checked by newer rules takes its place',
    test.cp_publish(1, a.h, a.b, 'en', null, test.cp_profile('en', '{"profileRules": 2, "summary": "Newer."}'), 2) = 'published'
    and test.cp_read(3, c.h, c.v, 'en', 2) -> 'profile' ->> 'summary' = 'Newer.'
    and test.cp_read(3, c.h, c.v, 'nl', 1) ->> 'state' = 'ready');
  perform public.record_label_reading(test.uid(1), a.h, a.i, '{"facts": {}, "text": ""}');
  perform test.rec('checked profiles: one that is no newer does not',
    test.cp_publish(1, a.h, a.b, 'en', null, test.cp_profile('en', '{"summary": "Older."}'), 3) = 'kept'
    and test.cp_read(3, c.h, c.v, 'en', 2) -> 'profile' ->> 'summary' = 'Newer.');

  -- ---- the household's wine is no longer that wine ----------------------------------------------------------------------
  perform test.su();
  insert into public.bottles (household_id, vintage_id, format_ml, added_by) values (a.h, a.v, 1500, test.uid(1)) returning id into t;
  perform test.as_service();
  perform test.rec('checked profiles: with a magnum beside it the household''s own profile counts again',
    test.cp_read(1, a.h, a.v, 'en', 1) = '{"state": "none"}');
  perform test.su();
  delete from public.bottles where id = t;
  update public.wines set appellation = 'Navarra' where id = a.w;
  perform test.as_service();
  perform test.rec('checked profiles: after an edit of the wine too',
    test.cp_read(1, a.h, a.v, 'en', 1) = '{"state": "none"}');
  perform test.su();
  update public.wines set appellation = 'Rioja' where id = a.w;
  perform test.as_service();
  perform test.rec('checked profiles: and when that is undone it counts again',
    test.cp_read(1, a.h, a.v, 'en', 1) ->> 'state' = 'ready');

  -- ---- a withdrawal -----------------------------------------------------------------------------------------------------
  perform test.rec('checked profiles: a withdrawal has a reason from a list, not a story',
    test.error_of(format('select public.admin_withdraw_checked_wine_profile(%L, ''It names Jan.'', %L)', pid, test.uid(5))) like '22023:%');
  perform test.rec('checked profiles: an administrator withdraws it, once',
    public.admin_withdraw_checked_wine_profile(pid, 'personal_label', test.uid(5))
    and not public.admin_withdraw_checked_wine_profile(pid, 'personal_label', test.uid(5))
    and not public.admin_withdraw_checked_wine_profile(gen_random_uuid(), 'personal_label', test.uid(5)));
  perform test.rec('checked profiles: at once it is gone for everyone, in both languages, and so are its texts',
    test.cp_read(1, a.h, a.v, 'en', 1) = '{"state": "none"}'
    and test.cp_read(3, c.h, c.v, 'nl', 1) = '{"state": "none"}'
    and test.cp_all() !~ 'Newer|traditional');
  perform test.rec('checked profiles: who withdrew it and why is on record',
    test.count_of(format('select 1 from public.catalog_audit where action = ''withdraw_checked_profile'' and actor = %L and detail ->> ''reason'' = ''personal_label''', test.uid(5))) = 1);
  perform test.rec('checked profiles: the next scan is told so, before anything is paid, also under newer identity rules',
    public.use_checked_wine_profile(test.uid(2), b.h, b.b, test.cp_identity(), 'en', 1) = '{"state": "withdrawn"}'
    and public.claim_checked_wine_profile(test.uid(2), b.h, b.b, test.cp_identity(), 'nl', 1, 'share-1') = '{"state": "withdrawn"}'
    and public.claim_checked_wine_profile(test.uid(2), b.h, b.b, test.cp_identity('{"rules": 2}'), 'en', 1, 'share-1') = '{"state": "withdrawn"}');
  perform test.cp_allow(pid);
  perform test.rec('checked profiles: until the row is deleted by hand, and then it is made anew',
    test.cp_count() = 0 and (test.cp_insight(a.h, a.v)).checked_profile_id is null
    and public.record_label_reading(test.uid(3), c.h, c.i, '{"facts": {}, "text": ""}')
    and test.cp_publish(3, c.h, c.b) = 'published');
  -- a restore brings back a profile that was withdrawn after the backup, and forgets one it never had (the runbook)
  perform test.su();
  perform test.cp_replay('[{"identity_rules": 1, "producer": "bodegas penasol", "name": "gran reserva", "country_code": "ES", "place": "rioja",
    "wine_type": "red", "colour": "red", "vintage": "2019", "volume_ml": 750, "release": null, "withdrawn_at": "2027-02-01T10:00:00Z"},
    {"identity_rules": 1, "producer": "nobody", "name": "nothing", "country_code": "ES", "place": "rioja",
    "wine_type": "red", "colour": "red", "vintage": "2019", "volume_ml": 750, "release": null, "withdrawn_at": "2027-02-01T10:00:00Z"}]');
  perform test.as_service();
  perform test.rec('checked profiles: after a restore the withdrawals since the backup are made again',
    test.cp_count() = 2 and test.cp_all() !~ 'traditional' and test.cp_read(3, c.h, c.v, 'en', 1) = '{"state": "none"}'
    and public.use_checked_wine_profile(test.uid(3), c.h, c.b, test.cp_identity(), 'en', 1) = '{"state": "withdrawn"}');
  perform test.cp_allow(id) from test.cp_ids() as id;
  perform public.record_label_reading(test.uid(2), b.h, b.i, '{"facts": {}, "text": ""}');
  perform test.rec('checked profiles: a household stores its own profile before it shares one',
    test.cp_publish(2, b.h, b.b, 'nl') = 'refused:no_own_profile' and test.cp_reading(b.i) is not null);
end $$;

-- A withdrawal while the profile is being made, a merge, and deletions.
do $$
declare
  a record; b record; t uuid; pid uuid; w2 uuid; v2 uuid; ident jsonb := test.cp_identity('{"name": "cuvee sol"}');
  prof jsonb := jsonb_set(test.cp_profile(), '{wine,name}', '"Cuvée Sol"');
begin
  a := test.cp_home(5, '{"name": "Cuvée Sol"}'); b := test.cp_home(6, '{"name": "Cuvée Sol"}');
  perform test.as_service();
  perform test.rec('checked profiles: another wine', test.cp_publish(5, a.h, a.b, 'en', ident, prof) = 'published');
  pid := (test.cp_insight(a.h, a.v)).checked_profile_id;
  t := (public.claim_checked_wine_profile(test.uid(6), b.h, b.b, ident, 'nl', 1, 'share-1') ->> 'token')::uuid;
  perform public.admin_withdraw_checked_wine_profile(pid, 'wrong_wine', null);
  perform test.rec('checked profiles: withdrawn while another is being made: that one is not shared either',
    public.publish_checked_wine_profile(test.uid(6), b.h, b.b, ident, 'nl', t, prof || '{"language": "nl"}', 'share-1', true) = '{"state": "withdrawn"}'
    and test.cp_reading(b.i) is null and test.cp_all() !~ 'Cuvée Sol'
    and not public.release_checked_wine_profile(ident, 'nl', t));
  perform test.cp_allow(pid);
  perform public.record_label_reading(test.uid(6), b.h, b.i, '{"facts": {}, "text": ""}');
  perform test.rec('checked profiles: allowed again', test.cp_publish(6, b.h, b.b, 'en', ident, prof) = 'published');
  pid := (test.cp_insight(b.h, b.v)).checked_profile_id;

  -- the household's wine goes into another one of its wines
  perform test.su();
  insert into public.wines (producer_id, name, wine_type, country_code, status, owner_household_id, origin)
    select producer_id, 'Sol', 'red', 'ES', 'provisional', b.h, 'user_entered' from public.wines where id = b.w returning id into w2;
  perform test.as_service();
  perform public.merge_wines_as_user(test.uid(6), b.w, w2);
  perform test.su();
  select v.id into v2 from public.wine_vintages v where v.wine_id = w2 and v.year = 2019;
  perform test.as_service();
  perform test.rec('checked profiles: after a merge the link does not come along, and the household''s own profile does',
    (test.cp_insight(b.h, v2)).output ->> 'summary' = 'their own'
    and test.cp_read(6, b.h, v2, 'en', 1) = '{"state": "none"}');
  perform test.rec('checked profiles: the profile itself is still there for others', test.cp_all() ~ 'Cuvée Sol');

  -- deletions
  perform public.record_label_reading(test.uid(6), b.h, b.i, '{"facts": {}, "text": "to be gone"}');
  perform test.su();
  perform private.drop_label_photos(array[b.i], test.uid(6));
  perform test.rec('checked profiles: with the photo of a person who leaves goes what was read on it',
    not exists (select 1 from public.bottle_images where label_reading is not null and id = b.i));
  insert into private.account_deletions (user_id) values (test.uid(5));
  perform test.as_service();
  perform test.rec('checked profiles: who is deleting their account shares nothing any more',
    test.error_of(format('select test.cp_publish(5, %L, %L, ''nl'', %L, null)', a.h, a.b, ident)) = 'P0001:account_deleting'
    and test.error_of(format('select public.record_label_reading(%L, %L, %L, null)', test.uid(5), a.h, a.i)) = 'P0001:account_deleting');
  perform test.su();
  delete from public.households where id in (a.h, b.h);
  perform test.rec('checked profiles: a household that goes takes its links and fingerprints, not what others use',
    not exists (select 1 from public.vintage_insights where household_id in (a.h, b.h)) and test.cp_all() ~ 'Cuvée Sol');

end $$;

-- Two versions of the identity rules are two rows of one wine: a withdrawal is one for both.
do $$
declare
  a record; b record; one uuid; two uuid; ident jsonb := test.cp_identity('{"name": "estrella"}');
  prof jsonb := jsonb_set(test.cp_profile(), '{wine,name}', '"Estrella"');
  again jsonb := '{"facts": {}, "text": ""}';
begin
  perform test.su();
  a := test.cp_home(11, '{"name": "Estrella"}'); b := test.cp_home(12, '{"name": "Estrella"}');
  perform test.as_service();
  perform test.rec('checked profiles: one wine under two versions of the identity rules is two profiles, each with a household',
    test.cp_publish(11, a.h, a.b, 'en', ident, prof) = 'published'
    and test.cp_publish(12, b.h, b.b, 'en', ident || '{"rules": 2}', prof || '{"identityRules": 2, "summary": "By the second rules."}') = 'published');
  one := (test.cp_insight(a.h, a.v)).checked_profile_id;
  two := (test.cp_insight(b.h, b.v)).checked_profile_id;
  perform test.rec('checked profiles: and each reads its own',
    one <> two and test.cp_read(11, a.h, a.v, 'en', 1) ->> 'id' = one::text and test.cp_read(12, b.h, b.v, 'en', 1) ->> 'id' = two::text);
  -- one row alone, as a restore may leave it: also a text that is still there is not read
  perform test.su();
  update private.checked_wine_profiles set withdrawn_at = clock_timestamp(), profile_en = null where id = one;
  perform test.as_service();
  perform test.rec('checked profiles: with one of them withdrawn the other is not read either, though its text is there',
    test.cp_all() ~ 'second rules' and test.cp_read(12, b.h, b.v, 'en', 1) = '{"state": "none"}'
    and public.claim_checked_wine_profile(test.uid(12), b.h, b.b, ident || '{"rules": 2}', 'en', 1, 'share-1') = '{"state": "withdrawn"}');
  perform test.su();
  update private.checked_wine_profiles set withdrawn_at = null, profile_en = prof where id = one;
  perform test.as_service();
  perform test.rec('checked profiles: the older one is withdrawn, and nobody reads either of them',
    public.admin_withdraw_checked_wine_profile(one, 'wrong_wine', test.uid(5))
    and test.cp_read(11, a.h, a.v, 'en', 1) = '{"state": "none"}' and test.cp_read(12, b.h, b.v, 'en', 1) = '{"state": "none"}'
    and public.use_checked_wine_profile(test.uid(12), b.h, b.b, ident || '{"rules": 2}', 'en', 1) = '{"state": "withdrawn"}');
  perform test.rec('checked profiles: no text of either version is left, and both are on record',
    test.cp_all() !~ 'Estrella|second rules' and not public.admin_withdraw_checked_wine_profile(two, 'wrong_wine', test.uid(5))
    and test.count_of(format('select 1 from public.catalog_audit where action = ''withdraw_checked_profile'' and detail ->> ''profile'' in (%L, %L)', one, two)) = 2);

  -- ended by hand, made anew under both versions, and then a restore of which only the withdrawal of one was noted
  perform test.cp_allow(two);
  perform test.rec('checked profiles: ending it by hand ends it for both, and both are made anew',
    test.cp_all() !~ 'estrella'
    and public.record_label_reading(test.uid(11), a.h, a.i, again) and public.record_label_reading(test.uid(12), b.h, b.i, again)
    and test.cp_publish(11, a.h, a.b, 'en', ident, prof) = 'published'
    and test.cp_publish(12, b.h, b.b, 'en', ident || '{"rules": 2}', prof || '{"identityRules": 2, "summary": "By the second rules."}') = 'published'
    and test.cp_read(11, a.h, a.v, 'en', 1) ->> 'state' = 'ready' and test.cp_read(12, b.h, b.v, 'en', 1) ->> 'state' = 'ready');
  perform test.su();
  perform test.cp_replay('[{"identity_rules": 1, "producer": "bodegas penasol", "name": "estrella", "country_code": "ES", "place": "rioja",
    "wine_type": "red", "colour": "red", "vintage": "2019", "volume_ml": 750, "release": null, "withdrawn_at": "2027-02-01T10:00:00Z"}]');
  perform test.as_service();
  perform test.rec('checked profiles: after a restore the noted withdrawal of one version is made again for both',
    test.cp_all() !~ 'Estrella|second rules' and test.cp_read(11, a.h, a.v, 'en', 1) = '{"state": "none"}'
    and test.cp_read(12, b.h, b.v, 'en', 1) = '{"state": "none"}'
    and public.use_checked_wine_profile(test.uid(12), b.h, b.b, ident || '{"rules": 2}', 'en', 1) = '{"state": "withdrawn"}');
end $$;

-- What changes between the claim and the publication, or between two looks of one call. With two sessions: the script.
do $$
declare
  a record; b record; c record; t uuid; def text; ident jsonb := test.cp_identity('{"name": "marea"}');
  prof jsonb := jsonb_set(test.cp_profile(), '{wine,name}', '"Marea"');
  q text := 'select public.publish_checked_wine_profile(%L, %L, %L, %L, ''en'', %L, %L, ''share-1'', true)';
begin
  perform test.su();
  a := test.cp_home(13, '{"name": "Marea"}'); b := test.cp_home(14, '{"name": "Marea"}'); c := test.cp_home(15, '{"name": "Marea"}');
  insert into public.household_members (household_id, user_id, role) values (a.h, test.uid(16), 'owner');
  perform test.as_service();
  t := (public.claim_checked_wine_profile(test.uid(13), a.h, a.b, ident, 'en', 1, 'share-1') ->> 'token')::uuid;
  perform test.su();
  update public.ai_consents set withdrawn_at = clock_timestamp() where user_id = test.uid(13);
  perform test.as_service();
  perform test.rec('checked profiles: a permission withdrawn after the claim: nothing is shared, and the claim is given back',
    test.val(format(q, test.uid(13), a.h, a.b, ident, t, prof)) = '{"state": "refused", "reason": "no_permission"}'
    and test.cp_all() !~ 'Marea' and test.cp_reading(a.i) is not null and not test.cp_claimed(ident));
  perform test.su();
  update public.ai_consents set withdrawn_at = null where user_id = test.uid(13);
  perform test.as_service();
  t := (public.claim_checked_wine_profile(test.uid(13), a.h, a.b, ident, 'en', 1, 'share-1') ->> 'token')::uuid;
  perform test.su();
  delete from public.household_members where household_id = a.h and user_id = test.uid(13);
  perform test.as_service();
  perform test.rec('checked profiles: nor by somebody who has left the household since',
    test.val(format(q, test.uid(13), a.h, a.b, ident, t, prof)) = '{"state": "refused", "reason": "not_a_member"}'
    and test.cp_all() !~ 'Marea' and not test.cp_claimed(ident));

  -- somebody corrects the wine after it was compared: checked_withdrawn, which comes between the two, does it here
  t := (public.claim_checked_wine_profile(test.uid(14), b.h, b.b, ident, 'en', 1, 'share-1') ->> 'token')::uuid;
  perform test.su();
  def := pg_get_functiondef('private.checked_withdrawn(text)'::regprocedure);
  create or replace function private.checked_withdrawn(p_wine_key text) returns boolean
    language plpgsql volatile security definer set search_path = '' as $hook$
  begin
    update public.wines set appellation = 'Navarra' where id = current_setting('test.cp_correct')::uuid;
    return false;
  end $hook$;
  perform set_config('test.cp_correct', b.w::text, true);
  perform test.as_service();
  perform test.rec('checked profiles: the wine is corrected while its profile is published',
    test.val(format(q, test.uid(14), b.h, b.b, ident, t, prof)) = '{"state": "published"}');
  perform set_config('test.cp_correct', c.w::text, true);
  perform public.use_checked_wine_profile(test.uid(15), c.h, c.b, ident, 'en', 1);
  perform test.su();
  execute def;
  perform test.as_service();
  perform test.rec('checked profiles: that profile is not one of the corrected wine: the publisher''s own counts',
    (test.cp_insight(b.h, b.v)).checked_profile_id is not null and test.cp_read(14, b.h, b.v, 'en', 1) = '{"state": "none"}');
  perform test.rec('checked profiles: nor is it for who looked it up at that moment',
    (test.cp_insight(c.h, c.v)).checked_profile_id is not null and test.cp_read(15, c.h, c.v, 'en', 1) = '{"state": "none"}');
end $$;

-- Known from outside one household (proposed; one commit).
do $$
declare
  a record; b record; c record; pid uuid; ident jsonb := test.cp_identity('{"name": "luna"}');
  prof jsonb := jsonb_set(test.cp_profile(), '{wine,name}', '"Luna"');
  again jsonb := '{"facts": {}, "text": ""}';
begin
  a := test.cp_home(7, '{"name": "Luna"}'); b := test.cp_home(8, '{"name": "Luna"}'); c := test.cp_home(9, '{"name": "Luna"}');
  perform test.as_service();
  perform test.rec('checked profiles: a wine only this household knows waits',
    test.cp_publish(7, a.h, a.b, 'en', ident, prof, outside => false) = 'waiting');
  perform test.rec('checked profiles: then no word of it is stored, its reading is gone and its claim is given back',
    test.cp_all() !~ 'Luna|luna' and test.cp_claims() = 0 and test.cp_reading(a.i) is null
    and (test.cp_insight(a.h, a.v)).checked_identity ~ '^[0-9a-f]{64}$' and (test.cp_insight(a.h, a.v)).checked_profile_id is null
    and (test.cp_insight(a.h, a.v)).output ->> 'summary' = 'their own' and test.cp_read(7, a.h, a.v, 'en', 1) = '{"state": "none"}');
  perform test.rec('checked profiles: the same household again changes nothing',
    public.record_label_reading(test.uid(7), a.h, a.i, again) and test.cp_publish(7, a.h, a.b, 'en', ident, prof, outside => false) = 'waiting');
  -- the first household starts anew: what the second one did so far may not count
  perform test.su();
  update public.vintage_insights set checked_identity = null where household_id = a.h;
  perform test.as_service();
  perform test.rec('checked profiles: a household that has the wine and never scanned it is no second one',
    public.use_checked_wine_profile(test.uid(8), b.h, b.b, ident, 'en', 1) = '{"state": "none"}'
    and (test.cp_insight(b.h, b.v)).checked_identity is null
    and public.record_label_reading(test.uid(7), a.h, a.i, again) and test.cp_publish(7, a.h, a.b, 'en', ident, prof, outside => false) = 'waiting');
  perform test.su();
  insert into public.household_members (household_id, user_id, role) values (a.h, test.uid(10), 'member'), (b.h, test.uid(10), 'member');
  perform test.as_service();
  perform test.rec('checked profiles: nor is one with a member of the first',
    test.cp_publish(8, b.h, b.b, 'en', ident, prof, outside => false) = 'waiting');
  perform test.rec('checked profiles: a second household that scanned it is',
    test.cp_publish(9, c.h, c.b, 'en', ident, prof, outside => false) = 'published');
  pid := (test.cp_insight(c.h, c.v)).checked_profile_id;
  perform test.rec('checked profiles: who waited finds it too, and waits no longer',
    public.use_checked_wine_profile(test.uid(8), b.h, b.b, ident, 'en', 1) ->> 'state' = 'ready' and (test.cp_insight(b.h, b.v)).checked_identity is null);
  perform test.rec('checked profiles: a withdrawal forgets who waited',
    (test.cp_insight(a.h, a.v)).checked_identity is not null
    and public.admin_withdraw_checked_wine_profile(pid, 'personal_label', null)
    and (select x.checked_identity is null from test.cp_insight(a.h, a.v) x));
  perform test.cp_allow(pid);
  perform test.rec('checked profiles: so that a wine that is allowed again does not come straight back',
    public.record_label_reading(test.uid(9), c.h, c.i, again) and test.cp_publish(9, c.h, c.b, 'en', ident, prof, outside => false) = 'waiting');
end $$;

-- What the domain sends, as it is: the household's wine is found by it, and its profile is stored.
do $$
declare
  x jsonb; a record; n int := 10; prof jsonb;
begin
  for x in select * from jsonb_array_elements(test.cp_fixture()) loop
    perform test.su();
    n := n + 1;
    a := test.cp_home(n, x -> 'facts');
    prof := test.cp_profile() || jsonb_build_object('wine', x -> 'wine', 'drinkWindow', null);
    perform test.as_service();
    perform test.rec('checked profiles: the domain''s own identity and wine are accepted: ' || (x #>> '{facts,name}'),
      test.cp_publish(n, a.h, a.b, 'en', x -> 'identity', prof) = 'published'
      and test.cp_read(n, a.h, a.v, 'en', 1) -> 'profile' -> 'wine' = x -> 'wine');
  end loop;
end $$;

-- A value of a wrong kind, anywhere in a profile, is a refusal of ours and never an error of the database: that one would be
-- raised, and the server would try again in vain.
do $$
declare
  found text;
begin
  perform test.su();
  with fields as (
    select array[k] as path from jsonb_object_keys(test.cp_profile()) k
    union all
    select array[o, k] from unnest(array['wine', 'structure', 'serving', 'drinkWindow', 'basis']) o, jsonb_object_keys(test.cp_profile() -> o) k
    union all
    select array[l, '0'] from unnest(array['grapes', 'flavors', 'pairings', 'pairingKinds', 'sources']) l
    union all
    select array['flavors', '0', 'notes'] union all select array['sources', '0', 'url'] union all select array[]::text[]
  ), tried as (
    select f.path, v.value, test.error_of(format(
             'select private.assert_checked_profile(%L, ''en'', private.read_checked_identity(test.cp_identity()))',
             case when f.path = '{}' then v.value else jsonb_set(test.cp_profile(), f.path, v.value) end)) as said
      from fields f, jsonb_array_elements('[null, true, 1.5, -1, 1e30, "", "x", [], [null], [[]], {}, {"x": {}}]') v(value)
  )
  select string_agg(path::text || ' = ' || value || ': ' || said, ', ') into found
    from tried where coalesce(said, '') not in ('', '22023:invalid_profile', '22023:profile_of_another_wine');
  perform test.rec('checked profiles: a wrong kind of value is always a refusal, never an error of the database' || coalesce(' ' || found, ''),
    found is null);
end $$;

-- Ordinary wines that the household spells in a way the database cannot compare: no error, no claim, and no sharing.
do $$
declare
  x record; a record; idn jsonb;
begin
  for x in select * from (values
    (1, 'Californië', '{"producer": "Hillside", "name": "Zinfandel", "countryCode": "US", "appellation": "Californië"}'::jsonb,
        '{"producer": "hillside", "name": "zinfandel", "country": "US", "place": "california"}'::jsonb),
    (2, 'Westkaap', '{"producer": "Hillside", "name": "Shiraz", "countryCode": "ZA", "appellation": "Westkaap"}',
        '{"producer": "hillside", "name": "shiraz", "country": "ZA", "place": "western cape"}'),
    (3, 'Lower Austria', '{"producer": "Hillside", "name": "Zweigelt", "countryCode": "AT", "appellation": "Lower Austria"}',
        '{"producer": "hillside", "name": "zweigelt", "country": "AT", "place": "niederosterreich"}'),
    (4, 'IGP Oc', '{"producer": "Hillside", "name": "Merlot", "countryCode": "FR", "appellation": "IGP Oc"}',
        '{"producer": "hillside", "name": "merlot", "country": "FR", "place": "pays d oc"}'),
    (10, 'a Cyrillic й', '{"producer": "Чайка", "name": "Мельник", "countryCode": "BG", "appellation": "Struma Valley"}',
        '{"producer": "чаика", "name": "мельник", "country": "BG", "place": "struma valley"}')) as v(n, what, facts, idn)
  loop
    perform test.su();
    a := test.cp_home(x.n, x.facts);
    idn := test.cp_identity(x.idn);
    perform test.as_service();
    perform test.rec('checked profiles: ' || x.what || ' is no error: nothing is found, and a profile is for this household only',
      public.use_checked_wine_profile(test.uid(x.n), a.h, a.b, idn, 'en', 1) = '{"state": "none"}'
      and public.claim_checked_wine_profile(test.uid(x.n), a.h, a.b, idn, 'en', 1, 'share-1') = '{"state": "private"}'
      and not test.cp_claimed(idn));
  end loop;
end $$;

rollback;
