-- RLS audit, should-fix list (SEC-2), part 1: fixes that the app live today keeps working with. Nothing here takes
-- away a path that app uses; what does (server-only functions, closed columns) is in 0077 (expand) and 0078 (close),
-- released as docs/MIGRATIONS.md §2b describes.
--
-- 1. catalog_record_scan_outcome counts a reading only while the reader is still a member of its household.
-- 2. A household's source snapshots (wine_record_origins) are no longer readable raw; the credits a page may show
--    come only from wine_origin_notices, which shows a source only while its rights allow display. A record's
--    provenance names a catalogue link only once it is verified.
-- 3. send_friend_request spends its budget before it looks at the person asked for. A recommendation is readable
--    only while sender and recipient are still friends (my_recommendations already showed only those).
-- 4. merge_wines answers "not found" alike for a wine that does not exist and one the caller cannot see, and moves
--    the source records of the caller's own household only.
-- 5. tastings: changing or deleting your own tasting needs your membership of its household now, not only then.
-- 6. drink_notices: a reminder can be marked known only for a vintage the person's households hold bottles of.
-- 7. private.catalog_scan_read_ttl pins its search_path.

-- ---- 1. A scan outcome only from a current member ---------------------------------------------------------------
-- As 20261108000031, with one more condition on the reading: its household is still one of the caller's.
create or replace function public.catalog_record_scan_outcome(p_wine_id uuid, p_year int, p_image_id uuid)
  returns text language plpgsql volatile security definer set search_path = '' as $$
declare
  v_uid     uuid := auth.uid();
  r         public.catalog_scan_reads;
  w         record;
  v_final   jsonb;
  v_changed text[] := '{}';
  v_signal  text;
  v_scan    text[] := '{}';
  v_confirmed jsonb;
  v_fp      text;
  f         text;
  norm_fields constant text[] := array['producer', 'name', 'region'];
begin
  if v_uid is null then raise exception 'sign in first' using errcode = '42501'; end if;
  if not private.catalog_may_count(v_uid) then return 'off'; end if;
  select * into r from public.catalog_scan_reads
   where image_id = p_image_id and user_id = v_uid and outcome_at is null and proposal_kind is not null
     and read_at >= now() - private.catalog_scan_read_ttl()
     and household_id = any (private.my_household_ids())
   for update;
  if not found then return 'none'; end if;

  select x.id, x.name, x.wine_type, coalesce(x.country_code, p.country_code) as country, x.region, x.created_at,
         p.name as producer
    into w
    from public.wines x join public.producers p on p.id = x.producer_id
   where x.id = p_wine_id and (x.status = 'canonical' or x.owner_household_id = r.household_id);
  if not found then return 'none'; end if;
  if not exists (select 1 from public.bottles b join public.wine_vintages v on v.id = b.vintage_id
                  where v.wine_id = w.id and v.year is not distinct from p_year::smallint
                    and b.household_id = r.household_id and b.status <> 'removed'
                    and (b.front_image_id = p_image_id or b.back_image_id = p_image_id)) then
    return 'none';
  end if;

  v_final := private.catalog_identity(w.producer, w.name, w.wine_type::text, w.country, w.region, p_year);
  foreach f in array array['producer', 'name', 'type', 'country', 'region', 'year'] loop
    if r.proposed ? f and (
         (f = any (norm_fields) and private.normalize_text(r.proposed->>f)
                                    is distinct from private.normalize_text(v_final->>f))
         or (not f = any (norm_fields) and (r.proposed->>f) is distinct from (v_final->>f))) then
      v_changed := v_changed || f;
    end if;
  end loop;

  if r.proposal_kind = 'catalog' then
    v_scan := case when 'year' = any (v_changed) then array['year'] else '{}'::text[] end;
    v_changed := array_remove(v_changed, 'year');
  end if;

  v_signal := case
    when cardinality(v_changed) = 0 and (r.proposal_kind = 'ai' or w.id = r.proposed_wine_id) then 'accepted'
    when r.proposal_kind = 'catalog' and w.id <> r.proposed_wine_id and w.created_at < r.read_at then 'different_wine'
    when 'producer' = any (v_changed) and 'name' = any (v_changed) then 'different_wine'
    when cardinality(v_changed) = 0 then 'accepted'
    else 'corrected' end;

  update public.catalog_scan_reads set outcome_at = now() where image_id = r.image_id;

  if r.proposal_kind = 'ai' then
    insert into public.catalog_scan_signals (kind, user_id, signal, changed_fields, source)
    values ('ai', v_uid, v_signal, v_changed, r.source);
    return v_signal;
  end if;

  -- a misread vintage on the same wine: recognition quality only (of the model, or of the phone's OCR), never
  -- catalogue evidence
  if cardinality(v_scan) > 0 and v_signal <> 'different_wine' then
    insert into public.catalog_scan_signals (kind, user_id, signal, changed_fields, source)
    values ('ai', v_uid, 'corrected', v_scan, r.source);
  end if;

  if v_signal = 'accepted' then
    insert into public.catalog_scan_signals (kind, wine_id, household_id, user_id, signal, proposed, source)
    values ('catalog', r.proposed_wine_id, r.household_id, v_uid, 'accepted', r.proposed - 'year', r.source)
    on conflict (wine_id, user_id) where kind = 'catalog' and signal = 'accepted' do update
       set household_id = excluded.household_id, proposed = excluded.proposed, source = excluded.source,
           last_seen_at = now();
  else
    v_confirmed := (select jsonb_object_agg(k, v_final->k) from unnest(v_changed) k where v_final ? k);
    v_fp := md5(case when r.source = 'text' then 'text|' else '' end ||
                v_signal || '|' || array_to_string(v_changed, ',') || '|' || coalesce(v_confirmed::text, ''));
    if exists (select 1 from public.catalog_scan_signals
                where kind = 'catalog' and signal <> 'accepted' and wine_id = r.proposed_wine_id
                  and user_id = v_uid and fingerprint = v_fp) then
      update public.catalog_scan_signals set last_seen_at = now()
       where kind = 'catalog' and signal <> 'accepted' and wine_id = r.proposed_wine_id and user_id = v_uid
         and fingerprint = v_fp;
    elsif (select count(*) from public.catalog_scan_signals
            where kind = 'catalog' and signal <> 'accepted' and wine_id = r.proposed_wine_id
              and user_id = v_uid) < 5 then
      insert into public.catalog_scan_signals (kind, wine_id, household_id, user_id, signal, changed_fields,
                                               proposed, confirmed, fingerprint, status, source)
      values ('catalog', r.proposed_wine_id, r.household_id, v_uid, v_signal, v_changed, r.proposed - 'year',
              v_confirmed, v_fp, 'open', r.source);
    end if;
  end if;
  return v_signal;
end $$;

-- ---- 2. Source snapshots and provenance -------------------------------------------------------------------------
-- The stored snapshot outlives a source's rights on purpose (history), so it must not be readable as it is: the app
-- never read it, and wine_origin_notices (security definer) already shows a source only while its rights allow.
drop policy wine_record_origins_select on public.wine_record_origins;
revoke select on public.wine_record_origins from authenticated;

-- As 20261114000037, except that a catalogue link is named only once an admin verified it (a suggestion or a
-- rejection is the review's own business).
create or replace function public.catalog_record_provenance(p_household_id uuid, p_record uuid) returns jsonb
  language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
           'recordId', e.id, 'externalId', e.external_id, 'sourceUrl', e.source_url,
           'provider', jsonb_build_object('id', pr.id, 'name', pr.name, 'homepage', pr.homepage,
                                          'license', pr.license, 'licenseUrl', pr.license_url,
                                          'attribution', pr.attribution, 'legalNotice', pr.legal_notice,
                                          'modificationNotice', pr.modification_notice,
                                          'rightsStatus', pr.rights_status, 'scope', pr.search_scope),
           'firstRetrievedAt', fr.retrieved_at, 'lastRetrievedAt', lr.retrieved_at,
           'datasetVersion', lr.dataset_version, 'importedUnderLicense', lr.license,
           'modifications', to_jsonb(e.modifications),
           'link', (select jsonb_build_object('wineId', l.wine_id, 'state', l.state)
                      from public.catalog_record_links l where l.record_id = e.id and l.state = 'verified'))
    from public.catalog_external_records e
    join public.catalog_providers pr on pr.id = e.provider_id and pr.search_scope = 'public'
                                     and pr.rights_status = 'verified' and pr.may_display and pr.commercial_use
    left join public.catalog_import_runs fr on fr.id = e.first_run_id
    left join public.catalog_import_runs lr on lr.id = e.last_run_id
   where e.id = p_record and e.status = 'active'
     and p_household_id = any (private.my_household_ids())
$$;

-- ---- 3. A friend request spends its budget first ----------------------------------------------------------------
-- As 20261020000015, with the budget spent before the person asked for is looked up: a caller at the limit learns
-- nothing about whether an id exists. (The refusal of an unknown id still undoes its own spending; 0078 answers it
-- without an error once only the server calls this.)
create or replace function public.send_friend_request(p_user uuid) returns text
  language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); f public.friendships;
begin
  if uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if p_user is null or p_user = uid then raise exception 'not_found'; end if;
  if not private.consume_rate_limit(uid, 'friend_request', 30, interval '1 hour') then
    raise exception 'rate_limited' using errcode = '54000';
  end if;
  if not exists (select 1 from public.profiles where id = p_user) then raise exception 'not_found'; end if;
  select * into f from public.friendships
   where least(requester, addressee) = least(uid, p_user)
     and greatest(requester, addressee) = greatest(uid, p_user)
   for update;
  if not found then
    insert into public.friendships (requester, addressee) values (uid, p_user);
    return 'sent';
  end if;
  if f.status = 'pending' and f.addressee = uid then
    update public.friendships set status = 'accepted', accepted_at = now() where id = f.id;
    return 'accepted';
  end if;
  return 'already';
end $$;

-- A recommendation between people who are no longer friends is no longer read through the table either: the list
-- (my_recommendations) already left those out. Either side can still delete their own.
drop policy wine_recommendations_select on public.wine_recommendations;
create policy wine_recommendations_select on public.wine_recommendations for select to authenticated
  using ((recipient = (select auth.uid()) or sender = (select auth.uid())) and private.are_friends(sender, recipient));

-- ---- 4. merge_wines: one answer for unknown and unseen, and the caller's own household only ---------------------
-- As 20261128000050, except: a wine that does not exist and a wine the caller cannot see both raise not_found
-- (before, the first was not_found and the second not_yours, which told the two apart); not_yours is kept for a wine
-- the caller can see but may not merge. The source records moved are the caller's household's own.
create or replace function public.merge_wines(p_source uuid, p_target uuid) returns int
  language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  mine uuid[];
  src public.wines;
  tgt public.wines;
  hid uuid;
  sv record;
  tv uuid;
  moved int := 0;
  n int;
begin
  if uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if p_source is null or p_target is null or p_source = p_target then
    raise exception 'invalid_merge' using errcode = '22023';
  end if;
  mine := private.my_household_ids();

  -- Only wines the caller may see: the shared catalogue, or their own households'. Anything else is not there.
  select * into src from public.wines
   where id = p_source and (status = 'canonical' or owner_household_id = any (mine));
  select * into tgt from public.wines
   where id = p_target and (status = 'canonical' or owner_household_id = any (mine));
  if src.id is null or tgt.id is null then raise exception 'not_found' using errcode = '22023'; end if;

  -- The extra must be the caller's own household's (so also never the shared catalogue).
  hid := src.owner_household_id;
  if src.status <> 'provisional' or hid is null or not (hid = any (mine)) then
    raise exception 'not_yours' using errcode = '42501';
  end if;
  -- Two private wines of different households cannot be joined.
  if tgt.status = 'provisional' and tgt.owner_household_id is distinct from hid then
    raise exception 'not_yours' using errcode = '42501';
  end if;

  for sv in select id, year from public.wine_vintages where wine_id = p_source loop
    select id into tv from public.wine_vintages where wine_id = p_target and year is not distinct from sv.year;
    if tv is null then
      insert into public.wine_vintages (wine_id, year) values (p_target, sv.year) returning id into tv;
    end if;

    update public.bottles set vintage_id = tv where household_id = hid and vintage_id = sv.id;
    get diagnostics n = row_count;
    moved := moved + n;

    update public.tastings set vintage_id = tv where household_id = hid and vintage_id = sv.id;

    -- The profile and the household's own value: kept for the target unless it already has its own.
    insert into public.vintage_insights (household_id, vintage_id, output, model, generated_at, my_value_cents)
      select household_id, tv, output, model, generated_at, my_value_cents
        from public.vintage_insights where household_id = hid and vintage_id = sv.id
      on conflict (household_id, vintage_id) do nothing;
    delete from public.vintage_insights where household_id = hid and vintage_id = sv.id;
  end loop;

  -- Wishes and favourites follow the wine.
  insert into public.wishlist_items (household_id, wine_id, year, note, max_price_cents, added_by)
    select household_id, p_target, year, note, max_price_cents, added_by
      from public.wishlist_items where household_id = hid and wine_id = p_source
    on conflict do nothing;
  insert into public.favorites (user_id, wine_id)
    select f.user_id, p_target from public.favorites f
     where f.wine_id = p_source and f.user_id in (select user_id from public.household_members where household_id = hid)
    on conflict do nothing;

  -- R-27: where the extra's data came from follows it. An active origin the target already holds stays one row; the
  -- extra's is then kept as history (unlinked, by the person merging), never lost.
  update public.wine_record_origins o
     set unlinked_at = now(), unlinked_by = uid
   where o.wine_id = p_source and o.household_id = hid and o.unlinked_at is null
     and exists (select 1 from public.wine_record_origins t
                  where t.wine_id = p_target and t.household_id = o.household_id
                    and t.provider_id = o.provider_id and t.external_id = o.external_id
                    and t.unlinked_at is null);
  update public.wine_record_origins set wine_id = p_target where wine_id = p_source and household_id = hid;

  -- Nothing of this household's is left on the extra: it goes (its vintages, wishes and stars with it).
  delete from public.wines where id = p_source;
  return moved;
end $$;

-- ---- 5. Tastings: your own, in a household you belong to now ----------------------------------------------------
drop policy tastings_update on public.tastings;
drop policy tastings_delete on public.tastings;
create policy tastings_update on public.tastings for update to authenticated
  using (user_id = (select auth.uid()) and household_id = any (((select private.my_household_ids()))::uuid[]))
  with check (user_id = (select auth.uid()) and household_id = any (((select private.my_household_ids()))::uuid[]));
create policy tastings_delete on public.tastings for delete to authenticated
  using (user_id = (select auth.uid()) and household_id = any (((select private.my_household_ids()))::uuid[]));

-- ---- 6. Drink reminders marked known: only for wines in the person's own cellars --------------------------------
-- The server marks the reminders of the cellar's wines as known when someone switches reminders on; a vintage no
-- household of theirs holds a bottle of has no reminder to mark.
drop policy drink_notices_insert on public.drink_notices;
create policy drink_notices_insert on public.drink_notices for insert to authenticated
  with check (user_id = (select auth.uid())
              and exists (select 1 from public.bottles b
                           where b.vintage_id = drink_notices.vintage_id
                             and b.household_id = any (((select private.my_household_ids()))::uuid[])));

-- ---- 7. Every function pins its search_path ---------------------------------------------------------------------
alter function private.catalog_scan_read_ttl() set search_path = '';
