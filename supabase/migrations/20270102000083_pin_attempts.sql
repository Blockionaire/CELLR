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
--    The source is never stored: only sha256(salt of the day | source), and the salts and counts are deleted after
--    two days, after which no pseudonym can be tied to an address again. A refused attempt is refused before any
--    lookup, so it says nothing about the account.
-- 3. A record of every PIN sign-in (private.pin_sign_ins), made by a trigger on the one update that marks a right PIN
--    (count back to zero, same hash): the server of before this release makes that same update, so its PIN sign-ins
--    are recorded too. With it the server tells a session that began with an e-mail code from one that began with a
--    PIN: Supabase Auth names both "otp" in the token.
-- 4. Setting or changing a PIN (pin_set) needs a recent e-mail code: a session that began with an e-mail code less
--    than 10 minutes ago (and no PIN sign-in of that person since), or a confirmation by an e-mail code within the
--    last 10 minutes for this very session (pin_proof_record). Removing a PIN needs neither.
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
create table if not exists private.pin_sign_ins (
  user_id uuid        not null references auth.users on delete cascade,
  at      timestamptz not null default now()
);
create index if not exists pin_sign_ins_user_idx on private.pin_sign_ins (user_id, at desc);
create index if not exists pin_sign_ins_at_idx on private.pin_sign_ins (at);
create table if not exists private.pin_proofs (
  session_id uuid        primary key,
  user_id    uuid        not null references auth.users on delete cascade,
  until      timestamptz not null
);
create index if not exists pin_proofs_until_idx on private.pin_proofs (until);

alter table private.pin_budget_salts enable row level security;
alter table private.pin_budget_uses  enable row level security;
alter table private.pin_sign_ins     enable row level security;
alter table private.pin_proofs       enable row level security;
revoke all on private.pin_budget_salts, private.pin_budget_uses, private.pin_sign_ins, private.pin_proofs
  from public, anon, authenticated, service_role;

-- ---- 3. Recording a PIN sign-in ----------------------------------------------------------------------------------
-- The update that marks a right PIN: the count goes to zero and the hash stays (setting a PIN changes the hash: a
-- new salt every time). Made by pin_attempt_finish, and by the server of before this release (checkPin).
create or replace function private.record_pin_sign_in() returns trigger
  language plpgsql security definer set search_path = '' as $$
begin
  insert into private.pin_sign_ins (user_id) values (new.user_id);
  return new;
end $$;
revoke all on function private.record_pin_sign_in() from public, anon, authenticated, service_role;

drop trigger if exists account_pins_signed_in on public.account_pins;
create trigger account_pins_signed_in after update on public.account_pins
  for each row when (new.failed = 0 and old.pin_hash = new.pin_hash)
  execute function private.record_pin_sign_in();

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
  -- Purge first: counts and salts older than two days, sign-in records and proofs no longer of use.
  delete from private.pin_budget_uses u where u.window_start < v_now - interval '2 days';
  delete from private.pin_budget_salts s where s.day < (v_now at time zone 'utc')::date - 1;
  delete from private.pin_sign_ins s where s.at < v_now - interval '1 day';
  delete from private.pin_proofs p where p.until < v_now;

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
-- count back to zero (recorded as a PIN sign-in by the trigger) and true. Wrong: false, the attempt stays counted, and
-- at five the PIN is switched off. A null person (begin said 'none') is simply false: the server always finishes.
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

-- ---- 4. Setting a PIN needs a recent e-mail code ------------------------------------------------------------------
-- p_session and p_otp_at come from the caller's verified access token: its session_id, and the time of its "otp"
-- sign-in (amr). That time alone does not prove an e-mail code (a PIN sign-in is "otp" too, and keeps that time through
-- every refresh): it counts only when it is recent and no PIN sign-in of this person was recorded since shortly
-- before it (the five minutes allow for the clocks of Auth and the database, and for the seconds between the
-- right PIN and its session). Otherwise only a confirmation by e-mail code for this session counts.
create or replace function public.pin_change_allowed(p_user uuid, p_session uuid, p_otp_at timestamptz)
  returns boolean language sql stable security definer set search_path = '' as $$
  select p_user is not null and (
    (p_otp_at is not null
      and p_otp_at > now() - interval '10 minutes'
      and p_otp_at < now() + interval '1 minute'
      and not exists (select 1 from private.pin_sign_ins s
                       where s.user_id = p_user and s.at > p_otp_at - interval '5 minutes'))
    or (p_session is not null
      and exists (select 1 from private.pin_proofs p
                   where p.session_id = p_session and p.user_id = p_user and p.until > now())));
$$;

-- The caller confirmed an e-mail code (the server verified it with Supabase Auth): this session may set a PIN for the
-- next 10 minutes.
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

-- Sets (or replaces) the PIN, only when pin_change_allowed says so, in one statement with the check. Returns false,
-- and changes nothing, when a recent e-mail code is missing.
create or replace function public.pin_set(p_user uuid, p_session uuid, p_otp_at timestamptz, p_pin_hash text)
  returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not public.pin_change_allowed(p_user, p_session, p_otp_at) then return false; end if;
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

revoke all on function public.pin_attempt_begin(text, text), public.pin_attempt_finish(uuid, text, boolean),
  public.pin_change_allowed(uuid, uuid, timestamptz), public.pin_proof_record(uuid, uuid),
  public.pin_set(uuid, uuid, timestamptz, text), public.pin_step_up_allowed(uuid, text)
  from public, anon, authenticated;
grant execute on function public.pin_attempt_begin(text, text), public.pin_attempt_finish(uuid, text, boolean),
  public.pin_change_allowed(uuid, uuid, timestamptz), public.pin_proof_record(uuid, uuid),
  public.pin_set(uuid, uuid, timestamptz, text), public.pin_step_up_allowed(uuid, text)
  to service_role;
