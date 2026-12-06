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

| Category              | Data                                                                                                                     | Purpose                                                                                                                        | Basis                                                           | Retention **[CONFIRM: owner/lawyer]**                                                                                                                        | Rights                                                                                                                                                                                  | Why necessary and proportionate                                                                                                                                                                                                                                                                |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| (i) Placements        | whose bottle (account id, name snapshot), the spot, the label snapshot, who put it there, when                           | knowing what stands where and whose it is, to hand it back                                                                     | 6(1)(b)                                                         | while the bottle stands there; never released by the retention                                                                                               | access/portability (export: own bottles); rectification (resync of the owner's name); restriction hides "put there by"; erasure and objection clear "put there by", not the owner       | a physical bottle must be returned to its owner; the owner's name is the minimum for that and goes the moment the bottle comes out; a household can always take it out itself                                                                                                                  |
| (ii) History lines    | who did what (actor), whose bottle (owner), about whom (subject), when, which bottle and wine, from and to which spot    | a reliable record among co-users of one physical rack (where did my bottle go, who took it), and abuse prevention              | 6(1)(f), balancing test in §1 **[CONFIRM: lawyer]**             | identifiable while the person is an active member and at most 36 months; then anonymised in every rack; deleted with a settled archived rack after 24 months | access/portability (export, operator export without limit); rectification (resync); erasure up to a cutoff; objection (past and, while upheld, future); restriction (masked for others) | the record is only useful to the people in the rack now, so it forgets a person who leaves; disputes about bottles surface within months, not years, so 36 months is ample; the rest (what happened, the day, the wine, the spot) keeps the record consistent with the rack without saying who |
| (ii) Memberships      | account id, role, status, joined, ended, who ended it, who invited                                                       | the rack's function (who may read and write); after the end: that someone can be asked again, and accountability for a removal | 6(1)(b); after the end 6(1)(f)                                  | active: while a member; ended: 12 months                                                                                                                     | access (export); erasure = leaving (the person's choice)                                                                                                                                | the row of an ended membership holds no name; 12 months covers disputes about a removal                                                                                                                                                                                                        |
| (ii) Invitations      | invited account, inviter account, status, dates                                                                          | inviting; the week of quiet after a no protects the invited person from the same inviter                                       | 6(1)(b); the quiet 6(1)(f) in the invited person's own interest | 30 days after the answer or the expiry                                                                                                                       | access (the invited person sees their own)                                                                                                                                              | the quiet needs 7 days; 30 leaves room for disputes and the daily job                                                                                                                                                                                                                          |
| (ii) Privacy requests | account id, rack (or all), which right, status, received, due, decided, closed, cutoff; no free text, no contact details | handling the request and accounting for it (art. 5(2), 12)                                                                     | 6(1)(c) with art. 12 and 5(2) **[CONFIRM: lawyer]**             | while open or in effect; closed or refused: 24 months                                                                                                        | access (in the export)                                                                                                                                                                  | a record of how a right was handled is needed to show it was handled; it holds nothing about what the request said                                                                                                                                                                             |
| Run log               | counts per retention run                                                                                                 | showing the retention runs and keeps up                                                                                        | not personal data                                               | 90 days                                                                                                                                                      | —                                                                                                                                                                                       | —                                                                                                                                                                                                                                                                                              |
| Free text             | a rack's name; a self-entered wine name in the label snapshot                                                            | the rack's function                                                                                                            | 6(1)(b)                                                         | the rack's name: while the rack exists, dropped from history lines after 36 months; the label: with the line or placement                                    | rectification by the owners (rename)                                                                                                                                                    | the app tells people not to put personal details in a rack's name                                                                                                                                                                                                                              |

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
  leaves is forgotten by the rack at once (no later line names them either); after 36 months nobody is named in any
  rack; an archived rack goes 24 months after it emptied; the history never says who in a household acted at home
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
- Safeguards: the window from joining; departure anonymisation; 36-month anonymisation in every rack; restriction
  masks a person's identity for the others; an upheld objection stops new lines naming them; a member's export holds
  only their own data; nothing of a person's cellar beyond the label of a placed bottle is shown.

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

Requests arrive at the privacy address of CELLR's privacy statement **[CONFIRM: owner]**. All steps are done by an
operator in the Supabase SQL editor (the functions are private: no API role can call them). Never paste a person's
data, ids or answers into an issue, a commit, a chat or this repository.

1. **Identify.** Act only on a request that comes from the account's own e-mail address or that the person confirms
   from it. Find the account id in the SQL editor from that address. If the person cannot be identified, ask for
   confirmation; do not open a request.
2. **Register** (the clock starts at receipt, not at registration):
   `select private.shared_rack_request_open('<user id>', '<kind>', <'<rack id>' or null>, '<received at>');`
   Kinds: `access`, `portability`, `rectification`, `erasure`, `objection`, `restriction`. `due_at` is set to one month
   after receipt (art. 12(3)); an extension by two months must be told to the person within the first month, with the
   reason **[CONFIRM: lawyer]**.
3. **Decide** (idempotent: a repeat answers `already_<status>`):
   `select private.shared_rack_request_decide('<request id>', true);` or `false` (refused, with the reason told to the
   person, and their right to complain to the AP).
   - access / portability: the answer holds `export`, the person's whole shared-rack data **without the 5000-line limit**
     of the in-app export. Deliver it as a JSON file through a channel tied to the account **[CONFIRM: owner]**, never
     by plain e-mail attachment to another address. The in-app export (version 2) covers the rest of the account.
   - rectification: their name everywhere a reference to them still carries it becomes their current profile name.
     Ask them to change their profile name first if that is the correction.
   - erasure: their lines of that rack (or all) up to now no longer name them; they stay a member.
   - objection: as erasure, and no new line names them while it is granted (default: uphold, §1).
   - restriction: the others no longer see who they were in the history while it is granted (art. 18 cases: accuracy
     contested, processing contested, an objection being assessed, legal claims).
4. **Tell the person** what was done and, for an objection or restriction, that withdrawing it is a new message to the
   same address.
5. **Close** when answered (`private.shared_rack_request_close('<request id>')`). For an objection or restriction,
   close it only when the person withdraws it or the restriction's reason ends: closing ends its effect.
6. **Leaving instead.** If the person wants to be out of a rack and cannot do it in the app:
   `select private.shared_rack_remove_person('<user id>', '<rack id>');` (or all racks without the rack id). Their
   bottles stay theirs and keep standing until they or an owner takes them out.
7. **Account deletion** is the in-app deletion; it clears them from every rack.
8. **Follow up**: System › Health shows open requests, how many are past due, and the nearest due date (counts only).
   Closed and refused requests are deleted 24 months after closing **[CONFIRM: lawyer]**.

Large exports: the in-app export stops at the newest 5000 history lines and says so (`historyTruncated`); the person
is pointed to this route for the rest. The operator export reads all lines of one person in one statement; at the
pilot's limits that is small.

## 5. Residual identifiers

What can still point at a person after anonymisation, honestly:

- **Within 36 months:** `bottle_id` in a line refers to a household's bottle record; for the bottle's own household it
  says whose bottle it was. Others see it only on their own bottles.
- **Placement ids** are random and only mean something inside the rack; they let a line be linked to other lines of
  the same bottle (that is how the history replays).
- **Free text**: a rack's name can contain a person's name (the app asks not to); it stays while the rack exists and is
  dropped from the history after 36 months. A self-entered wine name in a label snapshot stays with the line.
- **Times and patterns**: the remaining members may infer from the day, the spot and the wine who it was, or simply
  remember. Anonymising what CELLR stores does not make people forget.
- **A standing bottle** keeps its owner's name (category (i)) until it comes out; an upheld objection or erasure does
  not change that (the members must know whose it is).
- **Backups** keep deleted data until they expire (7 days on the current plan, `docs/BACKUP-RECOVERY.md`); a restored
  dump brings back what the retention removed, and the next run removes it again.
- **The privacy-requests register** keeps the account id with the request for 24 months after closing (it goes with
  the account if the account is deleted).
- **Rate-limit counters** (`private.rate_events`) count requests per person for an hour and are pruned (existing
  table).
- **A decline** keeps its inviter for its week of quiet and goes 30 days after the answer.

## 6. Open points

1. Every period in §0 **[CONFIRM: owner/lawyer]**.
2. The bases in §0 and the balancing test in §1 **[CONFIRM: lawyer]**.
3. Objection upheld by default **[CONFIRM: owner/lawyer]**.
4. DPIA not required for the pilot; re-screen before widening **[CONFIRM: lawyer]**.
5. Pilot of private persons only; no organisation accounts **[CONFIRM: owner/lawyer]**.
6. The privacy address, delivery of operator exports, and publication of the notice in the privacy statement
   **[CONFIRM: owner]**.
7. Push for the reminder of bottles in an archived rack: not built (in-app only); a later option **[CONFIRM: owner]**.
