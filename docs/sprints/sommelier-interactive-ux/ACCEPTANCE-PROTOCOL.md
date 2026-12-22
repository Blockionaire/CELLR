# Sommelier Interactive UX 1.0 — user acceptance protocol

For the owner and the four other Private Beta test users, on their own phones, against production with the switch on.
It replaces nothing in the release record. It is what "user acceptance open" in [RELEASE.md](RELEASE.md) waits for.
Nothing here asks for a setting, a deployment, a database change or a paid evaluation.

## Three kinds of acceptance

| Kind                      | Question                                                                   | Who decides             | A failure is                                                                      |
| ------------------------- | -------------------------------------------------------------------------- | ----------------------- | --------------------------------------------------------------------------------- |
| **F** Functional          | Does it do what it says, every time?                                       | each tester, then owner | a blocker if a scenario cannot be completed; else a bug for the Polish Sprint     |
| **V** Visual              | Is it legible, tidy and comfortable on the tester's phone?                 | owner                   | input for the Polish Sprint ([POLISH-SPRINT.md](POLISH-SPRINT.md)), not a blocker |
| **R** Content reliability | Are the numbers, places, windows and serving facts true for _this_ cellar? | each tester, then owner | **always a blocker**: a wrong count, reservation or place is a stop               |

The model only interprets the question. Every number on a card comes from CELLR's own data. So an R-failure is a bug
in CELLR, never "the AI was wrong": write down exactly what the card said and what the cellar says.

## Before starting (each tester, 5 minutes)

- Use your own account and your own cellar. Have at least: one wine with 3 or more bottles, one reserved bottle (with
  an occasion and a date), one magnum or half bottle next to 75 cl bottles of the same wine, one bottle without a
  place. Add or reserve what is missing in the app first; that is normal use, not test data.
- Note your phone model, the screen size if you know it, and light or dark mode. Use the language you normally use;
  one tester does the whole run in English.
- Keep the cellar page open in a second tab to compare numbers (R checks).

## Scenarios

Mark each line pass / fail / not applicable. P1 lines are required for acceptance.

| #   | Kind | P   | Scenario                                                                                                                                | Expected                                                                                                                                                                      |
| --- | ---- | --- | --------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | F R  | P1  | **The owner's scenario.** Ask about one specific wine for six people ("Heb ik genoeg [wijn] voor 6 personen?").                         | A stock answer for that wine. Its card opens with the planner at 6 people, "Begonnen bij 6 personen". The verdict (Ruim / Precies genoeg / te weinig) matches your own count. |
| 2   | F    | P1  | In that planner, change to 10 people, then tap "Herstel".                                                                               | "Aangepast · je vraag: 6 personen" while changed; back to 6 after Herstel. No new message in the chat, no waiting.                                                            |
| 3   | F R  | P1  | **Interactive wine cards.** Ask a pairing question ("Wat drink ik bij lamsstoof?").                                                     | Small cards for wines from your own cellar only. Each opens in place and closes again.                                                                                        |
| 4   | R    | P1  | On an open card, compare with the cellar page: bottles, "vrij", "gereserveerd", "Ligt in …" / "Nog geen plek".                          | Every number and place is the same as on the cellar page.                                                                                                                     |
| 5   | F R  | P1  | **Drinking window.** On an open card, read the window and its basis (your own window, AI estimate from the profile, or the style rule). | The years match the wine's page. "nu" stands in the current year. With no window known, the card says so and draws no bar.                                                    |
| 6   | F    | P2  | Move the year with "een jaar eerder / later" and "Nu".                                                                                  | The sentence changes (before / within / after the window). No request is made (it works in flight mode too).                                                                  |
| 7   | F R  | P1  | **Quantity planner** on a pairing card: tap "Heb ik genoeg?".                                                                           | The planner opens. "Nog geen aantal genoemd: begonnen bij …" if you named no number. Bottles needed and glasses per bottle are shown.                                         |
| 8   | R    | P1  | **Reservations.** Ask about the wine with a reserved bottle.                                                                            | The card says how many are kept, for which occasion and date. Reserved bottles are not counted as free.                                                                       |
| 9   | R    | P1  | **Mixed bottle sizes.** Ask "Heb ik genoeg [wijn] voor 8 personen?" for the wine with a magnum or half bottle.                          | "Formaten: …" lists the sizes; the planner counts in 75 cl equivalents. A reserved bottle of unknown size gives "Mogelijk … te weinig" with a range, not a single number.     |
| 10  | F R  | P1  | **Serving information.** On an open card, read "Serveren": temperature, cooling, decanting, glass, and "Stap voor stap".                | Plausible for the wine (a white is cooler than a red). The basis is named (wine profile or rule of thumb).                                                                    |
| 11  | F    | P1  | **Context on a follow-up.** After an answer, ask a follow-up without naming the wine ("En voor 10 personen?", "Waarom deze?").          | The Sommelier keeps the wine and the occasion. Tap "Waarom deze wijn?": one ordinary question is sent, and the answer is about that wine.                                     |
| 12  | F    | P1  | **Conversation restored after a reload.** Reload the page, then close and reopen the app.                                               | The conversation and its cards come back the same. The card says "Geteld {day, time}" for the moment the numbers were counted.                                                |
| 13  | V    | P1  | **Phone view.** Go through 3, 7 and 10 on your phone, in light and in dark mode.                                                        | Nothing cut off or overlapping; text legible; buttons easy to hit; the page does not jump when a card opens.                                                                  |
| 14  | V    | P2  | Turn the phone to landscape, and (one tester) use the largest text size of the phone.                                                   | Still usable; nothing hidden.                                                                                                                                                 |
| 15  | R    | P1  | **Reliability.** Over the whole run: did any card show a wine you do not have, a number you cannot find, or a place that is wrong?      | None. Each case is written down with what the card said and what the cellar says.                                                                                             |
| 16  | F    | P2  | English: run 3, 7 and 10 with the app in English.                                                                                       | Everything in English, apart from names stored in your cellar.                                                                                                                |

Known and accepted (do not report again): English region names from stored data; on a computer the question field
moves a little when a card opens (Redesign 2.0 phase 4). Fixed by the Polish Sprint on 2026-12-14 (report if still
seen): a tight people slider on the smallest phones, stock lines in a larger type than the cards, the timeline handle
over the "nu" tick, "2.5" next to "2,5", no "Waarom deze wijn?" after an error or a stock answer. Expected since then:
two rows for the people slider up to about 375 px; a shortage in bold with a red rule beside it; "Waarom deze wijn?"
only on an answer still in the recent conversation. The Dutch tester's version is [ACCEPTATIETEST.md](ACCEPTATIETEST.md).

## Recording

Per tester, one sheet. No names in the repository: testers are A–E.

```text
Tester: A–E        Date:            Phone and screen:        Light/dark:        Language:
Scenario | pass/fail/n.a. | what happened (for a fail: what the card said, what the cellar says) | screenshot y/n
Overall: would you use this when you have guests? (yes / not yet, because …)
```

Screenshots and sheets stay with the owner, outside this public repository. The owner adds the summary to
[RELEASE.md](RELEASE.md): date, number of testers, P1 results, every R-failure and the verdict.

## Verdict

- **Accepted** when all five testers completed the run, every P1 scenario passed for at least four of them, and there
  is **no** R-failure.
- **Accepted with Polish Sprint** when only V findings or P2 failures remain: they go into the Polish Sprint.
- **Not accepted** on any R-failure, or a P1 F-failure that more than one tester hits. Then the switch can be turned
  off (RELEASE.md, "Activation") while it is fixed. That is the owner's decision.
