-- A household can correct who made a wine it entered itself. One new function for the server's service role,
-- correct_wine_producer, and the wine's identity guard of 0030 with one more narrow way through it. No table, column,
-- policy or right changes, and no row is changed by applying this. Nothing calls it before the server of the same pull
-- request; that server works without it and then does not offer the correction (docs/MIGRATIONS.md, "Release 0100").
--
-- A producer is a row that other wines hang under too: the shared catalogue's, or all of the household's wines by that
-- maker. So nothing is ever renamed here: the one wine is hung under another producer, the household's own or the shared
-- catalogue's, which the server found or made as it does when a wine is added.
--
-- Only a household's own wine, never one of the shared catalogue, and only by somebody who is a member now.
--
-- GOES, because it was looked up, made or verified for the maker that was wrong:
--   vintage_insights          the AI profile (and with it, from 0098 on, the link to a profile shared by everyone)
--   vintage_valuations        the prices looked up
--   valuation_misses          "no price was found", and its wait
--   wine_links                the verified link to a catalogue wine, or the remembered "it is not that one"
--   catalog_evidence          by the trigger of 0024
-- UNLINKED, kept as history: wine_record_origins of a record that names another maker than the new one.
-- DETACHED from its tasting, and kept with its text and the moderator's decision: a review that is hidden or removed (0052).
--   It is about the wine as it was named, so it cannot be published again on this one; the same happens when a tasting moves
--   to another wine.
-- STAYS: the wine's id and address, bottles and their places, tastings, wishes, favourites, photos, grapes, years and
--   alcohol, region and appellation, other names, reminders, and the household's own value.
-- Refused, with nothing changed (the answer says which):
--   shared       a wine of the shared catalogue
--   stale        the maker is not the one the person saw: somebody else changed it
--   conflict     this wine is there already under the right maker (the household's own, or the shared catalogue's): merging
--                the two is what the person wants. The answer names it
--   busy         a price or profile of it is being looked up and paid for right now (0087): the answer would be about the wrong maker
--   reviewed     a member's published review rests on a tasting of it (0052). It names a wine by the maker that was wrong, and its
--                words are its author's: they take it back first
--
-- It uses nothing of 0094-0099 and works before and after each of them.
-- Waiting for a table lock is bounded: a busy database aborts the step cleanly, to be retried.
set local lock_timeout = '5s';

-- ---- 1. The guard: 0030's text, and the second way through ----------------------------------------------------------
create or replace function private.wines_guard_identity() returns trigger
  language plpgsql set search_path = '' as $$
begin
  if new.status is distinct from old.status then raise exception 'status is immutable' using errcode = '23000'; end if;
  if new.owner_household_id is distinct from old.owner_household_id then
    raise exception 'owner_household_id is immutable' using errcode = '23000';
  end if;
  if new.origin is distinct from old.origin then raise exception 'origin is immutable' using errcode = '23000'; end if;
  if new.producer_id is distinct from old.producer_id then
    -- never from a signed-in or anonymous session, and only with a transaction-local flag naming this wine:
    -- inside admin_wine_reassign_producer, to a producer of the same scope; or (0100) inside correct_wine_producer, a
    -- household's own wine to a producer of that household or of the shared catalogue
    if current_user in ('authenticated', 'anon')
       or not ((coalesce(current_setting('cellr.reassign_wine', true), '') = new.id::text
                and exists (select 1 from public.producers p
                             where p.id = new.producer_id and p.status = old.status
                               and p.owner_household_id is not distinct from old.owner_household_id))
               or (coalesce(current_setting('cellr.correct_wine', true), '') = new.id::text
                   and old.status = 'provisional'
                   and exists (select 1 from public.producers p
                                where p.id = new.producer_id
                                  and (p.owner_household_id is null or p.owner_household_id = old.owner_household_id)))) then
      raise exception 'producer_id is immutable' using errcode = '23000';
    end if;
  end if;
  return new;
end $$;

-- ---- 2. The correction ----------------------------------------------------------------------------------------------
-- p_from: the producer the person saw. p_to: the right one. {"result": "..."}, with "wineId" for a conflict.
-- "corrected" is also the answer when the wine already hangs under p_to: a second try after a lost answer.
-- Somebody who may not see the wine gets "not_found", the same as for a wine that is not there.
create function public.correct_wine_producer(p_actor uuid, p_wine_id uuid, p_from uuid, p_to uuid)
  returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  w public.wines;
  hid uuid;
  same_wine uuid;
  maker text;
  v record;
  own_value int;
  since timestamptz;
begin
  select * into w from public.wines x where x.id = p_wine_id;
  if w.id is null or p_actor is null then return jsonb_build_object('result', 'not_found'); end if;
  if w.status = 'canonical' then return jsonb_build_object('result', 'shared'); end if;
  hid := w.owner_household_id;
  if not exists (select 1 from public.household_members m where m.household_id = hid and m.user_id = p_actor) then
    return jsonb_build_object('result', 'not_found');
  end if;
  -- as a merge (0089): this is the person's write, so none begins once their account deletion runs
  perform private.refuse_while_deleting(p_actor);
  perform 1 from public.households h where h.id = hid for key share;
  if not found then return jsonb_build_object('result', 'not_found'); end if;

  -- The order of a merge (0096): the link, the tastings, the years, and then the wine. The years for update: a price, a
  -- profile or a claim being written for one of them holds it, so it is waited for here and seen below, and a new one waits
  -- until this has ended. Twice: what was added while the wine was waited for is held the second time.
  -- 0089's merge takes the wine before the years. On a database without 0096 the two can meet head-on: the database then
  -- undoes one of them whole (40P01), and trying again works.
  for look in 1..2 loop
    perform 1 from public.wine_links l where l.source_wine_id = p_wine_id for update;
    perform 1 from public.tastings t where t.vintage_id in (select y.id from public.wine_vintages y where y.wine_id = p_wine_id)
      order by t.id for update;
    perform 1 from public.wine_vintages y where y.wine_id = p_wine_id order by y.id for update;
    exit when look = 2;
    perform 1 from public.wines x where x.id = p_wine_id for update;
  end loop;
  -- Read again now that it is held: merged into another or deleted in the meantime, it is not there.
  select * into w from public.wines x where x.id = p_wine_id;
  if w.id is null then return jsonb_build_object('result', 'not_found'); end if;
  -- The membership as well, held to the end. A removal under way is not waited for: undone (40001), to be tried again.
  perform 1 from public.household_members m where m.household_id = hid and m.user_id = p_actor for key share skip locked;
  if not found then
    if exists (select 1 from public.household_members m where m.household_id = hid and m.user_id = p_actor) then
      raise exception 'membership_changing' using errcode = '40001';
    end if;
    return jsonb_build_object('result', 'not_found');
  end if;

  if w.producer_id = p_to then return jsonb_build_object('result', 'corrected'); end if;
  if w.producer_id is distinct from p_from then return jsonb_build_object('result', 'stale'); end if;
  select p.normalized_name into maker from public.producers p
   where p.id = p_to and (p.owner_household_id is null or p.owner_household_id = hid) for key share;
  if not found then raise exception 'producer_not_found' using errcode = '22023'; end if;

  -- the household's own before the catalogue's, as when a wine is added
  select o.id into same_wine from public.wines o
   where o.producer_id = p_to and o.normalized_name = w.normalized_name and o.wine_type = w.wine_type and o.id <> w.id
     and (o.owner_household_id is null or o.owner_household_id = hid)
   order by o.owner_household_id nulls last limit 1;
  if same_wine is not null then return jsonb_build_object('result', 'conflict', 'wineId', same_wine); end if;

  -- Held, and only then looked at: a review being published holds its tasting, so it was waited for above, and a new one waits
  -- until this has ended; one being hidden or put back by a moderator is waited for here.
  perform 1 from public.community_reviews r
     join public.tastings t on t.id = r.tasting_id
     join public.wine_vintages y on y.id = t.vintage_id
    where y.wine_id = w.id order by r.id for update of r;
  if exists (select 1 from public.community_reviews r
               join public.tastings t on t.id = r.tasting_id
               join public.wine_vintages y on y.id = t.vintage_id
              where y.wine_id = w.id and r.status = 'published') then
    return jsonb_build_object('result', 'reviewed');
  end if;

  perform 1 from private.ai_spend_claims c where c.vintage_id in (select y.id from public.wine_vintages y where y.wine_id = w.id)
    order by c.household_id, c.vintage_id, c.kind for update;
  if exists (select 1 from private.ai_spend_claims c join public.wine_vintages y on y.id = c.vintage_id
              where y.wine_id = w.id and c.expires_at > clock_timestamp()) then
    return jsonb_build_object('result', 'busy');
  end if;

  perform pg_catalog.set_config('cellr.correct_wine', w.id::text, true);
  begin
    update public.wines set producer_id = p_to where id = w.id;
  exception when unique_violation then
    -- the same wine entered under the right maker at this very moment
    perform pg_catalog.set_config('cellr.correct_wine', '', true);
    return jsonb_build_object('result', 'conflict');
  end;
  perform pg_catalog.set_config('cellr.correct_wine', '', true);

  -- None of them is published (above). Detached, a moderator can no longer put one back, and its text stays.
  update public.community_reviews r set tasting_id = null, updated_at = now()
    from public.tastings t join public.wine_vintages y on y.id = t.vintage_id
   where t.id = r.tasting_id and y.wine_id = w.id and r.status <> 'published';
  delete from public.wine_links where source_wine_id = w.id;
  update public.wine_record_origins o set unlinked_at = now(), unlinked_by = p_actor
   where o.wine_id = w.id and o.unlinked_at is null and private.normalize_text(o.record_producer) is distinct from maker;
  for v in select y.id from public.wine_vintages y where y.wine_id = w.id order by y.id loop
    -- The row is made anew with only what is the household's own, so that nothing said about the old maker is left in it,
    -- whatever columns it has: 0098 adds the link to a shared profile, and this needs no knowledge of that.
    delete from public.vintage_insights i where i.household_id = hid and i.vintage_id = v.id
      returning i.my_value_cents, i.created_at into own_value, since;
    if own_value is not null then
      insert into public.vintage_insights (household_id, vintage_id, my_value_cents, created_at)
      values (hid, v.id, own_value, since);
    end if;
    delete from public.vintage_valuations x where x.household_id = hid and x.vintage_id = v.id;
    delete from public.valuation_misses x where x.household_id = hid and x.vintage_id = v.id;
  end loop;
  return jsonb_build_object('result', 'corrected');
end $$;

revoke all on function public.correct_wine_producer(uuid, uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.correct_wine_producer(uuid, uuid, uuid, uuid) to service_role;
