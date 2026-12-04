-- What one household's scan could match, as JSON for `pnpm scan:bench --catalog <file>`
-- (docs/sprints/ratings/C5-OWNER-CHECKLIST.md). Read-only. Run it against STAGING or a local copy, never to publish:
--
--   psql "$DATABASE_URL" -X -At -v household="'<test household uuid>'" -f scripts/scan-eval/catalog-snapshot.sql \
--     > eval/scan/catalog.json                      (eval/scan/catalog*.json is git-ignored)
--
-- wines: the canonical CELLR wines and the test household's own wines (aliases left out); records: the active records
-- of sources shown to people (scope public, rights verified) that no admin linked to a canonical wine, the same set
-- find_records_by_label_text searches.
select jsonb_build_object(
  'wines', coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', w.id, 'producer', p.name, 'name', w.name, 'type', w.wine_type, 'countryCode', w.country_code,
             'region', w.region, 'catalog', w.status = 'canonical', 'aliases', '[]'::jsonb))
      from public.wines w
      join public.producers p on p.id = w.producer_id
     where w.status = 'canonical' or w.owner_household_id = :household::uuid), '[]'::jsonb),
  'records', coalesce((
    select jsonb_agg(jsonb_build_object(
             'kind', 'record', 'wineId', null, 'recordId', e.id, 'producer', e.producer, 'name', e.name,
             'matchedAlias', null, 'type', e.wine_type, 'countryCode', e.country_code, 'region', e.region,
             'source', 'provider', 'verified', false, 'match', 'exact', 'bottles', 0,
             'provider', jsonb_build_object('id', pr.id, 'name', pr.name, 'license', pr.license,
                                            'licenseUrl', pr.license_url, 'attribution', pr.attribution,
                                            'scope', 'public', 'modified', cardinality(e.modifications) > 0),
             'vintages', coalesce(to_jsonb(e.vintages), '[]'::jsonb)))
      from public.catalog_external_records e
      join public.catalog_providers pr on pr.id = e.provider_id
     where pr.search_scope = 'public' and pr.rights_status = 'verified'
       and pr.may_store and pr.may_display and pr.commercial_use
       and e.status = 'active'
       and not exists (select 1 from public.catalog_record_links l where l.record_id = e.id and l.state = 'verified')),
    '[]'::jsonb));
