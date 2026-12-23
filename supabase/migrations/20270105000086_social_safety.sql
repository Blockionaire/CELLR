-- Safety between people (App Store guideline 1.2): blocking, reporting, and a small filter for names and notes others
-- see. EXPAND: three private tables, new functions for the server's service role only, five triggers, and three existing
-- functions replaced with the same name, arguments and answers: public.find_person, public.send_friend_request and
-- private.community_reviews_impl. The app live before this release keeps working against
-- it, and the app of the same pull request works without it (blocking and reporting then say "not yet"). Apply before
-- that app is deployed (docs/MIGRATIONS.md, "Release 0086"). Design and decisions: docs/SOCIAL-SAFETY.md.
--
-- 1. Blocking (private.user_blocks, one row per blocker and blocked person). While either of two people blocks the
--    other, for both of them: find_person finds nobody, a friend request answers not_found (as for an account that
--    does not exist), no friendship and no recommendation can be written (triggers, so whichever path writes), and
--    published reviews of the one are left out of the list the other reads. Blocking ends the friendship, any open
--    request, the sharing picks and the recommendations between them, both ways, in the same transaction. Nobody is
--    told. A block and a request (or recommendation) at the same moment are serialised by one lock per pair.
--    A household is not touched: what its members share stays shared; an owner removes a member, anyone can leave.
-- 2. Reports (private.content_reports): a person, a recommendation, a published review or a tasting note the reporter
--    can see now. What was reported is copied into the report when it is made, so a later change or deletion does not
--    empty it. 20 a day per person; one open report per person and thing. Read and handled by admins only, through the
--    server. Kept 6 months after it was handled and never longer than 12 months (content_reports_purge, daily).
-- 3. A filter (private.text_is_objectionable), a short list of Dutch and English words, checked by triggers so that it
--    holds for whoever writes. Names: strict; recommendation notes and published reviews: slurs and calls to self-harm
--    only. It looks at new and changed text only: no existing row is refused, now or later.
-- 4. A recommendation that is sent again after a lost answer arrives once (recommend_wine_once). recommend_wine stays
--    as it is, for clients that send no key.
--
-- No row is changed. Waiting for a table lock is bounded: a busy table aborts the step cleanly, to be retried.
set local lock_timeout = '5s';

-- ---- Tables (private: no client role and no direct service-role access either: only the functions below) --------
create table private.user_blocks (
  blocker_id uuid        not null references auth.users on delete cascade,
  blocked_id uuid        not null references auth.users on delete cascade,
  created_at timestamptz not null default clock_timestamp(),
  primary key (blocker_id, blocked_id),
  constraint user_blocks_not_self check (blocker_id <> blocked_id)
);
create index user_blocks_blocked_idx on private.user_blocks (blocked_id);

create table private.content_reports (
  id          uuid        primary key default gen_random_uuid(),
  -- null once the reporter deleted their account: the report still has to be judged, without their id
  reporter_id uuid        references auth.users on delete set null,
  -- whose name or words these are. Their account gone: nobody is left to act on, and the copy goes with it
  subject_id  uuid        not null references auth.users on delete cascade,
  kind        text        not null constraint content_reports_kind check (kind in ('person', 'recommendation', 'review', 'note')),
  -- the person, recommendation, review or tasting reported (no foreign key: it may be gone by now)
  ref_id      uuid        not null,
  reason      text        not null constraint content_reports_reason
                          check (reason in ('offensive', 'harassment', 'impersonation', 'spam', 'other')),
  detail      text        check (char_length(btrim(detail)) between 1 and 500),
  -- what the reporter saw: names and text only, never a photo, a price or a place
  content     jsonb       not null check (jsonb_typeof(content) = 'object'),
  status      text        not null default 'new' check (status in ('new', 'handled')),
  handled_at  timestamptz,
  handled_by  uuid        references auth.users on delete set null,
  note        text        check (char_length(btrim(note)) between 1 and 500),
  created_at  timestamptz not null default clock_timestamp(),
  constraint content_reports_handled check ((status = 'handled') = (handled_at is not null))
);
create unique index content_reports_open_uq on private.content_reports (reporter_id, kind, ref_id) where status = 'new';
create index content_reports_status_idx on private.content_reports (status, created_at desc, id);
create index content_reports_subject_idx on private.content_reports (subject_id);

-- One row per submission and recipient that was delivered (4): no text and no wine, and gone after 7 days.
create table private.recommendation_sends (
  sender_id         uuid        not null references auth.users on delete cascade,
  recipient_id      uuid        not null references auth.users on delete cascade,
  key               uuid        not null,
  -- no foreign key: the recommendation may be dismissed, and a repeat must still not arrive again
  recommendation_id uuid,
  created_at        timestamptz not null default clock_timestamp(),
  primary key (sender_id, key, recipient_id)
);
create index recommendation_sends_recipient_idx on private.recommendation_sends (recipient_id);
create index recommendation_sends_created_idx on private.recommendation_sends (created_at);

alter table private.user_blocks          enable row level security;
alter table private.content_reports      enable row level security;
alter table private.recommendation_sends enable row level security;
revoke all on private.user_blocks, private.content_reports, private.recommendation_sends
  from public, anon, authenticated, service_role;

-- ---- 1. Blocking: what the rest asks ------------------------------------------------------------------------------
-- Does either of the two block the other?
create function private.is_blocked(p_a uuid, p_b uuid) returns boolean
  language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.user_blocks b
                  where (b.blocker_id = p_a and b.blocked_id = p_b) or (b.blocker_id = p_b and b.blocked_id = p_a));
$$;

-- One lock per pair of people, until the end of the transaction: a block and whatever starts something between the
-- same two take it, so the later one sees what the earlier one did. Always taken after a person's own budget lock.
create function private.pair_key(p_a uuid, p_b uuid) returns bigint
  language sql immutable parallel safe set search_path = '' as $$
  select hashtextextended('pair:' || least(p_a, p_b)::text || ':' || greatest(p_a, p_b)::text, 0);
$$;
create function private.lock_pair(p_a uuid, p_b uuid) returns void
  language sql volatile security definer set search_path = '' as $$
  select pg_advisory_xact_lock(private.pair_key(p_a, p_b));
$$;

-- Nothing starts between two people while one blocks the other, whichever function (or service) writes the row.
-- The recommendation's note is also held to the filter here (3).
create function private.friendship_guard() returns trigger
  language plpgsql security definer set search_path = '' as $$
begin
  perform private.lock_pair(new.requester, new.addressee);
  if private.is_blocked(new.requester, new.addressee) then raise exception 'not_found'; end if;
  return new;
end $$;
create trigger friendships_guard before insert on public.friendships
  for each row execute function private.friendship_guard();

-- A choice of what to share, saved while the other is being blocked, waits for the block and is then left out; the
-- rest of the choice is saved. Without this it could stay behind and count again in a later friendship. The lock is a
-- shared one: two people who save at once do not wait for each other, only for a block.
create function private.sharing_pick_guard() returns trigger
  language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock_shared(private.pair_key(new.owner, new.friend));
  if private.is_blocked(new.owner, new.friend) then return null; end if;
  return new;
end $$;
create trigger sharing_picks_guard before insert on public.sharing_picks
  for each row execute function private.sharing_pick_guard();

-- ---- 3. The filter ------------------------------------------------------------------------------------------------
-- The only copy of the list: the database decides, the server words the refusal (server/db/errors.ts). A change is a new
-- migration that replaces this function. p_name: a name other people meet (account name, display name) is held to the
-- stricter list as well. How a text is read: NFKC, invisible characters removed (as in review_text_has_link), then
-- word by word, where a letter with an accent is a letter: "Fücks" and "râpé" are other words than their bare forms.
-- Only the last line (names) looks inside longer words, for combinations that no name contains. A compound such as
-- tering + homo or kut + turk is therefore a whole word or nothing: "cateringhomo" and "Korkut Türk" pass.
-- When in doubt a text is allowed: reporting is the second line. Left out on purpose (docs/SOCIAL-SAFETY.md):
-- * surnames and first names: dick, cock, kut, lul, nazi, hoer, slet, fuck, fucks, fucker, wanker, porn, hitler, kike;
-- * wines, food, places and ordinary words: neger, mongool, flikker, bastard, shit, merde, coon, spic, faggot, penis,
--   slut, kanker by itself, and "kill yourself" without "go" in a note.
create function private.text_is_objectionable(p_text text, p_name boolean) returns boolean
  language sql immutable parallel safe set search_path = '' as $$
  select coalesce(bool_or(
         -- a slur, or a call to end one's life
         t ~* '(^|[^a-z\u00c0-\u024f])(niggers?|niggas?|zandnegers?|heil[^a-z]+hitler|sieg[^a-z]+heil|go[^a-z]+kill[^a-z]+yourself|maak[^a-z]+jezelf[^a-z]+(dood|van[^a-z]+kant))([^a-z\u00c0-\u024f]|$)'
      or t ~* '(^|[^a-z\u00c0-\u024f])(vuile|dirty|filthy)[[:space:]_-]+(jood|joden|jews?|negers?|homo|turk|marokkaan|marokkanen)([^a-z\u00c0-\u024f]|$)'
      or t ~* '(^|[^a-z\u00c0-\u024f])((kanker|tyfus|tering|kut)(hoer|hoeren|jood|joden|homos?|negers?|marokkaan|marokkanen)|(kanker|tyfus|tering)(turk|turken))([^a-z\u00c0-\u024f]|$)'
         -- names only: whole words, then combinations inside a word
      or (p_name and t ~* '(^|[^a-z\u00c0-\u024f])(faggots?|cunts?|whores?|bitch|bitches|assholes?|arseholes?|dickheads?|child[^a-z]*porn|kinderporno|kill[^a-z]*yourself|adolf[^a-z]*hitler|(kanker|tyfus|tering)lijers?|(vuile|vieze|smerige|dirty|filthy)[^a-z]*(hoer|slet|whore|slut|bitch))([^a-z\u00c0-\u024f]|$)')
      or (p_name and t ~* '(fuck[^a-z]*(you|off)([^a-z\u00c0-\u024f]|$)|fuck[^a-z]*face|motherfuck|klootzak|kutwijf|kuttenkop|hoerenzoon|hoerenjong|pedofiel|paedophile|pedophile|neonazi)')
    ), false)
    -- read twice: as written, and with the digits and signs people write letters with
    from (select regexp_replace(normalize(coalesce(p_text, ''), nfkc), '[\u00ad\u180e\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]', '', 'g') as n) p
    cross join lateral (values (p.n), (translate(p.n, '013457@$', 'oieastas'))) v(t)
$$;

-- A new or changed account name or display name (also written straight through the API). A name that did not change
-- is never looked at, so nobody is locked out of their profile by a name they already have.
-- A new profile is made while someone signs up, with the name their sign-in brought (handle_new_user). Nothing here may
-- stop that: such a name is left empty, as for someone who gave none, and so is one that could not be read.
create function private.profile_name_guard() returns trigger
  language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    begin
      if private.text_is_objectionable(new.handle, true) then new.handle := null; end if;
      if private.text_is_objectionable(new.display_name, true) then new.display_name := null; end if;
    exception when others then
      new.handle := null;
      new.display_name := null;
    end;
    return new;
  end if;
  if (new.handle is distinct from old.handle and private.text_is_objectionable(new.handle, true))
     or (new.display_name is distinct from old.display_name and private.text_is_objectionable(new.display_name, true)) then
    raise exception 'objectionable_name' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger profiles_name_guard before insert or update of handle, display_name on public.profiles
  for each row execute function private.profile_name_guard();

create function private.recommendation_guard() returns trigger
  language plpgsql security definer set search_path = '' as $$
begin
  perform private.lock_pair(new.sender, new.recipient);
  if private.is_blocked(new.sender, new.recipient) then raise exception 'not_found'; end if;
  if private.text_is_objectionable(new.note, false) then
    raise exception 'objectionable_text' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger wine_recommendations_guard before insert on public.wine_recommendations
  for each row execute function private.recommendation_guard();

create function private.review_text_guard() returns trigger
  language plpgsql security definer set search_path = '' as $$
begin
  if (tg_op = 'INSERT' or new.body is distinct from old.body) and private.text_is_objectionable(new.body, false) then
    raise exception 'objectionable_text' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger community_reviews_text_guard before insert or update of body on public.community_reviews
  for each row execute function private.review_text_guard();

revoke all on function private.is_blocked(uuid, uuid), private.pair_key(uuid, uuid), private.lock_pair(uuid, uuid),
  private.friendship_guard(), private.sharing_pick_guard(),
  private.text_is_objectionable(text, boolean), private.profile_name_guard(), private.recommendation_guard(),
  private.review_text_guard()
  from public, anon, authenticated, service_role;

-- ---- 1. Blocking: the three existing functions that must know it -------------------------------------------------
-- As 20261229000079, except: someone who blocks the caller, or whom the caller blocks, is not found.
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
       and not private.is_blocked(uid, p.id)
     limit 1;
end $$;

-- As 20261228000078, except: a blocked pair gets the answer for an account that does not exist, budget spent alike.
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
  perform private.lock_pair(uid, p_user);
  if private.is_blocked(uid, p_user) then return 'not_found'; end if;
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

-- As 20261130000052, except: the list leaves out the reviews of someone who blocks the viewer or whom the viewer
-- blocks. The counts and the scores stay everyone's: they are numbers about the wine, the same for every reader.
create or replace function private.community_reviews_impl(p_wine uuid, p_record uuid, p_viewer uuid, p_limit int) returns jsonb
  language plpgsql stable security definer set search_path = '' as $$
declare recs uuid[]; out jsonb;
begin
  if p_wine is not null then
    select coalesce(array_agg(l.record_id), '{}') into recs from public.catalog_record_links l
     where l.wine_id = p_wine and l.state = 'verified';
  else
    recs := array[p_record];
  end if;
  with found as (
    -- each branch through its own partial index
    (select r.* from public.community_reviews r
      where p_wine is not null and r.subject_wine_id = p_wine and r.status = 'published')
    union all
    (select r.* from public.community_reviews r
      where r.subject_record_id = any (recs) and r.status = 'published')
  ),
  -- one per person and vintage, also when someone reviewed a record and the canonical wine it is verified as
  subj as (
    select distinct on (f.user_id, f.vintage_year) f.* from found f
     order by f.user_id, f.vintage_year, f.updated_at desc
  )
  select jsonb_build_object(
    'vintages', coalesce((select jsonb_agg(jsonb_build_object('year', v.vintage_year, 'count', v.n,
                                                              'scores', v.scores)
                                           order by v.vintage_year desc nulls last)
                            from (select vintage_year, count(*) as n, jsonb_agg(score order by score) as scores
                                    from subj group by vintage_year) v), '[]'::jsonb),
    'reviews', coalesce((select jsonb_agg(x.j order by x.has_text desc, x.published_at desc)
                           from (select s.body is not null as has_text, s.published_at,
                                        jsonb_build_object(
                                          'id', s.id, 'year', s.vintage_year, 'score', s.score, 'body', s.body,
                                          'tastedOn', s.tasted_on, 'publishedAt', s.published_at,
                                          'edited', s.updated_at > s.published_at + interval '1 minute',
                                          'author', coalesce(nullif(btrim(p.display_name), ''), null),
                                          'mine', s.user_id = p_viewer) as j
                                   from subj s join public.profiles p on p.id = s.user_id
                                  where not private.is_blocked(p_viewer, s.user_id)
                                  order by (s.body is not null) desc, s.published_at desc
                                  limit least(greatest(coalesce(p_limit, 20), 1), 100)) x), '[]'::jsonb))
    into out;
  return out;
end $$;

-- ---- 1. Block, unblock, and whom I block (the server, for the verified person p_actor) --------------------------
-- 'blocked' (also when it already was) · 'not_found': no such account, yourself, or someone who already blocks you
-- and shares no household with you. The last gets the answer of an account that does not exist, like everywhere
-- else, so this call cannot be used to find out about a block. One exception: when the other's block is less than a
-- minute old the two crossed, and both stand. Raises rate_limited (60 an hour).
create function public.block_person(p_actor uuid, p_user uuid) returns text
  language plpgsql security definer set search_path = '' as $$
begin
  if p_actor is null then raise exception 'invalid_arguments' using errcode = '22023'; end if;
  if p_user is null or p_user = p_actor then return 'not_found'; end if;
  if not private.consume_rate_limit(p_actor, 'block_person', 60, interval '1 hour') then
    raise exception 'rate_limited' using errcode = '54000';
  end if;
  if not exists (select 1 from public.profiles p where p.id = p_user) then return 'not_found'; end if;
  perform private.lock_pair(p_actor, p_user);
  if exists (select 1 from private.user_blocks b where b.blocker_id = p_actor and b.blocked_id = p_user) then
    return 'blocked';
  end if;
  if exists (select 1 from private.user_blocks b where b.blocker_id = p_user and b.blocked_id = p_actor
                and b.created_at <= clock_timestamp() - interval '1 minute')
     and not exists (select 1 from public.household_members m join public.household_members o using (household_id)
                      where m.user_id = p_actor and o.user_id = p_user) then
    return 'not_found';
  end if;
  insert into private.user_blocks (blocker_id, blocked_id) values (p_actor, p_user);
  delete from public.friendships f
   where least(f.requester, f.addressee) = least(p_actor, p_user)
     and greatest(f.requester, f.addressee) = greatest(p_actor, p_user);
  delete from public.sharing_picks s
   where (s.owner = p_actor and s.friend = p_user) or (s.owner = p_user and s.friend = p_actor);
  delete from public.wine_recommendations r
   where (r.sender = p_actor and r.recipient = p_user) or (r.sender = p_user and r.recipient = p_actor);
  delete from private.recommendation_sends s
   where (s.sender_id = p_actor and s.recipient_id = p_user) or (s.sender_id = p_user and s.recipient_id = p_actor);
  return 'blocked';
end $$;

-- True when there was a block of mine to lift. It brings nothing back: a friendship starts with a new request.
create function public.unblock_person(p_actor uuid, p_user uuid) returns boolean
  language plpgsql security definer set search_path = '' as $$
begin
  delete from private.user_blocks b where b.blocker_id = p_actor and b.blocked_id = p_user;
  return found;
end $$;

-- Whom I block, newest first. Never who blocks me.
create function public.blocked_people(p_actor uuid)
  returns table (user_id uuid, handle text, display_name text, blocked_at timestamptz)
  language sql stable security definer set search_path = '' as $$
  select p.id, p.handle, p.display_name, b.created_at
    from private.user_blocks b join public.profiles p on p.id = b.blocked_id
   where b.blocker_id = p_actor
   order by b.created_at desc, p.id;
$$;

-- ---- 2. Reports -----------------------------------------------------------------------------------------------------
-- 'received' (also when this person's report about the same thing is still open: no second one is kept) ·
-- 'not_found' (nothing of someone else's that they can see now under that id). Raises rate_limited (20 a day).
-- p_kind and p_ref: 'person' the account; 'recommendation' one sent to the reporter; 'review' a published review;
-- 'note' a tasting whose note the reporter can read, as a friend it is shared with or as a member of its household.
-- An unknown account answers 'received' as well, and nothing is kept: only the person's id is asked for there, and a
-- different answer would tell someone who is blocked that the account still exists.
-- A new kind (household content, later) is a new branch here and one more value of content_reports_kind.
create function public.submit_content_report(p_actor uuid, p_kind text, p_ref uuid, p_reason text,
                                             p_detail text default null) returns text
  language plpgsql security definer set search_path = '' as $$
declare v_subject uuid; v_content jsonb;
begin
  if p_actor is null or p_ref is null
     or coalesce(p_kind, '') not in ('person', 'recommendation', 'review', 'note')
     or coalesce(p_reason, '') not in ('offensive', 'harassment', 'impersonation', 'spam', 'other') then
    raise exception 'invalid_arguments' using errcode = '22023';
  end if;
  if p_kind = 'person' and p_ref = p_actor then return 'not_found'; end if;
  -- also serialises two reports of one person (the lock in consume_rate_limit), so the second always finds the first
  if not private.consume_rate_limit(p_actor, 'content_report', 20, interval '1 day') then
    raise exception 'rate_limited' using errcode = '54000';
  end if;

  if p_kind = 'person' then
    select p.id, '{}'::jsonb into v_subject, v_content from public.profiles p where p.id = p_ref;
    if v_subject is null then return 'received'; end if;
  elsif p_kind = 'recommendation' then
    select r.sender, jsonb_build_object('text', r.note, 'producer', r.producer, 'wine', r.wine, 'year', r.year)
      into v_subject, v_content
      from public.wine_recommendations r
     where r.id = p_ref and r.recipient = p_actor and private.are_friends(r.sender, r.recipient);
  elsif p_kind = 'review' then
    select r.user_id, jsonb_build_object('text', r.body, 'year', r.vintage_year, 'score', r.score)
      into v_subject, v_content
      from public.community_reviews r
     where r.id = p_ref and r.status = 'published' and r.user_id <> p_actor and public.community_is_open()
       and not private.is_blocked(p_actor, r.user_id);
  else
    select t.user_id, jsonb_build_object('text', t.note, 'producer', pr.name, 'wine', w.name, 'year', v.year)
      into v_subject, v_content
      from public.tastings t
      join public.wine_vintages v on v.id = t.vintage_id
      join public.wines w on w.id = v.wine_id
      join public.producers pr on pr.id = w.producer_id
     where t.id = p_ref and t.user_id <> p_actor and nullif(btrim(t.note), '') is not null
       and (private.can_see(p_actor, t.user_id, 'ratings')
            or exists (select 1 from public.household_members m
                        where m.household_id = t.household_id and m.user_id = p_actor));
  end if;
  if v_subject is null then return 'not_found'; end if;

  if exists (select 1 from private.content_reports c
              where c.reporter_id = p_actor and c.kind = p_kind and c.ref_id = p_ref and c.status = 'new') then
    return 'received';
  end if;
  insert into private.content_reports (reporter_id, subject_id, kind, ref_id, reason, detail, content)
  select p_actor, v_subject, p_kind, p_ref, p_reason, nullif(btrim(left(btrim(p_detail), 500)), ''),
         v_content || jsonb_build_object('displayName', p.display_name, 'handle', p.handle)
    from public.profiles p where p.id = v_subject;

  -- A review also counts for the community's own rule (three reports hide it until a moderator decides) and its queue
  -- on /admin/reviews. Its answer changes nothing here: this report is kept whether or not it counts there.
  if p_kind = 'review' then
    perform private.act_as(p_actor);
    perform public.report_community_review(p_ref, case p_reason when 'spam' then 'spam' when 'other' then 'other' else 'offensive' end,
                                           p_detail);
  end if;
  return 'received';
end $$;

-- The admin inbox: one bounded page of one state (new: the longest waiting first; handled: the latest first), with the
-- counts per state and how many different people have reported the same person.
create function public.admin_content_reports(p_status text, p_limit int, p_offset int) returns jsonb
  language plpgsql stable security definer set search_path = '' as $$
begin
  if coalesce(p_status, '') not in ('new', 'handled') or p_limit is null or p_limit < 1 or p_limit > 100
     or p_offset is null or p_offset < 0 or p_offset > 1000000 then
    raise exception 'invalid_arguments' using errcode = '22023';
  end if;
  return jsonb_build_object(
    'counts', (select jsonb_build_object('new', count(*) filter (where c.status = 'new'),
                                         'handled', count(*) filter (where c.status = 'handled'))
                 from private.content_reports c),
    'rows', (select coalesce(jsonb_agg(jsonb_build_object(
                       'id', r.id, 'kind', r.kind, 'refId', r.ref_id, 'reason', r.reason, 'detail', r.detail,
                       'content', r.content, 'subjectId', r.subject_id, 'reporterId', r.reporter_id,
                       'subjectReporters', (select count(distinct coalesce(o.reporter_id, o.id)) from private.content_reports o
                                             where o.subject_id = r.subject_id),
                       'status', r.status, 'createdAt', r.created_at, 'handledAt', r.handled_at, 'note', r.note)
                     order by r.pos), '[]'::jsonb)
               from (select c.*, row_number() over (order by case when p_status = 'new' then c.created_at end,
                                                              c.handled_at desc, c.id) as pos
                       from private.content_reports c where c.status = p_status
                      order by pos limit p_limit offset p_offset) r));
end $$;

-- An admin's decision, or its undoing (p_status 'new'). False: no such report (any more). The server checks the admin.
create function public.admin_set_content_report(p_report uuid, p_status text, p_admin uuid, p_note text default null)
  returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if p_report is null or p_admin is null or coalesce(p_status, '') not in ('new', 'handled') then
    raise exception 'invalid_arguments' using errcode = '22023';
  end if;
  -- reopening beside a newer open report of the same person about the same thing: that one already stands
  if p_status = 'new' and exists (
       select 1 from private.content_reports c join private.content_reports o
           on o.reporter_id = c.reporter_id and o.kind = c.kind and o.ref_id = c.ref_id and o.status = 'new' and o.id <> c.id
        where c.id = p_report) then
    return false;
  end if;
  update private.content_reports c
     set status = p_status,
         handled_at = case when p_status = 'handled' then clock_timestamp() end,
         handled_by = case when p_status = 'handled' then p_admin end,
         note = case when p_status = 'handled' then nullif(btrim(left(btrim(p_note), 500)), '') end
   where c.id = p_report;
  return found;
end $$;

-- Retention: 6 months after it was handled, 12 months after it was made at the latest. Returns how many reports went.
-- The delivery notes of recommend_wine_once go in the same run, after 7 days.
create function public.content_reports_purge() returns int
  language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  delete from private.content_reports c
   where c.handled_at < now() - interval '6 months' or c.created_at < now() - interval '12 months';
  get diagnostics n = row_count;
  delete from private.recommendation_sends s where s.created_at < now() - interval '7 days';
  return n;
end $$;

-- ---- 4. A recommendation that arrives once -------------------------------------------------------------------------
-- recommend_wine for p_actor, with a key the app makes for one submission (the same key for every recipient of it).
-- The same key and recipient again, also at the same moment, sends nothing, costs no budget and answers the id of the
-- first with "repeated": true. A refusal keeps nothing, so the same key can be tried again. {"id": uuid, "repeated": bool}
create function public.recommend_wine_once(p_actor uuid, p_friend uuid, p_vintage uuid, p_note text, p_key uuid) returns jsonb
  language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if p_key is null then raise exception 'invalid_arguments' using errcode = '22023'; end if;
  perform private.act_as(p_actor);
  if p_friend is null or not exists (select 1 from auth.users u where u.id = p_friend) then raise exception 'not_found'; end if;
  insert into private.recommendation_sends (sender_id, recipient_id, key) values (p_actor, p_friend, p_key)
    on conflict do nothing;
  if not found then
    select s.recommendation_id into v_id from private.recommendation_sends s
     where s.sender_id = p_actor and s.recipient_id = p_friend and s.key = p_key;
    return jsonb_build_object('id', v_id, 'repeated', true);
  end if;
  v_id := public.recommend_wine(p_friend, p_vintage, p_note);
  update private.recommendation_sends s set recommendation_id = v_id
   where s.sender_id = p_actor and s.recipient_id = p_friend and s.key = p_key;
  return jsonb_build_object('id', v_id, 'repeated', false);
end $$;

revoke all on function public.block_person(uuid, uuid), public.unblock_person(uuid, uuid), public.blocked_people(uuid),
  public.submit_content_report(uuid, text, uuid, text, text), public.admin_content_reports(text, int, int),
  public.admin_set_content_report(uuid, text, uuid, text), public.content_reports_purge(),
  public.recommend_wine_once(uuid, uuid, uuid, text, uuid)
  from public, anon, authenticated;
grant execute on function public.block_person(uuid, uuid), public.unblock_person(uuid, uuid), public.blocked_people(uuid),
  public.submit_content_report(uuid, text, uuid, text, text), public.admin_content_reports(text, int, int),
  public.admin_set_content_report(uuid, text, uuid, text), public.content_reports_purge(),
  public.recommend_wine_once(uuid, uuid, uuid, text, uuid)
  to service_role;

-- Every day at 03:23 UTC. On Supabase pg_cron is available; elsewhere (plain Postgres in tests and CI) it is skipped
-- with a warning, as in 20270102000083.
-- Verify after running: select jobname, schedule, active from cron.job where jobname = 'content-reports-purge';
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('content-reports-purge', '23 3 * * *', 'select public.content_reports_purge()');
  else
    raise warning 'pg_cron is not available: old reports are not deleted. Schedule public.content_reports_purge() daily (docs/MIGRATIONS.md, "Release 0086").';
  end if;
exception when others then
  raise warning 'could not schedule the purge of reports (%): schedule public.content_reports_purge() daily by hand (docs/MIGRATIONS.md, "Release 0086").', sqlerrm;
end $$;
