# Shared Racks — privacy assessment

For the owner and the lawyer who advises CELLR. It is an engineering assessment written from what the code does
(migration `20261216000066_shared_racks.sql`, ADR-010 §15), with the owner's decisions of 2026-12-06 and their
amendment. **It is not legal advice.** Every period and every legal basis below is a product proposal until it is
confirmed: points are marked **[CONFIRM: owner]** (a product decision) or **[CONFIRM: lawyer]** (a legal judgement).
The notice people read is [`SHARED-RACKS-PRIVACY.md`](SHARED-RACKS-PRIVACY.md). Shared Racks stays closed (a pilot of
named private persons, ADR-010 §9) until the points marked here are confirmed **[CONFIRM: owner]**.

## 0. Per data category

Two categories are kept apart in the code and here: (i) **operational location data** (what physically stands where
now) and (ii) **historical personal data** (what happened, who was a member, who was asked). A person's own cellar is
not part of Shared Racks: nothing here reads it to share it or ever changes it (§11 of
`99_shared_racks_privacy.test.sql` proves it with a checksum).

| Category               | Data                                                                                                                                                                                                                                     | Purpose                                                                                                                        | Basis                                                           | Retention **[CONFIRM: owner/lawyer]**                                                                                                                                                                                                                                                                                                                                                                                                                                 | Rights                                                                                                                                                                                   | Why necessary and proportionate                                                                                                                                                                                                                                      |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| (i) Placements         | whose bottle (account id, name snapshot), the spot, the label snapshot, who put it there, when                                                                                                                                           | knowing what stands where and whose it is, to hand it back                                                                     | 6(1)(b)                                                         | while the bottle stands there; never released by the retention                                                                                                                                                                                                                                                                                                                                                                                                        | access/portability (export: own bottles); rectification (resync of the owner's name); restriction hides "put there by"; erasure and objection clear "put there by", not the owner        | a physical bottle must be returned to its owner; the owner's name is the minimum for that and goes the moment the bottle comes out; a household can always take it out itself                                                                                        |
| (ii) History lines     | who did what (actor), whose bottle (owner), about whom (subject), when, which bottle and wine, from and to which spot                                                                                                                    | a reliable record among co-users of one physical rack (where did my bottle go, who took it), and abuse prevention              | 6(1)(f), balancing test in §1 **[CONFIRM: lawyer]**             | identifiable while the person is an active member and at most 36 months; then no longer named in every rack (a finished stay also unlinked; pseudonymous, not anonymous: §5); deleted with a settled archived rack after 24 months. Held (only the person's own, only what the export has) for their access or portability request, at most until its answer date + 7 days, or 30 days after a grant (ADR-010 §15.2): every period here holds at most plus that bound | access/portability (the person's own full export, no limit); rectification (resync); erasure up to a cutoff; objection (past and, while upheld, future); restriction (masked for others) | the record is only useful to the people in the rack now, so it forgets a person who leaves (and unlinks their finished stays); 36 months: see §1; the rest (what happened, the day, the wine, the spot) keeps the record consistent with the rack without saying who |
| (ii) Memberships       | account id, role, status, joined, ended, who ended it, who invited; after a departure only the days, nobody else's id                                                                                                                    | the rack's function (who may read and write); after the end: that someone can be asked again, and accountability for a removal | 6(1)(b); after the end 6(1)(f)                                  | active: while a member; ended: 12 months                                                                                                                                                                                                                                                                                                                                                                                                                              | access (export); erasure = leaving (the person's choice)                                                                                                                                 | the row of an ended membership holds no name; 12 months covers disputes about a removal                                                                                                                                                                              |
| (ii) Invitations       | invited account, inviter account, status, dates                                                                                                                                                                                          | inviting; the week of quiet after a no protects the invited person from the same inviter                                       | 6(1)(b); the quiet 6(1)(f) in the invited person's own interest | 30 days after the answer or the expiry                                                                                                                                                                                                                                                                                                                                                                                                                                | access (the invited person sees their own)                                                                                                                                               | the quiet needs 7 days; 30 leaves room for disputes and the job                                                                                                                                                                                                      |
| (ii) Privacy requests  | account id, rack (or all), which right, status, received, due, extension, who registered it, identity verified (when, by which admin), decided and closed (when, by which admin, or `expired`), cutoff; no free text, no contact details | handling the request and accounting for it (art. 5(2), 12)                                                                     | 6(1)(c) with art. 12 and 5(2) **[CONFIRM: lawyer]**             | while open or in effect; closed or refused: 24 months                                                                                                                                                                                                                                                                                                                                                                                                                 | access (in the export)                                                                                                                                                                   | a record of how a right was handled is needed to show it was handled; it holds nothing about what the request said                                                                                                                                                   |
| (ii) Rate-limit counts | account id, bucket (`shared_rack_*`), moment, in `private.rate_events`                                                                                                                                                                   | abuse prevention (at most 1200 writes an hour)                                                                                 | 6(1)(f)                                                         | 24 hours; deleted at departure                                                                                                                                                                                                                                                                                                                                                                                                                                        | access: not exported (a count, no content)                                                                                                                                               | the limit needs one hour; 24 hours leaves the job room                                                                                                                                                                                                               |
| Run log                | counts per retention run                                                                                                                                                                                                                 | showing the retention runs and keeps up                                                                                        | not personal data                                               | 90 days                                                                                                                                                                                                                                                                                                                                                                                                                                                               | —                                                                                                                                                                                        | —                                                                                                                                                                                                                                                                    |
| Free text              | a rack's name; a self-entered wine name in the label snapshot                                                                                                                                                                            | the rack's function                                                                                                            | 6(1)(b)                                                         | the rack's name: while the rack exists, dropped from history lines after 36 months; the label: with the line or placement                                                                                                                                                                                                                                                                                                                                             | rectification by the owners (rename)                                                                                                                                                     | the app tells people not to put personal details in a rack's name                                                                                                                                                                                                    |

**The legal hold's bound, per period.** A request of the person's own can keep their data past its period (ADR-010
§15.2), so each period above holds **at most plus the bound** (`private.shared_rack_hold_ends`, one place in the code):

- an **open** access or portability request holds until its answer date (one month after receipt, at most three
  with the extension, which can only be recorded before the date) **plus 7 days**. Why: the answer must cover what was there when the request came in
  (art. 15), and a request answered on its last day must still be answerable; a week of grace covers the handling of
  an answer given at the deadline. Past that, a late answer does not keep the data of the person (or of the rack)
  any longer: the hold lapses, the request stays open and counts as past due on System › Health;
- a **granted** access or portability request holds **30 days after the decision**: the time the person has to
  download their own export (which has no limit of lines). Then the retention closes the request as `expired` (by
  nobody, recorded) and applies what was held within the hour. A late grant still gives these 30 days from the grant;
- a rectification, **open or granted**, holds nothing (review run 12): it corrects a name, and a reference that a
  departure or the retention removes leaves nothing inaccurate to correct;
- erasure, objection and restriction never hold: they only take away.

**The hold's scope, per kind.** Access and portability keep exactly what the person's own export contains, and only
the person's own data: their references (with their names) on the lines, the moments of their own member row, the
invitations they accepted or sent. Never another person's reference on the same line, never another person's row;
and never what no export contains (who put a bottle there, who ended or invited a membership, the rate-limit counts,
the tie of a finished stay), which a departure clears at once, held or not. Every other kind keeps nothing. A request
cannot be registered as received more than three months back (the longest a deadline can run), nor extended after
its date, so an overdue request cannot hold beyond its bound.

So the 36 months of the history and the 24 months of a settled rack become at most 36 (or 24) months plus three
months and 7 days, and in practice plus 30 days after a grant, and only for the person who asked. A person who files
one request after another starts a new bound each time; that is their own right, and the operator sees it: System ›
Health counts the people held without a break for more than 60 days and the longest such stretch (`holds`, §4 step 9).

What triggers ending a membership: only the person leaving, an owner removing them, the account's deletion, or the
operator's removal (`private.shared_rack_remove_person`) when the person asks to be taken out and cannot do it
themselves, or when it is necessary (abuse), decided on the facts. **No privacy request ends a membership.**

## 1. Legitimate interest assessment (art. 6(1)(f)), including art. 21

**Purpose test.** The members of a shared rack own bottles that stand together in one physical place to which they
all have access. Each needs to know what happened to their own bottles: who moved them, who took them out. The rack's
owners need to see who did what to manage the rack (and to remove someone who misuses it). CELLR needs to limit abuse
(rate limits, a record of removals). These are lawful, concrete and real interests of the members and of CELLR.

**Necessity test.** The present state alone (what stands where now) answers "where is my bottle" but not "who took my
bottle". Alternatives considered:

- no history: rejected, the core question of a shared physical rack cannot be answered;
- an anonymous history from the start: rejected, it cannot tell members apart, which is the purpose;
- a history only of one's own bottles: rejected, an owner of the rack must see moves of every bottle to manage it;
- limits that were adopted instead: each member sees only what happened since they joined (ADR-010 §6); a person who
  leaves is forgotten by the rack at once (no later line names them either, and their finished stays are unlinked);
  after 36 months nobody is named in any rack; an archived rack goes 24 months after it emptied; the history never says who in a household acted at home
  unless that person is in the rack.

**Balancing test.**

- Nature of the data: low sensitivity (who handled a wine bottle and when); no special categories. Wine consumption
  is not health data by itself, and the history does not record consumption by a person: an opening at home is
  recorded as "the owner's household" unless the person is in the rack **[CONFIRM: lawyer]**.
- Reasonable expectations: people choose to join, after the notice (shown before they create or accept); a shared
  physical rack is used by people who see each other take bottles anyway.
- Relationship: private persons sharing a rack by choice. **Risk:** in an office, a history of who took which bottle
  could be used to watch colleagues (see §2, employee monitoring). The pilot is private persons only; no organisation
  accounts and no admin role for an employer.
- Impact: social (being seen to take bottles); no legal effect, no automated decision.
- Safeguards: the window from joining; the name removed on departure; the name removed after 36 months in every
  rack; restriction masks a person's identity for the others; an upheld objection stops new lines naming them; a member's export holds
  only their own data; nothing of a person's cellar beyond the label of a placed bottle is shown.

**Why 36 months** **[CONFIRM: owner/lawyer]**. The 36 months apply only to people who are still members: a person who
leaves is forgotten at once. While they stay, the history answers questions about bottles that are laid down to age:
such a bottle often stands one to three years before its owner comes to take it, and only then does "who moved it, who
took the other one" come up. A shorter period would erase the answer before the question can arise for many cellared
bottles; a longer one would keep names for longer than the typical time a bottle stands. After 36 months a line keeps
what happened (useful to the rack) without who, which bottle, or the minute.

**Why 24 months after an archived rack emptied** **[CONFIRM: owner/lawyer]**. An archived rack has no further use;
its history only serves to settle what happened to the bottles that came out of it when it was wound up, and to
account for removals. Its clock starts when the last bottle left (not at archiving), so every owner has had the
chance to take their bottle and to notice anything wrong; 24 months then leaves room to raise and settle a dispute
about it, and is shorter than the 36 months of a rack in use because nothing new is added and nobody reads it in the
ordinary course. The 24 months of a closed privacy request have their own reason: showing that a right was handled
(art. 5(2)), which a supervisory authority or the person may ask about later.

Outcome (proposal): the interest is legitimate, the processing necessary and, with the safeguards, not overridden by
the members' interests **[CONFIRM: lawyer]**.

**Art. 21 (objection).** A person can object to the history at any time. CELLR's position (proposal): CELLR has no
compelling legitimate grounds that override a member's objection to being named in a rack's history, except while an
abuse case about that person is being handled; so an objection is **upheld by default** (`granted`), and refused only
with a documented reason **[CONFIRM: owner/lawyer]**. Upholding it clears the person from the lines up to the cutoff
and, while it holds, from new lines. The cost to the person (said in the notice): their own export holds no lines of
that rack while it holds, and the others no longer see what they did. Withdrawing it (closing the request) names them
again from then on, never retroactively.

## 2. DPIA screening

Against the EDPB-endorsed WP29 guidelines (WP248 rev.01, nine criteria; two or more usually means a DPIA) and the Dutch
AP's list of processing for which a DPIA is mandatory (Besluit lijst verwerkingen persoonsgegevens waarvoor een DPIA
verplicht is):

| Criterion (WP248)                                  | Met?                     | Why                                                                                                                                                                               |
| -------------------------------------------------- | ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Evaluation or scoring                           | no                       | nothing is scored or profiled                                                                                                                                                     |
| 2. Automated decision with legal or similar effect | no                       | no decisions about people                                                                                                                                                         |
| 3. Systematic monitoring                           | **partly**               | the history records who handled which bottle; it is not covert and only members see it, from their own joining; in an office setting it could be used to watch colleagues (below) |
| 4. Sensitive or highly personal data               | no **[CONFIRM: lawyer]** | wine ownership and handling, not consumption by a person (see §1)                                                                                                                 |
| 5. Large scale                                     | no                       | a pilot; at most 12 members per rack, 20 racks per person                                                                                                                         |
| 6. Matching or combining datasets                  | no                       | only the rack's own data and the label of a placed bottle                                                                                                                         |
| 7. Vulnerable data subjects                        | **potentially**          | employees towards an employer, if an organisation used racks for staff (excluded in the pilot)                                                                                    |
| 8. Innovative technology                           | no                       | ordinary database records                                                                                                                                                         |
| 9. Prevents exercising a right or using a service  | no                       | taking part is optional; leaving is always possible; bottles can always be taken home                                                                                             |

Dutch AP list: the category closest is **employee monitoring** ("grootschalige en/of stelselmatige monitoring van
activiteiten van werknemers"). Shared Racks is not offered to employers and records nothing about work; but an office
rack among colleagues is the use case, so the risk is named: a manager who is also a rack owner sees which colleague
took which bottle out (from their own joining, while that colleague is in the rack, at most 36 months).

**Screening outcome (proposal):** at most one criterion is met for the pilot of private persons, with the
employee-monitoring risk mitigated by the safeguards in §1; a full DPIA is not required for the pilot
**[CONFIRM: lawyer]**. **Re-screen** before opening beyond the pilot, and always before any organisation account, an
employer role, or a wider audience **[CONFIRM: owner]**.

## 3. Roles

- **CELLR is the controller** of what it stores about shared racks: it decides what is recorded, who sees it and how
  long it is kept (art. 4(7)). Processors (hosting, database) as in CELLR's general privacy statement.
- **The members among themselves:** private persons sharing a rack for their own wine. Their use of what they see
  (knowing who took a bottle) is likely covered by the household exemption (art. 2(2)(c)) when it is purely personal
  **[CONFIRM: lawyer]**; in an office among colleagues this is less certain (case law reads the exemption narrowly).
- **An organisation** that set up racks for its staff and decided how they are used could become a (joint) controller
  with CELLR (art. 26), needing an arrangement between them. To keep the pilot within one clear role, **the pilot is
  private persons only**: no organisation accounts, no employer role, no admin over other people's racks
  **[CONFIRM: owner/lawyer]**.

## 4. Runbook for privacy requests (DSAR)

Requests arrive at the privacy address of CELLR's privacy statement **[CONFIRM: owner]**. Every step is done by an
admin in **System › Privacy** (`/admin/system/privacy`, behind the admin allowlist), never with ordinary manual SQL.
The admin sees the person's unfinished requests and deadlines, never their data. Never paste a person's data, ids or
answers into an issue, a commit, a chat or this repository.

1. **Identify.** Act only on a request that comes from the account's own e-mail address or that the person confirms
   from it. Type their account name (or account id) exactly as given in the request; the page says when nothing
   matches. If the person cannot be identified, ask for confirmation; do not register anything.
2. **Register** the right and the day it was received (the clock starts at receipt, not at registration). It covers
   all of the person's shared racks. The due date is one month after receipt (art. 12(3)).
3. **Verify identity**, and record it ("Identity verified"). A request cannot be granted before that.
4. **Extend** only when needed, once, by one or two months, for complexity or the number of requests, and tell the
   person within the first month, with the reason **[CONFIRM: lawyer]**.
5. **Grant or refuse.** Refused: tell the person why and that they may complain to the Autoriteit Persoonsgegevens.
   Granted:
   - access / portability: **the answer is the person's own full export** (Profile › Export, version 2): every line
     of history about them, with no limit, streamed page by page (ADR-010 §15.5). Tell them to download it within
     the 30 days after the grant. No admin handles the file. Use the break-glass path below **only when the person
     cannot sign in** (a lost account access they cannot recover). An access or portability request that is open or
     granted also holds the person's own data against leaving and the retention, within its bound (ADR-010 §15.2),
     so the answer covers what was there when it came in;
   - rectification: their name everywhere a reference to them still carries it becomes their current profile name (ask
     them to change their profile name first if that is the correction);
   - erasure: their lines up to now no longer name them; they stay a member;
   - objection: as erasure, and no new line names them while it is granted (default: uphold, §1);
   - restriction: the others no longer see who they were in the history while it is granted (art. 18 cases).
6. **Close** when answered. For access, portability and rectification: once the person has their answer (a
   rectification holds nothing, so closing it changes nothing else); closing (or
   refusing) applies what the hold kept, in the same step. A granted access or portability request not closed within
   30 days is closed by the retention as `expired`; System › Health counts granted requests still open 32 days after
   their decision (an attention item): close them. For an objection or restriction: only when the person
   withdraws it or the restriction's reason ends: closing ends its effect.
7. **Remove from every shared rack** only when the person asks to be taken out and cannot do it themselves, or when it
   is necessary (abuse), decided on the facts. To the others it reads as an ordinary departure. Their bottles stay
   theirs.
8. **Account deletion** is the in-app deletion; it clears them from every rack and deletes their requests with it (the
   person's own erasure of everything).
9. **Follow up**: System › Health shows open requests, past due, the nearest due date, the legal holds in force and
   the age of the oldest, the people held without a break for more than 60 days and the longest such stretch,
   granted requests not closed after 32 days, and departures still to be cleared (counts only). An extension asked
   for after the date answers "too late": tell the person, do not register a new request to get around it.
   The register is the audit trail: which admin registered, verified, decided and closed each request, and when;
   closed and refused requests are deleted 24 months after closing **[CONFIRM: lawyer]**. **Four eyes** (another admin
   verifies or decides than the one who registered) is recorded but not enforced: an owner decision
   **[CONFIRM: owner]**.

**Break-glass only.** The SQL editor of the database provider is for when the admin portal cannot be used (an outage
of the app). Then the same steps run through the same private functions (`private.shared_rack_request_open`, `_verify`,
`_extend`, `_decide`, `_close`, `private.shared_rack_remove_person`), and the register's guard enforces the same rules:
pass your own admin account id as the last argument of `_open`, `_verify`, `_decide` and `_close` (a decision or a
closing without one answers `admin_required`; a grant before the verification answers `not_verified`). Note the use in
the incident notes.

**An export for a person who cannot sign in** (break-glass, the only case): run
`select private.shared_rack_export('<account id>')` (everything, in one value), save the result as a JSON file, and
deliver it to the person by the delivery route the owner chose (§6, point 6), never through an issue, a chat or this
repository. Delete the local copy once it is delivered. Anyone who can sign in gets their full export from the app
themselves; it has no limit of lines. The guard and the append-only history guard against mistakes in code, not
against someone with that access: who has it is an organisational measure (§7).

**Other places with traces of a request** (named, never valued here): `private.rate_events` (shared-rack counts, 24
hours; other buckets: §5); the hosted platform's logs (the database provider's API and database logs, the hosting
provider's function logs) keep request metadata such as paths and arguments for the period of the plan in use
**[CONFIRM: owner: check the current periods of both plans]**; they are not exported by CELLR and not part of an
access answer unless asked for specifically.

## 5. Residual identifiers

What can still point at a person after a departure or the retention, honestly:

- **Pseudonymous, not anonymous** (review run 12, M-1). A departure removes the person's name and reference from the
  rack; it does not anonymise. By situation:
  - a standing bottle: named to the members ("X (left)"), pseudonymous to CELLR (the placement keeps its owner);
  - a former member's lines once the bottle has left: name removed for the members (who may remember; in a rack of
    two or three members they can often tell who it was anyway, review run 13: the notice says so); pseudonymous
    to CELLR while the person's own cellar record of that bottle exists (`public.bottles` keeps who opened it, when,
    and the wine, which can be matched to an unnamed line: E's run 12 did exactly that);
  - a restricted person or a former member under a hold: name removed for the members; CELLR still names them;
  - a line past 36 months: name removed for the members; pseudonymous to CELLR while the household's bottle row
    exists;
  - a rack purged whole by the retention: anonymous, the only irreversible case.
    The bottle rows are the households' own cellar and are never changed by Shared Racks (A5).
- **A standing bottle** keeps its owner's id and name (category (i)) until it comes out, and the lines of its stay keep
  their placement id, so they can be joined into that stay. An upheld objection or erasure does not change the ownership (the members must know whose it is). A
  standing placement keeps its lines linked even after 36 months (their names, bottle id and minute go): the members
  need to know where the bottle came from while it stands; the link goes when it leaves.
- **Bottle ids** stay in a line only while its owner is named and it is younger than 36 months; they go at the
  departure of the owner. A bottle id means something only to the bottle's own household.
- **Placement ids** are random and only mean something inside the rack. They go once the stay is finished and its
  owner is no longer named, or once it is finished and older than 36 months (`private.shared_rack_unlink`); the
  replay then follows only the lines that are still linked.
- **Free text**: a rack's name can contain a person's name (the app asks not to); it stays while the rack exists and is
  dropped from the history after 36 months. A self-entered wine name in a label snapshot stays with the line.
- **Times and patterns**: the remaining members may infer from the day, the spot and the wine who it was, or simply
  remember. Removing a name from what CELLR stores does not make people forget. Masked lines (restriction) show the
  minute, not the second; they may still be told apart from lines that no longer name anyone for other reasons.
- **Backups**: the database provider's daily backups expire after 7 days (`docs/BACKUP-RECOVERY.md` §6.2); off-site
  encrypted dumps are kept at most 35 days **[CONFIRM: owner]** (§6.4 there). A restore brings back what was removed
  after the restore point; `docs/BACKUP-RECOVERY.md` §7.6 replays the deleted accounts, departures and privacy
  decisions taken since from the project that was lost (`scripts/restore-privacy-replay.sh`), removes the stored files
  and photos that project no longer has (so the Storage restore does not bring them back), runs the retention, and
  tells the people whose departure could not be replayed. If the lost project cannot be read at all, nothing records
  those steps: an app-wide Privacy Recovery Ledger is approved for that case and in design (§6 point 11).
- **The privacy-requests register** keeps the account id with the request (and the deciding admin's id) for 24 months
  after closing; it goes with the account if the account is deleted.
- **Rate-limit counts** (`private.rate_events`): the shared-rack buckets go at departure and after 24 hours. Other
  features' buckets are pruned only when the same person uses the same bucket again (`private.consume_rate_limit`,
  0002); a bucket never used again stays until the account goes. That is a pre-existing finding outside Shared Racks.
- **A decline** keeps its inviter for its week of quiet and goes 30 days after the answer.
- **Under a legal hold** (an open access or portability request, or a granted one within 30 days), a departed
  person's own references (only what their export contains) stay until the request is closed or refused, and at the latest until its
  bound (its answer date + 7 days; 30 days after a grant), then the next hourly run clears them. Meanwhile the
  remaining members read the held person as masked.
- **A masked person's moments** (restricted, or held): the member list gives no joining moment, and bottles and
  invitations give only the day, so they cannot be matched to masked lines.

## 6. Open points

1. Every period in §0 **[CONFIRM: owner/lawyer]**.
2. The bases in §0 and the balancing test in §1 **[CONFIRM: lawyer]**.
3. Objection upheld by default **[CONFIRM: owner/lawyer]**.
4. DPIA not required for the pilot; re-screen before widening **[CONFIRM: lawyer]**.
5. Pilot of private persons only; no organisation accounts **[CONFIRM: owner/lawyer]**.
6. The privacy address, delivery of operator exports, and publication of the notice in the privacy statement
   **[CONFIRM: owner]**.
7. Push for the reminder of bottles in an archived rack: not built (in-app only); a later option **[CONFIRM: owner]**.
8. The maximum age of off-site dumps (35 days) and the current log periods of the hosted platform **[CONFIRM: owner]**.
9. The legal hold's bound (answer date + 7 days; 30 days after a grant) **[CONFIRM: owner/lawyer]**.
10. Four eyes on privacy requests: recorded, not enforced **[CONFIRM: owner]**.
11. After a restore when the lost project cannot be read: the app-wide Privacy Recovery Ledger, approved by the owner
    on 2026-12-07 and in design (not built yet), `docs/BACKUP-RECOVERY.md` §7.6.

## 7. Technical measures and legal points

What the code does is proven by a test; what is a legal judgement needs validation by a lawyer. They are kept apart.

| Technical measure                                                                                                                 | Shown by                                                                                                             |
| --------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| A departure forgets the person in the history, the member row and the invitations                                                 | `99_shared_racks.test.sql` §10c, §12, §19; `99_shared_racks_privacy_hold.test.sql` §1                                |
| A departure clears bottle ids, unlinks finished stays, deletes rate-limit counts                                                  | `99_shared_racks_privacy_hold.test.sql` §1; `scripts/db-shared-racks-concurrency.sh` step 7b                         |
| The replay of the history still catches a broken link after unlinking                                                             | `scripts/db-shared-racks-concurrency.sh` step 7b (control)                                                           |
| Legal hold against leaving and the retention; closing or refusing applies it                                                      | `99_shared_racks_privacy_hold.test.sql` §2                                                                           |
| The hourly sweep clears what remains                                                                                              | `99_shared_racks_privacy_hold.test.sql` §1–2                                                                         |
| The hold's bound; the system's `expired` closing; retention converging after it                                                   | `99_shared_racks_privacy_bound.test.sql` §1–4                                                                        |
| The hold's scope: own data, what the export has; rectification none; late extension refused; received-at bounds; continuous holds | `99_shared_racks_privacy_bound.test.sql` §2–3, §7–8; `99_shared_racks_privacy_hold.test.sql` §2                      |
| The export: every line, paged and streamed; one at a time                                                                         | `99_shared_racks_export_pages.test.sql`; `stream.test.ts`; `route.test.ts`; `e2e/shared-racks-api.spec.ts`           |
| After a restore: the replay of accounts, departures and decisions; nothing over age                                               | `scripts/db-restore-privacy-replay.sh`                                                                               |
| A held former member is masked for the others; their own export is complete                                                       | `99_shared_racks_privacy_bound.test.sql` §1                                                                          |
| A decision needs an admin, a grant a verified identity; who registered, verified                                                  | `99_shared_racks_privacy_bound.test.sql` §6                                                                          |
| A masked person's moments: no joining moment, bottles and invitations to the day                                                  | `99_shared_racks_privacy_bound.test.sql` §5                                                                          |
| The register's rules (due date, one extension of at most two months, transitions)                                                 | `99_shared_racks_privacy_hold.test.sql` §3                                                                           |
| Admin steps: service role only, admin recorded, never the person's data                                                           | `99_shared_racks_privacy_hold.test.sql` §4; `99_shared_racks_privacy.test.sql` (grants); `e2e/admin-privacy.spec.ts` |
| Restriction masks for others, to the minute                                                                                       | `99_shared_racks_privacy.test.sql` §5; `99_shared_racks_privacy_hold.test.sql` §4                                    |
| An operator's removal reads as "left"                                                                                             | `99_shared_racks_privacy_hold.test.sql` §5                                                                           |
| Account deletion takes the requests                                                                                               | `99_shared_racks_privacy_hold.test.sql` §6                                                                           |
| The history's exceptions prove themselves from the data                                                                           | `99_shared_racks_redteam.test.sql` G7–G9; `99_shared_racks_privacy.test.sql` §10                                     |
| The person's own cellar is never changed                                                                                          | `99_shared_racks_privacy.test.sql` §11                                                                               |
| The migration rolls back to the schema before it                                                                                  | `scripts/db-shared-racks-roundtrip.sh` (rollback test)                                                               |

| Legal point (needs validation)                                                                                                                                         | Where                              |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------- |
| The bases per category (6(1)(b), (c), (f)) and the balancing test                                                                                                      | §0, §1 **[CONFIRM: lawyer]**       |
| The periods: 36 months, 24 months, 12 months, 30 days, 24 hours, dumps 35 days                                                                                         | §0, §1 **[CONFIRM: owner/lawyer]** |
| Pseudonymous, not anonymous, after a departure or the 36 months; anonymous only once a rack is purged                                                                  | §5 **[CONFIRM: lawyer]**           |
| An access request answered by the person's own full export (break-glass only when they cannot sign in); the hold's scope per kind                                      | §0, §4 **[CONFIRM: lawyer]**       |
| Objection upheld by default                                                                                                                                            | §1 **[CONFIRM: owner/lawyer]**     |
| DPIA not required for the pilot                                                                                                                                        | §2 **[CONFIRM: lawyer]**           |
| Roles: controller, household exemption, no organisation accounts                                                                                                       | §3 **[CONFIRM: owner/lawyer]**     |
| Organisational measures: who may use the admin portal and who has SQL access to the database; the append-only proof guards against mistakes, not against such a person | ADR-010 §15.4 **[CONFIRM: owner]** |
