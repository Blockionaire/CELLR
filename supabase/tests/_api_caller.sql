-- Exercise the logic of the functions only the server calls (20261228000078 closed them to sessions; the server runs
-- them as the person through their *_as_user calls). This test-only role inherits the member policies and may run
-- precisely those functions, so their checks are tested as a person meets them, never as a plain permission error.
-- What a session itself may run is tested separately, without this role (99_server_calls_close).
create role test_api_caller nologin inherit nobypassrls;
grant authenticated to test_api_caller;
grant test_api_caller to current_user;
grant execute on function
  public.catalog_search(uuid, text, text, text, text, int),
  public.catalog_vintage(uuid, int),
  public.catalog_record_confirmation(uuid, int, uuid),
  public.merge_wines(uuid, uuid),
  public.send_friend_request(uuid),
  public.submit_bottle_photo(uuid, text, int, int, boolean),
  public.submit_bottle_photos(uuid, jsonb, boolean),
  public.withdraw_bottle_photos(uuid)
  to test_api_caller;

create function test.as_api_caller(n int) returns void language plpgsql as $$
begin
  perform test.as_user(n);
  execute 'set local role test_api_caller';
end $$;
grant execute on function test.as_api_caller(int) to public;
