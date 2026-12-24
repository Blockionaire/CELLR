-- What a price lookup that found nothing leaves behind, and how lookups end: EXPAND, additive only. Two tables and two
-- functions for the server's service role. Nothing existing changes. It uses nothing of 0088 and 0089, but is applied after
-- them (an older version would be refused then). The server
-- works without it as before (no wait after "no price found", no other vintages, no counts), so the order of this and
-- the server that uses it is free (docs/MIGRATIONS.md, "Release 0090").
--
-- 1. public.valuation_misses: the last lookup of a household's vintage found no price. The next one costs as much, so it
--    waits two weeks (packages/domain/src/insights.ts, PRICE_MISS_WAIT_DAYS), and the person sees since when. When the
--    pages had a price for OTHER vintages, that is kept here too, with its pages. It is not a value and must never become
--    one: it is not in public.vintage_valuations, which is what totals, the value history and the export read.
--    `question` is a fingerprint of what was asked: a corrected wine or a better search is another question, and does not
--    wait for this answer.
-- 2. private.price_lookup_counts: how many lookups of a day ended how. No wine, page, price, person or household.
-- Waiting for a table lock is bounded: a busy table aborts the step cleanly, to be retried.
set local lock_timeout = '5s';

-- ---- 1. No price found ----------------------------------------------------------------------------------------------
create table public.valuation_misses (
  household_id   uuid        not null references public.households on delete cascade,
  -- a merged or deleted vintage takes its miss with it: it says nothing about another wine
  vintage_id     uuid        not null references public.wine_vintages on delete cascade,
  question       text        not null check (question ~ '^[0-9a-f]{64}$'),
  looked_up_at   timestamptz not null default now(),
  -- {"cents", "currency", "fromYear", "toYear", "sources": [{"name", "url"}]}, or null when no page had any price
  other_vintages jsonb       check (jsonb_typeof(other_vintages) = 'object' and pg_column_size(other_vintages) < 16384),
  primary key (household_id, vintage_id)
);
create index valuation_misses_vintage_idx on public.valuation_misses (vintage_id);

-- the vintage is the household's own or the shared catalogue's, as for vintage_valuations (0074)
create trigger catalog_scope before insert or update of household_id, vintage_id on public.valuation_misses
  for each row execute function private.check_catalog_scope();

alter table public.valuation_misses enable row level security;
revoke all on public.valuation_misses from public, anon, authenticated, service_role;
create policy valuation_misses_select on public.valuation_misses for select to authenticated
  using (household_id = any (((select private.my_household_ids()))::uuid[]));
grant select on public.valuation_misses to authenticated;
-- as for every public table (backups and privileged jobs); the app's server writes through the function below
grant select, insert, update, delete on public.valuation_misses to service_role;

-- Written by the server only, for the verified person of the request, checked as a claim is (0087): a member now, and a
-- vintage of theirs. One per household and vintage: a newer one takes its place.
create function public.record_valuation_miss(p_actor uuid, p_household_id uuid, p_vintage_id uuid, p_question text,
                                             p_other_vintages jsonb default null)
  returns void language plpgsql volatile security definer set search_path = '' as $$
begin
  perform private.assert_ai_spend(p_actor, p_household_id, p_vintage_id, 'value');
  insert into public.valuation_misses (household_id, vintage_id, question, other_vintages)
  values (p_household_id, p_vintage_id, p_question, p_other_vintages)
  on conflict (household_id, vintage_id) do update
     set question = excluded.question, other_vintages = excluded.other_vintages, looked_up_at = now();
end $$;

-- ---- 2. How lookups end ---------------------------------------------------------------------------------------------
create table private.price_lookup_counts (
  -- UTC
  day           date    not null,
  outcome       text    not null check (outcome in ('value', 'other_vintages', 'none', 'failed')),
  -- why there is no value: the check that left no page, or how the lookup failed ('no_search': it answered, but no search
  -- completed and reported a page); '-' with a value. The server's own list: price-lookups.test.ts holds the two together
  reason        text    not null check (reason in (
                  '-', 'no_source', 'not_opened', 'other_wine', 'no_price', 'other_size', 'other_vintage',
                  'vintage_not_stated', 'price_spread',
                  'unavailable', 'timeout', 'rate_limited', 'refused', 'invalid', 'budget', 'consent', 'no_search')),
  vintage_given boolean not null,
  lookups       bigint  not null default 0 check (lookups >= 0),
  -- web calls (searches and opened pages) and pages named in the answers, added up
  searches      bigint  not null default 0 check (searches >= 0),
  sources       bigint  not null default 0 check (sources >= 0),
  primary key (day, outcome, reason, vintage_given)
);
alter table private.price_lookup_counts enable row level security;
revoke all on private.price_lookup_counts from public, anon, authenticated, service_role;

-- Adds one lookup. The words are fixed by the table; the numbers of one lookup are kept within reason.
create function public.count_price_lookup(p_outcome text, p_reason text, p_vintage_given boolean, p_searches int,
                                          p_sources int)
  returns void language sql volatile security definer set search_path = '' as $$
  insert into private.price_lookup_counts as c (day, outcome, reason, vintage_given, lookups, searches, sources)
  values ((now() at time zone 'utc')::date, p_outcome, coalesce(p_reason, '-'), p_vintage_given, 1,
          least(greatest(coalesce(p_searches, 0), 0), 50), least(greatest(coalesce(p_sources, 0), 0), 50))
  on conflict (day, outcome, reason, vintage_given) do update
     set lookups = c.lookups + 1, searches = c.searches + excluded.searches, sources = c.sources + excluded.sources;
$$;

revoke all on function public.record_valuation_miss(uuid, uuid, uuid, text, jsonb),
                       public.count_price_lookup(text, text, boolean, int, int)
  from public, anon, authenticated;
grant execute on function public.record_valuation_miss(uuid, uuid, uuid, text, jsonb),
                          public.count_price_lookup(text, text, boolean, int, int)
  to service_role;
