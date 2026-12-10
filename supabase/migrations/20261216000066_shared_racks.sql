-- =====================================================================
-- 0066 Shared racks: one physical rack, several households, every bottle its own owner
-- =====================================================================
-- docs/sprints/smart-cellar-3d/ADR-010-shared-racks.md says what these mean and why.
--
-- ADDITIVE ONLY. Nothing that exists is dropped, renamed, rewritten or loosened:
--   * seven new tables in `private` (not reachable through the API at all), each with row level security on, no
--     policy and no grant to any API role;
--   * new functions: the only way in. Everything in `public` is SECURITY DEFINER with an empty search_path, takes
--     the person from auth.uid() and from nothing else, and checks that person's ACTIVE membership itself;
--   * two new triggers on public.bottles, both calling one function that does a single index probe and returns for
--     every bottle that is not in a shared rack (which is every bottle that exists when this runs);
--   * one new foreign key INTO public.bottles (from the placements table). No column, constraint, policy, grant or
--     function of bottles, cellar_locations, households or any other existing table changes.
--
-- The model in five lines:
--   A shared rack is its own thing (not a household, not a cellar_locations row) with members per USER.
--   A bottle in it stays an ordinary public.bottles row of its owner's household, with no private place.
--   Where it stands is ONE row of private.shared_rack_placements: unique per whole spot, unique per bottle.
--   Whose it is, who placed it, who acts and which household the record is in are four different columns.
--   Every change writes private.shared_rack_events, which nobody can update or delete.
--
-- Locks. Every write to a rack takes the row lock of that rack first (FOR NO KEY UPDATE) and then reads the caller's
-- own member row FOR SHARE requiring 'active': so all writes to one rack are serial, and a member who is removed
-- either had their change committed before the removal or is refused. The order is always rack, then member rows,
-- then a bottle, then a placement. The two paths that come from the owner's own side (the trigger on bottles, and
-- shared_rack_withdraw_bottle) hold a bottle and delete a placement; they never ask for the rack's lock. What they do
-- take on the rack is the FOR KEY SHARE of the foreign key when their line of history is inserted, and that is
-- exactly what FOR NO KEY UPDATE lets through (FOR UPDATE would not: scripts/db-shared-racks-concurrency.sh found
-- that deadlock, opening a bottle at home against a move in the rack). So a private flow never waits for a rack.
--
-- Privacy (ADR-010 §15, docs/sprints/smart-cellar-3d/SHARED-RACKS-PRIVACY.md):
--   * a line of history names a person only while they are an active member of that rack: leaving or being removed
--     clears them from every line of that rack in the same transaction (section 3), and an account's deletion clears
--     them everywhere. A bottle that still stands keeps its owner's name: the members must know whose it is;
--   * retention (section 8, private.shared_rack_retention, hourly by pg_cron as `shared-racks-retention`): answered
--     invitations go after 30 days, ended memberships after 12 months, a line of history (in every rack) stops saying
--     who, which bottle and the minute after 36 months, and an archived rack goes whole 24 months after it SETTLED (its
--     last bottle left). A standing bottle is operational data: it is never released by the retention;
--   * privacy requests (section 8): an operator's register without free text; access, rectification, erasure,
--     objection, restriction and portability each handled on its own, none of them by ending the membership;
--   * the operator sees counts only (public.admin_shared_racks_privacy, service role);
--   * the history stays append-only: each of these exceptions proves itself from the data (section 2).
--
-- Rollback (only for a database on which no shared rack was ever used; it drops the history with everything else).
--   /* Every line below runs as it stands, in this order, once the leading "-- " is taken away; the first only where
--      pg_cron is installed. scripts/db-shared-racks-roundtrip.sh runs it after 0066, checks that the schema is then
--      exactly as before 0066, and applies 0066 again. */
--   select cron.unschedule('shared-racks-retention');
--   begin;
--   drop trigger bottles_shared_rack_update on public.bottles;
--   drop trigger bottles_shared_rack_delete on public.bottles;
--   drop function public.admin_shared_rack_remove_person(uuid, text);
--   drop function public.admin_shared_rack_request_close(uuid, uuid);
--   drop function public.admin_shared_rack_request_decide(uuid, uuid, boolean);
--   drop function public.admin_shared_rack_request_extend(uuid, uuid, text, integer);
--   drop function public.admin_shared_rack_request_open(uuid, text, text, timestamptz);
--   drop function public.admin_shared_rack_request_verify(uuid, uuid);
--   drop function public.admin_shared_rack_requests(uuid, text);
--   drop function public.admin_shared_racks_privacy();
--   drop function public.my_shared_rack_bottles();
--   drop function public.my_shared_rack_export();
--   drop function public.my_shared_rack_history(uuid, integer);
--   drop function public.my_shared_rack_invitations();
--   drop function public.shared_rack_bottles(uuid, uuid);
--   drop function public.shared_rack_cancel_invitation(uuid);
--   drop function public.shared_rack_create(text, public.location_kind, text, text, smallint, smallint, smallint, jsonb);
--   drop function public.shared_rack_events(uuid, uuid, integer, uuid, uuid, uuid, uuid);
--   drop function public.shared_rack_invitations(uuid);
--   drop function public.shared_rack_invite(uuid, uuid);
--   drop function public.shared_rack_leave(uuid);
--   drop function public.shared_rack_members(uuid);
--   drop function public.shared_rack_move(uuid, uuid, smallint, smallint, smallint, smallint, smallint, smallint);
--   drop function public.shared_rack_place(uuid, uuid, smallint, smallint, smallint);
--   drop function public.shared_rack_remove_member(uuid, uuid);
--   drop function public.shared_rack_rename(uuid, text);
--   drop function public.shared_rack_respond_invitation(uuid, boolean);
--   drop function public.shared_rack_save_layout(uuid, public.location_kind, text, text, smallint, smallint, smallint, jsonb, bigint);
--   drop function public.shared_rack_set_archived(uuid, boolean);
--   drop function public.shared_rack_set_member_role(uuid, uuid, text);
--   drop function public.shared_rack_take_out(uuid, uuid, smallint, smallint, smallint);
--   drop function public.shared_rack_withdraw_bottle(uuid);
--   drop function public.shared_racks(uuid, boolean);
--   drop function private.shared_rack_history_line(private.shared_rack_events, uuid);   -- (it takes the table's row)
--   drop table private.shared_rack_events, private.shared_rack_placements, private.shared_rack_invitations,
--     private.shared_rack_members, private.shared_rack_privacy_requests, private.shared_rack_retention_runs,
--     private.shared_racks;
--   drop function private.shared_rack_admin_ok(uuid);
--   drop function private.shared_rack_admin_person(text);
--   drop function private.shared_rack_bottles_of(uuid);
--   drop function private.shared_rack_cancel_invitations_by(uuid, uuid);
--   drop function private.shared_rack_check_layout();
--   drop function private.shared_rack_check_placement();
--   drop function private.shared_rack_depart(uuid, uuid);
--   drop function private.shared_rack_end_membership(uuid, uuid, text, uuid);
--   drop function private.shared_rack_events_append_only();
--   drop function private.shared_rack_export(uuid);
--   drop function private.shared_rack_export_head(uuid);
--   drop function private.shared_rack_history_page(uuid, uuid, integer);
--   drop function private.shared_rack_follow_bottle();
--   drop function private.shared_rack_forget_person(uuid);
--   drop function private.shared_rack_held(uuid);
--   drop function private.shared_rack_hold_ends(text, text, timestamptz, timestamptz, timestamptz);
--   drop function private.shared_rack_is_member(uuid, uuid);
--   drop function private.shared_rack_lock(uuid);
--   drop function private.shared_rack_lock_racks_of(uuid);
--   drop function private.shared_rack_log(uuid, text, uuid, uuid, text, uuid, text, uuid, uuid, jsonb, smallint, smallint, smallint, smallint, smallint, smallint, jsonb, text);
--   drop function private.shared_rack_masked(uuid, uuid);
--   drop function private.shared_rack_masked_users(uuid);
--   drop function private.shared_rack_may_forget(uuid, uuid, timestamptz);
--   drop function private.shared_rack_member_gone();
--   drop function private.shared_rack_named(uuid, uuid);
--   drop function private.shared_rack_person_name(uuid);
--   drop function private.shared_rack_purgeable(uuid);
--   drop function private.shared_rack_remove_person(uuid, uuid);
--   drop function private.shared_rack_request_close(uuid, uuid);
--   drop function private.shared_rack_request_decide(uuid, boolean, uuid);
--   drop function private.shared_rack_request_extend(uuid, text, integer);
--   drop function private.shared_rack_request_open(uuid, text, uuid, timestamptz, uuid);
--   drop function private.shared_rack_request_verify(uuid, uuid);
--   drop function private.shared_rack_requests_guard();
--   drop function private.shared_rack_resync_names(uuid, uuid);
--   drop function private.shared_rack_retention(integer);
--   drop function private.shared_rack_spend(uuid);
--   drop function private.shared_rack_sweep_person(uuid);
--   drop function private.shared_rack_touch();
--   drop function private.shared_rack_unlink(uuid, uuid);
--   drop function private.shared_rack_wine(uuid);
--   commit;
-- The ordinary way back is the feature gate (CELLR_SHARED_RACKS unset): every route is then 404 and the data stays.

-- ---- 1. Tables ---------------------------------------------------------------------------------------------------

-- The rack. The same words for a layout as a place with a template (0043), under the same limits. Always with a
-- template: a shared rack is new, there is no form from before templates. Not deleted by anyone: archived, and gone
-- only by the retention, 24 months after it was SETTLED: archived and its last bottle out (section 8). Who made it is
-- not kept here: that is the rack_created line of its history, which forgets them as every line does.
--   archived_at  no new bottle goes in (a placement into an archived rack is refused by the table itself, section 2);
--                the bottles that stand there can always be taken out, and the rack stays readable to its members.
--   settled_at   when an ARCHIVED rack became EMPTY: set at archiving when it is empty, by the taking-out of its last
--                bottle, or else by the first retention run that finds it empty (when the last bottle left
--                from its household's side, which never waits for the rack: section 4). So it is never EARLIER than the
--                moment the rack emptied. Cleared on restoring. The 24 months before the rack goes start here.
create table private.shared_racks (
  id             uuid primary key default gen_random_uuid(),
  -- (>= and <=, not BETWEEN: next to another condition BETWEEN is stored as "(a AND b) AND c", which a dump and
  -- restore reads back as "a AND b AND c": scripts/db-shared-racks-roundtrip.sh, the backup rehearsal)
  name           text not null check (char_length(btrim(name)) >= 1 and char_length(btrim(name)) <= 60
                                      and name = btrim(name)),
  kind           public.location_kind not null default 'rack',
  template       text not null check (template ~ '^[a-z][a-z0-9_]{0,39}$'),
  slot_semantics text not null check (slot_semantics in ('depth', 'ordinal', 'single')),
  grid_rows      smallint not null check (grid_rows between 1 and 30),
  grid_cols      smallint not null check (grid_cols between 1 and 30),
  cell_capacity  smallint not null default 1 check (cell_capacity between 1 and 16),
  appearance     jsonb,
  -- a new random value with every change of the row: what a layout save is compared against, inside its transaction.
  -- Random, not a counter, so that it says nothing about how often the rack changed before someone joined (ADR-010 §6)
  revision       bigint not null default (1 + floor(random() * 999999999999998))::bigint,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  archived_at    timestamptz,
  settled_at     timestamptz,
  constraint shared_racks_settled check (settled_at is null or archived_at is not null),
  constraint shared_racks_total_capacity
    check (grid_rows::int * grid_cols::int * cell_capacity::int <= 1200),
  constraint shared_racks_single_is_one
    check (slot_semantics <> 'single' or cell_capacity = 1),
  constraint shared_racks_appearance
    check (appearance is null
           or coalesce(jsonb_typeof(appearance) = 'object'
                       and jsonb_typeof(appearance -> 'v') = 'number'
                       and pg_column_size(appearance) < 1024, false))
);
comment on table private.shared_racks is
  'A physical rack shared by people of several households (ADR-010). Reached only through the public.shared_rack_* functions.';

-- Who may use a rack: per USER, never per household. A row stays when someone leaves or is removed (status), so a
-- former member can come back by a new invitation; it goes with the account, or 12 months after it ended (section 8).
-- ended_by and invited_by name someone only while that person is in the rack (cleared when they leave, section 3).
create table private.shared_rack_members (
  rack_id      uuid not null references private.shared_racks,
  user_id      uuid not null references auth.users on delete cascade,
  role         text not null check (role in ('owner', 'member')),
  status       text not null default 'active' check (status in ('active', 'left', 'removed')),
  -- (no name is kept here: a member is named from their profile while the account exists, and not at all after;
  -- ADR-010 §15.) joined_at is when the CURRENT membership began: history is shown from here on (ADR-010 §6).
  joined_at    timestamptz not null default now(),
  ended_at     timestamptz,
  ended_by     uuid references auth.users on delete set null,
  invited_by   uuid references auth.users on delete set null,
  primary key (rack_id, user_id),
  constraint shared_rack_members_ended check ((status = 'active') = (ended_at is null))
);
create index shared_rack_members_user_idx on private.shared_rack_members (user_id) where status = 'active';

-- An invitation is to one existing person. 'pending' past expires_at is expired: it can no longer be accepted.
-- One that is no longer open is deleted 30 days after it was answered or cancelled (an expired one, 30 days after its
-- date): long enough for the week of quiet after a no, and no longer (section 8).
create table private.shared_rack_invitations (
  id              uuid primary key default gen_random_uuid(),
  rack_id         uuid not null references private.shared_racks,
  invited_user_id uuid not null references auth.users on delete cascade,
  invited_by      uuid references auth.users on delete set null,
  status          text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'cancelled')),
  created_at      timestamptz not null default now(),
  expires_at      timestamptz not null default now() + interval '14 days',
  -- shown to the person asked from this moment on: later than its making only when they said no to this rack, before
  -- the inviter joined it, less than a week ago (the week of quiet holds without telling the inviter; ADR-010 §6)
  visible_from    timestamptz not null default now(),
  responded_at    timestamptz,
  constraint shared_rack_invitations_responded check ((status = 'pending') = (responded_at is null))
);
create unique index shared_rack_invitations_pending
  on private.shared_rack_invitations (rack_id, invited_user_id) where status = 'pending';
create index shared_rack_invitations_user_idx
  on private.shared_rack_invitations (invited_user_id) where status = 'pending';

-- THE occupancy of a shared rack: one row per bottle standing in it, and nothing else says where a bottle is.
-- One bottle per whole spot, one spot per bottle: two unique constraints, whatever runs at the same moment.
--   owner_user_id   whose bottle it is IN THE RACK: the member who put it there. Set once, from auth.uid(); the
--                   trigger below lets it change to NULL only (the account was deleted), never to someone else.
--   placed_by       who put it there (the same person today; kept apart because it is a different fact). Cleared
--                   when that person leaves the rack: who put a bottle there is history (section 3).
--   owner_name, wine   as they read when it was placed: for the history, and for when nothing live can be read.
--                   The name is kept only while the account exists: it is cleared with owner_user_id (ADR-010 §15).
--                   It is NOT cleared when the owner leaves the rack: while the bottle stands there, the members must
--                   know whose it is to hand it back (the one name a departure leaves; ADR-010 §15).
-- ON DELETE CASCADE from the bottle is a backstop only: the trigger on bottles (section 4) ends the placement and
-- writes the event before the row goes. It makes sure a shared rack can never stand in the way of deleting a bottle.
create table private.shared_rack_placements (
  id            uuid primary key default gen_random_uuid(),
  rack_id       uuid not null references private.shared_racks,
  loc_row       smallint not null check (loc_row >= 1),
  loc_col       smallint not null check (loc_col >= 1),
  loc_index     smallint not null default 1 check (loc_index between 1 and 16),
  bottle_id     uuid not null references public.bottles on delete cascade,
  owner_user_id uuid references auth.users on delete set null,
  owner_name    text check (char_length(owner_name) <= 60),
  wine          jsonb not null check (jsonb_typeof(wine) = 'object' and pg_column_size(wine) < 2048),
  placed_by     uuid references auth.users on delete set null,
  -- the moment itself (as every line of history and every joining), so it compares exactly with a member's joining
  placed_at     timestamptz not null default clock_timestamp(),
  moved_at      timestamptz,
  constraint shared_rack_placements_bottle unique (bottle_id),
  constraint shared_rack_placements_spot unique (rack_id, loc_row, loc_col, loc_index),
  -- a name only next to the account it names: when the account is deleted, its name goes with it (ADR-010 §15)
  constraint shared_rack_placements_owner_named check (owner_user_id is not null or owner_name is null)
);
create index shared_rack_placements_owner_idx on private.shared_rack_placements (owner_user_id);
comment on table private.shared_rack_placements is
  'Where a bottle stands in a shared rack: unique per whole spot (rack, row, col, index) and per bottle. The bottle itself stays a public.bottles row of its owner''s household.';

-- What happened, for good. `seq` is the order (internal); `id` is the line's public name and the paging cursor. The
-- names and the wine are SNAPSHOTS: the history reads the same after a bottle is deleted. A line NAMES A PERSON ONLY
-- WHILE THEY ARE IN THE RACK (ADR-010 §15): when someone leaves or is removed, or their account is deleted, every line
-- of that rack about them stays (what happened to which bottle, when) but no longer says who: the reference and the
-- name snapshot are cleared together. After 36 months no line says who, which bottle or the minute any more, and a
-- rack that is archived, empty and quiet for 24 months goes with its history (section 8).
-- The three references to a person are ON DELETE SET NULL, so the history never blocks deleting an account. Those
-- changes are the only ones the append-only trigger lets through, each proved from the data (section 2).
-- placement_id and bottle_id are plain ids on purpose: what they point at is deleted in the ordinary course.
create table private.shared_rack_events (
  -- the order, inside the database only: one sequence for all racks, so it is never shown (it would count lines of
  -- other racks and lines from before someone joined). A line is named outside by `id`, which says nothing.
  seq          bigint generated always as identity primary key,
  id           uuid not null default gen_random_uuid(),
  rack_id      uuid not null references private.shared_racks,
  event_type   text not null check (event_type in (
                 'rack_created', 'rack_renamed', 'rack_layout_changed', 'rack_archived', 'rack_restored',
                 'member_joined', 'member_left', 'member_removed', 'member_role_changed',
                 'bottle_placed', 'bottle_moved', 'bottle_taken_out', 'bottle_withdrawn',
                 'bottle_relocated', 'bottle_opened', 'bottle_gifted', 'bottle_removed')),
  occurred_at  timestamptz not null default clock_timestamp(),
  actor_id     uuid references auth.users on delete set null,
  actor_name   text check (char_length(actor_name) <= 60),
  owner_id     uuid references auth.users on delete set null,
  owner_name   text check (char_length(owner_name) <= 60),
  subject_id   uuid references auth.users on delete set null,
  subject_name text check (char_length(subject_name) <= 60),
  placement_id uuid,
  bottle_id    uuid,
  wine         jsonb check (wine is null or (jsonb_typeof(wine) = 'object' and pg_column_size(wine) < 2048)),
  from_row     smallint, from_col smallint, from_index smallint,
  to_row       smallint, to_col   smallint, to_index   smallint,
  detail       jsonb check (detail is null or (jsonb_typeof(detail) = 'object' and pg_column_size(detail) < 1024)),
  constraint shared_rack_events_from_whole
    check ((from_row is null) = (from_col is null) and (from_row is null) = (from_index is null)),
  constraint shared_rack_events_to_whole
    check ((to_row is null) = (to_col is null) and (to_row is null) = (to_index is null)),
  -- A NAME ONLY NEXT TO THE ACCOUNT IT NAMES (owner decision 2026-12-06, ADR-010 §15). A name is written only
  -- with a reference to an account that exists and is in the rack, and whenever that reference is cleared (the
  -- account is deleted, the person leaves, the line ages) the name goes with it. So no line of history can ever name
  -- someone it no longer points at.
  constraint shared_rack_events_actor_named check (actor_id is not null or actor_name is null),
  constraint shared_rack_events_owner_named check (owner_id is not null or owner_name is null),
  constraint shared_rack_events_subject_named check (subject_id is not null or subject_name is null),
  constraint shared_rack_events_id unique (id)
);
create index shared_rack_events_rack_idx on private.shared_rack_events (rack_id, seq desc);
create index shared_rack_events_bottle_idx on private.shared_rack_events (rack_id, bottle_id, seq desc)
  where bottle_id is not null;
create index shared_rack_events_placement_idx on private.shared_rack_events (placement_id)
  where placement_id is not null;
-- the retention finds the lines past 36 months by when they happened (section 8)
create index shared_rack_events_occurred_idx on private.shared_rack_events (occurred_at);
-- a person's lines, in the order they were written (the export's pages, the departure, the sweep); a line by its id
-- is the table's unique constraint shared_rack_events_id
create index shared_rack_events_actor_seq_idx on private.shared_rack_events (actor_id, seq) where actor_id is not null;
create index shared_rack_events_owner_seq_idx on private.shared_rack_events (owner_id, seq) where owner_id is not null;
create index shared_rack_events_subject_seq_idx on private.shared_rack_events (subject_id, seq)
  where subject_id is not null;
comment on table private.shared_rack_events is
  'Append-only history of a shared rack. No role may update or delete; see private.shared_rack_events_append_only().';

-- PRIVACY REQUESTS about shared racks (ADR-010 §15, the runbook in SHARED-RACKS-PRIVACY-ASSESSMENT.md): the
-- register, written only through the functions of section 8 (the admin portal's System › Privacy calls the
-- public.admin_shared_rack_* wrappers with the service role; the SQL editor is a documented break-glass path). NO free
-- text and no contact details: who (the account), which rack (NULL: all of them), which right, where it stands, when,
-- and which admin decided and closed it. Its own trigger (section 2) keeps the rules, whoever writes:
--   status   open -> granted | refused; granted -> closed. Nothing else. A granted objection or restriction has its
--            effect for as long as it is granted (section 8); closing it ends that effect. Refused and closed requests
--            are kept 24 months for accountability (art. 5(2) GDPR) and then deleted by the retention.
--   due_at   one month after receipt, set by the trigger and never changed; an extension (art. 12(3) GDPR: at most two
--            more months, for a reason from a fixed list) is recorded once, in extended_to, while the request is open.
--   cutoff   for a granted erasure or objection: the lines of history up to this moment no longer say who (section 8).
--            Set once, from the clock, by the trigger: never a value anyone types.
--   decided_by, closed_by   the admin's account id (plain ids: an admin account that goes does not change the record).
--   identity_verified_at    when the admin recorded that the person's identity was verified (outside the database).
-- While an access or portability request is open or granted, the person is under a LEGAL HOLD
-- (private.shared_rack_held, section 2), within its bound (private.shared_rack_hold_ends): their departure and the
-- retention leave THEIR OWN references and rows as they are until the request is closed or the bound passes
-- (section 8); nobody else's. Who registered, verified, decided and closed it is recorded (the admin's account id; NULL on the
-- break-glass path for registering and verifying, and for the system's own closing of an expired hold, `closed_reason`
-- 'expired'). An account's deletion takes its requests along: that is the person's own
-- erasure of everything (ADR-010 §15).
-- rack_id is a plain id: a rack that goes (section 8) does not take the record of a request about it along.
create table private.shared_rack_privacy_requests (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users on delete cascade,
  rack_id     uuid,
  kind        text not null check (kind in ('access', 'rectification', 'erasure', 'objection', 'restriction', 'portability')),
  status      text not null default 'open' check (status in ('open', 'granted', 'refused', 'closed')),
  received_at timestamptz not null default now(),
  due_at      timestamptz not null,
  decided_at  timestamptz,
  closed_at   timestamptz,
  cutoff      timestamptz,
  decided_by  uuid,
  closed_by   uuid,
  closed_reason text check (closed_reason in ('expired')),
  opened_by   uuid,
  verified_by uuid,
  identity_verified_at timestamptz,
  extended_to timestamptz,
  extension_reason text check (extension_reason in ('complexity', 'number_of_requests')),
  constraint shared_rack_privacy_requests_decided check ((status = 'open') = (decided_at is null)),
  constraint shared_rack_privacy_requests_closed check ((status = 'closed') = (closed_at is not null)),
  constraint shared_rack_privacy_requests_cutoff check (cutoff is null or kind in ('erasure', 'objection')),
  constraint shared_rack_privacy_requests_extension check ((extended_to is null) = (extension_reason is null)),
  constraint shared_rack_privacy_requests_closed_reason check (closed_reason is null or status = 'closed'),
  constraint shared_rack_privacy_requests_verified_by check (verified_by is null or identity_verified_at is not null)
);
create index shared_rack_privacy_requests_user_idx on private.shared_rack_privacy_requests (user_id)
  where status in ('open', 'granted');

-- What the hourly retention did (section 8): counts only, one row a run, kept 90 days. For System › Health's operator
-- view (public.admin_shared_racks_privacy): cron.job_run_details says THAT a run succeeded, not WHAT it did.
create table private.shared_rack_retention_runs (
  id            bigint generated always as identity primary key,
  ran_at        timestamptz not null default now(),
  invitations   int not null,
  memberships   int not null,
  history_lines int not null,
  racks_settled int not null,
  racks         int not null,
  requests      int not null,
  requests_closed int not null default 0
);

alter table private.shared_racks            enable row level security;
alter table private.shared_rack_members     enable row level security;
alter table private.shared_rack_invitations enable row level security;
alter table private.shared_rack_placements  enable row level security;
alter table private.shared_rack_events      enable row level security;
alter table private.shared_rack_privacy_requests enable row level security;
alter table private.shared_rack_retention_runs  enable row level security;
-- No policy and no grant: not the API roles, not the service role. Only the functions below (run as the owner of
-- these tables) read or write them.
revoke all on private.shared_racks, private.shared_rack_members, private.shared_rack_invitations,
  private.shared_rack_placements, private.shared_rack_events, private.shared_rack_privacy_requests,
  private.shared_rack_retention_runs from public, anon, authenticated, service_role;

-- ---- 2. Rules the tables keep themselves, whoever writes ---------------------------------------------------------

-- A rack row gets a new version with every change: a random one, never the one it had (an opaque token, not a count).
create function private.shared_rack_touch() returns trigger
  language plpgsql set search_path = '' as $$
begin
  -- settling (section 8) is bookkeeping of the retention, not a change of the rack: no new version, no "changed"
  if (to_jsonb(new) - 'settled_at') = (to_jsonb(old) - 'settled_at') then return new; end if;
  -- the moment itself, not the transaction's start: compared with a member's joining (ADR-010 §6)
  new.updated_at := clock_timestamp();
  loop
    new.revision := (1 + floor(random() * 999999999999998))::bigint;
    exit when new.revision <> old.revision;
  end loop;
  return new;
end $$;
create trigger shared_racks_touch before update on private.shared_racks
  for each row execute function private.shared_rack_touch();

-- More than one bottle per cell stays off until the switch of 0043 says otherwise (the same switch as for a
-- private place), and a layout never takes a spot away from under a bottle or changes what its index means.
create function private.shared_rack_check_layout() returns trigger
  language plpgsql security definer set search_path = '' as $$
begin
  if new.cell_capacity > 1
     and (tg_op = 'INSERT' or new.cell_capacity is distinct from old.cell_capacity)
     and not private.depth_placement_enabled() then
    raise exception 'depth_not_enabled' using errcode = '23514';
  end if;
  if tg_op = 'UPDATE' then
    if (new.grid_rows < old.grid_rows or new.grid_cols < old.grid_cols or new.cell_capacity < old.cell_capacity)
       and exists (select 1 from private.shared_rack_placements p
                    where p.rack_id = new.id
                      and (p.loc_row > new.grid_rows or p.loc_col > new.grid_cols or p.loc_index > new.cell_capacity)) then
      raise exception 'location_in_use' using errcode = '23514';
    end if;
    if new.slot_semantics is distinct from old.slot_semantics and old.cell_capacity > 1
       and exists (select 1 from private.shared_rack_placements p where p.rack_id = new.id) then
      raise exception 'layout_semantics_change' using errcode = '23514';
    end if;
  end if;
  return new;
end $$;
create trigger shared_racks_layout before insert or update of grid_rows, grid_cols, cell_capacity, slot_semantics
  on private.shared_racks for each row execute function private.shared_rack_check_layout();

-- A placement is on a spot of its rack, stays in its rack, stays the same bottle, and stays its owner's; and no
-- placement is made in an ARCHIVED rack (owner decision 2026-12-06: an archived rack only lets bottles out, so a
-- settled rack stays empty: section 8). The rack is read FOR SHARE, as private.check_bottle_location reads a place: a
-- change of layout or archiving holds the row lock, so this waits for it and checks against what was committed.
create function private.shared_rack_check_placement() returns trigger
  language plpgsql security definer set search_path = '' as $$
declare r smallint; c smallint; k smallint; a timestamptz;
begin
  if tg_op = 'UPDATE' then
    if new.rack_id is distinct from old.rack_id or new.bottle_id is distinct from old.bottle_id then
      raise exception 'shared_rack_placement_immutable' using errcode = '23000';
    end if;
    -- the owner never becomes someone else; it only becomes nobody, when the account is deleted (the foreign key),
    -- and then the name that identified them goes too
    if new.owner_user_id is distinct from old.owner_user_id then
      if new.owner_user_id is not null
         or exists (select 1 from auth.users u where u.id = old.owner_user_id) then
        raise exception 'shared_rack_owner_immutable' using errcode = '23000';
      end if;
      new.owner_name := null;
    end if;
    if (new.loc_row, new.loc_col, new.loc_index) is not distinct from (old.loc_row, old.loc_col, old.loc_index) then
      return new;
    end if;
  end if;
  select x.grid_rows, x.grid_cols, x.cell_capacity, x.archived_at into r, c, k, a
    from private.shared_racks x where x.id = new.rack_id for share;
  if not found or new.loc_row > r or new.loc_col > c or new.loc_index > k then
    raise exception 'slot_out_of_bounds' using errcode = '23514';
  end if;
  if tg_op = 'INSERT' and a is not null then
    raise exception 'shared_rack_archived' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger shared_rack_placements_check before insert or update on private.shared_rack_placements
  for each row execute function private.shared_rack_check_placement();

-- THE REQUESTS REGISTER KEEPS ITS OWN RULES, for every role there is (the table's owner included): a request is
-- made 'open' and nothing else; it moves only open -> granted | refused and granted -> closed, and the moment of each
-- step comes from the clock; due_at is a month after receipt and never moves (an extension is recorded once, while
-- open, at most two months after it, with a reason from the list); the identity check is recorded once, while open
-- (with who verified it, when given); a decision names its admin, and a grant needs the identity verified first; a
-- closing names its admin, or is the system's closing ('expired') of a granted access or portability request whose
-- hold passed its bound (proved from the row); who registered it never changes; the cutoff of a granted erasure or
-- objection is set once, from the clock. A row goes only with its account, or 24
-- months after it was closed or refused (the retention). TRUNCATE is refused. So a row typed in by hand cannot open an
-- exception of the history (section 2) for anyone: it is born 'open'. (What this guards against is mistakes and
-- shortcuts; an operator who owns the database can always switch a trigger off: ADR-010 §15.4.)
-- THE BOUND OF THE LEGAL HOLD, in one place (ADR-010 §15.2): until when a request keeps its person's data as it is.
--   * an OPEN access or portability request: until its answer date (an extension counts) plus 7 days of grace. Past
--     that the hold lapses: the request stays open and keeps counting as past due, but it no longer stops a departure
--     or the retention (an answer that is late does not keep anyone's data);
--   * a GRANTED access or portability request: 30 days after the decision, the time the person has to download their
--     own export; then the retention closes it as 'expired' (section 8);
--   * rectification, open or granted: none. It corrects the name a reference to the person carries; a departure or
--     the retention that removes the reference leaves nothing inaccurate to correct, so holding it would only keep
--     data for no purpose;
--   * anything else (erasure, objection, restriction, refused, closed): none. They only ever take away.
-- WHAT a hold keeps is only what the person's own export contains: their references (with their names) on lines,
-- the moments of their own member row, the invitations they accepted or sent. Never who put a bottle there, who
-- ended or invited a membership, their counts of writes (private.rate_events) or the tie of a finished stay (in no
-- export); never another person's reference on the same line or row, never another person's row (sections 3 and 8).
-- So the 36 and 24 months of the retention hold at most plus this bound, and only for the person who asked.
create function private.shared_rack_hold_ends(
  p_kind text, p_status text, p_due timestamptz, p_extended_to timestamptz, p_decided timestamptz
) returns timestamptz language sql immutable set search_path = '' as $$
  select case
    when p_status = 'open' and p_kind in ('access', 'portability')
      then coalesce(p_extended_to, p_due) + interval '7 days'
    when p_status = 'granted' and p_kind in ('access', 'portability')
      then p_decided + interval '30 days'
  end
$$;

create function private.shared_rack_requests_guard() returns trigger
  language plpgsql security definer set search_path = '' as $$
declare v_decide boolean; v_close boolean;
begin
  if tg_op = 'TRUNCATE' then
    raise exception 'shared_rack_requests_guarded' using errcode = 'P0001';
  elsif tg_op = 'INSERT' then
    if new.status <> 'open' or new.decided_at is not null or new.closed_at is not null or new.cutoff is not null
       or new.decided_by is not null or new.closed_by is not null or new.identity_verified_at is not null
       or new.closed_reason is not null or new.verified_by is not null
       or new.extended_to is not null or new.extension_reason is not null
       -- received: never in the future, and not before the latest deadline a request can have (a month, extended by
       -- at most two): a receipt typed further back is a mistake, whoever writes the row (not only the portal)
       or new.received_at is null or new.received_at > now() or new.received_at < now() - interval '3 months' then
      raise exception 'shared_rack_requests_guarded' using errcode = 'P0001';
    end if;
    new.due_at := new.received_at + interval '1 month';
    return new;
  elsif tg_op = 'DELETE' then
    if not exists (select 1 from auth.users u where u.id = old.user_id)
       or (old.status = 'closed' and old.closed_at < now() - interval '24 months')
       or (old.status = 'refused' and old.decided_at < now() - interval '24 months') then
      return old;
    end if;
    raise exception 'shared_rack_requests_guarded' using errcode = 'P0001';
  end if;
  -- UPDATE
  v_decide := old.status = 'open' and new.status in ('granted', 'refused');
  v_close := old.status = 'granted' and new.status = 'closed';
  if (new.id, new.user_id, new.rack_id, new.kind, new.received_at, new.due_at, new.opened_by)
       is distinct from (old.id, old.user_id, old.rack_id, old.kind, old.received_at, old.due_at, old.opened_by)
     or (new.status is distinct from old.status and not (v_decide or v_close))
     or (not v_decide and (new.decided_at, new.decided_by) is distinct from (old.decided_at, old.decided_by))
     -- a decision says who took it; a grant needs the person's identity verified first, for every right (each acts
     -- on, or shows, someone's data on their word: the wrong person must not get it)
     or (v_decide and (new.decided_by is null
                       or (new.status = 'granted' and old.identity_verified_at is null)))
     or (not v_close and (new.closed_at, new.closed_by, new.closed_reason)
                         is distinct from (old.closed_at, old.closed_by, old.closed_reason))
     -- closing says who closed it; or it is the system's closing of a granted access or portability request whose
     -- hold has passed its bound: proved from the row itself, never from who is asking (no setting opens it)
     or (v_close and not ((new.closed_by is not null and new.closed_reason is null)
                          or (new.closed_by is null and new.closed_reason = 'expired'
                              and old.kind in ('access', 'portability')
                              and private.shared_rack_hold_ends(old.kind, old.status, old.due_at, old.extended_to,
                                                                old.decided_at) <= now())))
     or (new.identity_verified_at is distinct from old.identity_verified_at
         and (old.identity_verified_at is not null or old.status <> 'open' or new.identity_verified_at is null))
     or (new.verified_by is distinct from old.verified_by
         and new.identity_verified_at is not distinct from old.identity_verified_at)
     -- an extension is recorded once, while open, AND WITHIN THE FIRST MONTH (art. 12(3) GDPR: the person is told
     -- within a month of receipt); never after the deadline has passed, so an overdue request cannot hold again
     or ((new.extended_to, new.extension_reason) is distinct from (old.extended_to, old.extension_reason)
         and (old.extended_to is not null or old.status <> 'open' or new.extended_to is null or now() > old.due_at
              or new.extension_reason is null or new.extended_to <= old.due_at
              or new.extended_to > old.due_at + interval '2 months'))
     or (new.cutoff is distinct from old.cutoff
         and (old.cutoff is not null or new.status <> 'granted' or new.kind not in ('erasure', 'objection'))) then
    raise exception 'shared_rack_requests_guarded' using errcode = 'P0001';
  end if;
  if v_decide then new.decided_at := now(); end if;
  if v_close then new.closed_at := now(); end if;
  if new.identity_verified_at is distinct from old.identity_verified_at then new.identity_verified_at := now(); end if;
  if new.cutoff is distinct from old.cutoff then new.cutoff := clock_timestamp(); end if;
  return new;
end $$;
create trigger shared_rack_privacy_requests_guard before insert or update or delete
  on private.shared_rack_privacy_requests for each row execute function private.shared_rack_requests_guard();
create trigger shared_rack_privacy_requests_no_truncate before truncate on private.shared_rack_privacy_requests
  for each statement execute function private.shared_rack_requests_guard();

-- THE LEGAL HOLD: while an access or portability request of this person holds (within its bound,
-- private.shared_rack_hold_ends above), their data in shared racks is what the answer covers. Their departure then
-- ends the membership as always (and no later line names them), but their own references are not cleared, and the
-- retention deletes and ages nothing of theirs (and everything of everyone else's, line by line and reference by
-- reference); the other members read them as masked (section 5). Closing or
-- refusing the request applies all of it, in the same transaction (section 8); when the bound passes, the next
-- retention run does. The answer to an access request is not frustrated by leaving or by the clock, and no hold lasts
-- for ever.
create function private.shared_rack_held(p_user uuid) returns boolean
  language sql stable security definer set search_path = '' as $$
  select p_user is not null and exists (
    select 1 from private.shared_rack_privacy_requests q
     where q.user_id = p_user and q.status in ('open', 'granted')
       and private.shared_rack_hold_ends(q.kind, q.status, q.due_at, q.extended_to, q.decided_at) > now())
$$;

-- Whether a line of a rack, written at `p_occurred`, may stop saying who someone was: their account no longer exists;
-- or they are not an active member of that rack (they left or were removed) and not under a legal hold (above); or an
-- operator GRANTED their erasure or objection for that rack (or for all their racks) and the line is from before its
-- cutoff (section 8). Read from the tables, never from anything a caller passes.
create function private.shared_rack_may_forget(p_rack uuid, p_user uuid, p_occurred timestamptz) returns boolean
  language sql stable security definer set search_path = '' as $$
  select not exists (select 1 from auth.users u where u.id = p_user)
      or (not exists (select 1 from private.shared_rack_members m
                       where m.rack_id = p_rack and m.user_id = p_user and m.status = 'active')
          and not private.shared_rack_held(p_user))
      or exists (select 1 from private.shared_rack_privacy_requests q
                  where q.user_id = p_user and q.status = 'granted' and q.kind in ('erasure', 'objection')
                    and (q.rack_id is null or q.rack_id = p_rack) and p_occurred <= q.cutoff)
$$;

-- Whether a rack may go whole (section 8): archived, no bottle in it, and SETTLED (archived and empty) more than 24
-- months ago. The clock starts when the last bottle left, not at archiving (owner decision 2026-12-06).
create function private.shared_rack_purgeable(p_rack uuid) returns boolean
  language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.shared_racks r
                  where r.id = p_rack and r.archived_at is not null
                    and r.settled_at < now() - interval '24 months')
     and not exists (select 1 from private.shared_rack_placements p where p.rack_id = p_rack)
$$;

-- APPEND-ONLY. Nobody holds a privilege on the history, and this refuses UPDATE, DELETE and TRUNCATE for every
-- role there is, the owner of the table included. The exceptions (owner decisions 2026-12-06, ADR-010 §15) each PROVE
-- THEMSELVES FROM THE DATA: no setting, no flag, no argument a caller could pass opens them.
--   1. FORGETTING A PERSON. A reference to a person (actor_id / owner_id / subject_id) may be cleared when
--        * the account no longer exists (its deletion: the foreign keys clear the references), or
--        * the person is not an active member of the line's rack (they left or were removed: their departure clears
--          them in the same transaction, section 3) and is not under a legal hold (private.shared_rack_held), or
--        * an operator granted their erasure or objection for this rack (or all of theirs) and the line is from
--          before that request's cutoff (private.shared_rack_may_forget, section 8), or
--        * the line is older than 36 months (the retention, section 8).
--      Only to NULL, never to someone else, and a NULL is never set again. The names of the references cleared are set
--      to NULL here, whatever the update asked (the foreign key's own update asks for nothing but the reference).
--   1b. RECTIFYING A NAME. A name next to a reference that STAYS may be replaced, and only by exactly what that person
--      is called now (private.shared_rack_person_name, never NULL): a snapshot can be brought up to date, never made
--      up (private.shared_rack_resync_names, section 8).
--   2. AGEING. On a line older than 36 months, and only there: occurred_at may become the start of its day (UTC: only
--      ever EARLIER, so a line can leave a member's window, never enter it), and the free-text rack names of a
--      rack_created / rack_renamed line ('name', 'from', 'to' in its detail) may be dropped.
--   2b. UNLINKING. bottle_id may be cleared on a line that is aged, or no longer says whose bottle it was (its owner
--      reference is, or is at the same time, NULL), or whose owner is no longer an active member of that rack (they
--      left or were removed: under a legal hold their reference stays for their answer, which has no bottle id in it,
--      section 2); placement_id may be cleared once no bottle stands on that
--      placement any more (the placement row is gone): what the lines of a bottle's stay say together stops pointing
--      at anyone once the stay is over and its owner is forgotten (section 3, private.shared_rack_unlink).
--   Nothing else in the row changes, and an update that changes nothing is no exception.
--   3. PURGING A RACK. A line may be deleted only while its rack may go whole (private.shared_rack_purgeable,
--      re-checked here for every line): the retention deletes such a rack with everything in it.
-- Every other UPDATE and DELETE, and every TRUNCATE, is refused, for every role.
create function private.shared_rack_events_append_only() returns trigger
  language plpgsql security definer set search_path = '' as $$
declare
  aged boolean; actor_cut boolean; owner_cut boolean; subject_cut boolean;
  free constant text[] := array['actor_id', 'actor_name', 'owner_id', 'owner_name', 'subject_id', 'subject_name',
                                'bottle_id', 'placement_id', 'occurred_at', 'detail'];
begin
  if tg_op = 'UPDATE' then
    aged := old.occurred_at < now() - interval '36 months';
    actor_cut := old.actor_id is not null and new.actor_id is null
                 and (aged or private.shared_rack_may_forget(old.rack_id, old.actor_id, old.occurred_at));
    owner_cut := old.owner_id is not null and new.owner_id is null
                 and (aged or private.shared_rack_may_forget(old.rack_id, old.owner_id, old.occurred_at));
    subject_cut := old.subject_id is not null and new.subject_id is null
                   and (aged or private.shared_rack_may_forget(old.rack_id, old.subject_id, old.occurred_at));
    if to_jsonb(new) <> to_jsonb(old)
       and (to_jsonb(new) - free) = (to_jsonb(old) - free)
       and (actor_cut or new.actor_id is not distinct from old.actor_id)
       and (owner_cut or new.owner_id is not distinct from old.owner_id)
       and (subject_cut or new.subject_id is not distinct from old.subject_id)
       and (new.actor_name is not distinct from old.actor_name or (actor_cut and new.actor_name is null)
            or (old.actor_id is not null and new.actor_id is not distinct from old.actor_id
                and new.actor_name = private.shared_rack_person_name(old.actor_id)))
       and (new.owner_name is not distinct from old.owner_name or (owner_cut and new.owner_name is null)
            or (old.owner_id is not null and new.owner_id is not distinct from old.owner_id
                and new.owner_name = private.shared_rack_person_name(old.owner_id)))
       and (new.subject_name is not distinct from old.subject_name or (subject_cut and new.subject_name is null)
            or (old.subject_id is not null and new.subject_id is not distinct from old.subject_id
                and new.subject_name = private.shared_rack_person_name(old.subject_id)))
       and (new.bottle_id is not distinct from old.bottle_id
            or (new.bottle_id is null
                and (aged or new.owner_id is null
                     or not exists (select 1 from private.shared_rack_members m
                                     where m.rack_id = old.rack_id and m.user_id = old.owner_id and m.status = 'active'))))
       and (new.placement_id is not distinct from old.placement_id
            or (new.placement_id is null
                and not exists (select 1 from private.shared_rack_placements p where p.id = old.placement_id)))
       and (new.occurred_at = old.occurred_at
            or (aged and new.occurred_at = date_trunc('day', old.occurred_at, 'UTC')))
       and (new.detail is not distinct from old.detail
            or (aged and old.event_type in ('rack_created', 'rack_renamed')
                and new.detail is not distinct from nullif(old.detail - array['name', 'from', 'to'], '{}'::jsonb))) then
      if actor_cut then new.actor_name := null; end if;
      if owner_cut then new.owner_name := null; end if;
      if subject_cut then new.subject_name := null; end if;
      return new;
    end if;
  elsif tg_op = 'DELETE' then
    if private.shared_rack_purgeable(old.rack_id) then return old; end if;
  end if;
  raise exception 'shared_rack_events_append_only' using errcode = 'P0001';
end $$;
create trigger shared_rack_events_no_change before update or delete on private.shared_rack_events
  for each row execute function private.shared_rack_events_append_only();
create trigger shared_rack_events_no_truncate before truncate on private.shared_rack_events
  for each statement execute function private.shared_rack_events_append_only();

-- ---- 3. Helpers (private: no API role can call them) -------------------------------------------------------------

-- What a person is called: their name, else their account name. NULL when they have neither (or are gone).
create function private.shared_rack_person_name(p_user uuid) returns text
  language sql stable security definer set search_path = '' as $$
  select left(coalesce(nullif(btrim(p.display_name), ''), '@' || p.handle), 60)
    from public.profiles p where p.id = p_user
$$;

-- The wine of a bottle as the label reads, and nothing else about the bottle. NULL when it can no longer be read.
create function private.shared_rack_wine(p_bottle uuid) returns jsonb
  language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('producer', left(pr.name, 160), 'name', left(w.name, 160), 'year', v.year,
                            'type', w.wine_type, 'format_ml', b.format_ml)
    from public.bottles b
    join public.wine_vintages v on v.id = b.vintage_id
    join public.wines w on w.id = v.wine_id
    join public.producers pr on pr.id = w.producer_id
   where b.id = p_bottle
$$;

-- Whom a line of a rack may name: a person whose account exists AND who is an active member of that rack now
-- (owner decisions 2026-12-06, ADR-010 §15) AND whose objection to this history is not upheld (a GRANTED objection for
-- this rack or all of theirs, section 8). NULL for anyone else: a former member's bottle that is moved or taken out
-- later is "a former member's" in the history, never them by name.
-- Their member row is read FOR SHARE: a departure of that person that is committing at this moment either committed
-- first (and this sees them gone) or waits until this line is written (and then clears it with all the others). The
-- objection is read AFTER that lock (a new statement, so a new view): an objection being granted holds their member
-- rows (section 8), so it is either seen here or clears this line itself.
create function private.shared_rack_named(p_rack uuid, p_user uuid) returns uuid
  language plpgsql volatile security definer set search_path = '' as $$
declare v uuid;
begin
  if p_user is null or not exists (select 1 from auth.users u where u.id = p_user) then return null; end if;
  select m.user_id into v from private.shared_rack_members m
   where m.rack_id = p_rack and m.user_id = p_user and m.status = 'active'
     for share;
  if v is not null and exists (select 1 from private.shared_rack_privacy_requests q
                                where q.user_id = p_user and q.status = 'granted' and q.kind = 'objection'
                                  and (q.rack_id is null or q.rack_id = p_rack)) then
    return null;
  end if;
  return v;
end $$;

-- Whether the other members are not told who someone was in a rack: a GRANTED restriction of theirs for that rack (or
-- all of theirs), section 8. Never towards that person themselves.
-- Also a FORMER member of the rack under a legal hold (section 2): what names them is kept for the answer to their
-- request, but the members read it as they would after the departure cleared it: not who.
create function private.shared_rack_masked_users(p_rack uuid) returns setof uuid
  language sql stable security definer set search_path = '' as $$
  select q.user_id from private.shared_rack_privacy_requests q
   where q.status = 'granted' and q.kind = 'restriction' and (q.rack_id is null or q.rack_id = p_rack)
     and q.user_id is distinct from auth.uid()
  union
  select q.user_id from private.shared_rack_privacy_requests q
   where q.status in ('open', 'granted')
     and private.shared_rack_hold_ends(q.kind, q.status, q.due_at, q.extended_to, q.decided_at) > now()
     and q.user_id is distinct from auth.uid()
     and not exists (select 1 from private.shared_rack_members m
                      where m.rack_id = p_rack and m.user_id = q.user_id and m.status = 'active')
$$;

create function private.shared_rack_masked(p_rack uuid, p_user uuid) returns boolean
  language sql stable security definer set search_path = '' as $$
  select p_user is not null and p_user in (select private.shared_rack_masked_users(p_rack))
$$;

-- The one line of history every change writes. Each name is read NOW; the name handed in is used only when the
-- person may be named but their name cannot be read (no profile row). A reference, and the name next to it, is kept
-- only for someone the line may name (above): while an account is being deleted its household's bottles go too, and
-- the line that says so must neither point at the account that is going (it would stop the deletion) nor name that
-- person; and someone who has left the rack is not named in it again. A line about a bottle whose owner it may not
-- name does not keep the bottle's id either (the placement still ties it to the bottle while it stands, section 3).
create function private.shared_rack_log(
  p_rack uuid, p_type text, p_actor uuid,
  p_owner uuid default null, p_owner_name text default null,
  p_subject uuid default null, p_subject_name text default null,
  p_placement uuid default null, p_bottle uuid default null, p_wine jsonb default null,
  p_from_row smallint default null, p_from_col smallint default null, p_from_index smallint default null,
  p_to_row smallint default null, p_to_col smallint default null, p_to_index smallint default null,
  p_detail jsonb default null, p_actor_name text default null
) returns void language plpgsql volatile security definer set search_path = '' as $$
declare a uuid; o uuid; s uuid;
begin
  a := private.shared_rack_named(p_rack, p_actor);
  o := private.shared_rack_named(p_rack, p_owner);
  s := private.shared_rack_named(p_rack, p_subject);
  insert into private.shared_rack_events
    (rack_id, event_type, actor_id, actor_name, owner_id, owner_name, subject_id, subject_name,
     placement_id, bottle_id, wine, from_row, from_col, from_index, to_row, to_col, to_index, detail)
  values (p_rack, p_type,
          a, case when a is not null then coalesce(private.shared_rack_person_name(a), p_actor_name) end,
          o, case when o is not null then coalesce(private.shared_rack_person_name(o), p_owner_name) end,
          s, case when s is not null then coalesce(private.shared_rack_person_name(s), p_subject_name) end,
          p_placement, case when p_owner is null or o is not null then p_bottle end,
          p_wine, p_from_row, p_from_col, p_from_index, p_to_row, p_to_col, p_to_index, p_detail);
end $$;

-- THE CHECK EVERY WRITE STARTS WITH. Returns the caller's role in this rack ('owner' | 'member'), or NULL when
-- the caller is not an active member of it (or there is no such rack: the two are never told apart).
--   1. a look without a lock, so that someone who is not a member never holds a lock on a rack, even briefly;
--   2. the rack row FOR NO KEY UPDATE: from here on, no other call of these functions changes this rack until this
--      transaction ends (and a line of history written from an owner's own cellar is still let through: see the top);
--   3. the caller's own member row again, FOR SHARE and still 'active': read after the lock, so a removal that
--      committed while this waited is seen (and under REPEATABLE READ is a serialisation failure, never a pass).
create function private.shared_rack_lock(p_rack uuid) returns text
  language plpgsql volatile security definer set search_path = '' as $$
declare uid uuid := auth.uid(); v_role text;
begin
  if uid is null or p_rack is null then return null; end if;
  perform 1 from private.shared_rack_members m
    where m.rack_id = p_rack and m.user_id = uid and m.status = 'active';
  if not found then return null; end if;
  perform 1 from private.shared_racks r where r.id = p_rack for no key update;
  if not found then return null; end if;
  select m.role into v_role from private.shared_rack_members m
   where m.rack_id = p_rack and m.user_id = uid and m.status = 'active'
     for share;
  if not found then return null; end if;
  return v_role;
end $$;

-- Whether someone is in a rack NOW.
create function private.shared_rack_is_member(p_rack uuid, p_user uuid) returns boolean
  language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.shared_rack_members m
                  where m.rack_id = p_rack and m.user_id = p_user and m.status = 'active')
$$;

-- How much one person may write to shared racks: the history is permanent, so it must not be fillable by a loop.
create function private.shared_rack_spend(p_user uuid) returns void
  language plpgsql volatile security definer set search_path = '' as $$
begin
  if not private.consume_rate_limit(p_user, 'shared_rack_write', 1200, interval '1 hour') then
    raise exception 'rate_limited' using errcode = '54000';
  end if;
end $$;

-- Invitations sent by someone who is no longer an owner of the rack do not stay open.
create function private.shared_rack_cancel_invitations_by(p_rack uuid, p_user uuid) returns void
  language sql volatile security definer set search_path = '' as $$
  update private.shared_rack_invitations
     set status = 'cancelled', responded_at = now()
   where rack_id = p_rack and invited_by = p_user and status = 'pending'
$$;

-- THE LINKS OF A FINISHED STAY. When no bottle stands on a placement any more (the placement row is gone) and the
-- newest line of it no longer says whose bottle it was (the owner left, was removed, was forgotten on request, or the
-- account is gone), or that newest line is older than 36 months, its lines stop saying that they belong together:
-- placement_id is cleared on all of them. Not while any of them names someone under a legal hold (section 2): the
-- closing of that request comes back here. While a bottle stands, its lines keep its placement: the members must be
-- able to follow a bottle that is in the rack (owner decision 2026-12-06). Returns how many lines it changed. With no
-- rack, every rack (the retention).
-- (So every line that still has a placement_id belongs to a bottle that stands, or to a stay whose lines all still
-- have it: replaying the lines that have one gives the rack as it is; ADR-010 §15.)
create function private.shared_rack_unlink(p_rack uuid, p_placement uuid default null) returns int
  language sql volatile security definer set search_path = '' as $$
  with done_stays as (
    select e.placement_id
      from private.shared_rack_events e
     where (p_rack is null or e.rack_id = p_rack) and e.placement_id is not null
       and (p_placement is null or e.placement_id = p_placement)
       and not exists (select 1 from private.shared_rack_placements p where p.id = e.placement_id)
     group by e.placement_id
    -- (a hold keeps nothing here: the placement id is in no one's answer, and unlinking names no one less)
    having ((array_agg(e.owner_id order by e.seq desc))[1] is null or max(e.occurred_at) < now() - interval '36 months')
  ), cleared as (
    update private.shared_rack_events e set placement_id = null
      from done_stays d
     where e.placement_id = d.placement_id
    returning 1
  )
  select count(*)::int from cleared
$$;

-- WHAT A RACK STILL KEEPS OF SOMEONE WHO IS NOT IN IT, cleared (owner decisions 2026-12-06, ADR-010 §15). For one
-- person and one rack, and only when they are not an active member of it (otherwise it does nothing). UNDER A LEGAL
-- HOLD (section 2) it clears only what their export does not contain (the hold keeps exactly the answer, nothing
-- more); the rest when the hold ends. Idempotent: the departure calls it, and the hourly retention calls it again for
-- everyone it finds (section 8), so whatever was held, raced or missed is cleared within the hour.
--   * who put a bottle there: cleared where it is them;
--   * THE HISTORY FORGETS WHO THEY WERE: every line that names them as actor, owner or subject keeps what happened,
--     when, to which wine, and no longer says who; a line about a bottle of theirs no longer has the bottle's id; the
--     lines of a stay of theirs that is over are no longer tied together (private.shared_rack_unlink);
--   * their own ended membership row keeps only the days it began and ended (UTC), and not who ended it or who had
--     invited them; another person's row no longer says that they ended or invited it;
--   * the invitations they accepted in this rack are deleted (one still open for them stays: it asks them back); an
--     open one they sent is cancelled; who sent an invitation is cleared where it is them, except on a decline of the
--     last 7 days (its week of quiet protects the person who said no; the retention clears it after that week, and
--     deletes the decline after 30 days);
--   * the counts of what they did in shared racks recently (private.rate_events, the buckets 'shared_rack_*') are
--     deleted: their moments would match the lines.
-- The ONE thing that still points at them: a bottle of theirs that stands in the rack keeps its owner, and its lines
-- keep its placement, as the members must know whose it is to hand it back. That goes when the bottle comes out.
create function private.shared_rack_depart(p_rack uuid, p_user uuid) returns int
  language plpgsql volatile security definer set search_path = '' as $$
declare n int := 0; v_held boolean;
begin
  if p_rack is null or p_user is null or private.shared_rack_is_member(p_rack, p_user) then
    return 0;
  end if;
  v_held := private.shared_rack_held(p_user);
  -- A LEGAL HOLD KEEPS EXACTLY WHAT THE PERSON'S EXPORT CONTAINS (section 2, ADR-010 §15.2), and nothing else: what
  -- no answer has in it goes now, held or not. Who put a bottle there, who ended or invited a membership (theirs or
  -- another's), an invitation they sent that is still open, and their counts of writes (private.rate_events) are in
  -- no export; the placement id that ties a finished stay is not either, nor the bottle's id on a line (the answer
  -- says which wine, never which bottle row): under a hold it goes from the lines of their bottles at once, while
  -- their reference stays (the history's guard allows it once the owner is no longer an active member).
  update private.shared_rack_placements set placed_by = null where rack_id = p_rack and placed_by = p_user;
  update private.shared_rack_members
     set ended_by = null, invited_by = null
   where rack_id = p_rack and user_id = p_user and status <> 'active' and (ended_by is not null or invited_by is not null);
  update private.shared_rack_members
     set ended_by = case when ended_by = p_user then null else ended_by end,
         invited_by = case when invited_by = p_user then null else invited_by end
   where rack_id = p_rack and user_id <> p_user and p_user in (ended_by, invited_by);
  -- (an open invitation FROM them cannot stay open; one TO them is how they are asked back, and stays)
  update private.shared_rack_invitations
     set status = 'cancelled', responded_at = now()
   where rack_id = p_rack and status = 'pending' and invited_by = p_user;
  delete from private.rate_events r where r.user_id = p_user and r.bucket like 'shared\_rack\_%';
  if not v_held then
    -- what the export DOES contain, cleared only when no hold keeps it: the references and names on the lines, the
    -- moments of their own membership, the invitations they accepted and who sent one
    update private.shared_rack_events e
       set actor_id = case when e.actor_id = p_user then null else e.actor_id end,
           actor_name = case when e.actor_id = p_user then null else e.actor_name end,
           owner_id = case when e.owner_id = p_user then null else e.owner_id end,
           owner_name = case when e.owner_id = p_user then null else e.owner_name end,
           subject_id = case when e.subject_id = p_user then null else e.subject_id end,
           subject_name = case when e.subject_id = p_user then null else e.subject_name end,
           bottle_id = case when e.owner_id = p_user then null else e.bottle_id end
     where e.rack_id = p_rack and p_user in (e.actor_id, e.owner_id, e.subject_id);
    get diagnostics n = row_count;
    update private.shared_rack_members
       set joined_at = date_trunc('day', joined_at, 'UTC'), ended_at = date_trunc('day', ended_at, 'UTC')
     where rack_id = p_rack and user_id = p_user and status <> 'active'
       and (joined_at <> date_trunc('day', joined_at, 'UTC') or ended_at <> date_trunc('day', ended_at, 'UTC'));
    delete from private.shared_rack_invitations
     where rack_id = p_rack and invited_user_id = p_user and status = 'accepted';
    update private.shared_rack_invitations
       set invited_by = null
     where rack_id = p_rack and invited_by = p_user
       and not (status = 'declined' and responded_at > now() - interval '7 days');
  else
    -- held: their reference stays on the lines of their bottles, the bottle's id does not (it is in no export)
    update private.shared_rack_events e set bottle_id = null
     where e.rack_id = p_rack and e.owner_id = p_user and e.bottle_id is not null;
    get diagnostics n = row_count;
  end if;
  -- last: the finished stays whose owner no line names any more come untied (a stay of a held owner stays tied, as
  -- the owner's reference does; a held person who only acted on someone else's stay does not keep it tied)
  return n + private.shared_rack_unlink(p_rack);   -- the lines of history it changed
end $$;

-- Someone leaves or is removed (owner decisions 2026-12-06, ADR-010 §15). In the caller's transaction, behind the
-- rack's lock: the membership ends today (ended_at is the day, UTC: the moment would match the anonymous line that
-- says someone left; the row stays, so that they can be asked again, until the retention deletes it 12 months
-- later); the open invitations they sent for this
-- rack and any open one for them are cancelled; and what the rack still keeps of them is cleared
-- (private.shared_rack_depart, above). Coming back later restores none of it; their own export no longer has the
-- lines that named them (the notice and the leave dialog say to export before leaving).
-- UNDER A LEGAL HOLD (an access or portability request within its bound, section 2) the membership ends
-- all the same, and no later line names them, but what their export contains (the lines that name them, the moments
-- of their membership, their invitations) is not cleared until the request is closed (section 8): the answer covers
-- what was there when they asked. What no export contains goes at once all the same (private.shared_rack_depart).
-- (The placements first, then the member row: a bottle of theirs that is opened at home at this very moment holds its
-- placement and then asks for their member row (shared_rack_named); in this order neither waits for the other.)
create function private.shared_rack_end_membership(p_rack uuid, p_user uuid, p_status text, p_by uuid) returns void
  language plpgsql volatile security definer set search_path = '' as $$
declare v_held boolean := private.shared_rack_held(p_user);
begin
  update private.shared_rack_placements set placed_by = null where rack_id = p_rack and placed_by = p_user;
  update private.shared_rack_members
     -- (who ended it is the remover's reference, not the leaver's: a hold of the leaver does not keep it)
     set status = p_status, ended_at = date_trunc('day', clock_timestamp(), 'UTC'),
         ended_by = case when v_held then null else p_by end, invited_by = null
   where rack_id = p_rack and user_id = p_user and status = 'active';
  update private.shared_rack_invitations
     set status = 'cancelled', responded_at = now()
   where rack_id = p_rack and status = 'pending' and (invited_by = p_user or invited_user_id = p_user);
  perform private.shared_rack_depart(p_rack, p_user);   -- (under a hold: only what no export contains)
end $$;

-- An account that is deleted takes its membership rows along (the foreign key). This writes that a member's account
-- was deleted, WITHOUT naming them (owner decision 2026-12-06, ADR-010 §15), closes the invitations they sent for this
-- rack (an invitation from someone who is gone is no invitation), and, when the account was the last owner, ARCHIVES
-- the rack: members who remain keep reading it and can take their bottles out, and nobody is made owner behind their
-- back; a rack nobody is left in is not left looking as if it were in use.
-- Leaving and being removed never delete a row (they change its status). The other deletions of a row are the
-- retention's (an ended membership after 12 months, a rack that goes whole: section 8), of an account that still
-- exists: those write nothing. So this acts for a deleted account only, and says so by checking that it is gone.
create function private.shared_rack_member_gone() returns trigger
  language plpgsql security definer set search_path = '' as $$
begin
  if old.status <> 'active' or exists (select 1 from auth.users u where u.id = old.user_id) then return old; end if;
  perform private.shared_rack_log(old.rack_id, 'member_removed', null,
    p_detail => jsonb_build_object('reason', 'account_deleted'));
  -- (the foreign key may already have cleared invited_by: a pending invitation without an inviter is one of theirs;
  -- the reference is cleared here as the foreign key would, so the row never points at the account that is going)
  update private.shared_rack_invitations
     set status = 'cancelled', responded_at = now(), invited_by = null
   where rack_id = old.rack_id and status = 'pending' and (invited_by = old.user_id or invited_by is null);
  if old.role = 'owner'
     and not exists (select 1 from private.shared_rack_members m
                      where m.rack_id = old.rack_id and m.user_id <> old.user_id
                        and m.status = 'active' and m.role = 'owner') then
    update private.shared_racks
       set archived_at = now(),
           settled_at = case when not exists (select 1 from private.shared_rack_placements p
                                               where p.rack_id = old.rack_id) then clock_timestamp() end
     where id = old.rack_id and archived_at is null;
    if found then
      perform private.shared_rack_log(old.rack_id, 'rack_archived', null,
        p_detail => jsonb_build_object('reason', 'owner_account_deleted'));
    end if;
  end if;
  return old;
end $$;
create trigger shared_rack_members_gone before delete on private.shared_rack_members
  for each row execute function private.shared_rack_member_gone();

revoke all on function private.shared_rack_touch(), private.shared_rack_check_layout(),
  private.shared_rack_check_placement(), private.shared_rack_events_append_only(),
  private.shared_rack_may_forget(uuid, uuid, timestamptz), private.shared_rack_purgeable(uuid),
  private.shared_rack_named(uuid, uuid), private.shared_rack_masked(uuid, uuid),
  private.shared_rack_masked_users(uuid), private.shared_rack_held(uuid),
  private.shared_rack_hold_ends(text, text, timestamptz, timestamptz, timestamptz),
  private.shared_rack_person_name(uuid), private.shared_rack_wine(uuid),
  private.shared_rack_log(uuid, text, uuid, uuid, text, uuid, text, uuid, uuid, jsonb, smallint, smallint, smallint, smallint, smallint, smallint, jsonb, text),
  private.shared_rack_lock(uuid), private.shared_rack_is_member(uuid, uuid), private.shared_rack_spend(uuid),
  private.shared_rack_cancel_invitations_by(uuid, uuid), private.shared_rack_member_gone()
  from public, anon, authenticated, service_role;
revoke all on function private.shared_rack_end_membership(uuid, uuid, text, uuid)
  from public, anon, authenticated, service_role;

-- ---- 4. The private cellar and the shared rack never disagree ---------------------------------------------------
-- A bottle is either in a private place or in a shared rack, never both, and only a bottle that is in the cellar
-- stands in a rack. So when its household (through the flows that exist: /api/v1/bottles, the Smart Cellar API,
-- PostgREST directly, a household that is deleted) gives it a private place, opens it, gives it away, removes it or
-- deletes it, the shared placement ends IN THAT TRANSACTION and the history says who did it.
--
-- For a bottle that is not in a shared rack this is ONE probe of a unique index and a return: no lock, no write,
-- nothing that can fail. The update trigger does not even fire unless the status or the place changed.
-- For a bottle that IS in a shared rack, the change waits for at most one call of a shared-rack function that is
-- working on that same bottle at that moment (the placement row's lock); it is never refused and never deadlocks.
-- SECURITY DEFINER: the person changing their own bottle holds no privilege on the shared-rack tables.
--
-- WHO DID IT is written into the rack's history only when that person is in the rack. A bottle belongs to a
-- household, and someone of that household who never joined the rack may open it at home: the members of the rack
-- (people of other households) are then told that it happened, and whose bottle it was, NOT who in that household
-- did it. Such a line has no actor and says `"by": "owners_household"`.
create function private.shared_rack_follow_bottle() returns trigger
  language plpgsql security definer set search_path = '' as $$
declare p private.shared_rack_placements; v_type text; v_actor uuid := auth.uid(); v_detail jsonb := '{}';
begin
  if not exists (select 1 from private.shared_rack_placements x where x.bottle_id = old.id) then
    return old;
  end if;
  -- still in the cellar and without a private place: nothing about where it stands changed
  if tg_op = 'UPDATE' and new.status = 'in_cellar' and new.location_id is null then
    return new;
  end if;
  delete from private.shared_rack_placements x where x.bottle_id = old.id returning * into p;
  if not found then return old; end if;       -- ended by someone else while this waited for the row
  if tg_op = 'DELETE' then
    v_type := 'bottle_removed'; v_detail := jsonb_build_object('reason', 'deleted');
  elsif new.status = 'opened' then
    v_type := 'bottle_opened';
  elsif new.status = 'gifted' then
    v_type := 'bottle_gifted';
  elsif new.status = 'removed' then
    v_type := 'bottle_removed'; v_detail := jsonb_build_object('reason', 'removed');
  else
    v_type := 'bottle_relocated';             -- given a place in its household's own cellar: still a bottle
  end if;
  if v_actor is not null and not private.shared_rack_is_member(p.rack_id, v_actor) then
    v_actor := null;
    v_detail := v_detail || jsonb_build_object('by', 'owners_household');
  end if;
  perform private.shared_rack_log(p.rack_id, v_type, v_actor,
    p_owner => p.owner_user_id, p_owner_name => p.owner_name,
    p_placement => p.id, p_bottle => p.bottle_id,
    p_wine => coalesce(private.shared_rack_wine(p.bottle_id), p.wine),
    p_from_row => p.loc_row, p_from_col => p.loc_col, p_from_index => p.loc_index,
    p_detail => nullif(v_detail, '{}'::jsonb));
  perform private.shared_rack_unlink(p.rack_id, p.id);   -- a stay that is over, of someone the rack forgot
  return old;
end $$;
revoke all on function private.shared_rack_follow_bottle() from public, anon, authenticated, service_role;

create trigger bottles_shared_rack_update after update on public.bottles
  for each row
  when (old.status is distinct from new.status or old.location_id is distinct from new.location_id)
  execute function private.shared_rack_follow_bottle();
-- BEFORE delete: the history is written while the placement is still there (the cascade would remove it first).
create trigger bottles_shared_rack_delete before delete on public.bottles
  for each row execute function private.shared_rack_follow_bottle();

-- ---- 5. Reading -----------------------------------------------------------------------------------------------------
-- Each of these returns rows only to an ACTIVE member of the rack asked for. Anyone else, and any id that does not
-- exist, gets no rows: the two cannot be told apart.

-- My racks (or one of them, archived or not), with my role and how full each is.
create function public.shared_racks(p_rack uuid default null, p_include_archived boolean default false)
  returns table (id uuid, name text, kind text, template text, slot_semantics text,
                 grid_rows smallint, grid_cols smallint, cell_capacity smallint, appearance jsonb,
                 revision bigint, archived_at timestamptz, created_at timestamptz, updated_at timestamptz,
                 my_role text, member_count int, bottle_count int, my_bottle_count int)
  language sql stable security definer set search_path = '' as $$
  -- when the rack was made and last changed only when that was at or after my own joining: before it is history
  -- (ADR-010 §6); the version is an opaque token, not a count
  select r.id, r.name, r.kind::text, r.template, r.slot_semantics, r.grid_rows, r.grid_cols, r.cell_capacity,
         r.appearance, r.revision, r.archived_at,
         case when r.created_at >= m.joined_at then r.created_at end,
         case when r.updated_at >= m.joined_at then r.updated_at end, m.role,
         (select count(*)::int from private.shared_rack_members x where x.rack_id = r.id and x.status = 'active'),
         (select count(*)::int from private.shared_rack_placements p where p.rack_id = r.id),
         (select count(*)::int from private.shared_rack_placements p
           where p.rack_id = r.id and p.owner_user_id = auth.uid())
    from private.shared_rack_members m
    join private.shared_racks r on r.id = m.rack_id
   where m.user_id = auth.uid() and m.status = 'active'
     and (p_rack is null or r.id = p_rack)
     and (p_rack is not null or p_include_archived or r.archived_at is null)
   order by r.created_at, r.id
$$;

-- The people of a rack: only those who are in it now. When someone joined is said only when it was at or after my
-- own (latest) joining: before that it is history (ADR-010 §6). Owners first, then by joining (those before me
-- together, in no order that says anything), then by name.
create function public.shared_rack_members(p_rack uuid)
  returns table (user_id uuid, display_name text, handle text, role text, joined_at timestamptz,
                 bottle_count int, is_me boolean)
  language sql stable security definer set search_path = '' as $$
  select x.user_id, x.display_name, x.handle, x.role, x.joined_at, x.bottle_count, x.is_me
    from (
      select m.user_id, pr.display_name, pr.handle, m.role,
             -- when they joined: not for someone the caller is not told of (their joining line is masked, and the
             -- moment here would pick it out again), nor from before the caller's own joining
             case when m.joined_at >= me.joined_at and not private.shared_rack_masked(m.rack_id, m.user_id)
                  then m.joined_at end as joined_at,
             (select count(*)::int from private.shared_rack_placements p
               where p.rack_id = m.rack_id and p.owner_user_id = m.user_id) as bottle_count,
             m.user_id = auth.uid() as is_me
        from private.shared_rack_members me
        join private.shared_rack_members m on m.rack_id = me.rack_id and m.status = 'active'
        join public.profiles pr on pr.id = m.user_id
       where me.rack_id = p_rack and me.user_id = auth.uid() and me.status = 'active') x
   order by (x.role = 'owner') desc, x.joined_at nulls first,
            lower(coalesce(x.display_name, x.handle, '')), x.user_id
$$;

-- THE PROJECTION: what someone standing at the rack sees of each bottle, and nothing more.
-- From public.bottles only format_ml is read, and its id; from the catalogue the names on the label. Never a
-- price, where or when it was bought, a note, a rating, a photo, the household, a private place, or the ids of the
-- wine and vintage. Only bottles WITH A PLACEMENT IN THIS RACK are joined at all.
-- bottle_id is given only to the bottle's own household; everyone else has the placement id to point at it.
-- WHO PUT IT THERE AND WHEN, AND WHEN IT WAS LAST MOVED, are history: given only when that happened at or after the
-- caller's own (latest) joining (owner decision 2026-12-06, ADR-010 §6). A bottle that was there before simply stands
-- there: where, whose (the owner is the present state) and its label, nothing about how it came to be there.
-- Who put it there is also not said while that person's RESTRICTION is granted (section 8); whose it is still is.
create function public.shared_rack_bottles(p_rack uuid, p_owner uuid default null)
  returns table (placement_id uuid, bottle_id uuid, loc_row smallint, loc_col smallint, loc_index smallint,
                 owner_user_id uuid, owner_name text, owner_is_member boolean, is_mine boolean,
                 placed_by_name text, placed_at timestamptz, moved_at timestamptz,
                 producer text, wine_name text, year smallint, wine_type text, region text, country_code text,
                 format_ml int)
  language sql stable security definer set search_path = '' as $$
  select p.id,
         case when b.household_id = any (private.my_household_ids()) then b.id end,
         p.loc_row, p.loc_col, p.loc_index,
         p.owner_user_id,
         coalesce(private.shared_rack_person_name(p.owner_user_id), p.owner_name),
         exists (select 1 from private.shared_rack_members m
                  where m.rack_id = p.rack_id and m.user_id = p.owner_user_id and m.status = 'active'),
         p.owner_user_id is not distinct from auth.uid(),
         case when p.placed_at >= me.joined_at
                   and not private.shared_rack_masked(p.rack_id, p.placed_by)
              then private.shared_rack_person_name(p.placed_by) end,
         -- the moments only to the day (UTC) when its owner or who put it there is someone the caller is not told
         -- of: to the second they would pick out that person's masked lines
         case when p.placed_at >= me.joined_at
              then case when private.shared_rack_masked(p.rack_id, p.placed_by)
                             or private.shared_rack_masked(p.rack_id, p.owner_user_id)
                        then date_trunc('day', p.placed_at, 'UTC') else p.placed_at end end,
         case when p.moved_at >= me.joined_at
              then case when private.shared_rack_masked(p.rack_id, p.placed_by)
                             or private.shared_rack_masked(p.rack_id, p.owner_user_id)
                        then date_trunc('day', p.moved_at, 'UTC') else p.moved_at end end,
         prod.name, w.name, v.year, w.wine_type::text, w.region, w.country_code, b.format_ml
    from private.shared_rack_members me
    join private.shared_rack_placements p on p.rack_id = me.rack_id
    join public.bottles b on b.id = p.bottle_id
    join public.wine_vintages v on v.id = b.vintage_id
    join public.wines w on w.id = v.wine_id
    join public.producers prod on prod.id = w.producer_id
   where me.rack_id = p_rack and me.user_id = auth.uid() and me.status = 'active'
     and (p_owner is null or p.owner_user_id = p_owner)
   order by p.loc_row, p.loc_col, p.loc_index
$$;

-- The history of a rack, newest first, a page at a time (`p_before`: the id of the last line of the page before; a
-- line that is not in the caller's window gives nothing). No number is shown that counts anything: lines are named by
-- an `id` that says nothing, never by the internal `seq` (one sequence for all racks).
-- FROM THE CALLER'S OWN JOINING ONWARDS (owner decision 2026-12-06, ADR-010 §6): only lines that happened at or after
-- the caller's CURRENT membership began are returned, to every member, owners included; someone who left and came
-- back sees from their latest joining. Every filter, the cursor and the placement lookup work inside that window, so
-- no filter, page or count says anything about what happened before.
-- `p_placement` follows one bottle through the rack, also across being taken out and put back.
-- bottle_id is given only on the caller's own bottles.
-- RESTRICTION (art. 18 GDPR, section 8): while someone's restriction is granted for this rack (or all of theirs),
-- or they are a former member under a legal hold (section 2), the other members are not told who they were in any line (id and name read as NULL, and the person filters find
-- nothing of theirs); they themselves still are. The lines themselves are not changed: closing the request undoes it.
create function public.shared_rack_events(
  p_rack uuid, p_before uuid default null, p_limit int default 50,
  p_owner uuid default null, p_actor uuid default null, p_placement uuid default null, p_bottle uuid default null
) returns table (id uuid, event_type text, occurred_at timestamptz,
                 actor_id uuid, actor_name text, owner_id uuid, owner_name text, subject_id uuid, subject_name text,
                 placement_id uuid, bottle_id uuid, wine jsonb,
                 from_row smallint, from_col smallint, from_index smallint,
                 to_row smallint, to_col smallint, to_index smallint, detail jsonb)
  language sql stable security definer set search_path = '' as $$
  with masked as (select u.user_id from private.shared_rack_masked_users(p_rack) as u(user_id))
  -- a line about someone the caller is not told of says when to the minute, not to the microsecond: the moment would
  -- otherwise pick out the line in what that person can export themselves (ADR-010 §15, restriction)
  select e.id, e.event_type,
         case when e.actor_id in (select user_id from masked) or e.owner_id in (select user_id from masked)
                   or e.subject_id in (select user_id from masked)
              then date_trunc('minute', e.occurred_at, 'UTC') else e.occurred_at end,
         case when e.actor_id in (select user_id from masked) then null else e.actor_id end,
         case when e.actor_id in (select user_id from masked) then null else e.actor_name end,
         case when e.owner_id in (select user_id from masked) then null else e.owner_id end,
         case when e.owner_id in (select user_id from masked) then null else e.owner_name end,
         case when e.subject_id in (select user_id from masked) then null else e.subject_id end,
         case when e.subject_id in (select user_id from masked) then null else e.subject_name end,
         e.placement_id,
         case when e.owner_id = auth.uid() then e.bottle_id end,
         e.wine, e.from_row, e.from_col, e.from_index, e.to_row, e.to_col, e.to_index, e.detail
    from private.shared_rack_members me
    join private.shared_rack_events e on e.rack_id = me.rack_id and e.occurred_at >= me.joined_at
   where me.rack_id = p_rack and me.user_id = auth.uid() and me.status = 'active'
     and (p_before is null
          or e.seq < (select x.seq from private.shared_rack_events x
                       where x.id = p_before and x.rack_id = p_rack and x.occurred_at >= me.joined_at))
     and (p_owner is null or (e.owner_id = p_owner and p_owner not in (select user_id from masked)))
     and (p_actor is null or (e.actor_id = p_actor and p_actor not in (select user_id from masked)))
     -- by bottle id only for a bottle of the caller's own (anyone else's bottle is followed by a placement id):
     -- otherwise the count of rows would answer "was this bottle of someone else ever in this rack"
     and (p_bottle is null
          or (e.bottle_id = p_bottle
              and (e.owner_id = auth.uid()
                   or exists (select 1 from public.bottles b
                               where b.id = p_bottle and b.household_id = any (private.my_household_ids())))))
     -- a placement is looked up only among the lines the caller may see: one from before their joining finds nothing.
     -- Its own lines, and the lines of the same bottle in other stays while they still say which bottle (a line past
     -- 36 months, or of a bottle whose owner the rack no longer names, does not: sections 3 and 8)
     and (p_placement is null
          or e.placement_id = p_placement
          or e.bottle_id = (select x.bottle_id from private.shared_rack_events x
                             where x.rack_id = p_rack and x.placement_id = p_placement
                               and x.occurred_at >= me.joined_at and x.bottle_id is not null
                             limit 1))
   order by e.seq desc
   limit least(greatest(coalesce(p_limit, 50), 1), 100)
$$;

-- The invitations of a rack, for its owners only: the open ones, and those answered or cancelled that were sent at or
-- after the caller's own joining (ADR-010 §6). `status` says 'expired' for a pending one past its date. Who sent one
-- is said only while they are an active member of the rack (an inviter who left is not named again, ADR-010 §15); the
-- invitations a former member accepted are gone with their departure (section 3).
create function public.shared_rack_invitations(p_rack uuid)
  returns table (id uuid, invited_user_id uuid, invited_name text, invited_handle text, invited_by_name text,
                 status text, created_at timestamptz, expires_at timestamptz, responded_at timestamptz)
  language sql stable security definer set search_path = '' as $$
  select i.id, i.invited_user_id, pr.display_name, pr.handle,
         case when private.shared_rack_is_member(p_rack, i.invited_by)
                   and not private.shared_rack_masked(p_rack, i.invited_by)
              then private.shared_rack_person_name(i.invited_by) end,
         case when i.status = 'pending' and i.expires_at <= now() then 'expired' else i.status end,
         -- to the day when either person is someone the caller is not told of (the moments would pick out their
         -- masked lines: an accepted invitation is answered at the moment of the joining)
         case when private.shared_rack_masked(p_rack, i.invited_user_id) or private.shared_rack_masked(p_rack, i.invited_by)
              then date_trunc('day', i.created_at, 'UTC') else i.created_at end,
         i.expires_at,
         case when private.shared_rack_masked(p_rack, i.invited_user_id) or private.shared_rack_masked(p_rack, i.invited_by)
              then date_trunc('day', i.responded_at, 'UTC') else i.responded_at end
    from private.shared_rack_invitations i
    join public.profiles pr on pr.id = i.invited_user_id
   where i.rack_id = p_rack
     and exists (select 1 from private.shared_rack_members me
                  where me.rack_id = p_rack and me.user_id = auth.uid()
                    and me.status = 'active' and me.role = 'owner'
                    -- an open one is the present; an answered one only when it was sent at or after my joining
                    and (i.status = 'pending' or i.created_at >= me.joined_at))
   order by i.created_at desc, i.id
   limit 200
$$;

-- The invitations waiting for me: the rack's name and who asked. Nothing else of a rack is shown before I accept.
create function public.my_shared_rack_invitations()
  returns table (id uuid, rack_id uuid, rack_name text, invited_by_name text,
                 created_at timestamptz, expires_at timestamptz)
  language sql stable security definer set search_path = '' as $$
  select i.id, r.id, r.name, private.shared_rack_person_name(i.invited_by), i.created_at, i.expires_at
    from private.shared_rack_invitations i
    join private.shared_racks r on r.id = i.rack_id
   where i.invited_user_id = auth.uid() and i.status = 'pending' and i.expires_at > now()
     and i.visible_from <= now()
     and r.archived_at is null
   order by i.created_at desc, i.id
$$;

-- Which bottles of a person's households stand in a shared rack. For their own cellar: a bottle without a place there
-- may be standing in a rack. The rack and the spot are named only while the person is a member of it; after they
-- left, `has_access` is false and all they can do is withdraw the bottle (or use it in their own cellar). When it was
-- put there is said only when that was at or after their own joining (someone of their household may have put it there
-- before they joined: that is the rack's history, ADR-010 §6); without access it is their household's own record and
-- is said. Private: public.my_shared_rack_bottles() is this for the caller, and the export (below) for an operator.
-- THE REMINDER (owner decision 2026-12-06): `archived_long` says the rack has been archived for 12 months or more
-- while this bottle still stands in it, to the bottle's household WITH OR WITHOUT access (it is about where their own
-- bottle is, and it asks them to take it home); when it was archived, only with access. Computed, never stored, never
-- pushed: the app shows it in their own cellar and in the rack (ADR-010 §15).
create function private.shared_rack_bottles_of(p_user uuid)
  returns table (bottle_id uuid, placement_id uuid, has_access boolean, rack_id uuid, rack_name text,
                 loc_row smallint, loc_col smallint, loc_index smallint, placed_at timestamptz,
                 rack_archived_at timestamptz, archived_long boolean)
  language sql stable security definer set search_path = '' as $$
  select b.id, p.id, a.yes,
         case when a.yes then r.id end, case when a.yes then r.name end,
         case when a.yes then p.loc_row end, case when a.yes then p.loc_col end,
         case when a.yes then p.loc_index end,
         case when not a.yes or p.placed_at >= a.joined then p.placed_at end,
         case when a.yes then r.archived_at end,
         coalesce(r.archived_at <= now() - interval '12 months', false)
    from public.bottles b
    join private.shared_rack_placements p on p.bottle_id = b.id
    join private.shared_racks r on r.id = p.rack_id
    cross join lateral (
      select me.joined_at is not null as yes, me.joined_at as joined
        from (select max(x.joined_at) as joined_at from private.shared_rack_members x
               where x.rack_id = r.id and x.user_id = p_user and x.status = 'active') me) a
   where p_user is not null
     and b.household_id in (select hm.household_id from public.household_members hm where hm.user_id = p_user)
   -- (in an order that says nothing about when: rack, spot, bottle)
   order by a.yes desc, case when a.yes then r.name end, case when a.yes then p.loc_row end,
            case when a.yes then p.loc_col end, case when a.yes then p.loc_index end, b.id
$$;

-- Which bottles of MY households stand in a shared rack (above, for the caller).
create function public.my_shared_rack_bottles()
  returns table (bottle_id uuid, placement_id uuid, has_access boolean, rack_id uuid, rack_name text,
                 loc_row smallint, loc_col smallint, loc_index smallint, placed_at timestamptz,
                 rack_archived_at timestamptz, archived_long boolean)
  language sql stable security definer set search_path = '' as $$
  select * from private.shared_rack_bottles_of(auth.uid())
$$;

-- A PERSON'S DATA IN SHARED RACKS (right of access and portability, ADR-010 §15). Only what is about them:
--   memberships  every rack they are or were in (an ended one for 12 months, section 8): role, status, when (this
--                membership) began and ended, and the rack's name as it read when they left (a rack renamed after they
--                left is not followed; a name older than 36 months is no longer kept);
--   bottles      their own households' bottles that stand in a shared rack (as my_shared_rack_bottles shows them);
--   requests     their own privacy requests about shared racks (section 8): which right, which rack, where it stands
--                and when, and how it was closed;
--   invitations  the invitations to them and those they sent, without the other person;
--   history      EVERY line that still names them as the actor, the owner or the subject: what happened, when, in
--                which rack, to which wine, from and to which spot, and which of the three they were. Never another
--                person's id or name. A rack they LEFT no longer names them in any line (section 3), so those lines
--                are not theirs any more and are not here: the notice says to export before leaving.
-- NO LIMIT OF LINES (owner decision 2026-12-07): the history is read in pages, in the order it was written, by a
-- keyset on the line's own id (private.shared_rack_history_page), so a request costs one index range per page
-- whatever the size, and the app streams the file page by page (its memory is one page). What bounds an export is
-- the session and the gate (who), the app's rate limit (how often, and one at a time) and the function's duration.
-- A line written, forgotten or aged while the pages are read may or may not be in it: each page is read as it is then.
-- One line of the history, in the export's words.
create function private.shared_rack_history_line(e private.shared_rack_events, p_user uuid) returns jsonb
  language sql stable set search_path = '' as $$
  select jsonb_build_object(
           'rack_id', e.rack_id, 'type', e.event_type, 'occurred_at', e.occurred_at,
           'as_actor', e.actor_id is not distinct from p_user,
           'as_owner', e.owner_id is not distinct from p_user,
           'as_subject', e.subject_id is not distinct from p_user,
           'wine', e.wine,
           'from', case when e.from_row is not null then jsonb_build_object(
                     'shelf', e.from_row, 'position', e.from_col, 'index', e.from_index) end,
           'to', case when e.to_row is not null then jsonb_build_object(
                   'shelf', e.to_row, 'position', e.to_col, 'index', e.to_index) end)
$$;

-- A page of their history: the lines after the line `p_after` (its `id`; NULL: from the first), in the order they
-- were written, at most `p_limit` (NULL: all). The cursor is the line's `id`, never `seq` (which would count the
-- lines of other racks, section 2). Three index ranges (actor, owner, subject: shared_rack_events_*_seq_idx), each
-- stopped at the page size. A cursor whose line is gone or no longer theirs (its rack purged, or they left it, between
-- two pages) is refused (`export_cursor_gone`): the export is started again.
-- PLANNED FOR EACH PAGE WITH ITS OWN VALUES (plan_cache_mode = force_custom_plan): PL/pgSQL keeps a statement's plan,
-- and from the sixth call on may switch to one plan for any person, cursor and size. Without statistics that fit (a
-- large insert not yet analysed, or counted by an autovacuum while it was still running: reltuples 0 over many pages)
-- that generic plan read the whole table for every page: on the real Supabase stack 61 pages of 60,000 lines took
-- longer than the test job's 20 minutes; the plan for the page's own values reads one index range (CI, 2026-12-07).
-- The lines are joined to the page by their order number and bounded below by the cursor, so no plan starts the
-- table from its first line.
create function private.shared_rack_history_page(p_user uuid, p_after uuid, p_limit int)
  returns table (id uuid, line jsonb) language plpgsql stable security definer
  set search_path = '' set plan_cache_mode = force_custom_plan as $$
declare v_after bigint := 0; v_limit bigint := case when p_limit is null then null else greatest(p_limit, 1) end;
begin
  if p_user is null then return; end if;
  if p_after is not null then
    -- (only a line of theirs is a cursor: someone else's line id answers the same as one that is gone)
    select e.seq into v_after from private.shared_rack_events e
     where e.id = p_after and p_user in (e.actor_id, e.owner_id, e.subject_id);
    if not found then raise exception 'export_cursor_gone' using errcode = '22023'; end if;
  end if;
  return query
    select e.id, private.shared_rack_history_line(e, p_user)
      from (select x.seq from (
              (select a.seq from private.shared_rack_events a
                where a.actor_id = p_user and a.seq > v_after order by a.seq limit v_limit)
              union
              (select o.seq from private.shared_rack_events o
                where o.owner_id = p_user and o.seq > v_after order by o.seq limit v_limit)
              union
              (select b.seq from private.shared_rack_events b
                where b.subject_id = p_user and b.seq > v_after order by b.seq limit v_limit)) x
             order by x.seq limit v_limit) pg
      join private.shared_rack_events e on e.seq = pg.seq and e.seq > v_after
     order by e.seq;
end $$;

-- Everything of theirs but the history (small: their racks, bottles, requests, invitations).
create function private.shared_rack_export_head(p_user uuid) returns jsonb
  language sql stable security definer set search_path = '' as $$
  select case when p_user is null then null else jsonb_build_object(
    'memberships', coalesce((
      select jsonb_agg(jsonb_build_object(
               'rack_id', m.rack_id,
               'rack', case when m.status = 'active' then r.name else coalesce(
                         (select e.detail ->> 'to' from private.shared_rack_events e
                           where e.rack_id = m.rack_id and e.event_type = 'rack_renamed'
                             and e.occurred_at <= m.ended_at   -- (ended_at is the day: its name that morning)
                           order by e.seq desc limit 1),
                         (select e.detail ->> 'name' from private.shared_rack_events e
                           where e.rack_id = m.rack_id and e.event_type = 'rack_created' limit 1)) end,
               'role', m.role, 'status', m.status, 'joined_at', m.joined_at, 'ended_at', m.ended_at)
             order by m.joined_at, m.rack_id)
        from private.shared_rack_members m
        join private.shared_racks r on r.id = m.rack_id
       where m.user_id = p_user), '[]'::jsonb),
    'bottles', coalesce((
      select jsonb_agg(jsonb_build_object(
               'bottle_id', x.bottle_id, 'has_access', x.has_access, 'rack_id', x.rack_id, 'rack', x.rack_name,
               'shelf', x.loc_row, 'position', x.loc_col, 'index', x.loc_index, 'placed_at', x.placed_at,
               'archived_long', x.archived_long, 'wine', private.shared_rack_wine(x.bottle_id)))
        from private.shared_rack_bottles_of(p_user) x), '[]'::jsonb),
    'requests', coalesce((
      select jsonb_agg(jsonb_build_object(
               'kind', q.kind, 'rack_id', q.rack_id, 'status', q.status, 'received_at', q.received_at,
               'due_at', q.due_at, 'extended_to', q.extended_to, 'decided_at', q.decided_at,
               'closed_at', q.closed_at, 'closed_reason', q.closed_reason, 'cutoff', q.cutoff)
             order by q.received_at, q.id)
        from private.shared_rack_privacy_requests q where q.user_id = p_user), '[]'::jsonb),
    -- the invitations to them and those they sent, without the other person (that is someone else's data)
    'invitations', coalesce((
      select jsonb_agg(jsonb_build_object(
               'rack_id', i.rack_id,
               'direction', case when i.invited_user_id = p_user then 'received' else 'sent' end,
               'status', case when i.status = 'pending' and i.expires_at <= now() then 'expired' else i.status end,
               'created_at', i.created_at, 'expires_at', i.expires_at, 'responded_at', i.responded_at)
             order by i.created_at, i.id)
        from private.shared_rack_invitations i where p_user in (i.invited_user_id, i.invited_by)), '[]'::jsonb)) end
$$;

-- The whole of it in one value, for the operator's break-glass path ONLY: when the person cannot sign in to download
-- their own (SHARED-RACKS-PRIVACY-ASSESSMENT.md §4), e.g.
--   select private.shared_rack_export('<user id>');
-- The person's own export is public.my_shared_rack_export (the head) and public.my_shared_rack_history (the pages).
create function private.shared_rack_export(p_user uuid) returns jsonb
  language sql stable security definer set search_path = '' as $$
  select private.shared_rack_export_head(p_user) || jsonb_build_object('history', coalesce(
           (select jsonb_agg(h.line order by h.n)
              from private.shared_rack_history_page(p_user, null, null) with ordinality h(id, line, n)), '[]'::jsonb))
$$;

-- The person's own: the head, and their history page by page (at most 1000 lines a page).
create function public.my_shared_rack_export() returns jsonb
  language sql stable security definer set search_path = '' as $$
  select private.shared_rack_export_head(auth.uid())
$$;
-- EVERY PAGE COUNTS (review run 13, owner 2026-12-07): the data API lets a signed-in person call this directly, outside
-- the export route and its limits (one export at a time, 4 an hour). One page of 1000 lines costs the database about
-- 11-14 ms of CPU and about 290 kB of JSON; unlimited, one person kept every core of the test cluster busy with four
-- parallel calls (342 pages a second). So each call counts against the person's own budget of 1000 pages an hour
-- (private.consume_rate_limit, bucket 'export_history_page', next to the route's 'export_stream': reading one's own
-- export is no activity in a rack), refused beyond it ('rate_limited', 54000), before anything is read. 1000 covers the route's 4 exports an hour of up to 249,000 lines each. The budget's lock is held to
-- the end of the call, so one person's calls also run one at a time. VOLATILE because it writes that count: the data
-- API runs it only in a transaction that may write (the app's POST), never in a read-only GET.
create function public.my_shared_rack_history(p_after uuid default null, p_limit int default 1000)
  returns table (id uuid, line jsonb) language plpgsql volatile security definer set search_path = '' as $$
declare uid uuid := auth.uid();
begin
  if uid is null then return; end if;
  if not private.consume_rate_limit(uid, 'export_history_page', 1000, interval '1 hour') then
    raise exception 'rate_limited' using errcode = '54000';
  end if;
  return query
    select h.id, h.line
      from private.shared_rack_history_page(uid, p_after, least(greatest(coalesce(p_limit, 1000), 1), 1000)) h;
end $$;

-- ---- 6. Writing -----------------------------------------------------------------------------------------------------
-- Each answers a small JSON object: {"outcome": "..."} and, where there is one, an id. An outcome that is not the
-- success is a refusal: NOTHING was changed. 'not_found' is the answer to anyone who is not an active member, and
-- to an id that does not exist. Only what is malformed (a name too long, a size past the limits) and a spent
-- budget are errors of the usual kind.

-- A new rack; whoever makes it is its first owner.
create function public.shared_rack_create(
  p_name text, p_kind public.location_kind, p_template text, p_slot_semantics text,
  p_rows smallint, p_cols smallint, p_cell_capacity smallint, p_appearance jsonb
) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare uid uuid := auth.uid(); v_rack uuid;
begin
  if uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if not private.consume_rate_limit(uid, 'shared_rack_create', 10, interval '1 hour') then
    raise exception 'rate_limited' using errcode = '54000';
  end if;
  if (select count(*) from private.shared_rack_members m
        join private.shared_racks r on r.id = m.rack_id
       where m.user_id = uid and m.status = 'active' and r.archived_at is null) >= 20 then
    return jsonb_build_object('outcome', 'too_many');
  end if;
  if p_cell_capacity > 1 and not private.depth_placement_enabled() then
    return jsonb_build_object('outcome', 'depth_not_enabled');
  end if;
  insert into private.shared_racks (name, kind, template, slot_semantics, grid_rows, grid_cols, cell_capacity, appearance)
  values (btrim(p_name), p_kind, p_template, p_slot_semantics, p_rows, p_cols, p_cell_capacity, p_appearance)
  returning id into v_rack;
  insert into private.shared_rack_members (rack_id, user_id, role)
  values (v_rack, uid, 'owner');
  perform private.shared_rack_log(v_rack, 'rack_created', uid, p_detail => jsonb_build_object('name', btrim(p_name)));
  return jsonb_build_object('outcome', 'created', 'rack_id', v_rack);
end $$;

create function public.shared_rack_rename(p_rack uuid, p_name text) returns jsonb
  language plpgsql volatile security definer set search_path = '' as $$
declare uid uuid := auth.uid(); me text; r private.shared_racks;
begin
  if uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  perform private.shared_rack_spend(uid);
  me := private.shared_rack_lock(p_rack);
  if me is null then return jsonb_build_object('outcome', 'not_found'); end if;
  if me <> 'owner' then return jsonb_build_object('outcome', 'forbidden'); end if;
  select * into r from private.shared_racks x where x.id = p_rack;
  if r.archived_at is not null then return jsonb_build_object('outcome', 'archived'); end if;
  if r.name = btrim(p_name) then return jsonb_build_object('outcome', 'unchanged'); end if;
  update private.shared_racks set name = btrim(p_name) where id = p_rack;
  perform private.shared_rack_log(p_rack, 'rack_renamed', uid,
    p_detail => jsonb_build_object('from', r.name, 'to', btrim(p_name)));
  return jsonb_build_object('outcome', 'renamed');
end $$;

-- The whole layout and look, replaced in one go or not at all. `p_expected_revision` (optional) is the revision the
-- caller's draft started from: compared HERE, behind the rack's lock, so two saves can never both win.
-- The database does not know the catalogue: that the template exists, belongs to the kind and comes in this size
-- and look is checked by the server (packages/domain, StorageConfigSchema) before it calls.
create function public.shared_rack_save_layout(
  p_rack uuid, p_kind public.location_kind, p_template text, p_slot_semantics text,
  p_rows smallint, p_cols smallint, p_cell_capacity smallint, p_appearance jsonb,
  p_expected_revision bigint default null
) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare uid uuid := auth.uid(); me text; r private.shared_racks; v_revision bigint;
begin
  if uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  perform private.shared_rack_spend(uid);
  me := private.shared_rack_lock(p_rack);
  if me is null then return jsonb_build_object('outcome', 'not_found'); end if;
  if me <> 'owner' then return jsonb_build_object('outcome', 'forbidden'); end if;
  select * into r from private.shared_racks x where x.id = p_rack;
  if r.archived_at is not null then return jsonb_build_object('outcome', 'archived'); end if;
  if p_expected_revision is not null and p_expected_revision <> r.revision then
    return jsonb_build_object('outcome', 'stale', 'revision', r.revision);
  end if;
  if p_cell_capacity > 1 and p_cell_capacity is distinct from r.cell_capacity
     and not private.depth_placement_enabled() then
    return jsonb_build_object('outcome', 'depth_not_enabled');
  end if;
  if exists (select 1 from private.shared_rack_placements p
              where p.rack_id = p_rack
                and (p.loc_row > p_rows or p.loc_col > p_cols or p.loc_index > p_cell_capacity)) then
    return jsonb_build_object('outcome', 'in_use');
  end if;
  if p_slot_semantics is distinct from r.slot_semantics and r.cell_capacity > 1
     and exists (select 1 from private.shared_rack_placements p where p.rack_id = p_rack) then
    return jsonb_build_object('outcome', 'semantics_change');
  end if;
  update private.shared_racks
     set kind = p_kind, template = p_template, slot_semantics = p_slot_semantics,
         grid_rows = p_rows, grid_cols = p_cols, cell_capacity = p_cell_capacity, appearance = p_appearance
   where id = p_rack
   returning revision into v_revision;
  perform private.shared_rack_log(p_rack, 'rack_layout_changed', uid,
    p_detail => jsonb_build_object('template', p_template, 'rows', p_rows, 'cols', p_cols, 'cell_capacity', p_cell_capacity));
  return jsonb_build_object('outcome', 'saved', 'revision', v_revision);
end $$;

-- Archived: nothing is placed, moved or changed any more; bottles can still be taken out and people can still
-- leave. Restoring puts it back as it was.
create function public.shared_rack_set_archived(p_rack uuid, p_archived boolean) returns jsonb
  language plpgsql volatile security definer set search_path = '' as $$
declare uid uuid := auth.uid(); me text; r private.shared_racks;
begin
  if uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if p_archived is null then raise exception 'invalid_arguments' using errcode = '22023'; end if;
  perform private.shared_rack_spend(uid);
  me := private.shared_rack_lock(p_rack);
  if me is null then return jsonb_build_object('outcome', 'not_found'); end if;
  if me <> 'owner' then return jsonb_build_object('outcome', 'forbidden'); end if;
  select * into r from private.shared_racks x where x.id = p_rack;
  if (r.archived_at is not null) = p_archived then return jsonb_build_object('outcome', 'unchanged'); end if;
  -- archiving an empty rack settles it at once (the 24 months of section 8 start); restoring unsettles it
  update private.shared_racks
     set archived_at = case when p_archived then now() end,
         settled_at = case when p_archived and not exists (select 1 from private.shared_rack_placements p
                                                            where p.rack_id = p_rack) then clock_timestamp() end
   where id = p_rack;
  if p_archived then
    -- nobody can accept into an archived rack: the open invitations end here
    update private.shared_rack_invitations set status = 'cancelled', responded_at = now()
     where rack_id = p_rack and status = 'pending';
  end if;
  perform private.shared_rack_log(p_rack, case when p_archived then 'rack_archived' else 'rack_restored' end, uid);
  return jsonb_build_object('outcome', case when p_archived then 'archived' else 'restored' end);
end $$;

-- An owner invites one existing person, by id (the id comes from public.find_person: an exact account name or
-- friend code; there is no other lookup, and this is not one: an unknown id is answered and counted like any try).
-- Being friends is NOT required (a friendship in this app shares one's own cellar views; colleagues sharing a rack
-- must not have to). What keeps an invitation from being a way to pester someone: 30 an hour per inviter, a week
-- of quiet after a no (per rack, and per inviter over all racks), at most three open ones from one person to another.
create function public.shared_rack_invite(p_rack uuid, p_user uuid) returns jsonb
  language plpgsql volatile security definer set search_path = '' as $$
declare uid uuid := auth.uid(); me text; r private.shared_racks; inv private.shared_rack_invitations; v_id uuid;
        v_hold timestamptz;
begin
  if uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if not private.consume_rate_limit(uid, 'shared_rack_invite', 30, interval '1 hour') then
    raise exception 'rate_limited' using errcode = '54000';
  end if;
  me := private.shared_rack_lock(p_rack);
  if me is null then return jsonb_build_object('outcome', 'not_found'); end if;
  if me <> 'owner' then return jsonb_build_object('outcome', 'forbidden'); end if;
  select * into r from private.shared_racks x where x.id = p_rack;
  if r.archived_at is not null then return jsonb_build_object('outcome', 'archived'); end if;
  if p_user is null or p_user = uid then return jsonb_build_object('outcome', 'invalid'); end if;
  if not exists (select 1 from public.profiles p where p.id = p_user) then
    return jsonb_build_object('outcome', 'no_such_user');
  end if;
  if exists (select 1 from private.shared_rack_members m
              where m.rack_id = p_rack and m.user_id = p_user and m.status = 'active') then
    return jsonb_build_object('outcome', 'already_member');
  end if;
  select * into inv from private.shared_rack_invitations i
   where i.rack_id = p_rack and i.invited_user_id = p_user and i.status = 'pending'
     for update;
  if found then
    if inv.expires_at > now() then
      return jsonb_build_object('outcome', 'already_invited', 'invitation_id', inv.id);
    end if;
    update private.shared_rack_invitations set status = 'cancelled', responded_at = now() where id = inv.id;
  end if;
  -- Someone who said no is not asked again for a week: not for this rack by anyone, and not by this person for ANY
  -- rack (a new rack with a new name is not a way around a no).
  -- The protection must stay, but the inviter is told that a no was given only when they could know it: a no to
  -- their own invitation, or to one sent at or after their joining. A no from before their joining is not told at all:
  -- the invitation is made as any other, and HELD: the person asked sees it only once their week of quiet is over
  -- (`visible_from`). So nothing in the answer, the rack's list or anywhere else says what happened before the
  -- inviter joined, and the person who said no is not asked again within the week (ADR-010 §6).
  select i.* into inv from private.shared_rack_invitations i
   where i.invited_user_id = p_user and i.status = 'declined'
     and (i.rack_id = p_rack or i.invited_by = uid)
     and i.responded_at > now() - interval '7 days'
   order by coalesce(i.invited_by = uid
                     or i.created_at >= (select m.joined_at from private.shared_rack_members m
                                          where m.rack_id = p_rack and m.user_id = uid), false) desc
   limit 1;
  if found then
    if coalesce(inv.invited_by = uid
                or inv.created_at >= (select m.joined_at from private.shared_rack_members m
                                       where m.rack_id = p_rack and m.user_id = uid), false) then
      return jsonb_build_object('outcome', 'recently_declined');
    end if;
    select max(i.responded_at) + interval '7 days' into v_hold from private.shared_rack_invitations i
     where i.invited_user_id = p_user and i.status = 'declined' and i.rack_id = p_rack
       and i.responded_at > now() - interval '7 days';
  end if;
  -- ...and one person does not fill another's list: at most three open invitations from me to them, over all racks.
  if (select count(*) from private.shared_rack_invitations i
       where i.invited_by = uid and i.invited_user_id = p_user
         and i.status = 'pending' and i.expires_at > now()) >= 3 then
    return jsonb_build_object('outcome', 'person_limit');
  end if;
  if (select count(*) from private.shared_rack_members m where m.rack_id = p_rack and m.status = 'active') >= 12 then
    return jsonb_build_object('outcome', 'full');
  end if;
  if (select count(*) from private.shared_rack_invitations i
       where i.rack_id = p_rack and i.status = 'pending' and i.expires_at > now()) >= 20 then
    return jsonb_build_object('outcome', 'too_many');
  end if;
  insert into private.shared_rack_invitations (rack_id, invited_user_id, invited_by, visible_from)
  values (p_rack, p_user, uid, greatest(now(), coalesce(v_hold, now()))) returning id into v_id;
  return jsonb_build_object('outcome', 'invited', 'invitation_id', v_id);
end $$;

-- Yes or no to an invitation that was sent to ME. Accepting twice changes nothing the second time; an invitation
-- that was accepted once is spent for good (someone who was removed since does not get back in with it).
create function public.shared_rack_respond_invitation(p_invitation uuid, p_accept boolean) returns jsonb
  language plpgsql volatile security definer set search_path = '' as $$
declare uid uuid := auth.uid(); v_rack uuid; inv private.shared_rack_invitations; r private.shared_racks;
begin
  if uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if p_accept is null then raise exception 'invalid_arguments' using errcode = '22023'; end if;
  perform private.shared_rack_spend(uid);
  select i.rack_id into v_rack from private.shared_rack_invitations i
   where i.id = p_invitation and i.invited_user_id = uid;
  if not found then return jsonb_build_object('outcome', 'not_found'); end if;
  -- the rack first, as every write does: two answers to one invitation take turns here
  select * into r from private.shared_racks x where x.id = v_rack for no key update;
  select * into inv from private.shared_rack_invitations i
   where i.id = p_invitation and i.invited_user_id = uid for update;
  if not found then return jsonb_build_object('outcome', 'not_found'); end if;
  -- held back for the week of quiet: not there yet for the person asked
  if inv.visible_from > now() then return jsonb_build_object('outcome', 'not_found'); end if;
  if inv.status <> 'pending' then
    return jsonb_build_object('outcome', 'already_' || inv.status, 'rack_id',
                              case when inv.status = 'accepted' then inv.rack_id end);
  end if;
  if not p_accept then
    update private.shared_rack_invitations set status = 'declined', responded_at = now() where id = inv.id;
    return jsonb_build_object('outcome', 'declined');
  end if;
  if inv.expires_at <= now() then return jsonb_build_object('outcome', 'expired'); end if;
  if r.archived_at is not null then return jsonb_build_object('outcome', 'archived'); end if;
  if exists (select 1 from private.shared_rack_members m
              where m.rack_id = v_rack and m.user_id = uid and m.status = 'active') then
    update private.shared_rack_invitations set status = 'accepted', responded_at = now() where id = inv.id;
    return jsonb_build_object('outcome', 'accepted', 'rack_id', v_rack);
  end if;
  if (select count(*) from private.shared_rack_members m where m.rack_id = v_rack and m.status = 'active') >= 12 then
    return jsonb_build_object('outcome', 'full');
  end if;
  -- the same cap as on making a rack: nobody is in more than 20 racks that are in use
  if (select count(*) from private.shared_rack_members m
        join private.shared_racks x on x.id = m.rack_id
       where m.user_id = uid and m.status = 'active' and x.archived_at is null) >= 20 then
    return jsonb_build_object('outcome', 'too_many_racks');
  end if;
  -- joined NOW, behind the rack's lock (not when the transaction began): every line of history written before this
  -- one is older, and this person's history starts with the line that says they joined (ADR-010 §6)
  insert into private.shared_rack_members (rack_id, user_id, role, invited_by, joined_at)
  values (v_rack, uid, 'member', inv.invited_by, clock_timestamp())
  on conflict (rack_id, user_id) do update
     set role = 'member', status = 'active', joined_at = excluded.joined_at, ended_at = null, ended_by = null,
         invited_by = excluded.invited_by;
  update private.shared_rack_invitations set status = 'accepted', responded_at = now() where id = inv.id;
  -- (who invited them is not written into the history: a name there could not be taken out again when that
  -- account is deleted, as it has no reference of its own; ADR-010 §15)
  perform private.shared_rack_log(v_rack, 'member_joined', uid, p_subject => uid);
  return jsonb_build_object('outcome', 'accepted', 'rack_id', v_rack);
end $$;

-- An owner takes back an invitation that is still open.
create function public.shared_rack_cancel_invitation(p_invitation uuid) returns jsonb
  language plpgsql volatile security definer set search_path = '' as $$
declare uid uuid := auth.uid(); v_rack uuid; me text; inv private.shared_rack_invitations;
begin
  if uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  perform private.shared_rack_spend(uid);
  select i.rack_id into v_rack from private.shared_rack_invitations i where i.id = p_invitation;
  -- not a member of that rack (or no such invitation): one and the same answer
  me := private.shared_rack_lock(v_rack);
  if me is null then return jsonb_build_object('outcome', 'not_found'); end if;
  if me <> 'owner' then return jsonb_build_object('outcome', 'forbidden'); end if;
  select * into inv from private.shared_rack_invitations i where i.id = p_invitation for update;
  if inv.status <> 'pending' then
    -- an invitation answered before I joined is the rack's past: not found, as for any id (ADR-010 §6)
    if inv.created_at < (select m.joined_at from private.shared_rack_members m
                          where m.rack_id = inv.rack_id and m.user_id = uid) then
      return jsonb_build_object('outcome', 'not_found');
    end if;
    return jsonb_build_object('outcome', 'already_' || inv.status);
  end if;
  update private.shared_rack_invitations set status = 'cancelled', responded_at = now() where id = inv.id;
  return jsonb_build_object('outcome', 'cancelled');
end $$;

-- An owner makes a member an owner, or an owner a member. There is always at least one owner: the last one cannot
-- be made a member (hand the role over first). This is the only way the owner role moves: explicitly.
create function public.shared_rack_set_member_role(p_rack uuid, p_user uuid, p_role text) returns jsonb
  language plpgsql volatile security definer set search_path = '' as $$
declare uid uuid := auth.uid(); me text; v_old text;
begin
  if uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if p_role is null or p_role not in ('owner', 'member') then
    raise exception 'invalid_arguments' using errcode = '22023';
  end if;
  perform private.shared_rack_spend(uid);
  me := private.shared_rack_lock(p_rack);
  if me is null then return jsonb_build_object('outcome', 'not_found'); end if;
  if me <> 'owner' then return jsonb_build_object('outcome', 'forbidden'); end if;
  select m.role into v_old from private.shared_rack_members m
   where m.rack_id = p_rack and m.user_id = p_user and m.status = 'active' for update;
  if not found then return jsonb_build_object('outcome', 'no_such_member'); end if;
  if v_old = p_role then return jsonb_build_object('outcome', 'unchanged'); end if;
  if p_role = 'member'
     and not exists (select 1 from private.shared_rack_members m
                      where m.rack_id = p_rack and m.user_id <> p_user
                        and m.status = 'active' and m.role = 'owner') then
    return jsonb_build_object('outcome', 'last_owner');
  end if;
  update private.shared_rack_members set role = p_role where rack_id = p_rack and user_id = p_user;
  if p_role = 'member' then perform private.shared_rack_cancel_invitations_by(p_rack, p_user); end if;
  perform private.shared_rack_log(p_rack, 'member_role_changed', uid, p_subject => p_user,
    p_detail => jsonb_build_object('from', v_old, 'to', p_role));
  return jsonb_build_object('outcome', 'changed');
end $$;

-- An owner removes someone else. Their access ends with this transaction. THEIR BOTTLES ARE NOT TOUCHED: they stay
-- theirs, in their own household, and stay where they stand in the rack until someone takes them out.
create function public.shared_rack_remove_member(p_rack uuid, p_user uuid) returns jsonb
  language plpgsql volatile security definer set search_path = '' as $$
declare uid uuid := auth.uid(); me text;
begin
  if uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  perform private.shared_rack_spend(uid);
  me := private.shared_rack_lock(p_rack);
  if me is null then return jsonb_build_object('outcome', 'not_found'); end if;
  if me <> 'owner' then return jsonb_build_object('outcome', 'forbidden'); end if;
  if p_user is null or p_user = uid then return jsonb_build_object('outcome', 'invalid'); end if;   -- that is leaving
  if not exists (select 1 from private.shared_rack_members m
                  where m.rack_id = p_rack and m.user_id = p_user and m.status = 'active') then
    return jsonb_build_object('outcome', 'no_such_member');
  end if;
  -- the membership ends first, and the line is written after it: it does not name them (they are no longer in the
  -- rack), also when a legal hold keeps the lines from before as they are (section 3). The members read "a former
  -- member was removed"
  perform private.shared_rack_end_membership(p_rack, p_user, 'removed', uid);
  perform private.shared_rack_log(p_rack, 'member_removed', uid, p_subject => p_user);
  return jsonb_build_object('outcome', 'removed');
end $$;

-- I leave. The last owner cannot: they hand the role over first, or archive the rack. Nothing is transferred by
-- leaving, and my bottles stay mine and stay where they stand (under my name, until they come out). The rack's
-- history forgets me (section 3); the line that says someone left is written after the membership ended, so it never
-- names me (also under a legal hold, which keeps the lines from before as they are).
create function public.shared_rack_leave(p_rack uuid) returns jsonb
  language plpgsql volatile security definer set search_path = '' as $$
declare uid uuid := auth.uid(); me text;
begin
  if uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  perform private.shared_rack_spend(uid);
  me := private.shared_rack_lock(p_rack);
  if me is null then return jsonb_build_object('outcome', 'not_found'); end if;
  if me = 'owner'
     and not exists (select 1 from private.shared_rack_members m
                      where m.rack_id = p_rack and m.user_id <> uid
                        and m.status = 'active' and m.role = 'owner') then
    return jsonb_build_object('outcome', 'last_owner');
  end if;
  perform private.shared_rack_end_membership(p_rack, uid, 'left', uid);
  perform private.shared_rack_log(p_rack, 'member_left', uid, p_subject => uid);
  return jsonb_build_object('outcome', 'left');
end $$;

-- I put a bottle OF MY OWN HOUSEHOLD on a free spot. I am its owner in the rack: there is no argument that says
-- otherwise. A bottle that stood in a private place of mine is taken off it here, in the same transaction (it is
-- one physical act); nothing else about the bottle is written.
create function public.shared_rack_place(
  p_rack uuid, p_bottle uuid, p_row smallint, p_col smallint, p_index smallint
) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare uid uuid := auth.uid(); me text; r private.shared_racks; b public.bottles;
        p private.shared_rack_placements; v_id uuid; v_wine jsonb;
begin
  if uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  perform private.shared_rack_spend(uid);
  me := private.shared_rack_lock(p_rack);
  if me is null then return jsonb_build_object('outcome', 'not_found'); end if;
  select * into r from private.shared_racks x where x.id = p_rack;
  if r.archived_at is not null then return jsonb_build_object('outcome', 'archived'); end if;
  -- the bottle must be one of a household I am in: the same rule as the household's own policies, checked here
  select x.* into b from public.bottles x
   where x.id = p_bottle
     and exists (select 1 from public.household_members hm
                  where hm.household_id = x.household_id and hm.user_id = uid)
     for update;
  if not found then return jsonb_build_object('outcome', 'bottle_not_found'); end if;
  if b.status <> 'in_cellar' then return jsonb_build_object('outcome', 'bottle_unavailable'); end if;
  select * into p from private.shared_rack_placements x where x.bottle_id = b.id;
  if found then
    if p.rack_id = p_rack and (p.loc_row, p.loc_col, p.loc_index) = (p_row, p_col, p_index) then
      return jsonb_build_object('outcome', 'already_there', 'placement_id', p.id);
    end if;
    return jsonb_build_object('outcome', 'already_placed');
  end if;
  if p_row is null or p_col is null or p_index is null or p_row < 1 or p_col < 1 or p_index < 1
     or p_row > r.grid_rows or p_col > r.grid_cols or p_index > r.cell_capacity then
    return jsonb_build_object('outcome', 'out_of_bounds');
  end if;
  -- the switch of 0043 holds here too: a rack made deep while depth was on takes nothing past index 1 once it is off
  if p_index > 1 and not private.depth_placement_enabled() then
    return jsonb_build_object('outcome', 'depth_not_enabled');
  end if;
  if exists (select 1 from private.shared_rack_placements x
              where x.rack_id = p_rack and (x.loc_row, x.loc_col, x.loc_index) = (p_row, p_col, p_index)) then
    return jsonb_build_object('outcome', 'taken');
  end if;
  if b.location_id is not null then
    update public.bottles set location_id = null, loc_row = null, loc_col = null where id = b.id;
  end if;
  v_wine := private.shared_rack_wine(b.id);
  insert into private.shared_rack_placements (rack_id, loc_row, loc_col, loc_index, bottle_id, owner_user_id, owner_name, wine, placed_by)
  values (p_rack, p_row, p_col, p_index, b.id, uid, private.shared_rack_person_name(uid), v_wine,
          private.shared_rack_named(p_rack, uid))
  returning id into v_id;
  perform private.shared_rack_log(p_rack, 'bottle_placed', uid, p_owner => uid,
    p_placement => v_id, p_bottle => b.id, p_wine => v_wine,
    p_to_row => p_row, p_to_col => p_col, p_to_index => p_index);
  return jsonb_build_object('outcome', 'placed', 'placement_id', v_id);
end $$;

-- Any member moves any bottle to a free spot of the same rack (reorganising a physical rack), only while it still
-- stands on the whole spot the caller SAW it on. A repeat of a move that already happened answers 'already_there'.
-- Whose bottle it is does not change, and the bottle's own record is not touched.
create function public.shared_rack_move(
  p_rack uuid, p_placement uuid,
  p_from_row smallint, p_from_col smallint, p_from_index smallint,
  p_to_row smallint, p_to_col smallint, p_to_index smallint
) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare uid uuid := auth.uid(); me text; r private.shared_racks; p private.shared_rack_placements;
begin
  if uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  perform private.shared_rack_spend(uid);
  me := private.shared_rack_lock(p_rack);
  if me is null then return jsonb_build_object('outcome', 'not_found'); end if;
  select * into r from private.shared_racks x where x.id = p_rack;
  if r.archived_at is not null then return jsonb_build_object('outcome', 'archived'); end if;
  select * into p from private.shared_rack_placements x where x.id = p_placement and x.rack_id = p_rack for update;
  if not found then
    -- 'gone' only for a placement the caller's own window of history knows of: never an answer about the time
    -- before they joined
    return jsonb_build_object('outcome', case when exists (
      select 1 from private.shared_rack_events e
        join private.shared_rack_members me on me.rack_id = e.rack_id and me.user_id = uid
       where e.rack_id = p_rack and e.placement_id = p_placement and e.occurred_at >= me.joined_at)
      then 'gone' else 'not_found' end);
  end if;
  if (p.loc_row, p.loc_col, p.loc_index) is not distinct from (p_to_row, p_to_col, p_to_index) then
    return jsonb_build_object('outcome', 'already_there');
  end if;
  if (p.loc_row, p.loc_col, p.loc_index) is distinct from (p_from_row, p_from_col, p_from_index) then
    return jsonb_build_object('outcome', 'stale', 'row', p.loc_row, 'col', p.loc_col, 'index', p.loc_index);
  end if;
  if p_to_row is null or p_to_col is null or p_to_index is null or p_to_row < 1 or p_to_col < 1 or p_to_index < 1
     or p_to_row > r.grid_rows or p_to_col > r.grid_cols or p_to_index > r.cell_capacity then
    return jsonb_build_object('outcome', 'out_of_bounds');
  end if;
  -- with depth switched off nothing moves TO an index past 1; out of one (to index 1, or out of the rack) always goes
  if p_to_index > 1 and not private.depth_placement_enabled() then
    return jsonb_build_object('outcome', 'depth_not_enabled');
  end if;
  if exists (select 1 from private.shared_rack_placements x
              where x.rack_id = p_rack and (x.loc_row, x.loc_col, x.loc_index) = (p_to_row, p_to_col, p_to_index)) then
    return jsonb_build_object('outcome', 'taken');
  end if;
  update private.shared_rack_placements
     set loc_row = p_to_row, loc_col = p_to_col, loc_index = p_to_index, moved_at = clock_timestamp()
   where id = p.id;
  perform private.shared_rack_log(p_rack, 'bottle_moved', uid,
    p_owner => p.owner_user_id, p_owner_name => p.owner_name,
    p_placement => p.id, p_bottle => p.bottle_id, p_wine => coalesce(private.shared_rack_wine(p.bottle_id), p.wine),
    p_from_row => p.loc_row, p_from_col => p.loc_col, p_from_index => p.loc_index,
    p_to_row => p_to_row, p_to_col => p_to_col, p_to_index => p_to_index);
  return jsonb_build_object('outcome', 'moved');
end $$;

-- "I took this bottle out of the rack", only while it still stands where the caller saw it. WHO MAY (owner decision
-- 2026-12-06, ADR-010 §4): the bottle's owner in the rack, or an owner (manager) of the rack. A plain member may take
-- out only their own bottles: anyone else's answers 'forbidden' and changes nothing. A non-member is answered
-- 'not_found', exactly as for an id that does not exist. The placement ends and the history names the taker and the
-- owner.
-- IT IS NOT "CONSUMED": the bottle's own record (status, household, everything private) is not touched at all. It
-- shows in its owner's cellar without a place, and what became of it is for the owner to say, in their own cellar.
-- Works in an archived rack too: bottles must always be able to come out (and the last one out SETTLES it, section 8).
create function public.shared_rack_take_out(
  p_rack uuid, p_placement uuid, p_from_row smallint, p_from_col smallint, p_from_index smallint
) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare uid uuid := auth.uid(); me text; p private.shared_rack_placements;
begin
  if uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  perform private.shared_rack_spend(uid);
  me := private.shared_rack_lock(p_rack);
  if me is null then return jsonb_build_object('outcome', 'not_found'); end if;
  select * into p from private.shared_rack_placements x where x.id = p_placement and x.rack_id = p_rack for update;
  if not found then
    -- 'gone' only for a placement the caller's own window of history knows of: never an answer about the time
    -- before they joined
    return jsonb_build_object('outcome', case when exists (
      select 1 from private.shared_rack_events e
        join private.shared_rack_members me on me.rack_id = e.rack_id and me.user_id = uid
       where e.rack_id = p_rack and e.placement_id = p_placement and e.occurred_at >= me.joined_at)
      then 'gone' else 'not_found' end);
  end if;
  if me <> 'owner' and p.owner_user_id is distinct from uid then
    return jsonb_build_object('outcome', 'forbidden');
  end if;
  if (p.loc_row, p.loc_col, p.loc_index) is distinct from (p_from_row, p_from_col, p_from_index) then
    return jsonb_build_object('outcome', 'stale', 'row', p.loc_row, 'col', p.loc_col, 'index', p.loc_index);
  end if;
  delete from private.shared_rack_placements where id = p.id;
  -- the last bottle out of an archived rack settles it (behind the rack's lock: nothing goes in meanwhile)
  update private.shared_racks set settled_at = clock_timestamp()
   where id = p_rack and archived_at is not null and settled_at is null
     and not exists (select 1 from private.shared_rack_placements x where x.rack_id = p_rack);
  perform private.shared_rack_log(p_rack, 'bottle_taken_out', uid,
    p_owner => p.owner_user_id, p_owner_name => p.owner_name,
    p_placement => p.id, p_bottle => p.bottle_id, p_wine => coalesce(private.shared_rack_wine(p.bottle_id), p.wine),
    p_from_row => p.loc_row, p_from_col => p.loc_col, p_from_index => p.loc_index);
  perform private.shared_rack_unlink(p_rack, p.id);
  return jsonb_build_object('outcome', 'taken_out');
end $$;

-- The owner's side: "my bottle is no longer in that rack". Allowed to the members of the BOTTLE'S HOUSEHOLD,
-- whether or not they are (still) a member of the rack: so leaving a rack, or being removed from it, never leaves
-- someone unable to get their own bottle's record back. It says nothing about the rack and needs no access to it.
-- As with the trigger on bottles: who did it is named in the rack's history only when they are in the rack.
create function public.shared_rack_withdraw_bottle(p_bottle uuid) returns jsonb
  language plpgsql volatile security definer set search_path = '' as $$
declare uid uuid := auth.uid(); p private.shared_rack_placements; v_known boolean;
begin
  if uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  perform private.shared_rack_spend(uid);
  if not exists (select 1 from public.bottles b
                  join public.household_members hm on hm.household_id = b.household_id and hm.user_id = uid
                 where b.id = p_bottle) then
    return jsonb_build_object('outcome', 'not_found');
  end if;
  delete from private.shared_rack_placements x where x.bottle_id = p_bottle returning * into p;
  if not found then return jsonb_build_object('outcome', 'not_placed'); end if;
  v_known := private.shared_rack_is_member(p.rack_id, uid);
  perform private.shared_rack_log(p.rack_id, 'bottle_withdrawn', case when v_known then uid end,
    p_owner => p.owner_user_id, p_owner_name => p.owner_name,
    p_placement => p.id, p_bottle => p.bottle_id, p_wine => coalesce(private.shared_rack_wine(p.bottle_id), p.wine),
    p_from_row => p.loc_row, p_from_col => p.loc_col, p_from_index => p.loc_index,
    p_detail => case when v_known then null else jsonb_build_object('by', 'owners_household') end);
  perform private.shared_rack_unlink(p.rack_id, p.id);
  return jsonb_build_object('outcome', 'withdrawn');
end $$;

-- ---- 7. Who may call what -------------------------------------------------------------------------------------------
-- Signed-in people only: not anon, and not the service role either (it has no person to act as: every function
-- here would refuse it anyway).
revoke all on function
  public.shared_racks(uuid, boolean), public.shared_rack_members(uuid), public.shared_rack_bottles(uuid, uuid),
  public.shared_rack_events(uuid, uuid, int, uuid, uuid, uuid, uuid), public.shared_rack_invitations(uuid),
  public.my_shared_rack_invitations(), public.my_shared_rack_bottles(), public.my_shared_rack_export(),
  public.my_shared_rack_history(uuid, int),
  public.shared_rack_create(text, public.location_kind, text, text, smallint, smallint, smallint, jsonb),
  public.shared_rack_rename(uuid, text),
  public.shared_rack_save_layout(uuid, public.location_kind, text, text, smallint, smallint, smallint, jsonb, bigint),
  public.shared_rack_set_archived(uuid, boolean), public.shared_rack_invite(uuid, uuid),
  public.shared_rack_respond_invitation(uuid, boolean), public.shared_rack_cancel_invitation(uuid),
  public.shared_rack_set_member_role(uuid, uuid, text), public.shared_rack_remove_member(uuid, uuid),
  public.shared_rack_leave(uuid), public.shared_rack_place(uuid, uuid, smallint, smallint, smallint),
  public.shared_rack_move(uuid, uuid, smallint, smallint, smallint, smallint, smallint, smallint),
  public.shared_rack_take_out(uuid, uuid, smallint, smallint, smallint), public.shared_rack_withdraw_bottle(uuid)
  from public, anon, authenticated, service_role;
grant execute on function
  public.shared_racks(uuid, boolean), public.shared_rack_members(uuid), public.shared_rack_bottles(uuid, uuid),
  public.shared_rack_events(uuid, uuid, int, uuid, uuid, uuid, uuid), public.shared_rack_invitations(uuid),
  public.my_shared_rack_invitations(), public.my_shared_rack_bottles(), public.my_shared_rack_export(),
  public.my_shared_rack_history(uuid, int),
  public.shared_rack_create(text, public.location_kind, text, text, smallint, smallint, smallint, jsonb),
  public.shared_rack_rename(uuid, text),
  public.shared_rack_save_layout(uuid, public.location_kind, text, text, smallint, smallint, smallint, jsonb, bigint),
  public.shared_rack_set_archived(uuid, boolean), public.shared_rack_invite(uuid, uuid),
  public.shared_rack_respond_invitation(uuid, boolean), public.shared_rack_cancel_invitation(uuid),
  public.shared_rack_set_member_role(uuid, uuid, text), public.shared_rack_remove_member(uuid, uuid),
  public.shared_rack_leave(uuid), public.shared_rack_place(uuid, uuid, smallint, smallint, smallint),
  public.shared_rack_move(uuid, uuid, smallint, smallint, smallint, smallint, smallint, smallint),
  public.shared_rack_take_out(uuid, uuid, smallint, smallint, smallint), public.shared_rack_withdraw_bottle(uuid)
  to authenticated;

-- ---- 8. Privacy: the requests register, an operator's removal, and the retention -----------------------------------------
-- All private: no API role can call them. The requests are handled in the admin portal (System › Privacy), which
-- calls the public.admin_shared_rack_* wrappers below with the service role and the admin's own account id; the
-- private functions are the break-glass path from the SQL editor (the runbook says when). The retention is run hourly
-- by pg_cron. The runbook: docs/sprints/smart-cellar-3d/SHARED-RACKS-PRIVACY-ASSESSMENT.md.
--
-- TWO KINDS OF DATA, two clocks (owner decisions 2026-12-06, ADR-010 §15):
--   (i)  OPERATIONAL LOCATION DATA: a placement (whose bottle stands where, the owner's name while it stands, and the
--        placement id on the lines of that stay). Kept exactly as long as the bottle stands there: it IS the present
--        state of a physical rack. Never released by the retention; it goes when the bottle comes out (by its
--        household, an owner of the rack, or at home).
--   (ii) HISTORICAL PERSONAL DATA: the lines of history, ended memberships, invitations, the recent counts of what
--        someone did (private.rate_events). Each has its clock below, and a person's departure, an account's
--        deletion and a granted request clear it earlier; a legal hold (section 2) keeps it until the request closes.
-- A person's own cellar (public.bottles, their notes, photos, purchases, their wine history) is never read for a
-- change and never written by anything in this section.

-- THE RIGHTS, EACH ON ITS OWN (none of them ends a membership; leaving is the person's own choice, and the app tells
-- them before what leaving does):
--   access, portability  the person's OWN export (public.my_shared_rack_export and _history: all of it, always).
--                        No admin handles it. They are a legal hold while open or granted, within its bound;
--   rectification        a person's name is their profile's; this brings every snapshot of it in their racks up to
--                        date (private.shared_rack_resync_names: history and placements). No legal hold;
--   erasure              the lines of the rack(s) up to the moment it is granted (the cutoff) stop saying who they
--                        were, as if they had left; who put a bottle there is cleared too. They stay a member, and
--                        what they do from then on is named again (it is the shared rack working);
--   objection (upheld)   the same, AND while it stays granted no new line names them either (private.shared_rack_named):
--                        the cost, said in the notice, is that their own export has no lines of that rack from then on
--                        and the other members can no longer tell what they did there;
--   restriction          while granted the other members are not told who they were in the history, nor who put a
--                        bottle there, and those lines say when only to the minute (section 5); nothing stored
--                        changes, closing the request undoes it. A bottle of theirs that stands stays theirs on the
--                        rack: the members must know whose it is (ADR-010 §15).
-- What a GRANTED erasure or objection may clear is proved by the history's own trigger from this register
-- (private.shared_rack_may_forget): the request, its scope and its cutoff. No setting, no flag. The register keeps its
-- own rules (section 2), so a row cannot be made 'granted' or given a cutoff by hand.
--
-- STATES: open -> granted | refused (decide); granted -> closed (close). Each is idempotent: a second call answers
-- 'already_<status>' and changes nothing. A request is answered within a month of receipt (due_at), or by its
-- extension (extended_to); the operator views count the ones past due. Closed and refused requests are deleted 24
-- months later by the retention. The admin portal: open -> verify identity -> (extend) -> decide -> close.

-- Every rack a person has a membership row in, locked in the order of every write (the rack first): a departure or a
-- retention step behind one of these locks either committed before (and is in what the answer covers, or not) or
-- waits and then sees the request.
create function private.shared_rack_lock_racks_of(p_user uuid) returns void
  language sql volatile security definer set search_path = '' as $$
  select 1 from private.shared_racks r
   where r.id in (select m.rack_id from private.shared_rack_members m where m.user_id = p_user)
   order by r.id
     for no key update
$$;

-- `p_by` (here and in verifying) is the admin's account id: the portal always passes it; recorded, not enforced
-- (whether a second admin must take the next step is an owner decision, ADR-010 §15.5).
create function private.shared_rack_request_open(
  p_user uuid, p_kind text, p_rack uuid default null, p_received_at timestamptz default now(), p_by uuid default null
) returns uuid language plpgsql volatile security definer set search_path = '' as $$
declare v uuid;
begin
  if p_user is null or p_kind is null or p_received_at is null or p_received_at > now()
     or p_received_at < now() - interval '3 months' then
    raise exception 'invalid_arguments' using errcode = '22023';
  end if;
  perform private.shared_rack_lock_racks_of(p_user);
  insert into private.shared_rack_privacy_requests (user_id, rack_id, kind, received_at, due_at, opened_by)
  values (p_user, p_rack, p_kind, p_received_at, p_received_at + interval '1 month', p_by)
  returning id into v;
  return v;
end $$;

-- The identity of the person was verified (outside the database, by the admin): recorded once, while open.
create function private.shared_rack_request_verify(p_request uuid, p_by uuid default null) returns jsonb
  language plpgsql volatile security definer set search_path = '' as $$
declare q private.shared_rack_privacy_requests;
begin
  select * into q from private.shared_rack_privacy_requests where id = p_request for update;
  if not found then return jsonb_build_object('outcome', 'not_found'); end if;
  if q.status <> 'open' then return jsonb_build_object('outcome', 'already_' || q.status); end if;
  if q.identity_verified_at is not null then return jsonb_build_object('outcome', 'already_verified'); end if;
  update private.shared_rack_privacy_requests set identity_verified_at = now(), verified_by = p_by where id = q.id;
  return jsonb_build_object('outcome', 'verified');
end $$;

-- The deadline extended (art. 12(3) GDPR): once, while open and within the first month (never after the deadline:
-- 'too_late'), by one or two months, for a reason from the list.
create function private.shared_rack_request_extend(p_request uuid, p_reason text, p_months int) returns jsonb
  language plpgsql volatile security definer set search_path = '' as $$
declare q private.shared_rack_privacy_requests;
begin
  if p_reason is null or p_reason not in ('complexity', 'number_of_requests') or p_months is null
     or p_months not in (1, 2) then
    return jsonb_build_object('outcome', 'invalid');
  end if;
  select * into q from private.shared_rack_privacy_requests where id = p_request for update;
  if not found then return jsonb_build_object('outcome', 'not_found'); end if;
  if q.status <> 'open' then return jsonb_build_object('outcome', 'already_' || q.status); end if;
  if q.extended_to is not null then return jsonb_build_object('outcome', 'already_extended'); end if;
  if now() > q.due_at then return jsonb_build_object('outcome', 'too_late'); end if;
  update private.shared_rack_privacy_requests
     set extended_to = q.due_at + make_interval(months => p_months), extension_reason = p_reason
   where id = q.id;
  return jsonb_build_object('outcome', 'extended');
end $$;

-- RECTIFICATION: every name of this person that their racks keep (the history's snapshots next to a reference that
-- still points at them, and the owner's name on their standing bottles) becomes what they are called now. Allowed by
-- the history's trigger only to exactly that (section 2, 1b). Also usable on its own by an operator.
create function private.shared_rack_resync_names(p_user uuid, p_rack uuid default null) returns jsonb
  language plpgsql volatile security definer set search_path = '' as $$
declare v text := private.shared_rack_person_name(p_user); n_lines int := 0; n_pl int := 0;
begin
  if p_user is null then raise exception 'invalid_arguments' using errcode = '22023'; end if;
  if v is not null then
    -- the racks first, as every write (top of this file); then the lines, then the placements
    perform 1 from private.shared_racks r
     where (p_rack is null or r.id = p_rack)
       and (exists (select 1 from private.shared_rack_members m
                     where m.rack_id = r.id and m.user_id = p_user and m.status = 'active')
            or exists (select 1 from private.shared_rack_placements x
                        where x.rack_id = r.id and x.owner_user_id = p_user))
     order by r.id
       for no key update;
    update private.shared_rack_events e
       set actor_name = case when e.actor_id = p_user then v else e.actor_name end,
           owner_name = case when e.owner_id = p_user then v else e.owner_name end,
           subject_name = case when e.subject_id = p_user then v else e.subject_name end
     where (p_rack is null or e.rack_id = p_rack)
       and ((e.actor_id = p_user and e.actor_name is distinct from v)
            or (e.owner_id = p_user and e.owner_name is distinct from v)
            or (e.subject_id = p_user and e.subject_name is distinct from v));
    get diagnostics n_lines = row_count;
    update private.shared_rack_placements x set owner_name = v
     where x.owner_user_id = p_user and (p_rack is null or x.rack_id = p_rack) and x.owner_name is distinct from v;
    get diagnostics n_pl = row_count;
  end if;
  return jsonb_build_object('history_lines', n_lines, 'placements', n_pl);
end $$;

-- ERASURE / UPHELD OBJECTION: their lines up to now stop saying who they were. Only for a GRANTED erasure or
-- objection whose cutoff is not set yet (it is set once, here, from the clock: a second call changes nothing and says
-- so). In the order of every write (top of this file): the racks they are in (FOR NO KEY UPDATE: no rack call runs
-- there meanwhile), then the placements (a bottle opened at home holds its placement and then asks for member rows),
-- then their member rows FOR UPDATE (a line from the owner's side that names them holds that row FOR SHARE: it commits
-- first and is cleared below, or it waits and then sees the granted request), then the cutoff from the clock, then
-- the lines: who, the bottle's id on the lines about their bottles, and the placement on the lines of a stay of theirs
-- that is over (private.shared_rack_unlink).
create function private.shared_rack_forget_person(p_request uuid) returns jsonb
  language plpgsql volatile security definer set search_path = '' as $$
declare q private.shared_rack_privacy_requests; v_cut timestamptz; n_lines int; n_pl int; v_rack uuid;
begin
  select * into q from private.shared_rack_privacy_requests where id = p_request for update;
  if not found or q.status <> 'granted' or q.kind not in ('erasure', 'objection') or q.cutoff is not null then
    return jsonb_build_object('outcome', 'not_applicable');
  end if;
  perform 1 from private.shared_racks r
   where r.id in (select m.rack_id from private.shared_rack_members m
                   where m.user_id = q.user_id and m.status = 'active' and (q.rack_id is null or m.rack_id = q.rack_id))
   order by r.id
     for no key update;
  update private.shared_rack_placements x set placed_by = null
   where x.placed_by = q.user_id and (q.rack_id is null or x.rack_id = q.rack_id);
  get diagnostics n_pl = row_count;
  perform 1 from private.shared_rack_members m
   where m.user_id = q.user_id and m.status = 'active' and (q.rack_id is null or m.rack_id = q.rack_id)
   order by m.rack_id
     for update;
  update private.shared_rack_privacy_requests set cutoff = clock_timestamp() where id = q.id
  returning cutoff into v_cut;
  update private.shared_rack_events e
     set actor_id = case when e.actor_id = q.user_id then null else e.actor_id end,
         actor_name = case when e.actor_id = q.user_id then null else e.actor_name end,
         owner_id = case when e.owner_id = q.user_id then null else e.owner_id end,
         owner_name = case when e.owner_id = q.user_id then null else e.owner_name end,
         subject_id = case when e.subject_id = q.user_id then null else e.subject_id end,
         subject_name = case when e.subject_id = q.user_id then null else e.subject_name end,
         bottle_id = case when e.owner_id = q.user_id then null else e.bottle_id end
   where q.user_id in (e.actor_id, e.owner_id, e.subject_id)
     and (q.rack_id is null or e.rack_id = q.rack_id) and e.occurred_at <= v_cut;
  get diagnostics n_lines = row_count;
  for v_rack in select r.id from private.shared_racks r where q.rack_id is null or r.id = q.rack_id loop
    perform private.shared_rack_unlink(v_rack);
  end loop;
  -- who removed or invited someone else: cleared where it is them
  update private.shared_rack_members m
     set ended_by = case when m.ended_by = q.user_id then null else m.ended_by end,
         invited_by = case when m.invited_by = q.user_id then null else m.invited_by end
   where m.user_id <> q.user_id and q.user_id in (m.ended_by, m.invited_by)
     and (q.rack_id is null or m.rack_id = q.rack_id);
  return jsonb_build_object('history_lines', n_lines, 'placements', n_pl);
end $$;

-- Deciding a request. `p_by` is the admin's account id: the register refuses a decision without it (section 2), also
-- on the break-glass path, where it is the operator's own account id. A granted access or portability request is
-- answered by the person's own export (public.my_shared_rack_export and _history), never through here.
create function private.shared_rack_request_decide(p_request uuid, p_grant boolean, p_by uuid default null)
  returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare q private.shared_rack_privacy_requests; v jsonb := '{}';
begin
  if p_request is null or p_grant is null then raise exception 'invalid_arguments' using errcode = '22023'; end if;
  -- who decides is recorded (the register's guard refuses a decision without it): on the break-glass path, pass your
  -- own admin account's id
  if p_by is null then raise exception 'admin_required' using errcode = '22023'; end if;
  select * into q from private.shared_rack_privacy_requests where id = p_request;
  if not found then return jsonb_build_object('outcome', 'not_found'); end if;
  -- the racks first (the order of every write, as in closing), then the request
  perform private.shared_rack_lock_racks_of(q.user_id);
  select * into q from private.shared_rack_privacy_requests where id = p_request for update;
  if not found then return jsonb_build_object('outcome', 'not_found'); end if;
  if q.status <> 'open' then return jsonb_build_object('outcome', 'already_' || q.status); end if;
  -- no right is granted on someone's word alone: the identity is verified first (the guard refuses it too)
  if p_grant and q.identity_verified_at is null then return jsonb_build_object('outcome', 'not_verified'); end if;
  if not p_grant then
    update private.shared_rack_privacy_requests set status = 'refused', decided_at = now(), decided_by = p_by
     where id = q.id;
    -- a refused access or portability request ends its hold like closing does: what was held is
    -- applied now (nothing, while another such request still holds)
    perform private.shared_rack_sweep_person(q.user_id);
    return jsonb_build_object('outcome', 'refused');
  end if;
  update private.shared_rack_privacy_requests set status = 'granted', decided_at = now(), decided_by = p_by
   where id = q.id;
  if q.kind = 'rectification' then
    v := private.shared_rack_resync_names(q.user_id, q.rack_id);   -- (a rectification holds nothing, section 2)
  elsif q.kind in ('erasure', 'objection') then
    v := private.shared_rack_forget_person(q.id);
  end if;                                        -- restriction: its effect is in the reading (section 5)
  return v || jsonb_build_object('outcome', 'granted');
end $$;

-- What a person no longer in a rack is still kept with there, cleared in every rack where that is so
-- (private.shared_rack_depart), behind each rack's lock in the order of every write. Nothing while they are under a
-- legal hold. Returns how many lines of history it changed.
create function private.shared_rack_sweep_person(p_user uuid) returns int
  language plpgsql volatile security definer set search_path = '' as $$
declare v_rack uuid; n int := 0;
begin
  if p_user is null or private.shared_rack_held(p_user) then return 0; end if;
  for v_rack in
    select x.rack_id from (
      select m.rack_id from private.shared_rack_members m where m.user_id = p_user and m.status <> 'active'
      union select m.rack_id from private.shared_rack_members m where p_user in (m.ended_by, m.invited_by)
      union select e.rack_id from private.shared_rack_events e where p_user in (e.actor_id, e.owner_id, e.subject_id)
      union select i.rack_id from private.shared_rack_invitations i
             where i.invited_by = p_user or (i.invited_user_id = p_user and i.status = 'accepted')
      union select p.rack_id from private.shared_rack_placements p where p.placed_by = p_user) x
     where not private.shared_rack_is_member(x.rack_id, p_user)
     order by x.rack_id
  loop
    perform 1 from private.shared_racks r where r.id = v_rack for no key update;
    n := n + private.shared_rack_depart(v_rack, p_user);
  end loop;
  return n;
end $$;

-- Closing a granted request: it is answered. A granted objection or restriction stops having its effect from here
-- (an objection withdrawn, a restriction lifted); what an erasure or objection cleared stays cleared. Closing the last
-- access or portability request of a person ends their legal hold, and what was held is applied in
-- this same transaction: every rack they are no longer in forgets them now (private.shared_rack_sweep_person).
create function private.shared_rack_request_close(p_request uuid, p_by uuid default null) returns jsonb
  language plpgsql volatile security definer set search_path = '' as $$
declare q private.shared_rack_privacy_requests;
begin
  if p_request is null then raise exception 'invalid_arguments' using errcode = '22023'; end if;
  -- who closes is recorded (only the retention's expiry closes by nobody): pass your own admin account's id
  if p_by is null then raise exception 'admin_required' using errcode = '22023'; end if;
  select * into q from private.shared_rack_privacy_requests where id = p_request;
  if not found then return jsonb_build_object('outcome', 'not_found'); end if;
  -- the racks first (the order of every write), then the request
  perform private.shared_rack_lock_racks_of(q.user_id);
  select * into q from private.shared_rack_privacy_requests where id = p_request for update;
  if not found then return jsonb_build_object('outcome', 'not_found'); end if;
  if q.status = 'open' then return jsonb_build_object('outcome', 'not_decided'); end if;
  if q.status <> 'granted' then return jsonb_build_object('outcome', 'already_' || q.status); end if;
  update private.shared_rack_privacy_requests set status = 'closed', closed_at = now(), closed_by = p_by
   where id = q.id;
  perform private.shared_rack_sweep_person(q.user_id);
  return jsonb_build_object('outcome', 'closed');
end $$;

-- AN OPERATOR'S REMOVAL. NOT the answer to an erasure or objection (those keep the membership, above). For when the
-- person asks to be taken out of a rack and cannot do it themselves, or when it is necessary (e.g. abuse, decided
-- by the operator on the facts). The admin portal's System › Privacy (public.admin_shared_rack_remove_person), or on
-- the break-glass path:
--   select private.shared_rack_remove_person('<user id>');               -- every rack they are in
--   select private.shared_rack_remove_person('<user id>', '<rack id>');  -- one rack
-- To the other members it reads as an ordinary departure ("a former member left"), behind the rack's lock: the
-- membership ends and the rack forgets them (section 3). Their bottles are not touched and keep standing where they
-- stand, under their name, until they withdraw them or an owner of the rack takes them out (the person is told so).
-- When they were the last owner, the rack is archived first, as by them (the line then says "a former member
-- archived the rack"): nobody is made owner behind anyone's back. Full erasure of everything is the deletion of the
-- account.
create function private.shared_rack_remove_person(p_user uuid, p_rack uuid default null) returns jsonb
  language plpgsql volatile security definer set search_path = '' as $$
declare v_rack uuid; v_role text; v_archived boolean; n int := 0; a int := 0;
begin
  if p_user is null then raise exception 'invalid_arguments' using errcode = '22023'; end if;
  for v_rack in select m.rack_id from private.shared_rack_members m
                 where m.user_id = p_user and m.status = 'active' and (p_rack is null or m.rack_id = p_rack)
                 order by m.rack_id
  loop
    perform 1 from private.shared_racks x where x.id = v_rack for no key update;
    select m.role into v_role from private.shared_rack_members m
     where m.rack_id = v_rack and m.user_id = p_user and m.status = 'active' for update;
    continue when not found;                       -- they left while this waited
    v_archived := false;
    if v_role = 'owner'
       and not exists (select 1 from private.shared_rack_members m
                        where m.rack_id = v_rack and m.user_id <> p_user and m.status = 'active' and m.role = 'owner') then
      update private.shared_racks
         set archived_at = now(),
             settled_at = case when not exists (select 1 from private.shared_rack_placements p
                                                 where p.rack_id = v_rack) then clock_timestamp() end
       where id = v_rack and archived_at is null;
      if found then
        update private.shared_rack_invitations set status = 'cancelled', responded_at = now()
         where rack_id = v_rack and status = 'pending';
        v_archived := true;
        a := a + 1;
      end if;
    end if;
    perform private.shared_rack_end_membership(v_rack, p_user, 'removed', null);
    -- written after the membership ended, as a leave is: they are not named (section 3)
    if v_archived then
      perform private.shared_rack_log(v_rack, 'rack_archived', p_user);
    end if;
    perform private.shared_rack_log(v_rack, 'member_left', p_user, p_subject => p_user);
    n := n + 1;
  end loop;
  return jsonb_build_object('racks_left', n, 'racks_archived', a);
end $$;

-- THE RETENTION (owner decisions 2026-12-06, ADR-010 §15; the periods are product proposals, to be confirmed). Every
-- step is bounded (`p_batch` rows, 100 racks, 500 departures) and idempotent: a second run finds nothing more to do,
-- and a run cut short is finished by the next. Returns the counts, and writes them (only them) to
-- private.shared_rack_retention_runs. NOTHING of a person under a legal hold (section 2) is deleted, aged or cleared.
-- It runs hourly ('29 * * * *'), so one step handles at most 24 x p_batch rows a day (120,000 at the default), the
-- sweep 12,000 person-rack pairs and the purge 2,400 racks (ADR-010 §15.3).
--   (h) THE HOLD'S BOUND: a granted access or portability request 30 days after its decision is closed by the system
--       ('expired', private.shared_rack_hold_ends), so what it held is applied by the sweep in the same run;
--   (s) THE SWEEP: for everyone the rack still keeps something of while they are not in it (a line that names them,
--       their ended membership row not yet cut to its days, an invitation they accepted or that names them as its
--       sender, who put a bottle there), what their departure clears is cleared now (private.shared_rack_depart): so
--       whatever was held, raced or missed is cleared by the next run; lines whose owner is no longer named lose the
--       bottle's id; the lines of a stay that is over lose its placement when its owner is no longer named or its
--       newest line is past 36 months (private.shared_rack_unlink). Counted in history_lines;
--   (a) an invitation that is no longer open goes 30 days after it was answered or cancelled, an expired one 30 days
--       after its date (the week of quiet after a no needs 7);
--   (b) a membership that ended goes 12 months after it ended;
--   (c) a line of history older than 36 months, IN EVERY RACK, stops saying who (actor, owner, subject: ids and
--       names), which bottle (bottle_id), and the minute (occurred_at becomes the start of its day, UTC, which only
--       ever moves it earlier, so it can leave a member's window and never enter one), and a rack_created /
--       rack_renamed line drops the rack names it carried. What stays: what happened, the day, the wine as its label
--       read, the spots, and, while the bottle still stands, its placement id (operational, section 8 (i));
--   (d) SETTLING: an archived rack without a bottle that is not yet settled is settled now (its last bottle left from
--       its household's side, which never takes the rack's lock: section 4). Never earlier than the moment it emptied;
--   (e) a rack SETTLED more than 24 months ago (archived, empty) goes whole: its history, invitations, members and the
--       rack itself. An archived rack with a bottle still in it is NEVER deleted, and its bottles are never released
--       by this: that is for the bottle's household (withdraw) or an owner of the rack (take out);
--   (f) a privacy request goes 24 months after it was closed or refused; a run's counts go after 90 days;
--   (g) the counts of what someone did in shared racks (private.rate_events, the buckets 'shared_rack_*') go after
--       24 hours: the longest window they limit is one hour. Other features' buckets are not touched here.
-- public.bottles is never read for a change and never written.
create function private.shared_rack_retention(p_batch int default 5000) returns jsonb
  language plpgsql volatile security definer set search_path = '' as $$
declare v_batch int := least(greatest(coalesce(p_batch, 5000), 1), 50000);
        n_inv int; n_mem int; n_lines int; n_swept int := 0; n_settled int; n_racks int := 0; n_req int;
        n_closed int; v_rack uuid; v_user uuid; v_n int;
begin
  -- (h) the hold's bound: a granted access or portability request whose 30 days have passed is closed by the system
  -- (closed_by NULL, closed_reason 'expired'; the register allows exactly that, from the row itself, section 2).
  -- Its person is then no longer held, so the sweep below applies what was held, in this same run.
  with expired as (
    update private.shared_rack_privacy_requests q
       set status = 'closed', closed_by = null, closed_reason = 'expired'
     where q.id in (select x.id from private.shared_rack_privacy_requests x
                     where x.status = 'granted' and x.kind in ('access', 'portability')
                       and private.shared_rack_hold_ends(x.kind, x.status, x.due_at, x.extended_to, x.decided_at)
                           <= now()
                     limit v_batch for update skip locked)
    returning 1)
  select count(*) into n_closed from expired;

  -- (s) the sweep
  for v_rack, v_user in
    select x.rack_id, x.user_id from (
      select e.rack_id, u.user_id from private.shared_rack_events e
       cross join lateral (values (e.actor_id), (e.owner_id), (e.subject_id)) u(user_id)
       where u.user_id is not null
      union select m.rack_id, m.user_id from private.shared_rack_members m
       where m.status <> 'active'
         and (m.ended_by is not null or m.invited_by is not null
              or m.joined_at <> date_trunc('day', m.joined_at, 'UTC') or m.ended_at <> date_trunc('day', m.ended_at, 'UTC'))
      union select m.rack_id, m.ended_by from private.shared_rack_members m where m.ended_by is not null
      union select m.rack_id, m.invited_by from private.shared_rack_members m where m.invited_by is not null
      union select i.rack_id, i.invited_user_id from private.shared_rack_invitations i
       where i.status = 'accepted'
      union select i.rack_id, i.invited_by from private.shared_rack_invitations i
       where i.invited_by is not null and not (i.status = 'declined' and i.responded_at > now() - interval '7 days')
      union select p.rack_id, p.placed_by from private.shared_rack_placements p where p.placed_by is not null) x
     where not private.shared_rack_is_member(x.rack_id, x.user_id) and not private.shared_rack_held(x.user_id)
     order by x.rack_id, x.user_id
     limit 500
  loop
    perform 1 from private.shared_racks r where r.id = v_rack for no key update skip locked;
    continue when not found;                       -- a write is running there: the next run
    v_n := private.shared_rack_depart(v_rack, v_user);
    n_swept := n_swept + v_n;
  end loop;
  -- a line whose owner it no longer names does not keep the bottle's id (an account's deletion clears the owner
  -- through the foreign key, without coming through here), nor one whose owner is no longer an active member of the
  -- rack (a departure under a hold keeps the reference, not the bottle's id: section 3, private.shared_rack_depart)
  with cleared as (
    update private.shared_rack_events e set bottle_id = null
     where e.seq in (select x.seq from private.shared_rack_events x
                      where x.bottle_id is not null
                        and (x.owner_id is null
                             or not exists (select 1 from private.shared_rack_members m
                                             where m.rack_id = x.rack_id and m.user_id = x.owner_id
                                               and m.status = 'active'))
                      limit v_batch)
    returning 1)
  select n_swept + count(*) into n_swept from cleared;
  n_swept := n_swept + private.shared_rack_unlink(null);

  -- (an invitation is the invited person's row, with the inviter's reference on it: a hold of the invited person
  -- keeps the row and nothing of an inviter who is not held; a hold of the inviter keeps nothing of it)
  with gone as (
    delete from private.shared_rack_invitations i
     where i.id in (select x.id from private.shared_rack_invitations x
                     where ((x.status <> 'pending' and x.responded_at < now() - interval '30 days')
                            or (x.status = 'pending' and x.expires_at < now() - interval '30 days'))
                       and not private.shared_rack_held(x.invited_user_id)
                     limit v_batch for update skip locked)
    returning 1)
  select count(*) into n_inv from gone;
  update private.shared_rack_invitations i set invited_by = null
   where i.id in (select x.id from private.shared_rack_invitations x
                   where ((x.status <> 'pending' and x.responded_at < now() - interval '30 days')
                          or (x.status = 'pending' and x.expires_at < now() - interval '30 days'))
                     and x.invited_by is not null and not private.shared_rack_held(x.invited_by)
                   limit v_batch for update skip locked);

  with gone as (
    delete from private.shared_rack_members m
     where (m.rack_id, m.user_id) in (select x.rack_id, x.user_id from private.shared_rack_members x
                                       where x.status <> 'active' and x.ended_at < now() - interval '12 months'
                                         and not private.shared_rack_held(x.user_id)
                                       limit v_batch for update skip locked)
    returning 1)
  select count(*) into n_mem from gone;

  -- (reference by reference: a person under a legal hold keeps THEIR reference, name and, while they are named, the
  -- line's minute, which is in their answer; everyone else on the same line is forgotten all the same, and the
  -- bottle's id and the rack's names, in no one's answer, go. A line holding nothing more to change is not chosen
  -- again, so held lines never fill a batch.)
  with cand as (
    select e.seq, private.shared_rack_held(e.actor_id) as ha, private.shared_rack_held(e.owner_id) as ho,
           private.shared_rack_held(e.subject_id) as hs
      from private.shared_rack_events e
     where e.occurred_at < now() - interval '36 months'
       and (e.actor_id is not null or e.owner_id is not null or e.subject_id is not null or e.bottle_id is not null
            or e.occurred_at <> date_trunc('day', e.occurred_at, 'UTC')
            or (e.event_type in ('rack_created', 'rack_renamed') and e.detail ?| array['name', 'from', 'to']))),
  aged as (
    select c.* from cand c join private.shared_rack_events e on e.seq = c.seq
     where (e.actor_id is not null and not c.ha) or (e.owner_id is not null and not c.ho)
        or (e.subject_id is not null and not c.hs) or e.bottle_id is not null
        or (e.event_type in ('rack_created', 'rack_renamed') and e.detail ?| array['name', 'from', 'to'])
        or (e.occurred_at <> date_trunc('day', e.occurred_at, 'UTC') and not (c.ha or c.ho or c.hs))
     order by e.occurred_at
     limit v_batch),
  locked as (
    select e.seq from private.shared_rack_events e join aged a on a.seq = e.seq for update of e skip locked),
  done as (
    update private.shared_rack_events e
       set actor_id = case when a.ha then e.actor_id end, actor_name = case when a.ha then e.actor_name end,
           owner_id = case when a.ho then e.owner_id end, owner_name = case when a.ho then e.owner_name end,
           subject_id = case when a.hs then e.subject_id end, subject_name = case when a.hs then e.subject_name end,
           bottle_id = null,
           occurred_at = case when a.ha or a.ho or a.hs then e.occurred_at
                              else date_trunc('day', e.occurred_at, 'UTC') end,
           detail = case when e.event_type in ('rack_created', 'rack_renamed')
                         then nullif(e.detail - array['name', 'from', 'to'], '{}'::jsonb) else e.detail end
      from aged a join locked l on l.seq = a.seq
     where e.seq = a.seq
    returning 1)
  select count(*) into n_lines from done;
  -- a stay that is over and whose newest line has just aged
  n_lines := n_lines + n_swept + private.shared_rack_unlink(null);

  -- (no bottle can go into an archived rack: the table refuses it, section 2; restoring waits for this row's lock and
  -- then finds it settled, and clears that)
  with settled as (
    update private.shared_racks r set settled_at = now()
     where r.id in (select x.id from private.shared_racks x
                     where x.archived_at is not null and x.settled_at is null
                       and not exists (select 1 from private.shared_rack_placements p where p.rack_id = x.id)
                     limit 100 for update skip locked)
       and r.archived_at is not null and r.settled_at is null
    returning 1)
  select count(*) into n_settled from settled;

  for v_rack in select r.id from private.shared_racks r
                 where r.archived_at is not null and r.settled_at < now() - interval '24 months'
                   and not exists (select 1 from private.shared_rack_placements p where p.rack_id = r.id)
                 order by r.settled_at
                 limit 100
                 for update skip locked
  loop
    -- again, behind the rack's own lock: nothing was put in or restored in between (both wait for this lock)
    continue when not private.shared_rack_purgeable(v_rack);
    -- a person under a legal hold keeps what is theirs (their lines, their member row, invitations to them) and the
    -- rack's row that these hang on, until the bound; everything else of the rack goes now, and on what stays nobody
    -- else is named any more (their member rows go first, so they are no longer members of it, section 2)
    if exists (select 1 from private.shared_rack_members m
                where m.rack_id = v_rack and private.shared_rack_held(m.user_id))
       or exists (select 1 from private.shared_rack_events e
                   where e.rack_id = v_rack
                     and (private.shared_rack_held(e.actor_id) or private.shared_rack_held(e.owner_id)
                          or private.shared_rack_held(e.subject_id)))
       or exists (select 1 from private.shared_rack_invitations i
                   where i.rack_id = v_rack and private.shared_rack_held(i.invited_user_id)) then
      delete from private.shared_rack_events e
       where e.rack_id = v_rack
         and not (private.shared_rack_held(e.actor_id) or private.shared_rack_held(e.owner_id)
                  or private.shared_rack_held(e.subject_id));
      delete from private.shared_rack_invitations i
       where i.rack_id = v_rack and not private.shared_rack_held(i.invited_user_id);
      update private.shared_rack_invitations i set invited_by = null
       where i.rack_id = v_rack and i.invited_by is not null and not private.shared_rack_held(i.invited_by);
      delete from private.shared_rack_members m
       where m.rack_id = v_rack and not private.shared_rack_held(m.user_id);
      -- (who ended or invited a membership is in no export: a hold keeps none of it, as in a departure)
      update private.shared_rack_members m set ended_by = null, invited_by = null
       where m.rack_id = v_rack and (m.ended_by is not null or m.invited_by is not null);
      update private.shared_rack_events e
         set actor_id = case when private.shared_rack_held(e.actor_id) then e.actor_id end,
             actor_name = case when private.shared_rack_held(e.actor_id) then e.actor_name end,
             owner_id = case when private.shared_rack_held(e.owner_id) then e.owner_id end,
             owner_name = case when private.shared_rack_held(e.owner_id) then e.owner_name end,
             subject_id = case when private.shared_rack_held(e.subject_id) then e.subject_id end,
             subject_name = case when private.shared_rack_held(e.subject_id) then e.subject_name end,
             -- (the bottle's id is in no export: it stays only on a line of an owner who is held AND still an active
             -- member, as on any member's line; section 3, private.shared_rack_depart)
             bottle_id = case when private.shared_rack_held(e.owner_id)
                                   and exists (select 1 from private.shared_rack_members m
                                                where m.rack_id = e.rack_id and m.user_id = e.owner_id
                                                  and m.status = 'active')
                              then e.bottle_id end
       where e.rack_id = v_rack
         and ((e.actor_id is not null and not private.shared_rack_held(e.actor_id))
              or (e.owner_id is not null and not private.shared_rack_held(e.owner_id))
              or (e.subject_id is not null and not private.shared_rack_held(e.subject_id))
              or (e.bottle_id is not null
                  and not (private.shared_rack_held(e.owner_id)
                           and exists (select 1 from private.shared_rack_members m
                                        where m.rack_id = e.rack_id and m.user_id = e.owner_id
                                          and m.status = 'active'))));
      perform private.shared_rack_unlink(v_rack);
      continue;
    end if;
    delete from private.shared_rack_events where rack_id = v_rack;
    delete from private.shared_rack_invitations where rack_id = v_rack;
    delete from private.shared_rack_members where rack_id = v_rack;
    delete from private.shared_racks where id = v_rack;
    n_racks := n_racks + 1;
  end loop;

  with gone as (
    delete from private.shared_rack_privacy_requests q
     where q.id in (select x.id from private.shared_rack_privacy_requests x
                     where (x.status = 'closed' and x.closed_at < now() - interval '24 months')
                        or (x.status = 'refused' and x.decided_at < now() - interval '24 months')
                     limit v_batch for update skip locked)
    returning 1)
  select count(*) into n_req from gone;

  -- (a hold keeps none of these: they are in no export; ADR-010 §15.2)
  delete from private.rate_events r
   where r.bucket like 'shared\_rack\_%' and r.at < now() - interval '24 hours';

  delete from private.shared_rack_retention_runs where ran_at < now() - interval '90 days';
  insert into private.shared_rack_retention_runs
    (invitations, memberships, history_lines, racks_settled, racks, requests, requests_closed)
  values (n_inv, n_mem, n_lines, n_settled, n_racks, n_req, n_closed);

  return jsonb_build_object('invitations', n_inv, 'memberships', n_mem, 'history_lines', n_lines,
                            'racks_settled', n_settled, 'racks', n_racks, 'requests', n_req,
                            'requests_closed', n_closed);
end $$;

revoke all on function private.shared_rack_lock_racks_of(uuid),
  private.shared_rack_request_open(uuid, text, uuid, timestamptz, uuid), private.shared_rack_request_verify(uuid, uuid),
  private.shared_rack_request_extend(uuid, text, int),
  private.shared_rack_resync_names(uuid, uuid), private.shared_rack_forget_person(uuid),
  private.shared_rack_request_decide(uuid, boolean, uuid), private.shared_rack_sweep_person(uuid),
  private.shared_rack_request_close(uuid, uuid),
  private.shared_rack_remove_person(uuid, uuid), private.shared_rack_retention(int),
  private.shared_rack_bottles_of(uuid), private.shared_rack_export(uuid), private.shared_rack_export_head(uuid),
  private.shared_rack_history_page(uuid, uuid, int),
  private.shared_rack_history_line(private.shared_rack_events, uuid)
  from public, anon, authenticated, service_role;

-- ---- 9. The admin portal: System › Privacy (service role only) ---------------------------------------------------------
-- The SECURED way to handle a request, without SQL: the web app's admin portal (behind its allowlist; the server checks
-- the admin before it calls) calls these with the service role and the admin's own account id, which is recorded on
-- the request as who decided and who closed it. The admin names the PERSON by their exact account name (handle, with or
-- without '@') or account id, as given in their request, and sees only that person's requests that are not finished
-- (kind, scope, state, dates): NEVER their data. Access and portability are answered by the person's own export (no
-- admin ever handles it); the rest takes effect here. Each answers {"outcome": ...} and nothing else.

-- The account an admin's typed reference names: an exact account id, or an exact handle. NULL when there is none.
create function private.shared_rack_admin_person(p_person text) returns uuid
  language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select u.id from auth.users u
      where btrim(p_person) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        and u.id = btrim(p_person)::uuid),
    (select p.id from public.profiles p where p.handle = lower(ltrim(btrim(p_person), '@'))))
$$;

-- Whether an admin's id names an account (the allowlist itself is the web app's: the database cannot see it).
create function private.shared_rack_admin_ok(p_admin uuid) returns boolean
  language sql stable security definer set search_path = '' as $$
  select p_admin is not null and exists (select 1 from auth.users u where u.id = p_admin)
$$;

-- That person's requests that are not finished: open or granted. No ids of the person, no rack, no data.
create function public.admin_shared_rack_requests(p_admin uuid, p_person text) returns jsonb
  language plpgsql stable security definer set search_path = '' as $$
declare v_user uuid;
begin
  if not private.shared_rack_admin_ok(p_admin) then return jsonb_build_object('outcome', 'forbidden'); end if;
  v_user := private.shared_rack_admin_person(p_person);
  if v_user is null then return jsonb_build_object('outcome', 'not_found'); end if;
  return jsonb_build_object('outcome', 'found', 'requests', coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', q.id, 'kind', q.kind, 'scope', case when q.rack_id is null then 'all' else 'one_rack' end,
             'status', q.status, 'receivedAt', q.received_at, 'dueAt', q.due_at, 'extendedTo', q.extended_to,
             'extensionReason', q.extension_reason, 'identityVerified', q.identity_verified_at is not null,
             'decidedAt', q.decided_at)
           order by q.received_at, q.id)
      from private.shared_rack_privacy_requests q
     where q.user_id = v_user and q.status in ('open', 'granted')), '[]'::jsonb));
end $$;

-- A request received (by e-mail or otherwise, outside the app) is registered: for ALL of the person's shared racks.
create function public.admin_shared_rack_request_open(
  p_admin uuid, p_person text, p_kind text, p_received_at timestamptz default now()
) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_user uuid; v uuid;
begin
  if not private.shared_rack_admin_ok(p_admin) then return jsonb_build_object('outcome', 'forbidden'); end if;
  if p_kind is null or p_kind not in ('access', 'rectification', 'erasure', 'objection', 'restriction', 'portability')
     or p_received_at is null or p_received_at > now() or p_received_at < now() - interval '3 months' then
    return jsonb_build_object('outcome', 'invalid');
  end if;
  v_user := private.shared_rack_admin_person(p_person);
  if v_user is null then return jsonb_build_object('outcome', 'not_found'); end if;
  v := private.shared_rack_request_open(v_user, p_kind, null, p_received_at, p_admin);
  return jsonb_build_object('outcome', 'opened', 'id', v);
end $$;

create function public.admin_shared_rack_request_verify(p_admin uuid, p_request uuid) returns jsonb
  language plpgsql volatile security definer set search_path = '' as $$
begin
  if not private.shared_rack_admin_ok(p_admin) then return jsonb_build_object('outcome', 'forbidden'); end if;
  return jsonb_build_object('outcome', private.shared_rack_request_verify(p_request, p_admin) ->> 'outcome');
end $$;

create function public.admin_shared_rack_request_extend(p_admin uuid, p_request uuid, p_reason text, p_months int)
  returns jsonb language plpgsql volatile security definer set search_path = '' as $$
begin
  if not private.shared_rack_admin_ok(p_admin) then return jsonb_build_object('outcome', 'forbidden'); end if;
  return jsonb_build_object('outcome', private.shared_rack_request_extend(p_request, p_reason, p_months) ->> 'outcome');
end $$;

-- Granting needs the identity verified first; refusing does not (a refusal may be because it could not be).
create function public.admin_shared_rack_request_decide(p_admin uuid, p_request uuid, p_grant boolean) returns jsonb
  language plpgsql volatile security definer set search_path = '' as $$
begin
  if not private.shared_rack_admin_ok(p_admin) then return jsonb_build_object('outcome', 'forbidden'); end if;
  if p_grant is null then return jsonb_build_object('outcome', 'invalid'); end if;
  if p_grant and exists (select 1 from private.shared_rack_privacy_requests q
                          where q.id = p_request and q.status = 'open' and q.identity_verified_at is null) then
    return jsonb_build_object('outcome', 'not_verified');
  end if;
  return jsonb_build_object('outcome', private.shared_rack_request_decide(p_request, p_grant, p_admin) ->> 'outcome');
end $$;

create function public.admin_shared_rack_request_close(p_admin uuid, p_request uuid) returns jsonb
  language plpgsql volatile security definer set search_path = '' as $$
begin
  if not private.shared_rack_admin_ok(p_admin) then return jsonb_build_object('outcome', 'forbidden'); end if;
  return jsonb_build_object('outcome', private.shared_rack_request_close(p_request, p_admin) ->> 'outcome');
end $$;

-- An operator's removal from every shared rack (above): the counts only.
create function public.admin_shared_rack_remove_person(p_admin uuid, p_person text) returns jsonb
  language plpgsql volatile security definer set search_path = '' as $$
declare v_user uuid; v jsonb;
begin
  if not private.shared_rack_admin_ok(p_admin) then return jsonb_build_object('outcome', 'forbidden'); end if;
  v_user := private.shared_rack_admin_person(p_person);
  if v_user is null then return jsonb_build_object('outcome', 'not_found'); end if;
  v := private.shared_rack_remove_person(v_user);
  return jsonb_build_object('outcome', 'removed', 'racksLeft', (v ->> 'racks_left')::int,
                            'racksArchived', (v ->> 'racks_archived')::int);
end $$;

revoke all on function private.shared_rack_admin_person(text), private.shared_rack_admin_ok(uuid)
  from public, anon, authenticated, service_role;
revoke all on function public.admin_shared_rack_requests(uuid, text),
  public.admin_shared_rack_request_open(uuid, text, text, timestamptz),
  public.admin_shared_rack_request_verify(uuid, uuid), public.admin_shared_rack_request_extend(uuid, uuid, text, int),
  public.admin_shared_rack_request_decide(uuid, uuid, boolean), public.admin_shared_rack_request_close(uuid, uuid),
  public.admin_shared_rack_remove_person(uuid, text)
  from public, anon, authenticated;
grant execute on function public.admin_shared_rack_requests(uuid, text),
  public.admin_shared_rack_request_open(uuid, text, text, timestamptz),
  public.admin_shared_rack_request_verify(uuid, uuid), public.admin_shared_rack_request_extend(uuid, uuid, text, int),
  public.admin_shared_rack_request_decide(uuid, uuid, boolean), public.admin_shared_rack_request_close(uuid, uuid),
  public.admin_shared_rack_remove_person(uuid, text)
  to service_role;

-- THE OPERATOR'S VIEW (System › Health in the admin portal, through the service role only): COUNTS, never a name, an
-- id, a rack's name or a date of anyone's own. Whether the retention runs and keeps up, and whether privacy requests
-- are answered in time.
--   lastRun   when the retention last ran and what it did (private.shared_rack_retention_runs), and how many runs the
--             last 90 days hold;
--   overdue   what the retention should have done more than two days ago and has not (each a count);
--   archivedWithBottles  racks archived 12 months or more that still hold bottles, and how many bottles (the
--             reminder's subject: nothing is released for them);
--   requests  open, past due, the nearest due date (an extension counts), granted objections and restrictions in
--             effect, legal holds in effect with the age of the oldest, and granted requests not closed after the
--             hold's 30 days (two days' margin).
create function public.admin_shared_racks_privacy() returns jsonb
  language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'lastRun', (select jsonb_build_object(
                  'ranAt', x.ran_at, 'invitations', x.invitations, 'memberships', x.memberships,
                  'historyLines', x.history_lines, 'racksSettled', x.racks_settled, 'racks', x.racks,
                  'requests', x.requests, 'requestsClosed', x.requests_closed)
                  from private.shared_rack_retention_runs x order by x.ran_at desc, x.id desc limit 1),
    'runs90d', (select count(*) from private.shared_rack_retention_runs x where x.ran_at >= now() - interval '90 days'),
    'overdue', jsonb_build_object(
      -- (what a legal hold keeps, within its bound, is not overdue; anything else is, exactly as the retention sees it)
      'invitations', (select count(*) from private.shared_rack_invitations x
                       where ((x.status <> 'pending' and x.responded_at < now() - interval '32 days')
                              or (x.status = 'pending' and x.expires_at < now() - interval '32 days'))
                         and (not private.shared_rack_held(x.invited_user_id)
                              or (x.invited_by is not null and not private.shared_rack_held(x.invited_by)))),
      'memberships', (select count(*) from private.shared_rack_members x
                       where x.status <> 'active' and x.ended_at < now() - interval '12 months 2 days'
                         and not private.shared_rack_held(x.user_id)),
      'historyLines', (select count(*) from private.shared_rack_events e
                        where e.occurred_at < now() - interval '36 months 2 days'
                          and ((e.actor_id is not null and not private.shared_rack_held(e.actor_id))
                               or (e.owner_id is not null and not private.shared_rack_held(e.owner_id))
                               or (e.subject_id is not null and not private.shared_rack_held(e.subject_id))
                               or e.bottle_id is not null)),
      'racksUnsettled', (select count(*) from private.shared_racks r
                          where r.archived_at < now() - interval '2 days' and r.settled_at is null
                            and not exists (select 1 from private.shared_rack_placements p where p.rack_id = r.id)),
      'racks', (select count(*) from private.shared_racks r
                 where r.archived_at is not null and r.settled_at < now() - interval '24 months 2 days'
                   and not exists (select 1 from private.shared_rack_placements p where p.rack_id = r.id)
                   -- (a rack kept only for what a hold keeps is not overdue; anything else in it is)
                   and (exists (select 1 from private.shared_rack_members m
                                 where m.rack_id = r.id and not private.shared_rack_held(m.user_id))
                        or exists (select 1 from private.shared_rack_events e
                                    where e.rack_id = r.id
                                      and not (private.shared_rack_held(e.actor_id)
                                               or private.shared_rack_held(e.owner_id)
                                               or private.shared_rack_held(e.subject_id)))
                        or not (exists (select 1 from private.shared_rack_members m
                                         where m.rack_id = r.id and private.shared_rack_held(m.user_id))
                                or exists (select 1 from private.shared_rack_events e
                                            where e.rack_id = r.id
                                              and (private.shared_rack_held(e.actor_id)
                                                   or private.shared_rack_held(e.owner_id)
                                                   or private.shared_rack_held(e.subject_id)))
                                or exists (select 1 from private.shared_rack_invitations i
                                            where i.rack_id = r.id
                                              and private.shared_rack_held(i.invited_user_id))))),
      'requests', (select count(*) from private.shared_rack_privacy_requests x
                    where (x.status = 'closed' and x.closed_at < now() - interval '24 months 2 days')
                       or (x.status = 'refused' and x.decided_at < now() - interval '24 months 2 days')),
      -- people who left a rack more than two days ago and are not under a legal hold, of whom it still keeps more
      -- than their departure leaves (the sweep, section 8 (s))
      'departures', (select count(*) from private.shared_rack_members m
                      where m.status <> 'active' and m.ended_at < now() - interval '2 days'
                        and not private.shared_rack_held(m.user_id)
                        and (m.ended_by is not null or m.invited_by is not null
                             or m.joined_at <> date_trunc('day', m.joined_at, 'UTC')
                             or m.ended_at <> date_trunc('day', m.ended_at, 'UTC')
                             or exists (select 1 from private.shared_rack_events e
                                         where e.rack_id = m.rack_id
                                           and m.user_id in (e.actor_id, e.owner_id, e.subject_id))))),
    'archivedWithBottles', jsonb_build_object(
      'racks', (select count(*) from private.shared_racks r
                 where r.archived_at <= now() - interval '12 months'
                   and exists (select 1 from private.shared_rack_placements p where p.rack_id = r.id)),
      'bottles', (select count(*) from private.shared_rack_placements p
                   join private.shared_racks r on r.id = p.rack_id
                  where r.archived_at <= now() - interval '12 months')),
    'requests', jsonb_build_object(
      'open', (select count(*) from private.shared_rack_privacy_requests x where x.status = 'open'),
      'pastDue', (select count(*) from private.shared_rack_privacy_requests x
                   where x.status = 'open' and coalesce(x.extended_to, x.due_at) < now()),
      'nearestDue', (select min(coalesce(x.extended_to, x.due_at)) from private.shared_rack_privacy_requests x
                      where x.status = 'open'),
      'objections', (select count(*) from private.shared_rack_privacy_requests x
                      where x.status = 'granted' and x.kind = 'objection'),
      'restrictions', (select count(*) from private.shared_rack_privacy_requests x
                        where x.status = 'granted' and x.kind = 'restriction'),
      -- legal holds in effect (within their bound) and how long the oldest has held, in whole days from receipt
      'holds', jsonb_build_object(
        'active', (select count(*) from private.shared_rack_privacy_requests x
                    where x.status in ('open', 'granted')
                      and private.shared_rack_hold_ends(x.kind, x.status, x.due_at, x.extended_to, x.decided_at)
                          > now()),
        'oldestDays', (select floor(extract(epoch from now() - min(x.received_at)) / 86400)::int
                         from private.shared_rack_privacy_requests x
                        where x.status in ('open', 'granted')
                          and private.shared_rack_hold_ends(x.kind, x.status, x.due_at, x.extended_to,
                                                            x.decided_at) > now()),
        -- A CHAIN of requests (a new one before the last one's hold ended) holds a person on and on, while each
        -- request alone stays within its bound. Per person, the holds of all their access and portability requests
        -- (a closed or refused one held until then) are joined where they meet; of the people held now: how many
        -- have been held without a break for more than 60 days, and the longest such stretch, in whole days.
        -- Aggregates only: no person, no request.
        'continuous', (
          with iv as (
            select x.user_id, x.received_at as s,
                   case x.status
                     when 'open' then coalesce(x.extended_to, x.due_at) + interval '7 days'
                     when 'granted' then x.decided_at + interval '30 days'
                     when 'refused' then x.decided_at
                     when 'closed' then least(x.closed_at, x.decided_at + interval '30 days') end as e
              from private.shared_rack_privacy_requests x
             where x.kind in ('access', 'portability')
          ), edges as (
            select iv.*, case when iv.s > max(iv.e) over (partition by iv.user_id order by iv.s, iv.e
                                                         rows between unbounded preceding and 1 preceding)
                              then 1 else 0 end as brk
              from iv
          ), islands as (
            select edges.*, sum(brk) over (partition by user_id order by s, e) as g from edges
          ), held as (
            select min(s) as since from islands group by user_id, g having min(s) <= now() and max(e) > now()
          )
          select jsonb_build_object(
                   'over60Days', count(*) filter (where since < now() - interval '60 days'),
                   'longestDays', floor(extract(epoch from now() - min(since)) / 86400)::int)
            from held)),
      -- granted and not closed 30 days after the decision (the hold's window), plus the two days every overdue count
      -- allows. Objections and restrictions stay granted while in effect and are not counted
      'grantedOverdue', (select count(*) from private.shared_rack_privacy_requests x
                          where x.status = 'granted' and x.kind not in ('objection', 'restriction')
                            and x.decided_at < now() - interval '32 days')))
$$;
revoke all on function public.admin_shared_racks_privacy() from public, anon, authenticated;
grant execute on function public.admin_shared_racks_privacy() to service_role;

-- Hourly at :29 (each run bounded: at most `p_batch` rows a step, ADR-010 §15.3). On Supabase pg_cron is available and this creates the job; elsewhere (plain Postgres in tests
-- and CI) it is skipped with a warning. Nothing depends on the job for correctness: it only deletes and forgets.
-- Verify after running: select jobname, schedule, active from cron.job where jobname = 'shared-racks-retention';
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('shared-racks-retention', '29 * * * *', 'select private.shared_rack_retention()');
  else
    raise warning 'pg_cron is not available: the shared racks retention does not run. Schedule private.shared_rack_retention() hourly (docs/sprints/smart-cellar-3d/ADR-010-shared-racks.md §15).';
  end if;
exception when others then
  raise warning 'could not schedule the shared racks retention (%): schedule private.shared_rack_retention() hourly by hand (docs/sprints/smart-cellar-3d/ADR-010-shared-racks.md §15).', sqlerrm;
end $$;

-- The Privacy Recovery Ledger (0067, its own branch), whichever of the two migrations runs first. HARD RULE: 0067 is
-- never applied before 0066 (docs/MIGRATIONS.md on the ledger branch), but if it was, 0067 found no Shared Racks
-- tables and created no capture triggers on them: this creates them here, idempotently, with the definition 0067 uses
-- (docs/sprints/privacy-recovery-ledger/HANDOFF-SHARED-RACKS.md). Without the ledger installed it does nothing.
do $$
begin
  if to_regprocedure('private.privacy_ledger_capture()') is not null then
    if not exists (select 1 from pg_trigger where tgrelid = 'private.shared_rack_members'::regclass
                    and tgname = 'a_privacy_ledger_capture') then
      create trigger a_privacy_ledger_capture after delete or update of status on private.shared_rack_members
        for each row execute function private.privacy_ledger_capture('rack_stay');
    end if;
    if not exists (select 1 from pg_trigger where tgrelid = 'private.shared_rack_privacy_requests'::regclass
                    and tgname = 'a_privacy_ledger_capture') then
      create trigger a_privacy_ledger_capture after update of status on private.shared_rack_privacy_requests
        for each row execute function private.privacy_ledger_capture('request');
    end if;
  end if;
end $$;
