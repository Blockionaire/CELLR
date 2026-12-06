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
8. **History is append-only and permanent** (`private.shared_rack_events`): no grant to anyone, and a trigger that
   refuses every update, delete and truncate, with one exception that proves itself (§6): deleting an account clears
   that person's references and names, never the lines (§15).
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
role, the table's owner included. The one exception: `actor_id`, `owner_id` and `subject_id` reference `auth.users`
with `ON DELETE SET NULL`, so that **history never blocks deleting an account**, and the name next to each reference
goes with it (owner decision 2026-12-06, §15). The trigger lets exactly that through and nothing else: an update that
clears at least one reference, each only to NULL and only when the account it named no longer exists, in which a
name changes only together with its own reference and only to NULL, and in which nothing else changes; it then sets
those names to NULL itself (the foreign key's own update asks for the reference only). A living account's name or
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
  Every line of history stays; the references to that person and their names are cleared together (§6, §15).
  Deleting an account is never blocked by a shared rack.

**Placement.** `placed` → (`moved`)\* → ended by exactly one of: `taken_out`, `withdrawn`, `relocated`, `opened`,
`gifted`, `removed`. A placement row exists exactly while the bottle stands in the rack.

## 8. Threat model

The attacker is a signed-in user who calls PostgREST directly with their own token, and knows any id they like.

| Attack                                                          | What stops it                                                                                                                                                                          |
| --------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Reading or writing the new tables directly                      | `private` schema (not exposed), RLS without policy, no grant.                                                                                                                          |
| A non-member calling any function with a known rack id          | Every function checks active membership first; reads return nothing, writes answer `not_found`. Same answer as for an id that does not exist.                                          |
| A member reading another member's private cellar                | No existing policy, grant or function is changed. The projection selects named columns of bottles **that have a placement in this rack**, and nothing else joins to another household. |
| Placing a bottle one does not own (forged ownership)            | `shared_rack_place` requires the caller to be a member of the bottle's household; the owner is `auth.uid()`, not an argument.                                                          |
| Forging the actor or the owner                                  | No such parameters exist. PostgREST refuses unknown arguments.                                                                                                                         |
| Changing a bottle's owner, status or household through the rack | No function writes those. The only write to `bottles` is taking the caller's **own** bottle off its private place when it is put into the rack.                                        |
| A removed member's stale client or in-flight mutation           | Every write locks the rack row, then reads the caller's member row `FOR SHARE` requiring `active`. A removal holds the rack lock: a mutation either committed before it or is refused. |
| Two people on one spot; a move against a take-out               | All writes to one rack are serial (the rack row lock); a move and a take-out are conditional on the spot the caller saw (`stale`). The unique indexes are the backstop.                |
| Rewriting or deleting history                                   | No privilege, and the append-only trigger, for every role.                                                                                                                             |
| Accepting an invitation twice, or someone else's                | The invitation is re-read under the rack lock; only its addressee, only while pending and not expired.                                                                                 |
| Enumerating users through invitations                           | Invitations take a user id only (unguessable); the exact-match search is the existing rate-limited one; invitations are rate limited and capped per rack.                              |
| Flooding the permanent history                                  | A per-person write budget inside the database (`shared_rack_write`), a cap on racks, members and pending invitations.                                                                  |
| A malicious member taking out everyone's bottles                | Refused: a plain member takes out only their own (`forbidden`, owner decision 2026-12-06). An owner of the rack may; never changes the record; attributed.                             |
| A malicious member moving everyone's bottles                    | Allowed on purpose (the physical rack allows it too). It never changes anyone's bottle record, and it is attributed permanently. An owner removes the member.                          |
| Reading what happened before one joined                         | Every read and answer of history is limited to the caller's own window (§6), by filter, cursor, lookup and outcome.                                                                    |
| Erasing someone else's name from history, or keeping a gone one | The append-only trigger's single exception needs the account to be gone; check constraints forbid a name without its existing account (§6, §15).                                       |
| Injecting SQL or hijacking a definer function                   | Static SQL only, `search_path = ''`, every object schema-qualified.                                                                                                                    |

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
3. **Names after account deletion: anonymise, keep the events.** Changed: the append-only trigger's one exception now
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

This section says what is true of the code. It is an engineering assessment for the owner to confirm with whoever
advises CELLR on privacy; it is **not legal advice**, and it claims nothing beyond what is written here.

**What personal data a shared rack holds.**

- Membership (`private.shared_rack_members`): the person's account id, role, status, when the current membership
  began and ended, who ended it, and while they are a member who invited them (account ids; cleared when they leave
  or are removed). No name is copied here.
- Invitations (`private.shared_rack_invitations`): the invited person's and the inviter's account ids, status and
  dates. A declined invitation is kept (it is what makes the 7-day quiet work).
- Placements (`private.shared_rack_placements`): whose bottle it is in the rack (account id and a snapshot of their
  name), who placed it, when, and where it stands.
- History (`private.shared_rack_events`): who did what (actor), whose bottle it was (owner), whom a membership line
  is about (subject), each as an account id with a snapshot of the name; when; what happened to which bottle
  (placement id, bottle id, the label's names as they read then) and from and to which spot. So it records who placed,
  moved and took out which bottle, and, from the owner's own cellar, that a bottle was opened, given away or removed
  (by the owner's household, without naming a household member who is not in the rack, §14 S1).
- Shown to the other members, live from the profile: the display name and account name (`@handle`).
- Free text people type themselves: a rack's name (also in the history's `rack_created` / `rack_renamed` details)
  and the name of a wine a household entered itself (in the label snapshot). It is stored as typed and not inspected.
- The write budgets count requests per person in `private.rate_events` (existing table; it goes with the account and
  old rows are pruned).

Only the rack's active members read any of it, through the functions of §4; nothing is exposed to the API roles
directly. Each member reads the history (the lines, and who placed or moved a bottle and when, when others joined,
when the rack was made or changed, invitations already answered) only from their own latest joining. Of the present
state they see, in full: which bottles stand where, whose each bottle is (the owner's current name), the labels, the
current members and their roles (§6).

**Every read, and what a member who joined late sees** (final hardening A, 2026-12-06). "The window" is from the
caller's current membership's `joined_at` (clock time, taken behind the rack's lock when they accept). Each row is
tested in `supabase/tests/99_shared_racks.test.sql` (§10b, §10c) and `e2e/shared-racks-api.spec.ts` ("history from
one's joining onwards").

| Read (function · route)                                                                      | What a new member sees                                                                                              | Why it reveals nothing from before the window                                                                                                                                                                             |
| -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `shared_racks` · `GET /shared-racks`, `/:id`                                                 | name, layout, look, archived or not, its role, counts of members and bottles now; `createdAt` only if in the window | counts are of the present; `created_at`/`updated_at` null when before; `revision` is a random token, not a count                                                                                                          |
| `shared_rack_members` · `GET /:id/members`                                                   | every current member, role, bottles each has there now; `joinedAt` only for those who joined in the window          | `joined_at` null when before; those before are listed after the owners in name order, so the order says nothing about when                                                                                                |
| `shared_rack_bottles` · `GET /:id/bottles` (also `?owner=`)                                  | every bottle standing there, spot, owner (now), label                                                               | who placed it, `placed_at`, `moved_at` null when before; the owner filter selects current bottles only                                                                                                                    |
| `shared_rack_events` · `GET /:id/events` (`owner`, `actor`, `placement`, `bottle`, `before`) | the lines in the window, newest first                                                                               | every filter, the placement lookup and the cursor run inside the window; a line is named by a random id (no `seq`); a cursor outside the window gives nothing; a full last page says nothing older                        |
| `shared_rack_invitations` · `GET /:id/invitations` (owners)                                  | the open invitations; answered or cancelled ones only if sent in the window                                         | answered invitations from before are left out                                                                                                                                                                             |
| `my_shared_rack_bottles` · `GET /shared-racks/bottles`                                       | my households' bottles in a rack, rack and spot while I am a member                                                 | `placed_at` null when before my joining (someone of my household may have put it there earlier); ordered by rack and spot, never by time                                                                                  |
| `my_shared_rack_invitations` · `GET /shared-racks/invitations`                               | invitations to me: rack name, who asked                                                                             | not a member yet: nothing of the rack is shown                                                                                                                                                                            |
| `my_shared_rack_export` · `GET /export?version=2`                                            | my own memberships and bottles, and every line about me (actor, owner or subject)                                   | it is about the caller only: other people's ids and names are never in it (the lines' own content, what happened to which bottle, is the caller's record)                                                                 |
| move / take-out answers                                                                      | `stale` (with where it stands now), `forbidden`, `gone`                                                             | `gone` only for a placement the window knows of; otherwise `not_found`, as for any id                                                                                                                                     |
| invite / cancel answers (owners)                                                             | why an invitation cannot be sent or cancelled                                                                       | a decline the caller could not know is not told at all: the invitation is made as any other and held until the week of quiet is over (`visible_from`); cancelling an invitation answered before the window is `not_found` |

What is not removed: how long a read takes still grows with the size of the rack's whole history (no constant-time
guarantee was built; it is not a practical channel at these sizes), and an invitation held for someone's week of quiet
is answered later than usual (it looks to the inviter like an invitation not yet answered).

**Purpose and legal basis.** The purpose is the function the members use: several people of different households
sharing one physical rack and knowing what is in it, whose each bottle is, and what happened to it. The likely
legal basis is the performance of the service the user signs up to use (GDPR art. 6(1)(b)), and, for showing the
history of a member's actions to the other members, the members' legitimate interest in an accurate record of
bottles they own (art. 6(1)(f)). That is an assessment to be confirmed, not a determination; the privacy information
given to users does not yet describe shared racks and would need to before any opening beyond a pilot.

**On account deletion (owner decision 2026-12-06: anonymise, keep the events).** Through the existing deletion path
(`server/account/service.ts` → deleting the `auth.users` row; households only that person was in go first):

- their membership rows and the invitations sent to them are deleted; open invitations they sent for a rack are
  cancelled and no longer point at them;
- in every line of history, the references to them and the names next to those references are cleared together (the
  append-only trigger's one exception, §6); check constraints make it impossible for a line or a placement to keep a
  name without the account; a line about their departure names nobody;
- a bottle of a household that lives on stays where it stands, with no owner and no name in the rack.

**On leaving or being removed** (the living person's side). The membership ends (status, time), who invited them is
cleared, every open invitation in that rack sent by them or to them is cancelled, and the invitations they sent in
that rack that are no longer open (cancelled or accepted) no longer say who sent them: nothing that identifies them
and is not the rack's history stays. A decline keeps its inviter for its week of quiet: that is what protects the
person who said no from the same inviter, for any rack (an owner who joined later never sees answered invitations
from before their joining, §6). Their placed bottles stay theirs and stay where they stand (§7). Their
name stays in the rack's history while their account exists: whether to anonymise it on leaving is an owner
decision (below).

**What is retained, and why.** The lines themselves stay: what happened to which bottle, where and when. They are
the rack's physical record for the people still using it (where is my bottle, who moved it), and removing lines
would make the history contradict the rack (the occupancy is replayable from it). What stays is not anonymous in
every sense, and should not be described so: the placement and bottle ids remain (a bottle id refers to nothing once
its household is gone; if the household lives on, it is that household's bottle); free text people typed (a rack's
name, a self-entered wine name) stays as typed; and the remaining members may still remember, or infer from the
pattern and the times, who it was. It removes the identifying names from what CELLR stores and shows; it does not
make the other members forget. Copies of deleted data remain in database backups until those expire (7 days on the
current plan, `docs/BACKUP-RECOVERY.md`), as for every other table.

**Retention.** We know of no statutory obligation for CELLR to retain this data (it is not bookkeeping or
transaction data); the owner should confirm that. Today nothing is purged: racks are archived, never deleted, and
their history is kept for as long as the rack exists. **Proposal for the owner** (nothing destructive is built; a
decision becomes a new migration with its own proven exception to the append-only trigger):

- history of a rack archived for 24 months: deleted with the rack (nobody can use it any more);
- in a rack in use: lines older than 36 months reduced to what happened to which bottle (names already gone where an
  account was deleted), or kept as the rack's record — the owner chooses;
- declined and cancelled invitations: deleted after 30 days (the 7-day quiet needs them only that long);
- membership rows of people who left: kept while the rack exists (they make "asked again" work), or deleted after 12
  months.

**The personal export (right of access and portability): built.** Export version 2 (`GET /export?version=2`, only
where Shared Racks is open for the person; version 1 unchanged) carries `sharedRacks`: every rack they are or were in
(role, status, when the current or last membership began and ended, the rack's name as it read when they left),
their households' bottles that stand in a rack (rack and spot while they are a member), and EVERY history line in
which they are the actor, the owner or the subject, whenever it was written: also from an earlier stay in a rack they
came back to, and about their bottle after they left (each is about them). Other people's ids and names are never in
it. At most the newest 5000 lines, with `historyTruncated` when there are more: an export is one document, written at
once (`public.my_shared_rack_export(p_history_limit)`; review run 8). Only the last membership of a rack is dated (a
membership row is reused when someone comes back); earlier stays are in the lines.

**Decisions for the owner** (questions, not legal advice; the full list with the privacy text is in
`SHARED-RACKS-PRIVACY.md`):

1. The legal basis per purpose (performance of the service; legitimate interest for showing a member's actions to the
   other members).
2. Retention periods (the proposal above), and whether CELLR has any obligation to keep this data.
3. **Erasure on leaving**: anonymise a person's name in a rack's history when they leave or are removed, while the
   account stays? For: data minimisation; the person is gone from that rack. Against: the remaining members lose who
   moved or took out their bottles (the record's purpose); it is a second exception to the append-only trigger, and
   "leave and come back" would erase one's own past. Not built.
4. Whether a DPIA is needed (history of who handled whose bottles, between private persons).
5. The roles for a rack shared between private persons in an office: is CELLR the only controller, and does the
   household exemption apply to the members among themselves?
6. The privacy information users receive (a ready text is in `SHARED-RACKS-PRIVACY.md`).

**Gaps, honestly.**

- **Erasure without deleting the account** has no self-service path; the append-only trigger refuses every operator
  edit of a living account's name by design (decision 3).
- **Privacy information** for users does not mention shared racks until the owner publishes the text.
- The export covers what is about the person; it does not reproduce other members' lines a person could see in the
  app (those are other people's data).
