# Sommelier Interactive UX 1.0 — blueprint

Status: reviewed 2026-12-03 (two internal reviews; their outcome is in §9), audited against `main` at `a7baf116`.
The sprint ships behind a new switch that is off by default. Since 2026-12-04 it is on in production; release status
and acceptance: [RELEASE.md](RELEASE.md).

## 1. Principle

The model reads the question. CELLR's own code supplies every number and fact. Fixed components draw them.

- The model never produces interface code, chart values, stock figures or actions.
- A local interaction (opening a card, moving a slider, picking a year) makes no request at all: no model call, no log
  line, no `ai_usage` row, no rate-limit use.
- An action that asks a new question is an ordinary question, sent only when the person taps it.
- Nothing in this sprint changes stock, reservations or any other stored data.

## 2. What the audit found

| Need                           | Already there (reused)                                                                                                    | Missing (built in this sprint)                                                                |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Wine card                      | `BottleCard` in the Sommelier screen; `WinePicture` with its chain 2D art → label photo → drawn `BottleGlyph`             | A compact, exported card; the 2D art reference is not in a chat answer today                  |
| Drinking window                | `DrinkWindowBar`, `DrinkWindowMini`, `DrinkChart` (take a `DrinkSummary`); annotation `drink {from, until, basis}`        | A compact timeline that works from the annotation's years; year selection                     |
| Quantities                     | `wineStock`, `stockAdvice`, `quantityFor`, `GLASSES_PER_BOTTLE`, `BOTTLES_PER_PERSON` (pure, client-reachable)            | A numeric way to build a `PourNeed`; the verdict as a function of its own                     |
| Serving                        | `servingAdvice` rules; annotation `serving {tempC, fridgeMinutes, decant, glass, basis, tier}`; rule-of-thumb labels      | A visual card. There are **no serving steps** as data: only these four facts                  |
| Where a bottle lies            | `WhereSheet` + `RackGrid` on the vintage page, opened from state                                                          | A link that opens it: `/cellar/{vintageId}?where=1` (as `?pick=1` opens the open-bottle flow) |
| Follow-up with wine in context | Kept conversation, wine resolution of PR #181 for stock questions; `PlanView`'s quick replies                             | Buttons under ordinary answers                                                                |
| Motion, themes, a11y           | `motion` with `reducedMotion="user"`, `.reveal`, `spring`, light/dark tokens, global focus ring, axe helper `audit(page)` | A disclosure and a slider primitive                                                           |
| Switches                       | `CELLR_FEATURES` (fails closed, `NAMED_ONLY`), passed to pages as props                                                   | One new switch                                                                                |
| Kept conversation              | The whole answer is stored as JSON and checked per part on read (`isStoredAnswer`)                                        | A sanitiser for the new part. **No migration is needed**                                      |

Facts that limit the design:

- Drinking-window years come from the wine's AI profile or from a style rule. The basis `own` is typed but never
  produced. There are no maturity scores, peaks or forecasts to show, and none are computed.
- Annotations exist only on answers with cards and only when the part `annotate` is on; a stock answer has none.
- `SommelierBottle` has no wine id, no formats and no window years.
- A stored answer keeps its original numbers; slider state is not stored and is gone after a reload.
- End-to-end tests do not run on pull requests; they are run by hand (phone and desktop) and by dispatch.

## 3. Architecture

### 3.1 Switch

`sommelier_interactive` in `CELLR_FEATURES`: `NAMED_ONLY` (never part of `all`), off by default, no `REQUIRES`.

- Server: the service gets it as `interactive?: boolean` in its dependencies (wired in `server/services.ts` from the
  features). Only when it is on does the service add the part `interactive` to an answer (§3.2). Off: the answer is
  byte-for-byte what it is today (the V1 golden and the stock tests pin this), and no key is added to the
  `sommelier_answer` log either way.
- Client: the page passes `interactive: boolean` to `SommelierChat`. Off: today's screen, also for kept answers that
  carry the part. On: an answer **with a valid** part draws the new components; an answer **without** it (older kept
  answers, other facts answers, plans, questions asked back) draws exactly as today.
- Chat mode only. A Tonight answer never carries the part and the Tonight screen is unchanged.
- It is independent of `CELLR_SOMMELIER`: it switches no part on, changes no prompt, and makes no model call. With
  every combination of parts the request to the model is identical with the switch on and off (a test holds this).

### 3.2 Contract: `answer.interactive`

A new optional part of `SommelierAnswer`, versioned, built entirely in code from the household's own cellar read (the
request's RLS client, the same `deps.cellar()` read the answer already makes):

```ts
type InteractiveAnswer = {
  v: 1;
  countedAt: string; // ISO, from the service's clock: when the cellar was counted for this answer
  wines: InteractiveWine[]; // the answer's cards (at most 8) or the stock answer's one wine
};

type InteractiveWine = {
  vintageId: string; // validated against the household's items, as today
  art: BottleArtRef | null; // the library's 2D picture, when the household's wine has one
  stock: WineStock; // PR #181's count: bottles, reserved, free, formats, 75 cl equivalents, unknown-size range
  drink: BottleAnnotation["drink"]; // drinkAnnotation(item.drink): the function `annotate` uses
  where: BottleAnnotation["where"]; // whereAnnotation(item): likewise
  serving: BottleAnnotation["serving"]; // only from the answer's own annotations; null otherwise
};
```

- One source per fact, and no second computation: stock from `wineStock(item)`, drink and where from the functions
  `annotate` uses, the picture from the cellar item. **Serving is taken from the very annotations array the answer
  already carries, and only when the part `annotate` is on.** With `annotate` off it is null: the model's prose has
  then not been reconciled with the app's serving facts, and a card must never contradict the words above it. No
  extra read of profiles is made for this part.
- Built for (a) an answer with cards in chat mode: its cards' vintage ids, at most 8, validated as today; (b) a
  stock answer that has `stock.wine`: that one wine. Other facts answers, the engines' plans and questions asked back
  ("which wine do you mean?") get no part.
- Zod schema `InteractiveAnswerSchema`. `isStoredAnswer` does **not** reject on this part: a pure sanitiser
  (`withoutInvalidInteractive`) strips an invalid part and keeps the answer. It runs wherever a stored answer is read
  or replayed (the repository's `current` and `findExchange`, the chat service's replay, the privileged recorder),
  so a turn is never dropped, a retry is never asked or charged again because of this part, and unchecked data never
  reaches the screen. The renderer checks the part once more before drawing.
- Size: a kept answer may be at most 65 536 bytes of `jsonb` text (the database's check, migration 0046;
  `KEPT_ANSWER_BYTES_MAX`). Eight wines of an ordinary cellar stay far under it, but a worst case does not (eight
  wines, each in twelve places with the longest names, annotated: the places are in the cards, the annotations and
  the part). So the builder measures the answer with the part as the database will (`keptAnswerBytes`) and leaves
  the part off when it would not fit (`withInteractiveIfKept`): the answer is always kept, and the screen draws it
  as before.

### 3.3 Calculations in the browser

The planner calls the domain's own pure functions; no formula is written in a component.

- `pourNeedFor({ guests, glassesEach, gathering }): PourNeed` (client-safe entry). The text reader
  `pourNeed(messages)` calls it, so the half-glass rounding, the basis (`rule` when `glassesEach` is null) and
  `max(1, ceil(guests × glasses / 6 − 1e-9))` exist once. `BOTTLES_PER_PERSON` is already reachable from client code
  and does not move.
- `stockVerdict(stock: WineStock, need: PourNeed)`: the verdict block of `stockAdvice`, extracted; `stockAdvice`
  calls it, with identical behaviour. The planner calls it with the part's `stock`.
- `stockOutcome(stock, need)` is the one choice of how a verdict is worded (`short`, `possiblyShort`, `exact`,
  `more`, with the cautious `short` and `spare`): the stock answer's lines, when drawn interactively, and the
  planner both use it, so one verdict has one wording on the screen. With the switch off the lines are unchanged.
- `pourNeedFor` always returns a need: people are held to 1–500, glasses to ½–12 (the range the words are read in),
  a value that is no number counts as one person, or as "not stated" for the glasses.
- Tests prove that for the inputs behind every stock and need case in the existing tests the text path and the
  numeric path give deep-equal results, and that over a matrix (people 1–30, glasses 0.5–12, every gathering, stocks
  with halves, magnums and reserved bottles of known and unknown size) `stockVerdict` equals what `stockAdvice`
  returns.

### 3.4 Drink timeline data rule

A pure helper in the domain gives the bar's year range and, for any year, whether it lies before, within or after the
window. It reads `from` and `until` only. Both years are needed for a bar; with one or none there is no bar, only
words. It does not use `windowStretches` (that implies a peak structure the annotation does not have): no scores,
peaks or forecasts.

### 3.5 Rendering

`features/sommelier/interactive/` with one file per component and one owner PR each. PR A creates every file with
its final props type and a deliberately plain, complete and tested drawing, so the interfaces are fixed before B–D
start and the switch is safe to turn on in tests.

| File                                     | Component                                    | Plain in | Final in |
| ---------------------------------------- | -------------------------------------------- | -------- | -------- |
| `interactive-answer.tsx`                 | chooses and lays out the parts of one answer | A        | A        |
| `disclosure.tsx`, `range.tsx` (in `ui/`) | primitives                                   | —        | A        |
| `mini-wine-card.tsx`                     | §4.1                                         | A        | B        |
| `serving-card.tsx`                       | §4.4                                         | A        | B        |
| `drink-timeline.tsx`                     | §4.2                                         | A        | C        |
| `quantity-planner.tsx`                   | §4.3                                         | A        | C        |
| `answer-actions.tsx`                     | §4.5                                         | A        | D        |

`interactive-answer.tsx` decides per answer: switch on **and** a valid part ⇒ the new drawing; otherwise today's
drawing, untouched. `sommelier-screen.tsx` changes once, in PR A; the card it shared moves to `bottle-card.tsx`.

### 3.6 Stored advice and current stock

The part describes the cellar at the moment of the answer (`countedAt`). A kept or older answer shows
"Geteld {dag, tijd}" once, and the wine page it links to always shows the current state. No background refetch in 1.0.

## 4. Components

Common to all: mobile-first from 320 px wide; no sideways scroll; expanding pushes content down inside the answer
only (the input and earlier turns do not jump); Dutch and English; light and dark; every control is a real button,
link or input with a visible focus ring, a name and a tap target of at least 44 px; captions for a basis or a
timestamp use `ink-2`.

Live regions: the conversation is a `role="log" aria-live="polite"` region. Every interactive container therefore
sets `aria-live="off"`, and one debounced status per answer announces only the verdict sentence.

### 4.1 Mini wine card

- **Collapsed (about 110–120 px high):** picture about 56×80 (2D art → label photo → drawn bottle, the existing
  chain); producer, wine, vintage; "3 flessen · 2 vrij"; the phase pill. Everything else is in the expanded state.
- **Expanded:** the drink timeline (§4.2) when both years are known, the serving card (§4.4) when serving is known,
  where it lies (the place line is the link `/cellar/{vintageId}?where=1`), "Bekijk wijn" → `/cellar/{vintageId}`,
  and the actions of §4.5 for this wine.
- **Structure:** the header is a real `<button aria-expanded aria-controls>` inside the heading. Links and
  "Pak deze fles" are siblings of that button, never nested in it. Collapsed content is `hidden`.
- **Several cards may be open independently.**
- **States:** no picture → the drawn bottle on its stage (never an empty box); no window → no pill and no timeline;
  no serving → no serving card; no place → "Nog geen plek" (no link).
- **Accepts:** nothing is shown that is not in the part; a card whose vintage is gone is not reachable from a fresh
  answer because ids are validated, and from a kept answer the wine page's own not-found shows.

### 4.2 Drinking-window timeline

- **Shows:** a thin bar in a single hue (not the phase colours) over the range of §3.4, the window stretch, a
  labelled "nu" tick, and a line of words: "Geschat ±2026–2034 · AI-schatting uit het profiel" or
  "· vuistregel voor de stijl".
- **Interactions:** a year can be chosen by dragging, by tapping, and with the arrow keys (a native range input).
  The sentence then only says "2031: vóór / binnen / na het indicatieve venster".
- **Not shown, by design:** maturity curves, peak years, scores, forecasts.
- **States:** only `from` or only `until` known, or neither → no bar, words only; phase unknown → as unknown.
- **Accepts:** before/within/after is computed from `from`/`until` only; the "nu" tick uses the reader's year; the
  basis wording is always visible.

### 4.3 Quantity planner

- **Appears:** on a stock answer that has a wine (PR #181's path), and behind "Heb ik genoeg?" on a card. Open by
  default only on the newest turn whose question stated a number of people.
- **Layout:** the verdict above the controls. Per value one compact native range slider with −/+ buttons and an
  editable number: people 1–500 (the slider's range grows with a typed value), glasses per person 0.5–12 in steps
  of 0.5.
- **Verdict words:** the planner follows PR #181's wording, the stock answer's own text lines, so one verdict reads
  the same on the screen: "1 fles te weinig", "Precies genoeg", "Ruim genoeg: 2 over" (the lines: "1 fles te weinig:
  …", "Precies genoeg: …", "Ruim genoeg: … (2 over)"). When the reserved size is unknown and the maximum would
  suffice: the cautious "Mogelijk 1 fles te weinig" (`stockOutcome`), and the answer's own line above it then reads
  "Mogelijk 1 fles te weinig: 2 tot 3 vrij om te openen tegenover 3 nodig."
- **Nothing lost:** the card's advice sentence ("Kan nu open, wordt nog beter") stays in the drawing; a wine with a
  phase but no years shows that sentence and no "no window known"; a serving question about a wine with too little
  known still gets the existing "Te weinig bekend…" sentence.
- **Formats:** beside the need, what is free in the need's own unit ("6 flessen vrij om te openen"; with other sizes
  "Omgerekend 4 × 75 cl vrij om te openen", or the range and the cautious number when a reserved size is unknown);
  the bottles themselves on a second line, only when formats differ. Numbers are written in the reader's locale.
- **Changed values:** "Aangepast · je vraag: N personen" with "Herstel", which restores the answer's own numbers; shown
  only while the people or the glasses counted with differ from the answer's. A people slider grown by a larger
  number keeps that reach until "Herstel". A typed number that is out of range, not whole (people) or off the step is
  refused: the last number stays, and a message says so, describes the field (`aria-invalid`) and is announced once.
- **States:** no wine in context → the existing question back, no planner; stock 0 → the verdict in the same words
  ("3 flessen te weinig"), the need, and "Geen flessen vrij" beside it.
- **Accepts:** zero requests while interacting (asserted in e2e by counting requests and fake-model calls); results
  equal `stockVerdict` for the same inputs.

### 4.4 Serving card

- **Shows:** a fiche of four cells (temperature, chill time, decanting, glass), each with its basis inline: "uit het
  wijnprofiel", "vuistregel" or "vuistregel voor de kleur".
- **Steps:** the same facts as numbered steps in serving order, which can be tapped as done. Visual only: not
  stored, no timers, no notifications.
- **States:** serving null → no card (with `annotate` off there is never one); decant null → that cell and step are
  absent.
- **Accepts:** the values equal the annotation's for the same wine; nothing is derived in the component.

### 4.5 Contextual actions

Only two actions are buttons (a plain `<button>`, not `Chip`: that emits `aria-pressed`), wrapped onto more lines
when needed, never scrolled sideways:

| Action            | Shown when                                     | Does                                                          | Request               |
| ----------------- | ---------------------------------------------- | ------------------------------------------------------------- | --------------------- |
| Heb ik genoeg?    | stock in the part                              | opens the planner                                             | none                  |
| Waarom deze wijn? | the answer came from the model, wine on a card | a plain follow-up whose text names producer, wine and vintage | one ordinary question |

"Waarom deze wijn?" is an ordinary question to the model. Its text names the wine; nothing else resolves it (the
`shown` hint serves stock questions only and is not relied on here). The place line and "Bekijk wijn" are links in
the expanded card (§4.1), not actions. No action writes anything.

## 5. Motion

Disclosure: height and opacity with `spring.glide`, with an explicit `useReducedMotion` branch (an instant state
change) and collapsed content `hidden`; numbers in the planner cross-fade (no counting animation that shows wrong
numbers on the way). A kept conversation does not replay entrance animations (backlog S2-33 stays respected).

## 6. Pull requests and order

| PR  | Content                                                                                                                                                                                                               | Base |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- |
| A   | This blueprint; the switch; the contract, schema and sanitiser; the server builder; `pourNeedFor`, `stockVerdict`, the timeline rule; the renderer, primitives and `?where=1`; a plain, complete drawing of each part | main |
| B   | Mini wine card and serving card                                                                                                                                                                                       | A    |
| C   | Drink timeline and quantity planner                                                                                                                                                                                   | A    |
| D   | Actions, motion, small phones, accessibility sweep, screenshots                                                                                                                                                       | B+C  |

B and C touch different files; shared interfaces are fixed in A. Messages go in `sommelier.interactive.{card, serve,
window, planner, actions}`. The register is updated in each PR.

## 7. Tests (every PR, and the full CI by dispatch)

1. V1 golden unchanged; with the switch off no answer carries the part.
2. Existing Sommelier and stock regressions green, including PR #181's matrices.
3. Missing data: each component's empty state, no invented value (unit, both languages).
4. Planner equals the domain for a matrix of people × glasses × formats × reservations.
5. No request and no model call during local interactions (e2e).
6. Kept answers: old (without the part), new, and one with an invalid part, all kept and drawn; a retry by question
   id returns the kept answer in all three.
7. Navigation to the wine page and `?where=1`.
8. Switch independence: `sommelier_interactive` with every combination of parts on/off changes no model request.
9. Phone (iPhone 13 and 360×740), desktop; axe; keyboard only; reduced motion; NL and EN; light and dark.

## 8. Not in 1.0

Interactive menus, comparison engines, scores or reviews, 3D features, notifications or timers, paid evaluation runs,
new models or prompt changes, any write from the chat, a live refetch of stock in kept answers.

## 9. Review outcome (2026-12-03)

Two internal reviews of the draft found errors; this version resolves them and the draft's three open questions.

| Draft                                                                              | Now                                                                                | Why                                                                                                              |
| ---------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Serving built for every card, with one extra profile read when `annotate` is off   | Serving only from the answer's own annotations, only with `annotate` on; else null | Without `annotate` the model's prose is not reconciled; a second computation could contradict the words above it |
| The contract had a dangling comment about a year and no timestamp                  | `countedAt` (ISO, from the service's clock)                                        | A kept answer must say when it was counted; the timeline's "now" is the reader's own year                        |
| `isStoredAnswer` gets a clause for the part                                        | A sanitiser strips an invalid part; `isStoredAnswer` is unchanged                  | A clause would drop the whole turn and let a retry be asked and charged again                                    |
| The part for stock answers was built inside the facts path                         | Built outside the facts early return, keyed on `answer.stock.wine`                 | The early return skipped it; other facts answers, plans and questions back must get none                         |
| Tonight not addressed                                                              | Chat mode only                                                                     | The Tonight screen is out of scope and must not change                                                           |
| `BOTTLES_PER_PERSON` moves to a client-safe module                                 | It stays where it is                                                               | It is already reachable from client code                                                                         |
| The planner calls `stockAdvice(wine.stock, need, false)`                           | `stockVerdict(stock, need)`, extracted from `stockAdvice`                          | `stockAdvice` takes a resolved cellar item, not a `WineStock`; the call as written could not compile             |
| The timeline reused `chartYears`/`windowStretches`; an open-ended bar for one year | Its own rule from `from`/`until`; both years or no bar                             | `windowStretches` implies peaks the data does not have; an open-ended bar draws a year nobody knows              |
| "Waarom deze wijn?" resolved through `shown: [id]`                                 | A plain follow-up whose text names producer, wine and vintage                      | `shown` is read for stock questions only; it does not resolve an ordinary question                               |
| Six actions in one sideways-scrolling row                                          | Two buttons, wrapped; the rest are links or disclosures in the card                | Sideways scroll hides actions on small phones; `Chip` would announce a pressed state                             |
| One card open at a time (open question 2)                                          | Several, independently                                                             | Comparing two wines is the common case, and nothing closes behind the reader's back                              |
| Slider 1–24, glasses 1–6 (open question 3)                                         | People 1–500 (slider grows with a typed value), glasses 0.5–12 step 0.5            | These are the ranges the domain and the stored-answer schema already accept                                      |
| Changing numbers announced with `aria-live="polite"`                               | Containers `aria-live="off"`, one debounced status with the verdict sentence       | The conversation is itself a polite log: nested live regions would read every number twice                       |
| "Stand van {dag, tijd}" under every stock figure                                   | "Geteld {dag, tijd}" once per kept or older answer                                 | Once is enough; repeated captions crowd the card                                                                 |
| The part for ordinary answers with `annotate` off (open question 1)                | Built (stock, drink, where, picture), with serving null                            | Those facts come from the cellar read alone; only serving depends on the reconciliation                          |
