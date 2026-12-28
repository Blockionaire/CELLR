-- Bringing a Wijnkelder backup over exactly once: EXPAND, additive only. One private table, two private helpers and two
-- functions a signed-in person may call. Nothing existing changes, so the server live before this release keeps working
-- unchanged, and the server of the same pull request imports as before while these functions are not there
-- (docs/MIGRATIONS.md, "Release 0091").
--
-- Until now every import added its places and bottles again: after a lost answer, a second tap, the same file on another
-- phone or by another member. It also wrote in many requests, so one that was cut off could leave a part.
--
-- - One transaction: places, bottles, opened bottles, tastings, favourites, wishes and own values are in together, with
--   the claim and its answer, or nothing is. So a claim never outlives a crash, and nothing has to be freed by hand. The
--   wines and vintages are found or made BEFORE it, by the server, as for every added bottle: finding them again makes
--   no second one.
-- - The key says "this very request": sent again, it gets the first answer and nothing is added.
-- - The file's hash says "this very backup": in the same household with another key (another phone, another member, the
--   file chosen again) it is refused with who and when, and goes in only when the person says so. They say so by naming
--   the import they were shown (p_seen), so an import that landed since is shown first, never doubled silently.
-- - Imports into one household take their turn (an advisory lock until the end of the transaction), at most 20 in 24
--   hours: far more than moving house takes, and a bound on what calling the function directly can fill.
-- - Kept: the hash (SHA-256 of what is imported, made by the server), counts, the person and the time. Nothing of the
--   backup itself. It goes with the household. When the person who imported deletes their account only who it was goes
--   (null from then on), so a household that stays still knows the file.
-- Waiting for a table lock is bounded: a busy table aborts the step cleanly, to be retried.
set local lock_timeout = '5s';

create table private.wijnkelder_imports (
  household_id uuid        not null references public.households on delete cascade,
  key          uuid        not null,
  file_hash    text        not null check (file_hash ~ '^[0-9a-f]{64}$'),
  -- null once their account is deleted: the bottles stay in the household, and so does what is known of the file
  imported_by  uuid        references auth.users on delete set null,
  -- whole numbers only (private.scan_counts_ok, 20261210000060); null only inside the transaction that claims the key
  counts       jsonb       check (counts is null or private.scan_counts_ok(counts)),
  created_at   timestamptz not null default now(),
  primary key (household_id, key)
);
create index wijnkelder_imports_file_idx on private.wijnkelder_imports (household_id, file_hash, created_at desc);
create index wijnkelder_imports_person_idx on private.wijnkelder_imports (imported_by);
alter table private.wijnkelder_imports enable row level security;
revoke all on private.wijnkelder_imports from public, anon, authenticated, service_role;

-- What a member may know of an import: its key, when, whether it was their own (never who else; not theirs when that
-- person's account is gone), and the counts.
create function private.wijnkelder_import_said(r private.wijnkelder_imports) returns jsonb
  language sql stable security definer set search_path = '' as $$
  select pg_catalog.jsonb_build_object('key', r.key, 'at', r.created_at, 'mine', coalesce(r.imported_by = auth.uid(), false),
                                       'counts', r.counts)
$$;

-- Claims the key for the signed-in person's household, or says why nothing may be added. Null = claimed, go on.
create function private.wijnkelder_import_claim(p_household uuid, p_key uuid, p_file_hash text, p_seen uuid)
  returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  r private.wijnkelder_imports;
begin
  if not private.is_household_member(p_household) then
    raise exception 'not_a_member' using errcode = '42501';
  end if;
  -- One import into a household at a time. Each statement after this one sees what the import before it committed.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('cellr.wijnkelder_import:' || p_household::text, 0));
  -- Asked again: whoever waited here behind a long import may have been taken out of the household meanwhile, and is then
  -- told nothing of it and claims nothing. (Asked before the lock too, so that a stranger never takes or waits for it.)
  if not private.is_household_member(p_household) then
    raise exception 'not_a_member' using errcode = '42501';
  end if;
  select * into r from private.wijnkelder_imports where household_id = p_household and key = p_key;
  if found then
    return pg_catalog.jsonb_build_object(
      'status', case when r.file_hash = p_file_hash then 'replayed' else 'mismatch' end,
      'import', private.wijnkelder_import_said(r));
  end if;
  select * into r from private.wijnkelder_imports where household_id = p_household and file_hash = p_file_hash
   order by created_at desc, key limit 1;
  if found and r.key is distinct from p_seen then
    return pg_catalog.jsonb_build_object('status', 'same_file', 'import', private.wijnkelder_import_said(r));
  end if;
  -- A generous end to it, counted under the lock and after the answers that add nothing.
  if (select count(*) from private.wijnkelder_imports
       where household_id = p_household and created_at > pg_catalog.clock_timestamp() - interval '24 hours') >= 20 then
    raise exception 'too_many_imports' using errcode = '54000';
  end if;
  -- the time after the lock: of two imports that waited for each other the later one is the newest
  insert into private.wijnkelder_imports (household_id, key, file_hash, imported_by, created_at)
    values (p_household, p_key, p_file_hash, auth.uid(), pg_catalog.clock_timestamp());
  return null;
end $$;

-- Stores the counts under a key claimed in this same transaction, and answers it as it is told from now on.
create function private.wijnkelder_import_store(p_household uuid, p_key uuid, p_counts jsonb)
  returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  r private.wijnkelder_imports;
begin
  update private.wijnkelder_imports set counts = p_counts
   where household_id = p_household and key = p_key and imported_by = auth.uid() and counts is null
  returning * into r;
  if not found then
    raise exception 'key_not_claimed' using errcode = '22023';
  end if;
  return private.wijnkelder_import_said(r);
end $$;

-- What is known, for a member of the household: the import with this key, the newest one of this file (either may be left
-- out), and whether one is being written right now. Not known and not running means: not in. A request still under way
-- before its transaction is not seen here; sending the same key again is safe at any moment.
create function public.wijnkelder_import_lookup(p_household uuid, p_key uuid, p_file_hash text) returns jsonb
  language plpgsql volatile security definer set search_path = '' as $$
declare
  busy boolean;
  by_key private.wijnkelder_imports;
  by_file private.wijnkelder_imports;
begin
  if p_household is null then
    raise exception 'invalid_arguments' using errcode = '22023';
  end if;
  if not private.is_household_member(p_household) then
    raise exception 'not_a_member' using errcode = '42501';
  end if;
  -- shared, so two people looking at once do not take each other for an import; first, so what follows is read after it
  busy := not pg_catalog.pg_try_advisory_xact_lock_shared(
    pg_catalog.hashtextextended('cellr.wijnkelder_import:' || p_household::text, 0));
  select * into by_key from private.wijnkelder_imports where household_id = p_household and key = p_key;
  select * into by_file from private.wijnkelder_imports where household_id = p_household and file_hash = p_file_hash
   order by created_at desc, key limit 1;
  return pg_catalog.jsonb_build_object(
    'running', busy,
    'key', case when by_key.key is null then null
                else private.wijnkelder_import_said(by_key) || pg_catalog.jsonb_build_object('hash', by_key.file_hash) end,
    'file', case when by_file.key is null then null else private.wijnkelder_import_said(by_file) end);
end $$;

-- Brings a planned import in, once. SECURITY INVOKER: every row is written as the signed-in person, under the same
-- row-level security, column grants and triggers as the app's own writes; only the claim is not theirs to write.
-- p_plan (the numbers "unit" and "bottle" count from 0, in the order of their lists):
--   {"wines":<how many>,
--    "units":[{"label","kind","rows","cols"}],
--    "bottles":[{"vintage_id","format_ml","unit","loc_row","loc_col","purchase_price_cents","currency","purchased_at",
--                "purchased_from","notes","opened","opened_at"}],
--    "tastings":[{"vintage_id","bottle","score","note","tasted_at"}],
--    "favorites":[<wine id>], "wishes":[{"wine_id","year","note","max_price_cents"}],
--    "values":[{"vintage_id","my_value_cents"}]}
-- A wish that is on the list already stays as it is, and an own value that was given already is not replaced.
-- Answers {"status":"added"|"replayed"|"same_file"|"mismatch","import":{"key","at","mine","counts"}}; only "added" wrote
-- anything. Any error undoes the whole call, the claim included; too_many_imports (54000) is the 21st in 24 hours.
--
-- statement_timeout: only for a call through the API, where PostgREST sets a function's own timeout before it runs it
-- (Postgres itself would not apply it to a statement already under way). scripts/real-stack-smoke.mjs shows that on the
-- real stack, and prints how long the largest import takes there. 5000 bottles alone stay within the API's default
-- (8 seconds; supabase/tests/99_wijnkelder_import_once.test.sql checks that), but with as many wishes and own values as
-- the app allows it can take longer than that.
create function public.import_wijnkelder_once(p_household uuid, p_key uuid, p_file_hash text, p_seen uuid, p_plan jsonb)
  returns jsonb language plpgsql volatile security invoker set search_path = '' set statement_timeout = '45s' as $$
declare
  prior      jsonb;
  the_cellar uuid;
  unit_ids   uuid[] := '{}';
  bottle_ids uuid[] := '{}';
  one        uuid;
  u          record;
  next_one   record;
  n_opened   int; n_tastings int; n_wishes int; n_values int;
begin
  if p_household is null or p_key is null or p_file_hash is null or p_file_hash !~ '^[0-9a-f]{64}$'
     or p_plan is null or jsonb_typeof(p_plan) <> 'object'
     or jsonb_typeof(p_plan->'wines') is distinct from 'number'
     or exists (select 1 from (values ('units', 500), ('bottles', 5000), ('tastings', 20000), ('favorites', 10000),
                                      ('wishes', 5000), ('values', 10000)) l(list, most)
                 where case when jsonb_typeof(p_plan->l.list) = 'array'
                            then jsonb_array_length(p_plan->l.list) > l.most else true end) then
    raise exception 'invalid_arguments' using errcode = '22023';
  end if;

  prior := private.wijnkelder_import_claim(p_household, p_key, p_file_hash, p_seen);
  if prior is not null then return prior; end if;

  -- ---- Places: always new ones, so no spot in them can be taken by anybody else
  if jsonb_array_length(p_plan->'units') > 0 then
    select c.id into the_cellar from public.cellars c where c.household_id = p_household order by c.created_at limit 1;
    if the_cellar is null then
      insert into public.cellars (household_id, name) values (p_household, 'Cellar') returning id into the_cellar;
    end if;
    for u in select e from jsonb_array_elements(p_plan->'units') with ordinality as t(e, n) order by n loop
      insert into public.cellar_locations (cellar_id, household_id, label, kind, grid_rows, grid_cols)
        values (the_cellar, p_household, u.e->>'label', (u.e->>'kind')::public.location_kind,
                (u.e->>'rows')::smallint, (u.e->>'cols')::smallint)
        returning id into one;
      unit_ids := unit_ids || one;
    end loop;
  end if;

  -- ---- Bottles: all as in the cellar first (the only way in for a member). One at a time, so that the n-th id is the
  -- n-th bottle's for certain: which one is opened and which one a tasting is of goes by that number, and one INSERT for
  -- all of them promises no order for the ids it returns. (A member may not choose a bottle's id, and that stays so.)
  for next_one in
    select b.* from rows from (jsonb_to_recordset(p_plan->'bottles')
             as (vintage_id uuid, format_ml int, unit int, loc_row smallint, loc_col smallint,
                 purchase_price_cents int, currency text, purchased_at date, purchased_from text, notes text))
           with ordinality
        as b(vintage_id, format_ml, unit, loc_row, loc_col, purchase_price_cents, currency, purchased_at,
             purchased_from, notes, n)
     order by b.n
  loop
    insert into public.bottles (household_id, vintage_id, format_ml, status, location_id, loc_row, loc_col,
                                purchase_price_cents, currency, purchased_at, purchased_from, notes)
      values (p_household, next_one.vintage_id, coalesce(next_one.format_ml, 750), 'in_cellar',
              unit_ids[next_one.unit + 1], next_one.loc_row, next_one.loc_col, next_one.purchase_price_cents,
              next_one.currency, next_one.purchased_at, next_one.purchased_from, next_one.notes)
      returning id into strict one;
    bottle_ids := bottle_ids || one;
  end loop;

  -- ---- The ones that were drunk before, on the day they were opened
  update public.bottles b set status = 'opened', opened_at = r.opened_at
    from rows from (jsonb_to_recordset(p_plan->'bottles') as (opened boolean, opened_at timestamptz)) with ordinality
      as r(opened, opened_at, n)
   where r.opened and b.id = bottle_ids[r.n::int] and b.household_id = p_household;
  get diagnostics n_opened = row_count;

  -- ---- Stars, opinions, wishes and own values
  insert into public.tastings (household_id, vintage_id, bottle_id, score, note, tasted_at)
    select p_household, r.vintage_id, bottle_ids[r.bottle + 1], r.score, r.note, r.tasted_at
      from jsonb_to_recordset(p_plan->'tastings')
        as r(vintage_id uuid, bottle int, score numeric, note text, tasted_at timestamptz);
  get diagnostics n_tastings = row_count;
  insert into public.favorites (user_id, wine_id)
    select distinct auth.uid(), t.f::uuid from jsonb_array_elements_text(p_plan->'favorites') as t(f)
    on conflict do nothing;
  insert into public.wishlist_items (household_id, wine_id, year, note, max_price_cents)
    select p_household, r.wine_id, r.year, r.note, r.max_price_cents
      from jsonb_to_recordset(p_plan->'wishes') as r(wine_id uuid, year smallint, note text, max_price_cents int)
    on conflict (household_id, wine_id, coalesce(year, 0)) do nothing;
  get diagnostics n_wishes = row_count;
  insert into public.vintage_insights as v (household_id, vintage_id, my_value_cents)
    select distinct on (r.vintage_id) p_household, r.vintage_id, r.my_value_cents
      from jsonb_to_recordset(p_plan->'values') as r(vintage_id uuid, my_value_cents int)
     order by r.vintage_id, r.my_value_cents desc
    on conflict (household_id, vintage_id) do update set my_value_cents = excluded.my_value_cents
     where v.my_value_cents is null;
  get diagnostics n_values = row_count;

  return jsonb_build_object('status', 'added', 'import',
    private.wijnkelder_import_store(p_household, p_key, jsonb_build_object(
      'units', cardinality(unit_ids), 'wines', (p_plan->>'wines')::int,
      'bottles', cardinality(bottle_ids) - n_opened, 'opened', n_opened, 'tastings', n_tastings,
      'favorites', jsonb_array_length(p_plan->'favorites'), 'wishes', n_wishes, 'values', n_values)));
end $$;

revoke all on function private.wijnkelder_import_said(private.wijnkelder_imports),
                       private.wijnkelder_import_claim(uuid, uuid, text, uuid),
                       private.wijnkelder_import_store(uuid, uuid, jsonb),
                       public.wijnkelder_import_lookup(uuid, uuid, text),
                       public.import_wijnkelder_once(uuid, uuid, text, uuid, jsonb)
  from public, anon, authenticated, service_role;
-- The two public ones run for a signed-in person, on their own household only; the claim and its answer are reached
-- through import_wijnkelder_once, which runs as them (the private schema is not in the API).
grant execute on function private.wijnkelder_import_claim(uuid, uuid, text, uuid),
                          private.wijnkelder_import_store(uuid, uuid, jsonb),
                          public.wijnkelder_import_lookup(uuid, uuid, text),
                          public.import_wijnkelder_once(uuid, uuid, text, uuid, jsonb)
  to authenticated;
