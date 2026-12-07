# ADR-010 — Shared racks: one physical rack, several households, every bottle its own owner

Status: accepted for the foundation (2026-11-23); the owner's decisions of 2026-12-06 are built in (§12). Builds on
ADR-001 (slot identity), ADR-005 (API conventions) and ADR-008 (conditional moves). Migration
`20261216000066_shared_racks.sql`; **not applied to production**, and every route is closed there unless the owner
opens the closed pilot (§9).

## 1. The problem

Three CELLR users from three separate households share one office rack of about sixty bottles. Each of them must see
and use the same physical rack while every bottle stays one person's own. Everything in CELLR is scoped to a
household: `bottles`, `cellar_locations` and the rest are readable and writable only by the members of the household
that owns the row (row level security through `private.my_household_ids()`), and `bottles` carries the composite
foreign key `(location_id, household_id) → cellar_locations (id, household_id)`, so a bottle can never stand in a
place of another household. Both stay exactly as they are. A shared rack is therefore **not** a shared household and
not a `cellar_locations` row.

## 2. Decisions

1. **A shared rack is its own entity** (`private.shared_racks`) with the layout vocabulary of a templated place:
   kind, template, slot semantics, rows, columns, cell capacity, appearance, under the same limits as migration 0043.
   The server validates a layout with the domain's `StorageConfigSchema`, and a rack is read through `resolveStorage`,
   so the existing renderer can draw it from a `ResolvedStorage`. A shared rack always has a template (it is new:
   there is no legacy form). Temperature zones are not part of this foundation (§10).
2. **A bottle in a shared rack stays an ordinary `public.bottles` row in its owner's household**, with
   `location_id` null. It stays in that person's cellar, statistics, export and drink flows under the untouched
   household policies. Where it stands in the shared rack is one row of `private.shared_rack_placements`.
3. **One authoritative occupancy model.** `shared_rack_placements` has a unique index on the whole spot
   `(rack_id, loc_row, loc_col, loc_index)` and a unique index on `bottle_id`: no spot holds two bottles and no
   bottle stands on two spots, whatever runs at the same moment. A trigger keeps every placement inside the rack's
   layout; the index is 1 while depth is off (the switch of migration 0043, `private.cellar_settings`).
4. **The tables are in the `private` schema, with row level security on, no policy and no grant to any API role.**
   PostgREST does not expose `private`. Every read and every write goes through a `SECURITY DEFINER` function in
   `public` (empty `search_path`) that takes the person from `auth.uid()` and nothing else, and checks that person's
   **active** membership inside the transaction.
5. **Four identities, four columns, never one standing in for another** (§3).
6. **Nobody passes an identity.** No function takes an actor or an owner as an argument. The owner of a placement
   is the person who placed the bottle, who must be a member of the household the bottle belongs to. There is no
   function that changes a placement's owner.
7. **Cross-household reads are a narrow projection** (§5): what a person standing at the rack sees.
8. **History is append-only** (`private.shared_rack_events`): no grant to anyone, and a trigger that refuses every
   update, delete and truncate except a few exceptions that each prove themselves from the data (§15.4): a person is
   forgotten when their account goes, when they leave the rack, or by a granted erasure or objection; a name is brought
   up to date only to the current one; a line older than 36 months is aged; a settled archived rack goes whole after
   24 months (§15).
9. **The private cellar and the shared rack cannot disagree.** A trigger on `public.bottles` ends a shared placement
   in the same transaction in which the bottle is given a private place, leaves the cellar (opened, gifted, removed)
   or is deleted, and writes the attributed event. For a bottle that is not in a shared rack it is one index probe
   and nothing else; it takes no lock and cannot fail a private flow.
10. **A gate of its own, closed everywhere but a development server, a preview, and the closed production pilot for
    named people** (§9).

## 3. The four identities

| Identity               | Where                                                                         | Set by                                            | Can it change?                                |
| ---------------------- | ----------------------------------------------------------------------------- | ------------------------------------------------- | --------------------------------------------- |
| Household membership   | `public.household_members` (unchanged)                                        | household RPCs                                    | as today; unrelated to racks                  |
| Rack membership        | `private.shared_rack_members` (per **user**: role, status)                    | accepting an invitation; creating a rack          | role change, leave, removal: by function only |
| Bottle owner (in rack) | `shared_rack_placements.owner_user_id` (+ `owner_name`)                       | the placing call: always `auth.uid()`             | never; a placement ends, it is not re-owned   |
| Bottle creator         | `public.bottles.added_by` (unchanged)                                         | the insert default                                | no                                            |
| Actor                  | `shared_rack_events.actor_id` (+ `actor_name`), `placements.placed_by`        | `auth.uid()` of the call or of the private change | no (append-only)                              |
| Taker / consumer       | the actor of `bottle_taken_out`; of `bottle_opened` (and `bottles.opened_by`) | `auth.uid()`                                      | no                                            |

The owner of a bottle _record_ is still a household (as everywhere in CELLR). The owner _in the rack_ is a person:
the member who put it there. Someone else from that person's household can still act on the bottle through the
household's own cellar (they own the record too). If that person is in the rack, the change is attributed to them
as actor. If they are **not** in the rack, the rack's history names no actor at all: it says that it happened,
whose bottle it was, and `"by": "owners_household"`. People of other households are not told who in someone's
household opened a bottle at home (§14, S1).

## 4. Permissions

A plain member may reorganise the rack and take out their own bottles; only an owner (in the screens: a manager of
the rack) manages the rack and its people, and records taking out someone else's bottle; nobody changes whose bottle
it is.

| Action                                                      | Rack owner                                             | Member | Bottle's household (not a member) | Anyone else |
| ----------------------------------------------------------- | ------------------------------------------------------ | ------ | --------------------------------- | ----------- |
| Read rack, members, bottles (projection), events            | yes                                                    | yes    | no (404)                          | no (404)    |
| Rename, change layout, archive, restore                     | yes                                                    | 403    | 404                               | 404         |
| Invite, cancel an invitation, list the rack's invitations   | yes                                                    | 403    | 404                               | 404         |
| Change a role, remove a member                              | yes                                                    | 403    | 404                               | 404         |
| Leave                                                       | yes, unless the last owner                             | yes    | —                                 | —           |
| Place a bottle of **one's own household** on a free spot    | yes                                                    | yes    | 404                               | 404         |
| Move any bottle to a free spot of the same rack             | yes                                                    | yes    | 404                               | 404         |
| Record "I took this bottle out": one's own bottle           | yes                                                    | yes    | 404                               | 404         |
| Record "I took this bottle out": someone else's bottle      | yes                                                    | 403    | 404                               | 404         |
| Withdraw one's own bottle (end the placement)               | yes                                                    | yes    | **yes**                           | 404         |
| Mark a bottle opened / gifted / removed, edit it, delete it | only its household, through the existing private flows |        |                                   |             |
| Change a placement's owner, act as someone else             | nobody                                                 | nobody | nobody                            | nobody      |

- **Who may take a bottle out** (owner decision 2026-12-06): the bottle's owner in the rack, or an owner of the
  rack. `shared_rack_take_out` answers a plain member who names someone else's bottle `forbidden` (403 in the API,
  "Only the bottle's owner or an owner of this rack can take it out.") and changes nothing; a non-member still gets
  `not_found`. A bottle whose owner's account was deleted has no owner in the rack any more: only an owner of the
  rack, or the bottle's own household (withdraw), can end it. The screens do not offer "Take out" on someone else's
  bottle to a plain member, and ask for an explicit confirmation before every taking-out. Who may MOVE is unchanged.
- **Taking a bottle out is not consuming it.** There is no automatic right to consumption. `shared_rack_take_out`
  ends the placement and writes `bottle_taken_out` naming the actor and the owner. The owner's `bottles` row is not
  touched: status, household and every private column stay as they were, and the bottle shows in the owner's cellar
  without a place. The owner decides what happened to it, through their own flows.
- Anything the caller is not an active member of is **404, never 403**: an id says nothing about what exists.
- An **archived** rack is read-only except for taking bottles out, withdrawing, leaving and removing members.

## 5. The projection: what is shared and what is not

`shared_rack_bottles(rack)` returns, per placement: the placement id, the whole spot, the owner (user id, display
name, whether still a member), whether it is the caller's, and of the wine: producer, name, vintage year, type
(colour), region, country code and bottle format. Who placed it, when, and when it was last moved are history: they are
given only when that happened at or after the caller's own latest joining, and are null otherwise (§6).

Members see each other's display name and account name (`@name`), nothing else of a profile.

Deliberately **not** shared, by not being selected anywhere: purchase price, currency, where and when it was bought,
notes, ratings and tastings, drink windows and valuations, the household id, the private location, label photos, the
ids of the wine and vintage, and anything about a bottle that is not in this rack. **Label photos are not shared in
V1** (owner decision 2026-12-06): no shared-rack function takes or returns an image id, a storage path or anything
else that points at a picture (pinned by the permission suite on the functions' signatures, by the red-team suite
with real label photos on the bottles, and by the API spec); the screens draw a label from the names. The **bottle id** is returned only
to members of the bottle's own household; everyone else addresses a bottle by its **placement id**, a handle that
exists only inside the rack.

A wine someone entered themselves is private to their household in the catalogue; its name and producer are shown
to the other members for the bottles that person put in the rack, and for nothing else. That is the label on a
bottle they can pick up. Label photos are household files behind household-scoped storage policies; serving them
across households would need a new decision (§10).

## 6. History

`private.shared_rack_events`: `seq` (identity; the order, inside the database only), `id` (a random uuid: a line's
public name and the paging cursor), rack, type, `occurred_at`
(`clock_timestamp()`), actor, bottle owner, subject (for membership events), placement id, bottle id, from and to
spot, and **snapshots**: the actor's, owner's and subject's display names (each only next to the reference to an
existing account: a check constraint per pair), the wine as it read then, and a small `detail` object (a reason, a
new role, a rack's new name; never a person's name).

**Who reads which part** (owner decision 2026-12-06): every member, owners included, reads the history only from
the moment their CURRENT membership began (`shared_rack_members.joined_at`, set with `clock_timestamp()` behind the
rack's lock when they accept, so the line that says they joined is the first they see). Someone who left and came
back sees from their latest joining. `shared_rack_events` applies it to every filter (owner, actor, placement,
bottle), to the paging cursor and to the lookup of a placement; `shared_rack_move` and `shared_rack_take_out` answer
`gone` only for a placement the caller's own window knows of (otherwise `not_found`, as for any id), so no answer or
count says anything about the time before. Owners are not excepted: nothing an owner does needs the earlier lines
(managing people and the layout reads the rack as it is now), and an exception would make the rule depend on a role
that can be handed over.

The same window holds for everything else a member reads (review S-1 and N-1, 2026-12-06):

- **What a new member sees of the rack as it stands, in full:** the rack (name, layout, look, whether archived), which
  bottles stand where, whose each is (the owner's account and current name, and whether they are still a member),
  each label (producer, wine, vintage, colour, region, country, format), who is a member now and in which role, the
  counts of members and bottles, and, for an owner, the open invitations.
- **What is history, and so shown only when it happened at or after their joining** (null otherwise): who placed a
  bottle and when, when it was last moved (`shared_rack_bottles`); when another member joined
  (`shared_rack_members`; those who joined before are listed after the owners in no order that says when); when the
  rack was made and last changed (`shared_racks`); invitations that were answered or cancelled (`shared_rack_invitations`,
  for owners; open ones are the present and always shown).
- **No number counts anything.** A line of history is named by a random `id`, never by `seq` (one sequence for all
  racks: it would count lines of other racks and lines from before someone joined); the cursor is that id, and a
  cursor outside the caller's window gives nothing. The rack's `revision` (the If-Match of a layout save) is a new
  random value on every change, not a counter.
- What stays outside the window on purpose: `my_shared_rack_bottles` gives the time a bottle of MY OWN household was
  put in a rack (that household's own fact), and `occurred_at` of lines inside the window.

Types: `rack_created`, `rack_renamed`, `rack_layout_changed`, `rack_archived`, `rack_restored`, `member_joined`,
`member_left`, `member_removed`, `member_role_changed`, `bottle_placed`, `bottle_moved`, `bottle_taken_out` (a member,
through the rack), `bottle_withdrawn` (the owner's side, without the rack), and from the owner's private cellar:
`bottle_relocated` (given a private place), `bottle_opened`, `bottle_gifted`, `bottle_removed` (status removed, or the
record deleted: `detail.reason`). Invitations are not events: the invitation rows are their own record, and a
decline is nobody else's business.

**Append-only**: no role has any privilege on the table, and a trigger refuses UPDATE, DELETE and TRUNCATE for every
role, the table's owner included. The first exception: `actor_id`, `owner_id` and `subject_id` reference `auth.users`
with `ON DELETE SET NULL`, so that **history never blocks deleting an account**, and the name next to each reference
goes with it (owner decision 2026-12-06, §15). The trigger lets that through: an update that clears references, each
only to NULL and only when the account it named no longer exists, in which a name changes only together with its own
reference and only to NULL, and in which nothing else changes; it then sets those names to NULL itself (the foreign
key's own update asks for the reference only). The privacy decisions added the other exceptions, each proved the same
way from the data (§15.4): a person who is no longer an active member of the rack, or whose erasure or objection was
granted, is forgotten the same way; a name is rectified only to the person's current name; lines older than 36 months
are aged; a settled archived rack goes whole. A living account's name or
reference, any other column, a no-op update, a DELETE and a TRUNCATE are refused for every role. Check constraints
make the result structural: no line can carry a name without the reference to an existing account, not even one the
table's owner inserts by hand. The red-team suite proves the exception narrow, also with a reference left dangling on
purpose (§14, `99_shared_racks_redteam.test.sql` G5–G6).

`member_joined` no longer records who invited the person: that name had no reference of its own and could not have
been taken out when the inviter's account is deleted. The invitation rows still say it, live, while that account
exists.

A rack is never deleted (it is archived), so its history has no cascade to fall to.

## 7. Lifecycles

**Invitation.** An owner invites an existing user by user id; the id comes from the existing exact-match search
(`find_person`: an exact account name or friend code, rate limited). No new lookup exists, and inviting is not tied
to being friends (a friendship shares ratings by default; colleagues sharing a rack should not have to). `pending` →
`accepted` | `declined` | `cancelled`; a pending invitation past `expires_at` (14 days) is expired and can no longer
be accepted. One pending invitation per rack and person. After a decline that person is not asked again for 7
days: not for that rack by anyone, and not by the same inviter for any rack. One person has at most three open
invitations to another, over all racks (§14, S4). Before accepting, the invited person sees the rack's name and who invited them, nothing else.

**Membership.** `active` → `left` (own choice) | `removed` (by an owner). Either ends all access at once: the next
call, including one from a client that still shows the rack, is answered 404. A former member can be invited again.
Pending invitations issued by someone who stops being an owner are cancelled. Archiving a rack cancels its open invitations.

- **The last owner cannot leave.** They hand the role over explicitly (promote someone, then leave) or archive the
  rack. A role change that would leave no owner is refused. Nothing is ever transferred silently.
- **Leaving or being removed does not move bottles.** They stay that person's bottles in their own household. Their
  placements stay as physical facts, shown to the remaining members with the former member's name, until someone
  records taking them out, or the owner ends them from their own side: by `shared_rack_withdraw_bottle`, or simply by
  using the bottle in their own cellar (§2.9). No bottle is orphaned, none changes owner.
- **Account deletion.** The membership rows go with the account (a `member_removed` event with reason
  `account_deleted` is written, naming nobody). The invitations that person sent for that rack and nobody answered
  are cancelled, and the invitations sent TO them go with the account. If the account was the last owner, the rack is
  **archived** in the same transaction (`rack_archived`, reason `owner_account_deleted`; owner decision 2026-12-06:
  kept), whether or not other members remain: those who remain keep reading it and can take their own bottles out,
  nobody is made owner behind their back, and a rack nobody is left in does not stay looking as if it were in use.
  Bottles of households that are deleted with the account end their placements through the bottle trigger; a bottle
  whose household lives on (shared with someone else) stays where it stands, with no owner and no name in the rack.
  Only an owner of the rack can record taking such a bottle out (it is nobody's in the rack any more). **If the
  deleted account was the last owner** (the rack is then archived), no member can record its taking-out at all: only
  the bottle's own household can end it, by withdrawing it or by using the bottle in their own cellar. Accepted as low
  impact: the rack is archived, and the bottle's household keeps full control of it (review N-3, 2026-12-06).
- **An archived rack whose last owner is gone stays archived and read-only.** Nobody can restore it: restoring is an
  owner's, and no one is made owner behind anyone's back (owner decision 2; no claim or promotion is built). Each
  household takes its own bottles home: the remaining members take out their own (allowed in an archived rack) and
  may leave; every other bottle is withdrawn by its own household, which is always possible without being in the rack.
  **No placement can be stuck:** a bottle always belongs to a household, a household without people is deleted (and
  its bottles with it, each ending its placement with a line of history), and every person of a bottle's household
  can withdraw it (`shared_rack_withdraw_bottle` needs no rack membership and works in an archived rack). Proved in
  `99_shared_racks.test.sql` §16 and §16b (with an invariant over every placement) and the API spec ("no bottle is
  ever stuck").
  Every line of history stays; the references to that person and their names are cleared together (§6, §15). Leaving
  or being removed does the same for that rack, while the account stays (§15.2).
  Deleting an account is never blocked by a shared rack.

**Placement.** `placed` → (`moved`)\* → ended by exactly one of: `taken_out`, `withdrawn`, `relocated`, `opened`,
`gifted`, `removed`. A placement row exists exactly while the bottle stands in the rack.

## 8. Threat model

The attacker is a signed-in user who calls PostgREST directly with their own token, and knows any id they like.

| Attack                                                          | What stops it                                                                                                                                                                                                                              |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Reading or writing the new tables directly                      | `private` schema (not exposed), RLS without policy, no grant.                                                                                                                                                                              |
| A non-member calling any function with a known rack id          | Every function checks active membership first; reads return nothing, writes answer `not_found`. Same answer as for an id that does not exist.                                                                                              |
| A member reading another member's private cellar                | No existing policy, grant or function is changed. The projection selects named columns of bottles **that have a placement in this rack**, and nothing else joins to another household.                                                     |
| Placing a bottle one does not own (forged ownership)            | `shared_rack_place` requires the caller to be a member of the bottle's household; the owner is `auth.uid()`, not an argument.                                                                                                              |
| Forging the actor or the owner                                  | No such parameters exist. PostgREST refuses unknown arguments.                                                                                                                                                                             |
| Changing a bottle's owner, status or household through the rack | No function writes those. The only write to `bottles` is taking the caller's **own** bottle off its private place when it is put into the rack.                                                                                            |
| A removed member's stale client or in-flight mutation           | Every write locks the rack row, then reads the caller's member row `FOR SHARE` requiring `active`. A removal holds the rack lock: a mutation either committed before it or is refused.                                                     |
| Two people on one spot; a move against a take-out               | All writes to one rack are serial (the rack row lock); a move and a take-out are conditional on the spot the caller saw (`stale`). The unique indexes are the backstop.                                                                    |
| Rewriting or deleting history                                   | No privilege, and the append-only trigger, for every role.                                                                                                                                                                                 |
| Accepting an invitation twice, or someone else's                | The invitation is re-read under the rack lock; only its addressee, only while pending and not expired.                                                                                                                                     |
| Enumerating users through invitations                           | Invitations take a user id only (unguessable); the exact-match search is the existing rate-limited one; invitations are rate limited and capped per rack.                                                                                  |
| Flooding the permanent history                                  | A per-person write budget inside the database (`shared_rack_write`), a cap on racks, members and pending invitations.                                                                                                                      |
| A malicious member taking out everyone's bottles                | Refused: a plain member takes out only their own (`forbidden`, owner decision 2026-12-06). An owner of the rack may; never changes the record; attributed.                                                                                 |
| A malicious member moving everyone's bottles                    | Allowed on purpose (the physical rack allows it too). It never changes anyone's bottle record, and it is attributed while they are a member (36 months at most, §15). An owner removes the member.                                         |
| Reading what happened before one joined                         | Every read and answer of history is limited to the caller's own window (§6), by filter, cursor, lookup and outcome.                                                                                                                        |
| Erasing someone else's name from history, or keeping a gone one | Each exception of the append-only trigger proves itself from the data (the account gone, the person no longer a member, a granted request, the line's age: §15.4); check constraints forbid a name without its existing account (§6, §15). |
| Injecting SQL or hijacking a definer function                   | Static SQL only, `search_path = ''`, every object schema-qualified.                                                                                                                                                                        |

Not defended here, by design: a member lying about physical reality (recording a take-out that did not happen); the
service role and the database owner (operators), who are trusted as everywhere in CELLR.

## 9. Rollout

- **The gate** `CELLR_SHARED_RACKS` (`lib/shared-racks-gate.ts`), read on the server only. Open only when it is
  exactly `1` **and** the deployment is `next dev` or a Vercel preview. Writes need, in addition, a database known
  not to be production (`lib/smart-cellar-write-target.ts`: loopback, or the declared test host). On a production
  deployment, and on any build that cannot be told, every route answers 404, whatever is set. Independent of the
  Smart Cellar gates.
- **Production: a closed pilot first, then a separate owner GO** (owner decision 2026-12-06). The gate has ONE
  production clause: on the AUTHORIZED production release (`lib/smart-cellar-release.ts`: a Vercel production
  deployment that declares, exactly, the production database it connects to), with `CELLR_SHARED_RACKS=1`, it opens
  for the signed-in people named in `CELLR_SHARED_RACKS_PILOT_USER_IDS` and for nobody else. The list follows the
  rules of every named-person list in CELLR (`CELLR_ADMIN_USER_IDS`, `CELLR_SCAN_BETA_USER_IDS`): Supabase Auth user
  ids, comma-separated, at most 50; unset, empty or one malformed entry is nobody; there is no wildcard. It is
  decided per request on the server from the session's user (`getSharedRacksAccess(ctx.userId)`; the pages pass the
  same), never from the client. Everyone else on production is exactly as before: every route 404, nothing rendered,
  requested or downloaded. The release clause is what authorizes writing to that database, as it is for Smart
  Cellar. **Unset, it is closed for everybody: merging this changes nothing on production.** Opening the pilot is
  setting the two variables plus applying the migration by `docs/MIGRATIONS.md` §2, by the owner; opening it for
  everyone is a further reviewed change of `lib/shared-racks-gate.ts`. None of that is part of this work, and no
  variable was set anywhere.
- **The migration is additive**: new tables in `private`, new functions, one new trigger on `public.bottles` (a no-op
  for every bottle that exists). No existing table, policy, grant, constraint or function changes.
- **Rollback is the gate.** With `CELLR_SHARED_RACKS` unset the routes are 404 for everyone (the pilot included)
  and nobody can create a rack; with no placement rows the trigger does nothing. The data stays. Removing a person
  from the pilot list closes it for them at the next request. Removing the objects is spelled out in the migration's
  header and is only for a database where no rack was ever used.

## 10. Not in this foundation

- (Screens came in the second run: `SHARED-RACKS-REPORT.md` §9, and §13 below.)
- No temperature zones for a shared rack; no depth (cell capacity above 1 is refused while the switch is off).
  The switch is a kill switch for a rack that is already deep as well: with it off, `shared_rack_place` and
  `shared_rack_move` answer `depth_not_enabled` for any index above 1 and write nothing, and a layout cannot be
  made deep or deeper. The way out stays open: a bottle at the back still moves to an index-1 spot and is still
  taken out or withdrawn. A stored depth is left as it is (changing it would need the bottles moved first).
- No swap of two bottles in one step (two moves through a free spot do it).
- No label photos across households (owner decision 2026-12-06: not in V1), no shared art by wine id.
- No push notifications for invitations or activity.
- Export version 1 does not say that a bottle stands in a shared rack (it is exported as a bottle without a place).
  Version 2 does, where Shared Racks is open for the person, in its own `sharedRacks` section (§15).

## 11. Alternatives rejected

| Alternative                                                                  | Why not                                                                                                                                                                                                 |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A shared **household** for the rack                                          | Bottles would be owned by the group, visible with price and notes, counted in nobody's own cellar; leaving would orphan them. The opposite of the requirement.                                          |
| A `cellar_locations` row readable by several households                      | Needs the composite foreign key gone and the household policies on `bottles` and `cellar_locations` widened: the global weakening that is ruled out.                                                    |
| Copies of each bottle in a rack-owned table                                  | Two records of one bottle that drift apart; consuming it at home would leave a ghost in the rack.                                                                                                       |
| Public tables with member `SELECT` policies                                  | Two authorisation layers (policies and functions) to keep in step; the convention that the service role has every privilege on public tables contradicts an append-only log; more exposed surface.      |
| Ownership as a parameter ("this is Bob's bottle")                            | Forgeable by construction. The owner is whoever placed it, and must own the record.                                                                                                                     |
| Requiring friendship to invite                                               | Couples a rack to sharing ratings and taste. The same exact-match search is reused without the friendship.                                                                                              |
| Ending a member's placements automatically when they leave                   | Would record something that did not physically happen. The bottles are still in the rack.                                                                                                               |
| Transferring the rack to the oldest member when the last owner disappears    | A silent transfer of control. Archiving changes nobody's rights upward.                                                                                                                                 |
| Blocking account deletion while someone is the last owner (as households do) | Possible, and friendlier to the others, but it needs the account screen to explain it; the owner chose archiving (decision 2, 2026-12-06). The database never blocks.                                   |
| One optimistic `UPDATE` per move without a rack lock                         | Works for one bottle, but a removal racing a mutation, and layout changes racing placements, each need their own reasoning. One lock per rack makes every interleaving serial; a rack is a small thing. |

## 12. Decisions (owner, 2026-12-06)

The open decisions of the first run, as the owner decided them, and what was built or changed for each. Every one is
pinned by a test named here.

1. **Taking out someone else's bottle: only the bottle's owner or a rack owner (manager).** A plain member takes out
   only their own bottles. Changed: `shared_rack_take_out` answers `forbidden` (never an exception; a non-member still
   gets `not_found`); the domain has `takeOutOthers` (owners only) and `canTakeOutSharedRackBottle`; the service says
   403 "Only the bottle's owner or an owner of this rack can take it out."; the screens offer "Take out" only where it
   is allowed, always behind an explicit confirmation, and the history names actor and owner as before. No automatic
   right to consumption: a taking-out never touches the owner's bottle row (status, owner, household), pinned again.
   Moves are unchanged (any member). Tests: `99_shared_racks.test.sql` §8, red team D3,
   `scripts/db-shared-racks-concurrency.sh` steps 2, 2b (a manager's taking-out racing their demotion) and 7,
   `shared-racks.test.ts`, `service.test.ts`, `e2e/shared-racks-api.spec.ts`.
2. **The last owner deletes their account: the rack is archived.** Already built; kept and verified
   (`99_shared_racks.test.sql` §16, also with nobody left in the rack).
3. **Names after account deletion: remove the names, keep the events.** Changed: the append-only trigger's one exception now
   clears the name next to each reference that an account's deletion clears, and only that (§6); check constraints
   forbid a name without its existing account in the history and in the placements; the placements' owner name goes
   with the owner's account; a member's name is no longer copied into the membership row; `member_joined` no longer
   records the inviter's name; the invitations a deleted owner sent for a rack are cancelled. The screens show a
   person without a name as "a former member" / "een oud-lid". Privacy and retention: §15. Tests:
   `99_shared_racks.test.sql` §16, red team G5–G6 and H.
4. **Label photos: not shared in V1.** Already so; verified and pinned: no shared-rack function's arguments or
   columns point at a picture (`99_shared_racks.test.sql` §5), real label photos on every red-team bottle never reach
   another household (red team D2), the API spec puts a label photo on a bottle in the rack and finds neither its id
   nor its path in any shared-rack answer.
5. **Inviting: only rack owners (managers).** Already built; pinned (`99_shared_racks.test.sql` §3 "a member cannot
   invite", `shared-racks.test.ts`).
6. **History: new members see events from their joining onwards**, owners included, from the latest joining after
   leaving and coming back. Changed: `shared_rack_events` and the `gone` answers of move and take-out (§6);
   `joined_at` is set at the moment of joining. Tests: `99_shared_racks.test.sql` §10b (by id, filter, cursor and
   answer; owners too; after leaving and coming back; the count is exactly the window), the API spec.
7. **Limits: kept.** 12 members and 20 open invitations per rack, 20 racks per person, 14 days to accept (and the
   7-day quiet after a decline, three open invitations from one person to another). Pinned in the database suite
   and in `shared-racks.test.ts` (`SHARED_RACK_LIMITS`).
8. **Inviting without friendship: allowed** (with the per-inviter cool-down and the cap of three, §14 S4). Kept.
9. **Production: a closed pilot first, then a separate owner GO.** Built: the pilot clause of §9, closed by default
   (`CELLR_SHARED_RACKS_PILOT_USER_IDS` unset = nobody). Tests: `lib/shared-racks-gate.test.ts` (production without
   ids, with another person's id, with malformed ids, for a listed person, the kill switch, a production that is not
   the authorized release; previews and `next dev` unchanged), the API spec (a listed person and anyone else get 404
   on a production build that is not the authorized release), the screens' spec (no chunk on such a build).

## 13. What the screens settled (second run)

- **Where a shared rack lives in the product**: in the cellar's 3D view, as one more place in the row of places,
  marked as shared in words. Not a separate area of the app: it is a rack one walks up to like one's own.
- **What a member sees of another's bottle** stayed exactly the projection of §5. The panel adds nothing: wine,
  vintage, kind, format, owner, who placed it and when. No photo.
- **The owner filter never moves or hides a fact**: it is local to the screen, a spot stays taken whatever the
  filter shows, and the flat grid says of a dimmed bottle that it is still in the rack.
- **Taking out is said to be what it is before it is recorded**, and is offered only where it is allowed (owner
  decision 2026-12-06): on one's own bottle to every member, on someone else's only to an owner of the rack; always
  behind the confirming sheet. The follow-up for one's own bottle is one's own cellar's flows, offered after, never
  merged into it.
- **A person whose account was deleted** is shown as "a former member" / "een oud-lid", in the history, on the
  bottle and in its sentences (owner decision 2026-12-06, §15); the history sheet says that it shows what happened
  since one joined (§6).
- **A bottle that stood there before one joined** shows where it stands, whose it is and its label; for who put it
  there and when, the panel says "Before you joined" / "Voordat je erbij kwam" (review S-1, §6).
- **A bottle of a deleted last owner whose household lives on** (the rack archived) is offered to nobody to take out:
  only its household can withdraw it (review N-3, §7). The screens add nothing for it.
- **The last-owner rule is explained before the request**: the Leave button is not offered to the last owner; the
  sentence in its place says what to do instead.
- **A removed member's screen shows nothing of the rack** once the server says so, not even what it had loaded.
- **Label photos are not shared in V1** (owner decision 4, 2026-12-06): the screens draw labels from names.

## 14. After the independent security review

The review (red-team suite `supabase/tests/99_shared_racks_redteam.test.sql`, kept in the repository) found no
blocker. These were changed in migration 0066 itself (it is applied nowhere):

- **S1 Who is named in the history.** The trigger on `bottles` and `shared_rack_withdraw_bottle` wrote `auth.uid()`
  as the actor, also for someone of the owner's household who never joined the rack. Now the actor is recorded only
  when that person is an active member of the rack; otherwise `actor_id` and `actor_name` are null and
  `detail.by = "owners_household"`. The owner's name stays. A former member withdrawing their own bottle is such a
  case too: the history says it was withdrawn by the owner's household.
- **S4 Invitations nobody asked for.** Anyone who learns a user id through the exact search could put a rack name
  and their own name in that person's list. **Decision (owner-reversible): being friends stays NOT required.** A
  friendship in this app shares one's ratings, taste and (when chosen) cellar with the friend; requiring it would
  make colleagues who share a rack expose their own cellars to each other, the opposite of what a shared rack is
  for. Instead: a decline quiets that inviter for a week for all their racks (not only the rack declined), one
  person has at most three open invitations to another, and the hourly budget (30) stays. The alternative, friends
  only, is one condition in `shared_rack_invite` if the owner prefers it.
- **S3 A private action can wait for a rack call.** Contract: a household's own action on a bottle that stands in
  a shared rack (opening it, giving it a place, deleting it) can wait for **at most one** shared-rack call that is
  working on that same bottle at that moment; it is never refused and never deadlocks. Through the API each call is
  one short transaction. A bottle that is not in a shared rack never waits. The locking was not changed (no `nowait`
  in a private flow: that would turn a wait into an error); the concurrency script pins the contract with a rack
  call held open.
- **N1** The history's bottle-id filter answers only for the caller's own household's bottles (anyone else's bottle
  is followed by its placement id), so a row count cannot say whether a foreign bottle was ever in the rack.
- **N2** A rack whose last owner's account is deleted is archived also when nobody else is in it.
- **N6** The cap of 20 racks per person holds on accepting an invitation too (`too_many_racks`; the invitation
  stays open).
- **S2** (on the screens branch) A bottle of mine in a shared rack has no place in my own cellar, so my cellar
  offers it "without a place". The database rule stays as it is: giving it a place at home ends its stay in the
  shared rack, in the same transaction, and the rack's history says so (`bottle_relocated`). What changed is that
  the screens say where the bottle stands and ask before doing it. Rejected: refusing the placement at home in the
  database until the bottle is taken out of the rack first; the owner's own cellar would then depend on a rack they
  may no longer be a member of.
- **Depth kill switch** (from the review of the depth backend): the private trigger covers `public.bottles` only,
  so a shared rack made deep while depth was on would have kept accepting an index above 1 after the switch went
  off. Placing and moving now ask the switch themselves (§10).

## 15. Privacy (AVG/GDPR) and retention

This section says what the code does (migration 0066, sections 2, 3 and 8). It is an engineering account for the
owner and whoever advises CELLR on privacy; it is **not legal advice**. The legal assessment (balancing test, DPIA
screening, roles, the runbook for requests, residual identifiers, and the table per data category) is in
[`SHARED-RACKS-PRIVACY-ASSESSMENT.md`](SHARED-RACKS-PRIVACY-ASSESSMENT.md); the notice people read before they take
part is in [`SHARED-RACKS-PRIVACY.md`](SHARED-RACKS-PRIVACY.md) (in the app: its short layer in the create and accept
dialogs, its full text on `/shared-racks/privacy`, behind the same gate). Points marked **[CONFIRM: owner]** or
**[CONFIRM: lawyer]** there are proposals, not settled. Shared Racks stays closed (pilot only, §9) until they are.

### 15.1 Two categories of data

| Category                          | What                                                                                                                                                                                       | Kept                                                                                                        |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------- |
| (i) **Operational location data** | `private.shared_rack_placements`: whose bottle stands where (owner's account id and name snapshot), the spot, the label snapshot, who put it there (cleared on departure and on erasure)   | Exactly as long as the bottle stands there: it IS the rack's present state. Never released by the retention |
| (ii) **Historical personal data** | `private.shared_rack_events` (who did what, to whose bottle, when), ended rows of `private.shared_rack_members`, `private.shared_rack_invitations`, `private.shared_rack_privacy_requests` | Each by its own period (§15.3), and earlier by a departure, an account's deletion or a granted request      |
| Not personal data                 | `private.shared_rack_retention_runs`: counts per run                                                                                                                                       | 90 days                                                                                                     |

A person's own cellar (`public.bottles` with price, shop and notes; tastings, photos, favourites, wishlist; their
wine history) is never written by anything in this section. `99_shared_racks_privacy.test.sql` §11 takes a checksum of
all of it before and after a restriction, a rectification, an erasure, an objection, a leave, a removal, the operator's
removal and a retention run that ages every line: unchanged.

### 15.2 Departure: the rack forgets the person

Leaving, being removed by an owner, and the operator's removal end the membership and, in the same transaction, behind
the rack's lock (`private.shared_rack_end_membership`, then `private.shared_rack_depart`):

- every line of that rack's history that names them, as actor, owner or subject, keeps what happened, where and when,
  and no longer says who. The line of the departure itself is written after the membership ended, so it never names
  them; to the other members a removal by the operator reads as an ordinary "left" (`member_left`), never as a request;
- the bottle id goes from every line where they were the owner, and who put a bottle there is cleared;
- a stay of a bottle that is finished (its placement row is gone) and whose owner is no longer named loses its
  placement id on all its lines (`private.shared_rack_unlink`): what is left can no longer be joined into one person's
  stay. The replay of the history (`scripts/db-shared-racks-concurrency.sh` step 7b) only follows lines that still
  carry a placement id, and step 7b proves that a broken link in a linked stay is still caught;
- the ended membership row keeps only the day (UTC) it started and ended, and no longer says who ended it or who
  invited them; who removed someone, who invited someone: cleared where it is them;
- invitations: open ones from or to them in that rack are cancelled; ACCEPTED invitations to them are deleted; the
  others no longer say who sent them (a decline keeps its inviter for its week of quiet, and goes 30 days later);
- their rate-limit buckets of Shared Racks (`private.rate_events`, buckets `shared_rack_*`) are deleted, held or not
  (they are in no export, so no hold keeps them; review run 12). The retention
  also deletes every shared-rack bucket older than 24 hours (§15.3). The rest of `private.rate_events` is pruned only
  when the same person uses the same bucket again (`private.consume_rate_limit`, 0002), so a bucket never used again stays
  until the account goes: a finding outside Shared Racks (`SHARED-RACKS-REPORT.md`);
- from then on no line of that rack names them (`private.shared_rack_named`: only an active member whose account
  exists, and whose objection is not upheld, is ever named). A former member's bottle moved or taken out later is
  "a former member's" in the history;
- coming back restores nothing: their export then holds only the lines of the new stay.

**No longer named; pseudonymous, not anonymous** (review run 12, M-1). What a departure does is take the person's
name and reference out of the rack's data. That is not anonymisation in the sense of the GDPR, and the documents say
so; only a rack that the retention purged whole (§15.3 step e) is gone, which is the one irreversible case.

| Situation                                            | For the other members                                                               | For CELLR                                                                                                                                                                  |
| ---------------------------------------------------- | ----------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| a bottle of theirs still stands                      | "X (left)": named, the members must know whose it is to hand it back (category (i)) | pseudonymous: the placement keeps its owner (id and name) and its lines keep the placement id                                                                              |
| a former member's lines once the bottle has left     | name removed (the members may remember)                                             | pseudonymous while the person's own cellar record of that bottle exists: `public.bottles` keeps who opened it, when, and the wine, which can be matched to an unnamed line |
| a restricted person, or a former member under a hold | name removed (masked, moments to the minute or the day)                             | named: nothing stored changes                                                                                                                                              |
| a line past 36 months                                | name removed                                                                        | pseudonymous while the household's bottle row exists (same reason)                                                                                                         |
| a rack purged whole (24 months after it settled)     | gone                                                                                | gone: anonymous                                                                                                                                                            |

The bottle rows are the households' own cellar and are never touched by any of this (§15.1, A5). The notice says
the same in plain words: the rack no longer names you; for CELLR the lines stay pseudonymous while your own cellar
record of that bottle exists; the members may remember.

**Legal hold.** While the person has a request that holds (`private.shared_rack_held`), the departure still ends the
membership, but what their own export contains is not cleared: their references (with their names) on the lines,
the moments of their own member row, the invitations they accepted or sent; and the retention neither deletes nor
ages those. The request must be answerable with what was there when it came in. **The hold keeps only the person's
own data, and only what the answer contains** (review run 12, M-2): never another person's reference on the same
line or row, never another person's row; and, held or not, the departure clears at once what no export contains:
who put a bottle there, who ended or invited a membership (their own row and others'), an open invitation they sent
(cancelled), their rate-limit buckets, the tie of a finished stay (`private.shared_rack_unlink` has no hold check:
a held person who only moved someone else's bottle does not keep that person's stay tied), and the bottle's id on the
lines of their bottles (review run 13: the export says which wine, never which bottle row, so the hold keeps their
reference on those lines and not the id; the history's guard allows clearing it once the owner is no longer an
active member of the rack, which the members table proves). The retention's purge of a rack (step e)
follows the same scope. Closing (or refusing) the request applies everything that was held, in the same transaction
(`private.shared_rack_request_close` runs the departure for every rack the person no longer belongs to). An hourly,
idempotent sweep in the retention (step s, at most 500 person-rack pairs per run) clears whatever remains, so nothing
held is forgotten when a request is closed in a way the code did not foresee.

**The hold is bounded, in one place** (`private.shared_rack_hold_ends`, review run 11):

| Request                                  | Holds until                                                  | Then                                                                                                 |
| ---------------------------------------- | ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------- |
| access, portability: **open**            | its answer date (the extension counts) **+ 7 days** of grace | the hold lapses; the request stays open and keeps counting as past due (§15.6)                       |
| access, portability: **granted**         | **30 days after the decision**                               | the retention closes it as `expired` (step h, by nobody) and applies what was held in the same run   |
| rectification: **open** or **granted**   | nothing                                                      | it corrects a name; a reference that is removed leaves nothing inaccurate to correct (review run 12) |
| erasure, objection, restriction; refused | nothing                                                      | they only ever take away                                                                             |

**Scope per kind** (what a hold keeps; review run 12, M-2): access and portability keep exactly what the person's own
export contains (§15.5), for that person only; rectification, erasure, objection and restriction keep nothing; a
refused or closed request keeps nothing. **An overdue request cannot hold beyond its bound:** the extension is
recorded once, while open, and only up to the answer date (`private.shared_rack_request_extend` answers `too_late`
after it, and the register's guard refuses it there too), so a late extension cannot revive a lapsed hold; and a
request cannot be registered as received more than three months back, nor in the future (the guard, the open
function and the admin wrapper; the portal checks it too). Three months, not a day: a request is registered with the
day it was received, which can be a few days before it is typed in; three months is the longest a deadline can run
(one month plus an extension of two), so an older receipt is a typing mistake. A late grant (registered or decided
after its date) still gives the person 30 days from the grant to download: the answer is theirs, and late is the
operator's fault, not theirs.

The 30 days are the time the person has to download their own export (which has no limit of lines, §15.5). A
rectification holds nothing, open or granted: it corrects the name a reference carries, and a departure or the
retention that removes the reference leaves nothing inaccurate to correct; holding the person's references for it
would only keep data for no purpose. An answer that is late does not keep everyone's data either: past its date plus the grace, the open
request no longer holds, and the operator's view says it is past due. So each period of §15.3 holds **at most plus the
bound**: at most the answer date (one month, or three with the extension) plus 7 days for an open request, or 30 days
after its grant; a new request starts a new bound, which is the person's own choice. A chain of requests is visible to
the operator: System › Health counts the people held without a break for more than 60 days and the longest such
stretch in days (§15.6). Proved by `99_shared_racks_privacy_bound.test.sql` §1–4 and §8 (day 29 held, day 31 not;
past due plus grace; an extension after the date refused; retention applying everything afterwards; 37 months
converging once the request's clock has moved too; a held actor not keeping another's stay tied; the received-at
bounds; a chain of three grants read as 75 days without a break).

**While held, the others see less.** A former member under a hold is read by the remaining members as MASKED, exactly
like a restriction (`private.shared_rack_masked_users`): no id, no name, the moments to the minute. What is held is
held for the person's own request, not for the rack: their own export still has every line (test §1).

The app tells the person all of this BEFORE they leave (the leave dialog): that leaving is irreversible, that their
export no longer holds that rack's lines afterwards, with a direct link to download the export first. Their own cellar
is never touched.

**A person removed by an owner** can no longer reach the rack. What they can still get: their own export holds
nothing of that rack afterwards (the departure cleared it), but their own bottles stay theirs and come home through
"withdraw"; a request for access about the rack is answered from what is still stored (which no longer names them),
and anything that does still name them (a standing bottle) is in their export. **Deleting the account** deletes the
person's requests with it (`on delete cascade`): that is the person's own erasure of everything, decided by them.

Race-free: `shared_rack_named` reads the member row `FOR SHARE`, and a departure updates the placements before the
member row (the order a bottle opened at home takes them in). `scripts/db-shared-racks-concurrency.sh` step 3b holds
each side open against the other and runs 20 free rounds of leave + owner move + opening at home. Opening and closing a
request lock the person's racks first, in the same order (`private.shared_rack_lock_racks_of`).

### 15.3 Retention (hourly, `shared-racks-retention`)

`private.shared_rack_retention()`, scheduled by 0066 with pg_cron every hour at minute 29 (`'29 * * * *'`; skipped
with a warning where pg_cron is absent, like 0046 and 0060). Every step is bounded and idempotent; it writes its
counts (and only counts) to `private.shared_rack_retention_runs`.

**Capacity** (corrected with E's measurements, review run 12). The ageing of lines (step c) and the deletions of
steps a, b and f take at most `p_batch` rows per step (5000). The sweep (step s, at most 500 person-rack pairs) and the
purge (step e, at most 100 racks) work on whole persons and whole racks, so a run is **not** bounded by `p_batch`: one
departure clears every line of that person in that rack, and one purge deletes a rack's whole history. Measured by E
on a database of 1.2 million lines with 16 writers running at the same time: a run took 17 to 35 seconds and
changed about 205,000 lines; the writers' p99 went from 430 ms (without the run) to 591 ms during it, with no lock
waits (the sweep and the purge take each rack's lock with `skip locked`, so a rack that is being written to is left
for the next run). The earlier statement here ("at most 120,000 lines a day per step") was wrong and is withdrawn. A
run that is cut short is finished by the next; the view says when it falls behind (§15.6). Not refactored: bounding
the sweep and the purge by lines would split one person's departure, and the untying of one stay, over several runs;
the untying of a stay is all-or-nothing on purpose (a stay half untied is what the replay of the history,
concurrency step 7b, would rightly call broken).

| Step | What goes or changes                                                                                                                                                                                                                                                                                                                  | Period **[CONFIRM: owner/lawyer]**    |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- |
| h    | a granted access or portability request is closed as `expired` (by nobody), so its hold ends and the sweep below applies what it held                                                                                                                                                                                                 | 30 days after its decision            |
| a    | an invitation that is not open (answered, cancelled) is deleted; an expired one too                                                                                                                                                                                                                                                   | 30 days after the answer / the expiry |
| b    | an ended membership row is deleted                                                                                                                                                                                                                                                                                                    | 12 months after it ended              |
| s    | the sweep: anything a departure would have cleared and that is still there (a hold that ended, a crash) is cleared; bottle ids go from lines whose owner is no longer named; finished stays are unlinked                                                                                                                              | hourly, at most 500 person-rack pairs |
| c    | a line of history, **in every rack**, stops saying who (ids and names), which bottle (bottle id) and the minute (the start of its day, UTC: only ever earlier, so it can leave a member's window, never enter one); a `rack_created` / `rack_renamed` line drops the rack names. Once its stay is finished, its placement id goes too | 36 months after it happened           |
| d    | an archived rack without a bottle is SETTLED (when it was not already)                                                                                                                                                                                                                                                                | the first run after it emptied        |
| e    | a rack SETTLED long enough goes whole: history, invitations, members, the rack                                                                                                                                                                                                                                                        | 24 months after it settled            |
| f    | a closed or refused privacy request is deleted; a run's counts                                                                                                                                                                                                                                                                        | 24 months after closing / 90 days     |
| g    | a rate-limit bucket of Shared Racks (`private.rate_events`, `shared_rack_*`), held or not (no export has it)                                                                                                                                                                                                                          | 24 hours                              |

Steps a, b, c and e leave alone what a legal hold keeps of the person who asked, and only that (§15.2); the hold ends when the
request is closed or refused, and at the latest at its bound (§15.2). So every period here holds at most plus that
bound. A standing bottle's placement keeps its aged lines linked (only their names, bottle id and minute
go): the members need to know where the bottle came from while it stands, and the link goes when it leaves.

**An archived rack** (owner amendment A1–A2) stays readable to its members and its bottles can always be taken out;
nothing new goes in (`shared_rack_place` and `shared_rack_move` answer `archived`, and the placements table itself
refuses an insert into an archived rack). The purge clock starts when the LAST bottle left, not at archiving:
`private.shared_racks.settled_at` is set at archiving when the rack is empty, by the taking-out of its last bottle
(behind the rack's lock), or by step (d) when the last bottle left from its household's side (that path never takes
the rack's lock, §14 S3; so settling is at most an hour late, never early); restoring clears it. A check constraint
keeps `settled_at` null for a rack that is not archived. An archived rack with a bottle in it is never deleted and its
bottles are never released by the retention: that stays with the bottle's household (withdraw) and the rack's owners
(take out). Bottles always stay their owner's (A5).

**The reminder** (A4): when a rack has been archived for 12 months or more and a bottle of a household still stands
in it, `my_shared_rack_bottles()` says `archived_long` for that bottle (with or without access: it is about their own
bottle) and, with access, `rack_archived_at`. The app turns it into "N bottles still in archived rack X: take them
home" in the household's own cellar and on the rack's screen (domain: `archivedRackReminders`). Computed on reading,
never stored. **No push**: the daily drink reminders (`server/privileged/drink-reminders.ts`) could carry it only with
a new service-role function over the private tables and the pilot gate inside that round; that is left as a later
option (it would carry no other person's name).

### 15.4 Exceptions to the append-only history, each proved from the data

No setting, flag, GUC or argument opens any of them (`private.shared_rack_events_append_only`):

1. **Forgetting a person**: a reference (and its name) may become NULL, never anything else, when the account is gone,
   or the person is not an active member of the line's rack, or an operator GRANTED their erasure or objection for
   that rack (or all of theirs) and the line is from before its cutoff (`private.shared_rack_may_forget`), or the line
   is older than 36 months.
2. **Rectifying a name**: a name next to a reference that stays may become exactly `private.shared_rack_person_name`
   of that reference, and nothing else.
3. **Ageing** (older than 36 months only): bottle id to NULL, the minute to the start of its day, the rack names of a
   `rack_created` / `rack_renamed` line dropped.
4. **Unlinking**: the bottle id may become NULL when the line is aged or its owner is no longer named; the placement
   id may become NULL only when that placement row no longer exists (the stay is finished).
5. **Purging**: a line may be deleted only while its rack is purgeable (archived, no bottle, settled more than 24
   months ago), re-checked for every line. TRUNCATE is always refused.

Every other column of the row must stay the same, and an update that changes nothing is refused. The red team
(`99_shared_racks_redteam.test.sql` G7–G9) and `99_shared_racks_privacy.test.sql` §10 try each neighbour of each
exception (another column, another rack, another person, an open or closed request, a line after the cutoff, a name
that is not the current one, a pointer moved to someone else) and find each refused.

What this proof is, and is not: it guards against mistakes in CELLR's own code (a function that clears too much, a
later migration that writes the wrong column). It does not guard against an operator with SQL access to the database:
such a person can disable a trigger. That is guarded by who has that access (`SHARED-RACKS-PRIVACY-ASSESSMENT.md`,
organisational measures), not by the database.

The request register has its own guard (`private.shared_rack_requests_guard`): a request is inserted only as `open`
with its due date computed (received + 1 month); who, which rack, which right, received and due never change; `open`
goes to `granted` or `refused`, `granted` to `closed`, each stamped from the clock with the admin who did it (a
decision or a closing without an admin is refused, and a grant before the identity is verified, for every kind: each
right acts on, or shows, someone's data, and a refusal needs no verification because it may be refused for that
very reason); the one closing by nobody is the retention's `expired`, allowed only from the row itself (a granted
access or portability request past `private.shared_rack_hold_ends`); who registered a request (`opened_by`) never
changes, and who verified it (`verified_by`) only together with the verification; identity is recorded as verified
once while open; the deadline moves only by one extension, while open and not yet past the due date, of at most two
months past the due date and with a reason; received is never in the future nor more than three months back; the cutoff is set once, at the grant of an erasure or objection; a row is deleted
only when its account is gone or 24 months after it was closed or refused; TRUNCATE is refused.

**Trust boundary of the admin wrappers.** The `public.admin_shared_rack_*` functions trust their caller: only the
service role may execute them, and they take the admin's account id (`p_admin`) as an argument, checking only that it
is an existing account. The authorisation is the app's: the admin allowlist (`CELLR_ADMIN_USER_IDS`) and the admin
session check of every page and server action (`server/admin/service.ts`). Anyone holding the service role key can
therefore act as any admin; that key is a server secret and is never sent to a browser. There is deliberately no
second allowlist in the database (it would have to be kept in step with the app's, and the service role can change
it anyway). E's review run 11 shows the boundary: the service role with any existing account as `p_admin` is accepted.

### 15.5 Privacy requests: each right on its own

None of them ends a membership. Ending one happens only by the person leaving, an owner removing them, the account's
deletion, or the operator's removal (`private.shared_rack_remove_person`) when the person asks to be taken out and
cannot do it themselves or when it is necessary (abuse), decided on the facts.

`private.shared_rack_privacy_requests` is the register: who, which rack (NULL: all), which right, `open` → `granted` |
`refused`, `granted` → `closed`, received, due (received + 1 month), the extension (to, reason), who registered it,
identity verified (when, by which admin), decided (when, by which admin), closed (when, by which admin, or `expired`
by the retention), and the cutoff of an erasure or objection. **Four eyes** (that who verifies or decides is not who
registered) is recorded, not enforced: it is an owner decision **[CONFIRM: owner]**, and with one admin it could not
be met. No free text,
no contact details, no grant to any API role. It is its own audit trail: closed and refused rows are kept 24 months.

Requests are handled in **System › Privacy** (`/admin/system/privacy`), behind the admin allowlist and the admin
session check of every page and action. The admin types the person's account name or id exactly as the request gives
it; the page shows only that person's unfinished requests (kind, scope, state, received, due, extension, whether
identity is verified), never their data. The steps are register, verify identity, extend (once), grant or refuse
(a grant needs a verified identity), close, and remove from every shared rack. Each goes through a
`public.admin_shared_rack_*` function that only the service role may execute, which records the admin's account id in
the register. The SQL editor is break-glass only (`SHARED-RACKS-PRIVACY-ASSESSMENT.md` §4). A request registered there
always covers all of the person's racks.

| Right               | What granting does                                                                                                                                                                                                                                                                                               |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Access, portability | the person downloads their own export (version 2 of `/api/v1/export`: `my_shared_rack_export` and every page of `my_shared_rack_history`), with no limit of lines (see below). It includes their requests and the invitations sent to or by them (never another person's data). The admin never handles the data |
| Rectification       | `private.shared_rack_resync_names`: every name snapshot of theirs that a reference to them still carries (history, and the owner's name on their standing bottles) becomes their current profile name                                                                                                            |
| Erasure (staying)   | their lines of the rack(s) up to the cutoff (the moment it is granted, from the clock, after the rack, placement and member-row locks) no longer say who; who put a bottle there too. They stay a member; what they do afterwards is named again                                                                 |
| Objection (upheld)  | the same, and while it stays granted no new line names them either (`shared_rack_named`). The cost, told in the notice: their own export has no lines of that rack from then on, and the other members no longer see who did what. Closing it (withdrawn) names them again from then on                          |
| Restriction         | while granted, the other members are not told who they were in the history (ids, names, the person filters) nor who put a bottle there (`shared_rack_events`, `shared_rack_bottles`); nothing stored changes; closing it lifts it                                                                                |

**The export has no limit of lines** (owner decision 2026-12-07; the earlier 5000 and 8000 and `historyTruncated`
are gone). How:

- **Paged in SQL.** `public.my_shared_rack_export()` gives the head (memberships, bottles, requests, invitations);
  `public.my_shared_rack_history(p_after, p_limit)` gives the history one page at a time, at most 1000 lines (the
  data API's `max_rows`), keyset on the line's id after the cursor, through
  `private.shared_rack_history_page(user, after, limit)`, which reads the three per-person indexes (actor, owner,
  subject) and so stays fast at any length. Both are wrappers of `auth.uid()`: nobody can page another person's
  history, and a cursor that is not one of the caller's own lines is refused (`export_cursor_gone`). The app stops
  only at an EMPTY page, never at a short one (the data API may cap a page below what was asked).
- **Streamed.** `apps/web/src/server/export/stream.ts` writes the document with a placeholder where the history goes
  and fills it page by page from a pull-based `ReadableStream` (`/api/v1/export?version=2`), one line of JSON per
  history line; the next page is read only when the previous one has been sent, and a client that goes away stops
  the reading. Memory stays at one page: measured with a forced collector, 60,000 lines (19.4 MB of body) and 240,000
  lines (77.8 MB) both grew the heap by about 0.25 MB at the peak. The hosting's 4.5 MB limit on a response body
  applies to responses that are not streamed ("The response body size limit is 4.5 MB, except for streamed
  responses", the hosting's documentation of functions' limits); a streamed response is bound by the function's
  maximum duration instead (the route's `maxDuration`, 60 seconds), which includes the streaming. The database reads
  60,000 lines in about 4–5 seconds on the test cluster (`99_shared_racks_export_pages.test.sql`).
- **Limited.** Where the history is streamed, one export at a time per person (`export_stream`: 1 per 70 seconds,
  longer than the 60 seconds a stream can run, so two never overlap) and at most 4 an hour (`export_stream_hour`),
  before the general 10 an hour (`export`). The limiter counts in a sliding window under an advisory lock per person
  and bucket (`private.consume_rate_limit`), so two requests at the same moment cannot both pass. A second export
  while one runs answers 429. Each counts before anything is read.
- **Authorised** as before: the person's own session and the Shared Racks gate; no admin is involved.
- **Known limits** (review run 13, minors 3 and 4; the first protected, the second accepted):
  - `public.my_shared_rack_history` is a data API function, so a signed-in person can call it directly, outside
    `/api/v1/export` and its stream limits. It gives only their own lines (a wrapper of `auth.uid()`, a cursor that is
    not one of theirs refused) and at most 1000 per call, so a direct caller gains no data, only load. **Assessed and
    protected** (owner, 2026-12-07; measured on the test cluster, 4 cores, 60,000 lines): one page of 1000 lines costs
    11–15 ms of database time, 275–800 shared buffers (2–6 MB read from cache) and 287 kB of JSON; one person with
    one connection drove 89 pages a second, with four parallel calls 342 a second, which kept every core busy (eight
    calls: no more, the CPU was the limit), about 100 MB of JSON a second to send. That is material (one account can
    starve the database for everyone and run up egress), so each call now counts against the person's budget of
    **1000 pages an hour** (`private.consume_rate_limit`, bucket `export_history_page`) and is refused beyond it
    (`rate_limited`) before anything is read. Why this one: it holds for every path to the function, including direct
    data API calls; a `statement_timeout` would not limit the rate (each call is short), and revoking direct execute
    would need a service-role path in the route, a wider privilege on the server. 1000 covers the route's 4 exports an
    hour of up to 249,000 lines each. The budget's lock is held until the call ends, so one person's calls also run one
    at a time. Measured after: the 61-page export of 60,000 lines passes unchanged (about 11 ms a page, the check adds
    under 1 ms); a flood is served 1000 pages and then refused, at 0.12 ms a refused call; other people are not
    affected. The function is now `volatile` (it writes the count), so the data API runs it only in a transaction that
    may write (the app's POST), never in a read-only GET (`99_shared_racks_export_pages.test.sql`).
  - A failure in the middle of a stream (the database or the network after the first bytes) cannot change the HTTP
    status any more: the client receives a document that stops mid-way and is not valid JSON. A truncated export is
    therefore never mistaken for a complete one (it does not parse), but the person gets no error message, only a
    file that does not open; trying again gives a whole one. Accepted: the alternative (buffering the whole export
    before sending) is the limit this design removed.
- Version 1 is unchanged (not streamed, no shared-rack data).

Tests: `99_shared_racks_export_pages.test.sql` (60,000 of Ann's lines between 20,000 of Bob's: 61 pages, every line
once and in order, none of Bob's, a page of 999 the same, the break-glass export the same), `stream.test.ts` (60,000
lines: valid JSON, at most two pages read ahead), `route.test.ts` (two at once: 200 and 429, the history read once;
the hourly limit), and the API end-to-end test (two at once from one person: one 200, one 429).
The operator's break-glass path (`private.shared_rack_export`, everything in one value) remains for a person who
cannot sign in (`SHARED-RACKS-PRIVACY-ASSESSMENT.md` §4).

Concurrency: `scripts/db-shared-racks-concurrency.sh` step 3c grants an objection 20 times against the person's own
taking-out, an owner's move and an opening at home: never a line that names them afterwards, never a deadlock.

### 15.6 The operator's view

`public.admin_shared_racks_privacy()` (service role only) feeds a section of System › Health: the last retention run
and its counts, how many runs in 90 days, what is overdue by more than two days per step (departures not yet cleared
included), racks archived 12 months with bottles (and how many bottles), and open requests, past due, the nearest due
date, objections and restrictions in effect, the legal holds in force and the age in days of the oldest
(`requests.holds`), the people held without a break for more than 60 days by a chain of access or portability
requests and the longest such stretch in days (`requests.holds.continuous`: each request's hold as an interval, open
from receipt to its date plus grace, granted to 30 days after the decision, closed at its closing; overlapping and
touching intervals joined per person), granted requests not closed 32 days after their decision (`requests.grantedOverdue`: the 30-day
bound and two days of slack, an attention item), and how many requests the last run closed as expired. Counts and two
moments only: never a name, an id or a rack's name (pinned
in SQL and by a strict schema in the domain). The job itself is in the health catalogue (`EXPECTED_CRON_JOBS`), so
pg_cron's run history is checked like the other jobs' (late after three of its hourly intervals, the same three hours
after which the section says the retention is late). Handling a request is System › Privacy (§15.5).

**What members see under a restriction.** A line whose person is masked shows its time to the minute (UTC), not to
the second, so that it cannot be matched to an unmasked line of the same moment. The ownership of a bottle that still
stands stays visible to the members even then: they must know whose it is to hand it back (operationally necessary,
category (i)); the masking covers the history and who put it there.

**The invitations list** names a person (the inviter, and the inviter of a decline) only while they are an active
member of the rack.

**A masked person's moments** (restricted, or a former member under a hold; review run 11): the member list gives no
joining moment for them (and sorts them by name, not by it), and their bottles' placed and moved moments and their
invitations' moments are given to the day (UTC), so none of them can be matched to a masked line of the history.

### 15.7 Gaps, honestly

- The periods and the legal bases are proposals ([CONFIRM: owner/lawyer], `SHARED-RACKS-PRIVACY-ASSESSMENT.md`).
- Backups keep deleted data until they expire (`docs/BACKUP-RECOVERY.md` §4.5 and §6.4); a restored dump brings back
  what the retention and the departures had removed. After a restore, `scripts/restore-privacy-replay.sh` compares the
  project that was lost (when it can still be read) with the restored one and re-applies the deleted accounts, the
  departures and the privacy decisions taken after the restore point, removes the stored files and photos the lost
  project no longer has (the Storage restore then brings back only the files whose row is left:
  `--only-rows-at-target`), then runs the retention (BACKUP-RECOVERY §7.6).
  When the old project cannot be read at all, nothing records what happened after the restore point: an app-wide
  Privacy Recovery Ledger is approved for that case and in design, not built yet (BACKUP-RECOVERY §7.6).
- There is no self-service form for a request beyond the export and leaving; requests come in by the general contact
  route and are registered by an admin in System › Privacy.
- The remaining members may remember who did what; removing a name from what CELLR stores does not make people
  forget. In a rack of two or three members, an unnamed or masked line often says who it was by elimination (review
  run 13); the notice says so in both layers, and the leave and restriction texts too. And what is removed is the name, not every link: a former member's lines stay pseudonymous to CELLR while
  their own cellar record of the bottle exists (§15.2); only a purged rack is anonymous.
- Masked lines at minute precision may still be told apart from lines that no longer name anyone for other reasons.
- A standing bottle's placement keeps its lines linked (§15.2, §15.3): who owns it is visible, so its masked or aged
  lines can be tied to that owner while it stands. Accepted, because the members must know whose it is.
- The register's guard is a trigger: a superuser can switch it off (`session_replication_role = replica`), as for the
  history (§15.4). Accepted (review run 11): guarded by who has that access.
- Four eyes on privacy requests is recorded, not enforced (§15.5, owner decision).
