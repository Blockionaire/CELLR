-- A household's own wine profiles in more than one language: EXPAND. One new table, one private function, and one line more
-- in merge_wines. No existing table, column, policy or right changes, and applying it changes no row (docs/MIGRATIONS.md,
-- "Release 0101").
--
-- vintage_insights keeps one profile per household and vintage, and does not say in which language. That row stays what it
-- is: the household's profile, which the server of before reads and writes as it did, and which the drinking window, the
-- value and the grapes in lists come from. A second language stands here, next to it, so that nobody's text is taken away
-- when somebody else in the household reads another language. This goes before the server: both work without the other, but
-- only with the table is there a place for a text that would otherwise be replaced (the runbook says more).
--
-- 1. public.vintage_profile_texts: the same profile in another language, at most one per language.
--    - The language is a code as in packages/domain/src/languages.ts, which has the list. Here only its form is checked, so
--      a new language needs no migration.
--    - It hangs under the household's row in vintage_insights and goes with it. So it goes with the wine, the vintage and the
--      household (the deletion of an account that is alone in one too), and with a correction of who made the wine
--      (correct_wine_producer, 0100, deletes that row because its profile is about the maker that was wrong).
--    - No person stands in it.
-- 2. Merging two wines keeps every text (private.move_profile_texts, called by merge_wines for each year), also the second
--    one in a language both wines have. Only a text that is there already, word for word, is not kept twice.
--
-- merge_wines is not written out here: it is taken as it is in the database, with one line added. That is exact, because
-- both ends are pinned: the text it starts from has to be 0096's, and what comes out has to be the text that was reviewed.
-- With anything else it stops, and nothing of this file is applied. A later migration that replaces merge_wines must have
-- the line too; the tests see it when not.
--
-- Waiting for a table lock is bounded: a busy table aborts the step cleanly, to be retried.
set local lock_timeout = '5s';

-- ---- 1. The texts ---------------------------------------------------------------------------------------------------
create table public.vintage_profile_texts (
  household_id uuid        not null,
  vintage_id   uuid        not null,
  -- 'en', 'nl', later 'pt-BR'; or 'und-1', 'und-2': kept in a merge, without saying in which language ("undetermined"): it
  -- was a main profile, or this language had one already. The server tells it from the words, as for vintage_insights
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
-- - a text in a language the wine that stays has none in moves along, with its language;
-- - everything else is kept without one ('und-1', 'und-2'): the main profile, when both have one (merge_wines keeps that of
--   the wine that stays, and SQL cannot tell the language of the other), a text in a language the wine that stays has too,
--   and what an earlier merge kept so. Not when exactly this text is there already.
-- A main profile that is no JSON object (vintage_insights never forbade it, and the app cannot read one) is not kept beside
-- another, so a merge does not fail on it.
create function private.move_profile_texts(p_household uuid, p_from uuid, p_to uuid) returns void
  language plpgsql set search_path = '' as $$
declare
  main jsonb;
  t record;
  n int := 1;
begin
  -- Both rows are held before anything is decided. merge_wines holds the wines and the years, but writing the profile of a
  -- row that is there takes neither. So an answer being saved for the wine that stays is waited for here, and is then its
  -- main profile. One that comes later waits for the merge, and the server saves only over what it saw.
  perform 1 from public.vintage_insights i
    where i.household_id = p_household and i.vintage_id in (p_from, p_to)
    order by i.vintage_id for update;
  select i.output into main from public.vintage_insights i where i.household_id = p_household and i.vintage_id = p_to;

  update public.vintage_profile_texts x set vintage_id = p_to
   where x.household_id = p_household and x.vintage_id = p_from and x.language !~ '^und-'
     and not exists (select 1 from public.vintage_profile_texts o
                      where o.household_id = p_household and o.vintage_id = p_to and o.language = x.language);

  for t in
    select '' as place, s.output, s.model, coalesce(s.generated_at, s.created_at) as generated_at
      from public.vintage_insights s
     where s.household_id = p_household and s.vintage_id = p_from and main is not null and jsonb_typeof(s.output) = 'object'
    union all
    select x.language, x.output, x.model, x.generated_at
      from public.vintage_profile_texts x
     where x.household_id = p_household and x.vintage_id = p_from
    order by place
  loop
    continue when t.output = main or exists (select 1 from public.vintage_profile_texts o
                                              where o.household_id = p_household and o.vintage_id = p_to and o.output = t.output);
    while exists (select 1 from public.vintage_profile_texts o
                   where o.household_id = p_household and o.vintage_id = p_to and o.language = 'und-' || n) loop
      n := n + 1;
    end loop;
    insert into public.vintage_profile_texts (household_id, vintage_id, language, output, model, generated_at)
      values (p_household, p_to, 'und-' || n, t.output, t.model, t.generated_at);
  end loop;
  -- what is left on p_from goes with its row of vintage_insights, which merge_wines takes out next
end $$;
revoke all on function private.move_profile_texts(uuid, uuid, uuid) from public, anon, authenticated, service_role;

-- The line goes before the first write of a year, where both of its rows are still there. The same signature, settings,
-- owner and rights: "create or replace" keeps them.
do $patch$
declare
  merging constant regprocedure := 'public.merge_wines(uuid, uuid)';
  moving  constant regprocedure := 'private.move_profile_texts(uuid, uuid, uuid)';
  -- the md5 of the function's text without carriage returns (a file with Windows line ends gives them)
  text_0096 constant text := 'e15617ce304eb43208b0aed083f38ce0';
  text_0101 constant text := 'e4a8e4e8a46106ba3d1f59ce80622b7a';
  anchor constant text := 'update public.bottles set vintage_id = tv where household_id = hid and vintage_id = sv.id;';
  whole text := pg_catalog.pg_get_functiondef(merging);
begin
  if (select md5(replace(p.prosrc, E'\r', '')) from pg_catalog.pg_proc p where p.oid = merging) <> text_0096
     or (length(whole) - length(replace(whole, anchor, ''))) <> length(anchor) then
    raise exception '0101: merge_wines is not the text of 0096. Nothing was changed.';
  end if;

  execute replace(whole, anchor,
    '-- 0101: the profile in every language' || E'\n    '
    || 'perform private.move_profile_texts(hid, sv.id, tv);' || E'\n    ' || anchor);

  -- What came out: the text that was reviewed, run as its owner with an empty search path, and an owner who may call the
  -- function above, which nobody else may.
  if not exists (
    select 1 from pg_catalog.pg_proc m join pg_catalog.pg_proc h on h.oid = moving
     where m.oid = merging
       and md5(replace(m.prosrc, E'\r', '')) = text_0101
       and m.prosecdef and m.proconfig = array['search_path=""']
       and not h.prosecdef and h.proconfig = array['search_path=""']
       and m.proowner = h.proowner
       and has_schema_privilege(m.proowner, 'private', 'usage') and has_function_privilege(m.proowner, h.oid, 'execute')) then
    raise exception '0101: merge_wines did not come out as reviewed (its text, owner, search path or rights). Nothing was changed.';
  end if;
end $patch$;
