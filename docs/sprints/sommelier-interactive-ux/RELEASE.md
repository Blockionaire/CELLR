# Sommelier Interactive UX 1.0 — release record

Status (2026-12-13): **technically activated; user acceptance open.**

- **Technically activated.** On in production since 2026-12-04 15:39 UTC, after the owner's explicit GO of that day
  (given in the owner's ChatGPT project conversation, not recorded in this repository beforehand: "Activation
  record"). The owner confirmed production's configuration on 2026-12-13. Production runs `main` at `1dcd283`.
- **User acceptance open.** No acceptance by the Private Beta's test users is recorded yet ("User acceptance").

Every part of the interactive answer is behind `sommelier_interactive`, a named-only switch (`all` does not turn it
on). With the switch off, the Sommelier answers and draws exactly as before. Design and decisions:
[UX_BLUEPRINT.md](UX_BLUEPRINT.md).

## Pull requests

| PR   | What                                                                                                                                                  | Outcome                         |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- |
| #187 | Foundation: the `answer.interactive` contract, the switch, the kept-answer sanitiser and size guard, `stockOutcome`, `pourNeedFor`, shared primitives | merged                          |
| #188 | Mini wine cards and the serving card                                                                                                                  | integrated through #191, closed |
| #189 | Drinking-window timeline and quantity planner                                                                                                         | integrated through #191, closed |
| #191 | The two actions, motion, small phones, the journey e2e, the review fixes; merges #188 and #189                                                        | merged                          |

No migration, no database or RLS change, no prompt or model change, no paid evaluation.

## Cost

| Interaction                                    | Model calls                             | App requests |
| ---------------------------------------------- | --------------------------------------- | ------------ |
| Opening cards, timeline, planner, serving card | 0                                       | 0            |
| Reload, an old conversation                    | 0                                       | 0            |
| "Waarom deze wijn?"                            | 1 (one ordinary, rate-limited question) | 1            |

## Activation (owner only)

1. Add `sommelier_interactive` to `CELLR_FEATURES` for the deployment, then redeploy: a deployment keeps the settings
   it was built with. The serving card shows only with `annotate` in `CELLR_SOMMELIER`; nothing else is needed and
   nothing else is switched on.
2. Rollback, the switch only: remove the name again and redeploy the current commit. Kept answers keep a harmless
   `interactive` part, which is ignored while the switch is off and stripped if it ever stops being valid.
3. Not a way to switch it off: promoting an older production deployment. One built before 2026-12-04 15:39 UTC has
   the switch off, but also brings back the code of that day, without everything merged since (Release 1 of the Smart
   Cellar, Redesign 2.0).
4. **Every change to a production feature flag, this one or any other, also updates the CI profile** (owner's rule,
   2026-12-14). In the same change the owner updates the repository secret `E2E_PRODUCTION_PROFILE` to the newly
   approved switches, the activation record says so (never the value), and a CI run by hand with `profile: approved`
   is green before the flag is changed in production. The procedure, and what the profile does and does not cover:
   [PROD-EQUIVALENT-CI.md](PROD-EQUIVALENT-CI.md) §3.4 and §4.4.

## Activation record

### Authorisation: given beforehand, not recorded beforehand

Two separate facts, both true:

- **Permission was given beforehand.** On 2026-12-04, in the owner's ChatGPT project conversation, the owner gave an
  explicit GO for activating `sommelier_interactive` in production, after this sprint's final report (which ended "no
  activation until the owner's separate GO"). According to the owner, ChatGPT then, in this order: checked the Private
  Beta's access restriction (the admitted production accounts, the active sign-up check, no wildcard admission);
  changed the production feature switch; started a new production deployment; and verified that it was READY and
  that production's configuration was as intended. The owner recorded this here on 2026-12-13.
- **It was not recorded beforehand where it could be traced.** The GO and those checks live in that conversation, not
  in this repository or any other central record, and the switch's comment in the hosting configuration was not
  updated. That is why the change looked unexplained when it was found on 2026-12-07, and it is what register risk
  R-GOV-1 is about. R-GOV-1 stays open until central governance measures are in place.

The activation was therefore not a change without the owner's permission. The subsections below are kept as they were
written on 2026-12-07 and 2026-12-10, before the owner's account; where they say the change was "not shown to be
authorised" or that the owner "could not explain" it, read them with the paragraph above.

### What was found on 2026-12-07 (historical record)

- **What happened.** On 2026-12-04 at 15:39 UTC `sommelier_interactive` was added to production's `CELLR_FEATURES` and
  production was redeployed with the unchanged commit of #197. Both were done through an external AI tool with write
  access to the hosting account, under the owner's account. No decision to activate was recorded beforehand, and the
  owner could not explain the change at the time. The switch's comment in the hosting configuration was not updated.
- **How it was found.** At the close of the X-Wines Phase D watch (2026-12-07), from the hosting account's event log
  (initiator, time, deployment source). The value was read once, with the owner's explicit permission for this one
  variable only.
- **Before and after.** Before: the three milestone 1 switches, as set for C4 of `docs/sprints/ratings/ACTIVATION.md`
  on 2026-12-04 at 10:21 UTC. After, and still at the close: the same three plus `sommelier_interactive`. The hosting
  configuration keeps no history of values; the "before" state is the one recorded for C4. There was no other change
  to production's environment during the watch.

### Configuration confirmed by the owner (2026-12-13)

The switch is on in production next to the three milestone 1 switches and nothing else. Of the Sommelier's parts,
the two this release builds on are on (annotations, which the serving card needs, and quantities); `check`, `menu`
and `fallback` are off. The hosting configuration's own dates agree: neither variable has changed since the
activation. No variable was changed, and no deployment was started, for this record.

### Impact analysis (2026-12-07, read-only, aggregates only)

| Question                                   | Finding                                                                                                                                                                                                                                                                                                                                  |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Is it really active?                       | Yes. Every production deployment since 15:39 UTC was built with the new value, and it is visible in the data: Sommelier answers kept since then carry the interactive part (aggregate counts kept by the owner).                                                                                                                         |
| Was anything else turned on, even briefly? | No. Production's switches changed once during the watch (this change). The switch turns no Sommelier part on and needs no other switch. The X-Wines scope, the community gate and `verify-api-closed.sql` (22/23, by design) were unchanged; every scan stayed on the existing path and no catalogue record was proposed by the scanner. |
| Access by someone not entitled             | No sign of it. The part shows the asker's own household's counted facts; no database, RLS or rights change. Request-level logs of those days were no longer available, so individual requests cannot be reviewed.                                                                                                                        |
| Changed data                               | The switch writes nothing. The kept answers that carry the part keep it; it is harmless and ignored if the switch is turned off.                                                                                                                                                                                                         |
| Extra AI cost                              | Negligible. The switch makes no model call, and the cost per Sommelier call after the activation was of the same order as before (figures kept by the owner).                                                                                                                                                                            |

**What stayed uncertain on 2026-12-07.** Who or what gave the instruction, and whether this switch was the intent:
answered by the owner on 2026-12-13 (above). Whether the serving card was shown: the owner confirmed on 2026-12-13
that the annotations it needs are on.

### The owner's decision (2026-12-10)

**Keep it on** (option A), on condition that the release criteria are met. Checked on 2026-12-10:

- **Technical: met.** #187 and #191 were merged with every check on their pull request green (32 passed, 3 skipped);
  `main` is green on the production commit and in the nightly runs up to 2026-12-09, end to end tests included. No
  migration, no database or RLS change, no prompt or model change (this record).
- **Functional: met as written.** The behaviour is as specified (the register: neither action writes anything; the
  question to the model is the same with the switch on or off), and the screenshot set below was reviewed. This record
  asks for no separate phone acceptance, and none was recorded with the switch on in production.

The rollback stays as under "Activation". The improvement this calls for (limiting external tools' write access,
explicit human authorisation, traceability, a periodic check of approved against active configuration, an audit
trail) is register risk R-GOV-1, for a future infrastructure sprint.

## Screenshots

The final set (50 frames, commit `44dbddb5`, the same tree as the merged code) is kept as a private review gallery;
its link is in PR #191. The gallery's index:

| #   | State                                                                                                            | Sizes          |
| --- | ---------------------------------------------------------------------------------------------------------------- | -------------- |
| 01  | Pairing answer, three cards collapsed (2D art, long name with reserved, no place), light, NL                     | desktop, phone |
| 02  | The same collapsed answer, dark, NL                                                                              | desktop, phone |
| 03  | Tignanello card open: advice, timeline, serving fiche and steps, actions, place link, Bekijk wijn, light, NL     | desktop, phone |
| 04  | The same open card, dark, NL                                                                                     | desktop, phone |
| 05  | Drinking-window timeline (AI window 2022–2034) with the 'nu' tick and year controls, light, NL                   | desktop, phone |
| 06  | Timeline after choosing a later year with the buttons, light, NL                                                 | desktop, phone |
| 07  | The two actions: 'Heb ik genoeg?' and 'Waarom deze wijn?' (send arrow), light, NL                                | desktop, phone |
| 08  | Planner opened by 'Heb ik genoeg?': no number asked, start at 4 people, 'Ruim genoeg', light, NL                 | desktop, phone |
| 09  | Long-named card open: drawn bottle (no art), 1 reserved, style-rule window, light, NL                            | phone          |
| 10  | White wine without a place: 'Nog geen plek' (no link), drawn bottle, light, NL                                   | phone          |
| 11  | Full page: the answer with cards open and the planner, light, NL                                                 | desktop, phone |
| 12  | Full page, dark, NL                                                                                              | desktop, phone |
| 13  | Stock answer's planner: 14 people, '1 fles te weinig', light, NL                                                 | desktop, phone |
| 14  | Planner: 12 people, 'Precies genoeg', light, NL                                                                  | desktop, phone |
| 15  | Planner: 8 people, 'Ruim genoeg: 2 over', light, NL                                                              | desktop, phone |
| 16  | A stock answer: its lines, the card open at once with no serving card (no annotations), planner below, light, NL | phone          |
| 17  | Planner changed to 10 people: 'Aangepast · je vraag: 8 personen' with 'Herstel', light, NL                       | phone          |
| 18  | Planner for mixed sizes (magnum + 2 × 75 cl): free in 75 cl equivalents and the formats line, light, NL          | desktop, phone |
| 19  | Mixed sizes planner, dark, NL                                                                                    | desktop, phone |
| 20  | Kept answer, reserved bottle of unknown size: 'Mogelijk 1 fles te weinig' and the range, light, NL               | desktop, phone |
| 21  | The kept stock answer after a reload: its line says 'Mogelijk…', 'Geteld {dag, tijd}' under it, light, NL        | phone          |
| 22  | A card with no drinking window known: no pill, no bar, words only; no place, light, NL                           | phone          |
| 23  | Tignanello card open in English (kept answer: no 'Why this wine?' on an older answer), dark, EN                  | desktop, phone |
| 24  | Possibly-short planner in English, light, EN                                                                     | desktop, phone |
| 25  | The existing error bubble with 'Opnieuw' after a failed question, light, NL                                      | desktop, phone |
| 26  | At 320×568: the first answer (collapsed cards; the long name keeps one line), light, NL                          | 320 px         |
| 27  | At 320×568: a card open with its planner, dark, NL                                                               | 320 px         |
| 28  | Switch OFF: the same kept answer drawn as today (BottleCard), for comparison, light, NL                          | desktop, phone |
| 29  | Switch OFF: full page as today, light, NL                                                                        | desktop, phone |

## User acceptance (open)

The technical criteria are met (owner's decision of 2026-12-10, above). What is open is acceptance by people: the
owner and the four other Private Beta test users, on their own phones, with the switch on in production. How, and
what counts as accepted: [ACCEPTANCE-PROTOCOL.md](ACCEPTANCE-PROTOCOL.md); the Dutch version for the testers, with their
recording form, is [ACCEPTATIETEST.md](ACCEPTATIETEST.md). When it is done, record here the date, the
number of testers (no names), the P1 results, every content-reliability failure and the owner's verdict.

## Since the merge (checked 2026-12-13 against `main` at `1dcd283`)

- No commit since #191 has touched `features/sommelier/`, the shared `Disclosure` and `Range`, `ReservedNote` or the
  Sommelier's message keys. The interactive answer in production is the merged code.
- #213 (Redesign 2.0 P3) sends each page only the translations its client components use. The Sommelier page names
  `reserved` and `sommelier`; the cards' wine types and the error sentences come with the signed-in app's shared layer.
  `client-messages.test.ts` holds this against the code, and the end-to-end server with only this switch on is part
  of `main`'s green CI on `1dcd283`.

## Dependency on Wine Intelligence

The by-hand CI mode "features: on" (`E2E_BASE_URL` pointed at the 3101 server) fails about 14 default-behaviour tests:
Tonight's "nothing fits" and "Take this bottle", the reservation notes in Tonight and the Sommelier, the Sommelier's
answers without AI, and two closed-gate tests. The same set failed before this sprint (`c3b5c14`). The last run, on
2026-12-10, also failed one ratings test on desktop. They belong to the Wine Intelligence workstream; this sprint makes no fix
for them, and no other session's branch is changed for them.

That server is not production's configuration: on top of production's switches it turns on `all` (also
`purchase_intel` and `scan_resolver`), the community, the Sommelier parts `check`, `menu` and `fallback`, and Smart
Cellar gates. The closed-gate failures are expected there. For the others the cause per test is not proven. Until Wine
Intelligence has explained or fixed them, these are **not shown to be safe to activate** in production:

- the Sommelier parts `fallback` (the failing "without AI" answers are its path), `check` and `menu` (on the same
  server, not isolated by these runs);
- `purchase_intel` (Tonight's buy suggestions fail there), `scan_resolver` and the community switches;
- `all`, and any Sommelier 3.0 switch (not part of these runs at all).

Production's current combination is not affected: its switches are tested on the 3103 and 3104 servers, both green
on `main`. A server with exactly that combination is proposed in [PROD-EQUIVALENT-CI.md](PROD-EQUIVALENT-CI.md).

## Backlog (not blocking)

Status on 2026-12-13, checked against `main` at `1dcd283`. No other workstream took up any of the eight UX items.
Seven reproduce as measured; item 6 is split. The plan, with measurements, causes, fixes and acceptance criteria, is
[POLISH-SPRINT.md](POLISH-SPRINT.md). Since 2026-12-14 the Polish Sprint is technically done (pull requests 220 and 219, merged with the owner's GO); user
acceptance stays open.

| UX item                                                      | Reproduced on `1dcd283`                              | Status                                          |
| ------------------------------------------------------------ | ---------------------------------------------------- | ----------------------------------------------- |
| 1. The people slider at 320 px                               | yes: a 76 px track for 1–24 people                   | fixed, Polish PR 2 (#219): 76 → 148 px          |
| 2. Stock answer lines in display type                        | yes: 13 lines take 364 px, 55 % of a phone screen    | fixed, Polish PR 1 (#220): 364 → 300 px         |
| 3. One unsound wine drops every card's part                  | yes: 0 of 3 cards interactive                        | fixed, Polish PR 1 (#220): checked per wine     |
| 4. Desktop question field moves when a card opens            | yes: 48 px on desktop, 0 px on a phone               | Redesign 2.0 phase 4 (composer of `/sommelier`) |
| 5. Unused props on `Disclosure` and `Range`                  | yes (code): no caller passes them                    | Redesign 2.0 phase 4 (P3)                       |
| 6a. "2.5" next to "2,5" in one answer                        | yes                                                  | fixed, Polish PR 1 (#220)                       |
| 6b. English region names from stored data                    | yes: "Tuscany, Italië", used in 22 places in the app | catalogue and localisation backlog              |
| 7. "Waarom deze wijn?" gone after an error or a stock answer | yes: 3 → 0 after an error, back to 3 after a reload  | fixed, Polish PR 1 (#220)                       |
| 8. The timeline's handle hides the "nu" tick                 | yes: the tick lies wholly under the 28 px handle     | fixed, Polish PR 2 (#219): a 40 px tick         |

| Other item                                                                      | Status                                                                                                                                                                                                                                                                                          |
| ------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Two intermittent 3D end-to-end tests (issue #195)                               | **Closed 2026-12-13.** Fixed by #200 and #134 (on `main` 2026-12-06). Over the 149 CI runs since then, on every branch, neither test failed, and neither was retried as flaky in the 270 end-to-end jobs of `main`'s 18 green runs. Evidence in the issue                                       |
| `insights.spec.ts:113` (desktop): axe "document-title" on a wine's page         | **Not seen since 2026-12-11, not proven fixed.** Seen on `main` (`19b36ab`, 2026-12-04) and on a Redesign branch (2026-12-11). Not seen since phase 2b gave each route its own loading state and title (2026-12-13), but the cause was never shown. If it returns, investigate before rerunning |
| The "features: on" failures                                                     | Open, owned by Wine Intelligence ("Dependency on Wine Intelligence")                                                                                                                                                                                                                            |
| No test server with exactly production's combination                            | Proposal: [PROD-EQUIVALENT-CI.md](PROD-EQUIVALENT-CI.md), not built                                                                                                                                                                                                                             |
| The switch's comment in the hosting configuration names only the earlier change | Open, owner (hosting configuration)                                                                                                                                                                                                                                                             |
| R-GOV-1, production change governance                                           | Open until central governance measures exist (register)                                                                                                                                                                                                                                         |
