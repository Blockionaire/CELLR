-- RLS audit, should-fix list (SEC-2), part 3: CLOSE. Apply only after the app that calls the server-only paths of
-- 0077 is deployed (docs/MIGRATIONS.md §2b, step 4). The app before that release still calls what is closed here.

-- ---- 1. Server-only functions -------------------------------------------------------------------------------------
-- The server runs them as the person through their *_as_user calls (0077), after its own budgets and checks.
revoke execute on function
  public.catalog_search(uuid, text, text, text, text, int),
  public.catalog_vintage(uuid, int),
  public.catalog_record_confirmation(uuid, int, uuid),
  public.merge_wines(uuid, uuid),
  public.send_friend_request(uuid),
  public.submit_bottle_photo(uuid, text, int, int, boolean),
  public.submit_bottle_photos(uuid, jsonb, boolean),
  public.withdraw_bottle_photos(uuid)
  from public, anon, authenticated;

-- An unknown person is now an answer, not an error: the budget the attempt spent stays spent (an error undid it, so
-- unknown ids could be tried for free). As 20261226000076 otherwise. The app of §2b reads 'not_found' as not found.
create or replace function public.send_friend_request(p_user uuid) returns text
  language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); f public.friendships;
begin
  if uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if p_user is null or p_user = uid then raise exception 'not_found'; end if;
  if not private.consume_rate_limit(uid, 'friend_request', 30, interval '1 hour') then
    raise exception 'rate_limited' using errcode = '54000';
  end if;
  if not exists (select 1 from public.profiles where id = p_user) then return 'not_found'; end if;
  select * into f from public.friendships
   where least(requester, addressee) = least(uid, p_user)
     and greatest(requester, addressee) = greatest(uid, p_user)
   for update;
  if not found then
    insert into public.friendships (requester, addressee) values (uid, p_user);
    return 'sent';
  end if;
  if f.status = 'pending' and f.addressee = uid then
    update public.friendships set status = 'accepted', accepted_at = now() where id = f.id;
    return 'accepted';
  end if;
  return 'already';
end $$;
revoke execute on function public.send_friend_request(uuid) from public, anon, authenticated;

-- ---- 2. Events and feedback: stored by the server, after its budgets ------------------------------------------------
drop policy analytics_insert on public.analytics_events;
revoke insert on public.analytics_events from authenticated;
drop policy beta_feedback_insert_own on public.beta_feedback;
revoke insert on public.beta_feedback from authenticated;

-- ---- 3. What the server measured: written by the server only ------------------------------------------------------
-- The recognition cache and the label-text measurements of a scan photo (they also named wines and records by id,
-- which told whether an id exists anywhere), and whether a wine profile came from the shared cache. Admin counts
-- are made of them.
revoke insert (fingerprint, cache_result, text_result, text_wine_id, text_year, ocr_ms, lookup_ms, text_record_id)
  on public.bottle_images from authenticated;
revoke insert (cache_result, cache_checked_at), update (cache_result, cache_checked_at)
  on public.vintage_insights from authenticated;

-- ---- 4. Profiles: what a household sees of its members ------------------------------------------------------------
-- Name, picture, handle, language and active household. A person's own friend code and choices are read through
-- my_profile() (0077); nobody reads another member's.
revoke select on public.profiles from authenticated;
grant select (id, display_name, avatar_path, handle, locale, active_household_id) on public.profiles to authenticated;
