# Sommelier Interactive UX 1.0 — release record

Status: **code on `main`, switch off.** Every part of the interactive answer is behind `sommelier_interactive`, a
named-only switch (`all` does not turn it on). With the switch off, the Sommelier answers and draws exactly as before.
Turning it on for the Private Beta is a separate decision by the owner (see "Activation" below). Design and decisions:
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

1. Add `sommelier_interactive` to `CELLR_FEATURES` for the deployment. The serving card shows only with `annotate` in
   `CELLR_SOMMELIER`; nothing else is needed and nothing else is switched on.
2. Rollback: remove the name again. Kept answers keep a harmless `interactive` part, which is ignored while the switch
   is off and stripped if it ever stops being valid.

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

## Backlog (not blocking)

- The planner's people slider is tight at 320 px (−/+ and typing work).
- A more compact type size for the stock lines.
- Validate the interactive part per wine, so one unsound wine drops only its own card's part, not the whole answer's.
- On desktop the sticky question field docks when a card opens (0 px shift on a phone).
- Unused props on `Disclosure` (`open`, `onOpenChange`, `aside`, `id`) and `Range` (`inputLabel`, `disabled`).
- Localisation: one decimal separator for stock and planner lines (`stock.possiblyShort` and `stock.more` print
  "2.5" where the planner prints "2,5"); region names from stored data can be English ("Tuscany, Italië").
- "Waarom deze wijn?" is not offered when the newest answer is an error or a stock answer.
- The timeline's handle covers the "nu" tick in the current year (the label stays visible).
- Two intermittent 3D end-to-end tests, unrelated to this sprint: issue #195.
