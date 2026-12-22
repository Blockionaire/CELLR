-- Direct-client hardening, step (a): EXPAND. Additive only; the app that is live before this release keeps working
-- unchanged. It adds what the new server needs: the app budgets, the push provider check and an `active` flag,
-- and the service role's right to run the layout and swap functions. Everything that closes a client path is in
-- 0071-0075, applied after the new app is deployed (release order: docs/MIGRATIONS.md, "0070-0075").

-- ---- App budgets ------------------------------------------------------------------------------------------------
-- The same event names and sliding counter as 0002. Only the server resolves a person's scan plan; every other
-- budget and every window is fixed here. Keep in sync with LIMITS in apps/web/src/server/ratelimit/service.ts
-- (a unit test compares the two).
create function private.app_rate_limits()
  returns table (bucket text, budget integer, window_seconds integer)
  language sql immutable set search_path = '' as $$
  values ('events', 120, 60), ('uploads', 60, 3600), ('chat', 60, 3600),
         ('sommelier_engine', 300, 3600), ('export', 10, 3600), ('scans', 40, 3600),
         ('insights', 40, 3600), ('valuations', 30, 3600), ('import', 6, 3600),
         ('purchase_check', 120, 3600), ('feedback', 10, 3600), ('catalog_search', 600, 3600)
$$;
revoke all on function private.app_rate_limits() from public, anon, authenticated, service_role;

-- p_user is the verified session subject, supplied by the server.
create function public.consume_app_rate_limit(p_user uuid, p_bucket text, p_scan_limit integer default null)
  returns boolean language plpgsql security definer set search_path = '' as $$
declare
  allowance integer;
  seconds integer;
begin
  select budget, window_seconds into allowance, seconds
    from private.app_rate_limits() where bucket = p_bucket;
  if not found or p_user is null then
    raise exception 'invalid_arguments' using errcode = '22023';
  end if;
  if p_scan_limit is not null then
    if p_bucket <> 'scans' or p_scan_limit not between 1 and 500 then
      raise exception 'invalid_scan_allowance' using errcode = '22023';
    end if;
    allowance := p_scan_limit;
  end if;
  return private.consume_rate_limit(p_user, 'app:' || p_bucket, allowance, make_interval(secs => seconds));
end $$;
revoke all on function public.consume_app_rate_limit(uuid, text, integer) from public, anon, authenticated;
grant execute on function public.consume_app_rate_limit(uuid, text, integer) to service_role;

-- ---- Push registrations -------------------------------------------------------------------------------------------
-- Supported Web Push providers. Keep in sync with apps/web/src/server/push/endpoint.ts. The whole HTTPS authority
-- is matched, and a dot segment (`.`, `..`, or an encoded dot) anywhere in the path is refused.
create function private.push_provider_allowed(endpoint text)
  returns boolean language sql immutable strict set search_path = '' as $$
  select endpoint collate "C" ~
    '^https://(fcm\.googleapis\.com/(fcm/send|wp)/|updates\.push\.services\.mozilla\.com/wpush/v[12]/|web\.push\.apple\.com/|[a-z0-9-]+\.notify\.windows\.com/w/)[A-Za-z0-9_./~?=+%:&-]+$'
     and endpoint collate "C" !~ '/\.{1,2}([/?]|$)'
     and endpoint !~* '%2e'
$$;
revoke all on function private.push_provider_allowed(text) from public, anon, authenticated;
grant execute on function private.push_provider_allowed(text) to service_role;

-- Delivery reads only active registrations. Every existing row starts active, as today.
alter table public.push_subscriptions add column active boolean not null default true;

-- ---- Smart Cellar writes ------------------------------------------------------------------------------------------
-- The new server runs these after its gate, template check and membership check. The members' own grants stay
-- until 0073, so the live app is not affected.
grant execute on function
  public.swap_bottles_v2(uuid, uuid, uuid, smallint, smallint, smallint, uuid, uuid, smallint, smallint, smallint),
  public.save_storage_layout(uuid, uuid, public.location_kind, text, text, smallint, smallint, smallint, jsonb, jsonb),
  public.save_storage_layout_v2(uuid, uuid, public.location_kind, text, text, smallint, smallint, smallint, jsonb, jsonb, timestamptz)
  to service_role;

-- The legacy swap (0045) already requires both indices to equal one under the lock, so it can keep them without
-- naming the slot index in its UPDATE: the same result, and it keeps working once 0073 closes that column.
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
