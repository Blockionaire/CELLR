-- Guards for an open sign-up (docs/OPEN-SIGNUP.md): EXPAND. Two existing functions are replaced with the same name,
-- arguments, kind of answer and rights (ai_budget_hold of 0017 and admin_budget_status of 0018: they count more
-- completely, section 2); everything else is new. So the server that is live before this release keeps working, and the
-- server of this release keeps working without it (it then counts and warns about nothing, as before).
-- Release: docs/MIGRATIONS.md, "Release 0092".
--
-- 1. Sign-in codes that pass CELLR's own server (asking for one, and trying one) are counted per visitor and per e-mail
--    address, before anything about the address is looked up: the answer is the same whether it has an account or not.
--      asking for a code    30 per 15 minutes and 200 per UTC day for one visitor; 5 per 15 minutes for one address from
--                           one visitor; 100 per hour for one address from anywhere
--      trying a code        60, 400, 10 and 300, the same way
--    The one per address is wide on purpose: whoever spends it keeps a person from a code. /admin warns well before it.
--    Codes the iPhone app asks for go to Supabase Auth directly and are not seen here.
--    Neither the address nor the visitor is stored: only sha256(salt of the UTC day | value), as in 0083, under a salt
--    of its own, so these counts cannot be tied to the PIN's.
--    Nothing is counted, and nobody refused, until the clean-up (4) has run once on this database: a server that already
--    has the new code when this is applied, such as an older preview, then records nothing that is never deleted.
-- 2. The AI budget. The total no longer forgets what a deleted account had used, and reads everything it counts in one
--    statement. Per person: ai_budget_hold_for checks what one person used, this UTC day and this UTC month, after an
--    amount to start with, before it asks the total (ai_budget_hold) for room, under the same lock. ai_usage_settle ends a
--    call: its usage is written, dated as its hold, and the hold removed, in one transaction and once however often it is
--    asked; only for the person and the task the hold is for.
-- 3. admin_sign_up_watch: counts for the warnings on /admin. No name, address or id.
-- 4. The clean-up, hourly by pg_cron (sign_in_purge).
-- Every function here is for the server's service role only. Every statement can run again. Waiting for a table lock is
-- bounded: a busy table aborts the step cleanly, to be retried.
set local lock_timeout = '5s';

-- What ai_usage_settle needs from the role that applies this, whose rights it runs with: read an account and lock its row
-- (FOR KEY SHARE asks for the update right). Without it no call could be settled: every hold would stay, fill the day's
-- total and stop the AI for everybody. So this file is then not applied at all.
do $$
begin
  if not has_table_privilege('auth.users', 'select') or not has_table_privilege('auth.users', 'update') then
    raise exception 'the role applying this (%) may not read and lock rows of auth.users: no AI call could be settled', current_user;
  end if;
end $$;

-- ---- 1. Sign-in codes -------------------------------------------------------------------------------------------
-- Private: no client role, and no direct service-role access either: only the functions below.
create table if not exists private.sign_in_salts (
  day  date primary key,
  salt text not null
);
create table if not exists private.sign_in_uses (
  scope        text        not null check (scope in (
                 'code:pair', 'code:source', 'code:source-day', 'code:address', 'code:all', 'code:refused',
                 'check:pair', 'check:source', 'check:source-day', 'check:address', 'check:all', 'check:refused')),
  pseudonym    text        not null,
  window_start timestamptz not null,
  used         int         not null check (used >= 0),
  primary key (scope, pseudonym, window_start)
);
create index if not exists sign_in_uses_window_idx on private.sign_in_uses (window_start);
alter table private.sign_in_salts enable row level security;
alter table private.sign_in_uses  enable row level security;
-- One row from the first time the clean-up ran here: from then on counts may be made (sign_in_budget, sign_in_purge).
create table if not exists private.sign_in_clean_up (
  one_row   boolean     primary key default true check (one_row),
  first_ran timestamptz not null default now()
);
alter table private.sign_in_clean_up enable row level security;
revoke all on private.sign_in_salts, private.sign_in_uses, private.sign_in_clean_up
  from public, anon, authenticated, service_role;

-- Spends one of a budget, atomically (the row lock of the upsert): false, and nothing spent, when it is used up.
-- A null limit only counts.
create or replace function private.sign_in_spend(p_scope text, p_pseudonym text, p_window timestamptz, p_limit int)
  returns boolean language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  insert into private.sign_in_uses as b (scope, pseudonym, window_start, used)
  values (p_scope, p_pseudonym, p_window, 1)
  on conflict (scope, pseudonym, window_start) do update set used = b.used + 1
    where p_limit is null or b.used < p_limit
  returning b.used into n;
  return n is not null;
end $$;
revoke all on function private.sign_in_spend(text, text, timestamptz, int)
  from public, anon, authenticated, service_role;

-- A value of today as a pseudonym: never the value itself. The salt is made on first use of a UTC day.
create or replace function private.sign_in_pseudonym(p_value text)
  returns text language plpgsql security definer set search_path = '' as $$
declare v_day date := (now() at time zone 'utc')::date; v_salt text;
begin
  insert into private.sign_in_salts (day, salt) values (v_day, gen_random_uuid()::text)
  on conflict (day) do nothing;
  select s.salt into v_salt from private.sign_in_salts s where s.day = v_day;
  return encode(sha256(convert_to(v_salt || '|' || p_value, 'UTF8')), 'hex');
end $$;
revoke all on function private.sign_in_pseudonym(text) from public, anon, authenticated, service_role;

-- One request for a code ('code') or one try of a code ('check'). allowed false: a budget is used up, and which one is
-- not said; retry_after is when that window ends, in seconds. p_source: the visitor's address as the platform saw it
-- (clientSource), null when the server cannot know it; only the address's own budget then applies.
create or replace function public.sign_in_budget(p_step text, p_email text, p_source text)
  returns table (allowed boolean, retry_after int)
  language plpgsql security definer set search_path = '' as $$
declare
  v_now     timestamptz := now();
  v_quarter timestamptz := date_bin(interval '15 minutes', now(), timestamptz '2000-01-01 00:00:00+00');
  v_hour    timestamptz := date_trunc('hour', now(), 'UTC');
  v_day     timestamptz := date_trunc('day', now(), 'UTC');
  v_email   text := lower(btrim(coalesce(p_email, '')));
  v_source  text := nullif(btrim(coalesce(p_source, '')), '');
  v_ends    timestamptz;
  l_pair int; l_source int; l_source_day int; l_address int;
begin
  if coalesce(p_step, '') not in ('code', 'check') or v_email = '' then
    raise exception 'invalid_arguments' using errcode = '22023';
  end if;
  -- no salt and no count before something here is known to delete them: until then this is as if it were not applied
  if not exists (select 1 from private.sign_in_clean_up) then
    return query select true, 0;
    return;
  end if;
  if p_step = 'code' then
    l_pair := 5;  l_source := 30; l_source_day := 200; l_address := 100;
  else
    l_pair := 10; l_source := 60; l_source_day := 400; l_address := 300;
  end if;
  -- One after the other, the visitor's own first: past those, a request makes no row, however many addresses it names,
  -- and it spends nothing of an address's budget. So a visitor makes a bounded number of rows a day, and one stranger
  -- cannot use up the codes of somebody else.
  if v_source is not null then
    if not private.sign_in_spend(p_step || ':source', private.sign_in_pseudonym('source|' || v_source),
                                 v_quarter, l_source) then
      v_ends := v_quarter + interval '15 minutes';
    elsif not private.sign_in_spend(p_step || ':source-day', private.sign_in_pseudonym('source|' || v_source),
                                    v_day, l_source_day) then
      v_ends := v_day + interval '1 day';
    elsif not private.sign_in_spend(p_step || ':pair', private.sign_in_pseudonym('pair|' || v_source || '|' || v_email),
                                    v_quarter, l_pair) then
      v_ends := v_quarter + interval '15 minutes';
    end if;
  end if;
  if v_ends is null and not private.sign_in_spend(p_step || ':address', private.sign_in_pseudonym('address|' || v_email),
                                                  v_hour, l_address) then
    v_ends := v_hour + interval '1 hour';
  end if;
  -- totals per hour for /admin: numbers only
  perform private.sign_in_spend(p_step || case when v_ends is null then ':all' else ':refused' end, '*', v_hour, null);
  return query select v_ends is null,
                      case when v_ends is null then 0
                           else greatest(1, ceil(extract(epoch from v_ends - v_now))::int) end;
end $$;

-- ---- 2. The AI budget ---------------------------------------------------------------------------------------------
-- 2a. What deleted accounts had used. Deleting an account takes its ai_usage rows along (0006), but the provider has
-- billed those calls: without this the day's and the month's total would drop, and give room that is not there. Kept is
-- one amount per UTC day and task, added up over everybody who left: no person, household, call, model or time of day.
-- And only for the UTC month that is running, the longest the budget looks back: on a quiet day one amount can be one
-- person's. Older usage is not added, and the hourly clean-up (4) deletes a month that is over.
-- An amount is what the budget counted for the row: its cost or, when that is unknown, what was held for it.
create table if not exists private.ai_spend_deleted (
  day       date   not null,
  task      text   not null,
  usd_micro bigint not null check (usd_micro >= 0),
  primary key (day, task)
);
alter table private.ai_spend_deleted enable row level security;
revoke all on private.ai_spend_deleted from public, anon, authenticated, service_role;

-- In the transaction that deletes the rows, so a reader sees either the rows or their sum, never both and never neither.
-- Any deletion of ai_usage counts, not only an account's: an amount once spent stays spent. In a fixed order, so two
-- deletions at once cannot wait for each other in a circle.
create or replace function private.ai_usage_deleted()
  returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into private.ai_spend_deleted as d (day, task, usd_micro)
  select (g.at at time zone 'UTC')::date, g.task, sum(coalesce(g.cost_usd_micro, g.cost_hold_usd_micro, 0))
    from gone g
   where g.at >= date_trunc('month', now(), 'UTC')
   group by 1, 2 having sum(coalesce(g.cost_usd_micro, g.cost_hold_usd_micro, 0)) > 0
   order by 1, 2
  on conflict (day, task) do update set usd_micro = d.usd_micro + excluded.usd_micro;
  return null;
end $$;
revoke all on function private.ai_usage_deleted() from public, anon, authenticated, service_role;
create or replace trigger ai_usage_deleted after delete on public.ai_usage
  referencing old table as gone for each statement execute function private.ai_usage_deleted();

-- 2b. The total (0017), with two changes: it also counts what deleted accounts had used, and it reads the usage, the
-- holds and that sum in ONE statement. A call that ends writes its usage first and gives its hold back after that, without
-- the lock. Read in two statements, usage and then holds, both could happen in between and the call was missed altogether;
-- one statement sees one moment: the hold, the usage, or for an instant both. Never neither.
-- And a hold in somebody's name (2c) no longer goes when its month is over. It is there because its call still runs or its
-- usage could not be written, and is then the only sign that this person used that much: without it their start would be
-- given again. The total looks at the month of a hold, so an older one does not count for it. Holds without a name are of
-- no use after their month and go, as before, and so do those of an account that is deleted; but all of a month together,
-- once the month has been over for a whole day (ai_holds_kept_from), so never while their call can still run: its usage takes
-- its date from the hold (2d).
alter table public.ai_budget_holds
  add column if not exists user_id uuid references auth.users on delete set null;
create index if not exists ai_budget_holds_user_idx on public.ai_budget_holds (user_id, at) where user_id is not null;

create or replace function private.ai_holds_kept_from(p_now timestamptz)
  returns timestamptz language sql stable set search_path = '' as $$
  -- on the 1st still the month before, from the 2nd on this month
  select date_trunc('month', p_now - interval '1 day', 'UTC')
$$;
revoke all on function private.ai_holds_kept_from(timestamptz) from public, anon, authenticated, service_role;

create or replace function public.ai_budget_hold(p_task text, p_estimate bigint, p_daily bigint, p_monthly bigint)
  returns uuid language plpgsql security definer set search_path = '' as $$
declare
  day_start   timestamptz := date_trunc('day', now(), 'UTC');
  month_start timestamptz := date_trunc('month', now(), 'UTC');
  used_day    bigint;
  used_month  bigint;
  hold_id     uuid;
begin
  if p_estimate is null or p_estimate <= 0 or p_task !~ '^[a-z0-9_]{1,40}$'
     or p_daily <= 0 or p_monthly <= 0 then
    raise exception 'invalid_arguments' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtext('cellr.ai_budget'));
  delete from public.ai_budget_holds where at < private.ai_holds_kept_from(now()) and user_id is null;
  select coalesce(sum(x.usd_micro) filter (where x.at >= day_start), 0), coalesce(sum(x.usd_micro), 0)
    into used_day, used_month
    from (
      select u.at, coalesce(u.cost_usd_micro, u.cost_hold_usd_micro, 0) as usd_micro
        from public.ai_usage u where u.at >= month_start
      union all
      select h.at, h.estimate_usd_micro from public.ai_budget_holds h where h.at >= month_start
      union all
      select d.day::timestamp at time zone 'UTC', d.usd_micro
        from private.ai_spend_deleted d where d.day >= (month_start at time zone 'UTC')::date
    ) x;
  if (p_daily is not null and used_day + p_estimate > p_daily)
     or (p_monthly is not null and used_month + p_estimate > p_monthly) then
    return null;
  end if;
  insert into public.ai_budget_holds (task, estimate_usd_micro) values (p_task, p_estimate)
    returning id into hold_id;
  return hold_id;
end $$;

-- The same total for /admin (0018): what deleted accounts had used is part of what is recorded.
create or replace function public.admin_budget_status(p_now timestamptz default now())
  returns jsonb language sql stable security definer set search_path = '' as $$
  with bounds as (
    select date_trunc('day', p_now, 'UTC') as day_start, date_trunc('month', p_now, 'UTC') as month_start
  ),
  recorded as (
    select u.at, coalesce(u.cost_usd_micro, u.cost_hold_usd_micro, 0) as usd_micro
      from public.ai_usage u, bounds b where u.at >= b.month_start and u.at <= p_now
    union all
    select d.day::timestamp at time zone 'UTC', d.usd_micro
      from private.ai_spend_deleted d, bounds b
     where d.day between (b.month_start at time zone 'UTC')::date and (p_now at time zone 'UTC')::date
  )
  select jsonb_build_object(
    'recorded_day', (select coalesce(sum(r.usd_micro), 0) from recorded r, bounds b where r.at >= b.day_start),
    'recorded_month', (select coalesce(sum(r.usd_micro), 0) from recorded r),
    'holds_day', (select coalesce(sum(h.estimate_usd_micro), 0)
                    from public.ai_budget_holds h, bounds b where h.at >= b.day_start),
    'holds_month', (select coalesce(sum(h.estimate_usd_micro), 0)
                      from public.ai_budget_holds h, bounds b where h.at >= b.month_start),
    'holds_open', (select count(*) from public.ai_budget_holds h, bounds b where h.at >= b.month_start)
  );
$$;

-- 2c. Per person.
-- A hold says whose call it is for (user_id, 2b), so two calls of one person at once cannot both take their last room. It
-- goes when its call's usage is recorded, and not before, however long that takes; when the account is deleted it stays for
-- the rest of its month, without the name.
-- ai_budget_hold for one person: {"hold": id}, or {"refused": "person-day" | "person-month" | "total"}. The amounts come
-- from the server with every call, so they can differ from person to person without a change here.
--   p_person_daily, p_person_monthly   per UTC day and UTC month; null: no limit of that kind
--   p_person_start                     once per person, used first: until this much was used, ever, neither counts; null: none
-- Used by a person = as the total counts it, for this person's calls: one whose cost is unknown (a time-out) at the amount
-- the total books for it, no more. The start is not kept anywhere: it is the first p_person_start of everything the person
-- ever used or still holds, whatever the month, so it cannot be given twice, and a call that goes past it counts for the
-- part beyond.
-- Both limits reached: "person-month", the one that takes longer.
create or replace function public.ai_budget_hold_for(
    p_task text, p_estimate bigint, p_daily bigint, p_monthly bigint, p_user uuid,
    p_person_daily bigint, p_person_monthly bigint, p_person_start bigint)
  returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  day_start      timestamptz := date_trunc('day', now(), 'UTC');
  month_start    timestamptz := date_trunc('month', now(), 'UTC');
  v_start        bigint := coalesce(p_person_start, 0);
  v_all          bigint;
  v_before_day   bigint;
  v_before_month bigint;
  v_beyond       bigint;
  v_hold         uuid;
begin
  if p_user is null or p_estimate is null or p_estimate <= 0
     or p_person_daily <= 0 or p_person_monthly <= 0 or p_person_start < 0 then
    raise exception 'invalid_arguments' using errcode = '22023';
  end if;
  -- the lock ai_budget_hold takes: one check at a time, the person's and the total together
  perform pg_advisory_xact_lock(hashtext('cellr.ai_budget'));
  if p_person_daily is not null or p_person_monthly is not null then
    -- one statement, as in ai_budget_hold; everything the person ever used only when there is a start to use up
    select coalesce(sum(x.usd_micro), 0),
           coalesce(sum(x.usd_micro) filter (where x.at < day_start), 0),
           coalesce(sum(x.usd_micro) filter (where x.at < month_start), 0)
      into v_all, v_before_day, v_before_month
      from (
        select u.at, coalesce(u.cost_usd_micro, u.cost_hold_usd_micro, 0) as usd_micro
          from public.ai_usage u where u.user_id = p_user and (v_start > 0 or u.at >= month_start)
        union all
        select h.at, h.estimate_usd_micro from public.ai_budget_holds h where h.user_id = p_user
      ) x;
    -- used beyond the start, this call included; less what was already beyond it before the month, or the day, began
    v_beyond := greatest(v_all + p_estimate - v_start, 0);
    if v_beyond - greatest(v_before_month - v_start, 0) > p_person_monthly then
      return jsonb_build_object('refused', 'person-month');
    end if;
    if v_beyond - greatest(v_before_day - v_start, 0) > p_person_daily then
      return jsonb_build_object('refused', 'person-day');
    end if;
  end if;
  v_hold := public.ai_budget_hold(p_task, p_estimate, p_daily, p_monthly);
  if v_hold is null then return jsonb_build_object('refused', 'total'); end if;
  update public.ai_budget_holds h set user_id = p_user where h.id = v_hold;
  return jsonb_build_object('hold', v_hold);
end $$;

-- 2d. The end of a call: its usage is written and its hold removed in ONE transaction, so there is never both or neither.
-- The usage gets the date of the hold. So an amount belongs to one UTC day and one month from the moment room is taken for
-- it, before and after it is settled: a call that runs over midnight cannot leave the day it was allowed in and turn up in
-- the next, where nobody had seen it, and it is never in both or in neither. What a day or a month counts is the calls that
-- began in it.
-- The server from before 0092 still writes ai_usage and deletes the hold itself; that keeps working.
--
-- Which holds were settled. One row per hold, so a call is settled once however often it is asked (the answer got lost, a
-- second try, two at the same moment), also when its account and with that its usage are gone since. The id of a hold is
-- random and stands nowhere else once the hold is gone. The hourly clean-up (4) deletes a row after a week; a second try
-- comes within seconds.
-- With a task and an amount: a call that was paid for and whose hold was not there and had not been settled either: it was
-- cleared (2b), removed by hand, or never existed. When that call began is then not known, only claimed, so it is counted
-- for no day and no month, and least of all for today; it is kept here, with no name, for a person to look at (/admin).
create table if not exists private.ai_settled (
  hold_id    uuid        primary key,
  settled_at timestamptz not null default now(),
  task       text,
  usd_micro  bigint check (usd_micro >= 0),
  check ((task is null) = (usd_micro is null))
);
alter table private.ai_settled enable row level security;
revoke all on private.ai_settled from public, anon, authenticated, service_role;

-- p_usage: the columns of ai_usage by name. An unknown cost counts at what was held. Answers
--   'recorded'      the usage is written and the hold removed
--   'repeated'      it was settled before: nothing changed
--   'account-gone'  the account was deleted meanwhile: the amount went to the sum of 2a, and the hold is removed
--   'no-hold'       there was no such hold, and it was not settled: the amount is kept apart (above)
-- A hold of somebody else, or of another task, is refused and nothing changes. A hold without a name (the total alone, or an
-- account that was deleted) has nobody to compare with.
create or replace function public.ai_usage_settle(p_hold uuid, p_usage jsonb)
  returns text language plpgsql security definer set search_path = '' as $$
declare
  u           record;
  h           public.ai_budget_holds;
  v_held      boolean;
  v_user      uuid;
  v_household uuid;
  v_usd       bigint;
begin
  select * into u from jsonb_to_record(p_usage) as x(
    user_id uuid, household_id uuid, task text, model text, tokens_in int, tokens_out int, tokens_cached_in int,
    web_search_calls int, latency_ms int, status text, cost_usd_micro bigint, cost_hold_usd_micro bigint, pricing_version text);
  if p_hold is null or u.user_id is null or u.task is null then
    raise exception 'invalid_arguments' using errcode = '22023';
  end if;
  -- the account first and the hold after it, the order in which deleting an account takes them: so the two wait for each
  -- other in a line, never in a circle. Either may be gone by now.
  select a.id into v_user from auth.users a where a.id = u.user_id for key share;
  select s.id into v_household from public.households s where s.id = u.household_id for key share;
  select * into h from public.ai_budget_holds b where b.id = p_hold for update;
  v_held := found;
  if v_held and (h.task <> u.task or h.user_id <> u.user_id) then
    raise exception 'hold_mismatch' using errcode = '22023';
  end if;
  v_usd := coalesce(u.cost_usd_micro, case when v_held then h.estimate_usd_micro else u.cost_hold_usd_micro end, 0);

  insert into private.ai_settled (hold_id, task, usd_micro)
  values (p_hold, case when not v_held then u.task end, case when not v_held then v_usd end)
  on conflict (hold_id) do nothing;
  if not found then return 'repeated'; end if;
  if not v_held then return 'no-hold'; end if;

  delete from public.ai_budget_holds b where b.id = p_hold;
  if v_user is null then
    if v_usd > 0 and h.at >= date_trunc('month', now(), 'UTC') then
      insert into private.ai_spend_deleted as d (day, task, usd_micro)
      values ((h.at at time zone 'UTC')::date, h.task, v_usd)
      on conflict (day, task) do update set usd_micro = d.usd_micro + excluded.usd_micro;
    end if;
    return 'account-gone';
  end if;
  insert into public.ai_usage (user_id, household_id, task, model, tokens_in, tokens_out, tokens_cached_in,
      web_search_calls, latency_ms, status, cost_usd_micro, cost_hold_usd_micro, pricing_version, at)
  values (v_user, v_household, h.task, u.model, coalesce(u.tokens_in, 0), coalesce(u.tokens_out, 0),
      coalesce(u.tokens_cached_in, 0), coalesce(u.web_search_calls, 0), u.latency_ms, u.status, u.cost_usd_micro,
      case when u.cost_usd_micro is null then h.estimate_usd_micro end, u.pricing_version, h.at);
  return 'recorded';
end $$;

-- ---- 3. What /admin watches ------------------------------------------------------------------------------------------
-- Numbers only. New accounts are auth.users rows, so an address that asked for a code and never finished counts too, on
-- the web and in the app. Codes and refusals: CELLR's own server only (1). Hours are whole UTC hours, the newest one
-- included. code_address_hour: the most codes asked for in one hour of the last day for one address, without
-- saying which. ai_person_day: the most one person used this UTC day, without saying who. ai_deleted_month: what accounts
-- that are gone by now had used of the AI this UTC month (2a). Much of it: accounts may be made and deleted for a new start.
-- counting: whether codes are counted here at all (1); false: the numbers of codes are 0 because nobody counts.
-- holds_unsettled: holds in somebody's name more than a day old, of whatever month. No call runs that long: it was cut off,
-- or its usage could not be written, so what it cost is not known here, and that person's start is lower by what was held.
-- ai_no_hold, ai_no_hold_usd: calls whose hold was not there when they were settled, and what they cost: in no day or month (2d).
create or replace function public.admin_sign_up_watch(p_now timestamptz default now())
  returns jsonb language sql stable security definer set search_path = '' as $$
  with counts as (
    select coalesce(sum(s.used) filter (where s.scope = 'code:all' and s.window_start = date_trunc('hour', p_now, 'UTC')), 0) as codes_1h,
           coalesce(sum(s.used) filter (where s.scope = 'code:all'), 0) as codes_24h,
           coalesce(sum(s.used) filter (where s.scope in ('code:refused', 'check:refused')), 0) as refused_24h
      from private.sign_in_uses s
     where s.pseudonym = '*' and s.window_start > p_now - interval '24 hours' and s.window_start <= p_now
  ),
  one_address as (
    select coalesce(max(s.used), 0) as most from private.sign_in_uses s
     where s.scope = 'code:address' and s.window_start > p_now - interval '24 hours' and s.window_start <= p_now
  ),
  spent as (
    select x.user_id, sum(x.cost) as cost from (
      select u.user_id, coalesce(u.cost_usd_micro, u.cost_hold_usd_micro, 0) as cost
        from public.ai_usage u where u.at >= date_trunc('day', p_now, 'UTC') and u.at <= p_now
      union all
      select h.user_id, h.estimate_usd_micro
        from public.ai_budget_holds h where h.at >= date_trunc('day', p_now, 'UTC') and h.at <= p_now
    ) x where x.user_id is not null group by x.user_id
  )
  select jsonb_build_object(
    'accounts_1h', (select count(*) from auth.users a where a.created_at > p_now - interval '1 hour' and a.created_at <= p_now),
    'accounts_24h', (select count(*) from auth.users a where a.created_at > p_now - interval '24 hours' and a.created_at <= p_now),
    'accounts_week_before', (select count(*) from auth.users a
                              where a.created_at > p_now - interval '8 days' and a.created_at <= p_now - interval '24 hours'),
    'unfinished', (select count(*) from auth.users a
                    where a.email_confirmed_at is null and a.last_sign_in_at is null and a.created_at < p_now - interval '7 days'),
    'codes_1h', c.codes_1h,
    'codes_24h', c.codes_24h,
    'refused_24h', c.refused_24h,
    'code_address_hour', (select o.most from one_address o),
    'ai_person_day', (select coalesce(max(s.cost), 0) from spent s),
    'ai_deleted_month', (select coalesce(sum(d.usd_micro), 0) from private.ai_spend_deleted d
                          where d.day between (date_trunc('month', p_now, 'UTC') at time zone 'UTC')::date
                                          and (p_now at time zone 'UTC')::date),
    'counting', exists (select 1 from private.sign_in_clean_up),
    'holds_unsettled', (select count(*) from public.ai_budget_holds h
                         where h.user_id is not null and h.at < p_now - interval '1 day'),
    'ai_no_hold', (select count(*) from private.ai_settled s where s.task is not null),
    'ai_no_hold_usd', (select coalesce(sum(s.usd_micro), 0) from private.ai_settled s)
  ) from counts c;
$$;

-- ---- 4. The clean-up ----------------------------------------------------------------------------------------------
-- Counts a day old (the longest window is a day) and the salts of UTC days that are over: a pseudonym can be tied to an
-- address only during its own UTC day and up to an hour after it. The first run also lets the counting begin (1), in the
-- same transaction: a run that fails lets nothing begin. So it is for the job to call, not for a person in a hurry.
-- It also deletes what deleted accounts had used in a month that is over (2a): no budget counts it any more; and which holds
-- were settled more than a week ago (2d), but not the calls that had no hold: those wait for a person.
create or replace function public.sign_in_purge()
  returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_uses int; v_salts int; v_amounts int; v_settled int;
begin
  delete from private.sign_in_uses u where u.window_start < now() - interval '1 day';
  get diagnostics v_uses = row_count;
  delete from private.sign_in_salts s where s.day < (now() at time zone 'utc')::date;
  get diagnostics v_salts = row_count;
  delete from private.ai_spend_deleted d where d.day < (date_trunc('month', now(), 'UTC') at time zone 'UTC')::date;
  get diagnostics v_amounts = row_count;
  delete from private.ai_settled s where s.task is null and s.settled_at < now() - interval '7 days';
  get diagnostics v_settled = row_count;
  insert into private.sign_in_clean_up default values on conflict (one_row) do nothing;
  return jsonb_build_object('counts', v_uses, 'salts', v_salts, 'ai_amounts', v_amounts, 'ai_settled', v_settled);
end $$;

revoke all on function public.sign_in_budget(text, text, text),
  public.ai_budget_hold_for(text, bigint, bigint, bigint, uuid, bigint, bigint, bigint),
  public.ai_usage_settle(uuid, jsonb), public.admin_sign_up_watch(timestamptz), public.sign_in_purge()
  from public, anon, authenticated;
grant execute on function public.sign_in_budget(text, text, text),
  public.ai_budget_hold_for(text, bigint, bigint, bigint, uuid, bigint, bigint, bigint),
  public.ai_usage_settle(uuid, jsonb), public.admin_sign_up_watch(timestamptz), public.sign_in_purge()
  to service_role;

-- Every hour at minute 12. On Supabase pg_cron is available and this creates (or keeps) the job; elsewhere (plain
-- Postgres in tests and CI) it is skipped with a warning. The limits do not need the job: an old window is never spent
-- again, nor an amount of an earlier month counted. What the privacy policy says about how long they stay does.
-- Verify after running: select jobname, schedule, active from cron.job where jobname = 'sign-in-counts-purge';
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('sign-in-counts-purge', '12 * * * *', 'select public.sign_in_purge()');
  else
    raise warning 'pg_cron is not available: sign-in counts and salts are not deleted. Schedule public.sign_in_purge() hourly (docs/MIGRATIONS.md, "Release 0092").';
  end if;
exception when others then
  raise warning 'could not schedule the sign-in purge (%): schedule public.sign_in_purge() hourly by hand (docs/MIGRATIONS.md, "Release 0092").', sqlerrm;
end $$;
