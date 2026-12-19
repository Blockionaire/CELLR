begin;
do $$
declare h1 uuid; h2 uuid; p1 uuid; p2 uuid; w1 uuid; w2 uuid; v1 uuid; v2 uuid; b uuid;
        cp uuid; cw uuid; cv uuid;
begin
  perform test.mk_users(1);
  perform test.as_user(1);
  h1 := public.create_household('One');
  h2 := public.create_household('Two');
  insert into public.producers(name,owner_household_id) values ('One', h1) returning id into p1;
  insert into public.producers(name,owner_household_id) values ('Two', h2) returning id into p2;
  insert into public.wines(producer_id,name,wine_type,owner_household_id) values (p1,'A','red',h1) returning id into w1;
  insert into public.wines(producer_id,name,wine_type,owner_household_id) values (p2,'B','red',h2) returning id into w2;
  insert into public.wine_vintages(wine_id,year) values (w1,2018) returning id into v1;
  insert into public.wine_vintages(wine_id,year) values (w2,2020) returning id into v2;
  insert into public.bottles(household_id,vintage_id) values (h1,v1) returning id into b;

  perform test.rec('a member of both households keeps producer ownership separate',
    test.denied(format('insert into public.wines(producer_id,name,wine_type,owner_household_id) values (%L,''C'',''red'',%L)',p2,h1)));
  perform test.rec('a vintage keeps its parent', test.denied(format('update public.wine_vintages set wine_id=%L where id=%L',w2,v1)));
  perform test.rec('bottles check household on insert and update',
    test.denied(format('insert into public.bottles(household_id,vintage_id) values (%L,%L)',h1,v2))
    and test.denied(format('update public.bottles set vintage_id=%L where id=%L',v2,b)));
  perform test.rec('tastings keep their own vintage scope',
    test.denied(format('insert into public.tastings(household_id,vintage_id,score) values (%L,%L,8)',h1,v2)));
  perform test.rec('wishes keep their own wine scope',
    test.denied(format('insert into public.wishlist_items(household_id,wine_id) values (%L,%L)',h1,w2)));
  perform test.rec('insights keep their own vintage scope',
    test.denied(format('insert into public.vintage_insights(household_id,vintage_id) values (%L,%L)',h1,v2)));
  perform test.rec('valuations keep their own vintage scope',
    test.denied(format('insert into public.vintage_valuations(household_id,vintage_id,low_cents,high_cents,currency)
                        values (%L,%L,100,200,''EUR'')',h1,v2)));

  perform test.as_service();
  insert into public.producers(name,status,origin) values ('Shared','canonical','verified') returning id into cp;
  insert into public.wines(producer_id,name,wine_type,status,origin) values (cp,'Shared','red','canonical','verified') returning id into cw;
  insert into public.wine_vintages(wine_id,year) values (cw,2020) returning id into cv;
  perform test.rec('a shared wine needs a shared producer', test.denied(format(
    'insert into public.wines(producer_id,name,wine_type,status,origin) values (%L,''D'',''red'',''canonical'',''verified'')',p1)));
  insert into public.wine_links(source_wine_id,canonical_wine_id) values (w2,cw);
  perform test.as_user(1);
  insert into public.wines(producer_id,name,wine_type,owner_household_id) values (cp,'Another','red',h1);
  update public.bottles set vintage_id=cv where id=b;
  perform test.rec('the shared vintage is available', (select vintage_id=cv from public.bottles where id=b));

  -- Rehearse the upgrade with a verified link and an exact year.
  perform test.su();
  alter table public.bottles disable trigger catalog_scope;
  update public.bottles set vintage_id=v2, notes='Keep' where id=b;
  alter table public.bottles enable trigger catalog_scope;
  perform set_config('test.bottle', b::text, true);
  perform set_config('test.target', cv::text, true);
end $$;
\ir ../migrations/20261223000073_household_catalog_links.sql
select test.rec('the upgrade preserves the bottle and restores its exact shared vintage',
  (select notes='Keep' and vintage_id=current_setting('test.target')::uuid from public.bottles
    where id=current_setting('test.bottle')::uuid));
rollback;
