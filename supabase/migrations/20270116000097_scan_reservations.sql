-- A failed scan never counts against the person (B9): the hourly scan budget is reserved atomically before a label
-- is read, and the reservation is given back when the reading failed.
--
-- Expand only: two new functions for the server (service role); no table, row, budget or right changes. Safe to
-- apply while the app before this release is live, and that app keeps working after it (it never calls them). The
-- new app works without them too: it then counts as before (docs/MIGRATIONS.md §2o).
--
-- 1. public.reserve_app_rate_limit: exactly what consume_app_rate_limit does for the `scans` budget (the same budget
--    and window from private.app_rate_limits(), the plan's allowance 1-500, the same per-person lock), but it answers
--    the id of the event it counted, or null when the budget is spent. Only for `scans`.
-- 2. public.release_app_rate_limit: gives one such event back. Only the person's own, only an `app:scans` event, only
--    one reserved in the last 120 seconds (a reading takes at most 60), only once, and at most 20 times per person in
--    any hour: anything else changes nothing and answers false, and the scan then simply counts.
-- The ceiling of give-backs is what keeps a failed scan from being free without end (photos of a table, all hour:
-- each one a paid call). It is fixed here, under the same lock, and depends on no AI budget setting. Each give-back is
-- remembered as an event of its own (bucket `scan_giveback`, outside the `app:` budgets) for one hour.

-- p_user is the verified session subject, supplied by the server; p_scan_limit as in consume_app_rate_limit.
create function public.reserve_app_rate_limit(p_user uuid, p_bucket text, p_scan_limit integer default null)
  returns bigint language plpgsql security definer set search_path = '' as $$
declare
  allowance integer;
  seconds integer;
  counted integer;
  reserved bigint;
begin
  if p_user is null or p_bucket is distinct from 'scans' then
    raise exception 'invalid_arguments' using errcode = '22023';
  end if;
  select budget, window_seconds into allowance, seconds
    from private.app_rate_limits() where bucket = p_bucket;
  if not found then
    raise exception 'invalid_arguments' using errcode = '22023';
  end if;
  if p_scan_limit is not null then
    if p_scan_limit not between 1 and 500 then
      raise exception 'invalid_scan_allowance' using errcode = '22023';
    end if;
    allowance := p_scan_limit;
  end if;
  -- The same lock and the same counting as private.consume_rate_limit, so reservations and plain consumption of
  -- this budget see each other.
  perform pg_advisory_xact_lock(hashtextextended(p_user::text || ':' || 'app:scans', 0));
  delete from private.rate_events
   where user_id = p_user and bucket = 'app:scans' and at < now() - make_interval(secs => seconds);
  select count(*) into counted from private.rate_events where user_id = p_user and bucket = 'app:scans';
  if counted >= allowance then
    return null;
  end if;
  insert into private.rate_events (user_id, bucket) values (p_user, 'app:scans') returning id into reserved;
  return reserved;
end $$;
revoke all on function public.reserve_app_rate_limit(uuid, text, integer) from public, anon, authenticated;
grant execute on function public.reserve_app_rate_limit(uuid, text, integer) to service_role;

create function public.release_app_rate_limit(p_user uuid, p_event bigint)
  returns boolean language plpgsql security definer set search_path = '' as $$
declare
  given integer;
  gone integer;
begin
  if p_user is null or p_event is null then
    raise exception 'invalid_arguments' using errcode = '22023';
  end if;
  -- The scans lock: give-backs, reservations and plain consumption of this person's scans happen one at a time.
  perform pg_advisory_xact_lock(hashtextextended(p_user::text || ':' || 'app:scans', 0));
  delete from private.rate_events
   where user_id = p_user and bucket = 'scan_giveback' and at < now() - interval '1 hour';
  select count(*) into given from private.rate_events where user_id = p_user and bucket = 'scan_giveback';
  if given >= 20 then
    return false;
  end if;
  delete from private.rate_events
   where id = p_event
     and user_id = p_user
     and bucket = 'app:scans'
     and at >= now() - interval '120 seconds';
  get diagnostics gone = row_count;
  if gone = 1 then
    insert into private.rate_events (user_id, bucket) values (p_user, 'scan_giveback');
  end if;
  return gone = 1;
end $$;
revoke all on function public.release_app_rate_limit(uuid, bigint) from public, anon, authenticated;
grant execute on function public.release_app_rate_limit(uuid, bigint) to service_role;
