-- Direct-client hardening, step (c): CLOSE cross-household catalogue references. Apply after 0071-0073
-- (docs/MIGRATIONS.md, "0070-0075"). The live app needs none of this; if it aborts, the release is complete except
-- for this step and 0075, and it can be retried once the reported rows are resolved with the owner.
--
-- Catalogue references belong to the row's household or to the shared catalogue.
-- Producer and wine ownership is immutable (0003, 0030). Keep vintage parentage
-- immutable too: merges already move the dependent rows, never the vintage.
-- Every statement here can run again (a retry, or the tests rehearsing the repair).
create or replace function private.check_catalog_scope() returns trigger
  language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'wines' then
    if exists (select from public.producers p where p.id = new.producer_id
                and (p.owner_household_id is null or p.owner_household_id = new.owner_household_id) for key share) then
      return new;
    end if;
  elsif tg_table_name = 'wishlist_items' then
    if exists (select from public.wines w where w.id = new.wine_id
                and (w.owner_household_id is null or w.owner_household_id = new.household_id) for key share) then
      return new;
    end if;
  else
    if exists (select from public.wine_vintages v join public.wines w on w.id = v.wine_id
                where v.id = new.vintage_id
                  and (w.owner_household_id is null or w.owner_household_id = new.household_id) for key share) then
      return new;
    end if;
  end if;
  raise exception 'catalog_scope_mismatch' using errcode = '23514';
end $$;
revoke all on function private.check_catalog_scope() from public, anon, authenticated, service_role;

-- Scan and repair existing references, then install the triggers, in one statement: the graph is held still from
-- the scan through installation, also in a runner that does not wrap the file in a transaction.
-- A verified wine_links entry (0030: one per household wine) and the existing
-- vintage of the same year (one per wine, NV included) are the only automatic
-- replacements. Never infer identity from display text, copy private attributes,
-- change household ownership, combine two records or delete a row: anything else
-- aborts the migration, unchanged, for the owner to review.
-- No row is deleted: the two triggers that delete when a reference moves are off during their repair step:
-- wines_catalog_forget (0024, drops a wine's catalogue evidence when its producer changes) and
-- tastings_community_review (0052, releases a tasting's published review when its vintage changes).
-- wines_catalog_search stays on: it only refreshes the derived search row of the wine.
-- Waiting for the locks is bounded: busy tables abort the step cleanly, to be retried.
-- 0075 drops this function once it has run.
create or replace function private.repair_catalog_scope() returns void
  language plpgsql set search_path = '' as $$
declare
  rel text;
  changes bigint;
begin
  perform set_config('lock_timeout', '5s', true);
  lock table public.producers, public.wines, public.wine_links, public.wine_vintages,
    public.bottles, public.tastings, public.wishlist_items, public.vintage_insights,
    public.vintage_valuations in share row exclusive mode;

  if exists (select from public.wines w join public.producers p on p.id = w.producer_id
              where p.owner_household_id is not null
                and p.owner_household_id is distinct from w.owner_household_id) then
    alter table public.wines disable trigger wines_immutable;
    alter table public.wines disable trigger wines_catalog_forget;
    update public.wines w set producer_id = c.producer_id
      from public.producers p, public.wine_links l
      join public.wines c on c.id = l.canonical_wine_id and c.status = 'canonical'
      join public.producers cp on cp.id = c.producer_id and cp.status = 'canonical'
     where w.producer_id = p.id and l.source_wine_id = w.id and p.owner_household_id is not null
       and p.owner_household_id is distinct from w.owner_household_id;
    get diagnostics changes = row_count;
    raise notice 'Repaired % wine producer references', changes;
    alter table public.wines enable trigger wines_immutable;
    alter table public.wines enable trigger wines_catalog_forget;
    if exists (select from public.wines w join public.producers p on p.id = w.producer_id
                where p.owner_household_id is not null
                  and p.owner_household_id is distinct from w.owner_household_id) then
      raise exception '0074: producer reference needs owner review. Verify the catalogue link before retrying.';
    end if;
  end if;

  if exists (select from public.wishlist_items i join public.wines w on w.id = i.wine_id
              where w.owner_household_id <> i.household_id) then
    alter table public.wishlist_items disable trigger wishlist_items_wine_immutable;
    update public.wishlist_items i set wine_id = c.id
      from public.wines w join public.wine_links l on l.source_wine_id = w.id
      join public.wines c on c.id = l.canonical_wine_id and c.status = 'canonical'
     where i.wine_id = w.id and w.owner_household_id <> i.household_id;
    get diagnostics changes = row_count;
    raise notice 'Repaired % wish references', changes;
    alter table public.wishlist_items enable trigger wishlist_items_wine_immutable;
    if exists (select from public.wishlist_items i join public.wines w on w.id = i.wine_id
                where w.owner_household_id <> i.household_id) then
      raise exception '0074: wish reference needs owner review. Verify the catalogue link before retrying.';
    end if;
  end if;

  foreach rel in array array['bottles', 'tastings', 'vintage_insights', 'vintage_valuations'] loop
    if rel = 'vintage_insights' then
      alter table public.vintage_insights disable trigger vintage_insights_vintage_immutable;
    elsif rel = 'tastings' then
      alter table public.tastings disable trigger tastings_community_review;
    end if;
    execute format('update public.%I i set vintage_id = target.id
      from public.wine_vintages v join public.wines w on w.id = v.wine_id
      join public.wine_links l on l.source_wine_id = w.id
      join public.wines c on c.id = l.canonical_wine_id and c.status = ''canonical''
      join public.wine_vintages target on target.wine_id = c.id and target.year is not distinct from v.year
     where i.vintage_id = v.id and w.owner_household_id <> i.household_id', rel);
    get diagnostics changes = row_count;
    if changes > 0 then raise notice 'Repaired % vintage references in %', changes, rel; end if;
    if rel = 'vintage_insights' then
      alter table public.vintage_insights enable trigger vintage_insights_vintage_immutable;
    elsif rel = 'tastings' then
      alter table public.tastings enable trigger tastings_community_review;
    end if;
    execute format('select count(*) from public.%I i join public.wine_vintages v on v.id = i.vintage_id
                     join public.wines w on w.id = v.wine_id where w.owner_household_id <> i.household_id', rel)
       into changes;
    if changes > 0 then
      raise exception '0074: % references in % need owner review. Verify catalogue links and matching years before retrying.', changes, rel;
    end if;
    execute format('create or replace trigger catalog_scope before insert or update of household_id, vintage_id
                    on public.%I for each row execute function private.check_catalog_scope()', rel);
  end loop;

  create or replace trigger catalog_scope before insert or update of owner_household_id, producer_id on public.wines
    for each row execute function private.check_catalog_scope();
  create or replace trigger catalog_scope before insert or update of household_id, wine_id on public.wishlist_items
    for each row execute function private.check_catalog_scope();
  create or replace trigger vintage_parent before update of wine_id on public.wine_vintages
    for each row execute function private.forbid_change('wine_id');
exception when unique_violation then
  raise exception '0074: catalogue repair would combine records. Resolve duplicates with the owner before retrying.';
end $$;
revoke all on function private.repair_catalog_scope() from public, anon, authenticated, service_role;

select private.repair_catalog_scope();

-- Apply the same predicates at the sharing boundary, including the decimal score of 0025.

create or replace function public.friend_ratings(p_friend uuid)
  returns table (tasting_id uuid, producer text, wine text, year smallint, wine_type text, region text,
                 country_code text, score numeric, descriptors text[], note text, tasted_at timestamptz)
  language sql stable security definer set search_path = '' as $$
  select t.id, pr.name, w.name, v.year, w.wine_type::text, w.region, w.country_code,
         t.score, t.descriptors, t.note, t.tasted_at
    from public.tastings t
    join public.wine_vintages v on v.id = t.vintage_id
    join public.wines w on w.id = v.wine_id and (w.owner_household_id is null or w.owner_household_id = t.household_id)
    join public.producers pr on pr.id = w.producer_id and (pr.owner_household_id is null or pr.owner_household_id = w.owner_household_id)
   where t.user_id = p_friend
     and private.can_see(auth.uid(), p_friend, 'ratings')
   order by t.tasted_at desc
   limit 500;
$$;

create or replace function public.friend_taste(p_friend uuid) returns jsonb
  language sql stable security definer set search_path = '' as $$
  with mine as (
    select t.score, t.descriptors, w.wine_type::text as type, w.region, w.country_code,
           pr.name as producer, w.name as wine, v.year, i.output -> 'structure' as structure
      from public.tastings t
      join public.wine_vintages v on v.id = t.vintage_id
      join public.wines w on w.id = v.wine_id and (w.owner_household_id is null or w.owner_household_id = t.household_id)
      join public.producers pr on pr.id = w.producer_id and (pr.owner_household_id is null or pr.owner_household_id = w.owner_household_id)
      left join public.vintage_insights i on i.household_id = t.household_id and i.vintage_id = t.vintage_id
     where t.user_id = p_friend and private.can_see(auth.uid(), p_friend, 'taste')
  ), scored as (select * from mine where score is not null)
  select case when not private.can_see(auth.uid(), p_friend, 'taste') then null else jsonb_build_object(
    'tastings', (select count(*) from mine),
    'average', (select round(avg(score)::numeric / 2, 1) from scored),
    'byType', coalesce((select jsonb_agg(jsonb_build_object('type', type, 'count', n, 'average', a) order by n desc)
                          from (select type, count(*) n, round(avg(score)::numeric / 2, 1) a from mine group by type) x), '[]'),
    'regions', coalesce((select jsonb_agg(jsonb_build_object('region', region, 'count', n, 'average', a) order by a desc nulls last, n desc)
                           from (select region, count(*) n, round(avg(score)::numeric / 2, 1) a from mine
                                  where region is not null group by region order by n desc limit 6) x), '[]'),
    'words', coalesce((select jsonb_agg(jsonb_build_object('word', d, 'count', n) order by n desc)
                         from (select d, count(*) n from mine, unnest(descriptors) d group by d order by n desc limit 10) x), '[]'),
    -- how the wines they rated well (4 stars or more) tend to feel, from the wines' profiles
    'structure', (select jsonb_build_object(
        'body', round(avg((structure ->> 'body')::numeric), 1),
        'tannin', round(avg((structure ->> 'tannin')::numeric), 1),
        'sweetness', round(avg((structure ->> 'sweetness')::numeric), 1),
        'acidity', round(avg((structure ->> 'acidity')::numeric), 1))
      from scored where score >= 8 and jsonb_typeof(structure) = 'object'),
    'favourites', coalesce((select jsonb_agg(jsonb_build_object('producer', producer, 'wine', wine, 'year', year, 'type', type, 'stars', round(s::numeric / 2, 1)) order by s desc)
                              from (select producer, wine, year, type, max(score) s from scored
                                     group by producer, wine, year, type order by max(score) desc limit 5) x), '[]')
  ) end;
$$;

create or replace function public.friend_cellar(p_friend uuid)
  returns table (producer text, wine text, year smallint, wine_type text, region text, country_code text,
                 bottles bigint, places text[])
  language sql stable security definer set search_path = '' as $$
  select pr.name, w.name, v.year, w.wine_type::text, w.region, w.country_code, count(*),
         array_remove(array_agg(distinct l.label), null)
    from public.bottles b
    join public.wine_vintages v on v.id = b.vintage_id
    join public.wines w on w.id = v.wine_id and (w.owner_household_id is null or w.owner_household_id = b.household_id)
    join public.producers pr on pr.id = w.producer_id and (pr.owner_household_id is null or pr.owner_household_id = w.owner_household_id)
    left join public.cellar_locations l on l.id = b.location_id
   where b.household_id = private.cellar_of(p_friend)
     and b.status = 'in_cellar'
     and private.can_see(auth.uid(), p_friend, 'cellar')
   group by pr.name, w.name, v.year, w.wine_type, w.region, w.country_code
   order by count(*) desc, pr.name, w.name
   limit 1000;
$$;

create or replace function public.friend_racks(p_friend uuid) returns jsonb
  language sql stable security definer set search_path = '' as $$
  select case when not private.can_see(auth.uid(), p_friend, 'cellar') then null else coalesce((
    select jsonb_agg(jsonb_build_object(
             'label', l.label, 'kind', l.kind, 'rows', l.grid_rows, 'cols', l.grid_cols,
             'bottles', coalesce((select jsonb_agg(jsonb_build_object(
                                    'row', b.loc_row, 'col', b.loc_col, 'type', w.wine_type,
                                    'producer', pr.name, 'wine', w.name, 'year', v.year))
                                    from public.bottles b
                                    join public.wine_vintages v on v.id = b.vintage_id
                                    join public.wines w on w.id = v.wine_id and (w.owner_household_id is null or w.owner_household_id = b.household_id)
                                    join public.producers pr on pr.id = w.producer_id and (pr.owner_household_id is null or pr.owner_household_id = w.owner_household_id)
                                   where b.location_id = l.id and b.status = 'in_cellar'), '[]'))
             order by l.sort_order, l.label)
      from public.cellar_locations l
     where l.household_id = private.cellar_of(p_friend)), '[]') end;
$$;

create or replace function public.recommend_wine(p_friend uuid, p_vintage uuid, p_note text default null) returns uuid
  language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); r record; new_id uuid;
begin
  if uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if p_friend is null or not private.are_friends(uid, p_friend) then raise exception 'not_found'; end if;
  select pr.name as producer, w.name as wine, v.year, w.wine_type, w.region, w.country_code into r
    from public.wine_vintages v
    join public.wines w on w.id = v.wine_id
    join public.producers pr on pr.id = w.producer_id and (pr.owner_household_id is null or pr.owner_household_id = w.owner_household_id)
   where v.id = p_vintage
     and (w.owner_household_id is null or w.owner_household_id = any (private.my_household_ids()));
  if not found then raise exception 'not_found'; end if;
  if not private.consume_rate_limit(uid, 'recommend_wine', 40, interval '1 hour') then
    raise exception 'rate_limited' using errcode = '54000';
  end if;
  insert into public.wine_recommendations
    (sender, recipient, producer, wine, year, wine_type, region, country_code, note)
  values (uid, p_friend, r.producer, r.wine, r.year, r.wine_type, r.region, r.country_code,
          nullif(left(btrim(coalesce(p_note, '')), 500), ''))
  returning id into new_id;
  return new_id;
end $$;

create or replace function public.bottle_photo_invite(p_household_id uuid)
  returns table (wine_id uuid, vintage_id uuid, producer text, name text, wine_type text, year int)
  language sql stable security definer set search_path = '' as $$
  with h as (
    select p_household_id as id where p_household_id = any (private.my_household_ids())
      and not exists (select 1 from public.profiles p where p.id = auth.uid()
                        and p.bottle_photo_invite_dismissed_at > now() - interval '30 days')
  ),
  owned as (
    -- the wines in this household's cellar, the most recently added first (at most 100 are looked at)
    select v.wine_id, max(b.created_at) as added from public.bottles b
      join public.wine_vintages v on v.id = b.vintage_id
      join h on h.id = b.household_id
     where b.status = 'in_cellar'
     group by v.wine_id
     order by max(b.created_at) desc
     limit 100
  ),
  st as (select * from public.bottle_photo_status((select array_agg(o.wine_id) from owned o)))
  select o.wine_id,
         (select b.vintage_id from public.bottles b join public.wine_vintages v on v.id = b.vintage_id
           where b.household_id = p_household_id and v.wine_id = o.wine_id and b.status = 'in_cellar'
           order by b.created_at desc limit 1),
         p.name, w.name, w.wine_type::text,
         (select v.year::int from public.bottles b join public.wine_vintages v on v.id = b.vintage_id
           where b.household_id = p_household_id and v.wine_id = o.wine_id and b.status = 'in_cellar'
           order by b.created_at desc limit 1)
    from owned o
    join st on st.wine_id = o.wine_id and st.status = 'eligible' and st.points = 0
    join public.wines w on w.id = o.wine_id and (w.owner_household_id is null or w.owner_household_id = p_household_id)
    join public.producers p on p.id = w.producer_id and (p.owner_household_id is null or p.owner_household_id = w.owner_household_id)
   order by o.added desc
   limit 1
$$;

create or replace function public.submit_bottle_photos(p_vintage_id uuid, p_photos jsonb, p_consent boolean)
  returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  v record;
  hid uuid;
  canon uuid;
  k uuid;
  sid uuid;
  ph jsonb;
  n int;
  i int := 0;
  earned int := 0;
  reward constant int := 10;
  with_role int;
begin
  if me is null then raise exception 'not_found'; end if;
  if p_consent is not true then raise exception 'consent_required' using errcode = '22023'; end if;
  if p_photos is null or jsonb_typeof(p_photos) <> 'array' then raise exception 'bad_photos' using errcode = '22023'; end if;
  n := jsonb_array_length(p_photos);
  if n < 1 or n > 3 then raise exception 'bad_photos' using errcode = '22023'; end if;
  for ph in select * from jsonb_array_elements(p_photos) loop
    if coalesce(ph->>'path', '') not like me::text || '/%'
       or not exists (select 1 from storage.objects o where o.bucket_id = 'bottle-submissions' and o.name = ph->>'path')
       or (select count(*) from jsonb_array_elements(p_photos) x where x->>'path' = ph->>'path') > 1 then
      raise exception 'bad_path' using errcode = '22023';
    end if;
  end loop;

  -- roles: given for every photo or for none; a contribution with roles has exactly one front and no role twice
  select count(*) into with_role from jsonb_array_elements(p_photos) x where x->>'role' is not null;
  if with_role > 0 then
    if with_role <> n
       or exists (select 1 from jsonb_array_elements(p_photos) x where x->>'role' not in ('front', 'back', 'extra'))
       or (select count(distinct x->>'role') from jsonb_array_elements(p_photos) x) <> n
       or (select count(*) from jsonb_array_elements(p_photos) x where x->>'role' = 'front') <> 1 then
      raise exception 'bad_roles' using errcode = '22023';
    end if;
  end if;
  -- content: a hash is well-formed, and never twice in one contribution
  if exists (select 1 from jsonb_array_elements(p_photos) x
              where x->>'sha256' is not null and x->>'sha256' !~ '^[0-9a-f]{64}$') then
    raise exception 'bad_photos' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(p_photos) x where x->>'sha256' is not null
              group by x->>'sha256' having count(*) > 1) then
    raise exception 'duplicate_photo';
  end if;

  select b.household_id into hid from public.bottles b
   where b.vintage_id = p_vintage_id and b.household_id = any (private.my_household_ids())
     and b.status in ('in_cellar', 'opened')
   order by (b.status = 'in_cellar') desc, b.created_at desc limit 1;
  if hid is null then raise exception 'not_found'; end if;
  select wv.id as vintage_id, wv.year, w.id as wine_id, w.name, w.wine_type, w.status, p.name as producer
    into v
    from public.wine_vintages wv join public.wines w on w.id = wv.wine_id and (w.owner_household_id is null or w.owner_household_id = hid) join public.producers p on p.id = w.producer_id and (p.owner_household_id is null or p.owner_household_id = w.owner_household_id)
   where wv.id = p_vintage_id;
  if not found then raise exception 'not_found'; end if;

  -- one active contribution per person and wine (any vintage): two requests at once wait for each other here
  k := private.bottle_photo_key(v.wine_id);
  perform pg_advisory_xact_lock(hashtextextended('bottle_photo:' || me::text || ':' || k::text, 0));
  if exists (select 1 from private.my_bottle_photo_keys(me) m
              where (m.key = k or m.canonical_wine_id = k) and m.status in ('pending', 'approved', 'used')) then
    raise exception 'already_contributed';
  end if;

  -- the very bytes of the sender's own rejected contribution for this wine: they would be rejected again
  if exists (
    select 1 from public.bottle_photo_images im
      join public.bottle_photo_submissions s on s.id = im.submission_id
     where s.user_id = me and s.status = 'rejected'
       and im.content_sha256 in (select x->>'sha256' from jsonb_array_elements(p_photos) x
                                  where x->>'sha256' is not null)
       and (coalesce(private.bottle_photo_key(s.source_wine_id), s.canonical_wine_id) = k
            or s.canonical_wine_id = k)) then
    raise exception 'photo_rejected_before';
  end if;

  if (select count(*) from public.bottle_photo_submissions s
       where s.user_id = me and s.created_at > now() - interval '24 hours') >= 20 then
    raise exception 'rate_limited' using errcode = '54000';
  end if;
  canon := case when v.status = 'canonical' then v.wine_id end;

  insert into public.bottle_photo_submissions
    (user_id, household_id, source_wine_id, source_vintage_id, canonical_wine_id, producer_text, wine_text, wine_type,
     year, photo_path, width, height, consent_granted_at)
  values (me, hid, v.wine_id, v.vintage_id, canon, left(v.producer, 120), left(v.name, 160), v.wine_type, v.year,
          p_photos->0->>'path', (p_photos->0->>'width')::int, (p_photos->0->>'height')::int, now())
  returning id into sid;
  for ph in select * from jsonb_array_elements(p_photos) loop
    i := i + 1;
    insert into public.bottle_photo_images (submission_id, position, photo_path, width, height, role, content_sha256)
    values (sid, i, ph->>'path', (ph->>'width')::int, (ph->>'height')::int, ph->>'role', ph->>'sha256');
  end loop;

  -- The reward: once per person and wine identity. A reward already in the ledger for any wine of this identity (a
  -- household wine rewarded before it was verifiably linked to this catalogue wine, or the other way round) counts.
  -- Checked under the identity lock above, so two requests at once (via either wine) cannot both be paid.
  if private.bottle_photo_reward(me, k) = 0 then
    insert into public.account_points (user_id, reason, ref_id, points, submission_id)
    values (me, 'bottle_photo', coalesce(canon, v.wine_id), reward, sid)
    on conflict on constraint account_points_once do nothing;
    if found then
      earned := reward;
      update public.bottle_photo_submissions set reward_points = reward, reward_granted_at = now() where id = sid;
    end if;
  end if;
  return jsonb_build_object('id', sid, 'points', earned);
end $$;
