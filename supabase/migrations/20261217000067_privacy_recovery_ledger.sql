-- =====================================================================
-- 0067 privacy recovery ledger (PRL): the database side
-- =====================================================================
-- docs/sprints/privacy-recovery-ledger/ADR-001-privacy-recovery-ledger.md, docs/BACKUP-RECOVERY.md §7.6.
--
-- The ledger itself lives OUTSIDE this database (a write-once bucket, 42 days). This migration adds what the app needs
-- next to the data, and nothing here holds a name, an address, a path or content in a form that leaves the database:
--
--  1. pending:  the app's intents, by action id and HMAC subject (the key that makes the HMAC never reaches SQL).
--  2. outbox:   a backstop. AFTER triggers on the tables a privacy action deletes from write one row per deleted row,
--               in the SAME transaction, whichever path deleted it (the app, a direct API call, the Storage API, the
--               dashboard). The relay (the app's cron) turns each row into a ledger commit: matched to the app's
--               intent, or as a backstop of its own, counted `unledgered` on Health. The raw ids in `ref` are ids this
--               database already holds; they leave it only as an HMAC, computed by the app.
--               Not captured: cascades (what went with an account, a household, a wine: the restore derives it from
--               the account or household, or it is ordinary state), pg_cron's own jobs (time-based retention, which a
--               restore repeats by itself), and the restore's own replay (cellr.privacy_replay).
--               A cascade is recognised by its parent being gone, from an explicit list of parents per kind (below):
--               an FK cascade's AFTER trigger fires at pg_trigger_depth() = 1, like a direct delete (measured on
--               Postgres 16 and on the Supabase stack's Postgres 17), so depth cannot tell them apart. A delete made
--               inside another trigger IS captured (no depth rule): a household its last member's departure removed
--               (household_members_cleanup), a published review its tasting's trigger released (score cleared,
--               vintage moved). The capture triggers are named a_privacy_ledger_capture so that they fire before every
--               other AFTER trigger of their table (same-event triggers fire in name order): a departure is captured
--               while its household still exists.
--  3. ack:      what the relay wrote (or is about to write) to the ledger, per action and phase, with its day. Written
--               BEFORE the record is sent, so a commit in the ledger always has an ack here: the release gate compares
--               the two after a restore.
--  4. state:    the release gate's hold (set on a restored database until the replay is certified).
--  5. deferred: "deletion requested" registrations, made while the ledger was unreachable; carried out by the relay
--               once it is back.
--  6. resolutions: the audit of held actions an operator resolved after a restore (counts and HMACs only).
--  7. override: the owner's time-boxed override for a long ledger outage (at most 7 days, a reason code, audited in
--               privacy_ledger_audit). It opens the release gate in degraded mode when the ledger cannot be read; it
--               never opens a held database, a gap or a bad seal, and destructive actions stay refused (they need the
--               ledger). Only the owner runs it (SQL editor); no API role can.
--  8. consent:  a person's withdrawal of their catalogue consent (profiles.catalog_contribute becomes false, which
--               makes 0024/0029's triggers forget their signals) and its reversal, so a restore keeps the latest
--               choice (an executed privacy decision is not undone by a restore).
--
-- Inert until the app's CELLR_PRIVACY_LEDGER is switched on: the triggers only fill the outbox, which the purge
-- empties after two days while the ledger is not in use (no heartbeat and no ack in 43 days); once it is in use, only
-- relayed rows are emptied. HARD RULE: 0067 is never applied before 0066 (docs/MIGRATIONS.md): the Shared Racks
-- capture triggers below are created only when 0066's tables exist, and privacy_ledger_status reports
-- srUncaptured (Health: failed) when they exist without them.
--
-- Rollback (nothing else depends on these objects):
--   drop trigger a_privacy_ledger_capture on auth.users; drop trigger a_privacy_ledger_capture on storage.objects;
--   drop trigger a_privacy_ledger_capture on public.<each table below>; drop function private.privacy_ledger_capture();
--   drop table private.privacy_ledger_pending, private.privacy_ledger_outbox, private.privacy_ledger_ack,
--     private.privacy_ledger_state, private.privacy_ledger_deferred, private.privacy_ledger_resolutions,
--     private.privacy_ledger_audit;
--   drop function public.privacy_ledger_* (every function below), private.privacy_ledger_override(timestamptz, text);
--   select cron.unschedule('privacy-ledger-purge');

-- ---- 1. Tables -------------------------------------------------------------------------------------------------------

create table private.privacy_ledger_pending (
  action_id  uuid primary key,
  kind       text not null check (kind ~ '^[a-z_]{1,20}$'),
  subject    text not null check (subject ~ '^[0-9a-f]{64}$'),
  auth       text not null check (auth in ('user_confirmed', 'user', 'admin')),
  created_at timestamptz not null default now(),
  -- its own deletion reached this database (the outbox row that matched it)
  matched_at timestamptz,
  -- its commit or failure is in the ledger
  closed_at  timestamptz
);
create index privacy_ledger_pending_subject_idx on private.privacy_ledger_pending (kind, subject) where matched_at is null;

create table private.privacy_ledger_outbox (
  id         bigint generated always as identity primary key,
  kind       text not null check (kind ~ '^[a-z_]{1,20}$'),
  -- the subject's fields, in the ledger's order (packages/domain PRL_FIELDS), as text
  ref        jsonb not null check (jsonb_typeof(ref) = 'array'),
  -- whose API role deleted it: a person (authenticated), the service role, or the database itself (dashboard, Auth)
  actor      text not null check (actor in ('user', 'service', 'system')),
  -- a file removed within ten minutes of its upload (an upload the app undid)
  young      boolean not null default false,
  created_at timestamptz not null default now(),
  -- set by the relay: the action it went to, and how ('app': the app's intent; the others: an action of its own)
  action_id  uuid,
  origin     text check (origin in ('app', 'deferred', 'backstop', 'scope', 'system')),
  done_at    timestamptz
);
create index privacy_ledger_outbox_open_idx on private.privacy_ledger_outbox (id) where done_at is null;
create index privacy_ledger_outbox_action_idx on private.privacy_ledger_outbox (action_id);

create table private.privacy_ledger_ack (
  action_id  uuid not null,
  phase      text not null check (phase in ('intent', 'commit', 'failure')),
  day        date not null,
  created_at timestamptz not null default now(),
  shipped_at timestamptz,
  primary key (action_id, phase)
);
create index privacy_ledger_ack_day_idx on private.privacy_ledger_ack (day) where phase = 'commit';
create index privacy_ledger_ack_unshipped_idx on private.privacy_ledger_ack (day) where shipped_at is null;

create table private.privacy_ledger_state (
  id           boolean primary key default true check (id),
  -- a restored database is held (the app answers 503 maintenance) until the replay is certified
  held         boolean not null default false,
  held_since   timestamptz,
  certified_at timestamptz,
  -- the release gate was last verified open against the ledger (at most hourly): a database restored from an older
  -- backup carries an old one, and stays closed while the ledger cannot be read
  verified_open_at timestamptz,
  -- the owner's override for a long ledger outage (private.privacy_ledger_override): until when, and why (a code)
  override_until  timestamptz,
  override_reason text check (override_reason in ('ledger_outage', 'switch_on', 'maintenance')),
  -- the restore point the hold is for (the restore tool's hold): every step of that restore is recorded against it
  restore_point   timestamptz,
  check (not held or held_since is not null),
  check ((override_until is null) = (override_reason is null))
);
insert into private.privacy_ledger_state (id) values (true);

create table private.privacy_ledger_deferred (
  user_id       uuid primary key references auth.users on delete cascade,
  registered_at timestamptz not null default now(),
  attempts      int not null default 0,
  last_attempt  timestamptz,
  -- blocked: carrying it out was refused by the account's own rule (the only owner of a shared household)
  state         text not null default 'waiting' check (state in ('waiting', 'blocked'))
);

create table private.privacy_ledger_resolutions (
  action_id   uuid primary key,
  decision    text not null check (decision in ('apply', 'skip')),
  resolved_at timestamptz not null,
  -- HMAC of the operator's label under the ledger's subject key: no name in clear
  resolver    text not null check (resolver ~ '^[0-9a-f]{64}$')
);

-- Who changed the override, and when, and the restore tool's hold clearing an inherited override or heartbeat: codes
-- only (no free text, so no personal data can be written here).
-- Every change of the override and the heartbeat, and the steps of a restore (BACKUP-RECOVERY §7.6): the restore
-- tool records 'held' (a restore point), each mandatory step it or Shared Racks' replay completed ('step_done', with
-- counts) or an operator skipped with a reason code ('step_skipped'), and certify checks them. Counts and codes only;
-- objects_digest is an md5 over the stored files' (bucket, name) rows at that moment, never printed.
create table private.privacy_ledger_audit (
  id     bigint generated always as identity primary key,
  at     timestamptz not null default clock_timestamp(),
  event  text not null check (event in ('override_set', 'override_cleared', 'heartbeat_cleared', 'held', 'step_done',
                                        'step_skipped')),
  until  timestamptz,
  reason text not null check (reason in ('ledger_outage', 'switch_on', 'maintenance', 'restore',
                                         'old_project_unavailable', 'shared_racks_not_installed', 'no_storage_backup')),
  step   text check (step in ('ledger_apply', 'sr_replay', 'storage_restore')),
  restore_point  timestamptz,
  counts         jsonb check (counts is null or (jsonb_typeof(counts) = 'object'
                                                 and not jsonb_path_exists(counts, '$.* ? (@.type() != "number")'))),
  objects_digest text check (objects_digest is null or objects_digest ~ '^[0-9a-f]{32}$'),
  -- a step's evidence, short plain values under named keys, never a person's id, a file name or a secret: the hold's
  -- target project (projectRef, and urlCheck 'unchecked' when the database URL named none); the Storage step's backup, target, report time and exclusion list SHA-256
  -- (storage-done); the owner's approval of a skip the tool cannot check (approvedBy: key id and an HMAC of the label)
  evidence jsonb check (evidence is null or (jsonb_typeof(evidence) = 'object' and not jsonb_path_exists(evidence,
    '$.keyvalue() ? (!(@.key == "projectRef" || @.key == "backupId" || @.key == "reportAt" || @.key == "exclusionsSha256"
                       || @.key == "approvedBy" || @.key == "urlCheck")
                     || @.value.type() != "string" || !(@.value like_regex "^[A-Za-z0-9:._-]{1,96}$"))'))),
  check ((event in ('step_done', 'step_skipped')) = (step is not null)),
  check (event not in ('held', 'step_done', 'step_skipped') or restore_point is not null),
  check ((event = 'step_skipped') = (reason in ('old_project_unavailable', 'shared_racks_not_installed',
                                                'no_storage_backup'))),
  check (step is distinct from 'ledger_apply' or event = 'step_done'),
  check (evidence is null or event in ('held', 'step_skipped')
         or (event = 'step_done' and step = 'storage_restore')),
  check (event <> 'held' or evidence is null
         or not jsonb_path_exists(evidence, '$.keyvalue() ? (@.key != "projectRef" && @.key != "urlCheck")')),
  check (event <> 'step_done' or evidence is null
         or not jsonb_path_exists(evidence, '$.keyvalue() ? (@.key != "projectRef" && @.key != "backupId"
                                                             && @.key != "reportAt" && @.key != "exclusionsSha256")')),
  check (event <> 'step_skipped' or evidence is null
         or not jsonb_path_exists(evidence, '$.keyvalue() ? (@.key != "approvedBy")'))
);

-- The stored files' rows, as one digest (the restore's steps compare it: BACKUP-RECOVERY §7.6). Owner only.
create function private.privacy_ledger_objects_digest() returns text
  language sql stable set search_path = '' as $$
  select md5(coalesce(string_agg(bucket_id || '/' || name, E'\n' order by bucket_id, name), ''))
    from storage.objects
$$;
revoke all on function private.privacy_ledger_objects_digest() from public, anon, authenticated, service_role;

alter table private.privacy_ledger_pending enable row level security;
alter table private.privacy_ledger_outbox enable row level security;
alter table private.privacy_ledger_ack enable row level security;
alter table private.privacy_ledger_state enable row level security;
alter table private.privacy_ledger_deferred enable row level security;
alter table private.privacy_ledger_resolutions enable row level security;
alter table private.privacy_ledger_audit enable row level security;
revoke all on private.privacy_ledger_pending, private.privacy_ledger_outbox, private.privacy_ledger_ack,
  private.privacy_ledger_state, private.privacy_ledger_deferred, private.privacy_ledger_resolutions,
  private.privacy_ledger_audit
  from public, anon, authenticated, service_role;

-- ---- 2. The backstop: one outbox row per deleted row --------------------------------------------------------------

create function private.privacy_ledger_ts(t timestamptz) returns text
  language sql immutable set search_path = '' as $$
  select to_char(t at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
$$;

-- The API role of the statement: PostgREST and Storage set request.jwt.claims (and SET ROLE); Auth's admin API, the
-- dashboard and psql set none ('system').
create function private.privacy_ledger_actor() returns text
  language sql stable set search_path = '' as $$
  select case coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role',
                       nullif(current_setting('request.jwt.claim.role', true), ''),
                       nullif(current_setting('role', true), 'none'), '')
           when 'authenticated' then 'user' when 'service_role' then 'service' else 'system' end
$$;

create function private.privacy_ledger_capture() returns trigger
  language plpgsql security definer set search_path = '' as $$
declare
  k text := tg_argv[0];
  o jsonb := to_jsonb(old);
  n jsonb := case when tg_op = 'UPDATE' then to_jsonb(new) end;
  ref jsonb;
  young boolean := false;
begin
  -- pg_cron's retention, the restore's replay: not here. (No depth rule: a delete made inside another trigger is
  -- captured; household_members_cleanup and community_review_follow_tasting delete person data that way.)
  if coalesce(current_setting('cellr.privacy_replay', true), '') = 'on'
     or current_setting('application_name', true) = 'pg_cron' then
    return null;
  end if;
  -- A cascade, from this explicit list of parents (the restore re-deletes the parent and the rest follows):
  --   household_stay, tasting, conversation: their household;
  --   household_stay, tasting, review, push, conversation, submission, rack_stay: their person's account;
  --   friendship: either person's account; tasting: its vintage; review (deleted): its wine or record;
  --   review (deleted): its tasting's household or vintage (a tasting that goes with them releases its review in its
  --   own BEFORE DELETE trigger, while the tasting row still exists).
  -- A household has no parent: whoever deleted it, it is captured.
  if (k in ('household_stay', 'tasting', 'conversation')
        and not exists (select 1 from public.households where id = (o ->> 'household_id')::uuid))
     or (k in ('household_stay', 'tasting', 'review', 'push', 'conversation', 'submission', 'rack_stay')
        and not exists (select 1 from auth.users where id = (o ->> 'user_id')::uuid))
     or (k = 'friendship' and (not exists (select 1 from auth.users where id = (o ->> 'requester')::uuid)
                               or not exists (select 1 from auth.users where id = (o ->> 'addressee')::uuid)))
     or (k = 'tasting' and not exists (select 1 from public.wine_vintages where id = (o ->> 'vintage_id')::uuid))
     or (k = 'review' and tg_op = 'DELETE'
         and not exists (select 1 from public.wines w where w.id = (o ->> 'subject_wine_id')::uuid)
         and not exists (select 1 from public.catalog_external_records x where x.id = (o ->> 'subject_record_id')::uuid))
     or (k = 'review' and tg_op = 'DELETE'
         and exists (select 1 from public.tastings t
                      where t.id = (o ->> 'tasting_id')::uuid
                        and (not exists (select 1 from public.households h where h.id = t.household_id)
                             or not exists (select 1 from public.wine_vintages v where v.id = t.vintage_id)))) then
    return null;
  end if;
  case k
    when 'household_stay' then
      ref := jsonb_build_array(o ->> 'household_id', o ->> 'user_id',
                               private.privacy_ledger_ts((o ->> 'joined_at')::timestamptz));
    when 'file' then
      if (o ->> 'bucket_id') not in ('bottle-images', 'bottle-submissions', 'tasting-images', 'user-avatars') then
        return null;
      end if;
      ref := jsonb_build_array(o ->> 'bucket_id', o ->> 'name');
      young := coalesce((o ->> 'created_at')::timestamptz > now() - interval '10 minutes', false);
    when 'review' then
      -- deleted (by its author), or on an update: removed by a moderator, or its text cleared by its author
      if tg_op = 'UPDATE' and not (
           (n ->> 'status' = 'removed' and o ->> 'status' is distinct from 'removed')
           or (o ->> 'body' is not null and n ->> 'body' is null)) then
        return null;
      end if;
      ref := jsonb_build_array(o ->> 'id');
    when 'conversation' then
      -- a conversation that was no longer alive goes by retention (time, or its person left the household): not here
      if not private.sommelier_alive((o ->> 'household_id')::uuid, (o ->> 'user_id')::uuid,
                                     (o ->> 'last_activity_at')::timestamptz) then
        return null;
      end if;
      ref := jsonb_build_array(o ->> 'id');
    when 'rack_stay' then
      if tg_op = 'UPDATE' and not (o ->> 'status' = 'active' and n ->> 'status' is distinct from 'active') then
        return null;
      end if;
      ref := jsonb_build_array(o ->> 'rack_id', o ->> 'user_id',
                               private.privacy_ledger_ts((o ->> 'joined_at')::timestamptz));
    when 'request' then
      -- an EXECUTED decision only: a grant (open -> granted: an erasure or objection forgets the person, a
      -- rectification renames, an access or portability request starts its hold). Never a refusal, an admin's closing
      -- or the system's closing of an expired hold ('expired'): none of those is replayed as executed (the restore
      -- grants again through the register's own functions: scripts/privacy-ledger/src/replay.ts)
      if tg_op <> 'UPDATE' or not (n ->> 'status' = 'granted' and o ->> 'status' = 'open') then
        return null;
      end if;
      ref := jsonb_build_array(o ->> 'id');
    when 'consent' then
      -- catalogue consent withdrawn (becomes false: 0024/0029 forget the person's signals), or that withdrawal undone
      -- (false becomes yes or no choice). Not a deletion: recorded so a restore keeps the person's latest choice.
      if n ->> 'catalog_contribute' = 'false' and o ->> 'catalog_contribute' is distinct from 'false' then
        k := 'consent_off';
      elsif o ->> 'catalog_contribute' = 'false' and n ->> 'catalog_contribute' is distinct from 'false' then
        k := 'consent_on';
      else
        return null;
      end if;
      ref := jsonb_build_array(o ->> 'id');
      -- only the newest change the relay has not taken yet is kept: one relay pass ships one choice per person
      delete from private.privacy_ledger_outbox x
       where x.kind in ('consent_off', 'consent_on') and x.action_id is null and x.ref ->> 0 = o ->> 'id';
    else
      -- account, household, tasting, friendship, push, submission: the row's own id
      ref := jsonb_build_array(o ->> 'id');
  end case;
  insert into private.privacy_ledger_outbox (kind, ref, actor, young)
  values (k, ref, private.privacy_ledger_actor(), young);
  return null;
end $$;
revoke all on function private.privacy_ledger_capture() from public, anon, authenticated, service_role;

create trigger a_privacy_ledger_capture after delete on auth.users
  for each row execute function private.privacy_ledger_capture('account');
create trigger a_privacy_ledger_capture after delete on public.households
  for each row execute function private.privacy_ledger_capture('household');
create trigger a_privacy_ledger_capture after delete on public.household_members
  for each row execute function private.privacy_ledger_capture('household_stay');
create trigger a_privacy_ledger_capture after delete on storage.objects
  for each row execute function private.privacy_ledger_capture('file');
create trigger a_privacy_ledger_capture after delete on public.tastings
  for each row execute function private.privacy_ledger_capture('tasting');
create trigger a_privacy_ledger_capture after delete or update of status, body on public.community_reviews
  for each row execute function private.privacy_ledger_capture('review');
create trigger a_privacy_ledger_capture after delete on public.friendships
  for each row execute function private.privacy_ledger_capture('friendship');
create trigger a_privacy_ledger_capture after delete on public.push_subscriptions
  for each row execute function private.privacy_ledger_capture('push');
create trigger a_privacy_ledger_capture after delete on public.sommelier_conversations
  for each row execute function private.privacy_ledger_capture('conversation');
create trigger a_privacy_ledger_capture after delete on public.bottle_photo_submissions
  for each row execute function private.privacy_ledger_capture('submission');
create trigger a_privacy_ledger_capture after update of catalog_contribute on public.profiles
  for each row execute function private.privacy_ledger_capture('consent');

-- Shared Racks (0066): a stay that ends (left, or removed) and a privacy request decided. KEEP IN STEP: 0066 (Shared
-- Racks foundation branch) ends with an idempotent copy of these two CREATE TRIGGER statements, for the order 0067
-- before 0066; 99_privacy_ledger.test.sql pins their definition, so a change here or there fails a test. Only when 0066 ran (HARD
-- RULE: 0066 is applied first; when it is not, privacy_ledger_status reports srUncaptured and Health fails). The app's
-- hooks for these come with the Shared Racks follow-up; until then they are relayed as backstops. Applied the other
-- way round, 0066 creates these two triggers itself, idempotently, when private.privacy_ledger_capture exists
-- (HANDOFF-SHARED-RACKS.md).
do $$
begin
  if to_regclass('private.shared_rack_members') is not null then
    execute 'create trigger a_privacy_ledger_capture after delete or update of status on private.shared_rack_members
               for each row execute function private.privacy_ledger_capture(''rack_stay'')';
  end if;
  if to_regclass('private.shared_rack_privacy_requests') is not null then
    execute 'create trigger a_privacy_ledger_capture after update of status on private.shared_rack_privacy_requests
               for each row execute function private.privacy_ledger_capture(''request'')';
  end if;
end $$;

-- ---- 3. The app's side (service role only) ------------------------------------------------------------------------

-- An intent the app has written to the ledger, before its deletion runs.
create function public.privacy_ledger_pend(p_action uuid, p_kind text, p_subject text, p_auth text)
  returns void language sql volatile security definer set search_path = '' as $$
  insert into private.privacy_ledger_pending (action_id, kind, subject, auth)
  values (p_action, p_kind, p_subject, p_auth)
$$;

-- What the relay has to do: outbox rows not yet relayed (oldest first), the open intents they may match, and every
-- ack whose record is not in the ledger yet (with what the record needs). One call, one snapshot.
create function public.privacy_ledger_relay_work(p_limit int default 200) returns jsonb
  language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'outbox', coalesce((
      select jsonb_agg(jsonb_build_object('id', x.id, 'kind', x.kind, 'ref', x.ref, 'actor', x.actor,
                                          'young', x.young, 'actionId', x.action_id) order by x.id)
        from (select * from private.privacy_ledger_outbox where done_at is null and action_id is null
               order by id limit least(greatest(p_limit, 1), 1000)) x), '[]'::jsonb),
    'pending', coalesce((
      select jsonb_agg(jsonb_build_object('actionId', p.action_id, 'kind', p.kind, 'subject', p.subject))
        from private.privacy_ledger_pending p where p.matched_at is null and p.closed_at is null), '[]'::jsonb),
    -- accounts and households being deleted (last two hours, any state): the files that go with them are theirs
    'recent', coalesce((
      select jsonb_agg(jsonb_build_object('kind', p.kind, 'subject', p.subject))
        from private.privacy_ledger_pending p
       where p.kind in ('account', 'household') and p.created_at > now() - interval '2 hours'), '[]'::jsonb),
    'unshipped', coalesce((
      select jsonb_agg(jsonb_build_object('actionId', a.action_id, 'phase', a.phase, 'day', a.day,
                                          'kind', x.kind, 'ref', x.ref, 'origin', x.origin) order by a.day, a.action_id)
        from (select * from private.privacy_ledger_ack where shipped_at is null
               order by day limit least(greatest(p_limit, 1), 1000)) a
        left join private.privacy_ledger_outbox x on x.action_id = a.action_id), '[]'::jsonb))
$$;

-- Gives outbox rows their action, atomically: [{id, actionId (the intent it matched, or null for one of its own),
-- origin}]. An outbox row keeps the first action it was given (two relays at once agree). Acks are written for what
-- the ledger must now hold: a commit, and for an action of its own its intent too. Returns the acks to send.
create function public.privacy_ledger_relay_assign(p_rows jsonb) returns jsonb
  language plpgsql volatile security definer set search_path = '' as $$
declare r jsonb; got uuid; o text; today date := (now() at time zone 'UTC')::date;
begin
  for r in select * from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) loop
    o := r ->> 'origin';
    if o not in ('app', 'deferred', 'backstop', 'scope', 'system') then raise exception 'bad origin' using errcode = '22023'; end if;
    update private.privacy_ledger_outbox
       set action_id = coalesce(action_id, coalesce((r ->> 'actionId')::uuid, gen_random_uuid())),
           origin = coalesce(origin, o)
     where id = (r ->> 'id')::bigint
     returning action_id, origin into got, o;
    if got is null then continue; end if;
    if o in ('app', 'deferred') then
      update private.privacy_ledger_pending set matched_at = coalesce(matched_at, now()) where action_id = got;
    else
      insert into private.privacy_ledger_ack (action_id, phase, day) values (got, 'intent', today)
      on conflict do nothing;
    end if;
    insert into private.privacy_ledger_ack (action_id, phase, day) values (got, 'commit', today)
    on conflict do nothing;
    update private.privacy_ledger_outbox set done_at = now() where id = (r ->> 'id')::bigint;
  end loop;
  return (select coalesce(jsonb_agg(jsonb_build_object('actionId', a.action_id, 'phase', a.phase, 'day', a.day,
                                                       'kind', x.kind, 'ref', x.ref, 'origin', x.origin)), '[]'::jsonb)
            from private.privacy_ledger_ack a
            left join private.privacy_ledger_outbox x on x.action_id = a.action_id
           where a.shipped_at is null);
end $$;

-- Intents whose deletion never reached the database within p_minutes: closed as failed (ack 'failure'), returned to
-- be sent. Not while an outbox row of the same kind, written after the intent, is still unrelayed (beyond the relay's
-- batch, or committed after its snapshot): that row may be this action's own deletion, and a failure record would
-- make a restore skip an action the person was told succeeded (ADR §2.10). The database cannot tell (the subject is a
-- keyed hash), so it waits: the next pass matches the row, or the intent fails once no such row is left.
create function public.privacy_ledger_relay_timeouts(p_minutes int default 15) returns jsonb
  language plpgsql volatile security definer set search_path = '' as $$
declare today date := (now() at time zone 'UTC')::date;
begin
  with gone as (
    update private.privacy_ledger_pending p set closed_at = now()
     where p.matched_at is null and p.closed_at is null
       and p.created_at < now() - make_interval(mins => greatest(p_minutes, 1))
       and not exists (select 1 from private.privacy_ledger_outbox x
                        where x.action_id is null and x.done_at is null and x.kind = p.kind
                          and x.created_at >= p.created_at)
    returning p.action_id)
  insert into private.privacy_ledger_ack (action_id, phase, day) select action_id, 'failure', today from gone
  on conflict do nothing;
  return (select coalesce(jsonb_agg(jsonb_build_object('actionId', action_id, 'phase', phase, 'day', day)), '[]'::jsonb)
            from private.privacy_ledger_ack where shipped_at is null and phase = 'failure');
end $$;

-- The records of these acks are in the ledger now.
create function public.privacy_ledger_shipped(p_items jsonb) returns int
  language plpgsql volatile security definer set search_path = '' as $$
declare n int;
begin
  update private.privacy_ledger_ack a set shipped_at = coalesce(a.shipped_at, now())
    from jsonb_to_recordset(coalesce(p_items, '[]'::jsonb)) as i("actionId" uuid, phase text)
   where a.action_id = i."actionId" and a.phase = i.phase;
  get diagnostics n = row_count;
  update private.privacy_ledger_pending p set closed_at = coalesce(p.closed_at, now())
    from jsonb_to_recordset(coalesce(p_items, '[]'::jsonb)) as i("actionId" uuid, phase text)
   where p.action_id = i."actionId" and i.phase in ('commit', 'failure');
  return n;
end $$;

-- An intent the app closed itself (its delete failed, or it was cancelled before it ran): no relay failure for it.
create function public.privacy_ledger_close(p_action uuid) returns void
  language sql volatile security definer set search_path = '' as $$
  update private.privacy_ledger_pending set closed_at = coalesce(closed_at, now())
   where action_id = p_action and matched_at is null
$$;

-- May day p_day be sealed: is nothing of it (or before it) still to be sent?
create function public.privacy_ledger_seal_ready(p_day date) returns boolean
  language sql stable security definer set search_path = '' as $$
  select not exists (select 1 from private.privacy_ledger_ack where shipped_at is null and day <= p_day)
$$;

-- The release gate's database side: the hold, the commits acknowledged per day since p_from, which of p_ids are
-- acknowledged commits, how long ago (seconds, by this database's clock) the gate was last verified open here, and
-- whether the owner's override is active.
create function public.privacy_ledger_gate(p_from date, p_ids uuid[] default '{}') returns jsonb
  language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'held', (select held from private.privacy_ledger_state),
    'verifiedAgeSec', (select floor(extract(epoch from now() - verified_open_at))::int
                         from private.privacy_ledger_state),
    'overrideActive', (select coalesce(override_until > now(), false) from private.privacy_ledger_state),
    'days', coalesce((select jsonb_object_agg(d.day, d.n) from (
               select day, count(*) as n from private.privacy_ledger_ack
                where phase = 'commit' and day >= p_from group by day) d), '{}'::jsonb),
    'acked', coalesce((select jsonb_agg(a.action_id) from private.privacy_ledger_ack a
                        where a.phase = 'commit' and a.action_id = any (coalesce(p_ids, '{}'))), '[]'::jsonb))
$$;

-- Is this database held? The one bit the release gate needs when its service-role read fails (a restore into a project
-- whose service key is missing or stale): asked with the publishable key, so it answers for anon and authenticated.
-- Returns the boolean only, nothing else of the state.
create function public.privacy_ledger_held() returns boolean
  language sql stable security definer set search_path = '' as $$
  select coalesce((select held from private.privacy_ledger_state), true)
$$;

-- The gate was verified open against the ledger: the heartbeat. At most once an hour, never on a held database.
create function public.privacy_ledger_gate_verified() returns void
  language sql volatile security definer set search_path = '' as $$
  update private.privacy_ledger_state set verified_open_at = now()
   where not held and (verified_open_at is null or verified_open_at < now() - interval '1 hour')
$$;

-- Numbers for Health (no id, no subject).
create function public.privacy_ledger_status() returns jsonb
  language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'held', (select held from private.privacy_ledger_state),
    'pendingOpen', (select count(*) from private.privacy_ledger_pending where closed_at is null),
    'inDoubt', (select count(*) from private.privacy_ledger_pending
                 where closed_at is null and matched_at is null and created_at < now() - interval '15 minutes'),
    'outboxBacklog', (select count(*) from private.privacy_ledger_outbox where done_at is null),
    'oldestBacklogSec', (select coalesce(extract(epoch from now() - min(created_at))::int, 0)
                           from private.privacy_ledger_outbox where done_at is null),
    'unledgered24h', (select count(*) from private.privacy_ledger_outbox
                       where origin = 'backstop' and created_at > now() - interval '24 hours'),
    'system24h', (select count(*) from private.privacy_ledger_outbox
                   where origin = 'system' and created_at > now() - interval '24 hours'),
    'unshipped', (select count(*) from private.privacy_ledger_ack where shipped_at is null),
    'deferredWaiting', (select count(*) from private.privacy_ledger_deferred where state = 'waiting'),
    'deferredBlocked', (select count(*) from private.privacy_ledger_deferred where state = 'blocked'),
    'overrideActive', (select coalesce(override_until > now(), false) from private.privacy_ledger_state),
    -- Shared Racks' tables without the capture trigger (0067 applied before 0066): their departures are not captured
    'srUncaptured', exists (
      select 1 from (values ('private.shared_rack_members'), ('private.shared_rack_privacy_requests')) t(name)
       where to_regclass(t.name) is not null
         and not exists (select 1 from pg_catalog.pg_trigger g
                          where g.tgrelid = to_regclass(t.name) and g.tgname = 'a_privacy_ledger_capture')))
$$;

-- The owner's override for a ledger outage that lasts longer than the heartbeat window (BACKUP-RECOVERY §7.6): until
-- p_until (at most 7 days ahead; null clears it), for a reason code. While it is active the release gate opens in
-- degraded mode (reason override) when the ledger cannot be read or is not configured; a held database, a gap and a
-- bad seal stay closed, and destructive actions are still refused (they need the ledger). Every change is audited.
-- No API role may run it: the owner runs it in the SQL editor.
create function private.privacy_ledger_override(p_until timestamptz, p_reason text) returns void
  language plpgsql volatile security invoker set search_path = '' as $$
begin
  if p_reason is null or p_reason not in ('ledger_outage', 'switch_on', 'maintenance') then
    raise exception 'reason must be ledger_outage, switch_on or maintenance' using errcode = '22023';
  end if;
  if p_until is not null and (p_until <= now() or p_until > now() + interval '7 days') then
    raise exception 'the override ends within 7 days from now' using errcode = '22023';
  end if;
  update private.privacy_ledger_state
     set override_until = p_until, override_reason = case when p_until is null then null else p_reason end;
  insert into private.privacy_ledger_audit (event, until, reason)
  values (case when p_until is null then 'override_cleared' else 'override_set' end, p_until, p_reason);
end $$;
revoke all on function private.privacy_ledger_override(timestamptz, text) from public, anon, authenticated, service_role;

-- ---- 4. The alternative procedure while the ledger is down: "deletion requested" ----------------------------------

-- The person's own registration, confirmed by their own e-mail address typed (checked here, against auth.users, so
-- a direct call cannot skip it). Idempotent: a second call changes nothing (a 'blocked' one stays blocked). Returns
-- the registration's state. It lives only in this database until it is carried out (ADR).
create function public.privacy_ledger_request_deletion(p_email text) returns text
  language plpgsql volatile security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if not exists (select 1 from auth.users u
                  where u.id = auth.uid() and u.email is not null
                    and lower(u.email) = lower(btrim(coalesce(p_email, '')))) then
    raise exception 'email_mismatch' using errcode = '22023';
  end if;
  insert into private.privacy_ledger_deferred (user_id) values (auth.uid())
  on conflict (user_id) do nothing;
  return (select d.state from private.privacy_ledger_deferred d where d.user_id = auth.uid());
end $$;

-- The person withdraws their registration (waiting or blocked). True when there was one.
create function public.privacy_ledger_withdraw_deletion() returns boolean
  language plpgsql volatile security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  delete from private.privacy_ledger_deferred where user_id = auth.uid();
  return found;
end $$;

-- Before the app writes "my review, removed by me" to the ledger: is it mine, and is there something to remove (a
-- published review, or the text of a moderated one)? Without this an unauthorised id would get a ledger record.
create function public.privacy_ledger_my_review(p_review uuid) returns boolean
  language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.community_reviews r
                  where r.id = p_review and r.user_id = auth.uid()
                    and (r.status = 'published' or r.body is not null))
$$;

-- Whether I have one waiting (the account page says so).
create function public.privacy_ledger_my_deletion_request() returns text
  language sql stable security definer set search_path = '' as $$
  select d.state from private.privacy_ledger_deferred d where d.user_id = auth.uid()
$$;

-- The relay's side: the next registrations to carry out, and the outcome of one attempt.
create function public.privacy_ledger_deferred_due(p_limit int default 5) returns uuid[]
  language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(user_id order by registered_at), '{}') from (
    select user_id, registered_at from private.privacy_ledger_deferred
     where state = 'waiting' and (last_attempt is null or last_attempt < now() - interval '10 minutes')
     order by registered_at limit least(greatest(p_limit, 1), 50)) d
$$;
create function public.privacy_ledger_deferred_attempt(p_user uuid, p_blocked boolean) returns void
  language sql volatile security definer set search_path = '' as $$
  update private.privacy_ledger_deferred
     set attempts = attempts + 1, last_attempt = now(), state = case when p_blocked then 'blocked' else state end
   where user_id = p_user
$$;

-- Cheap blocking while it waits: no reminders or notices are pushed to the person (the push jobs ask this).
create function public.privacy_ledger_deferred_users() returns uuid[]
  language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(user_id), '{}') from private.privacy_ledger_deferred
$$;

-- ---- 5. Retention -------------------------------------------------------------------------------------------------
-- Relayed outbox rows and closed intents after two days; acks after 43 days (the ledger keeps its records 42). An
-- outbox row the relay has not taken is NEVER emptied while the ledger is in use (a gate heartbeat or an ack within
-- 43 days): Health fails once one is 26 hours old, and the relay takes it when the ledger answers again. While the
-- ledger is not in use (switched off, or never switched on) unrelayed rows go after two days too, so the ids of what
-- people deleted are not kept: then nothing is recorded, which is what "off" means.
-- Runs as its owner from pg_cron (security invoker; no API role may execute it).
create function public.privacy_ledger_purge() returns integer
  language plpgsql volatile security invoker set search_path = '' as $$
declare n int := 0; m int;
  in_use boolean := exists (select 1 from private.privacy_ledger_state
                             where verified_open_at > now() - interval '43 days')
                    or exists (select 1 from private.privacy_ledger_ack
                                where created_at > now() - interval '43 days');
begin
  delete from private.privacy_ledger_outbox
   where created_at < now() - interval '2 days' and (done_at is not null or not in_use);
  get diagnostics m = row_count; n := n + m;
  delete from private.privacy_ledger_pending where closed_at < now() - interval '2 days';
  get diagnostics m = row_count; n := n + m;
  delete from private.privacy_ledger_ack where shipped_at is not null and day < (now() at time zone 'UTC')::date - 43;
  get diagnostics m = row_count; n := n + m;
  return n;
end $$;

revoke all on function private.privacy_ledger_ts(timestamptz), private.privacy_ledger_actor()
  from public, anon, authenticated, service_role;
revoke all on function public.privacy_ledger_pend(uuid, text, text, text), public.privacy_ledger_relay_work(int),
  public.privacy_ledger_relay_assign(jsonb), public.privacy_ledger_relay_timeouts(int),
  public.privacy_ledger_shipped(jsonb), public.privacy_ledger_close(uuid), public.privacy_ledger_seal_ready(date),
  public.privacy_ledger_gate(date, uuid[]), public.privacy_ledger_gate_verified(), public.privacy_ledger_status(),
  public.privacy_ledger_deferred_due(int), public.privacy_ledger_deferred_attempt(uuid, boolean),
  public.privacy_ledger_deferred_users(), public.privacy_ledger_request_deletion(text),
  public.privacy_ledger_withdraw_deletion(), public.privacy_ledger_my_deletion_request(),
  public.privacy_ledger_my_review(uuid), public.privacy_ledger_held()
  from public, anon, authenticated;
-- the purge is pg_cron's (it runs as the owner): no API role
revoke all on function public.privacy_ledger_purge() from public, anon, authenticated, service_role;
grant execute on function public.privacy_ledger_pend(uuid, text, text, text), public.privacy_ledger_relay_work(int),
  public.privacy_ledger_relay_assign(jsonb), public.privacy_ledger_relay_timeouts(int),
  public.privacy_ledger_shipped(jsonb), public.privacy_ledger_close(uuid), public.privacy_ledger_seal_ready(date),
  public.privacy_ledger_gate(date, uuid[]), public.privacy_ledger_gate_verified(), public.privacy_ledger_status(),
  public.privacy_ledger_deferred_due(int), public.privacy_ledger_deferred_attempt(uuid, boolean),
  public.privacy_ledger_deferred_users()
  to service_role;
-- the hold, as a boolean, for the release gate's fallback read (publishable key)
grant execute on function public.privacy_ledger_held() to anon, authenticated, service_role;
grant execute on function public.privacy_ledger_request_deletion(text), public.privacy_ledger_withdraw_deletion(),
  public.privacy_ledger_my_deletion_request(), public.privacy_ledger_my_review(uuid)
  to authenticated;

-- Every hour at :37. On Supabase pg_cron is available and this creates the job; elsewhere (plain Postgres in tests and
-- CI) it is skipped with a warning.
-- Verify after running: select jobname, schedule, active from cron.job where jobname = 'privacy-ledger-purge';
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('privacy-ledger-purge', '37 * * * *', 'select public.privacy_ledger_purge()');
  else
    raise warning 'pg_cron is not available: the privacy ledger outbox is not trimmed. Schedule public.privacy_ledger_purge() hourly (docs/BACKUP-RECOVERY.md §7.6).';
  end if;
exception when others then
  raise warning 'could not schedule the privacy ledger purge (%): schedule public.privacy_ledger_purge() hourly by hand (docs/BACKUP-RECOVERY.md §7.6).', sqlerrm;
end $$;
