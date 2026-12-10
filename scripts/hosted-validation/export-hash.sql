-- The export's integrity hash, straight from the database (no data API, no paging): the person's whole history as
-- the operator's break-glass export holds it (private.shared_rack_export, which supabase/tests asserts equals the
-- paged export), per line in order: rack id, type, moment, as_actor, as_owner, as_subject, tab-separated, one line
-- each; sha256 of the whole. Prints "<lines> <sha256>": a count and a hash of synthetic content, nothing else.
-- The same key is computed from the data API (export-db.mjs) and from the app's streamed route (preview-export.mjs).
--
--   psql "$DB_URL" -X -At -v email=validation-1@example.test -f scripts/hosted-validation/export-hash.sql
select count(*) || ' ' || encode(sha256(convert_to(coalesce(string_agg(
         concat_ws(E'\t', e ->> 'rack_id', e ->> 'type', e ->> 'occurred_at', e ->> 'as_actor', e ->> 'as_owner',
                   e ->> 'as_subject'), E'\n' order by n), ''), 'UTF8')), 'hex')
  from jsonb_array_elements(
         private.shared_rack_export((select u.id from auth.users u where u.email = :'email')) -> 'history')
       with ordinality x(e, n);
