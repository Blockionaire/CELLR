-- Migration 0101: a household's wine profile in more than one language (public.vintage_profile_texts), who may read and write
-- it, what a merge of two wines does with it, and what it goes with.
begin;
\ir _api_caller.sql

-- What the tables hold, whoever asks: the texts of a vintage as "language=summary", and the profile next to them.
create function test.texts(h uuid, v uuid) returns text language sql security definer as $$
  select coalesce(string_agg(language || '=' || (output->>'summary'), ', ' order by language), '')
    from public.vintage_profile_texts where household_id = h and vintage_id = v
$$;
create function test.summaries(h uuid, v uuid) returns text language sql security definer as $$
  select coalesce(string_agg(output->>'summary', ', ' order by output->>'summary'), '')
    from public.vintage_profile_texts where household_id = h and vintage_id = v
$$;
create function test.main(h uuid, v uuid) returns text language sql security definer as $$
  select output->>'summary' from public.vintage_insights where household_id = h and vintage_id = v
$$;
create function test.put_main(h uuid, v uuid, s text) returns void language sql security definer as $$
  insert into public.vintage_insights (household_id, vintage_id, output, model, generated_at)
    values (h, v, jsonb_build_object('summary', s), 'm', now())
$$;
create function test.put_text(h uuid, v uuid, l text, s text) returns void language sql security definer as $$
  insert into public.vintage_profile_texts (household_id, vintage_id, language, output, model)
    values (h, v, l, jsonb_build_object('summary', s), 'm')
$$;
grant execute on all functions in schema test to public;

do $$
declare
  h1 uuid; h2 uuid; code text; p uuid; p2 uuid; cp uuid; canon uuid; cv15 uuid; a uuid; b uuid; c uuid; w2 uuid;
  a15 uuid; a16 uuid; a17 uuid; a18 uuid; b15 uuid; b16 uuid; b17 uuid; b18 uuid; c15 uuid; o15 uuid; l text; bad text; put text; def text;
begin
  perform test.mk_users(3);
  perform test.as_api_caller(1); h1 := public.create_household('One'); code := public.create_invite(h1);
  perform test.as_api_caller(2); h2 := public.create_household('Two');
  perform test.as_api_caller(3); perform public.join_household(code);

  perform test.as_service();
  insert into public.producers (name, status, origin) values ('Canon', 'canonical', 'verified') returning id into cp;
  insert into public.wines (producer_id, name, wine_type, status, origin)
    values (cp, 'Canon Wine', 'red', 'canonical', 'verified') returning id into canon;
  insert into public.wine_vintages (wine_id, year) values (canon, 2015) returning id into cv15;

  perform test.as_api_caller(1);
  insert into public.producers (name, status, owner_household_id, origin) values ('One Estate', 'provisional', h1, 'user_entered') returning id into p;
  insert into public.wines (producer_id, name, wine_type, status, owner_household_id, origin) values (p, 'Wine A', 'red', 'provisional', h1, 'user_entered') returning id into a;
  insert into public.wines (producer_id, name, wine_type, status, owner_household_id, origin) values (p, 'Wine B', 'red', 'provisional', h1, 'user_entered') returning id into b;
  insert into public.wines (producer_id, name, wine_type, status, owner_household_id, origin) values (p, 'Wine C', 'red', 'provisional', h1, 'user_entered') returning id into c;
  insert into public.wine_vintages (wine_id, year) values (a, 2015) returning id into a15;
  insert into public.wine_vintages (wine_id, year) values (a, 2016) returning id into a16;
  insert into public.wine_vintages (wine_id, year) values (a, 2017) returning id into a17;
  insert into public.wine_vintages (wine_id, year) values (a, 2018) returning id into a18;
  insert into public.wine_vintages (wine_id, year) values (b, 2015) returning id into b15;
  insert into public.wine_vintages (wine_id, year) values (b, 2017) returning id into b17;
  insert into public.wine_vintages (wine_id, year) values (b, 2018) returning id into b18;
  insert into public.wine_vintages (wine_id, year) values (c, 2015) returning id into c15;
  perform test.as_api_caller(2);
  insert into public.producers (name, status, owner_household_id, origin) values ('Two Estate', 'provisional', h2, 'user_entered') returning id into p2;
  insert into public.wines (producer_id, name, wine_type, status, owner_household_id, origin) values (p2, 'Two Wine', 'red', 'provisional', h2, 'user_entered') returning id into w2;
  insert into public.wine_vintages (wine_id, year) values (w2, 2015) returning id into o15;

  -- ---- the server writes ------------------------------------------------------------------------------------------
  perform test.as_service();
  put := 'insert into public.vintage_profile_texts (household_id, vintage_id, language, output, model) values (%L, %L, %L, %L::jsonb, ''m'')';
  perform test.rec('texts: one hangs under the household''s own profile of that vintage, and not without it',
    test.commit_error_of(format(put, h1, c15, 'nl', '{"summary":"C nl"}')) like '23503:%');
  insert into public.vintage_insights (household_id, vintage_id, output, model, generated_at) values (h1, c15, '{"summary":"C en"}', 'm', now());
  perform test.rec('texts: the server keeps one', test.commit_error_of(format(put, h1, c15, 'nl', '{"summary":"C nl"}')) = '');
  perform test.rec('texts: one per language', test.error_of(format(put, h1, c15, 'nl', '{"summary":"again"}')) like '23505:%');
  execute format(put || ' on conflict (household_id, vintage_id, language) do update set output = excluded.output',
    h1, c15, 'nl', '{"summary":"C nl 2"}');
  perform test.rec('texts: written again it takes the place of the one in that language', test.texts(h1, c15) = 'nl=C nl 2');
  perform test.rec('texts: a vintage of another household is refused, also from the server',
    test.error_of(format(put, h1, o15, 'nl', '{}')) like '23514:%catalog_scope_mismatch%');
  perform test.rec('texts: only a profile, never a list or a word',
    test.denied(format(put, h1, c15, 'fr', '[]')) and test.denied(format(put, h1, c15, 'fr', '"text"')));

  -- a language is checked by its form only: one more in the app needs no migration
  bad := '';
  foreach l in array array['en', 'fr', 'de', 'pt-BR', 'zh-Hant', 'und-1'] loop
    if test.commit_error_of(format(put, h1, c15, l, '{}')) <> '' then bad := bad || ' ' || l; end if;
  end loop;
  perform test.rec('texts: any language code is taken' || coalesce(nullif(bad, ''), ''), bad = '');
  foreach l in array array['', 'e', 'EN', 'Dutch', 'dutch', 'nl_NL', 'en ', 'nl-', 'en-' || repeat('a-', 20) || 'a'] loop
    if not test.denied(format(put, h1, c15, l, '{}')) then bad := bad || ' "' || l || '"'; end if;
  end loop;
  perform test.rec('texts: what is no code is refused' || bad, bad = '');
  delete from public.vintage_profile_texts where household_id = h1 and vintage_id = c15 and language <> 'nl';

  -- the server of before knows only the one row: it reads and writes it as it did
  update public.vintage_insights set output = '{"summary":"C en 2"}' where household_id = h1 and vintage_id = c15;
  perform test.rec('texts: the profile itself is written as before, and the other language stays',
    test.main(h1, c15) = 'C en 2' and test.texts(h1, c15) = 'nl=C nl 2');

  -- ---- who may read, and that nobody else writes ---------------------------------------------------------------------
  perform test.as_user(1);
  perform test.rec('texts: a member reads them', test.count_of('select 1 from public.vintage_profile_texts') = 1);
  perform test.rec('texts: and writes nothing, not even their own household''s',
    test.denied(format(put, h1, c15, 'en', '{}'))
    and test.denied('update public.vintage_profile_texts set model = ''x''')
    and test.denied('delete from public.vintage_profile_texts'));
  perform test.rec('texts: and cannot move them', test.denied(format('select private.move_profile_texts(%L, %L, %L)', h1, c15, a15)));
  perform test.as_user(3);
  perform test.rec('texts: so does the other member', test.count_of('select 1 from public.vintage_profile_texts') = 1);
  perform test.as_user(2);
  perform test.rec('texts: another household sees none', test.count_of('select 1 from public.vintage_profile_texts') = 0);
  perform test.as_anon();
  perform test.rec('texts: a visitor may not ask', test.denied('select 1 from public.vintage_profile_texts'));
  perform test.as_service();
  perform test.rec('texts: the server does not move them itself, only a merge does',
    test.denied(format('select private.move_profile_texts(%L, %L, %L)', h1, c15, a15)));

  -- ---- a merge keeps every language ----------------------------------------------------------------------------------
  perform test.su();
  -- 2015: both have a profile, a Dutch one, and one kept from an earlier merge
  perform test.put_main(h1, a15, 'A15'); perform test.put_text(h1, a15, 'nl', 'A15 nl');
  perform test.put_text(h1, a15, 'fr', 'A15 fr'); perform test.put_text(h1, a15, 'und-1', 'A15 older');
  perform test.put_main(h1, b15, 'B15'); perform test.put_text(h1, b15, 'nl', 'B15 nl'); perform test.put_text(h1, b15, 'und-1', 'B15 older');
  -- 2016: only the wine that goes has that year; 2017: both have the very same profile (taken from the shared ones)
  perform test.put_main(h1, a16, 'A16'); perform test.put_text(h1, a16, 'nl', 'A16 nl');
  perform test.put_main(h1, a17, 'Same'); perform test.put_text(h1, a17, 'nl', 'A17 nl'); perform test.put_main(h1, b17, 'Same');
  -- 2018: the same Dutch text on both; the profile of the wine that goes is no profile at all (nothing ever forbade that)
  insert into public.vintage_insights (household_id, vintage_id, output, model) values (h1, a18, '"a word"', 'm');
  perform test.put_text(h1, a18, 'nl', 'Same nl'); perform test.put_main(h1, b18, 'B18'); perform test.put_text(h1, b18, 'nl', 'Same nl');

  perform test.as_api_caller(3);
  perform test.rec('merge: goes through with texts on both, also when the deferred check is made',
    test.commit_error_of(format('select public.merge_wines(%L, %L)', a, b)) = '');
  perform test.su();
  select id into b16 from public.wine_vintages where wine_id = b and year = 2016;
  perform test.rec('merge: the profile of the wine that stays stays', test.main(h1, b15) = 'B15');
  perform test.rec('merge: a language it had stays its own, one it lacked comes along, and every other text is kept without a language',
    test.texts(h1, b15) = 'fr=A15 fr, nl=B15 nl, und-1=B15 older, und-2=A15, und-3=A15 nl, und-4=A15 older');
  perform test.rec('merge: a year only the other had comes over whole', test.main(h1, b16) = 'A16' and test.texts(h1, b16) = 'nl=A16 nl');
  perform test.rec('merge: the same profile is not kept twice', test.main(h1, b17) = 'Same' and test.texts(h1, b17) = 'nl=A17 nl');
  perform test.rec('merge: nor the same text in a language both have; and what is no profile does not stop a merge',
    test.main(h1, b18) = 'B18' and test.texts(h1, b18) = 'nl=Same nl');
  perform test.rec('merge: nothing is left behind',
    (select count(*) from public.vintage_profile_texts where vintage_id in (a15, a16, a17, a18)) = 0);
  perform test.rec('merge: and another wine keeps its own', test.texts(h1, c15) = 'nl=C nl 2');

  -- into the shared catalogue, where another household has its own about the same vintage
  perform test.put_main(h2, cv15, 'Two'); perform test.put_text(h2, cv15, 'nl', 'Two nl');
  perform test.as_api_caller(1);
  perform test.rec('merge: into a catalogue wine too', test.commit_error_of(format('select public.merge_wines(%L, %L)', b, canon)) = '');
  perform test.su();
  perform test.rec('merge: ...with every text, under the household''s own profile of it',
    test.main(h1, cv15) = 'B15' and test.summaries(h1, cv15) = 'A15, A15 fr, A15 nl, A15 older, B15 nl, B15 older');
  perform test.rec('merge: ...and the other household''s are untouched', test.main(h2, cv15) = 'Two' and test.texts(h2, cv15) = 'nl=Two nl');

  -- merge_wines is what it was, with the one line. A later migration that replaces it must keep that line.
  def := pg_get_functiondef('public.merge_wines(uuid, uuid)'::regprocedure);
  perform test.rec('merge: merge_wines moves the texts, once, before it touches a year''s bottles',
    (select count(*) from regexp_matches(def, 'private\.move_profile_texts\(', 'g')) = 1
    and position('private.move_profile_texts(' in def) < position('update public.bottles set vintage_id' in def));
  perform test.rec('merge: and is still closed to sessions, runs as its owner and with an empty search path',
    not has_function_privilege('authenticated', 'public.merge_wines(uuid, uuid)', 'execute')
    and not has_function_privilege('anon', 'public.merge_wines(uuid, uuid)', 'execute')
    and (select prosecdef and proconfig = array['search_path=""'] from pg_proc where oid = 'public.merge_wines(uuid, uuid)'::regprocedure));

  -- ---- what they go with ---------------------------------------------------------------------------------------------
  -- a corrected producer (0100) deletes the profile and keeps the household's own value in a new row
  select v.id into b16 from public.wine_vintages v where v.wine_id = canon and v.year = 2016;
  perform test.rec('texts: (before) the catalogue wine''s 2016 has one', test.texts(h1, b16) = 'nl=A16 nl');
  delete from public.vintage_insights where household_id = h1 and vintage_id = b16;
  insert into public.vintage_insights (household_id, vintage_id, my_value_cents) values (h1, b16, 4500);
  perform test.rec('texts: they go with the profile, also when a row for the own value comes in its place',
    test.texts(h1, b16) = '' and test.commit_error_of('select 1') = '');
  delete from public.wines where id = c;
  perform test.rec('texts: they go with the wine',
    not exists (select 1 from public.vintage_profile_texts where vintage_id = c15));
  delete from auth.users where id = test.uid(3);
  perform test.rec('texts: a member who leaves CELLR takes nothing of the household along', test.texts(h1, cv15) <> '');
  delete from public.households where id = h1;
  perform test.rec('texts: a deleted household takes its own, and only those',
    not exists (select 1 from public.vintage_profile_texts where household_id = h1) and test.texts(h2, cv15) = 'nl=Two nl');
  perform test.rec('texts: and no person stands in the table',
    not exists (select 1 from pg_constraint k where k.conrelid = 'public.vintage_profile_texts'::regclass
                 and k.confrelid in ('auth.users'::regclass, 'public.profiles'::regclass)));
end $$;

-- ---- the line in merge_wines: the migration's own block, on a merge_wines it may meet ----------------------------------
select test.su();
\set patch `sed -n '/^do \$patch\$/,/^end \$patch\$;/p' :'root'/supabase/migrations/20270120000101_vintage_profile_texts.sql`
\set merge_0096 `sed -n '/^create or replace function public.merge_wines(/,/^end \$\$;/p' :'root'/supabase/migrations/20270115000096_merge_keeps_data.sql`
create function pg_temp.has_line() returns boolean language sql as
  $f$ select prosrc like '%move_profile_texts%' from pg_proc where oid = 'public.merge_wines(uuid, uuid)'::regprocedure $f$;
savepoint clean;

select test.rec('line: a merge_wines that has it already is refused',
  test.error_of(:'patch') = 'P0001:0101: merge_wines is not the text of 0096. Nothing was changed.');
rollback to clean;

select test.rec('line: (0096''s text is put back)', test.error_of(:'merge_0096') = '');
select test.rec('line: (and does not have it)', not pg_temp.has_line());
select test.rec('line: 0096''s text gets it, and comes out as reviewed', test.error_of(:'patch') = '');
select test.rec('line: (it is there)', pg_temp.has_line());
rollback to clean;

select test.rec('line: (0096''s text with a change of somebody else)',
  test.error_of(replace(:'merge_0096', 'moved := moved + n;', 'moved := moved + n; -- changed by hand')) = ''
  and :'merge_0096' like '%moved := moved + n;%');
select test.rec('line: a text nobody reviewed is refused, also when the place for the line is there',
  test.error_of(:'patch') = 'P0001:0101: merge_wines is not the text of 0096. Nothing was changed.');
select test.rec('line: ...and is left as it was', not pg_temp.has_line());
rollback to clean;

select test.rec('line: (0096''s text that looks in public by itself)', test.error_of(:'merge_0096') = '');
alter function public.merge_wines(uuid, uuid) set search_path = public;
select test.rec('line: another search path than the empty one is refused',
  test.error_of(:'patch') like 'P0001:0101: merge_wines did not come out as reviewed%');
select test.rec('line: ...and nothing of it stays', not pg_temp.has_line());
rollback;
