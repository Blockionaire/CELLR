-- App budgets use the same event names and sliding counter as 0002. Only the server
-- resolves a person's scan plan. All other budgets and all windows are fixed here.
revoke execute on function public.consume_rate_limit(text, integer, integer)
  from public, anon, authenticated, service_role;

create function private.app_rate_limits()
  returns table (bucket text, budget integer, window_seconds integer)
  language sql immutable set search_path = '' as $$
  values ('events', 120, 60), ('uploads', 60, 3600), ('chat', 60, 3600),
         ('sommelier_engine', 300, 3600), ('export', 10, 3600), ('scans', 40, 3600),
         ('insights', 40, 3600), ('valuations', 30, 3600), ('import', 6, 3600),
         ('purchase_check', 120, 3600), ('feedback', 10, 3600), ('catalog_search', 600, 3600)
$$;
revoke all on function private.app_rate_limits() from public, anon, authenticated, service_role;

-- Retire only unused app counters. Keep current allowances and all internal buckets.
delete from private.rate_events e
 where e.bucket like 'app:%'
   and not exists (select from private.app_rate_limits() r where e.bucket = 'app:' || r.bucket);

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
