-- Rate limits that fit digitising a cellar, a refusal that says when to go on, and an admin view of their use
-- (Scanner 2.0 rate limit improvement, #198 renumbered after SEC-1..3).
--
-- Expand only: safe to apply while the app before this release is live, and that app keeps working after it
-- (release order: docs/MIGRATIONS.md §2d). No row is changed; one index is added.
--
-- 1. The app budgets of 0070 with two sizes raised: uploads 60 -> 500 an hour (about three photos per wine) and the
--    default scan allowance 40 -> 200 an hour. Every other budget and every window is unchanged. The server still
--    passes the scan allowance of the person's plan (1-500); the default here only keeps LIMITS and the database
--    in step (apps/web/src/server/ratelimit/limits-parity.test.ts).
-- 2. public.app_rate_limit_retry_after: for the server only (service role), in how many seconds a verified person's
--    next call of one app budget will be allowed, so a refusal can say "you can go on at 14:32". Budget and window
--    come from private.app_rate_limits(), as for consume_app_rate_limit; it reads only that person's events.
-- 3. public.admin_rate_limit_usage: for the server's admin pages only (service role), how much of each bucket was
--    used in a window: calls, people, and the most any one person used. Counts only: no user ids, no times.

-- ---- 1. App budgets ---------------------------------------------------------------------------------------------
-- Keep in sync with LIMITS in apps/web/src/server/ratelimit/service.ts (a unit test compares the two).
create or replace function private.app_rate_limits()
  returns table (bucket text, budget integer, window_seconds integer)
  language sql immutable set search_path = '' as $$
  values ('events', 120, 60), ('uploads', 500, 3600), ('chat', 60, 3600),
         ('sommelier_engine', 300, 3600), ('export', 10, 3600), ('scans', 200, 3600),
         ('insights', 40, 3600), ('valuations', 30, 3600), ('import', 6, 3600),
         ('purchase_check', 120, 3600), ('feedback', 10, 3600), ('catalog_search', 600, 3600)
$$;
revoke all on function private.app_rate_limits() from public, anon, authenticated, service_role;

-- ---- 2. When a refused person can go on -------------------------------------------------------------------------
-- p_user is the verified session subject, supplied by the server; p_scan_limit as in consume_app_rate_limit.
create function public.app_rate_limit_retry_after(p_user uuid, p_bucket text, p_scan_limit integer default null)
  returns integer language plpgsql stable security definer set search_path = '' as $$
declare
  allowance integer;
  seconds integer;
  edge timestamptz;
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
  -- The next call is allowed once fewer than `allowance` calls are left in the window: when the allowance-th most
  -- recent one leaves it. Right also when more are counted (a smaller allowance applies since they were made).
  select e.at into edge
    from private.rate_events e
   where e.user_id = p_user
     and e.bucket = 'app:' || p_bucket
     and e.at >= now() - make_interval(secs => seconds)
   order by e.at desc
  offset allowance - 1
   limit 1;
  if edge is null then return 0; end if;
  return greatest(0, ceil(extract(epoch from (edge + make_interval(secs => seconds) - now()))))::int;
end $$;
revoke all on function public.app_rate_limit_retry_after(uuid, text, integer) from public, anon, authenticated;
grant execute on function public.app_rate_limit_retry_after(uuid, text, integer) to service_role;

-- ---- 3. Use per bucket, for the admin pages ---------------------------------------------------------------------
-- The admin overview reads one window across all people: the per-person index cannot serve that, this one can.
create index rate_events_at_idx on private.rate_events (at);

create function public.admin_rate_limit_usage(p_window_seconds integer)
  returns table (bucket text, calls bigint, people bigint, busiest bigint)
  language plpgsql stable security definer set search_path = '' as $$
begin
  if p_window_seconds is null or p_window_seconds not between 1 and 86400 then
    raise exception 'invalid_arguments' using errcode = '22023';
  end if;
  return query
    select per.bucket, sum(per.n)::bigint, count(*)::bigint, max(per.n)::bigint
      from (select e.bucket, e.user_id, count(*) as n
              from private.rate_events e
             where e.at >= now() - make_interval(secs => p_window_seconds)
             group by e.bucket, e.user_id) per
     group by per.bucket
     order by per.bucket;
end $$;
revoke all on function public.admin_rate_limit_usage(integer) from public, anon, authenticated;
grant execute on function public.admin_rate_limit_usage(integer) to service_role;
