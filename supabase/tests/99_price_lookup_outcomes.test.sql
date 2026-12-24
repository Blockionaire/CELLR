-- Migration 0090: what a price lookup without a price leaves behind (public.valuation_misses, written by
-- public.record_valuation_miss) and the daily counts (private.price_lookup_counts, public.count_price_lookup).
begin;

create function test.miss_forbidden(q text) returns boolean language plpgsql as $$
begin
  execute q;
  return false;
exception when insufficient_privilege then return true;
end $$;
create function test.miss_count() returns bigint language sql security definer as $$
  select count(*) from public.valuation_misses
$$;
create function test.price_counts() returns text language sql security definer as $$
  select string_agg(concat_ws(' ', outcome, reason, vintage_given, lookups, searches, sources), '; '
                    order by outcome, reason, vintage_given)
    from private.price_lookup_counts where day = (now() at time zone 'utc')::date
$$;
create function test.price_count_columns() returns text language sql security definer as $$
  select string_agg(attname, ',' order by attname) from pg_attribute
   where attrelid = 'private.price_lookup_counts'::regclass and attnum > 0 and not attisdropped
$$;
grant execute on all functions in schema test to public;

do $$
declare
  h1 uuid; h2 uuid; p uuid; a uuid; b uuid; canon uuid; va uuid; va16 uuid; vb uuid; cv uuid; cv14 uuid; n int;
  q1 constant text := repeat('a', 64);
  q2 constant text := repeat('b', 64);
  other constant jsonb := '{"cents": 1800, "currency": "EUR", "fromYear": 2018, "toYear": 2020, "sources": []}';
  miss text; counted text;
begin
  perform test.mk_users(3);
  perform test.as_user(1); h1 := public.create_household('Home');
  perform test.as_user(3); h2 := public.create_household('Elsewhere');
  perform test.su();
  insert into public.household_members (household_id, user_id, role) values (h1, test.uid(2), 'member');
  -- household 1 entered one wine twice; and there is a catalogue wine
  insert into public.producers (name, country_code, status, owner_household_id, origin)
    values ('Eigen Huis', 'ES', 'provisional', h1, 'user_entered') returning id into p;
  insert into public.wines (producer_id, name, wine_type, country_code, status, owner_household_id, origin)
    values (p, 'Wijn A', 'red', 'ES', 'provisional', h1, 'user_entered') returning id into a;
  insert into public.wines (producer_id, name, wine_type, country_code, status, owner_household_id, origin)
    values (p, 'Wijn B', 'red', 'ES', 'provisional', h1, 'user_entered') returning id into b;
  insert into public.wine_vintages (wine_id, year) values (a, 2015) returning id into va;
  insert into public.wine_vintages (wine_id, year) values (a, 2016) returning id into va16;
  insert into public.wine_vintages (wine_id, year) values (b, 2015) returning id into vb;
  insert into public.producers (name, country_code, status, origin) values ('Bodegas Miss', 'ES', 'canonical', 'verified')
    returning id into p;
  insert into public.wines (producer_id, name, wine_type, country_code, status, origin)
    values (p, 'Reserva', 'red', 'ES', 'canonical', 'verified') returning id into canon;
  insert into public.wine_vintages (wine_id, year) values (canon, 2015) returning id into cv;
  insert into public.bottles (household_id, vintage_id) values (h1, va), (h1, va16), (h1, vb);

  -- ---- who may --------------------------------------------------------------------------------------------------------
  miss := format('select public.record_valuation_miss(%L, %L, %L, %L, null)', test.uid(1), h1, va, q1);
  counted := 'select public.count_price_lookup(''none'', ''no_source'', true, 1, 0)';
  perform test.as_user(1);
  perform test.rec('price miss: a signed-in person writes none, not by the functions and not in the tables',
    test.miss_forbidden(miss) and test.miss_forbidden(counted)
    and test.miss_forbidden(format('insert into public.valuation_misses (household_id, vintage_id, question) values (%L, %L, %L)', h1, va, q1))
    and test.miss_forbidden('update public.valuation_misses set looked_up_at = now()')
    and test.miss_forbidden('delete from public.valuation_misses')
    and test.miss_forbidden('insert into private.price_lookup_counts (day, outcome, reason, vintage_given) values (now(), ''none'', ''-'', true)'));
  perform test.rec('price counts: nor reads them', test.miss_forbidden('select 1 from private.price_lookup_counts'));
  perform test.as_anon();
  perform test.rec('price miss: a visitor does nothing with either',
    test.miss_forbidden(miss) and test.miss_forbidden(counted)
    and test.miss_forbidden('select 1 from public.valuation_misses')
    and test.miss_forbidden('select 1 from private.price_lookup_counts'));
  perform test.as_service();
  perform test.rec('price counts: the service role reaches them only through the function',
    test.miss_forbidden('select 1 from private.price_lookup_counts')
    and test.miss_forbidden('delete from private.price_lookup_counts'));

  -- ---- for whom -------------------------------------------------------------------------------------------------------
  perform test.rec('price miss: someone of another household is refused, and so is nobody at all',
    test.error_of(format('select public.record_valuation_miss(%L, %L, %L, %L, null)', test.uid(3), h1, va, q1)) = '42501:not_a_member'
    and test.error_of(format('select public.record_valuation_miss(null, %L, %L, %L, null)', h1, va, q1)) = '42501:not_a_member');
  perform test.rec('price miss: another household''s own wine is not found',
    test.error_of(format('select public.record_valuation_miss(%L, %L, %L, %L, null)', test.uid(3), h2, va, q1)) = 'P0001:not_found');
  perform test.rec('price miss: nor may the table itself name one',
    test.error_of(format('insert into public.valuation_misses (household_id, vintage_id, question) values (%L, %L, %L)', h2, va, q1)) = '23514:catalog_scope_mismatch');
  perform test.rec('price miss: without a fingerprint, or with something else in it, it is refused',
    test.denied(format('select public.record_valuation_miss(%L, %L, %L, null, null)', test.uid(1), h1, va))
    and test.denied(format('select public.record_valuation_miss(%L, %L, %L, ''Wijn A 2015'', null)', test.uid(1), h1, va)));
  perform test.rec('price miss: the other vintages are one object, and not a large one',
    test.denied(format('select public.record_valuation_miss(%L, %L, %L, %L, ''[1]'')', test.uid(1), h1, va, q1))
    and test.denied(format('select public.record_valuation_miss(%L, %L, %L, %L, %L)', test.uid(1), h1, va, q1,
      (select jsonb_object_agg(i, md5(i::text)) from generate_series(1, 1000) i))));
  perform test.rec('price miss: no refusal left anything behind', test.miss_count() = 0);

  -- ---- one per household and vintage ------------------------------------------------------------------------------------
  perform public.record_valuation_miss(test.uid(1), h1, va, q1, other);
  update public.valuation_misses set looked_up_at = now() - interval '20 days';
  perform public.record_valuation_miss(test.uid(2), h1, va, q2);
  perform public.record_valuation_miss(test.uid(1), h1, va16, q1, other);
  perform public.record_valuation_miss(test.uid(1), h1, cv, q1);
  perform public.record_valuation_miss(test.uid(3), h2, cv, q1);
  perform test.as_user(2);
  perform test.rec('price miss: a newer one takes the place of the older, whole',
    test.count_of(format('select 1 from public.valuation_misses where vintage_id = %L and question = %L
                           and other_vintages is null and looked_up_at = now()', va, q2)) = 1);
  perform test.rec('price miss: every member reads the household''s, nobody another''s',
    test.count_of('select 1 from public.valuation_misses') = 3);
  perform test.as_user(3);
  perform test.rec('price miss: also of a shared wine each household has its own',
    test.count_of('select 1 from public.valuation_misses') = 1);
  perform test.su();
  perform test.rec('price miss: it is no value and no profile',
    test.count_of('select 1 from public.vintage_valuations') = 0 and test.count_of('select 1 from public.vintage_insights') = 0);

  -- ---- it never holds up a merge or a deletion, and never ends up at another wine ------------------------------------------
  perform test.as_service();
  n := public.merge_wines_as_user(test.uid(1), a, b);
  perform test.su();
  perform test.rec('price miss: wines merge as before, and the extra''s misses go with it',
    n = 2 and test.count_of(format('select 1 from public.wines where id = %L', a)) = 0
    and test.count_of(format('select 1 from public.valuation_misses where household_id = %L', h1)) = 1
    and test.count_of(format('select 1 from public.valuation_misses m join public.wine_vintages v on v.id = m.vintage_id where v.wine_id = %L', b)) = 0);
  perform test.as_service();
  perform public.record_valuation_miss(test.uid(1), h1, vb, q1);
  perform public.merge_wines_as_user(test.uid(1), b, canon);
  perform test.su();
  perform test.rec('price miss: into the catalogue wine too, which keeps the miss it had',
    test.count_of(format('select 1 from public.valuation_misses where household_id = %L', h1)) = 1
    and test.count_of(format('select 1 from public.valuation_misses where household_id = %L and vintage_id = %L and question = %L', h1, cv, q1)) = 1);
  -- A year is corrected by giving the bottles the other vintage: a vintage with bottles keeps its year (0030). The miss
  -- stays with the vintage it is about.
  insert into public.wine_vintages (wine_id, year) values (canon, 2014) returning id into cv14;
  perform test.as_service();
  perform test.rec('price miss: the year of a vintage with bottles cannot change under it',
    public.admin_vintage_update(cv, 2013, null, 'typo', test.uid(1)) = 'in_use');
  perform test.su();
  update public.bottles set vintage_id = cv14 where vintage_id = cv;
  perform test.rec('price miss: bottles given another year leave it behind, and are not held up by it',
    test.miss_count() = 2 and test.count_of(format('select 1 from public.valuation_misses where vintage_id = %L', cv14)) = 0);
  delete from public.households where id = h2;
  perform test.rec('price miss: a deleted household leaves none behind',
    test.count_of(format('select 1 from public.valuation_misses where household_id = %L', h2)) = 0 and test.miss_count() = 1);
  delete from public.bottles where vintage_id = cv;
  delete from public.wine_vintages where id = cv;
  perform test.rec('price miss: nor does a deleted vintage', test.miss_count() = 0);

  -- ---- the counts ---------------------------------------------------------------------------------------------------------
  perform test.as_service();
  perform public.count_price_lookup('value', null, true, 3, 2);
  perform public.count_price_lookup('value', null, true, 2, 1);
  perform public.count_price_lookup('none', 'other_size', false, 4, 1);
  perform public.count_price_lookup('failed', 'timeout', true, null, -5);
  perform public.count_price_lookup('failed', 'no_search', true, 2, 0);
  perform public.count_price_lookup('none', 'no_source', true, 1000000, 1000000);
  perform test.rec('price counts: added up per day, outcome, reason and vintage given, each lookup within reason',
    test.price_counts() = 'failed no_search t 1 2 0; failed timeout t 1 0 0; none no_source t 1 50 50; none other_size f 1 4 1; value - t 2 5 3');
  perform test.rec('price counts: only the known words',
    test.denied('select public.count_price_lookup(''Wijn A'', null, true, 1, 1)')
    and test.denied('select public.count_price_lookup(''none'', ''https://shop.example'', true, 1, 1)')
    and test.denied('select public.count_price_lookup(''none'', ''no_source'', null, 1, 1)'));
  perform test.rec('price counts: no wine, person or household is in them',
    test.price_count_columns() = 'day,lookups,outcome,reason,searches,sources,vintage_given');
end $$;
rollback;
