-- Migration 0100: a household corrects who made a wine it entered itself (public.correct_wine_producer), and the wine's
-- identity guard with that one more way through it.
begin;

-- what a later migration might add to the row of a profile (0098 does)
alter table public.vintage_insights add column after_0100 text;

create function test.c_producer(h uuid, n text) returns uuid language sql security definer as $$
  insert into public.producers (name, country_code, status, owner_household_id, origin)
  values (n, 'FR', case when h is null then 'canonical' else 'provisional' end::public.catalog_status, h,
          case when h is null then 'verified' else 'user_entered' end::public.provenance_source) returning id
$$;
create function test.c_wine(h uuid, p uuid, n text, t public.wine_type default 'white') returns uuid
  language sql security definer as $$
  insert into public.wines (producer_id, name, wine_type, country_code, region, status, owner_household_id, origin)
  values (p, n, t, 'FR', 'Alsace', case when h is null then 'canonical' else 'provisional' end::public.catalog_status, h,
          case when h is null then 'verified' else 'user_entered' end::public.provenance_source) returning id
$$;
create function test.c_vintage(w uuid, y int) returns uuid language sql security definer as $$
  insert into public.wine_vintages (wine_id, year, abv) values (w, y, 13.5) returning id
$$;
-- everything looked up for one year of a household's wine
create function test.c_looked_up(h uuid, v uuid, own int) returns void language sql security definer as $$
  insert into public.vintage_insights (household_id, vintage_id, output, model, generated_at, my_value_cents, created_at, after_0100)
    values (h, v, '{"summary": "of the wrong maker"}', 'm', now(), own, '2026-01-02', 'a link');
  insert into public.vintage_valuations (household_id, vintage_id, low_cents, high_cents, currency)
    values (h, v, 1000, 2000, 'EUR'), (h, v, 1100, 2100, 'EUR');
  insert into public.valuation_misses (household_id, vintage_id, question) values (h, v, repeat('a', 64));
$$;
create function test.c_known(v uuid) returns text language sql security definer as $$
  select concat_ws(' ',
    (select count(*) from public.vintage_insights where vintage_id = v and output is not null) || ' profile',
    (select count(*) from public.vintage_valuations where vintage_id = v) || ' prices',
    (select count(*) from public.valuation_misses where vintage_id = v) || ' misses')
$$;
create function test.c_maker(w uuid) returns uuid language sql security definer as $$
  select producer_id from public.wines where id = w
$$;
-- the server's call for a person
create function test.c_correct(n int, w uuid, a uuid, b uuid) returns jsonb language sql as $$
  select public.correct_wine_producer(test.uid(n), w, a, b)
$$;
grant execute on all functions in schema test to public;

do $$
declare
  h uuid; h2 uuid; grape uuid; maker uuid; shared uuid; theirs uuid; w uuid; other uuid; w2 uuid; canon uuid; v19 uuid; v20 uuid;
  v2 uuid; vc uuid; bottle uuid; tasting uuid; t20 uuid; t20b uuid; t2 uuid; hidden uuid; removed uuid; elsewhere uuid; r jsonb;
begin
  perform test.mk_users(4);
  perform test.as_user(1); h := public.create_household('Home');
  perform test.as_user(3); h2 := public.create_household('Elsewhere');
  perform test.su();
  insert into public.household_members (household_id, user_id, role) values (h, test.uid(2), 'member');
  grape := test.c_producer(h, 'Gewurztraminer');
  maker := test.c_producer(h, 'Domaine Fictif');
  shared := test.c_producer(null, 'Maison Partagée');
  theirs := test.c_producer(h2, 'Domaine Ailleurs');
  w := test.c_wine(h, grape, 'Cuvée Une');
  other := test.c_wine(h, grape, 'Cuvée Deux');
  v19 := test.c_vintage(w, 2019); v20 := test.c_vintage(w, 2020);
  v2 := test.c_vintage(other, 2019);
  canon := test.c_wine(null, shared, 'Grande Cuvée', 'sparkling');
  vc := test.c_vintage(canon, 2015);
  insert into public.bottles (household_id, vintage_id) values (h, v19) returning id into bottle;
  insert into public.tastings (household_id, user_id, vintage_id, score, tasted_at)
    values (h, test.uid(1), v19, 8, now()) returning id into tasting;
  insert into public.wishlist_items (household_id, wine_id, year, note, added_by) values (h, w, 2021, 'again', test.uid(1));
  insert into public.favorites (user_id, wine_id) values (test.uid(1), w);
  perform test.c_looked_up(h, v19, 2500);
  perform test.c_looked_up(h, v20, null);
  perform test.c_looked_up(h, v2, 900);
  insert into public.wine_links (source_wine_id, canonical_wine_id, reason) values (w, canon, 'test');
  insert into public.catalog_providers (id, name, license) values ('c100', 'Fixture 0100', 'CC0-1.0');
  insert into public.wine_record_origins (wine_id, household_id, provider_id, external_id, license, record_producer, record_name, matches_record)
    values (w, h, 'c100', 'WRONG', 'CC0-1.0', 'Gewürztraminer', 'Cuvée Une', true),
           (w, h, 'c100', 'RIGHT', 'CC0-1.0', 'DOMAINE FICTIF', 'Cuvée Une', false);

  -- ---- who may ------------------------------------------------------------------------------------------------------
  perform test.as_user(1);
  perform test.rec('maker: a signed-in person cannot call it, nor change the producer directly',
    test.error_of(format('select public.correct_wine_producer(%L, %L, %L, %L)', test.uid(1), w, grape, maker)) like '42501:%'
    and test.error_of(format('update public.wines set producer_id = %L where id = %L', maker, w)) like '42501:%');
  perform set_config('cellr.correct_wine', w::text, true);
  perform test.rec('maker: nor with the flag set',
    test.error_of(format('update public.wines set producer_id = %L where id = %L', maker, w)) like '42501:%');
  perform set_config('cellr.correct_wine', '', true);
  perform test.as_anon();
  perform test.rec('maker: nor a visitor',
    test.error_of(format('select public.correct_wine_producer(%L, %L, %L, %L)', test.uid(1), w, grape, maker)) like '42501:%');
  perform test.as_service();
  perform test.rec('maker: somebody of another household, or nobody, finds no such wine',
    test.c_correct(3, w, grape, maker) = '{"result": "not_found"}' and test.c_correct(4, w, grape, maker) = '{"result": "not_found"}'
    and public.correct_wine_producer(null, w, grape, maker) = '{"result": "not_found"}'
    and test.c_correct(1, gen_random_uuid(), grape, maker) = '{"result": "not_found"}');
  -- how the server asks whether this step is there
  perform test.rec('maker: asked about nothing, it answers and changes nothing',
    public.correct_wine_producer(null, null, null, null) = '{"result": "not_found"}');
  perform test.rec('maker: a wine of the shared catalogue is refused', test.c_correct(1, canon, shared, maker) = '{"result": "shared"}');
  perform test.rec('maker: another household''s producer is refused',
    test.error_of(format('select test.c_correct(1, %L, %L, %L)', w, grape, theirs)) = '22023:producer_not_found'
    and test.error_of(format('select test.c_correct(1, %L, %L, null)', w, grape)) = '22023:producer_not_found');

  -- ---- refused, nothing changed -------------------------------------------------------------------------------------
  perform test.rec('maker: somebody else changed it meanwhile', test.c_correct(1, w, shared, maker) = '{"result": "stale"}');
  perform test.su();
  w2 := test.c_wine(h, maker, 'Cuvée une');
  perform test.as_service();
  perform test.rec('maker: the wine is there already under that maker: named, for a merge',
    test.c_correct(1, w, grape, maker) = jsonb_build_object('result', 'conflict', 'wineId', w2));
  perform test.su();
  delete from public.wines where id = w2;
  w2 := test.c_wine(null, shared, 'Cuvée Une');
  perform test.as_service();
  perform test.rec('maker: also when it is one of the shared catalogue',
    test.c_correct(1, w, grape, shared) = jsonb_build_object('result', 'conflict', 'wineId', w2));
  perform test.su();
  delete from public.wines where id = w2;
  -- another household's wine under the shared producer is not mentioned
  w2 := test.c_wine(h2, shared, 'Cuvée Deux');
  insert into private.ai_spend_claims (household_id, vintage_id, kind, expires_at, token)
    values (h, v20, 'profile', now() + interval '4 minutes', gen_random_uuid());
  perform test.as_service();
  perform test.rec('maker: a profile or price is being paid for: refused until it has ended',
    test.c_correct(1, w, grape, maker) = '{"result": "busy"}');
  perform test.su();
  update private.ai_spend_claims set expires_at = clock_timestamp() - interval '1 second' where vintage_id = v20;
  insert into public.community_reviews (tasting_id, user_id, subject_wine_id, vintage_year, score, body, tasted_on)
    values (tasting, test.uid(1), canon, 2019, 8, 'Lovely', '2026-12-01');
  -- a hidden and a removed one beside it, and a hidden one of another wine
  insert into public.tastings (household_id, user_id, vintage_id, score, tasted_at)
    values (h, test.uid(2), v20, 3, now()) returning id into t20;
  insert into public.tastings (household_id, user_id, vintage_id, score, tasted_at)
    values (h, test.uid(2), v2, 4, now()) returning id into t2;
  insert into public.tastings (household_id, user_id, vintage_id, score, tasted_at)
    values (h, test.uid(1), v20, 3, now()) returning id into t20b;
  insert into public.community_reviews (tasting_id, user_id, subject_wine_id, vintage_year, score, body, tasted_on, status, status_reason)
    values (t20, test.uid(2), canon, 2020, 3, 'Words a moderator hid', '2026-12-01', 'hidden', 'reports') returning id into hidden;
  insert into public.community_reviews (tasting_id, user_id, subject_wine_id, vintage_year, score, body, tasted_on, status, status_reason)
    values (t20b, test.uid(1), canon, 2020, 3, 'Words a moderator removed', '2026-12-01', 'removed', 'spam') returning id into removed;
  insert into public.community_reviews (tasting_id, user_id, subject_wine_id, vintage_year, score, body, tasted_on, status, status_reason)
    values (t2, test.uid(2), canon, 2019, 4, 'Of the other wine', '2026-12-01', 'hidden', 'reports') returning id into elsewhere;
  perform test.as_service();
  perform test.rec('maker: a published review rests on it: refused until its author takes it back',
    test.c_correct(2, w, grape, maker) = '{"result": "reviewed"}');
  perform test.su();
  perform test.rec('maker: every refusal left all as it was',
    test.c_maker(w) = grape and test.c_known(v19) = '1 profile 2 prices 1 misses' and test.c_known(v20) = '1 profile 2 prices 1 misses'
    and exists (select 1 from public.wine_links l where l.source_wine_id = w)
    and (select count(*) from public.wine_record_origins o where o.wine_id = w and o.unlinked_at is null) = 2
    and exists (select 1 from public.community_reviews c where c.tasting_id = tasting)
    and (select count(*) from public.community_reviews c where c.id in (hidden, removed) and c.tasting_id in (t20, t20b)) = 2);
  delete from public.community_reviews c where c.tasting_id = tasting;

  -- ---- corrected ----------------------------------------------------------------------------------------------------
  perform test.as_service();
  r := test.c_correct(2, w, grape, maker);
  perform test.su();
  perform test.rec('maker: any member corrects it', r = '{"result": "corrected"}' and test.c_maker(w) = maker);
  perform test.rec('maker: what was looked up for the wrong maker is gone, of every year',
    test.c_known(v19) = '0 profile 0 prices 0 misses' and test.c_known(v20) = '0 profile 0 prices 0 misses');
  perform test.rec('maker: the own value stays, in a row with nothing else in it',
    (select row(i.my_value_cents, i.output, i.model, i.generated_at, i.cache_result, i.after_0100, i.created_at)
              is not distinct from row(2500, null::jsonb, null::text, null::timestamptz, null::text, null::text, '2026-01-02'::timestamptz)
       from public.vintage_insights i where i.vintage_id = v19)
    and not exists (select 1 from public.vintage_insights i where i.vintage_id = v20));
  perform test.rec('maker: the verified link of the old maker''s wine is gone',
    not exists (select 1 from public.wine_links l where l.source_wine_id = w));
  perform test.rec('maker: a record of the old maker is unlinked and kept; one that names the new maker stays',
    (select string_agg(o.external_id || ' ' || (o.unlinked_at is null) || ' ' || coalesce(o.unlinked_by::text, '-'), ', ' order by o.external_id)
       from public.wine_record_origins o where o.wine_id = w) = 'RIGHT true -, WRONG false ' || test.uid(2));
  perform test.rec('maker: a hidden and a removed review are detached, with their words and the moderator''s decision',
    (select string_agg(concat_ws(' | ', c.status, c.status_reason, c.body, coalesce(c.tasting_id::text, 'detached')), ', ' order by c.status)
       from public.community_reviews c where c.id in (hidden, removed))
      = 'hidden | reports | Words a moderator hid | detached, removed | spam | Words a moderator removed | detached');
  perform test.rec('maker: so neither can be published again',
    test.error_of(format('select public.admin_moderate_community_review(%L, ''restore'', ''test'', ''test'')', hidden))
      = '22023:this review''s tasting is gone or changed: it cannot be published again'
    and test.error_of(format('select public.admin_moderate_community_review(%L, ''restore'', ''test'', ''test'')', removed))
      = '22023:this review''s tasting is gone or changed: it cannot be published again');
  perform test.rec('maker: a hidden review of another wine stays with its tasting',
    exists (select 1 from public.community_reviews c where c.id = elsewhere and c.tasting_id = t2 and c.status = 'hidden'));
  perform test.rec('maker: bottles, years with their alcohol, tastings, wishes and favourites stay with the same wine',
    exists (select 1 from public.bottles b where b.id = bottle and b.vintage_id = v19)
    and (select count(*) from public.wine_vintages y where y.wine_id = w and y.abv = 13.5) = 2
    and exists (select 1 from public.tastings t where t.id = tasting and t.vintage_id = v19 and t.score = 8)
    and exists (select 1 from public.wishlist_items x where x.wine_id = w and x.note = 'again')
    and exists (select 1 from public.favorites f where f.wine_id = w)
    and (select x.name || ' ' || x.region from public.wines x where x.id = w) = 'Cuvée Une Alsace');
  perform test.rec('maker: another wine of the old maker keeps its maker and all that was looked up',
    test.c_maker(other) = grape and test.c_known(v2) = '1 profile 2 prices 1 misses'
    and (select p.name from public.producers p where p.id = grape) = 'Gewurztraminer');

  -- ---- again, and to the shared catalogue's producer ------------------------------------------------------------------
  perform test.c_looked_up(h, v20, null);
  perform test.as_service();
  r := test.c_correct(2, w, grape, maker);
  perform test.su();
  perform test.rec('maker: sent once more after a lost answer: the same answer, and nothing is cleared',
    r = '{"result": "corrected"}' and test.c_known(v20) = '1 profile 2 prices 1 misses');
  perform test.as_service();
  r := test.c_correct(1, other, grape, shared);
  perform test.su();
  perform test.rec('maker: a wine of the household may hang under a producer of the shared catalogue, and stays its own',
    r = '{"result": "corrected"}' and test.c_maker(other) = shared
    and (select x.status = 'provisional' and x.owner_household_id = h from public.wines x where x.id = other)
    and test.c_maker(w2) = shared and test.c_maker(canon) = shared);

  -- ---- the guard ------------------------------------------------------------------------------------------------------
  perform test.rec('guard: without a flag nobody changes a producer, and the flag is gone after a correction',
    test.error_of(format('update public.wines set producer_id = %L where id = %L', grape, w)) = '23000:producer_id is immutable');
  perform set_config('cellr.correct_wine', other::text, true);
  perform test.rec('guard: a flag for another wine opens nothing',
    test.error_of(format('update public.wines set producer_id = %L where id = %L', grape, w)) = '23000:producer_id is immutable');
  perform set_config('cellr.correct_wine', canon::text, true);
  perform test.rec('guard: nor does it for a wine of the shared catalogue',
    test.error_of(format('update public.wines set producer_id = %L where id = %L', test.c_producer(null, 'Autre Maison'), canon))
      = '23000:producer_id is immutable');
  perform set_config('cellr.correct_wine', w::text, true);
  perform test.rec('guard: nor to another household''s producer',
    -- 0074's check (catalog_scope) comes before the guard (wines_immutable): triggers go in the order of their names
    test.error_of(format('update public.wines set producer_id = %L where id = %L', theirs, w)) = '23514:catalog_scope_mismatch');
  perform test.rec('guard: status and origin stay fixed, whatever is set',
    test.error_of(format('update public.wines set status = ''canonical'' where id = %L', w)) = '23000:status is immutable'
    and test.error_of(format('update public.wines set origin = ''verified'' where id = %L', w)) = '23000:origin is immutable');
  perform set_config('cellr.correct_wine', other::text, true);
  perform test.rec('guard: so does the owner, also under a shared producer, where 0074''s check has nothing against it',
    test.error_of(format('update public.wines set owner_household_id = %L where id = %L', h2, w)) = '23514:catalog_scope_mismatch'
    and test.error_of(format('update public.wines set owner_household_id = %L where id = %L', h2, other))
      = '23000:owner_household_id is immutable');
  perform set_config('cellr.correct_wine', '', true);
  perform set_config('cellr.reassign_wine', w::text, true);
  perform test.rec('guard: the admin''s own way is as narrow as it was: never from a household''s producer to a shared one',
    test.error_of(format('update public.wines set producer_id = %L where id = %L', shared, w)) = '23000:producer_id is immutable');
  perform set_config('cellr.reassign_wine', '', true);

  -- ---- somebody whose account is being deleted ----------------------------------------------------------------------------
  insert into private.account_deletions (user_id) values (test.uid(2));
  perform test.as_service();
  perform test.rec('maker: not by somebody whose account is being deleted, and still by another member',
    test.error_of(format('select test.c_correct(2, %L, %L, %L)', w, maker, grape)) = 'P0001:account_deleting'
    and test.c_correct(1, w, maker, grape) = '{"result": "corrected"}');
  perform test.su();
end $$;

rollback;
