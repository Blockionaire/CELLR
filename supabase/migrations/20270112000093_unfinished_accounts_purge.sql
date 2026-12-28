-- Accounts that were never finished are deleted after 7 days (docs/MIGRATIONS.md, "Release 0093"). Additive: three
-- small private tables (the job's place in the list, its run counts, the mark of a sign-up), a trigger on auth.users
-- that sets that mark, four private functions and two pg_cron jobs; no existing table or function changes, and it
-- needs none of 0088 to 0092 (only 0085's lease and last check, on main and applied).
--
-- 1. WHAT "UNFINISHED" IS. Someone asked for a sign-in code for an e-mail address (the apps sign up with an e-mail code:
--    signInWithOtp, shouldCreateUser), so Supabase Auth made an auth.users row, sent the code and recorded when
--    (confirmation_sent_at), and our trigger made its empty profile; and no code was ever entered. An account goes only
--    on positive evidence of exactly that, read from Supabase Auth's own columns, and of nothing else. In doubt, it is
--    kept. All of this must hold:
--      - it has an e-mail address, and neither it nor a phone number was ever confirmed (email_confirmed_at,
--        phone_confirmed_at and confirmed_at, Auth's generated least of the two, are null);
--      - it never signed in (last_sign_in_at null) and has no session;
--      - it was never invited by Supabase Auth (invited_at null): an Auth invitation stays open until it is accepted;
--      - it is no anonymous, single sign-on or soft-deleted account;
--      - it has no administrative state: no ban (banned_until null, also no ban that ended), the ordinary role and
--        audience ('authenticated'), no super admin, and no app metadata but Auth's provider and providers;
--      - a confirmation was sent (confirmation_sent_at set). An account an administrator made without a code ever being
--        sent has none, and is kept;
--      - it carries our own mark of a sign-up (1b): Auth recorded its first code within a minute of making it. An
--        account made by hand and given a code later has none, and is kept;
--      - its user metadata holds nothing our sign-up does not write (ours writes none): only Auth's own sub (its id),
--        email (its address) and email_verified or phone_verified false;
--      - no change of address is pending (email_change empty, email_change_sent_at null), and it has no phone number
--        and no change of phone pending;
--      - Auth records 'email' as how it was made (raw_app_meta_data's provider), it has an 'email' identity, and every
--        identity it has is that one: an account with an Apple or Google identity is kept, whatever its other columns;
--      - the newest of the moments Auth records for it (made, changed, a confirmation, recovery, e-mail change or
--        reauthentication mail sent) is more than 7 days ago. Asking for a code again on day 6 is a repeated sign-up:
--        Auth keeps the same row and the same created_at, but sends a new confirmation and records when, so the 7 days
--        start again from that code. A code is valid at most a day (Auth's e-mail OTP expiry cannot be set above
--        86400 s), so no code that can still work is ever cut short;
--      - its profile is the one our trigger made, untouched: never updated (updated_at = created_at), the default
--        language, no display name, and every other column empty (no photo, household, account name or choice of any
--        kind; also a column a later migration adds). A missing profile keeps the account too;
--      - nothing anywhere points at it: no row in any table outside the auth schema with a foreign key to auth.users
--        or public.profiles (households, bottles, wishes, a friend request, consents, rate counts, anything a later
--        migration adds), other than its own profile row; no file in Storage is owned by it or lies in a folder named
--        after it; and 0085's last check (account_deletion_ready) says nothing is left.
--    The checks are read from the catalogue each time, so a new table with a foreign key to a person, or a new column
--    of the profile, is covered without a change here. Every function here runs with row_security = off: a read that
--    row security would filter is an error (a failure, counted), never a judgement on rows it could not see.
--
-- 2. HOW IT IS DELETED: the route of the account deletion in the app, without what has nothing to do. The app's route
--    (server/account/service.ts) takes the person's content out (0085's steps), runs 0085's last check, and then asks
--    Supabase Auth to delete the sign-in (auth.admin.deleteUser). Auth does that in one transaction: an audit-log
--    entry, then a plain DELETE of the auth.users row; identities and sessions go by their foreign keys, and so does
--    everything of ours that belongs to the person alone (the profile, by on delete cascade). For an unfinished account
--    there is no content to take out (that is the condition), and no file in Storage (also the condition, so Storage's
--    refusal to delete a user who owns files cannot occur and no file is left without an owner). What remains of the
--    route is the lease, the last check and the delete, and this does exactly those, per account, in the database:
--    0085's lease (private.account_deletions: from here on every write of this person's is refused), its last check
--    (account_deletion_ready: waits for writes under way, then counts what is left; ready or nothing happens), and the
--    same DELETE of the auth.users row that Auth runs, with the same cascades. Only Auth's audit-log entry is not
--    written; the job's own counts (private.unfinished_accounts_runs) record how many went. Calling Auth's admin API
--    from the database instead would need the service role's key stored in the database and outgoing HTTP (pg_net): a
--    secret and a network path the database does not have now, for no difference in what is deleted.
--
-- 3. THE JOB, every hour at minute 41 by pg_cron: private.unfinished_accounts_purge(), at most 50 accounts a run. It
--    looks at no more than 500 candidates a run, carrying on from where the run before stopped (private.unfinished_
--    accounts_cursor) and starting again at the oldest once it reached the end, so accounts that must stay never block
--    the ones after them. One run at a time: a second one at the same moment does nothing. Each account is its own
--    sub-transaction: one that fails is undone alone and counted, the first look included. Per account: the first
--    look; then its auth.users row and its profile row are locked without waiting (FOR UPDATE SKIP LOCKED: Auth locks
--    the first to confirm a code or sign in, and a row being added that points at either holds it), then its deletion
--    lock without waiting (0085's key; held by any write of the person's under way); such an account is busy this run.
--    Then every condition is checked again under all three. While the profile and the sign-in are locked nothing new
--    can point at them, and whatever began to before has to finish first, or waits until this ends and then finds
--    them gone. An account kept or busy after locking is let go at once (its sub-transaction is undone), so Auth never
--    waits for the rest of the run. Waiting for any lock is bounded (2 s). The cursor keeps the time and id of the last
--    candidate looked at; when that one was deleted, only its time (never the id of an account that is gone).
--    Each run writes its counts, no id and no address, to private.unfinished_accounts_runs (kept 30 days), with the
--    SQLSTATE of each failure (the code only, never the message: a message can name a person). A second job,
--    unfinished-accounts-check, ten minutes later, fails (so that System health shows it, from pg_cron's own run
--    history) when a run of the last 24 hours had a failure, when no run was recorded in the last 2 hours (a run that
--    was cancelled, by a statement timeout for example, is undone whole and writes no counts), or when the last 24 runs
--    all stopped at a limit (the accounts to delete, or the 500 to look at) and the oldest account that may go became
--    so more than a day ago. It reports both limits and that age. private.unfinished_accounts_report(): the same rule,
--    read-only, as counts by reason, for the checks of the runbook.
--
-- Privileges: every function and table here is for the owner (the role the migrations are applied with, which pg_cron
-- runs the jobs as) only: nothing for public, anon, authenticated or service_role. security definer, search_path ''.
--
-- Rollback (nothing to repair; deleted accounts do not come back from this): select cron.unschedule('unfinished-
-- accounts-purge'); select cron.unschedule('unfinished-accounts-check'); update private.unfinished_accounts_cursor
-- set after_created = null, after_id = null; then, in a forward migration that records it, drop the trigger
-- unfinished_accounts_mark on auth.users, the five functions and the three tables.
set local lock_timeout = '5s';

-- ---- 0. What this needs from Supabase Auth: its columns, and the right to lock and delete a row --------------------
do $$
declare
  missing text;
begin
  select string_agg(c, ', ' order by c) into missing
    from unnest(array['email', 'email_confirmed_at', 'phone_confirmed_at', 'confirmed_at', 'last_sign_in_at',
                      'invited_at', 'created_at', 'updated_at', 'confirmation_sent_at', 'recovery_sent_at',
                      'email_change', 'email_change_sent_at', 'reauthentication_sent_at', 'phone', 'phone_change',
                      'raw_app_meta_data', 'raw_user_meta_data', 'is_anonymous', 'is_sso_user', 'deleted_at',
                      'banned_until', 'role', 'aud', 'is_super_admin']) c
   where not exists (select 1 from pg_catalog.pg_attribute a
                      where a.attrelid = 'auth.users'::regclass and a.attname = c and a.attnum > 0
                        and not a.attisdropped);
  if missing is not null then
    raise exception 'auth.users has no column(s) %: unfinished accounts cannot be told apart safely', missing;
  end if;
  if to_regclass('auth.identities') is null or to_regclass('auth.sessions') is null then
    raise exception 'auth.identities or auth.sessions is missing: unfinished accounts cannot be told apart safely';
  end if;
  -- delete the row, and lock it first (FOR UPDATE needs the update right); mark a sign-up (a trigger on it)
  if not has_table_privilege('auth.users', 'delete') or not has_table_privilege('auth.users', 'update')
     or not has_table_privilege('auth.users', 'trigger')
     or not has_table_privilege('auth.identities', 'select') or not has_table_privilege('auth.sessions', 'select')
     or not has_table_privilege('storage.objects', 'select') then
    raise exception 'the role applying this (%) may not lock, delete or put a trigger on rows of auth.users, or not read auth.identities, auth.sessions or storage.objects', current_user;
  end if;
  -- the two columns of Storage's objects the rule reads by name: who owns a file, and its path
  if (select count(*) from pg_catalog.pg_attribute a
       where a.attrelid = 'storage.objects'::regclass and a.attnum > 0 and not a.attisdropped
         and ((a.attname = 'owner' and a.atttypid = 'uuid'::regtype)
              or (a.attname = 'name' and a.atttypid = 'text'::regtype))) <> 2 then
    raise exception 'storage.objects has no owner (uuid) or no name (text): files cannot be told apart safely';
  end if;
  -- every table that points at a person (outside Auth's own) can be read by the role that runs the job
  select string_agg(distinct c.conrelid::regclass::text, ', ') into missing
    from pg_catalog.pg_constraint c
    join pg_catalog.pg_class t on t.oid = c.conrelid
    join pg_catalog.pg_namespace n on n.oid = t.relnamespace
   where c.contype = 'f' and c.confrelid in ('auth.users'::regclass, 'public.profiles'::regclass)
     and n.nspname <> 'auth' and not has_table_privilege(c.conrelid, 'select');
  if missing is not null then
    raise exception 'the role applying this (%) may not read %, which points at a person: what is left of an account cannot be seen', current_user, missing;
  end if;
end $$;

-- ---- 1. The job's place in the list, and its counts ------------------------------------------------------------
-- One row: the last candidate a run looked at (by created_at, id), or none (start at the oldest). Its lock is the run's.
-- since: when this was installed, so that the check can tell a fresh install from runs that never got recorded.
create table if not exists private.unfinished_accounts_cursor (
  one           boolean primary key default true check (one),
  after_created timestamptz,
  after_id      uuid,
  since         timestamptz not null default now()
);
insert into private.unfinished_accounts_cursor (one) values (true) on conflict (one) do nothing;
-- One row per run: counts only, no id, no address. failed_states: per SQLSTATE how many failed, e.g. {"55P03": 1};
-- the code only, never the message.
create table if not exists private.unfinished_accounts_runs (
  id            bigint generated always as identity primary key,
  ran_at        timestamptz not null default now(),
  examined      int not null,
  deleted       int not null,
  kept          int not null,
  busy          int not null,
  failed        int not null,
  at_limit      boolean not null,
  failed_states jsonb not null default '{}'::jsonb,
  -- it stopped at the 500 candidates it may look at (at_limit: at the accounts it may delete)
  at_budget     boolean not null default false,
  -- when the account that may go and became so first, of those this run found, became so (7 days after its last
  -- code): how long accounts wait to be deleted. Null: it found none.
  oldest_may_go timestamptz
);
create index if not exists unfinished_accounts_runs_ran_at on private.unfinished_accounts_runs (ran_at);
alter table private.unfinished_accounts_cursor enable row level security;
alter table private.unfinished_accounts_runs enable row level security;
revoke all on private.unfinished_accounts_cursor, private.unfinished_accounts_runs
  from public, anon, authenticated, service_role;

-- ---- 1b. The mark of our own sign-up -----------------------------------------------------------------------------
-- A code having been sent (confirmation_sent_at) proves that a code was sent, not how the account came to be: an
-- account an administrator made without confirming it gets one too when someone later asks for a code for its address.
-- So an account may go only with this mark: Auth recorded its first code within a minute of making it, as our sign-up
-- does (signInWithOtp with shouldCreateUser makes the row and sends the code at once). Set by the trigger below, in
-- Auth's own transaction, when confirmation_sent_at is first recorded; once here for the accounts there already are,
-- by the same rule. A later code does not touch it (the 7 days still count from the last code). Nobody else can set or
-- remove it: no client role and not the server may read or write the table or run the function, the client cannot
-- write Auth's columns, and the mark goes only with the account (on delete cascade). An account without it is kept
-- for ever ('not_signup'): one an administrator made, and one from before this whose first code Auth no longer shows.
create table if not exists private.unfinished_accounts_signups (
  user_id       uuid primary key references auth.users on delete cascade,
  first_code_at timestamptz not null
);
alter table private.unfinished_accounts_signups enable row level security;
revoke all on private.unfinished_accounts_signups from public, anon, authenticated, service_role;

create or replace function private.unfinished_accounts_mark() returns trigger
  language plpgsql security definer set search_path = '' as $$
begin
  if new.confirmation_sent_at is not null and new.created_at is not null
     and (tg_op = 'INSERT' or old.confirmation_sent_at is null)
     and new.confirmation_sent_at between new.created_at - interval '1 minute' and new.created_at + interval '1 minute'
     and new.email_confirmed_at is null and new.last_sign_in_at is null and new.invited_at is null then
    insert into private.unfinished_accounts_signups (user_id, first_code_at)
    values (new.id, new.confirmation_sent_at) on conflict (user_id) do nothing;
  end if;
  return null;
end $$;
drop trigger if exists unfinished_accounts_mark on auth.users;
create trigger unfinished_accounts_mark after insert or update of confirmation_sent_at on auth.users
  for each row execute function private.unfinished_accounts_mark();
-- the accounts there already are: the same rule, on what Auth shows now (a later code moved confirmation_sent_at on:
-- no mark, kept)
insert into private.unfinished_accounts_signups (user_id, first_code_at)
select a.id, a.confirmation_sent_at from auth.users a
 where a.confirmation_sent_at is not null and a.created_at is not null
   and a.confirmation_sent_at between a.created_at - interval '1 minute' and a.created_at + interval '1 minute'
   and a.email_confirmed_at is null and a.last_sign_in_at is null and a.invited_at is null
on conflict (user_id) do nothing;

-- ---- 2. Why an account is kept (null: it is unfinished and may go) -----------------------------------------------
-- Cheap reasons first. Read-only. A null id or no such account: 'gone'. The runbook's read-only count
-- (docs/MIGRATIONS.md, "Release 0093") is the same rule in one query: change both together (a test compares them).
-- row_security = off, on this and the other three functions: a read that row security would filter is an error
-- instead, so an account is never judged on rows the function cannot see (nothing here relies on the role bypassing it).
create or replace function private.unfinished_account_reason(p_user uuid) returns text
  language plpgsql volatile security definer set search_path = '' set row_security = off as $$
declare
  u   record;
  pj  jsonb;
  r   record;
  hit boolean;
begin
  select a.email, a.email_confirmed_at, a.phone_confirmed_at, a.confirmed_at, a.last_sign_in_at, a.invited_at,
         a.is_anonymous, a.is_sso_user, a.deleted_at, a.confirmation_sent_at, a.email_change, a.email_change_sent_at,
         a.phone, a.phone_change, a.raw_app_meta_data, a.raw_user_meta_data, a.banned_until, a.role, a.aud,
         a.is_super_admin,
         greatest(a.created_at, a.updated_at, a.confirmation_sent_at, a.recovery_sent_at, a.email_change_sent_at,
                  a.reauthentication_sent_at, a.invited_at) as last_seen
    into u from auth.users a where a.id = p_user;
  if not found then return 'gone'; end if;
  if coalesce(pg_catalog.btrim(u.email), '') = '' then return 'no_email'; end if;
  if u.email_confirmed_at is not null or u.phone_confirmed_at is not null or u.confirmed_at is not null then
    return 'confirmed';
  end if;
  if u.last_sign_in_at is not null then return 'signed_in'; end if;
  if u.invited_at is not null then return 'invited'; end if;
  if coalesce(u.is_anonymous, false) or coalesce(u.is_sso_user, false) or u.deleted_at is not null then
    return 'other_kind';
  end if;
  -- any administrative state: a ban (also one that ended), a role or audience other than the ordinary one, super
  -- admin, or app metadata beyond how Auth made it
  if u.banned_until is not null or u.role is distinct from 'authenticated' or u.aud is distinct from 'authenticated'
     or coalesce(u.is_super_admin, false)
     -- (a case, so that nothing is taken apart that is not an object: the order of or is not fixed; in brackets, as
     -- PL/pgSQL ends the condition at the first then outside them)
     or (case when pg_catalog.jsonb_typeof(coalesce(u.raw_app_meta_data, '{}'::jsonb)) = 'object'
              then (coalesce(u.raw_app_meta_data, '{}'::jsonb) - 'provider' - 'providers') <> '{}'::jsonb
              else true end) then
    return 'admin_state';
  end if;
  if u.confirmation_sent_at is null then return 'no_code_sent'; end if;
  -- our own sign-up's mark (1b): without it, how the account came to be is not known
  if not exists (select 1 from private.unfinished_accounts_signups s where s.user_id = p_user) then
    return 'not_signup';
  end if;
  -- user metadata: our sign-up writes none; only what Auth itself puts there (the address, the id, and that neither
  -- is verified) may be there
  if pg_catalog.jsonb_typeof(coalesce(u.raw_user_meta_data, '{}'::jsonb)) <> 'object'
     or exists (select 1 from pg_catalog.jsonb_each(case when pg_catalog.jsonb_typeof(u.raw_user_meta_data) = 'object'
                                                         then u.raw_user_meta_data else '{}'::jsonb end) e
                 where not coalesce((e.key = 'sub' and e.value = pg_catalog.to_jsonb(p_user::text))
                                    or (e.key = 'email' and pg_catalog.lower(e.value #>> '{}') = pg_catalog.lower(u.email))
                                    or (e.key in ('email_verified', 'phone_verified') and e.value = 'false'::jsonb),
                                    false)) then
    return 'metadata';
  end if;
  if coalesce(u.email_change, '') <> '' or u.email_change_sent_at is not null then return 'email_change'; end if;
  if coalesce(u.phone, '') <> '' or coalesce(u.phone_change, '') <> '' then return 'phone'; end if;
  if u.last_seen is null or u.last_seen > now() - interval '7 days' then return 'recent'; end if;
  if (u.raw_app_meta_data ->> 'provider') is distinct from 'email'
     or exists (select 1 from auth.identities i where i.user_id = p_user and i.provider is distinct from 'email') then
    return 'provider';
  end if;
  if not exists (select 1 from auth.identities i where i.user_id = p_user and i.provider = 'email') then
    return 'no_identity';
  end if;
  if exists (select 1 from auth.sessions s where s.user_id = p_user) then return 'session'; end if;
  -- The profile as our trigger made it, untouched. Every column but these must be empty, also one added later.
  select to_jsonb(p) into pj from public.profiles p where p.id = p_user;
  if pj is null then return 'no_profile'; end if;
  if (pj -> 'updated_at') is distinct from (pj -> 'created_at')
     or coalesce(pj ->> 'locale', 'en') <> 'en'
     or ((pj ->> 'display_name') is not null
         and (pj ->> 'display_name') is distinct from
             nullif(pg_catalog.btrim(coalesce(u.raw_user_meta_data ->> 'display_name', '')), ''))
     or exists (select 1 from pg_catalog.jsonb_each(pj - array['id', 'display_name', 'locale', 'friend_code',
                                                               'created_at', 'updated_at']) e
                 where e.value <> 'null'::jsonb) then
    return 'profile';
  end if;
  -- Files: owned by the person (owner, or owner_id where Storage has it), or in a folder named after them.
  if exists (select 1 from storage.objects o
              where o.owner = p_user or o.name like p_user::text || '/%') then
    return 'files';
  end if;
  if exists (select 1 from pg_catalog.pg_attribute a
              where a.attrelid = 'storage.objects'::regclass and a.attname = 'owner_id' and not a.attisdropped) then
    execute 'select exists (select 1 from storage.objects o where o.owner_id = $1)' into hit using p_user::text;
    if hit then return 'files'; end if;
  end if;
  -- Every foreign key to a person, outside Auth's own tables, except the profile's own row and 0085's lease.
  for r in
    select c.conrelid::regclass::text as rel, a.attname as col
      from pg_catalog.pg_constraint c
      join pg_catalog.pg_class t on t.oid = c.conrelid
      join pg_catalog.pg_namespace n on n.oid = t.relnamespace
      cross join lateral unnest(c.conkey, c.confkey) as k(own, ref)
      join pg_catalog.pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.own
      join pg_catalog.pg_attribute fa on fa.attrelid = c.confrelid and fa.attnum = k.ref
     where c.contype = 'f'
       and c.confrelid in ('auth.users'::regclass, 'public.profiles'::regclass)
       and fa.attname = 'id'
       and n.nspname <> 'auth'
       and c.conrelid not in ('public.profiles'::regclass, 'private.account_deletions'::regclass,
                              'private.unfinished_accounts_signups'::regclass)
     order by 1, 2
  loop
    execute pg_catalog.format('select exists (select 1 from %s x where x.%I = $1)', r.rel, r.col) into hit
      using p_user;
    if hit then return 'data'; end if;
  end loop;
  return null;
end $$;

-- ---- 3. The same rule as counts, read-only: for the runbook's checks --------------------------------------------
-- {"would_go": n, "kept": {"<reason>": n, ...}} over the accounts never confirmed and never signed in. No id, no
-- address. Reads every such account: a check by hand, not for the job.
create or replace function private.unfinished_accounts_report() returns jsonb
  language plpgsql volatile security definer set search_path = '' set row_security = off as $$
declare
  counts jsonb;
begin
  select coalesce(jsonb_object_agg(x.reason, x.n), '{}'::jsonb) into counts
    from (select coalesce(private.unfinished_account_reason(a.id), 'would_go') as reason, count(*) as n
            from auth.users a
           where a.email_confirmed_at is null and a.last_sign_in_at is null
           group by 1) x;
  return jsonb_build_object('would_go', coalesce((counts ->> 'would_go')::int, 0), 'kept', counts - 'would_go');
end $$;

-- ---- 4. The job ----------------------------------------------------------------------------------------------------
-- Deletes at most p_limit unfinished accounts and counts the outcome of every candidate it looked at (at most 500, from
-- where the run before stopped): deleted, kept (a reason was found), busy (being confirmed, signed in, written or
-- pointed at right now: a later run) and failed (undone alone, for example a lock not had within 2 s), with the
-- SQLSTATE of each failure. Writes the same counts to private.unfinished_accounts_runs. No id, no address, no error
-- message. A run while another is under way does nothing and answers {"running": true}.
create or replace function private.unfinished_accounts_purge(p_limit int default 50) returns jsonb
  language plpgsql volatile security definer set search_path = '' set lock_timeout = '2s' set row_security = off as $$
declare
  c_at    timestamptz;
  c_id    uuid;
  cand    record;
  n_seen  int := 0;
  n_gone  int := 0;
  n_kept  int := 0;
  n_busy  int := 0;
  n_fail  int := 0;
  last_at timestamptz;
  last_id uuid;
  last_gone boolean := false;
  oldest  timestamptz;
  states  jsonb := '{}'::jsonb;
  budget  constant int := 500;
begin
  if p_limit is null or p_limit not between 1 and 200 then
    raise exception 'invalid_arguments' using errcode = '22023';
  end if;
  -- one run at a time: the cursor's row is the run's
  select k.after_created, k.after_id into c_at, c_id
    from private.unfinished_accounts_cursor k where k.one for update skip locked;
  if not found then
    return jsonb_build_object('running', true);
  end if;
  for cand in
    select a.id, a.created_at,
           greatest(a.created_at, a.updated_at, a.confirmation_sent_at, a.recovery_sent_at, a.email_change_sent_at,
                    a.reauthentication_sent_at, a.invited_at) + interval '7 days' as may_go_since
      from auth.users a
     where a.email_confirmed_at is null and a.phone_confirmed_at is null and a.last_sign_in_at is null
       and a.invited_at is null and a.confirmation_sent_at is not null
       and a.created_at < now() - interval '7 days'
       and a.confirmation_sent_at < now() - interval '7 days'
       -- after the last one looked at; when that one was deleted only its time was kept (5.): from that time on
       and (c_at is null or (c_id is null and a.created_at >= c_at) or (a.created_at, a.id) > (c_at, c_id))
     order by a.created_at, a.id
     limit budget
  loop
    n_seen := n_seen + 1;
    last_at := cand.created_at;
    last_id := cand.id;
    last_gone := false;
    -- Kept (U0K01) and busy (U0B01) are raised, not returned, so that the sub-transaction is undone and every lock it
    -- took is let go at once.
    begin
      -- a first look without any lock: most accounts that stay, stay for a reason found here
      if private.unfinished_account_reason(cand.id) is not null then
        raise exception 'kept' using errcode = 'U0K01';
      end if;
      -- it may go: how long it has (a variable, so it stays when the sub-transaction is undone)
      oldest := least(oldest, cand.may_go_since);
      -- Auth's row of the person (Auth locks it to confirm a code or sign in), then their profile (a row being added
      -- that points at it holds it), then their deletion lock (0085), all without waiting; then every condition
      -- again, under all three
      perform 1 from auth.users a where a.id = cand.id for update skip locked;
      if not found then
        raise exception 'busy' using errcode = 'U0B01';
      end if;
      perform 1 from public.profiles p where p.id = cand.id for update skip locked;
      if not found then
        if exists (select 1 from public.profiles p where p.id = cand.id) then
          raise exception 'busy' using errcode = 'U0B01';
        end if;
        raise exception 'kept' using errcode = 'U0K01';
      end if;
      if not pg_catalog.pg_try_advisory_xact_lock(private.account_deletion_key(cand.id)) then
        raise exception 'busy' using errcode = 'U0B01';
      end if;
      if private.unfinished_account_reason(cand.id) is not null then
        raise exception 'kept' using errcode = 'U0K01';
      end if;
      -- 0085's route: the lease (every later write of the person's is refused), its last check, then the sign-in
      insert into private.account_deletions (user_id) values (cand.id)
        on conflict (user_id) do update set seen_at = clock_timestamp();
      if not coalesce((public.account_deletion_ready(cand.id) ->> 'ready')::boolean, false) then
        raise exception 'unfinished_account_not_ready' using errcode = 'P0001';
      end if;
      delete from auth.users a where a.id = cand.id;
      n_gone := n_gone + 1;
      last_gone := true;
    exception
      when sqlstate 'U0K01' then n_kept := n_kept + 1;
      when sqlstate 'U0B01' then n_busy := n_busy + 1;
      when others then
        -- the code only: the message (sqlerrm) can hold a person's data and is never kept
        n_fail := n_fail + 1;
        states := pg_catalog.jsonb_set(states, array[sqlstate],
                                       pg_catalog.to_jsonb(coalesce((states ->> sqlstate)::int, 0) + 1));
    end;
    exit when n_gone >= p_limit;
  end loop;
  -- carry on after the last one looked at; at the end of the list, start at the oldest next time. When the last one
  -- looked at was deleted, only its time is kept, never the id of an account that is gone.
  if n_gone >= p_limit or n_seen >= budget then
    update private.unfinished_accounts_cursor k
       set after_created = last_at, after_id = case when last_gone then null else last_id end
     where k.one;
  else
    update private.unfinished_accounts_cursor k set after_created = null, after_id = null where k.one;
  end if;
  insert into private.unfinished_accounts_runs (examined, deleted, kept, busy, failed, at_limit, failed_states,
                                                at_budget, oldest_may_go)
  values (n_seen, n_gone, n_kept, n_busy, n_fail, n_gone >= p_limit, states, n_seen >= budget, oldest);
  delete from private.unfinished_accounts_runs x where x.ran_at < now() - interval '30 days';
  return jsonb_build_object('examined', n_seen, 'deleted', n_gone, 'kept', n_kept, 'busy', n_busy, 'failed', n_fail,
                            'at_limit', n_gone >= p_limit, 'at_budget', n_seen >= budget, 'failed_states', states,
                            'oldest_may_go_hours',
                            round(extract(epoch from now() - oldest) / 3600)::int);
end $$;

-- ---- 5. What System health sees: the second job fails when the purge went wrong ---------------------------------
-- pg_cron records only whether a job's statement finished. The purge finishes also when an account failed (undone
-- alone), so this job reads the purge's own counts and fails, with counts and SQLSTATEs only:
--   - when a run of the last 24 hours had a failure. Not only the newest run: with more than 500 candidates the
--     account that fails is looked at only every few runs, and the check would pass in between;
--   - when no run was recorded in the last 2 hours: a run that was cancelled (a statement timeout, for example) or
--     ended with an error is undone whole and writes no counts. Hourly at minute 41 and checked at 51, the newest
--     run is normally 10 minutes old; one missed run makes it 70 minutes, two in a row 130 (pg_cron shows each failed
--     purge run itself as well). On a fresh install the 2 hours count from the install (the cursor's since);
--   - when accounts wait too long to be deleted: the last 24 runs (about a day) all stopped at a limit, the accounts
--     it may delete (at_limit) or the 500 it may look at (at_budget), and the oldest account that may go found by the
--     newest run became so more than a day ago. Many accounts that stay make every run stop at its 500 without any
--     backlog: that alone does not fail.
-- It answers with both limits' counts over the last 24 runs, and how many hours ago the oldest account that may go
-- (found by the newest run) became so. Before the first run, and within 2 hours of the install, {"runs": 0}.
create or replace function private.unfinished_accounts_check() returns jsonb
  language plpgsql volatile security definer set search_path = '' set row_security = off as $$
declare
  installed timestamptz;
  n_id      bigint;
  n_at      timestamptz;
  n_deleted int;
  n_busy    int;
  f_sum     bigint;
  e_sum     bigint;
  f_states  text;
  n_limit   int;
  n_budget  int;
  n_stopped int;
  n_runs    int;
  n_oldest  timestamptz;
  n_hours   int;
begin
  select k.since into installed from private.unfinished_accounts_cursor k where k.one;
  select x.id, x.ran_at, x.deleted, x.busy, x.oldest_may_go into n_id, n_at, n_deleted, n_busy, n_oldest
    from private.unfinished_accounts_runs x order by x.id desc limit 1;
  select coalesce(sum(x.failed), 0), coalesce(sum(x.examined), 0) into f_sum, e_sum
    from private.unfinished_accounts_runs x where x.ran_at > now() - interval '24 hours';
  if f_sum > 0 then
    select string_agg(s.state || ': ' || s.n, ', ' order by s.state) into f_states
      from (select e.key as state, sum(e.value::int) as n
              from private.unfinished_accounts_runs x cross join lateral pg_catalog.jsonb_each_text(x.failed_states) e
             where x.ran_at > now() - interval '24 hours' group by e.key) s;
    raise exception 'unfinished_accounts_failed: % of % looked at failed in the last 24 hours (SQLSTATE %)', f_sum,
      e_sum, coalesce(f_states, 'not recorded') using errcode = 'P0001';
  end if;
  if coalesce(n_at, installed, now()) < now() - interval '2 hours' then
    raise exception 'unfinished_accounts_stale: no run recorded in the last 2 hours' using errcode = 'P0001';
  end if;
  if n_id is null then
    return jsonb_build_object('runs', 0);
  end if;
  select count(*), count(*) filter (where y.at_limit), count(*) filter (where y.at_budget),
         count(*) filter (where y.at_limit or y.at_budget)
    into n_runs, n_limit, n_budget, n_stopped
    from (select x.at_limit, x.at_budget from private.unfinished_accounts_runs x
           where x.ran_at > now() - interval '26 hours' order by x.id desc limit 24) y;
  n_hours := round(extract(epoch from now() - n_oldest) / 3600)::int;
  if n_runs = 24 and n_stopped = 24 and n_hours > 24 then
    raise exception 'unfinished_accounts_backlog: the last 24 runs all stopped at a limit (% at the accounts to delete, % at the 500 to look at), and the oldest account that may go did so % hours ago',
      n_limit, n_budget, n_hours using errcode = 'P0001';
  end if;
  return jsonb_build_object('runs', n_runs, 'at_limit', n_limit, 'at_budget', n_budget,
                            'oldest_may_go_hours', n_hours, 'newest_deleted', n_deleted, 'newest_busy', n_busy);
end $$;

-- ---- 6. Privileges: the owner only (and pg_cron, which runs the jobs as that role) -----------------------------
revoke all on function private.unfinished_account_reason(uuid), private.unfinished_accounts_report(),
  private.unfinished_accounts_purge(int), private.unfinished_accounts_check(), private.unfinished_accounts_mark()
  from public, anon, authenticated, service_role;

-- ---- 7. The schedule ---------------------------------------------------------------------------------------------
-- Every hour at minute 41, and the check at minute 51. On Supabase pg_cron is available and this creates (or keeps)
-- the jobs; elsewhere (plain Postgres in tests and CI) it is skipped with a warning. The privacy page says unfinished
-- accounts go after 7 days: it is merged only after a run of this job is seen succeeding (docs/MIGRATIONS.md,
-- "Release 0093").
-- Verify after running: select jobname, schedule, active, command from cron.job where jobname like 'unfinished-accounts-%';
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('unfinished-accounts-purge', '41 * * * *', 'select private.unfinished_accounts_purge()');
    perform cron.schedule('unfinished-accounts-check', '51 * * * *', 'select private.unfinished_accounts_check()');
  else
    raise warning 'pg_cron is not available: unfinished accounts are not deleted. Schedule private.unfinished_accounts_purge() hourly and private.unfinished_accounts_check() after it (docs/MIGRATIONS.md, "Release 0093").';
  end if;
exception when others then
  raise warning 'could not schedule the purge of unfinished accounts (%): schedule private.unfinished_accounts_purge() hourly and private.unfinished_accounts_check() after it by hand (docs/MIGRATIONS.md, "Release 0093").', sqlerrm;
end $$;
