begin;
-- 0075 drops the one-off repair once 0074 has run.
select test.rec('the catalogue repair is gone after the release',
  to_regprocedure('private.repair_catalog_scope()') is null);
-- Rehearse it by replaying 0074 in this transaction (every statement there can run again; rolled back below).
\ir ../migrations/20261224000074_household_catalog_links.sql
do $$
declare h1 uuid; h2 uuid; p1 uuid; p2 uuid; w1 uuid; w2 uuid; v1 uuid; v2 uuid; b uuid;
        cp uuid; cw uuid; cv uuid; w3 uuid; w4 uuid; v4 uuid; wish uuid; t uuid; ins uuid;
        t2 uuid; review uuid; cand uuid;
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
  -- Profiles and valuations are written by the server (20261229000079): the scope holds for it too.
  perform test.as_service();
  perform test.rec('valuations keep their own vintage scope, also when the server writes them',
    test.error_of(format('insert into public.vintage_valuations(household_id,vintage_id,low_cents,high_cents,currency)
                          values (%L,%L,100,200,''EUR'')',h1,v2)) like '23514:%catalog_scope_mismatch%');
  perform test.rec('...and so do profiles',
    test.error_of(format('insert into public.vintage_insights(household_id,vintage_id,output,model,generated_at)
                          values (%L,%L,''{}''::jsonb,''m'',now())',h1,v2)) like '23514:%catalog_scope_mismatch%');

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

  -- Rehearse the upgrade's repair (0074) on references made before the triggers existed.
  perform test.su();
  alter table public.bottles disable trigger catalog_scope;
  alter table public.wines disable trigger catalog_scope;
  alter table public.wishlist_items disable trigger catalog_scope;
  update public.bottles set vintage_id=v2, notes='Keep' where id=b;
  insert into public.wines(producer_id,name,wine_type,owner_household_id) values (p2,'Linked','red',h1) returning id into w3;
  insert into public.wine_links(source_wine_id,canonical_wine_id) values (w3,cw);
  insert into public.wishlist_items(household_id,wine_id) values (h1,w2) returning id into wish;
  -- what deletes when a reference moves: catalogue evidence of a wine, a published review of a tasting
  insert into public.catalog_candidates(identity_key,producer_norm,name_norm,producer,name,wine_type)
    values ('test|linked|red|','test','linked','Test','Linked','red') returning id into cand;
  insert into public.catalog_evidence(candidate_id,household_id,user_id,wine_id,source,producer_text,name_text)
    values (cand,h1,test.uid(1),w3,'manual','Two','Linked');
  alter table public.tastings disable trigger catalog_scope;
  insert into public.tastings(household_id,vintage_id,user_id,score) values (h1,v2,test.uid(1),8) returning id into t2;
  alter table public.tastings enable trigger catalog_scope;
  alter table public.community_reviews disable trigger community_reviews_open;
  insert into public.community_reviews(tasting_id,user_id,subject_wine_id,vintage_year,score,tasted_on)
    values (t2,test.uid(1),cw,2020,8,date_trunc('month',now())::date) returning id into review;
  alter table public.community_reviews enable trigger community_reviews_open;
  alter table public.bottles enable trigger catalog_scope;
  alter table public.wines enable trigger catalog_scope;
  alter table public.wishlist_items enable trigger catalog_scope;

  perform private.repair_catalog_scope();
  perform test.rec('a verified link and an exact year restore the shared vintage, the bottle otherwise untouched',
    (select notes='Keep' and household_id=h1 and vintage_id=cv from public.bottles where id=b));
  perform test.rec('a household wine takes the producer of the wine it is verified to be',
    (select producer_id=cp and owner_household_id=h1 and name='Linked' from public.wines where id=w3));
  perform test.rec('a wish takes the shared wine its wine is verified to be',
    (select wine_id=cw and household_id=h1 from public.wishlist_items where id=wish));
  perform test.rec('no row is deleted: the wine keeps its catalogue evidence',
    (select count(*)=1 from public.catalog_evidence where wine_id=w3));
  perform test.rec('...and the repaired tasting keeps its published review',
    (select vintage_id=cv from public.tastings where id=t2)
    and (select tasting_id=t2 and status='published' from public.community_reviews where id=review));
  perform test.rec('...and both triggers are on again',
    (select bool_and(tgenabled='O') from pg_trigger
      where tgname in ('wines_catalog_forget','tastings_community_review','wines_immutable',
                       'wishlist_items_wine_immutable','vintage_insights_vintage_immutable')));

  -- Without a verified link nothing is guessed: the upgrade stops and changes nothing.
  insert into public.wines(producer_id,name,wine_type,owner_household_id) values (p2,'Unlinked','red',h2) returning id into w4;
  insert into public.wine_vintages(wine_id,year) values (w4,2019) returning id into v4;
  alter table public.tastings disable trigger catalog_scope;
  insert into public.tastings(household_id,vintage_id,user_id,score,note) values (h1,v4,test.uid(1),8,'Mine')
    returning id into t;
  alter table public.tastings enable trigger catalog_scope;
  perform test.rec('an unverifiable reference stops the upgrade with a clear message',
    test.error_of('select private.repair_catalog_scope()') like '%0074: 1 references in tastings need owner review%');
  perform test.rec('...and keeps the row exactly as it was',
    (select vintage_id=v4 and note='Mine' and score=8 from public.tastings where id=t));
  delete from public.tastings where id=t;

  -- A repair that would make two records one stops the upgrade too.
  insert into public.vintage_insights(household_id,vintage_id) values (h1,cv);
  alter table public.vintage_insights disable trigger catalog_scope;
  insert into public.vintage_insights(household_id,vintage_id) values (h1,v2) returning id into ins;
  alter table public.vintage_insights enable trigger catalog_scope;
  perform test.rec('a repair that would combine two records stops the upgrade',
    test.error_of('select private.repair_catalog_scope()') like '%0074: catalogue repair would combine records%');
  perform test.rec('...and both records stay',
    (select count(*)=2 from public.vintage_insights where household_id=h1)
    and (select vintage_id=v2 from public.vintage_insights where id=ins));
  perform test.rec('nobody but the migration can run the repair',
    not has_function_privilege('authenticated','private.repair_catalog_scope()','execute')
    and not has_function_privilege('service_role','private.repair_catalog_scope()','execute'));
end $$;
rollback;
