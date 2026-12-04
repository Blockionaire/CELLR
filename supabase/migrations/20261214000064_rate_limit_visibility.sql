-- Rate limits a person can understand, and an admin can see (Scanner 2.0 rate limit improvement).
--
-- Read-only additions: nothing here changes how a limit is counted or enforced (that stays
-- private.consume_rate_limit, migration 0002), no table or row is changed, and the limits themselves live in the
-- app (apps/web/src/server/ratelimit/service.ts).
--
-- 1. public.rate_limit_retry_after: for the signed-in person only, in how many seconds their oldest counted call of
--    one bucket leaves its window, so a refusal can say "you can go on at 14:32". It reads only the caller's own
--    events (auth.uid()); another person's use is never visible.
-- 2. public.admin_rate_limit_usage: for the server's admin pages only (service role), how much of each bucket was
--    used in a window: calls, people, and the most any one person used. Counts only: no user ids, no times.

create function public.rate_limit_retry_after(p_bucket text, p_window_seconds int) returns int
  language plpgsql stable security definer set search_path = '' as $$
declare
  oldest timestamptz;
begin
  if auth.uid() is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if p_bucket !~ '^[a-z0-9_:.-]{1,64}$' or p_window_seconds not between 1 and 86400 then
    raise exception 'invalid_arguments' using errcode = '22023';
  end if;
  select min(e.at) into oldest
    from private.rate_events e
   where e.user_id = auth.uid()
     and e.bucket = 'app:' || p_bucket
     and e.at >= now() - make_interval(secs => p_window_seconds);
  if oldest is null then return 0; end if;
  return greatest(0, ceil(extract(epoch from (oldest + make_interval(secs => p_window_seconds) - now()))))::int;
end $$;

revoke all on function public.rate_limit_retry_after(text, int) from public, anon;
grant execute on function public.rate_limit_retry_after(text, int) to authenticated;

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
