-- =====================================================================
-- 0060 Scanner 2.0: scan plans, batch sessions, and adding bottles exactly once
-- =====================================================================
-- ADDITIVE: four new tables in `private` (not reachable through the API), twelve new functions and one pg_cron job.
-- Nothing that exists changes; no existing row is rewritten. Applying this switches NOTHING on by itself: until the
-- app is told otherwise (CELLR_BULK_SCAN, docs/sprints/scanner-2/ENTITLEMENTS-AND-COSTS.md) batch scanning stays
-- open to everyone, as before.
--
-- 1. THE PLAN of a household for the scanner: 'free' or 'premium' (private.household_scan_plans). A household
--    without a row is 'free'. No screen changes a plan and nothing here sells one: someone with database access
--    grants Premium with  select public.scan_plan_set('<household id>', 'premium');  (service role or SQL editor).
--    The row also counts the batches a free household started on the deployment's intro allowance.
-- 2. A SCAN SESSION is one batch ("Bulk Scan") on the server (private.scan_sessions): who started it, how many
--    DIFFERENT photos it took (at most 30, enforced here whatever the client does: the screen holds 20 at a time,
--    and a photo that was removed or retaken keeps counting, so there is room for 10 retakes), how often they were read and
--    which step answered each reading (the paid model, the recognition cache, the label text). A photo is known by
--    an id the client makes up for it (private.scan_session_items): reading the same photo again is not a new
--    photo, and one photo is read at most 3 times, so retries are bounded too (at most 90 readings a batch).
--    The session itself holds COUNTS AND IDS ONLY: no label text, no wine, no photo, no file name. Written only by
--    the app's server with the service role, after it has established who is asking. One person has at most one open
--    session per household.
--    ONE EXCEPTION, and a short-lived one: THE ANSWER of a photo's latest settled reading is kept with the photo
--    (scan_session_items.image_id, .result: what POST /api/v1/scans answered, i.e. the label facts read and the
--    wines it may be), so a batch whose answer never reached the device (the tab was closed, the connection dropped)
--    gets it back from public.scan_session_items instead of paying for a second reading. It is the household's own
--    reading of its own photo, at most 16 kB, and it is cleared when the batch is completed, by the daily purge
--    once the batch is no longer open, and with the session.
--      open       takes photos until it has 30, is completed, is replaced by a new one, or 7 days pass
--      completed  the person finished the batch; `summary` holds what it came to (five counts)
--      expired    closed without being completed: its 7 days passed, or the person started another batch
-- 3. ADDING BOTTLES EXACTLY ONCE (private.bottle_add_requests, public.add_bottles_once). The client sends a key
--    with an "add"; a retry with the same key adds nothing and gets the first answer back. The key is claimed, the
--    bottles are inserted and the answer is stored in ONE transaction, as the signed-in person under their own
--    row-level security (the insert is exactly the one the app did before). When the insert fails, e.g. because a
--    rack spot was just taken (23505), everything is undone, the key included, and the error surfaces unchanged.
--    The stored answer holds bottle ids and placement numbers, nothing else.
--
-- RETENTION (public.scan_sessions_purge, daily by pg_cron):
--    * sessions: an open one past its 7 days becomes 'expired'; a session is DELETED 30 days after it was completed
--      or expired. The plan row and its counter stay (they are the entitlement, not usage history).
--    * stored answers of readings: cleared when the batch is completed; of a batch that expired or was replaced, by
--      the next daily purge (so a batch replaced by accident can still be recovered that day). Never kept longer
--      than the batch is open (7 days) plus a day.
--    * add-request keys: deleted 30 days after they were made. A retry later than that would add again, so this is
--      kept well above what a device holds on to: it forgets a batch, and its keys, 7 days after it was last
--      touched and in any case 14 days after it was started.
--    * everything goes with the household (cascade); a session also goes with the account of who started it.
--
-- Who can reach what: the session and plan functions are for the service role only. The add-request functions
-- (add_bottles_once, bottle_add_lookup, bottle_adds_known) are for signed-in people and check membership of the household themselves. anon can call nothing. Nobody but the
-- functions reads or writes the four tables, the service role included (00_hygiene and 99_scan_sessions tests).
--
-- Rollback (only if this was applied and must go; drops batch history, plans and keys, and no bottle):
--   select cron.unschedule('scan-sessions-purge');
--   drop function public.scan_session_start(uuid, uuid, text, int), public.scan_session_note(uuid, uuid, uuid, uuid),
--     public.scan_session_record(uuid, uuid, uuid, uuid, text, uuid, jsonb),
--     public.scan_session_items(uuid, uuid, uuid), public.bottle_adds_known(uuid, uuid[]),
--     public.scan_session_complete(uuid, uuid, uuid, jsonb),
--     public.scan_plan_of(uuid), public.scan_plan_set(uuid, text), public.scan_sessions_purge(),
--     public.add_bottles_once(uuid, uuid, text, jsonb, jsonb), public.bottle_add_lookup(uuid, uuid);
--   drop function private.bottle_add_claim(uuid, uuid, text), private.bottle_add_store(uuid, uuid, jsonb);
--   drop table private.bottle_add_requests, private.scan_session_items, private.scan_sessions,
--     private.household_scan_plans;
--   drop function private.scan_counts_ok(jsonb);
-- Roll the APP back first (or leave CELLR_BULK_SCAN unset): without these functions the app scans and adds exactly
-- as it did before this migration.

-- ---- 1. Tables ------------------------------------------------------------------------------------------------

-- A summary or a stored answer's numbers: a flat object of at most 8 short keys with whole numbers from 0 to
-- 100 000. No text can get in, so no wine name or note can end up in a session.
create function private.scan_counts_ok(d jsonb) returns boolean
  language sql immutable set search_path = '' as $$
  -- CASE: the object checks run only on an object (SQL does not promise the order of AND)
  select case when d is null or jsonb_typeof(d) <> 'object' then false else
    (select count(*) from jsonb_object_keys(d)) <= 8
    and not exists (
      select 1 from jsonb_each(d) e
       where e.key !~ '^[a-zA-Z]{1,24}$'
          or case when jsonb_typeof(e.value) = 'number' and e.value::text ~ '^[0-9]{1,6}$'
                  then (e.value::text)::int > 100000 else true end)
  end
$$;
-- signed-in people reach it only through public.add_bottles_once, which runs as them
revoke all on function private.scan_counts_ok(jsonb) from public, anon;
grant execute on function private.scan_counts_ok(jsonb) to authenticated, service_role;

create table private.household_scan_plans (
  household_id         uuid primary key references public.households on delete cascade,
  plan                 text not null default 'free' check (plan in ('free', 'premium')),
  -- Batches started on the intro allowance: counted only when that allowance is what let the batch through (a free
  -- household under the 'premium' policy). Batches under the 'open' policy or with Premium do not use it up.
  bulk_batches_started int not null default 0 check (bulk_batches_started >= 0),
  updated_at           timestamptz not null default now()
);

create table private.scan_sessions (
  id           uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households on delete cascade,
  created_by   uuid not null references auth.users on delete cascade,
  status       text not null default 'open' check (status in ('open', 'completed', 'expired')),
  -- different photos (items) taken, and how often they were read in all (a photo is read at most 3 times)
  photo_count  int not null default 0 check (photo_count between 0 and 30),
  readings     int not null default 0 check (readings between 0 and 90),
  -- readings whose answer is not recorded yet: taken by scan_session_note, settled by scan_session_record
  pending      int not null default 0 check (pending >= 0),
  model_calls  int not null default 0 check (model_calls >= 0),
  cache_hits   int not null default 0 check (cache_hits >= 0),
  text_hits    int not null default 0 check (text_hits >= 0),
  summary      jsonb check (summary is null or private.scan_counts_ok(summary)),
  created_at   timestamptz not null default now(),
  completed_at timestamptz,
  expires_at   timestamptz not null default now() + interval '7 days',
  -- a reading is answered by one step at most: the counters can never add up to more than the readings taken
  constraint scan_sessions_counters check (model_calls + cache_hits + text_hits + pending <= readings),
  constraint scan_sessions_readings check (readings between photo_count and photo_count * 3),
  constraint scan_sessions_completed check ((status = 'completed') = (completed_at is not null))
);
-- one open batch per person per household: a second start cannot slip in next to it
create unique index scan_sessions_one_open on private.scan_sessions (household_id, created_by)
  where status = 'open';
create index scan_sessions_household_idx on private.scan_sessions (household_id, created_at desc);
create index scan_sessions_created_by_idx on private.scan_sessions (created_by);
create index scan_sessions_expiry_idx on private.scan_sessions (expires_at);

-- The photos of a batch: an id the client made up for each (the same id it later sends as the key of the "add"),
-- and how often that photo was read. Nothing else is known about a photo here.
--
-- `image_id` / `result`: the answer of the photo's latest settled reading (see scan_session_record), kept only so
-- that a device which never received it can get it back without a second paid reading. The household's own label
-- reading, bounded, and cleared as soon as the batch is done (the header's RETENTION).
create table private.scan_session_items (
  session_id uuid not null references private.scan_sessions on delete cascade,
  item       uuid not null,
  readings   int not null default 1 check (readings between 1 and 3),
  -- the stored photo that reading belongs to (public.bottle_images); no foreign key: an answer whose photo is gone
  -- is simply not handed out any more (scan_session_items)
  image_id   uuid,
  result     jsonb check (result is null or (jsonb_typeof(result) = 'object' and octet_length(result::text) <= 16384)),
  primary key (session_id, item),
  constraint scan_session_items_answer check ((result is null) = (image_id is null))
);

create table private.bottle_add_requests (
  household_id uuid not null references public.households on delete cascade,
  key          uuid not null,
  -- SHA-256 (hex) of what was asked, made by the app: the same key with another request is refused, not replayed
  request_hash text not null check (request_hash ~ '^[0-9a-f]{64}$'),
  -- null only inside the transaction that claims the key; a committed row always has its answer
  result       jsonb check (result is null or pg_column_size(result) <= 8192),
  created_at   timestamptz not null default now(),
  primary key (household_id, key)
);
create index bottle_add_requests_created_idx on private.bottle_add_requests (created_at);

alter table private.household_scan_plans enable row level security;
alter table private.scan_sessions        enable row level security;
alter table private.scan_session_items   enable row level security;
alter table private.bottle_add_requests  enable row level security;
-- no policies and no grants: only the functions below (owned by the migration's role) touch these tables
revoke all on private.household_scan_plans, private.scan_sessions, private.scan_session_items,
  private.bottle_add_requests from public, anon, authenticated, service_role;

-- ---- 2. The plan ----------------------------------------------------------------------------------------------

-- The plan of a household and the intro batches it used. A household without a row is 'free' with none used;
-- reading never creates the row.
create function public.scan_plan_of(p_household uuid) returns jsonb
  language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'plan', coalesce((select p.plan from private.household_scan_plans p where p.household_id = p_household), 'free'),
    'batchesStarted', coalesce((select p.bulk_batches_started from private.household_scan_plans p
                                 where p.household_id = p_household), 0))
$$;

-- Grants or takes away Premium. The only way a plan changes; there is no screen for it. Answers the plan now set.
create function public.scan_plan_set(p_household uuid, p_plan text) returns text
  language plpgsql volatile security definer set search_path = '' as $$
begin
  if p_household is null or p_plan is null or p_plan not in ('free', 'premium') then
    raise exception 'invalid_arguments' using errcode = '22023';
  end if;
  if not exists (select 1 from public.households h where h.id = p_household) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  insert into private.household_scan_plans (household_id, plan) values (p_household, p_plan)
    on conflict (household_id) do update set plan = excluded.plan, updated_at = now();
  return p_plan;
end $$;

-- ---- 3. Sessions ----------------------------------------------------------------------------------------------

-- Starts a batch for p_user in p_household, under the deployment's policy. One transaction, serialised per
-- household by the lock on its plan row, so two starts at once cannot both take the last intro batch.
--
-- The rule is the app's `scanAccessOf` (packages/domain/src/scan-plan.ts): policy 'open' lets everyone through;
-- policy 'premium' lets Premium through, and a free household while it started fewer batches than the intro
-- allowance (that start is then counted).
--
-- A person has one open batch at a time:
--   * an open batch that took no photo yet is handed back as it is ("reused": a double tap or a retry of the start
--     does not use up a second intro batch);
--   * an open batch that already took photos is closed ('expired') and a new one starts. Starting is saying "a new
--     batch": the old one takes no more photos.
--
-- "limit" is what the screen holds at a time (20); the session itself takes 30 different photos (scan_session_note).
-- Answers {"ok":true,"id",..,"limit":20,"expiresAt",..,"reused":bool} or {"ok":false,"reason":..} with reason
-- 'not_member' (p_user does not belong to p_household) or 'premium_required'.
create function public.scan_session_start(p_household uuid, p_user uuid, p_policy text, p_intro_allowance int)
  returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_plan    text;
  v_started int;
  s         private.scan_sessions;
begin
  if p_household is null or p_user is null or p_policy is null or p_policy not in ('open', 'premium')
     or p_intro_allowance is null or p_intro_allowance < 0 or p_intro_allowance > 100 then
    raise exception 'invalid_arguments' using errcode = '22023';
  end if;
  if not exists (select 1 from public.household_members m
                  where m.household_id = p_household and m.user_id = p_user) then
    return jsonb_build_object('ok', false, 'reason', 'not_member');
  end if;

  insert into private.household_scan_plans (household_id) values (p_household)
    on conflict (household_id) do nothing;
  select p.plan, p.bulk_batches_started into v_plan, v_started
    from private.household_scan_plans p where p.household_id = p_household for update;

  -- a batch whose time is up is closed first, whenever the daily job happens to run
  update private.scan_sessions set status = 'expired'
   where household_id = p_household and created_by = p_user and status = 'open' and expires_at <= now();

  select * into s from private.scan_sessions
   where household_id = p_household and created_by = p_user and status = 'open' and photo_count = 0;
  if found then
    return jsonb_build_object('ok', true, 'id', s.id, 'limit', 20, 'expiresAt', s.expires_at, 'reused', true);
  end if;

  if not (p_policy = 'open' or v_plan = 'premium' or v_started < p_intro_allowance) then
    return jsonb_build_object('ok', false, 'reason', 'premium_required');
  end if;

  -- the batch this one replaces takes no more photos; its retention counts from now
  update private.scan_sessions set status = 'expired', expires_at = least(expires_at, now())
   where household_id = p_household and created_by = p_user and status = 'open';
  if p_policy = 'premium' and v_plan <> 'premium' then
    update private.household_scan_plans
       set bulk_batches_started = bulk_batches_started + 1, updated_at = now()
     where household_id = p_household;
  end if;
  insert into private.scan_sessions (household_id, created_by) values (p_household, p_user) returning * into s;
  return jsonb_build_object('ok', true, 'id', s.id, 'limit', 20, 'expiresAt', s.expires_at, 'reused', false);
end $$;

-- Takes a reading for photo p_item of the batch, BEFORE anything is spent on it. The batch's row is locked first, so
-- however many photos arrive at once they are counted one after another: the 31st different photo is refused, and
-- so is the 4th reading of one photo. A photo the batch already knows is not a new photo, whatever the batch holds.
-- Answers 'ok', or why not:
--   'not_found'  no such batch for this person in this household (someone else's batch looks exactly like none)
--   'closed'     completed, or replaced by a newer batch
--   'expired'    its 7 days passed
--   'full'       p_item would be its 31st different photo (20 on the screen, 10 retakes)
--   'too_many'   p_item was already read 3 times
create function public.scan_session_note(p_session uuid, p_household uuid, p_user uuid, p_item uuid)
  returns text language plpgsql volatile security definer set search_path = '' as $$
declare
  s private.scan_sessions;
  n int;
begin
  if p_session is null or p_household is null or p_user is null or p_item is null then
    raise exception 'invalid_arguments' using errcode = '22023';
  end if;
  -- someone who left the household can no longer add to a batch they started in it
  if not exists (select 1 from public.household_members m
                  where m.household_id = p_household and m.user_id = p_user) then
    return 'not_found';
  end if;
  select * into s from private.scan_sessions
   where id = p_session and household_id = p_household and created_by = p_user for update;
  if not found then return 'not_found'; end if;
  if s.status <> 'open' then return 'closed'; end if;
  if s.expires_at <= now() then return 'expired'; end if;

  select i.readings into n from private.scan_session_items i where i.session_id = p_session and i.item = p_item;
  if found then
    if n >= 3 then return 'too_many'; end if;
    update private.scan_session_items set readings = readings + 1 where session_id = p_session and item = p_item;
    update private.scan_sessions set readings = readings + 1, pending = pending + 1 where id = p_session;
    return 'ok';
  end if;
  if s.photo_count >= 30 then return 'full'; end if;
  insert into private.scan_session_items (session_id, item) values (p_session, p_item);
  update private.scan_sessions
     set photo_count = photo_count + 1, readings = readings + 1, pending = pending + 1
   where id = p_session;
  return 'ok';
end $$;

-- Says which step answered a reading taken with scan_session_note:
--   'model' | 'cache' | 'text'   counts it (a failed model call counts as 'model': it was made)
--   'none'                       nothing answered (no AI configured, the allowance was used up): counts nothing
--   'void'                       the photo never got as far as being kept: the reading is given back, and with its
--                                only reading the photo's place in the batch
-- A reading is settled once: each note leaves one reading pending and each record takes one away, so a second
-- 'model' for the same reading is not counted (false). Also works on a batch closed in the meantime: the work was
-- done.
--
-- p_image / p_result (both or neither): THE ANSWER of this reading, as the scan answered it, kept with the photo in
-- the same transaction that settles the reading, so "the server answered" and "the answer can be asked again" are
-- one fact. Kept only for a reading that a step answered ('model', 'cache', 'text'), only while the batch is open,
-- only when p_image is a stored photo of this household, and only up to 16 kB; anything else settles the reading
-- exactly as before and leaves the answer of an earlier reading of the photo alone. A newer answer replaces the
-- older one: one answer per photo at most.
create function public.scan_session_record(
  p_session uuid, p_household uuid, p_user uuid, p_item uuid, p_kind text,
  p_image uuid default null, p_result jsonb default null
) returns boolean language plpgsql volatile security definer set search_path = '' as $$
declare
  s private.scan_sessions;
  n int;
begin
  if p_session is null or p_household is null or p_user is null or p_item is null
     or p_kind is null or p_kind not in ('model', 'cache', 'text', 'none', 'void') then
    raise exception 'invalid_arguments' using errcode = '22023';
  end if;
  select * into s from private.scan_sessions
   where id = p_session and household_id = p_household and created_by = p_user for update;
  if not found or s.pending < 1 then return false; end if;
  select i.readings into n from private.scan_session_items i where i.session_id = p_session and i.item = p_item;
  if not found then return false; end if;

  if p_kind = 'void' then
    if n > 1 then
      update private.scan_session_items set readings = readings - 1 where session_id = p_session and item = p_item;
    else
      delete from private.scan_session_items where session_id = p_session and item = p_item;
    end if;
    update private.scan_sessions
       set pending = pending - 1, readings = readings - 1, photo_count = photo_count - (n = 1)::int
     where id = p_session;
    return true;
  end if;
  update private.scan_sessions
     set pending     = pending - 1,
         model_calls = model_calls + (p_kind = 'model')::int,
         cache_hits  = cache_hits  + (p_kind = 'cache')::int,
         text_hits   = text_hits   + (p_kind = 'text')::int
   where id = p_session;
  -- CASE, not AND: the size is only asked of an object
  if p_kind <> 'none' and s.status = 'open' and p_image is not null and p_result is not null
     and (case when jsonb_typeof(p_result) = 'object' then octet_length(p_result::text) <= 16384 else false end)
     and exists (select 1 from public.bottle_images b where b.id = p_image and b.household_id = p_household) then
    update private.scan_session_items set image_id = p_image, result = p_result
     where session_id = p_session and item = p_item;
  end if;
  return true;
end $$;

-- The photos of a batch and the answer kept for each, for the person who started it: what a device asks when it
-- picks a batch up again, BEFORE it would pay for a reading a second time. Same checks as every session function
-- (the person still belongs to the household; the batch is theirs, in that household); someone else's batch looks
-- exactly like none. Also answers for a batch that is no longer open ("status" says so), with whatever answers the
-- clean-up has not cleared yet. An answer whose photo is no longer a stored photo of the household is not handed
-- out. Reads only.
-- Answers {"ok":true,"status":"open"|"completed"|"expired","pending":<readings not settled yet>,
--          "items":[{"item":<uuid>,"readings":1..3,"result":<the stored answer>|null}, ..]}
--      or {"ok":false,"reason":"not_found"}.
create function public.scan_session_items(p_session uuid, p_household uuid, p_user uuid)
  returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  s private.scan_sessions;
begin
  if p_session is null or p_household is null or p_user is null then
    raise exception 'invalid_arguments' using errcode = '22023';
  end if;
  if not exists (select 1 from public.household_members m
                  where m.household_id = p_household and m.user_id = p_user) then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  select * into s from private.scan_sessions
   where id = p_session and household_id = p_household and created_by = p_user;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  return jsonb_build_object(
    'ok', true, 'status', s.status, 'pending', s.pending,
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
               'item', i.item, 'readings', i.readings,
               'result', case when exists (select 1 from public.bottle_images b
                                            where b.id = i.image_id and b.household_id = p_household)
                              then i.result end)
               order by i.item)
        from private.scan_session_items i where i.session_id = p_session), '[]'::jsonb));
end $$;
revoke all on function public.scan_session_items(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.scan_session_items(uuid, uuid, uuid) to service_role;

-- Which of these add keys (the idempotency keys of POST /api/v1/bottles; a batch photo's key is also its item id
-- above) already have their bottles in, for the signed-in person's own household: [{"key":..,"result":<the stored
-- answer: bottle ids and placement numbers>}, ..], only for the keys that are known. A device that picks a batch
-- up again asks this once, so a photo whose bottles went in just before the tab closed is shown as added instead
-- of "to review". At most 30 keys (a batch holds 20 photos). Reads only; a key older than 30 days is not known any
-- more (scan_sessions_purge). A sibling of public.bottle_add_lookup, which answers for one key.
create function public.bottle_adds_known(p_household uuid, p_keys uuid[]) returns jsonb
  language plpgsql stable security definer set search_path = '' as $$
begin
  if p_household is null or p_keys is null or coalesce(array_length(p_keys, 1), 0) not between 1 and 30 then
    raise exception 'invalid_arguments' using errcode = '22023';
  end if;
  if not private.is_household_member(p_household) then
    raise exception 'not_a_member' using errcode = '42501';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('key', r.key, 'result', r.result) order by r.key)
                     from private.bottle_add_requests r
                    where r.household_id = p_household and r.key = any (p_keys) and r.result is not null),
                  '[]'::jsonb);
end $$;
revoke all on function public.bottle_adds_known(uuid, uuid[]) from public, anon;
grant execute on function public.bottle_adds_known(uuid, uuid[]) to authenticated, service_role;

-- Closes a batch with what it came to (counts only; private.scan_counts_ok), and clears the answers kept for its
-- photos. Completing twice changes nothing and answers the same. Answers {"ok":true,"status":"completed","photoCount",..,"readings",..,"modelCalls",..,
-- "cacheHits",..,"textHits",..} or {"ok":false,"reason":"not_found"|"closed"} ('closed': replaced or expired before it was
-- completed).
create function public.scan_session_complete(p_session uuid, p_household uuid, p_user uuid, p_summary jsonb)
  returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  s private.scan_sessions;
begin
  if p_session is null or p_household is null or p_user is null
     or p_summary is null or not private.scan_counts_ok(p_summary) then
    raise exception 'invalid_arguments' using errcode = '22023';
  end if;
  if not exists (select 1 from public.household_members m
                  where m.household_id = p_household and m.user_id = p_user) then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  update private.scan_sessions
     set status = 'completed', completed_at = now(), summary = p_summary
   where id = p_session and household_id = p_household and created_by = p_user and status = 'open'
  returning * into s;
  if not found then
    select * into s from private.scan_sessions
     where id = p_session and household_id = p_household and created_by = p_user;
    if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
    if s.status <> 'completed' then return jsonb_build_object('ok', false, 'reason', 'closed'); end if;
  else
    -- the batch is done: nothing is left to recover, so the answers kept for that go now
    update private.scan_session_items set image_id = null, result = null
     where session_id = p_session and result is not null;
  end if;
  return jsonb_build_object('ok', true, 'status', s.status, 'photoCount', s.photo_count, 'readings', s.readings,
                            'modelCalls', s.model_calls, 'cacheHits', s.cache_hits, 'textHits', s.text_hits);
end $$;

-- ---- 4. Adding bottles exactly once --------------------------------------------------------------------------

-- Claims a key for the signed-in person's household, or says what was stored under it. Null = claimed now (the
-- caller goes on to insert); otherwise {"hash":..,"result":..} of the first request. Two requests with the same key
-- at once: the second waits here for the first to commit (it then gets the stored answer) or to roll back (it then
-- claims the key itself).
create function private.bottle_add_claim(p_household uuid, p_key uuid, p_request_hash text)
  returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  r private.bottle_add_requests;
begin
  if p_household is null or p_key is null or p_request_hash is null then
    raise exception 'invalid_arguments' using errcode = '22023';
  end if;
  if not private.is_household_member(p_household) then
    raise exception 'not_a_member' using errcode = '42501';
  end if;
  insert into private.bottle_add_requests (household_id, key, request_hash)
    values (p_household, p_key, p_request_hash)
    on conflict (household_id, key) do nothing;
  if found then return null; end if;
  select * into r from private.bottle_add_requests where household_id = p_household and key = p_key;
  return jsonb_build_object('hash', r.request_hash, 'result', r.result);
end $$;

-- Stores the answer under a key claimed in this same transaction (a key that already has its answer is left alone).
create function private.bottle_add_store(p_household uuid, p_key uuid, p_result jsonb)
  returns void language plpgsql volatile security definer set search_path = '' as $$
begin
  if not private.is_household_member(p_household) then
    raise exception 'not_a_member' using errcode = '42501';
  end if;
  update private.bottle_add_requests set result = p_result
   where household_id = p_household and key = p_key and result is null;
  if not found then
    raise exception 'key_not_claimed' using errcode = '22023';
  end if;
end $$;

revoke all on function private.bottle_add_claim(uuid, uuid, text) from public, anon;
revoke all on function private.bottle_add_store(uuid, uuid, jsonb) from public, anon;
grant execute on function private.bottle_add_claim(uuid, uuid, text) to authenticated, service_role;
grant execute on function private.bottle_add_store(uuid, uuid, jsonb) to authenticated, service_role;

-- What was stored under a key, for the signed-in person's own household: {"hash":..,"result":..}, or null when the
-- key is not known (never used, rolled back, or older than 30 days). Asked BEFORE a retry works out where the
-- bottles would go: the spot the first try took is no longer free, and must not turn the retry into a conflict.
create function public.bottle_add_lookup(p_household uuid, p_key uuid) returns jsonb
  language plpgsql stable security definer set search_path = '' as $$
begin
  if p_household is null or p_key is null then
    raise exception 'invalid_arguments' using errcode = '22023';
  end if;
  if not private.is_household_member(p_household) then
    raise exception 'not_a_member' using errcode = '42501';
  end if;
  return (select jsonb_build_object('hash', r.request_hash, 'result', r.result)
            from private.bottle_add_requests r
           where r.household_id = p_household and r.key = p_key and r.result is not null);
end $$;

-- Adds bottles once per key. SECURITY INVOKER: the insert runs as the signed-in person, under the same row-level
-- security, column grants and triggers as the app's plain insert (household membership, a visible vintage, slot
-- bounds, one bottle per spot). p_rows is an array of
--   {"vintage_id","format_ml","location_id","loc_row","loc_col","purchase_price_cents","currency","purchased_at",
--    "purchased_from","notes","front_image_id"}
-- (at most 36, as the app allows per add); p_summary is the placement numbers to keep with the answer (counts only).
-- Answers {"status":"added","result":{..p_summary,"bottleIds":[..]}}, {"status":"replayed","result":<the first
-- answer>} when the key was used before with the same request, or {"status":"mismatch","result":<the first answer>}
-- when it was used for another request. Either way nothing is added: a key only exists once its bottles are in, so a
-- reused key always means "already added", and the caller is told what was added then (also when those bottles were
-- removed since: removed stays removed). Any error (a taken spot: 23505) undoes the whole call, the key included.
create function public.add_bottles_once(
  p_household uuid, p_key uuid, p_request_hash text, p_rows jsonb, p_summary jsonb
) returns jsonb language plpgsql volatile security invoker set search_path = '' as $$
declare
  prior  jsonb;
  ids    uuid[];
  answer jsonb;
  place  uuid;
begin
  if p_household is null or p_key is null
     or p_request_hash is null or p_request_hash !~ '^[0-9a-f]{64}$'
     or p_rows is null or jsonb_typeof(p_rows) <> 'array'
     or jsonb_array_length(p_rows) < 1 or jsonb_array_length(p_rows) > 36
     or p_summary is null or not private.scan_counts_ok(p_summary) then
    raise exception 'invalid_arguments' using errcode = '22023';
  end if;

  prior := private.bottle_add_claim(p_household, p_key, p_request_hash);
  if prior is not null then
    if prior->>'hash' is distinct from p_request_hash then
      return jsonb_build_object('status', 'mismatch', 'result', prior->'result');
    end if;
    return jsonb_build_object('status', 'replayed', 'result', prior->'result');
  end if;

  -- Two adds into the same place take their turn (a lock per place, held until this transaction ends). Without it,
  -- two adds whose spots overlap in another order (one starts on an exact spot the other reaches last) each hold a
  -- spot the other waits for, and the database aborts one of them as a deadlock (scripts/db-add-once-concurrency.sh,
  -- step 11). In turn, the second one simply finds its spot taken (23505), which the app answers by looking again.
  -- Places are locked in one fixed order, so the locks themselves cannot deadlock either.
  for place in
    select distinct (e->>'location_id')::uuid from jsonb_array_elements(p_rows) e
     where e->>'location_id' is not null order by 1
  loop
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('cellr.add_bottles_once:' || place::text, 0));
  end loop;

  with added as (
    insert into public.bottles (household_id, vintage_id, format_ml, status, location_id, loc_row, loc_col,
                                purchase_price_cents, currency, purchased_at, purchased_from, notes, front_image_id)
    select p_household, r.vintage_id, coalesce(r.format_ml, 750), 'in_cellar', r.location_id, r.loc_row, r.loc_col,
           r.purchase_price_cents, r.currency, r.purchased_at, r.purchased_from, r.notes, r.front_image_id
      from rows from (jsonb_to_recordset(p_rows)
             as (vintage_id uuid, format_ml int, location_id uuid, loc_row smallint, loc_col smallint,
                 purchase_price_cents int, currency text, purchased_at date, purchased_from text, notes text,
                 front_image_id uuid)) with ordinality
        as r(vintage_id, format_ml, location_id, loc_row, loc_col, purchase_price_cents, currency, purchased_at,
             purchased_from, notes, front_image_id, n)
     order by r.n
    returning id
  )
  select array_agg(id) into ids from added;

  answer := p_summary || jsonb_build_object('bottleIds', to_jsonb(ids));
  perform private.bottle_add_store(p_household, p_key, answer);
  return jsonb_build_object('status', 'added', 'result', answer);
end $$;

-- ---- 5. Retention ---------------------------------------------------------------------------------------------

-- Closes batches whose 7 days passed, clears the answers kept for the photos of batches that are no longer open,
-- deletes batches 30 days after they were completed or expired, and deletes add-request keys older than 30 days.
-- Answers how many of each.
create function public.scan_sessions_purge() returns jsonb
  language plpgsql volatile security definer set search_path = '' as $$
declare
  n_expired int; n_sessions int; n_keys int; n_answers int;
begin
  update private.scan_sessions set status = 'expired' where status = 'open' and expires_at <= now();
  get diagnostics n_expired = row_count;
  update private.scan_session_items i set image_id = null, result = null
    from private.scan_sessions s
   where s.id = i.session_id and s.status <> 'open' and i.result is not null;
  get diagnostics n_answers = row_count;
  delete from private.scan_sessions
   where status <> 'open' and coalesce(completed_at, expires_at) < now() - interval '30 days';
  get diagnostics n_sessions = row_count;
  -- 30 days, on purpose much longer than a batch can wait on a device (it is deleted there 7 days after it was last
  -- touched): a key must outlive every retry the device can still send, or that retry would add the bottles again.
  delete from private.bottle_add_requests where created_at < now() - interval '30 days';
  get diagnostics n_keys = row_count;
  return jsonb_build_object('expired', n_expired, 'sessionsDeleted', n_sessions, 'keysDeleted', n_keys,
                            'answersCleared', n_answers);
end $$;

-- ---- 6. Grants ------------------------------------------------------------------------------------------------

revoke all on function public.scan_plan_of(uuid) from public, anon, authenticated;
revoke all on function public.scan_plan_set(uuid, text) from public, anon, authenticated;
revoke all on function public.scan_session_start(uuid, uuid, text, int) from public, anon, authenticated;
revoke all on function public.scan_session_note(uuid, uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.scan_session_record(uuid, uuid, uuid, uuid, text, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.scan_session_complete(uuid, uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.scan_sessions_purge() from public, anon, authenticated;
grant execute on function public.scan_plan_of(uuid) to service_role;
grant execute on function public.scan_plan_set(uuid, text) to service_role;
grant execute on function public.scan_session_start(uuid, uuid, text, int) to service_role;
grant execute on function public.scan_session_note(uuid, uuid, uuid, uuid) to service_role;
grant execute on function public.scan_session_record(uuid, uuid, uuid, uuid, text, uuid, jsonb) to service_role;
grant execute on function public.scan_session_complete(uuid, uuid, uuid, jsonb) to service_role;
grant execute on function public.scan_sessions_purge() to service_role;

revoke all on function public.bottle_add_lookup(uuid, uuid) from public, anon;
revoke all on function public.add_bottles_once(uuid, uuid, text, jsonb, jsonb) from public, anon;
grant execute on function public.bottle_add_lookup(uuid, uuid) to authenticated, service_role;
grant execute on function public.add_bottles_once(uuid, uuid, text, jsonb, jsonb) to authenticated, service_role;

-- ---- 7. The daily clean-up ------------------------------------------------------------------------------------
-- Every day at 03:17 UTC. On Supabase pg_cron is available and this creates the job; elsewhere (plain Postgres in
-- tests and CI) it is skipped with a warning. Nothing depends on the job for correctness: a batch past its time is
-- refused by scan_session_note whether or not the job has run; the job only tidies up.
-- Verify after running: select jobname, schedule, active from cron.job where jobname = 'scan-sessions-purge';
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('scan-sessions-purge', '17 3 * * *', 'select public.scan_sessions_purge()');
  else
    raise warning 'pg_cron is not available: old scan sessions and add-request keys are not deleted. Schedule public.scan_sessions_purge() daily (docs/sprints/scanner-2/ENTITLEMENTS-AND-COSTS.md).';
  end if;
exception when others then
  raise warning 'could not schedule the scan session purge (%): schedule public.scan_sessions_purge() daily by hand (docs/sprints/scanner-2/ENTITLEMENTS-AND-COSTS.md).', sqlerrm;
end $$;
