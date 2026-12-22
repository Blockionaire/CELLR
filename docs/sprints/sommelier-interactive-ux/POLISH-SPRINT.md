# Sommelier UX Polish Sprint — plan

Status (2026-12-14): **technically done; user acceptance open.** PR 1 (items 2, 3, 6a, 7) is pull request 220, PR 2
(items 1 and 8) is pull request 219, both merged with the owner's GO of 2026-12-14, which also decided the owner's
points below: the same "why" may be asked again within the existing request and budget limits; the compact stock
lines, on condition that a shortage or a reservation limit stays clear (built: see item 2); two rows for the planner
at 360 and 375 px; the number field's focus position. Items 4 and 5 are Redesign 2.0 phase 4's
([HANDOVER-REDESIGN.md](HANDOVER-REDESIGN.md)), 6b the catalogue backlog's. Each item below says what was built. The functional scope of
Sommelier Interactive UX 1.0 stays frozen: this sprint changes how the existing parts look and hold up, not what they
do. No migration, no model or prompt change (one point below asks the owner to decide), no new switch.

## How the backlog was checked

On `main` at `1dcd283` (2026-12-13, Redesign 2.0 phases 2a, 2b, 2c and P3 included), with a temporary Playwright
measurement (not committed) on the end-to-end server that has only `sommelier_interactive` and the parts `annotate`
and `quantities` on: the local stack and the stand-in model, no paid call. Phone: iPhone 13 profile (390 × 664);
small phone: 320 × 568; desktop: 1280 × 800. Positions are measured in the page, not read off pictures. The pictures
are kept with the review set, outside the repository.

Seven of the eight items reproduce. Item 6 splits: the decimal separator is this sprint's; the English region names
are a cellar-wide data question and leave this sprint.

## Items

### 1. The people slider at 320 px

- **Now (reproduced).** At 320 px the planner is 252 px wide. The row holds −, slider, + and the number field
  (44 + 44 + 64 px and three 8 px gaps), so the slider track is **76 px** for 1 to 24 people: about 3 px per person.
  −, + and typing work.
- **Wanted.** A slider wide enough to aim at: at least 140 px at 320 px, with 44 px targets kept.
- **Cause.** `apps/web/src/ui/range.tsx:123-170`: one row for every width.
- **Fix.** Below 360 px, the number field moves onto the label row (right-aligned), giving the track its 72 px.
- **Acceptance.** Track ≥ 140 px at 320 px; unchanged from 360 px up; −/+/field still 44 px; axe clean; the
  existing planner e2e passes.
- **Priority** P2. **Regression risk** low: `Range` has one caller (`quantity-planner.tsx:308, 329`).
  **Influence** none outside the planner.
- **Status: done in PR 2 (#219).** One deviation from the fix above, on
  purpose: the switch is on the control's own width (a container query, two rows below 20rem), not on a 360 px
  viewport. At 360 px one row would leave 116 px, under this item's own 140 px floor. Two rows put the number field
  on the label row; the tab order stays −, slider, +, field. Measured track: 148 px at 320, 188 px at 360, 146 px at
  390 (one row again), 468 px on desktop; −, + and the field stay 44 px high. The e2e sweep asserts ≥ 140 px and the
  arrow keys at every size.

### 2. The stock answer's lines are large

- **Now (reproduced).** A stock answer's words are drawn like any answer: display face, 20/28 px. For the half-bottle
  case on a phone that is **13 lines, 364 px, 55 % of the screen**, before the card and the planner (the answer and
  its card together: 1,159 px). It repeats what the planner says just below ("0,5 flessen te weinig …").
- **Wanted.** The stock lines as compact facts, so the planner (the part a person uses) is in view sooner.
- **Cause.** `apps/web/src/features/sommelier/sommelier-screen.tsx:814`: `font-display text-title` for every
  answer's words.
- **Fix.** When the answer is a stock answer drawn with its interactive part, its lines in `text-body` (16/24, the
  planner's own size) with the first line kept as the lead. Optional, owner's call: leave out the verdict line the
  planner states anyway.
- **Acceptance.** Same case: ≤ 260 px on a phone; with the switch off, the answer is drawn exactly as today; NL/EN,
  light/dark pictures reviewed.
- **Priority** P1 (it is the owner's six-person scenario). **Regression risk** low (style only; the words sent on as
  the chat so far do not change). **Influence** none outside the Sommelier.
- **Status: done in PR 1 (#220).** `StockWords` (`interactive/interactive-answer.tsx`) and one class switch in
  `sommelier-screen.tsx`. Measured, not as planned: every line at 16/24 still takes 340–354 px at 390 px (the bubble
  is 282 px wide), so the first line is the lead at 16/24 (semibold) and the others are secondary facts at 14/20
  (`text-small`, `ink-2`, as the cards' own facts). Same case, Dutch: **364 → 256 px** at 390 px (504 → 340 at 320,
  308 → 256 at 430); English, whose sentences are longer: 336 → 276 px (held to ≤ 280 in the test). The switch off:
  the markup as before (unit test: the old class string, no new markup); e2e `sommelier-interactive-polish.spec.ts`.
  **Owner's condition (2026-12-14):** a shortage, a possible shortage or a limit from a reservation must stay clear,
  never secondary grey text. So the conclusion (the verdict, and after a shortage what can be done) is drawn again
  at the lead's 16/24 semibold in full ink, a shortage also marked by a 4 px rule in the danger colour (its words say
  it too); a reservation of unknown size stays in full ink among the facts (`stockConclusion` in `stock-lines.ts`
  says which lines these are, by the same choices as `stockLines`). Measured again: **300 px** at 390 px in Dutch and
  in English (held to ≤ 310), 388 px at 320.

### 3. One unsound wine takes every card's part

- **Now (reproduced).** One wine of a kept answer's part made unsound (its `stock` not an object): after a reload the
  answer has **0 interactive cards** of 3; all three fall back to today's card.
- **Wanted.** Only that wine falls back; the other cards keep their part.
- **Cause.** `packages/domain/src/sommelier-interactive.ts:82-99`: the schema checks the part whole;
  `withoutInvalidInteractive` (`:106-111`) then drops all of it. The screen already falls back per card
  (`interactive-answer.tsx:103, 112`).
- **Fix.** `readInteractive` checks each wine on its own and keeps the sound ones (in order, a wine named twice once,
  at most eight); no sound wine left, no part. The size guard is unchanged.
- **Acceptance.** Unit tests: one, some and all wines unsound; duplicates; over eight; an unsound envelope (`v`,
  `countedAt`). The kept-answer paths (repository, conversation, the admin's read) keep their tests green.
- **Priority** P2 (robustness; nothing in production is known to be unsound). **Regression risk** medium: every read
  of a kept answer passes here (`server/sommelier/repository.ts:59, 90`, `conversation.ts:57, 83`,
  `server/privileged/sommelier-conversations.ts:49`). **Influence** none on the model or the stored data.
- **Status: done in PR 1 (#220).** `readInteractive` reads the envelope (`v`, `countedAt`, a non-empty list)
  whole and each wine on its own: an unsound wine drops only its own card's part, duplicates count once (the first
  sound entry), at most eight are read; no sound wine left is no part. Kept answers still pass through it on every
  read. Domain unit tests for each case; e2e: one wine made unsound in a kept answer, after a reload 1 of 2 cards
  interactive (was 0 of 2).

### 4. Desktop: the question field moves when a card opens

- **Now (reproduced, desktop only).** With the page scrolled to the end, opening a card moves the question field
  **48 px** down (from 680 px to its docked place at 728 px); the cards do not move. On a phone it is fixed:
  **0 px**.
- **Wanted.** The field stays where it is.
- **Cause.** `sommelier-screen.tsx:564`: on `lg` the field is `sticky bottom-4` in the flow; while the conversation
  is shorter than the screen it sits under the last answer and docks only once the page grows.
- **Fix.** Give the conversation column a minimum height on `lg`, so the field is always docked.
- **Acceptance.** 0 px movement at 1280 × 800 and 1440 × 900 when a card opens, with one and with many answers.
- **Priority** P2. **Regression risk** medium (scrolling to the newest answer). **Influence** Redesign 2.0 phase 4
  redesigns this composer: **hand this item to phase 4** rather than fix it twice.

### 5. Unused props on `Disclosure` and `Range`

- **Now (confirmed in code).** `Disclosure` (`ui/disclosure.tsx:16, 17, 27, 35`: `open`, `onOpenChange`, `aside`,
  `id`) and `Range` (`ui/range.tsx:14, 33`: `inputLabel`, `disabled`) are passed by no caller. The callers are
  `mini-wine-card.tsx:107`, `quantity-planner.tsx:308, 329`, and two `/design` prototypes. `aside` is used only in
  `ui/primitives.test.tsx`.
- **Wanted / fix.** Remove them, or keep them only for a caller that is planned.
- **Priority** P3. **Regression risk** low. **Influence** Redesign 2.0 phase 4 plans `Disclosure` on `/sommelier`
  (`docs/sprints/redesign-2/ROUTE-REGISTER.md`): **decide in phase 4** whether it needs a controlled `open`.

### 6. Decimal separator (in scope); English region names (out of scope)

- **Now (reproduced).** In Dutch, with 2 × 75 cl and one half bottle, one bubble prints "omgerekend **2,5** flessen
  … waarvan **2.5** vrij" and "**0,5** flessen te weinig: **2.5** vrij om te openen". The planner below prints
  "2,5" throughout. The card's origin line reads "Tuscany, Italië".
- **Wanted.** One separator per language everywhere.
- **Cause.** `apps/web/messages/nl.json` and `en.json`, `sommelier.stock`:
  - `possiblyShort`, `more`, `short` and `exact` put `{free}` / `{most}` in plain;
  - `sizes` puts `{standardFree}` in plain;
  - `sizesUnknown` puts `{least}` / `{most}` in plain.

  A plain argument prints the raw number; the planner's messages use `{…, number}`. The region comes from the stored
  wine as entered or imported (`features/cellar/wine-visuals.ts:23`, `placeLine`), and is used in 22 places across
  the app.

- **Fix.** `{…, number}` for those arguments, in both languages.
- **Owner's decision needed.** The same lines also go along as the chat so far (`sommelier-screen.tsx:244, 260`):
  a Dutch follow-up after a stock answer would then carry "2,5" instead of "2.5" to the model. Either accept it (the
  model is then given what the person saw), or format only the drawn lines and keep the history text unchanged.
  Recommended: accept it. The region names go to the catalogue and localisation backlog, not this sprint.
- **Acceptance.** NL "2,5" and EN "2.5" in the stock lines, the sizes line and the planner; a messages test that
  fails on a plain numeric argument in `sommelier.stock`.
- **Priority** P1 (visible in one bubble). **Regression risk** low. **Influence** the plain (no-AI) answer gets the
  same correction.
- **Status (6a): done in PR 1 (#220); the recommended option taken.** Every numeric argument of
  `sommelier.stock` is `{…, number}` in both languages, except `outOfRange`'s `{people}`, which echoes the number as
  the person typed it. The numbers themselves are unchanged (formatted only when drawn, in the active locale).
  Chat-so-far impact checked: the history text of an earlier stock answer now reads "2,5" in Dutch; it goes to the
  model only as a quoted earlier turn of a Dutch conversation ("Answer in: Dutch"); no domain parser reads assistant
  turns (`pourNeed`, `guestsIn`, `menuContext` and the stock resolver read the person's turns; `servingFactsBlock`
  matches only wine names in them). The system prompt, the V1 golden and the prompt snapshots are unchanged. A
  messages test fails on any plain numeric argument in `sommelier.stock`; e2e checks NL "2,5" and EN "2.5" in the
  answer and the planner.

### 7. "Waarom deze wijn?" disappears after an error or a stock answer

- **Now (reproduced).** On the newest pairing answer the action is there (3 cards). After a failed question it is
  gone (0). After a reload it is back (3), because the failed question is not kept. After a stock answer it is gone
  from the pairing answer above (0).
- **Wanted.** The same before and after a reload; offered on the newest AI answer with cards, whatever came after it
  that is not one.
- **Cause.**
  - `sommelier-screen.tsx:524`: `newest` is "the last turn", and an unanswered question counts as one;
  - `interactive-answer.tsx:159`: the action asks for `answer.source === "ai" && !stock && turn.newest`.
- **Fix.** Pass `askable` = this is the latest AI answer with cards, ignoring later unanswered questions, errors and
  stock answers. The question already names the wine in full (`answer-actions.tsx:33`), so the context stays right.
- **Acceptance.** e2e: the action's count is equal before an error, after it and after a reload. It stays on the
  pairing answer after a stock answer. It goes when a newer pairing answer arrives. One tap still asks one ordinary
  question.
- **Priority** P3. **Regression risk** low. **Influence** none on cost: still one question per tap.
- **Status: done in PR 1 (#220).** `askableAnswer` (`turns.ts`): the newest AI answer with cards that is not a
  stock answer; `InteractiveTurn.askable` replaces `newest` for this action only. As the rule says, an answer without
  cards (the answer to "why" itself) does not take it either: the journey spec's step 3 now expects the pairing card
  to keep its action (it expected 0). e2e: 2 actions before and after a failed question, after a reload, after a
  stock answer (and its reload); a newer pairing answer takes them; one tap is one request and one model call.
  After review: only while the answer and the question it answered are still in the history the screen sends (the
  last ten spoken turns, the new question included), so the model always sees the dish and its own advice; an older
  answer offers nothing (unit test in `turns.test.ts`). For the owner: the same "why" can be asked again from the
  same card, each time one ordinary, rate-limited question.

### 8. The timeline's handle hides the "nu" tick

- **Now (reproduced).** In the current year the 2 × 20 px tick (x 161–163 on a phone) lies wholly under the 28 px
  handle (x 148–176), which is opaque. The "nu" label above the bar stays visible.
- **Wanted.** The tick readable with the handle on it.
- **Cause.** `features/sommelier/interactive/drink-timeline.tsx:138-144` (tick `h-5`) under the native thumb
  (`size-7`, `bg-surface`, `:150-160`). Design System 2.0's own `ui/charts/drink-window.tsx:73-84` has the same
  pattern (`h-5` tick under a `size-6` handle).
- **Fix.** A tick taller than the handle (about 36 px), so its ends show above and below; the same in the chart kit's
  drinking window.
- **Acceptance.** In the current year, ≥ 4 px of tick visible above and below the handle; pictures for light and
  dark; the `/design` visual regression updated on purpose.
- **Priority** P2. **Regression risk** low. **Influence** touches a Design System 2.0 picture: coordinate with the
  Redesign 2.0 workstream.
- **Status: done in PR 2 (#219).** The Sommelier tick is 40 px against
  the 28 px handle (6 px shows above and below), the chart kit's marker 36 px against its handle of 24 px plus a 2 px
  ring (about 4 px shows). The planner e2e asserts ≥ 4 px on each side; a unit test pins the chart marker's height.
  Eight `/design` reference pictures were updated on purpose (`wine-charts-*` on phone and desktop, `prototype-wine-*`
  on desktop). Six differ only in the marker band; the two `prototype-wine-a-*` pictures also carry re-render noise
  in the logo (about 380 pixels, at most 24 per channel, far under the comparison threshold).

## The sprint

**PR 1, content and robustness** (items 6, 2, 3, 7; about 1 to 1.5 days):

- `messages/*.json` (`sommelier.stock` only);
- the answer paragraph in `sommelier-screen.tsx`;
- `packages/domain/src/sommelier-interactive.ts`;
- the `askable` rule.

Tests:

- a domain unit test for each wine checked on its own;
- a message-format test;
- e2e assertions in `sommelier-interactive-planner.spec.ts` and `sommelier-interactive-journey.spec.ts` (separator,
  stock-line height, the action after an error and a reload).

**PR 2, small layout** (items 1 and 8; about 0.5 day): `ui/range.tsx` and the two drinking-window drawings. Tests:

- e2e: track width at 320 px, tick visible;
- the `/design` picture updated.

**To Redesign 2.0 phase 4, not built here:** item 4 (the composer) and item 5 (the primitives' props), with this
plan's measurements as their acceptance criteria. Item 6's region names go to the catalogue and localisation backlog.

**Order and dependencies.**

- PR 1 before Redesign 2.0 phase 4 starts on `/sommelier`. Both touch `sommelier-screen.tsx`; PR 1's change there
  is one class and one prop, so a later conflict stays small.
- PR 2 can go at any time. It must be rebased on whatever phase 3 does to the chart kit (`ui/charts/`), since the
  wine page's drinking window is phase 3.
- No dependency on the Wine Intelligence, Scanner or Smart Cellar workstreams.
- Each PR runs the full CI, including the end-to-end server with only this switch on.
- Nothing is switched on or off by this sprint.
