-- Rate limits a person can understand, and an admin can see (Scanner 2.0 rate limit improvement).
--
-- Read-only additions: nothing here changes how a limit is counted or enforced (that stays
-- private.consume_rate_limit, migration 0002), no row is changed (one index is added), and the limits themselves
-- live in the app (apps/web/src/server/ratelimit/service.ts).
--
-- 1. public.rate_limit_retry_after: for the signed-in person only, in how many seconds their next call of one bucket
--    will be allowed under a limit, so a refusal can say "you can go on at 14:32". It reads only the caller's own
--    events (auth.uid()); another person's use is never visible.
-- 2. public.admin_rate_limit_usage: for the server's admin pages only (service role), how much of each bucket was
--    used in a window: calls, people, and the most any one person used. Counts only: no user ids, no times.

create function public.rate_limit_retry_after(p_bucket text, p_limit int, p_window_seconds int) returns int
  language plpgsql stable security definer set search_path = '' as $$
declare
  edge timestamptz;
begin
  if auth.uid() is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if p_bucket !~ '^[a-z0-9_:.-]{1,64}$' or p_limit not between 1 and 100000
     or p_window_seconds not between 1 and 86400 then
    raise exception 'invalid_arguments' using errcode = '22023';
  end if;
  -- The next call is allowed once fewer than p_limit calls are left in the window: when the p_limit-th most recent
  -- one leaves it. Right also when more than p_limit are counted (a smaller allowance applies since they were made).
  select e.at into edge
    from private.rate_events e
   where e.user_id = auth.uid()
     and e.bucket = 'app:' || p_bucket
     and e.at >= now() - make_interval(secs => p_window_seconds)
   order by e.at desc
  offset p_limit - 1
   limit 1;
  if edge is null then return 0; end if;
  return greatest(0, ceil(extract(epoch from (edge + make_interval(secs => p_window_seconds) - now()))))::int;
end $$;

revoke all on function public.rate_limit_retry_after(text, int, int) from public, anon;
grant execute on function public.rate_limit_retry_after(text, int, int) to authenticated;

-- The admin overview reads one window across all people: the per-person index cannot serve that, this one can.
create index rate_events_at_idx on private.rate_events (at);

create function public.admin_rate_limit_usage(p_window_seconds int)
  returns table (bucket text, calls bigint, people bigint, busiest bigint)
  language plpgsql stable security definer set search_path = '' as $$
begin
  if p_window_seconds not between 1 and 86400 then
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

revoke all on function public.admin_rate_limit_usage(int) from public, anon, authenticated;
grant execute on function public.admin_rate_limit_usage(int) to service_role;
