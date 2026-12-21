-- SEC-3: the remaining findings of the review of SEC-2. CLOSE: apply only after the app of the same pull request is
-- deployed (docs/MIGRATIONS.md §2c). That app already works without this migration: it no longer passes on anyone
-- else's friend code, and it writes wine profiles and valuations with the service role. The app from before it does
-- not: it still writes those as the person, and it needs a friend code for every person it shows.
--
-- 1. A person's friend code is theirs alone. find_person, my_friends and my_recommendations no longer return the
--    code of someone else (my_profile, 0077, returns one's own). find_person still returns the code it was found by:
--    the caller typed it.
-- 2. A household's wine profile (the AI's answer) and its valuation history are written by the server only, after
--    its own checks and budgets: members cannot store a profile, a drinking window, a value or source links of their
--    own making for the rest of the household, nor delete the profile the household paid for (the app never does;
--    merge_wines, security definer, still moves it). Their own value (my_value_cents) stays theirs to set.
-- 3. A drink reminder can be marked known only for a vintage the person's households still hold in a cellar
--    (20261226000076 also counted bottles that were opened, given away or removed).
-- Nothing here repairs data, and every statement can run again. Waiting for a table lock is bounded: a busy table
-- aborts the step cleanly, to be retried.
set local lock_timeout = '5s';

-- ---- 1. Friend codes ----------------------------------------------------------------------------------------------
-- As 20261020000015, except the code: returned only when it is what the caller searched by.
create or replace function public.find_person(p_query text)
  returns table (id uuid, handle text, display_name text, friend_code text, relation text)
  language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); q text := lower(btrim(coalesce(p_query, ''))); v_code text;
begin
  if uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if not private.consume_rate_limit(uid, 'find_person', 60, interval '1 hour') then
    raise exception 'rate_limited' using errcode = '54000';
  end if;
  q := regexp_replace(q, '^@', '');
  v_code := upper(regexp_replace(q, '[^a-z0-9]', '', 'g'));
  return query
    select p.id, p.handle, p.display_name,
           case when p.friend_code = v_code then p.friend_code end,
           coalesce((select case when f.status = 'accepted' then 'friends'
                                 when f.requester = uid then 'requested' else 'incoming' end
                       from public.friendships f
                      where least(f.requester, f.addressee) = least(uid, p.id)
                        and greatest(f.requester, f.addressee) = greatest(uid, p.id)), 'none')
      from public.profiles p
     where p.id <> uid
       and (p.handle = q or p.friend_code = v_code)
     limit 1;
end $$;

-- As 20261020000015, without the other person's code.
create or replace function public.my_friends()
  returns table (friendship_id uuid, user_id uuid, handle text, display_name text, friend_code text,
                 status text, direction text, since timestamptz)
  language sql stable security definer set search_path = '' as $$
  select f.id, p.id, p.handle, p.display_name, null::text, f.status,
         case when f.requester = auth.uid() then 'outgoing' else 'incoming' end,
         coalesce(f.accepted_at, f.created_at)
    from public.friendships f
    join public.profiles p on p.id = case when f.requester = auth.uid() then f.addressee else f.requester end
   where auth.uid() in (f.requester, f.addressee)
   order by f.status, coalesce(f.accepted_at, f.created_at) desc;
$$;

-- As 20261021000016, without the sender's code.
create or replace function public.my_recommendations()
  returns table (id uuid, sender uuid, handle text, display_name text, friend_code text,
                 producer text, wine text, year smallint, wine_type text, region text, country_code text,
                 note text, created_at timestamptz, seen_at timestamptz, saved_at timestamptz)
  language sql stable security definer set search_path = '' as $$
  select r.id, r.sender, p.handle, p.display_name, null::text,
         r.producer, r.wine, r.year, r.wine_type::text, r.region, r.country_code,
         r.note, r.created_at, r.seen_at, r.saved_at
    from public.wine_recommendations r
    join public.profiles p on p.id = r.sender
   where r.recipient = auth.uid()
     and private.are_friends(r.recipient, r.sender)
   order by r.created_at desc
   limit 200;
$$;

-- ---- 2. Wine profiles and valuations: written by the server ------------------------------------------------------
-- The person keeps reading them (RLS as before) and setting the household's own value.
revoke insert (output, model, generated_at), update (output, model, generated_at)
  on public.vintage_insights from authenticated;
drop policy if exists vintage_insights_delete on public.vintage_insights;
revoke delete on public.vintage_insights from authenticated;

drop policy if exists vintage_valuations_insert on public.vintage_valuations;
revoke insert on public.vintage_valuations from authenticated;

-- ---- 3. Drink reminders marked known: bottles still in a cellar --------------------------------------------------
drop policy if exists drink_notices_insert on public.drink_notices;
create policy drink_notices_insert on public.drink_notices for insert to authenticated
  with check (user_id = (select auth.uid())
              and exists (select 1 from public.bottles b
                           where b.vintage_id = drink_notices.vintage_id
                             and b.status = 'in_cellar'
                             and b.household_id = any (((select private.my_household_ids()))::uuid[])));
