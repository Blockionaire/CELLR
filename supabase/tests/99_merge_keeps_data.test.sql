begin;
-- Merging two wines keeps what the household knows (20270115000096): one check at least for every table that points at a
-- wine or a vintage. What was there before (bottles, tastings, wishes, stars, who may) is in 95_merge_wines and
-- 99_account_avatar_and_wish_merge; two people at once in scripts/db-avatar-and-merge-concurrency.sh.
create function test.m_wine(h uuid, name text) returns uuid language plpgsql security definer as $$
declare p uuid; w uuid;
begin
  insert into public.producers (name, country_code, status, owner_household_id, origin)
    values ('Domaine ' || name, 'FR', case when h is null then 'canonical' else 'provisional' end::public.catalog_status, h,
            case when h is null then 'verified' else 'user_entered' end::public.provenance_source) returning id into p;
  insert into public.wines (producer_id, name, wine_type, country_code, status, owner_household_id, origin)
    values (p, name, 'red', 'FR', case when h is null then 'canonical' else 'provisional' end::public.catalog_status, h,
            case when h is null then 'verified' else 'user_entered' end::public.provenance_source) returning id into w;
  return w;
end $$;
create function test.m_year(w uuid, y int, a numeric default null) returns uuid language plpgsql security definer as $$
declare v uuid; begin
  insert into public.wine_vintages (wine_id, year, abv) values (w, y, a) returning id into v; return v;
end $$;
create function test.m_grapes(w uuid) returns text language sql security definer as $$
  select coalesce(string_agg(g.name || ' ' || coalesce(wg.pct::text, '?'), ', ' order by g.name), 'none')
    from public.wine_grapes wg join public.grapes g on g.id = wg.grape_id where wg.wine_id = w $$;
create function test.m_grape(w uuid, g text, share numeric) returns void language plpgsql security definer as $$
begin
  insert into public.grapes (name, normalized_name, color) values (g, private.normalize_text(g), 'red') on conflict do nothing;
  insert into public.wine_grapes (wine_id, grape_id, pct) select w, id, share from public.grapes where name = g;
end $$;
create function test.m_value(h uuid, v uuid, low int, at timestamptz) returns void language sql security definer as $$
  insert into public.vintage_valuations (household_id, vintage_id, low_cents, high_cents, currency, basis, sources, model, valued_at)
  values (h, v, low, low + 100, 'EUR', 'pages of ' || low, jsonb_build_array(jsonb_build_object('name', 'Shop ' || low, 'url', 'https://example.test/' || low)), 'm', at) $$;
create function test.m_values(h uuid, v uuid) returns text language sql security definer as $$
  select coalesce(string_agg(low_cents || '@' || to_char(valued_at at time zone 'UTC', 'YYYY-MM') || ':' || (sources->0->>'name'), ', ' order by valued_at), 'none')
    from public.vintage_valuations where household_id = h and vintage_id = v $$;
create function test.m_insight(h uuid, v uuid) returns text language sql security definer as $$
  select coalesce((select coalesce(my_value_cents::text, '-') || '|' || coalesce(output->>'who', '-') || '|' || coalesce(model, '-') || '|' || coalesce(cache_result, '-')
                     from public.vintage_insights where household_id = h and vintage_id = v), 'none') $$;
-- by the server, for user n
create function test.m_merge(n int, a uuid, b uuid) returns int language plpgsql as $$
declare moved int; begin
  perform test.as_service();
  moved := public.merge_wines_as_user(test.uid(n), a, b);
  perform test.su();
  return moved;
end $$;
-- the same, answering how it was refused; '' when it was not
create function test.m_refused(n int, a uuid, b uuid) returns text language plpgsql as $$
declare said text; begin
  perform test.as_service();
  said := test.error_of(format('select public.merge_wines_as_user(%L, %L, %L)', test.uid(n), a, b));
  perform test.su();
  return said;
end $$;
-- a photo user n sent of wine w, `age` days ago; reviewed as catalogue wine c when it is no longer pending
create sequence test.m_photos;
create function test.m_photo(n int, h uuid, w uuid, s text default 'pending', c uuid default null, age int default 1)
  returns uuid language plpgsql security definer as $$
declare id uuid; begin
  insert into public.bottle_photo_submissions (user_id, household_id, source_wine_id, canonical_wine_id, producer_text, wine_text, wine_type,
    photo_path, width, height, consent_granted_at, status, reviewed_at, created_at)
    values (test.uid(n), h, w, c, 'Domaine', 'Photo', 'red', test.uid(n) || '/p' || nextval('test.m_photos') || '.jpg', 1200, 1600, now(), s,
            case when s <> 'pending' then now() end, now() - make_interval(days => age))
    returning bottle_photo_submissions.id into id;
  return id;
end $$;
create function test.m_vintage(w uuid, y int) returns uuid language sql security definer as $$
  select id from public.wine_vintages where wine_id = w and year is not distinct from y $$;

do $$
declare h uuid; h2 uuid; code text; canon uuid; a uuid; b uuid; c uuid; va uuid; vb uuid; v uuid; cv uuid; s uuid; s2 uuid; art uuid;
        t uuid; img uuid; pair record; cand uuid; seen text; expected text;
begin
  perform test.mk_users(3);
  perform test.as_user(1); h := public.create_household('One'); code := public.create_invite(h);
  perform test.as_user(2); perform public.join_household(code);
  perform test.as_user(3); h2 := public.create_household('Two');
  perform test.su();
  canon := test.m_wine(null, 'Shared');

  -- ---- no table is forgotten ---------------------------------------------------------------------------------------
  -- Every foreign key to a wine or a vintage. A new one fails here until somebody decided what a merge does with it: add
  -- it to the list in 20270115000096 (or its successor), to a check below, and here.
  select string_agg(x, ' ' order by x) into seen from (
    select distinct k.conrelid::regclass::text || '.' || att.attname as x
      from pg_constraint k cross join lateral unnest(k.conkey) as n(num)
      join pg_attribute att on att.attrelid = k.conrelid and att.attnum = n.num
     where k.contype = 'f' and k.confrelid in ('public.wines'::regclass, 'public.wine_vintages'::regclass)) q;
  select string_agg(x, ' ' order by x) into expected from (
    select unnest(array[
      'bottle_images.text_wine_id', 'bottle_photo_submissions.canonical_wine_id', 'bottle_photo_submissions.source_vintage_id',
      'bottle_photo_submissions.source_wine_id', 'bottles.vintage_id', 'catalog_candidates.canonical_wine_id',
      'catalog_evidence.wine_id', 'catalog_labels.vintage_id', 'catalog_labels.wine_id', 'catalog_record_links.wine_id',
      'catalog_scan_reads.proposed_wine_id', 'catalog_scan_signals.wine_id', 'community_reviews.subject_wine_id',
      'drink_notices.vintage_id', 'favorites.wine_id', 'private.ai_spend_claims.vintage_id',
      'private.catalog_search_entries.wine_id', 'private.shared_profile_claims.vintage_id', 'shared_wine_profiles.vintage_id',
      'tastings.vintage_id', 'valuation_misses.vintage_id', 'vintage_insights.vintage_id', 'vintage_valuations.vintage_id',
      'wine_aliases.wine_id', 'wine_bottle_art.vintage_id', 'wine_bottle_art.wine_id', 'wine_grapes.wine_id',
      'wine_links.canonical_wine_id', 'wine_links.source_wine_id', 'wine_record_origins.wine_id', 'wine_sources.wine_id',
      'wine_vintages.wine_id', 'wishlist_items.wine_id']) as x) q;
  perform test.rec('merge keeps: every table that points at a wine or a vintage has been decided about', seen = expected);
  if seen is distinct from expected then raise notice 'found: %', seen; end if;

  -- ---- grapes ------------------------------------------------------------------------------------------------------
  a := test.m_wine(h, 'Grapes A'); b := test.m_wine(h, 'Grapes B');
  perform test.m_grape(a, 'Testgrape One', 60); perform test.m_grape(a, 'Testgrape Two', null);
  perform test.m_merge(1, a, b);
  perform test.rec('merge keeps grapes: a wine without any gets those of the wine that goes, with their shares',
    test.m_grapes(b) = 'Testgrape One 60.00, Testgrape Two ?');
  c := test.m_wine(h, 'Grapes C');
  perform test.m_grape(c, 'Testgrape Three', 100);
  perform test.m_merge(1, b, c);
  perform test.rec('merge keeps grapes: a wine that has grapes keeps its own, never a mix', test.m_grapes(c) = 'Testgrape Three 100.00');
  a := test.m_wine(h, 'Grapes D');
  perform test.m_merge(1, a, c);
  perform test.rec('merge keeps grapes: a wine that goes without grapes takes none away', test.m_grapes(c) = 'Testgrape Three 100.00');
  perform test.m_merge(1, c, canon);
  perform test.rec('merge keeps grapes: a household never fills in the shared catalogue', test.m_grapes(canon) = 'none');

  -- ---- alcohol -----------------------------------------------------------------------------------------------------
  a := test.m_wine(h, 'Abv A'); b := test.m_wine(h, 'Abv B');
  perform test.m_year(a, 2015, 13.5); perform test.m_year(a, 2016, 14); perform test.m_year(a, 2017, 12);
  perform test.m_year(b, 2016); perform test.m_year(b, 2017, 12.5);
  perform test.m_merge(1, a, b);
  perform test.rec('merge keeps alcohol: of a year that is new, of one that had none, and never over one that has it',
    (select string_agg(year || ':' || abv, ' ' order by year) from public.wine_vintages where wine_id = b) = '2015:13.50 2016:14.00 2017:12.50');
  perform test.m_merge(1, b, canon);
  perform test.rec('merge keeps alcohol: a household''s never goes to the shared catalogue',
    (select count(*) from public.wine_vintages where wine_id = canon) = 3
    and (select count(*) from public.wine_vintages where wine_id = canon and abv is not null) = 0);

  -- ---- prices looked up ---------------------------------------------------------------------------------------------
  a := test.m_wine(h, 'Price A'); b := test.m_wine(h, 'Price B');
  va := test.m_year(a, 2015); vb := test.m_year(b, 2015); v := test.m_year(a, null);
  perform test.m_value(h, va, 1000, '2026-01-10'); perform test.m_value(h, va, 1200, '2026-05-10');
  perform test.m_value(h, vb, 1100, '2026-03-10'); perform test.m_value(h, v, 900, '2026-02-10');
  perform test.m_merge(1, a, b);
  perform test.rec('merge keeps prices: one history of both, each with its own date and pages',
    test.m_values(h, vb) = '1000@2026-01:Shop 1000, 1100@2026-03:Shop 1100, 1200@2026-05:Shop 1200');
  perform test.rec('merge keeps prices: of a year only the wine that goes had (here without a year), at that year',
    test.m_values(h, test.m_vintage(b, null)) = '900@2026-02:Shop 900');
  perform test.rec('merge keeps prices: none is lost or doubled', (select count(*) from public.vintage_valuations where household_id = h) = 4);
  perform test.m_value(h2, test.m_year(canon, 1999), 7700, '2026-01-10');
  perform test.m_merge(1, b, canon);
  perform test.rec('merge keeps prices: into the shared catalogue they stay the household''s own',
    test.m_values(h, test.m_vintage(canon, 2015)) like '1000@%1100@%1200@%'
    and (select count(*) from public.vintage_valuations where household_id = h2) = 1
    and test.m_values(h2, test.m_vintage(canon, 2015)) = 'none');
  perform test.as_user(3);
  perform test.rec('merge keeps prices: another household sees none of them', (select count(*) from public.vintage_valuations) = 1);
  perform test.su();

  -- ---- the own value and the profile -------------------------------------------------------------------------------
  a := test.m_wine(h, 'Own A'); b := test.m_wine(h, 'Own B');
  for i in 1..5 loop perform test.m_year(a, 2010 + i); perform test.m_year(b, 2010 + i); end loop;
  insert into public.vintage_insights (household_id, vintage_id, my_value_cents, output, model, cache_result) values
    (h, test.m_vintage(a, 2011), 4500, null, null, null),            -- the extra's own value, a profile on the other
    (h, test.m_vintage(b, 2011), null, '{"who":"B"}', 'mb', 'miss'),
    (h, test.m_vintage(a, 2012), null, '{"who":"A"}', 'ma', 'hit'),  -- the other way round
    (h, test.m_vintage(b, 2012), 9900, null, null, null),
    (h, test.m_vintage(a, 2013), 100, '{"who":"A"}', 'ma', null),    -- both have both
    (h, test.m_vintage(b, 2013), 200, '{"who":"B"}', 'mb', null),
    (h, test.m_vintage(a, 2014), 300, '{"who":"A"}', 'ma', null),    -- only the extra
    (h, test.m_vintage(b, 2015), 0, null, null, null),               -- worth nothing, said on purpose
    (h, test.m_vintage(a, 2015), 700, null, null, null);
  perform test.m_merge(2, a, b);
  perform test.rec('merge keeps values: the extra''s own value, next to a profile the other wine has', test.m_insight(h, test.m_vintage(b, 2011)) = '4500|B|mb|miss');
  perform test.rec('merge keeps values: the extra''s profile, next to an own value the other wine has', test.m_insight(h, test.m_vintage(b, 2012)) = '9900|A|ma|hit');
  perform test.rec('merge keeps values: where both have both, the wine that stays keeps its own', test.m_insight(h, test.m_vintage(b, 2013)) = '200|B|mb|-');
  perform test.rec('merge keeps values: of a year only the extra had something about', test.m_insight(h, test.m_vintage(b, 2014)) = '300|A|ma|-');
  perform test.rec('merge keeps values: an own value of nothing is a value too', test.m_insight(h, test.m_vintage(b, 2015)) = '0|-|-|-');
  perform test.rec('merge keeps values: one row for each year', (select count(*) from public.vintage_insights where household_id = h) = 5);

  -- ---- a wish's highest price -----------------------------------------------------------------------------------------
  a := test.m_wine(h, 'Wish A'); b := test.m_wine(h, 'Wish B');
  insert into public.wishlist_items (household_id, wine_id, year, note, max_price_cents, added_by) values
    (h, a, 2018, 'same', 2500, test.uid(1)), (h, b, 2018, 'same', null, test.uid(2)),
    (h, a, 2019, null, 2600, test.uid(1)),   (h, b, 2019, 'theirs', 3000, test.uid(2)),
    (h, a, null, null, 2700, test.uid(1)),   (h, b, null, null, null, test.uid(2)),
    (h, a, 2020, 'mine', 2800, test.uid(1));
  perform test.m_merge(1, a, b);
  perform test.rec('merge keeps wishes: the highest price goes to the wish that stays when it has none, never over its own',
    (select string_agg(coalesce(year::text, 'any') || ':' || max_price_cents, ' ' order by year nulls first) from public.wishlist_items where wine_id = b)
      = 'any:2700 2018:2500 2019:3000 2020:2800');
  perform test.rec('merge keeps wishes: their notes and who added them stay as they were',
    (select string_agg(coalesce(note, '-') || right(added_by::text, 1), ' ' order by year nulls first) from public.wishlist_items where wine_id = b)
      = '-2 same2 theirs2 mine1');

  -- ---- reminders ---------------------------------------------------------------------------------------------------
  a := test.m_wine(h, 'Told A'); b := test.m_wine(h, 'Told B');
  va := test.m_year(a, 2015); vb := test.m_year(b, 2015);
  insert into public.drink_notices (user_id, vintage_id, kind, sent_at) values
    (test.uid(1), va, 'peak', '2026-01-15'), (test.uid(1), vb, 'peak', '2026-02-15'), (test.uid(2), va, 'ending', '2026-03-15'),
    (test.uid(3), va, 'peak', '2026-01-15');   -- somebody who is no longer in the household
  perform test.m_merge(1, a, b);
  perform test.rec('merge keeps reminders: a member who was told is not told again; what was known stays; nobody else''s comes along',
    (select string_agg(right(user_id::text, 1) || kind || to_char(sent_at at time zone 'UTC', 'MM'), ' ' order by user_id, kind) from public.drink_notices where vintage_id = vb)
      = '1peak02 2ending03');

  -- ---- photos sent for the picture library --------------------------------------------------------------------------
  a := test.m_wine(h, 'Photo A'); b := test.m_wine(h, 'Photo B');
  va := test.m_year(a, 2015);
  insert into public.bottle_photo_submissions (user_id, household_id, source_wine_id, source_vintage_id, producer_text, wine_text,
    wine_type, year, photo_path, width, height, consent_granted_at, status, reward_points, reward_granted_at)
    values (test.uid(1), h, a, va, 'Domaine', 'Photo A', 'red', 2015, test.uid(1) || '/m1.jpg', 1200, 1600, now(), 'pending', 10, now()) returning id into s;
  insert into public.account_points (user_id, reason, ref_id, points, submission_id) values (test.uid(1), 'bottle_photo', a, 10, s);
  perform test.m_merge(1, a, b);
  perform test.rec('merge keeps photos sent: with the wine that stays and its year, as its sender wrote it down',
    exists (select 1 from public.bottle_photo_submissions x where x.id = s and x.source_wine_id = b
              and x.source_vintage_id = test.m_vintage(b, 2015) and x.canonical_wine_id is null and x.wine_text = 'Photo A' and x.status = 'pending'));
  perform test.as_user(1);
  perform test.rec('merge keeps photos sent: the sender sees it there and can take it back',
    (select submission_id = s and withdrawable and points = 10 from public.bottle_photo_active(array[b])));
  perform test.as_user(2);
  perform test.rec('merge keeps photos sent: another member is told nothing about it', (select count(*) from public.bottle_photo_active(array[b])) = 0);
  perform test.su();
  perform test.rec('merge keeps photos sent: the ledger of points is not rewritten',
    (select count(*) from public.account_points where submission_id = s and ref_id = a and points = 10) = 1);
  perform test.m_merge(1, b, canon);
  perform test.rec('merge keeps photos sent: into the shared catalogue it is a photo of that wine, for a reviewer to judge',
    exists (select 1 from public.bottle_photo_submissions x where x.id = s and x.source_wine_id = canon and x.canonical_wine_id = canon and x.status = 'pending'));
  c := test.m_wine(null, 'Shared too'); a := test.m_wine(h, 'Photo C'); b := test.m_wine(h, 'Photo D');
  s2 := test.m_photo(2, h, a, 'approved', c);
  perform test.m_merge(1, a, b);
  perform test.rec('merge keeps photos sent: the catalogue wine a reviewer chose is never changed',
    (select source_wine_id = b and canonical_wine_id = c and status = 'approved' from public.bottle_photo_submissions where id = s2));

  -- ---- two photos of one person never under one wine -----------------------------------------------------------------
  for pair in select * from (values ('pending', 'used', 1, 2), ('pending', 'used', 2, 1), ('used', 'pending', 1, 2), ('used', 'pending', 2, 1),
                                    ('pending', 'pending', 2, 1), ('approved', 'pending', 2, 1)) as k(mine, theirs, mine_age, theirs_age) loop
    a := test.m_wine(h, 'Twice A ' || nextval('test.m_photos')); b := test.m_wine(h, 'Twice B ' || nextval('test.m_photos'));
    s := test.m_photo(1, h, a, pair.mine, null, pair.mine_age); s2 := test.m_photo(1, h, b, pair.theirs, null, pair.theirs_age);
    perform test.rec(format('merge refused: one person sent a photo of both (%s on the one that goes, %s on the other, %s first)', pair.mine, pair.theirs,
        case when pair.mine_age > pair.theirs_age then pair.mine else pair.theirs end),
      test.m_refused(1, a, b) = 'P0001:merge_photos_twice'
      and (select source_wine_id from public.bottle_photo_submissions where id = s) = a
      and (select source_wine_id from public.bottle_photo_submissions where id = s2) = b);
    perform test.as_user(1);
    perform test.rec('merge refused: both are still in their sender''s reach',
      (select count(*) from public.bottle_photo_active(array[a, b]) x where x.submission_id in (s, s2)) = 2);
    perform test.as_service();
    perform public.withdraw_bottle_photos_as_user(test.uid(1), case when pair.mine = 'used' then s2 else s end);
    perform test.su();
    code := test.m_refused(1, a, b);
    perform test.rec('merge: once one of the two is taken back it goes on, and the other stays with the wine',
      code = ''
      and (select source_wine_id from public.bottle_photo_submissions where id in (s, s2)) = b);
  end loop;
  a := test.m_wine(h, 'Two people A'); b := test.m_wine(h, 'Two people B');
  s := test.m_photo(1, h, a); s2 := test.m_photo(2, h, b);
  code := test.m_refused(2, a, b);
  perform test.rec('merge: photos of two different people are no obstacle', code = ''
    and (select count(*) from public.bottle_photo_submissions where id in (s, s2) and source_wine_id = b) = 2);
  a := test.m_wine(h, 'Rejected A'); s := test.m_photo(1, h, a, 'rejected'); s2 := test.m_photo(2, h, a, 'rejected');
  code := test.m_refused(2, a, b);
  perform test.rec('merge: a rejected one is no obstacle beside an active one', code = ''
    and (select count(*) from public.bottle_photo_submissions where source_wine_id = b) = 4);
  a := test.m_wine(h, 'Other sends A'); b := test.m_wine(h, 'Other sends B');
  s := test.m_photo(2, h, a); s2 := test.m_photo(2, h, b);
  perform test.rec('merge refused: also when somebody else merges what the sender sent twice',
    test.m_refused(1, a, b) = 'P0001:merge_photos_twice');
  a := test.m_wine(h, 'Twice before A'); b := test.m_wine(h, 'Twice before B');
  s := test.m_photo(1, h, a); s2 := test.m_photo(1, h, a, 'pending', null, 2);
  perform test.rec('merge refused: two on the wine that goes, from before one was the rule', test.m_refused(1, a, b) = 'P0001:merge_photos_twice');

  -- the identity is what a wine is verified to be: other wines of the household, and of another one, can share it
  a := test.m_wine(h, 'Mapped A'); b := test.m_wine(h, 'Mapped B'); c := test.m_wine(h, 'Mapped C'); s := test.m_photo(1, h, a);
  cv := test.m_wine(null, 'Mapped shared'); t := test.m_wine(h2, 'Mapped elsewhere');
  insert into public.wine_links (source_wine_id, canonical_wine_id, reason) values (b, cv, 'verified'), (c, cv, 'verified'), (t, cv, 'verified');
  s2 := test.m_photo(1, h, c, 'used');
  perform test.rec('merge refused: into a wine verified as the catalogue wine that a third wine with a photo is too',
    test.m_refused(1, a, b) = 'P0001:merge_photos_twice');
  perform test.rec('merge refused: into that catalogue wine itself', test.m_refused(1, a, cv) = 'P0001:merge_photos_twice');
  update public.bottle_photo_submissions set source_wine_id = t, household_id = h2 where id = s2;
  perform test.rec('merge refused: the third wine is in another household', test.m_refused(1, a, b) = 'P0001:merge_photos_twice');
  update public.bottle_photo_submissions set source_wine_id = null, canonical_wine_id = cv where id = s2;
  perform test.rec('merge refused: a photo known only by the catalogue wine it was used for', test.m_refused(1, a, b) = 'P0001:merge_photos_twice');
  update public.bottle_photo_submissions set user_id = test.uid(2), photo_path = test.uid(2) || '/m3.jpg' where id = s2;
  code := test.m_refused(1, a, b);
  perform test.rec('merge: somebody else''s photo of that identity is no obstacle', code = '');

  -- ---- a reviewed photo keeps the identity it was reviewed as ----------------------------------------------------------
  c := test.m_wine(null, 'Reviewed as'); cv := test.m_wine(null, 'Reviewed not as');
  foreach seen in array array['approved', 'used', 'rejected'] loop
    a := test.m_wine(h, 'Reviewed A ' || nextval('test.m_photos')); b := test.m_wine(h, 'Reviewed B ' || nextval('test.m_photos')); s := test.m_photo(2, h, a, seen, c);
    insert into public.wine_links (source_wine_id, canonical_wine_id, reason) values (b, cv, 'verified');
    perform test.rec(format('merge refused: a photo %s as one catalogue wine never comes under another, itself or by a link', seen),
      test.m_refused(1, a, cv) = 'P0001:merge_photo_other_wine' and test.m_refused(1, a, b) = 'P0001:merge_photo_other_wine'
      and (select source_wine_id = a and canonical_wine_id = c from public.bottle_photo_submissions where id = s));
    update public.wine_links set canonical_wine_id = null where source_wine_id = b;
    perform test.rec('merge refused: nor under a wine verified not to be it', test.m_refused(1, a, b) = 'P0001:merge_photo_other_wine');
    code := test.m_refused(1, a, c);
    perform test.rec('merge: into the wine it was reviewed as it goes on', code = ''
      and (select source_wine_id = c and canonical_wine_id = c and status = seen from public.bottle_photo_submissions where id = s));
    delete from public.bottle_photo_submissions where id = s;
  end loop;
  a := test.m_wine(h, 'Linked A'); s := test.m_photo(2, h, a, 'approved');
  insert into public.wine_links (source_wine_id, canonical_wine_id, reason) values (a, c, 'verified');
  perform test.rec('merge refused: a reviewed photo of a wine since verified to be another one', test.m_refused(1, a, cv) = 'P0001:merge_photo_other_wine');
  update public.wine_links set canonical_wine_id = null where source_wine_id = a;
  perform test.rec('merge refused: or verified to be none of the catalogue', test.m_refused(1, a, cv) = 'P0001:merge_photo_other_wine');
  update public.bottle_photo_submissions set status = 'pending', reviewed_at = null where id = s;
  code := test.m_refused(1, a, cv);
  perform test.rec('merge: a photo nobody reviewed yet is left to its reviewer', code = ''
    and (select source_wine_id = cv and canonical_wine_id = cv and status = 'pending' from public.bottle_photo_submissions where id = s));

  -- ---- another member's published review -------------------------------------------------------------------------------
  a := test.m_wine(h, 'Review A'); b := test.m_wine(h, 'Review B'); va := test.m_year(a, 2015);
  insert into public.tastings (household_id, vintage_id, user_id, score) values (h, va, test.uid(2), 8) returning id into t;
  insert into public.community_reviews (tasting_id, user_id, subject_wine_id, vintage_year, score, body, tasted_on)
    values (t, test.uid(2), c, 2015, 8, 'Their own words', '2026-01-01');
  perform test.rec('merge refused: another member''s published review would go, words and all', test.m_refused(1, a, b) = 'P0001:merge_review_of_other'
    and (select body from public.community_reviews where tasting_id = t) = 'Their own words' and (select vintage_id from public.tastings where id = t) = va);
  update public.community_reviews set status = 'hidden' where tasting_id = t;
  code := test.m_refused(1, a, b);
  perform test.rec('merge: one a moderator took down is no obstacle, and stays as the moderator left it', code = ''
    and (select tasting_id is null and status = 'hidden' and body = 'Their own words' from public.community_reviews where user_id = test.uid(2)));
  a := b; b := test.m_wine(h, 'Review C');
  update public.community_reviews set status = 'published', tasting_id = t where user_id = test.uid(2);
  perform test.rec('merge refused: also once it has been published again', test.m_refused(1, a, b) = 'P0001:merge_review_of_other');
  code := test.m_refused(2, a, b);
  perform test.rec('merge: whoever wrote it can merge, as the screen told them', code = '' and not exists (select 1 from public.community_reviews where user_id = test.uid(2)));

  -- ---- an answer that is being paid for ----------------------------------------------------------------------------------
  foreach seen in array array['value', 'profile'] loop
    a := test.m_wine(h, 'Asked A ' || nextval('test.m_photos')); b := test.m_wine(h, 'Asked B ' || nextval('test.m_photos')); va := test.m_year(a, 2015); vb := test.m_year(b, 2015);
    insert into private.ai_spend_claims (household_id, vintage_id, kind, expires_at, token) values
      (h, va, seen, clock_timestamp() + interval '1 minute', gen_random_uuid()), (h, vb, seen, clock_timestamp() + interval '1 minute', gen_random_uuid());
    perform test.rec(format('merge refused: a %s of the wine that goes is being looked up', seen), test.m_refused(1, a, b) = 'P0001:merge_lookup_running'
      and (select count(*) from private.ai_spend_claims where vintage_id in (va, vb)) = 2);
    update private.ai_spend_claims set expires_at = clock_timestamp() - interval '1 second' where vintage_id = va;
    code := test.m_refused(1, a, b);
    perform test.rec('merge: a claim that ran out is no obstacle, nor one of the wine that stays', code = ''
      and (select count(*) from private.ai_spend_claims where vintage_id = vb) = 1);
    delete from private.ai_spend_claims;
  end loop;

  -- ---- lost on purpose ----------------------------------------------------------------------------------------------
  a := test.m_wine(h, 'Gone A'); b := test.m_wine(h, 'Gone B');
  va := test.m_year(a, 2015); vb := test.m_year(b, 2015); cv := test.m_vintage(canon, 2015);
  insert into public.wine_aliases (wine_id, alias) values (a, 'Another name');
  insert into public.wine_links (source_wine_id, canonical_wine_id, reason) values (a, canon, 'verified');
  insert into public.wine_bottle_art (wine_id, path, content_type, width, height) values (a, a || '/x.png', 'image/png', 600, 1600) returning id into art;
  insert into public.catalog_candidates (identity_key, producer_norm, name_norm, producer, name, wine_type)
    values ('domaine gone a|gone a|red|FR', 'domaine gone a', 'gone a', 'Domaine Gone A', 'Gone A', 'red') returning id into cand;
  insert into public.catalog_evidence (candidate_id, household_id, user_id, wine_id, year, source, producer_text, name_text)
    values (cand, h, test.uid(1), a, 2015, 'manual', 'Domaine Gone A', 'Gone A');
  insert into public.valuation_misses (household_id, vintage_id, question) values (h, va, repeat('a', 64));
  insert into private.ai_spend_claims (household_id, vintage_id, kind, expires_at, token) values (h, va, 'value', now() - interval '1 minute', gen_random_uuid());
  insert into public.master_audit (entity_type, entity_id, wine_id, household_id, action) values ('wine', a, a, h, 'update_wine');
  insert into public.bottle_images (household_id, side, original_path, created_by, text_result, text_wine_id)
    values (h, 'front', h || '/m.jpg', test.uid(1), 'hit', a) returning id into img;
  insert into public.tastings (household_id, vintage_id, user_id, score) values (h, va, test.uid(1), 8) returning id into t;
  insert into public.community_reviews (tasting_id, user_id, subject_wine_id, vintage_year, score, tasted_on)
    values (t, test.uid(1), canon, 2015, 8, '2026-01-01');
  perform test.m_merge(1, a, b);
  perform test.rec('merge on purpose: the wait after a price that was not found is about the name that was asked, and ends',
    (select count(*) from public.valuation_misses where household_id = h) = 0);
  perform test.rec('merge on purpose: a claim that ran out goes with the wine, and none is left behind',
    (select count(*) from private.ai_spend_claims where household_id = h) = 0);
  perform test.rec('merge on purpose: another wine never inherits what the extra was verified to be, or was evidence for',
    not exists (select 1 from public.wine_links where source_wine_id in (a, b))
    and not exists (select 1 from public.catalog_evidence where candidate_id = cand)
    and exists (select 1 from public.catalog_candidates where id = cand));
  perform test.rec('merge on purpose: the extra''s other names, own picture and own history go with it',
    not exists (select 1 from public.wine_aliases where wine_id in (a, b)) and not exists (select 1 from public.wine_bottle_art where id = art)
    and not exists (select 1 from public.master_audit where wine_id = a));
  perform test.rec('merge on purpose: a photo stays, without the label reader''s measurement',
    (select text_wine_id is null and text_result = 'hit' from public.bottle_images where id = img));
  perform test.rec('merge on purpose: the tasting moves, and the caller''s own published review gives way',
    (select vintage_id from public.tastings where id = t) = vb and not exists (select 1 from public.community_reviews where user_id = test.uid(1)));

  -- ---- a merge that is refused changes nothing ------------------------------------------------------------------------
  a := test.m_wine(h, 'Refused A'); b := test.m_wine(h, 'Refused B');
  va := test.m_year(a, 2015, 13); vb := test.m_year(b, 2015);
  perform test.m_grape(a, 'Testgrape One', 100); perform test.m_value(h, va, 500, '2026-01-01');
  insert into public.vintage_insights (household_id, vintage_id, my_value_cents) values (h, va, 4500);
  insert into public.wishlist_items (household_id, wine_id, year, note, max_price_cents, added_by)
    values (h, a, 2018, 'mine', 100, test.uid(1)), (h, b, 2018, 'theirs', null, test.uid(2));
  perform test.as_service();
  perform test.rec('merge refused: the notes of two wishes differ, as before',
    test.error_of(format('select public.merge_wines_as_user(%L, %L, %L)', test.uid(1), a, b)) = 'P0001:wish_notes_differ');
  perform test.rec('merge refused: by somebody of another household, as before',
    test.error_of(format('select public.merge_wines_as_user(%L, %L, %L)', test.uid(3), a, b)) like '%not_found%');
  perform test.su();
  perform test.rec('merge refused: both wines are exactly as they were',
    test.m_grapes(a) = 'Testgrape One 100.00' and test.m_grapes(b) = 'none' and test.m_values(h, va) = '500@2026-01:Shop 500'
    and test.m_values(h, vb) = 'none' and test.m_insight(h, va) = '4500|-|-|-' and test.m_insight(h, vb) = 'none'
    and (select abv from public.wine_vintages where id = vb) is null
    and (select max_price_cents from public.wishlist_items where wine_id = b) is null);

  -- ---- who may call it ------------------------------------------------------------------------------------------------
  perform test.rec('merge: still for the server only, with the same signature and settings',
    not has_function_privilege('authenticated', 'public.merge_wines(uuid, uuid)', 'execute')
    and not has_function_privilege('anon', 'public.merge_wines(uuid, uuid)', 'execute')
    and (select count(*) = 1 and bool_and(prosecdef and proconfig = array['search_path=""'] and prorettype = 'int'::regtype)
           from pg_proc where proname = 'merge_wines' and pronamespace = 'public'::regnamespace));
end $$;
rollback;
