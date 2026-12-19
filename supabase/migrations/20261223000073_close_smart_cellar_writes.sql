-- Direct-client hardening, step (c): CLOSE gated Smart Cellar writes. Apply only after the app that writes them with
-- the service role (granted in 0070) is deployed (docs/MIGRATIONS.md, "0070-0075"). Layouts, zones and indexed
-- placement then go through the server's gate, template validation and membership check. Reads and ordinary
-- single-slot storage keep row-level security.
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

-- The original editor can still resize a basic place. For a place with a template the web server first applies
-- legacyEditProblem and conditions the change on the template, so a session cannot resize it directly.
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
