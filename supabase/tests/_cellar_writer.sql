-- Exercise the constraints, RLS and lock ordering below the server's write
-- boundary. This test-only role inherits the member policies and has precisely
-- the additional columns and functions needed by these structural tests.
-- The actual client and service grants are tested separately, without this role.
create role test_cellar_writer nologin inherit nobypassrls;
grant authenticated to test_cellar_writer;
grant test_cellar_writer to current_user;
grant insert (template, cell_capacity, slot_semantics, appearance),
      update (template, cell_capacity, slot_semantics, appearance)
  on public.cellar_locations to test_cellar_writer;
grant insert (loc_index), update (loc_index) on public.bottles to test_cellar_writer;
grant insert (location_id, household_id, zone_index, from_row, to_row, purpose, target_temp_c),
      update (zone_index, from_row, to_row, purpose, target_temp_c), delete
  on public.cellar_location_zones to test_cellar_writer;
grant execute on function
  public.swap_bottles_v2(uuid, uuid, uuid, smallint, smallint, smallint, uuid, uuid, smallint, smallint, smallint),
  public.save_storage_layout(uuid, uuid, public.location_kind, text, text, smallint, smallint, smallint, jsonb, jsonb),
  public.save_storage_layout_v2(uuid, uuid, public.location_kind, text, text, smallint, smallint, smallint, jsonb, jsonb, timestamptz)
  to test_cellar_writer;

create function test.as_cellar_writer(n int) returns void language plpgsql as $$
begin
  perform test.as_user(n);
  execute 'set local role test_cellar_writer';
end $$;
grant execute on function test.as_cellar_writer(int) to public;
