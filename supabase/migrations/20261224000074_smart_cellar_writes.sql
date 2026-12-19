-- Layouts, zones and indexed placement go through the server's gate, template
-- validation and membership check. Reads and ordinary single-slot storage keep RLS.
revoke insert (template, cell_capacity, slot_semantics, appearance),
       update (template, cell_capacity, slot_semantics, appearance)
  on public.cellar_locations from public, anon, authenticated;
revoke insert (loc_index), update (loc_index) on public.bottles from public, anon, authenticated;
revoke insert, update, delete on public.cellar_location_zones from public, anon, authenticated;

revoke execute on function
  public.swap_bottles_v2(uuid, uuid, uuid, smallint, smallint, smallint, uuid, uuid, smallint, smallint, smallint),
  public.save_storage_layout(uuid, uuid, public.location_kind, text, text, smallint, smallint, smallint, jsonb, jsonb),
  public.save_storage_layout_v2(uuid, uuid, public.location_kind, text, text, smallint, smallint, smallint, jsonb, jsonb, timestamptz)
  from public, anon, authenticated;
grant execute on function
  public.swap_bottles_v2(uuid, uuid, uuid, smallint, smallint, smallint, uuid, uuid, smallint, smallint, smallint),
  public.save_storage_layout(uuid, uuid, public.location_kind, text, text, smallint, smallint, smallint, jsonb, jsonb),
  public.save_storage_layout_v2(uuid, uuid, public.location_kind, text, text, smallint, smallint, smallint, jsonb, jsonb, timestamptz)
  to service_role;

-- The original editor can still resize a basic place. For a template the web
-- server first applies legacyEditProblem and conditions the change on the template.
create function private.check_template_resize() returns trigger
  language plpgsql security invoker set search_path = '' as $$
begin
  if current_user in ('authenticated', 'anon') and old.template is not null
     and (old.kind, old.grid_rows, old.grid_cols) is distinct from (new.kind, new.grid_rows, new.grid_cols) then
    raise exception 'template_requires_server' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function private.check_template_resize() from public, anon, authenticated, service_role;
create trigger locations_template_resize before update of kind, grid_rows, grid_cols on public.cellar_locations
  for each row execute function private.check_template_resize();

-- 0045 already requires both indices to equal one under lock. A legacy swap
-- therefore preserves them without naming the gated column in the UPDATE.
create or replace function public.swap_bottles(
  p_household uuid,
  p_a uuid, p_a_location uuid, p_a_row smallint, p_a_col smallint,
  p_b uuid, p_b_location uuid, p_b_row smallint, p_b_col smallint
) returns text language plpgsql volatile security invoker set search_path = '' as $$
declare
  a public.bottles%rowtype;
  b public.bottles%rowtype;
  n int;
begin
  if p_a = p_b then return 'invalid'; end if;

  perform 1 from public.bottles x
   where x.id in (p_a, p_b) and x.household_id = p_household
   order by x.id
   for update;
  get diagnostics n = row_count;
  if n <> 2 then return 'not_found'; end if;

  -- read after the lock: the latest committed state, whoever changed it while we waited
  select * into a from public.bottles x where x.id = p_a;
  select * into b from public.bottles x where x.id = p_b;
  if a.status <> 'in_cellar' or b.status <> 'in_cellar'
     or a.location_id is null or b.location_id is null then
    return 'gone';
  end if;
  if (a.location_id, a.loc_row, a.loc_col, a.loc_index) is distinct from (p_a_location, p_a_row, p_a_col, 1::smallint)
     or (b.location_id, b.loc_row, b.loc_col, b.loc_index) is distinct from (p_b_location, p_b_row, p_b_col, 1::smallint) then
    return 'stale';
  end if;

  update public.bottles set location_id = null, loc_row = null, loc_col = null where id = a.id;
  update public.bottles set location_id = a.location_id, loc_row = a.loc_row, loc_col = a.loc_col where id = b.id;
  update public.bottles set location_id = b.location_id, loc_row = b.loc_row, loc_col = b.loc_col where id = a.id;
  return 'swapped';
end $$;
