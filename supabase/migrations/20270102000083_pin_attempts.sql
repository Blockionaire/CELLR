-- PIN sign-in, review of WP1 (native PIN sign-in): EXPAND. Additive only: the functions of 20261021000016
-- (pin_for_email, pin_failed) stay, so the server live before this release keeps working unchanged. Apply before the
-- server of the same pull request is deployed (docs/MIGRATIONS.md, "Release 0083"); a later migration may drop the
-- old two.
--
-- 1. One PIN attempt is two calls, and the attempt is counted BEFORE the PIN is hashed:
--      pin_attempt_begin   spends the anonymous budgets (2), then locks the person's PIN row, refuses at five
--                          counted tries and otherwise counts this one ("reserves" it), and returns the hash;
--      pin_attempt_finish  locks the row again and only when it still holds THE SAME hash (the PIN was not changed or
--                          removed meanwhile): right resets the count and says yes; wrong switches the PIN off once
--                          five tries are counted. Anything else says no.
--    So parallel guesses cannot pass five (each is counted before its check), an attempt that never finishes stays
--    counted, and a session is only ever issued after a finish that said yes.
-- 2. Anonymous budgets, spent before the PIN is looked up, for every PIN sign-in whichever client sends it:
--      per source  10 attempts per 15 minutes and 30 per UTC day, for the caller's address as the platform saw it;
--      global      1,000 attempts per hour, for every source together.
--    The source is never stored: only sha256(salt of the day | source). A refused attempt is refused before any
--    lookup, so it says nothing about the account.
-- 3. Setting or changing a PIN (pin_set) needs a proof: an e-mail code that CELLR's server itself verified for this
--    very session in the last 10 minutes, at sign-in (POST /api/v1/auth/otp/verify) or as a step-up
--    (POST /api/v1/me/pin/confirm). Nothing is inferred from the token: Supabase Auth names a PIN sign-in "otp" too,
--    and a session without a proof is asked for a code once more. Removing a PIN needs no proof.
-- 4. A PIN with five counted tries that was not switched off (the fifth attempt reserved, then never finished) is
--    locked: it can never be used, the server shows it as such (failed >= 5), and setting a new one, with a proof,
--    replaces it with a zero count. Never more than five attempts are let through to a check.
-- 5. The clean-up, hourly by pg_cron (pin_purge): counts a day old, the salts of days that are over, expired proofs.
--    So a pseudonym can be tied to an address only during its own UTC day and up to an hour after it.
-- Every function here is for the server's service role only. Nothing here changes data, and every statement can run
-- again. Waiting for a table lock is bounded: a busy table aborts the step cleanly, to be retried.
set local lock_timeout = '5s';

-- ---- Tables (private: no client role, and no direct service-role access either: only the functions below) --------
create table if not exists private.pin_budget_salts (
  day  date primary key,
  salt text not null
);
create table if not exists private.pin_budget_uses (
  scope        text        not null check (scope in ('source:15m', 'source:day', 'global:hour')),
  pseudonym    text        not null,
  window_start timestamptz not null,
  used         int         not null check (used >= 0),
  primary key (scope, pseudonym, window_start)
);
create index if not exists pin_budget_uses_window_idx on private.pin_budget_uses (window_start);
create table if not exists private.pin_proofs (
  session_id uuid        primary key,
  user_id    uuid        not null references auth.users on delete cascade,
  until      timestamptz not null
);
create index if not exists pin_proofs_until_idx on private.pin_proofs (until);

alter table private.pin_budget_salts enable row level security;
alter table private.pin_budget_uses  enable row level security;
alter table private.pin_proofs       enable row level security;
revoke all on private.pin_budget_salts, private.pin_budget_uses, private.pin_proofs
  from public, anon, authenticated, service_role;

-- ---- 2. The anonymous budgets ------------------------------------------------------------------------------------
-- Spends one attempt of a budget, atomically (the row lock of the upsert): false, and nothing spent, when it is used up.
create or replace function private.spend_pin_budget(p_scope text, p_pseudonym text, p_window timestamptz, p_limit int)
  returns boolean language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  insert into private.pin_budget_uses as b (scope, pseudonym, window_start, used)
  values (p_scope, p_pseudonym, p_window, 1)
  on conflict (scope, pseudonym, window_start) do update set used = b.used + 1 where b.used < p_limit
  returning b.used into n;
  return n is not null;
end $$;
revoke all on function private.spend_pin_budget(text, text, timestamptz, int)
  from public, anon, authenticated, service_role;

-- The source of the day as a pseudonym: never the address itself. The salt is made on first use of a UTC day.
create or replace function private.pin_source_pseudonym(p_source text)
  returns text language plpgsql security definer set search_path = '' as $$
declare v_day date := (now() at time zone 'utc')::date; v_salt text;
begin
  insert into private.pin_budget_salts (day, salt) values (v_day, gen_random_uuid()::text)
  on conflict (day) do nothing;
  select s.salt into v_salt from private.pin_budget_salts s where s.day = v_day;
  return encode(sha256(convert_to(v_salt || '|' || p_source, 'UTF8')), 'hex');
end $$;
revoke all on function private.pin_source_pseudonym(text) from public, anon, authenticated, service_role;

-- ---- 1. One attempt: begin --------------------------------------------------------------------------------------
-- outcome 'limited': a budget is used up (nothing was looked up); 'none': no PIN to check (no such account, no PIN,
-- or five tries already counted); 'check': this attempt is counted, check the PIN against pin_hash, then finish it.
-- p_source: the caller's address as the platform saw it (null when the server cannot know it: only the global budget
-- then applies).
create or replace function public.pin_attempt_begin(p_email text, p_source text)
  returns table (outcome text, user_id uuid, email text, pin_hash text)
  language plpgsql security definer set search_path = '' as $$
declare
  v_now timestamptz := now();
  v_pseudonym text;
  v_row record;
begin
  -- The budgets, before anything about the account is read. Per source first, so a source past its own budget
  -- spends nothing of the global one.
  if nullif(btrim(coalesce(p_source, '')), '') is not null then
    v_pseudonym := private.pin_source_pseudonym(btrim(p_source));
    -- one after the other: a source refused by the first spends nothing of the second
    if not private.spend_pin_budget('source:15m', v_pseudonym,
                                    date_bin(interval '15 minutes', v_now, timestamptz '2000-01-01 00:00:00+00'), 10) then
      return query select 'limited'::text, null::uuid, null::text, null::text;
      return;
    end if;
    if not private.spend_pin_budget('source:day', v_pseudonym, date_trunc('day', v_now, 'UTC'), 30) then
      return query select 'limited'::text, null::uuid, null::text, null::text;
      return;
    end if;
  end if;
  if not private.spend_pin_budget('global:hour', '*', date_trunc('hour', v_now, 'UTC'), 1000) then
    return query select 'limited'::text, null::uuid, null::text, null::text;
    return;
  end if;

  select p.user_id, u.email::text as email, p.pin_hash, p.failed into v_row
    from public.account_pins p
    join auth.users u on u.id = p.user_id
   where lower(u.email) = lower(btrim(coalesce(p_email, '')))
   limit 1
     for update of p;
  if not found or v_row.failed >= 5 then
    return query select 'none'::text, null::uuid, null::text, null::text;
    return;
  end if;
  update public.account_pins a set failed = a.failed + 1 where a.user_id = v_row.user_id;
  return query select 'check'::text, v_row.user_id, v_row.email, v_row.pin_hash;
end $$;

-- ---- 1. One attempt: finish -------------------------------------------------------------------------------------
-- p_pin_hash: the hash begin returned, so a PIN changed or removed during the check finishes nothing. Right: the
-- count back to zero and true. Wrong: false, the attempt stays counted, and at five the PIN is switched off. A null
-- person (begin said 'none') is simply false: the server always finishes.
create or replace function public.pin_attempt_finish(p_user uuid, p_pin_hash text, p_ok boolean)
  returns boolean language plpgsql security definer set search_path = '' as $$
declare v_failed int;
begin
  if p_user is null or p_pin_hash is null then return false; end if;
  select a.failed into v_failed from public.account_pins a
   where a.user_id = p_user and a.pin_hash = p_pin_hash
     for update;
  if not found then return false; end if;
  if coalesce(p_ok, false) then
    update public.account_pins a set failed = 0 where a.user_id = p_user;
    return true;
  end if;
  if v_failed >= 5 then delete from public.account_pins a where a.user_id = p_user; end if;
  return false;
end $$;

-- ---- 3. Setting a PIN needs a proof -------------------------------------------------------------------------------
-- p_session comes from the caller's verified access token (its session_id). Only a proof recorded by the server for
-- that session and that person, still valid, counts.
create or replace function public.pin_change_allowed(p_user uuid, p_session uuid)
  returns boolean language sql stable security definer set search_path = '' as $$
  select p_user is not null and p_session is not null
     and exists (select 1 from private.pin_proofs p
                  where p.session_id = p_session and p.user_id = p_user and p.until > now());
$$;

-- The server verified an e-mail code for this person, and it started (sign-in) or confirmed (step-up) this session:
-- the session may set a PIN for the next 10 minutes.
create or replace function public.pin_proof_record(p_user uuid, p_session uuid)
  returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_user is null or p_session is null then
    raise exception 'invalid_arguments' using errcode = '22023';
  end if;
  insert into private.pin_proofs as p (session_id, user_id, until)
  values (p_session, p_user, now() + interval '10 minutes')
  on conflict (session_id) do update set until = excluded.until where p.user_id = excluded.user_id;
end $$;

-- Sets (or replaces, a locked one too) the PIN, only when pin_change_allowed says so, in one statement with the check.
-- Returns false, and changes nothing, without a proof.
create or replace function public.pin_set(p_user uuid, p_session uuid, p_pin_hash text)
  returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not public.pin_change_allowed(p_user, p_session) then return false; end if;
  insert into public.account_pins as a (user_id, pin_hash, failed, updated_at)
  values (p_user, p_pin_hash, 0, now())
  on conflict (user_id) do update set pin_hash = excluded.pin_hash, failed = 0, updated_at = excluded.updated_at;
  return true;
end $$;

-- Asking for, and confirming, such a code: per person, 3 codes and 5 confirmations per 15 minutes.
create or replace function public.pin_step_up_allowed(p_user uuid, p_step text)
  returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if p_user is null or coalesce(p_step, '') not in ('code', 'confirm') then
    raise exception 'invalid_arguments' using errcode = '22023';
  end if;
  return private.consume_rate_limit(p_user, 'pin_step_up_' || p_step,
                                    case p_step when 'code' then 3 else 5 end, interval '15 minutes');
end $$;

-- ---- 5. The clean-up ----------------------------------------------------------------------------------------------
-- Counts a day old (the longest window is a day), the salts of UTC days that are over, and expired proofs. Returns
-- how many of each it deleted.
create or replace function public.pin_purge()
  returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_uses int; v_salts int; v_proofs int;
begin
  delete from private.pin_budget_uses u where u.window_start < now() - interval '1 day';
  get diagnostics v_uses = row_count;
  delete from private.pin_budget_salts s where s.day < (now() at time zone 'utc')::date;
  get diagnostics v_salts = row_count;
  delete from private.pin_proofs p where p.until < now();
  get diagnostics v_proofs = row_count;
  return jsonb_build_object('counts', v_uses, 'salts', v_salts, 'proofs', v_proofs);
end $$;

revoke all on function public.pin_attempt_begin(text, text), public.pin_attempt_finish(uuid, text, boolean),
  public.pin_change_allowed(uuid, uuid), public.pin_proof_record(uuid, uuid),
  public.pin_set(uuid, uuid, text), public.pin_step_up_allowed(uuid, text), public.pin_purge()
  from public, anon, authenticated;
grant execute on function public.pin_attempt_begin(text, text), public.pin_attempt_finish(uuid, text, boolean),
  public.pin_change_allowed(uuid, uuid), public.pin_proof_record(uuid, uuid),
  public.pin_set(uuid, uuid, text), public.pin_step_up_allowed(uuid, text), public.pin_purge()
  to service_role;

-- Every hour at minute 7. On Supabase pg_cron is available and this creates (or keeps) the job; elsewhere (plain
-- Postgres in tests and CI) it is skipped with a warning. Nothing depends on the job for correctness: an old window is
-- never spent again and an expired proof never counts; the job only deletes what is no longer of use.
-- Verify after running: select jobname, schedule, active from cron.job where jobname = 'pin-attempts-purge';
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('pin-attempts-purge', '7 * * * *', 'select public.pin_purge()');
  else
    raise warning 'pg_cron is not available: PIN budget counts, salts and proofs are not deleted. Schedule public.pin_purge() hourly (docs/MIGRATIONS.md, "Release 0083").';
  end if;
exception when others then
  raise warning 'could not schedule the PIN purge (%): schedule public.pin_purge() hourly by hand (docs/MIGRATIONS.md, "Release 0083").', sqlerrm;
end $$;
