-- RLS audit, should-fix list (SEC-2), part 2: EXPAND. Additive only; the app live before this release keeps
-- working unchanged. It adds what the new server needs to call, as the verified person, the functions that 0078
-- then takes away from signed-in sessions, and one read of a person's own profile. Release order:
-- docs/MIGRATIONS.md §2b.
--
-- Why server-only: each of these trusts what its caller sends, or does work the server meters before it calls:
--   catalog_search                the API's search budget is spent by the server, not by the function
--   catalog_vintage               writes a year of a catalogue wine; the server writes one only for bottles added
--   catalog_record_confirmation   cleans up expired readings for everyone before it checks the caller
--   merge_wines                   the server checks the merge it was asked for before it runs it
--   send_friend_request           the server answers an unknown person without an error (0078)
--   submit_bottle_photo(s)        trust the size, content hash and role of each photo: the server measures them
--   withdraw_bottle_photos        removes the rows; only the server then removes the files

-- ---- Acting as the verified person ------------------------------------------------------------------------------
-- Makes auth.uid() name p_actor for the rest of this transaction, exactly as the API gateway does for a session
-- (both claim settings auth.uid() reads, local to the transaction; the API runs one call per transaction). Only the
-- wrappers below call it, as their owner; no role may call it directly. p_actor is the server's verified session
-- subject, never a client value.
create function private.act_as(p_actor uuid) returns void
  language plpgsql volatile security definer set search_path = '' as $$
begin
  if p_actor is null or not exists (select 1 from auth.users u where u.id = p_actor) then
    raise exception 'invalid_arguments' using errcode = '22023';
  end if;
  perform set_config('request.jwt.claim.sub', p_actor::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', p_actor, 'role', 'authenticated')::text, true);
end $$;
revoke all on function private.act_as(uuid) from public, anon, authenticated, service_role;

-- ---- The server's calls, as the person (service role only) ------------------------------------------------------
-- Each runs the function people call today, unchanged, for p_actor: the same checks, budgets and answers.

create function public.catalog_search_as_user(p_actor uuid, p_household_id uuid, p_query text,
                                              p_type text default null, p_country text default null,
                                              p_region text default null, p_limit int default 10)
  returns table (result_kind text, wine_id uuid, record_id uuid, producer text, name text, matched_alias text,
                 wine_type text, country_code text, region text, source text, verified boolean, match text,
                 score real, bottles int, provider_id text, provider_name text, attribution text, license text,
                 license_url text, provider_scope text, modified boolean, vintages smallint[])
  language plpgsql volatile security definer set search_path = '' as $$
begin
  perform private.act_as(p_actor);
  return query select * from public.catalog_search(p_household_id, p_query, p_type, p_country, p_region, p_limit);
end $$;

create function public.catalog_vintage_as_user(p_actor uuid, p_wine_id uuid, p_year int) returns uuid
  language plpgsql volatile security definer set search_path = '' as $$
begin
  perform private.act_as(p_actor);
  return public.catalog_vintage(p_wine_id, p_year);
end $$;

create function public.catalog_record_confirmation_as_user(p_actor uuid, p_wine_id uuid, p_year int,
                                                           p_image_id uuid default null) returns text
  language plpgsql volatile security definer set search_path = '' as $$
begin
  perform private.act_as(p_actor);
  return public.catalog_record_confirmation(p_wine_id, p_year, p_image_id);
end $$;

create function public.merge_wines_as_user(p_actor uuid, p_source uuid, p_target uuid) returns int
  language plpgsql volatile security definer set search_path = '' as $$
begin
  perform private.act_as(p_actor);
  return public.merge_wines(p_source, p_target);
end $$;

create function public.send_friend_request_as_user(p_actor uuid, p_user uuid) returns text
  language plpgsql volatile security definer set search_path = '' as $$
begin
  perform private.act_as(p_actor);
  return public.send_friend_request(p_user);
end $$;

create function public.submit_bottle_photos_as_user(p_actor uuid, p_vintage_id uuid, p_photos jsonb,
                                                    p_consent boolean) returns jsonb
  language plpgsql volatile security definer set search_path = '' as $$
begin
  perform private.act_as(p_actor);
  return public.submit_bottle_photos(p_vintage_id, p_photos, p_consent);
end $$;

create function public.withdraw_bottle_photos_as_user(p_actor uuid, p_submission_id uuid) returns jsonb
  language plpgsql volatile security definer set search_path = '' as $$
begin
  perform private.act_as(p_actor);
  return public.withdraw_bottle_photos(p_submission_id);
end $$;

revoke all on function
  public.catalog_search_as_user(uuid, uuid, text, text, text, text, int),
  public.catalog_vintage_as_user(uuid, uuid, int),
  public.catalog_record_confirmation_as_user(uuid, uuid, int, uuid),
  public.merge_wines_as_user(uuid, uuid, uuid),
  public.send_friend_request_as_user(uuid, uuid),
  public.submit_bottle_photos_as_user(uuid, uuid, jsonb, boolean),
  public.withdraw_bottle_photos_as_user(uuid, uuid)
  from public, anon, authenticated;
grant execute on function
  public.catalog_search_as_user(uuid, uuid, text, text, text, text, int),
  public.catalog_vintage_as_user(uuid, uuid, int),
  public.catalog_record_confirmation_as_user(uuid, uuid, int, uuid),
  public.merge_wines_as_user(uuid, uuid, uuid),
  public.send_friend_request_as_user(uuid, uuid),
  public.submit_bottle_photos_as_user(uuid, uuid, jsonb, boolean),
  public.withdraw_bottle_photos_as_user(uuid, uuid)
  to service_role;

-- ---- A person's own profile ---------------------------------------------------------------------------------------
-- 0078 lets people read only the columns a household shows of its members (name, picture, handle, language and
-- active household). Their own friend code and choices are read here, for the caller's own row only.
create function public.my_profile()
  returns table (id uuid, display_name text, avatar_path text, locale text, active_household_id uuid, handle text,
                 friend_code text, catalog_contribute boolean)
  language sql stable security definer set search_path = '' as $$
  select p.id, p.display_name, p.avatar_path, p.locale, p.active_household_id, p.handle, p.friend_code,
         p.catalog_contribute
    from public.profiles p where p.id = (select auth.uid())
$$;
revoke all on function public.my_profile() from public, anon;
grant execute on function public.my_profile() to authenticated, service_role;
