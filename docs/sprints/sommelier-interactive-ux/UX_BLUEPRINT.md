# Sommelier Interactive UX 1.0 — blueprint

Status: draft for internal review (2026-12-03), audited against `main` at `a7baf116`. Nothing in this document is
switched on anywhere; the sprint ships behind a new switch that is off by default.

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
| Wine card                      | Private `BottleCard` in `sommelier-screen.tsx`; `WinePicture` with its chain 2D art → label photo → drawn `BottleGlyph`   | A compact, exported card; the 2D art reference is not in a chat answer today                  |
| Drinking window                | `DrinkWindowBar`, `DrinkWindowMini`, `DrinkChart` (take a `DrinkSummary`); annotation `drink {from, until, basis}`        | A compact timeline that works from the annotation's years; year selection                     |
| Quantities                     | `wineStock`, `stockAdvice`, `quantityFor`, `GLASSES_PER_BOTTLE` (pure, client-safe); `StockAdvice` v1 in the answer       | A numeric way to build a `PourNeed`; the per-person rule is behind the server-only door       |
| Serving                        | `servingAdvice` rules; annotation `serving {tempC, fridgeMinutes, decant, glass, basis, tier}`; rule-of-thumb labels      | A visual card. There are **no serving steps** as data: only these four facts                  |
| Where a bottle lies            | `WhereSheet` + `RackGrid` on the vintage page, opened from state                                                          | A link that opens it: `/cellar/{vintageId}?where=1` (as `?pick=1` opens the open-bottle flow) |
| Follow-up with wine in context | `shown` hint, kept conversation, wine resolution of PR #181; `PlanView`'s quick replies                                   | Buttons under ordinary answers                                                                |
| Motion, themes, a11y           | `motion` with `reducedMotion="user"`, `.reveal`, `spring`, light/dark tokens, global focus ring, axe helper `audit(page)` | A disclosure and a slider primitive                                                           |
| Switches                       | `CELLR_FEATURES` (fails closed, `NAMED_ONLY`), passed to pages as props                                                   | One new switch                                                                                |
| Kept conversation              | The whole answer is stored as JSON and checked per part on read (`isStoredAnswer`)                                        | A check for the new part. **No migration is needed**                                          |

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

- Server: only when it is on does the service add the part `interactive` to an answer (§3.2). Off: the answer is
  byte-for-byte what it is today (the V1 golden and the stock tests pin this).
- Client: the page passes `interactive: boolean` to `SommelierChat`. Off: today's screen, also for kept answers that
  carry the part. On: an answer **with** the part draws the new components; an answer **without** it (older kept
  answers, facts, plans) draws exactly as today.
- It is independent of `CELLR_SOMMELIER`: it switches no part on, changes no prompt, and makes no model call. `check`,
  `menu` and `fallback` are untouched.

### 3.2 Contract: `answer.interactive`

A new optional part of `SommelierAnswer`, versioned, built entirely in code from the household's own cellar read (the
request's RLS client, the same `deps.cellar()` read the answer already makes):

```ts
type InteractiveAnswer = {
  v: 1;
  /** The year the answer was made in: the timeline's "now" for a kept answer is the reader's own year. */
  wines: InteractiveWine[]; // the answer's cards (at most 8) or the stock answer's one wine
};

type InteractiveWine = {
  vintageId: string; // validated against the household's items, as today
  art: BottleArtRef | null; // the library's 2D picture, when the household's wine has one
  stock: WineStock; // PR #181's count: bottles, reserved, free, formats, 75 cl equivalents, unknown-size range
  drink: {
    from: number | null;
    until: number | null;
    phase: DrinkPhase;
    basis: "own" | "profile" | "style";
  } | null;
  serving: BottleAnnotation["serving"]; // the existing rule output, or null
  where: BottleAnnotation["where"];
};
```

- One source per fact: stock from `wineStock(item)`, drink and serving from the same functions `annotate` uses
  (`annotateBottles`), the picture from the cellar item. No new rule is written.
- Zod schema `InteractiveAnswerSchema`; `isStoredAnswer` gets a clause for it. A kept answer whose `interactive` part
  is invalid is drawn **without** the part (the part is dropped on read), never with unchecked data, and the turn
  itself stays.
- Size: 8 wines stay far under the 64 KB limit of a kept answer.
- Building it for an ordinary answer needs the wines' profiles (one read `annotate` already makes when it is on). With
  `annotate` off this is one extra read of the household's own insight rows; no model call.

### 3.3 Calculations in the browser

The planner calls the domain's own pure functions; no formula is written in a component.

- New in the domain (client-safe entry): `pourNeedFor({ guests, glassesEach, gathering }): PourNeed`. The existing
  text reader `pourNeed(messages)` is rewritten to call it, so the half-glass rounding and
  `max(1, ceil(guests × glasses / 6))` exist once. The rule table `BOTTLES_PER_PERSON` moves to a client-safe module
  and is re-exported through the server-only door, unchanged.
- The planner then calls `stockAdvice(wine.stock, need, false)`; verdict, shortfall, spare and the unknown-reserved
  range come from there.
- A test proves that for every text question in the existing stock tests, the slider path with the same numbers gives
  the same `StockAdvice`.

### 3.4 Rendering

`features/sommelier/interactive/` with one file per component and one owner PR each:

| File                                     | Component                                    | PR  |
| ---------------------------------------- | -------------------------------------------- | --- |
| `interactive-answer.tsx`                 | chooses and lays out the parts of one answer | A   |
| `disclosure.tsx`, `range.tsx` (in `ui/`) | primitives                                   | A   |
| `mini-wine-card.tsx`                     | §4.1                                         | B   |
| `serving-card.tsx`                       | §4.4                                         | B   |
| `drink-timeline.tsx`                     | §4.2                                         | C   |
| `quantity-planner.tsx`                   | §4.3                                         | C   |
| `answer-actions.tsx`                     | §4.5                                         | D   |

`sommelier-screen.tsx` changes once, in PR A: where it draws a card list today, it asks `InteractiveAnswer` first.

### 3.5 Stored advice and current stock

The part describes the cellar at the moment of the answer. A kept answer shows "Stand van {dag, tijd}" under its
stock figures, and the wine page it links to always shows the current state. No background refetch in 1.0.

## 4. Components

Common to all: mobile-first from 320 px wide; no sideways scroll; the collapsed height of an answer does not exceed
today's card list; expanding pushes content down inside the answer only (the input and earlier turns do not jump);
Dutch and English; light and dark; reduced motion gives an instant state change; every control is a real button, link
or input with a visible focus ring and a name.

### 4.1 Mini wine card

- **Shows (collapsed):** picture (2D art → label photo → drawn bottle, the existing chain); producer, wine, vintage;
  type and origin; "3 flessen · 2 vrij" (reserved shown when above 0); the phase pill; serving temperature when known.
- **Expanded:** the drink timeline (§4.2) when years are known, the serving card (§4.4) when serving is known, where
  it lies (first place, "en N andere"), and the actions of §4.5 for this wine.
- **Interactions:** the header is a disclosure button (`aria-expanded`); "Bekijk wijn" → `/cellar/{vintageId}`;
  "Waar ligt hij?" → `/cellar/{vintageId}?where=1`; "Neem deze" stays as today on the first card.
- **States:** no picture → the drawn bottle on its stage (already premium, never an empty box); no window → no pill
  and no timeline; no serving → no temperature; no place → "Nog geen plek"; one card open at a time per answer.
- **Accepts:** nothing is shown that is not in the part; a card whose vintage is gone (the link would 404) is not
  reachable from a fresh answer because ids are validated, and from a kept answer the wine page's own not-found shows.

### 4.2 Drinking-window timeline

- **Shows:** a bar from a few years before `from` to a few after `until` (the existing `chartYears`/`windowStretches`
  helpers), the window stretch, a marker for the current year, and a line of words: "Indicatief drinkvenster
  2026–2034 · uit het wijnprofiel" or "· vuistregel voor deze stijl".
- **Interactions:** a year can be chosen by dragging, by tapping, and with the arrow keys (a native range input
  underneath). The line then says "2031: binnen het indicatieve venster" / "vóór" / "na". "Nu" returns to this year.
- **Not shown, by design:** maturity curves, peak years, scores, forecasts.
- **States:** only `from` or only `until` known → an open-ended bar and words that say so; neither → no timeline, a
  line "Voor deze wijn is nog geen drinkvenster bekend" with a link to the wine page; phase uncertain → as unknown.
- **Accepts:** before/within/after is computed from `from`/`until` only; the current-year marker uses the reader's
  year; the basis label is always visible.

### 4.3 Quantity planner

- **Appears:** on a stock answer that has a wine (PR #181's path), opened by default when the question stated a need;
  and behind "Heb ik genoeg?" on a card.
- **Shows:** people (stepper and slider, 1–24 on the slider, typed up to 500); glasses per person (0,5 steps, 1–6,
  starting at the stated number or the rule for the gathering, marked "vuistregel" until touched); the need
  "3 flessen van 75 cl (6 glazen per fles)"; the stock "2 vrij om te openen · omgerekend 2 × 75 cl"; the verdict:
  "1 fles te weinig", "Precies genoeg" or "Ruim genoeg, 2 over".
- **Formats and reservations:** physical bottles and 75 cl equivalents are two separate lines; halves, magnums and
  other known sizes are listed; a reserved bottle of unknown size gives the range line of PR #181 ("vrij 2 tot 3; ik
  reken voorzichtig met 2") and the verdict uses the cautious number.
- **Interactions:** every change recomputes at once through §3.3; the changing numbers have `aria-live="polite"`; a
  "Terug naar het antwoord" link restores the answer's own numbers.
- **States:** no wine in context → the existing clarifying question, no planner; people out of range → the existing
  message; stock 0 → "Geen flessen vrij" with the need still shown.
- **Accepts:** zero requests while interacting (asserted in e2e by counting requests and fake-model calls); results
  equal `stockAdvice` for the same inputs.

### 4.4 Serving card

- **Shows:** temperature (range in °C), chill time when the rule gives one, decanting (no / air N minutes / for
  sediment / optional), glass; each with its basis: "uit het wijnprofiel" or "vuistregel" (or "vuistregel voor de
  kleur").
- **Checklist:** the same facts as up to four tick boxes in serving order (chill → open/decant → glass → pour at
  temperature). Ticks are local and not stored. No timers, no notifications.
- **Expandable:** "Waarom?" opens the existing basis sentence. Keeping advice and the window are a link to the
  timeline of the same card, not repeated.
- **States:** serving null (e.g. a fortified wine of unknown style) → "Voor deze wijn is geen serveeradvies bekend";
  decant null → that row is absent.
- **Accepts:** the values equal the annotation's for the same wine; nothing is derived in the component.

### 4.5 Contextual actions

| Action               | Shown when                                     | Does                                                     | Request               |
| -------------------- | ---------------------------------------------- | -------------------------------------------------------- | --------------------- |
| Bekijk wijn          | always for a card                              | link to the wine page                                    | navigation            |
| Waar ligt deze fles? | the wine has a place                           | link `?where=1`                                          | navigation            |
| Bekijk drinkvenster  | window years known                             | opens the timeline in the card                           | none                  |
| Hoe serveer ik hem?  | serving known                                  | opens the serving card                                   | none                  |
| Heb ik genoeg?       | stock in the part                              | opens the planner                                        | none                  |
| Waarom deze wijn?    | the answer came from the model, wine on a card | asks a follow-up that names the wine, with `shown: [id]` | one ordinary question |

Only the actions whose data is there are drawn; at most four, one row, scrollable sideways inside the row on small
phones. The follow-up names the wine in its text, so PR #181's resolution finds it first; the kept conversation is
unchanged. No action writes anything.

## 5. Motion

Disclosure: height and opacity with `spring.glide`; numbers in the planner cross-fade (no counting animation that
shows wrong numbers on the way); the timeline marker glides. All through `motion` under the app's
`MotionConfig reducedMotion="user"`, plus the global reduced-motion rule. A kept conversation does not replay
entrance animations (backlog S2-33 stays respected).

## 6. Pull requests and order

| PR  | Content                                                                                                                                                                                     | Base |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- |
| A   | This blueprint; the switch; the contract, schema and stored-answer check; the server builder; `pourNeedFor`; the renderer, primitives and `?where=1`; a plain fallback drawing of each part | main |
| B   | Mini wine card and serving card                                                                                                                                                             | A    |
| C   | Drink timeline and quantity planner                                                                                                                                                         | A    |
| D   | Actions, motion, small phones, accessibility sweep, screenshots                                                                                                                             | B+C  |

B and C touch different files; shared interfaces are fixed in A. Messages go in `sommelier.interactive.{card, serve,
window, planner, actions}`, one group per PR. The register is updated in each PR.

## 7. Tests (every PR, and the full CI by dispatch)

1. V1 golden unchanged; with the switch off no answer carries the part (asserted over the golden scenarios).
2. Existing Sommelier and stock regressions green, including PR #181's matrices.
3. Follow-ups from an action reach the right wine (service test with two similar wines).
4. Missing data: each component's empty state, no invented value (unit, both languages).
5. Planner equals the domain for a matrix of people × glasses × formats × reservations.
6. No request and no model call during local interactions (e2e).
7. Kept answers: old (without the part), new, and one with an invalid part, all drawn correctly after reload.
8. Navigation to the wine page and `?where=1`.
9. Switch independence: `sommelier_interactive` with every combination of parts on/off changes no prompt.
10. Phone (iPhone 13 and 360×740), desktop; axe; keyboard only; reduced motion; NL and EN; light and dark.

## 8. Not in 1.0

Interactive menus, comparison engines, scores or reviews, 3D features, notifications or timers, paid evaluation runs,
new models or prompt changes, any write from the chat, a live refetch of stock in kept answers.

## 9. Open decisions for the internal review

1. Build the part for ordinary answers when `annotate` is off (one extra read), or only when it is on?
2. One card open at a time, or several?
3. The planner's slider maximum (24) and glass step (0,5).
