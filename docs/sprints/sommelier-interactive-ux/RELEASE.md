# Sommelier Interactive UX 1.0 — release record

Status (2026-12-13): **technically activated; user acceptance open.**

- **Technically activated.** On in production since 2026-12-04 15:39 UTC. The owner stated on 2026-12-13 that the
  activation followed the owner's explicit GO of 2026-12-04, given outside this repository ("Activation record"). The
  owner confirmed production's configuration on 2026-12-13 (below). Production runs `main` at `1dcd283`.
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

## Activation record

### The activation of 2026-12-04: a configuration change not shown to be authorised beforehand

- **What happened.** On 2026-12-04 at 15:39 UTC `sommelier_interactive` was added to production's `CELLR_FEATURES` and
  production was redeployed with the unchanged commit of #197. Both were done through an external AI tool with write
  access to the hosting account, under the owner's account. No decision to activate was recorded beforehand, and the
  owner could not explain the change. The switch's comment in the hosting configuration was not updated.
- **How it was found.** At the close of the X-Wines Phase D watch (2026-12-07), from the hosting account's event log
  (initiator, time, deployment source). The value was read once, with the owner's explicit permission for this one
  variable only.
- **Before and after.** Before: `catalog_ratings,sources_panel,wine_search` (set for C4 of `docs/sprints/ratings/
ACTIVATION.md` on 2026-12-04 at 10:21 UTC). After, and still at the close:
  `catalog_ratings,sources_panel,wine_search,sommelier_interactive`. The hosting configuration keeps no history of
  values; the "before" value is the one recorded for C4. There was no other change to production's environment during
  the watch.

### The owner's statement (2026-12-13)

The owner stated that the activation was carried out by an external AI tool (ChatGPT) **after the owner's explicit
GO on 2026-12-04**, and that the redeployment completed. That GO was given outside this repository and is not
recorded here; it was given after this sprint's final report, which ended "no activation until the owner's separate
GO". This statement takes the place of "the owner could not explain the change" above. What it does not change: the
decision was not recorded where it could be checked beforehand, and the switch's comment in the hosting
configuration still names only the earlier change. Both are what register risk R-GOV-1 is about.

**Configuration confirmed by the owner on 2026-12-13.** `sommelier_interactive` is named in production's
`CELLR_FEATURES`, next to the three milestone 1 switches recorded above and nothing else. In `CELLR_SOMMELIER`,
`annotate` and `quantities` are on; `check`, `menu` and `fallback` are off. The hosting configuration's own dates
agree: neither variable has been changed since (`CELLR_FEATURES` last on 2026-12-04 15:39 UTC, `CELLR_SOMMELIER` last
on 2026-12-01). No variable was changed, and no deployment was started, for this record.

### Impact analysis (2026-12-07, read-only, aggregates only)

| Question                                   | Finding                                                                                                                                                                                                                                                                                                                                  |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Is it really active?                       | Yes. Every production deployment since 15:39 UTC was built with the new value, and it is visible in the data: of the 13 Sommelier answers kept since then (from 3 people), 8 carry the interactive part.                                                                                                                                 |
| Was anything else turned on, even briefly? | No. Production's switches changed once during the watch (this change). The switch turns no Sommelier part on and needs no other switch. The X-Wines scope, the community gate and `verify-api-closed.sql` (22/23, by design) were unchanged; every scan stayed on the existing path and no catalogue record was proposed by the scanner. |
| Access by someone not entitled             | No sign of it. The part shows the asker's own household's counted facts; no database, RLS or rights change. Request-level logs of those days no longer exist (one hour retention), so individual requests cannot be reviewed.                                                                                                            |
| Changed data                               | The switch writes nothing. The 8 kept answers carry the part; it is harmless and ignored if the switch is turned off.                                                                                                                                                                                                                    |
| Extra AI cost                              | Negligible. The switch makes no model call. 14 Sommelier model calls after the activation, about $0.003 in total (about $0.0002 per call against $0.00018 before). No AI usage at all from 2026-12-05 to the close.                                                                                                                      |

**What stays uncertain.** Who or what gave the instruction, and whether this switch was the intent. Whether the serving
card was shown: it needs `annotate` in `CELLR_SOMMELIER`, which was not read (outside the permission given).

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
Private Beta's test users, on their own phones, with the switch on in production. When it is done, record here the
date, the number of people (no names), what was tried, what went wrong and the owner's verdict.

What to try, at least:

- The owner's own scenario: a specific wine from the cellar and six people. "Heb ik genoeg?" starts the planner at
  six, says "Begonnen bij 6 personen", and its verdict matches the stock.
- A pairing question: cards open in place; timeline, serving card (`annotate`) and the place link are right for the
  wine.
- A reserved bottle: the card says how many are kept, and for which occasion and date.
- "Waarom deze wijn?" asks one ordinary question; nothing else asks the model.
- Reload, and an earlier conversation: the answers come back the same.
- A small phone, dark mode, English.

## Since the merge (checked 2026-12-13 against `main` at `1dcd283`)

- No commit since #191 has touched `features/sommelier/`, the shared `Disclosure` and `Range`, `ReservedNote` or the
  Sommelier's message keys. The interactive answer in production is the merged code.
- #213 (Redesign 2.0 P3) sends each page only the translations its client components use. The Sommelier page names
  `reserved` and `sommelier`; the cards' wine types and the error sentences come with the signed-in app's shared layer.
  `client-messages.test.ts` holds this against the code, and the end-to-end server with only this switch on is part
  of `main`'s green CI on `1dcd283`.

## Backlog (not blocking)

Status on 2026-12-13. None of the eight UX items was taken up by another workstream; the code they are about is
unchanged since the merge.

| Item                                                                                                                                                                                      | Status                                                                                                                                                                                                     |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The planner's people slider is tight at 320 px (−/+ and typing work)                                                                                                                      | open                                                                                                                                                                                                       |
| A more compact type size for the stock lines                                                                                                                                              | open                                                                                                                                                                                                       |
| Validate the interactive part per wine, so one unsound wine drops only its own card's part, not the whole answer's                                                                        | open                                                                                                                                                                                                       |
| On desktop the sticky question field docks when a card opens (0 px shift on a phone)                                                                                                      | open; the app shell was rebuilt in Redesign 2.0 phase 2b, so measure again before fixing                                                                                                                   |
| Unused props on `Disclosure` (`open`, `onOpenChange`, `aside`, `id`) and `Range` (`inputLabel`, `disabled`)                                                                               | open                                                                                                                                                                                                       |
| Localisation: one decimal separator (`stock.possiblyShort` and `stock.more` print "2.5" where the planner prints "2,5"); region names from stored data can be English ("Tuscany, Italië") | open                                                                                                                                                                                                       |
| "Waarom deze wijn?" is not offered when the newest answer is an error or a stock answer                                                                                                   | open                                                                                                                                                                                                       |
| The timeline's handle covers the "nu" tick in the current year (the label stays visible)                                                                                                  | open                                                                                                                                                                                                       |
| Two intermittent 3D end-to-end tests, unrelated to this sprint (issue #195)                                                                                                               | fixed by Smart Cellar 3D Sprint 10 (#200: the stage waits with the first picture's budget, the bottle must be back in its slot); every `main` run since 2026-12-07 green at the first try; #195 still open |
| One run of `insights.spec.ts:113` (desktop) on `19b36ab`: axe "document-title" on a wine's page                                                                                           | not seen again in any `main` run since; each route now has its own loading state (Redesign 2.0 phase 2b). Cause not proven                                                                                 |
| The manual CI mode "features: on" fails about 14 default-behaviour tests (Tonight, the Sommelier without AI, reservations, closed-gate tests); last seen on 2026-12-10                    | open, owned by Wine Intelligence. Not this release's configuration: that server also turns on `check`, `menu`, `fallback` and the Smart Cellar gates, all off in production. Cause per test not proven     |
| A test server with exactly production's combination (the milestone 1 switches, this switch, `annotate,quantities`)                                                                        | open, small: today two servers cover the two halves                                                                                                                                                        |
| The switch's comment in the hosting configuration names only the earlier change                                                                                                           | open, owner (hosting configuration)                                                                                                                                                                        |
