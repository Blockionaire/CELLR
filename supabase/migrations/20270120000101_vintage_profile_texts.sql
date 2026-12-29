-- A household's own wine profiles in more than one language: EXPAND. One new table, one private function, and one line more
-- in merge_wines. No existing table, column, policy or right changes, and applying it changes no row (docs/MIGRATIONS.md,
-- "Release 0101").
--
-- vintage_insights keeps one profile per household and vintage, and does not say in which language. That row stays what it
-- is: the household's profile, which the server of before reads and writes as it did, and which the drinking window, the
-- value and the grapes in lists come from. A second language stands here, next to it, so that nobody's text is taken away
-- when somebody else in the household reads another language. The server works without this table (it then rewrites only for
-- a person who is alone), so the order of the two is free.
--
-- 1. public.vintage_profile_texts: the same profile in another language, at most one per language.
--    - The language is a code as in packages/domain/src/languages.ts, which has the list. Here only its form is checked, so
--      a new language needs no migration.
--    - It hangs under the household's row in vintage_insights and goes with it. So it goes with the wine, the vintage and the
--      household (the deletion of an account that is alone in one too), and with a correction of who made the wine
--      (correct_wine_producer, 0100, deletes that row because its profile is about the maker that was wrong).
--    - No person stands in it.
-- 2. Merging two wines keeps every text (private.move_profile_texts, called by merge_wines for each year).
--
-- merge_wines is not written out here. It is taken as it is in the database, with one line added, so this is right with
-- 0096's text and with 0089's, and changes nothing else of either. When that text is not one this was written for, it stops,
-- and nothing of it is applied. A later migration that replaces merge_wines must have the line too; the tests see it when not.
--
-- It uses nothing of 0096-0100. Waiting for a table lock is bounded: a busy table aborts the step cleanly, to be retried.
set local lock_timeout = '5s';

-- ---- 1. The texts ---------------------------------------------------------------------------------------------------
create table public.vintage_profile_texts (
  household_id uuid        not null,
  vintage_id   uuid        not null,
  -- 'en', 'nl', later 'pt-BR'; or 'und-1', 'und-2': kept in a merge, and in which language it is was not said ("undetermined").
  -- The server tells that from the words, as it does for vintage_insights
  language     text        not null check (language ~ '^[a-z]{2,3}(-[A-Za-z0-9]{1,8})*$' and char_length(language) <= 35),
  -- as vintage_insights.output, already checked by the app
  output       jsonb       not null check (jsonb_typeof(output) = 'object' and pg_column_size(output) < 8192),
  model        text        check (char_length(model) <= 80),
  generated_at timestamptz not null default now(),
  primary key (household_id, vintage_id, language),
  -- Deferred: a merge moves the texts before it moves the row they hang under. What goes with that row goes at once.
  constraint vintage_profile_texts_profile_fkey foreign key (household_id, vintage_id)
    references public.vintage_insights (household_id, vintage_id) on delete cascade deferrable initially deferred
);
comment on table public.vintage_profile_texts is
  'The household''s own profile of a vintage in other languages than the one in vintage_insights. Written by the server only.';

-- the vintage is the household's own or the shared catalogue's, as for vintage_insights (0074)
create trigger catalog_scope before insert or update of household_id, vintage_id on public.vintage_profile_texts
  for each row execute function private.check_catalog_scope();

alter table public.vintage_profile_texts enable row level security;
revoke all on public.vintage_profile_texts from public, anon, authenticated, service_role;
create policy vintage_profile_texts_select on public.vintage_profile_texts for select to authenticated
  using (household_id = any (((select private.my_household_ids()))::uuid[]));
grant select on public.vintage_profile_texts to authenticated;
-- the server writes them for a member of the household, as it does the profile itself (0079)
grant select, insert, update, delete on public.vintage_profile_texts to service_role;

-- ---- 2. A merge keeps them ------------------------------------------------------------------------------------------
-- For one year of the wine that goes (p_from) and the same year of the one that stays (p_to), before merge_wines moves the
-- household's row of vintage_insights:
-- - a text in a language the wine that stays has none in moves along; where it has one, that one stays, as the profile does;
-- - when both have a profile of their own, merge_wines keeps the one of the wine that stays. The other may be in another
--   language, which SQL cannot tell, so it is kept here as "undetermined", unless exactly this text is there already.
create function private.move_profile_texts(p_household uuid, p_from uuid, p_to uuid) returns void
  language plpgsql set search_path = '' as $$
declare
  t record;
  n int := 1;
begin
  update public.vintage_profile_texts x set vintage_id = p_to
   where x.household_id = p_household and x.vintage_id = p_from and x.language !~ '^und-'
     and not exists (select 1 from public.vintage_profile_texts o
                      where o.household_id = p_household and o.vintage_id = p_to and o.language = x.language);

  for t in
    select s.output, s.model, coalesce(s.generated_at, now()) as generated_at
      from public.vintage_insights s
      join public.vintage_insights k on k.household_id = s.household_id and k.vintage_id = p_to and k.output is not null
     where s.household_id = p_household and s.vintage_id = p_from and s.output is not null and s.output <> k.output
    union all
    select x.output, x.model, x.generated_at
      from public.vintage_profile_texts x
     where x.household_id = p_household and x.vintage_id = p_from and x.language ~ '^und-'
  loop
    continue when exists (select 1 from public.vintage_profile_texts o
                           where o.household_id = p_household and o.vintage_id = p_to and o.output = t.output);
    while exists (select 1 from public.vintage_profile_texts o
                   where o.household_id = p_household and o.vintage_id = p_to and o.language = 'und-' || n) loop
      n := n + 1;
    end loop;
    insert into public.vintage_profile_texts (household_id, vintage_id, language, output, model, generated_at)
      values (p_household, p_to, 'und-' || n, t.output, t.model, t.generated_at);
  end loop;
end $$;
revoke all on function private.move_profile_texts(uuid, uuid, uuid) from public, anon, authenticated, service_role;

-- The line goes before the first write of a year, where both of its rows are still there. The same signature, settings,
-- owner and rights: "create or replace" keeps them.
do $patch$
declare
  whole  text := pg_catalog.pg_get_functiondef('public.merge_wines(uuid, uuid)'::regprocedure);
  anchor constant text := 'update public.bottles set vintage_id = tv where household_id = hid and vintage_id = sv.id;';
begin
  if (length(whole) - length(replace(whole, anchor, ''))) <> length(anchor)
     or position('private.move_profile_texts' in whole) > 0 then
    raise exception '0101: merge_wines is not a text this was written for (0089 or 0096). Nothing was changed.';
  end if;
  execute replace(whole, anchor,
    '-- 0101: the profile in every language' || E'\n    '
    || 'perform private.move_profile_texts(hid, sv.id, tv);' || E'\n    ' || anchor);
end $patch$;
