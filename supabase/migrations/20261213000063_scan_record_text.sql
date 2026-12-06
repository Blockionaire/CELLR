-- Database-first scan from external records (C5 release-readiness; app feature `scan_record_text`, which needs
-- `scan_resolver`). Sprint S (20261108000031) recognises a label from the text read on the phone only when it names a
-- canonical CELLR wine; a wine nobody in CELLR has yet always went to the paid vision model, and a source's record
-- was offered only AFTER that call, as a resolver suggestion. This lets the printed text find such a record first.
--
-- 1. find_records_by_label_text: the active records of sources that are SHOWN TO PEOPLE (scope public, rights
--    verified, may store, may display, commercial use: exactly the people's search, 20261119000042) whose normalised
--    producer AND name are both among the phrases printed on the label, and that no admin has verified as a canonical
--    wine (that wine is CELLR's, found by find_wines_by_label_text). Indexed equality on the existing
--    (normalized_producer, normalized_name) index, at most 40 rows, nothing stored. A pilot or switched-off source
--    gives nothing: with X-Wines `off` this returns no row and the app scans exactly as before. The decision is made
--    in plain code (packages/domain/src/record-text.ts) and is only ever a suggestion the person confirms.
-- 2. Measuring, on the household's own photo row as for text hits: 'record_hit' (a record proposed from the text, no
--    vision call) and which record. The label text itself is never stored.
-- 3. admin_recognition_paths: the same answer plus record hits, what people did with them, and the time from photo
--    to proposal as the app reports it (analytics, numbers only). Counts and timings only; no person, household, wine
--    or text is returned.
--
-- Additive. Until this runs, the lookup is treated as unavailable and no 'record_hit' is ever written.

-- ---- 1. Which records does this label text name? -------------------------------------------------------------
-- SECURITY DEFINER to read the records (they are not readable by people directly); only callers who are members of
-- the given household get anything, and only records the people's search could already show them.
create function public.find_records_by_label_text(p_household_id uuid, p_phrases text[])
  returns table (record_id uuid, provider_id text, provider_name text, attribution text, license text,
                 license_url text, producer text, name text, wine_type text, country_code text, region text,
                 vintages smallint[], modified boolean)
  language sql stable security definer set search_path = '' as $$
  with me as (
    select p_household_id as id where auth.uid() is not null and p_household_id = any (private.my_household_ids())
  ),
  ph as (
    select distinct x from unnest(p_phrases[1:400]) x where char_length(x) between 2 and 160
  ),
  shown as (
    select pr.id, pr.name, pr.attribution, pr.license, pr.license_url
      from public.catalog_providers pr
     where pr.search_scope = 'public'
       and pr.rights_status = 'verified' and pr.may_store and pr.may_display and pr.commercial_use
  )
  select e.id, s.id, s.name, s.attribution, s.license, s.license_url, e.producer, e.name, e.wine_type::text,
         e.country_code, e.region, e.vintages, cardinality(e.modifications) > 0
    from public.catalog_external_records e
    join shown s on s.id = e.provider_id
    cross join me
   where e.normalized_producer = any (array(select x from ph))
     and e.normalized_name = any (array(select x from ph))
     and e.status = 'active'
     and not exists (select 1 from public.catalog_record_links l where l.record_id = e.id and l.state = 'verified')
   order by e.id
   limit 40;
$$;
revoke all on function public.find_records_by_label_text(uuid, text[]) from public, anon;
grant execute on function public.find_records_by_label_text(uuid, text[]) to authenticated, service_role;

-- ---- 2. Measuring the record path (household-private, written with the photo) ----------------------------------
alter table public.bottle_images
  add column text_record_id uuid references public.catalog_external_records on delete set null;
alter table public.bottle_images drop constraint bottle_images_text_result_check;
alter table public.bottle_images
  add constraint bottle_images_text_result_check
    check (text_result in ('hit', 'miss', 'no_text', 'record_hit'));
-- a proposed wine only for a hit, a proposed record only for a record hit, a year only with either
alter table public.bottle_images drop constraint bottle_images_text_hit;
alter table public.bottle_images
  add constraint bottle_images_text_hit check (
    (text_wine_id is null or text_result = 'hit')
    and (text_record_id is null or text_result = 'record_hit')
    and (text_year is null or text_result in ('hit', 'record_hit')));

comment on column public.bottle_images.text_result is
  'For a scan: hit = recognised from the printed label text as a CELLR wine (no vision call), record_hit = the text '
  'named exactly one record of a source shown to people (proposed as a new wine, no vision call), miss = text read but '
  'not conclusive (read by the model), no_text = the phone''s OCR gave nothing, null = not tried.';
comment on column public.bottle_images.text_record_id is
  'The external record the label text proposed (record_hit only). The label text itself is never stored.';

grant insert (text_record_id) on public.bottle_images to authenticated;

-- ---- 3. The admin view of the recognition paths, with the record path and the time to a proposal ---------------
create or replace function public.admin_recognition_paths(p_from timestamptz, p_to timestamptz)
  returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  result jsonb;
begin
  if p_from is null or p_to is null or p_to <= p_from or p_to - p_from > interval '100 days' then
    raise exception 'invalid_arguments' using errcode = '22023';
  end if;
  with i as (
    select x.* from public.bottle_images x
     where x.created_at >= p_from and x.created_at < p_to
       and (x.cache_result is not null or x.text_result is not null)
  ),
  hit as (
    select i.id, i.text_wine_id, i.text_year,
           (select jsonb_agg(distinct jsonb_build_object('w', v.wine_id, 'y', v.year))
              from public.bottles b join public.wine_vintages v on v.id = b.vintage_id
             where b.household_id = i.household_id and b.status <> 'removed'
               and (b.front_image_id = i.id or b.back_image_id = i.id)) as saved
      from i where i.text_result = 'hit'
  ),
  outcome as (
    select h.*,
           case when h.saved is null then 'unsaved'
                when h.text_year is null and not exists (select 1 from jsonb_array_elements(h.saved) e
                                                          where (e->>'w')::uuid is distinct from h.text_wine_id)
                  then 'year_filled'
                when h.saved @> jsonb_build_array(jsonb_build_object('w', h.text_wine_id, 'y', h.text_year))
                     and jsonb_array_length(h.saved) = 1 then 'accepted'
                when exists (select 1 from jsonb_array_elements(h.saved) e
                              where (e->>'w')::uuid = h.text_wine_id) then 'year_changed'
                else 'different_wine' end as verdict
      from hit h
  ),
  -- a record proposal: was a wine saved with this photo, and is it the record's wine (made from it, R-27, or a wine
  -- the household already had under exactly the record's producer and name)?
  rhit as (
    select i.id, i.household_id, i.text_record_id, i.text_year,
           (select jsonb_agg(distinct jsonb_build_object('w', v.wine_id, 'y', v.year))
              from public.bottles b join public.wine_vintages v on v.id = b.vintage_id
             where b.household_id = i.household_id and b.status <> 'removed'
               and (b.front_image_id = i.id or b.back_image_id = i.id)) as saved
      from i where i.text_result = 'record_hit'
  ),
  routcome as (
    select r.*,
           case when r.saved is null then 'unsaved'
                when not exists (
                  select 1 from jsonb_array_elements(r.saved) e
                    join public.wines w on w.id = (e->>'w')::uuid
                    join public.producers p on p.id = w.producer_id
                    left join public.catalog_external_records x on x.id = r.text_record_id
                   where exists (select 1 from public.wine_record_origins o
                                  where o.wine_id = w.id and o.household_id = r.household_id
                                    and o.record_id = r.text_record_id)
                      or (x.id is not null and p.normalized_name = x.normalized_producer
                          and w.normalized_name = x.normalized_name)) then 'different_wine'
                when r.text_year is null then 'year_filled'
                when exists (select 1 from jsonb_array_elements(r.saved) e
                              where (e->>'y') is distinct from r.text_year::text) then 'year_changed'
                else 'accepted' end as verdict
      from rhit r
  ),
  vision as (
    select u.latency_ms, u.cost_usd_micro from public.ai_usage u
     where u.task = 'label_extraction' and u.status = 'ok' and u.at >= p_from and u.at < p_to
  ),
  -- the app's own report of each finished reading (UNTRUSTED: written by its user): only the fixed path words count,
  -- and every time is clamped to 0..120 s, so one row cannot move a figure far or put its own text on the page
  ev as (
    select private.wi_label(e.props->'path', array['photo_cache', 'label_text', 'label_record', 'vision'], 'unknown') as path,
           case when jsonb_typeof(e.props->'scan_ms') = 'number'
                then least(greatest((e.props->>'scan_ms')::numeric, 0), 120000) end as scan_ms,
           case when jsonb_typeof(e.props->'ocr_ms') = 'number'
                then least(greatest((e.props->>'ocr_ms')::numeric, 0), 120000) end as ocr_ms,
           case when jsonb_typeof(e.props->'request_ms') = 'number'
                then least(greatest((e.props->>'request_ms')::numeric, 0), 120000) end as request_ms
      from public.analytics_events e
     where e.name = 'wine_scan_completed' and e.at >= p_from and e.at < p_to and jsonb_typeof(e.props) = 'object'
  )
  select jsonb_build_object(
    'scans', (select count(*) from i),
    'cacheHits', (select count(*) from i where cache_result = 'hit'),
    'textAttempts', (select count(*) from i where text_result in ('hit', 'miss', 'record_hit')),
    'textHits', (select count(*) from i where text_result = 'hit'),
    'textMisses', (select count(*) from i where text_result = 'miss'),
    'noText', (select count(*) from i where text_result = 'no_text'),
    'textHitsWithYear', (select count(*) from i where text_result = 'hit' and text_year is not null),
    'recordHits', (select count(*) from i where text_result = 'record_hit'),
    'recordHitsWithYear', (select count(*) from i where text_result = 'record_hit' and text_year is not null),
    'ocrMs', jsonb_build_object(
      'hit', (select round(avg(ocr_ms)) from i where text_result = 'hit'),
      'miss', (select round(avg(ocr_ms)) from i where text_result = 'miss'),
      'cacheHit', (select round(avg(ocr_ms)) from i where cache_result = 'hit'),
      'p50', (select percentile_cont(0.5) within group (order by ocr_ms) from i where ocr_ms is not null),
      'p90', (select percentile_cont(0.9) within group (order by ocr_ms) from i where ocr_ms is not null)),
    'lookupMs', jsonb_build_object(
      'avg', (select round(avg(lookup_ms)) from i where lookup_ms is not null),
      'p90', (select percentile_cont(0.9) within group (order by lookup_ms) from i where lookup_ms is not null)),
    'vision', jsonb_build_object(
      'calls', (select count(*) from vision),
      'avgMs', (select round(avg(latency_ms)) from vision),
      'p90Ms', (select percentile_cont(0.9) within group (order by latency_ms) from vision where latency_ms is not null),
      'costedCalls', (select count(*) from vision where cost_usd_micro is not null),
      'avgCostUsdMicro', (select round(avg(cost_usd_micro)) from vision where cost_usd_micro is not null)),
    'outcomes', jsonb_build_object(
      'accepted', (select count(*) from outcome where verdict = 'accepted'),
      'yearChanged', (select count(*) from outcome where verdict = 'year_changed'),
      'yearFilled', (select count(*) from outcome where verdict = 'year_filled'),
      'differentWine', (select count(*) from outcome where verdict = 'different_wine'),
      'unsaved', (select count(*) from outcome where verdict = 'unsaved')),
    'recordOutcomes', jsonb_build_object(
      'accepted', (select count(*) from routcome where verdict = 'accepted'),
      'yearChanged', (select count(*) from routcome where verdict = 'year_changed'),
      'yearFilled', (select count(*) from routcome where verdict = 'year_filled'),
      'differentWine', (select count(*) from routcome where verdict = 'different_wine'),
      'unsaved', (select count(*) from routcome where verdict = 'unsaved')),
    'endToEnd', (select jsonb_build_object(
        'readings', count(*),
        'timed', count(scan_ms),
        'avgMs', round(avg(scan_ms)),
        'p50Ms', percentile_cont(0.5) within group (order by scan_ms),
        'p90Ms', percentile_cont(0.9) within group (order by scan_ms),
        'p95Ms', percentile_cont(0.95) within group (order by scan_ms),
        'ocrAvgMs', round(avg(ocr_ms)),
        'requestAvgMs', round(avg(request_ms)),
        'byPath', (select coalesce(jsonb_object_agg(k, jsonb_build_object('n', n, 'p50Ms', p50, 'p90Ms', p90)), '{}'::jsonb)
                     from (select path as k, count(*) as n,
                                  percentile_cont(0.5) within group (order by scan_ms) as p50,
                                  percentile_cont(0.9) within group (order by scan_ms) as p90
                             from ev group by 1) s))
      from ev))
    into result;
  return result;
end $$;
revoke all on function public.admin_recognition_paths(timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.admin_recognition_paths(timestamptz, timestamptz) to service_role;
